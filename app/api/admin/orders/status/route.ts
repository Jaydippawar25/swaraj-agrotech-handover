import { NextResponse } from "next/server";
import { db, FieldValue } from "@/lib/firebase-admin";
import { loadCaller, requireActiveCallerInTxn } from "@/lib/server-guards";
import { deliverOrderInTxn } from "@/lib/delivery-server";
import { generatePendingCommissionsForOrders } from "@/lib/commission-server";
import type { CommissionConfig } from "@/lib/types";

/**
 * POST /api/admin/orders/status — Superadmin order status management.
 *
 * Allows Superadmin to update:
 * - deliveryStatus: "pending" | "shipped" | "delivered" | "cancelled"
 * - paymentStatus: "pending" | "paid" | "cancelled" | "refunded"
 */
export async function POST(request: Request) {
  try {
    const caller = await loadCaller(request);
    if (!caller.ok) return caller.response;

    if (!caller.profile.roles.includes("superadmin")) {
      return NextResponse.json({ error: "Forbidden. Superadmin role required." }, { status: 403 });
    }

    let body: {
      orderId?: string;
      deliveryStatus?: string;
      paymentStatus?: string;
      reason?: string;
    };
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
    }

    const { orderId, deliveryStatus, paymentStatus, reason } = body || {};
    if (!orderId || typeof orderId !== "string") {
      return NextResponse.json({ error: "orderId is required" }, { status: 400 });
    }

    const validPaymentStatuses = ["pending", "paid", "cancelled", "refunded"];
    const validDeliveryStatuses = ["pending", "shipped", "delivered", "cancelled"];

    if (paymentStatus && !validPaymentStatuses.includes(paymentStatus)) {
      return NextResponse.json({ error: `Invalid paymentStatus "${paymentStatus}"` }, { status: 400 });
    }
    if (deliveryStatus && !validDeliveryStatuses.includes(deliveryStatus)) {
      return NextResponse.json({ error: `Invalid deliveryStatus "${deliveryStatus}"` }, { status: 400 });
    }

    if (!paymentStatus && !deliveryStatus) {
      return NextResponse.json({ error: "Nothing to update. Provide paymentStatus or deliveryStatus." }, { status: 400 });
    }

    const orderRef = db.collection("orders").doc(orderId);

    const result = await db.runTransaction(async (t) => {
      // 1. Verify caller is active superadmin in txn (SI-7)
      await requireActiveCallerInTxn(t, caller.uid, { roles: ["superadmin"] });

      // 2. Read order document
      const orderDoc = await t.get(orderRef);
      if (!orderDoc.exists) {
        throw new Error("ORDER_NOT_FOUND");
      }
      const orderData = orderDoc.data()!;

      const currentStatus = orderData.status;
      const currentDelivery = orderData.deliveryStatus || "pending";

      const updates: Record<string, unknown> = {
        updatedAt: FieldValue.serverTimestamp(),
        updatedBy: caller.uid,
      };
      if (reason) updates.adminNote = reason;

      let commissionWrites: { ref: FirebaseFirestore.DocumentReference; data: FirebaseFirestore.DocumentData }[] = [];

      // If transitioning to paid from non-paid, check and generate pending commissions
      if (paymentStatus === "paid" && currentStatus !== "paid") {
        updates.status = "paid";
        updates.paidAt = FieldValue.serverTimestamp();

        const existingComms = await t.get(db.collection("commissions").where("orderId", "==", orderId));
        if (existingComms.empty) {
          const configDoc = await t.get(db.collection("settings").doc("commission"));
          if (configDoc.exists) {
            const commissionConfig = configDoc.data() as CommissionConfig;
            commissionWrites = await generatePendingCommissionsForOrders(
              t,
              [{ id: orderId, ...orderData }],
              commissionConfig
            );
          }
        }
      } else if (paymentStatus && paymentStatus !== currentStatus) {
        updates.status = paymentStatus;
        if (paymentStatus === "cancelled") {
          updates.status = "cancelled";
          if (!deliveryStatus && currentDelivery === "pending") {
            updates.deliveryStatus = "cancelled";
          }
        }
      }

      // If delivery is delivered and order is already paid
      if (deliveryStatus === "delivered" && currentDelivery !== "delivered") {
        if (currentStatus === "paid" || paymentStatus === "paid") {
          // Commit any commission writes first if transitioning to paid in same transaction
          for (const cw of commissionWrites) {
            t.set(cw.ref, cw.data);
          }
          commissionWrites = []; // consumed

          await deliverOrderInTxn(
            t,
            { orderId, orderRef, txnOrderDoc: orderDoc, txnOrderData: orderData },
            { deliveredBy: "admin", deliveredByUid: caller.uid }
          );
        } else {
          updates.deliveryStatus = "delivered";
          updates.deliveredAt = FieldValue.serverTimestamp();
          updates.deliveredBy = "admin";
          updates.deliveredByUid = caller.uid;
        }
      } else if (deliveryStatus && deliveryStatus !== currentDelivery) {
        updates.deliveryStatus = deliveryStatus;
        if (deliveryStatus === "shipped") {
          updates.shippedAt = FieldValue.serverTimestamp();
        }
      }

      // Commit commission writes if not yet committed
      for (const cw of commissionWrites) {
        t.set(cw.ref, cw.data);
      }

      // Commit updates
      if (Object.keys(updates).length > 2) {
        t.update(orderRef, updates);
      }

      return {
        orderId,
        status: paymentStatus || currentStatus,
        deliveryStatus: deliveryStatus || currentDelivery,
      };
    });

    return NextResponse.json({ success: true, ...result });
  } catch (error: unknown) {
    const err = error as { message?: string };
    if (err?.message === "ORDER_NOT_FOUND") {
      return NextResponse.json({ error: "Order not found" }, { status: 404 });
    }
    console.error("Superadmin order status update error:", error);
    return NextResponse.json({ error: err?.message || "Failed to update order status" }, { status: 500 });
  }
}

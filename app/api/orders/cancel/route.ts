import { NextResponse } from "next/server";
import { db, FieldValue } from "@/lib/firebase-admin";
import {
  callerErrorResponse,
  loadCaller,
  requireActiveCallerInTxn,
} from "@/lib/server-guards";

import { validateCancellation } from "@/lib/order-transitions";

/** v0.5.3 fix 6: a document id from the body: a non-empty string of at most 128 characters, no "/". */
const isId = (value: unknown): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= 128 && !value.includes("/");

/**
 * v0.5.3 fix 6: a refusal this route words itself, returned as written with
 * its status. Any other error is unknown: logged here, and answered generically.
 */
class CancelRefusal extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = "CancelRefusal";
  }
}

export async function POST(request: Request) {
  try {
    // Fast-fail pre-check. The authoritative check is inside the transaction (SI-7).
    const caller = await loadCaller(request);
    if (!caller.ok) return caller.response;
    const uid = caller.uid;

    // v0.5.3 fix 6: the body's shape, before anything else.
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    }
    if (typeof body !== "object" || body === null || Array.isArray(body)) {
      return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    }
    const { orderId } = body as { orderId?: unknown };

    if (!orderId) {
      return NextResponse.json({ error: "Missing orderId" }, { status: 400 });
    }
    if (!isId(orderId)) {
      return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    }

    await db.runTransaction(async (t: FirebaseFirestore.Transaction) => {
      // SI-7: first read in the transaction, before any write.
      await requireActiveCallerInTxn(t, uid);

      const orderRef = db.collection("orders").doc(orderId);
      const orderDoc = await t.get(orderRef);

      if (!orderDoc.exists) {
        throw new CancelRefusal("Order not found", 400);
      }

      const orderData = orderDoc.data()!;

      // Authorization
      const isSuperadmin = caller.profile.roles.includes("superadmin");
      if (orderData.buyerId !== uid && orderData.sellerId !== uid && !isSuperadmin) {
        throw new CancelRefusal("Unauthorized. You are not the buyer or seller of this order.", 403);
      }

      // Valid state transitions
      const transition = validateCancellation(orderData.status, orderData.deliveryStatus);
      if (!transition.valid) {
        throw new CancelRefusal(transition.error ?? "", 400);
      }

      // M5.2 (F3, I-36): no stock is restored here. Only an unpaid order can
      // be cancelled (validateCancellation above), and stock is deducted only
      // at payment, so there is nothing to put back. A paid order is refunded
      // instead, through POST /api/admin/orders/refund, which restores stock.

      t.update(orderRef, {
        status: "cancelled",
        updatedAt: FieldValue.serverTimestamp()
      });

      return true;
    });

    return NextResponse.json({ success: true, message: "Order cancelled successfully" });
  } catch (error: unknown) {
    const mapped = callerErrorResponse(error);
    if (mapped) return mapped;
    if (error instanceof CancelRefusal) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    // v0.5.3 fix 6: an unknown error is logged here and never sent to the client.
    console.error("Cancel order error:", error);
    return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 });
  }
}

import { NextResponse } from "next/server";
import { db, FieldValue } from "@/lib/firebase-admin";
import { deliverOrderInTxn } from "@/lib/delivery-server";
import {
  callerErrorResponse,
  loadCaller,
  requireActiveCallerInTxn,
} from "@/lib/server-guards";

import {
  deriveDeliveryActor,
  validateDeliveryActor,
  validateDeliveryTransition,
} from "@/lib/order-transitions";

/** v0.5.1 fix 4 (owner policy Q11): an admin may not confirm an order whose commission they earn. */
class CallerEarnsCommissionError extends Error {
  constructor() {
    super("You earn commission on this order, so you can't confirm its delivery. The buyer or another admin confirms it.");
    this.name = "CallerEarnsCommissionError";
  }
}

/** v0.5.3 fix 6: a document id from the body: a non-empty string of at most 128 characters, no "/". */
const isId = (value: unknown): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= 128 && !value.includes("/");

/**
 * v0.5.3 fix 6: a refusal this route words itself, returned as written with
 * its status (unchanged from before). Any other error is unknown: logged here,
 * and answered generically.
 */
class DeliveryRefusal extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = "DeliveryRefusal";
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
    const { orderId, deliveryStatus } = body as { orderId?: unknown; deliveryStatus?: unknown };

    if (!orderId || !deliveryStatus) {
      return NextResponse.json({ error: "Missing data" }, { status: 400 });
    }
    if (!isId(orderId)) {
      return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    }

    if (typeof deliveryStatus !== "string" || !["pending", "shipped", "delivered"].includes(deliveryStatus)) {
      return NextResponse.json({ error: "Invalid delivery status" }, { status: 400 });
    }

    const orderRef = db.collection("orders").doc(orderId);

    await db.runTransaction(async (t) => {
      // SI-7: single, unconditional caller read — the first read in the
      // transaction and always before any write. It supplies `status` for both
      // branches and the role for the admin branch, so a concurrent suspension
      // or demotion aborts the write instead of slipping through.
      const callerProfile = await requireActiveCallerInTxn(t, uid);

      const txnOrderDoc = await t.get(orderRef);
      if (!txnOrderDoc.exists) {
        throw new DeliveryRefusal("Order not found", 500);
      }

      const txnOrderData = txnOrderDoc.data()!;

      // P4 (SI-11): the caller's actor for this order, derived here from the
      // caller and the order just read. Nothing in the request body chooses it.
      // A seller who is also an admin is still the seller of their own order.
      const actor = deriveDeliveryActor({ uid, roles: callerProfile.roles }, txnOrderData);
      if (!actor) {
        throw new DeliveryRefusal("Unauthorized. You are not the seller, the buyer or an admin.", 403);
      }

      // The sequence first (400), then whether this actor may make the step (403).
      const transition = validateDeliveryTransition(txnOrderData.status, txnOrderData.deliveryStatus, deliveryStatus);
      if (!transition.valid) {
        throw new DeliveryRefusal(transition.error ?? "", 400);
      }

      const permitted = validateDeliveryActor(actor, deliveryStatus);
      if (!permitted.valid) {
        throw new DeliveryRefusal(`Unauthorized. ${permitted.error}`, 403);
      }

      // Admin + client accounts cannot process order shipments or deliveries
      if (actor === "admin" && callerProfile.roles.includes("client") && !callerProfile.roles.includes("superadmin")) {
        throw new DeliveryRefusal("Unauthorized. Admin + client accounts cannot process order shipments or deliveries.", 403);
      }

      if (deliveryStatus !== "delivered") {
        // Only "shipped" gets here: both checks above refuse everything else.
        t.update(orderRef, { 
          deliveryStatus,
          updatedAt: FieldValue.serverTimestamp(),
          shippedAt: FieldValue.serverTimestamp(),
        });
        return;
      }

      // v0.5.1 fix 4 (SI-11): an admin confirming for the buyer must not be the
      // seller or a recipient of any commission on the order. The order's
      // commissions are read here, before any write. The buyer's own
      // confirmation is unchanged.
      if (actor === "admin" && txnOrderData.buyerId !== uid) {
        const commissionsSnap = await t.get(db.collection("commissions").where("orderId", "==", orderId));
        if (
          txnOrderData.sellerId === uid ||
          commissionsSnap.docs.some((d) => d.data().recipientId === uid)
        ) {
          throw new CallerEarnsCommissionError();
        }
      }

      // The shared delivery path (lib/delivery-server.ts), unchanged from the
      // branch that used to live here. The seller was refused above, so the
      // actor is the buyer or an admin.
      await deliverOrderInTxn(
        t,
        { orderId, orderRef, txnOrderDoc, txnOrderData },
        { deliveredBy: actor === "buyer" ? "buyer" : "admin", deliveredByUid: uid }
      );
    });

    return NextResponse.json({ success: true, message: "Delivery status updated" });
  } catch (error: unknown) {
    const mapped = callerErrorResponse(error);
    if (mapped) return mapped;
    if (error instanceof CallerEarnsCommissionError) {
      return NextResponse.json({ error: error.message, code: "CALLER_EARNS_COMMISSION" }, { status: 403 });
    }
    if (error instanceof DeliveryRefusal) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    // v0.5.3 fix 6: an unknown error is logged here and never sent to the client.
    console.error("Update delivery error:", error);
    return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 });
  }
}

import { NextResponse } from "next/server";
import { db, FieldValue } from "@/lib/firebase-admin";
import {
  callerErrorResponse,
  loadCaller,
  requireActiveCallerInTxn,
} from "@/lib/server-guards";
import { validateRefund } from "@/lib/order-transitions";
import { findOffer, itemSizeAndPack } from "@/lib/catalogue/sizes";

/**
 * M5.2 P5 — refund a paid order before delivery (plan §4.2, Q4a Q5a Q7a Q8a).
 *
 * Superadmin only (SI-7, SI-12). Payments are mock until M7, so this is a
 * **recorded mock refund**: nothing leaves anything real.
 *
 * One transaction, every read before any write:
 *   1. the caller, re-read as an active superadmin (SI-7);
 *   2. `refunds/refund_{orderId}` — if it exists, return it with no writes, so
 *      a retry after success is an idempotent 200, never a 409;
 *   3. the order — missing → 404; `validateRefund` → otherwise 409;
 *   4. its commissions — all must be `pending` (none credited yet), else 409;
 *   5. the purchase — missing → 409 PURCHASE_MISSING;
 *   6. each listing — a missing one is skipped and recorded, not refused.
 *      M6.4 E3a (SI-30): stock goes back to the same offer, in packs: an
 *      `{listingId}:{sizeId}` entry per offer, restored when the listing still
 *      has that offer with the item's pack size, otherwise skipped (an item from
 *      before M6.4, with no sizeId, is the `standard` size, pack 1).
 * Then: the order → refunded; each commission → reversed; each listing's stock
 * restored; the refund record; the purchase's `refundedPaise`. No wallet,
 * reward or payout document is read or written: before delivery none was ever
 * credited (plan §1A F5).
 */

class RefundError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) {
    super(message);
    this.name = "RefundError";
  }
}

const REASON_MIN = 3;
const REASON_MAX = 200;

type RefundRecord = {
  orderId: string;
  purchaseId: string;
  buyerId: string;
  sellerId: string;
  amountPaise: number;
  reason: string;
  refundedBy: string;
  provider: "mock";
  stockRestored: string[];
  stockSkipped: string[];
  createdAt: unknown;
};

/** The record as the API returns it: the document id, and `createdAt` as ISO (null until written). */
function present(id: string, data: FirebaseFirestore.DocumentData) {
  const createdAt = data.createdAt as { toDate?: () => Date } | undefined;
  return {
    id,
    ...data,
    createdAt: typeof createdAt?.toDate === "function" ? createdAt.toDate().toISOString() : null,
  };
}

export async function POST(request: Request) {
  try {
    // Fast-fail pre-check. The authoritative check is inside the transaction (SI-7).
    const caller = await loadCaller(request);
    if (!caller.ok) return caller.response;
    if (!caller.profile.roles.includes("superadmin")) {
      return NextResponse.json({ error: "Forbidden. Superadmin role required." }, { status: 403 });
    }

    const body = await request.json().catch(() => null);
    const orderId = body?.orderId;
    if (typeof orderId !== "string" || orderId.trim().length === 0 || orderId.includes("/")) {
      return NextResponse.json({ error: "A valid orderId is required.", code: "INVALID_ORDER_ID" }, { status: 400 });
    }
    const reason = typeof body?.reason === "string" ? body.reason.trim() : "";
    if (reason.length < REASON_MIN || reason.length > REASON_MAX) {
      return NextResponse.json(
        { error: `A reason of ${REASON_MIN}–${REASON_MAX} characters is required.`, code: "INVALID_REASON" },
        { status: 400 }
      );
    }

    const outcome = await db.runTransaction(async (t) => {
      // 1. SI-7: the caller first, before any other read and any write.
      await requireActiveCallerInTxn(t, caller.uid, { roles: ["superadmin"] });

      // 2. Idempotency, before any status check.
      const refundRef = db.collection("refunds").doc(`refund_${orderId}`);
      const refundSnap = await t.get(refundRef);
      if (refundSnap.exists) {
        return { alreadyRefunded: true, refund: present(refundSnap.id, refundSnap.data()!) };
      }

      // 3. The order.
      const orderRef = db.collection("orders").doc(orderId);
      const orderSnap = await t.get(orderRef);
      if (!orderSnap.exists) {
        throw new RefundError(404, "ORDER_NOT_FOUND", "Order not found.");
      }
      const order = orderSnap.data()!;
      const allowed = validateRefund(order.status, order.deliveryStatus);
      if (!allowed.valid) {
        throw new RefundError(409, "REFUND_NOT_ALLOWED", allowed.error ?? "This order cannot be refunded.");
      }
      if (!Number.isInteger(order.amountPaise) || order.amountPaise < 0) {
        throw new RefundError(409, "REFUND_NOT_ALLOWED", "This order has no valid amount.");
      }

      // 4. Its commissions: none may have been credited.
      const commissionsSnap = await t.get(db.collection("commissions").where("orderId", "==", orderId));
      const credited = commissionsSnap.docs.find((d) => d.data().status !== "pending");
      if (credited) {
        throw new RefundError(
          409,
          "REFUND_NOT_ALLOWED",
          `A commission for this order is already ${credited.data().status}; only an order whose commissions are all pending can be refunded.`
        );
      }

      // 5. The purchase.
      const purchaseId = order.purchaseId;
      if (typeof purchaseId !== "string" || purchaseId.length === 0) {
        throw new RefundError(409, "PURCHASE_MISSING", "This order has no purchase.");
      }
      const purchaseRef = db.collection("purchases").doc(purchaseId);
      const purchaseSnap = await t.get(purchaseRef);
      if (!purchaseSnap.exists) {
        throw new RefundError(409, "PURCHASE_MISSING", "This order's purchase was not found.");
      }

      // 6. The listings, one read each, packs summed per offer (listing and size).
      const packsByListing = new Map<string, Map<string, { packs: number; packSize: number }>>();
      for (const item of (order.items ?? []) as Array<{ productId?: unknown; qty?: unknown; sizeId?: unknown; packSize?: unknown }>) {
        const listingId = `${item.productId}_${order.sellerId}`;
        const qty = Number.isInteger(item.qty) && (item.qty as number) > 0 ? (item.qty as number) : 0;
        const { sizeId, packSize } = itemSizeAndPack(item);
        if (!packsByListing.has(listingId)) packsByListing.set(listingId, new Map());
        const offers = packsByListing.get(listingId)!;
        const entry = offers.get(sizeId) ?? { packs: 0, packSize };
        // Two lines of one offer with different pack sizes can't be restored as one.
        offers.set(sizeId, { packs: entry.packs + qty, packSize: entry.packSize === packSize ? packSize : Number.NaN });
      }
      const stockRestored: string[] = [];
      const stockSkipped: string[] = [];
      const restores: Array<{ ref: FirebaseFirestore.DocumentReference; packs: Record<string, number> }> = [];
      for (const [listingId, offers] of packsByListing) {
        const listingRef = db.collection("productListings").doc(listingId);
        const listingSnap = await t.get(listingRef);
        const packs: Record<string, number> = {};
        for (const [sizeId, { packs: n, packSize }] of offers) {
          const offer = listingSnap.exists ? findOffer(listingSnap.data(), sizeId) : null;
          if (offer && offer.packSize === packSize && n > 0) {
            stockRestored.push(`${listingId}:${sizeId}`);
            packs[sizeId] = n;
          } else {
            stockSkipped.push(`${listingId}:${sizeId}`);
          }
        }
        if (Object.keys(packs).length > 0) restores.push({ ref: listingRef, packs });
      }

      // Writes — none before this line.
      t.update(orderRef, {
        status: "refunded",
        refundedAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
      for (const doc of commissionsSnap.docs) {
        t.update(doc.ref, { status: "reversed", reversedAt: FieldValue.serverTimestamp() });
      }
      for (const { ref, packs } of restores) {
        const increments = Object.fromEntries(
          Object.entries(packs).map(([sizeId, n]) => [`offers.${sizeId}.availablePacks`, FieldValue.increment(n)])
        );
        t.update(ref, { ...increments, updatedAt: FieldValue.serverTimestamp() });
      }
      const record: RefundRecord = {
        orderId,
        purchaseId,
        buyerId: order.buyerId,
        sellerId: order.sellerId,
        amountPaise: order.amountPaise,
        reason,
        refundedBy: caller.uid,
        provider: "mock",
        stockRestored,
        stockSkipped,
        createdAt: FieldValue.serverTimestamp(),
      };
      t.set(refundRef, record);
      t.update(purchaseRef, { refundedPaise: FieldValue.increment(order.amountPaise) });

      return { alreadyRefunded: false, refund: present(refundRef.id, record) };
    });

    return NextResponse.json(outcome);
  } catch (error: unknown) {
    const mapped = callerErrorResponse(error);
    if (mapped) return mapped;
    if (error instanceof RefundError) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
    }
    console.error("Refund error:", error);
    const message = error instanceof Error ? error.message : "Unknown error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

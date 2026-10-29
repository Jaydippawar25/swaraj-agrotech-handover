import { FieldValue } from "firebase-admin/firestore";
import type { Order } from "./types";
import {
  DELIVERY_STATS_COLLECTIONS,
  classifyDeliveredOrder,
  deliveryStatsDocs,
  fyOfMillis,
  markerId,
  yearTotalsId,
} from "./delivery-stats-rules.mjs";

/**
 * M6.3 A2 — records a delivered order's statistics inside the delivery
 * transaction (SI-21). Called by `deliverOrderInTxn` after the existing
 * helpers, in the same read-before-write style: every read happens here, and
 * the writes come back as a function the caller runs after all reads.
 *
 * Reads, in order: `deliveryStats/order_{orderId}`, then (for a counted order)
 * `memberActivity/{buyerId}`. Writes:
 * - the marker (if it exists, nothing at all is written: idempotent);
 * - `memberActivity/{buyerId}` `{ firstDeliveredAt, firstOrderId }`, only if it
 *   doesn't exist yet (the buyer's first delivered order; never updated after);
 * - `sellerTotals/{sellerId}`: `deliveredSalesPaise` and `deliveredOrders`
 *   incremented, plus `updatedAt`.
 *
 * An order missing `buyerId`, `sellerId` or a whole-number `amountPaise` is not
 * counted: only the marker is written, `{ skipped: true, reason, createdAt }`,
 * so the delivery and the commission release are never blocked (plan Rev 4).
 *
 * The validation and document shapes live in `delivery-stats-rules.mjs`,
 * shared with the backfill script (plan A3).
 *
 * M6.4 E4 (plan §2.4.3 (a), SI-31): the marker records the financial year of
 * the delivery (the server clock now), and a counted order also merges into
 * `sellerYearTotals/{fy}_{sellerId}` — one more write, no extra read.
 * `deliverOrderInTxn` is unchanged.
 */
export async function recordDeliveryStats(
  t: FirebaseFirestore.Transaction,
  db: FirebaseFirestore.Firestore,
  order: Order
): Promise<(() => void) | null> {
  const markerRef = db.collection(DELIVERY_STATS_COLLECTIONS.marker).doc(markerId(order.id));
  const markerDoc = await t.get(markerRef);
  if (markerDoc.exists) {
    // Idempotent: this order's statistics are already recorded.
    return null;
  }

  const c = classifyDeliveredOrder(order);
  const fy = fyOfMillis(Date.now());
  const docs = deliveryStatsDocs(order.id, c, {
    now: FieldValue.serverTimestamp(),
    firstDeliveredAt: FieldValue.serverTimestamp(),
    increment: (n: number) => FieldValue.increment(n),
    fy,
  });

  if (!c.counted) {
    return () => {
      t.set(markerRef, docs.marker);
    };
  }

  const activityRef = db.collection(DELIVERY_STATS_COLLECTIONS.activity).doc(c.buyerId);
  const activityDoc = await t.get(activityRef);
  const totalsRef = db.collection(DELIVERY_STATS_COLLECTIONS.totals).doc(c.sellerId);
  const yearTotalsRef = db.collection(DELIVERY_STATS_COLLECTIONS.yearTotals).doc(yearTotalsId(fy, c.sellerId));

  return () => {
    t.set(markerRef, docs.marker);
    if (!activityDoc.exists && docs.activity) {
      t.set(activityRef, docs.activity);
    }
    if (docs.totals) {
      t.set(totalsRef, docs.totals, { merge: true });
    }
    if (docs.yearTotals) {
      t.set(yearTotalsRef, docs.yearTotals, { merge: true });
    }
  };
}

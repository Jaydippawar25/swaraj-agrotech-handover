/**
 * M6.3 A2/A3 — the delivery statistics rules, in one place.
 *
 * Plain JavaScript (ESM) so both the live delivery hook
 * (`lib/delivery-stats-server.ts`) and the backfill script
 * (`scripts/migrate/backfill-delivery-stats.mjs`, run by plain `node`) share the
 * same validation, the same skip rule and the same document shapes. Pure: no
 * Firebase import; timestamps and increments are passed in.
 *
 * M6.4 E4 (plan §2.4.3 approach (a), SI-31): a counted order also adds its
 * `amountPaise` to `sellerYearTotals/{fy}_{sellerId}` for the financial year of
 * its delivery, and the marker records that `fy`, so it is counted once.
 */

/** The server-only collections A2 writes (catch-all deny in `firestore.rules`). */
export const DELIVERY_STATS_COLLECTIONS = Object.freeze({
  marker: "deliveryStats",
  activity: "memberActivity",
  totals: "sellerTotals",
  yearTotals: "sellerYearTotals",
});

const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;

/**
 * The financial year (1 April to 31 March, IST; decision 4) of an instant:
 * `FY{yyyy}-{yy}`, e.g. 1 Apr 2026 00:00 IST → "FY2026-27", 31 Mar 2026
 * 23:59:59.999 IST → "FY2025-26". `lib/fy.ts` builds on this one copy.
 *
 * @param {number} millis
 * @returns {string}
 */
export function fyOfMillis(millis) {
  const d = new Date(millis + IST_OFFSET_MS);
  const start = d.getUTCMonth() >= 3 ? d.getUTCFullYear() : d.getUTCFullYear() - 1;
  return `FY${start}-${String((start + 1) % 100).padStart(2, "0")}`;
}

/** `sellerYearTotals/{fy}_{sellerId}`. */
export function yearTotalsId(fy, sellerId) {
  return `${fy}_${sellerId}`;
}

/** The deterministic per-order marker id (SI-21). */
export function markerId(orderId) {
  return `order_${orderId}`;
}

/** A usable document id: a non-empty string without a slash. */
function isDocId(v) {
  return typeof v === "string" && v.length > 0 && !v.includes("/");
}

/**
 * Decides whether a delivered order is counted (plan A2, Rev 4).
 *
 * @param {{ buyerId?: unknown, sellerId?: unknown, amountPaise?: unknown } | null | undefined} order
 * @returns {{ counted: true, buyerId: string, sellerId: string, amountPaise: number }
 *   | { counted: false, reason: "missing-buyerId" | "missing-sellerId" | "invalid-amountPaise" }}
 */
export function classifyDeliveredOrder(order) {
  const buyerId = order?.buyerId;
  const sellerId = order?.sellerId;
  const amountPaise = order?.amountPaise;
  if (!isDocId(buyerId)) return { counted: false, reason: "missing-buyerId" };
  if (!isDocId(sellerId)) return { counted: false, reason: "missing-sellerId" };
  if (typeof amountPaise !== "number" || !Number.isSafeInteger(amountPaise) || amountPaise < 0) {
    return { counted: false, reason: "invalid-amountPaise" };
  }
  return { counted: true, buyerId, sellerId, amountPaise };
}

/**
 * The documents A2 writes for one order. A skipped order gets only its marker.
 *
 * @template T
 * @param {string} orderId
 * @param {ReturnType<typeof classifyDeliveredOrder>} c
 * @param {{ now: T, firstDeliveredAt: T, increment: (n: number) => T, fy: string }} values
 */
export function deliveryStatsDocs(orderId, c, { now, firstDeliveredAt, increment, fy }) {
  if (!c.counted) {
    return { marker: { skipped: true, reason: c.reason, createdAt: now }, activity: null, totals: null, yearTotals: null };
  }
  return {
    marker: {
      orderId,
      buyerId: c.buyerId,
      sellerId: c.sellerId,
      amountPaise: c.amountPaise,
      fy,
      createdAt: now,
    },
    activity: { firstDeliveredAt, firstOrderId: orderId },
    totals: {
      deliveredSalesPaise: increment(c.amountPaise),
      deliveredOrders: increment(1),
      updatedAt: now,
    },
    yearTotals: yearTotalsDoc(fy, c.sellerId, c.amountPaise, { now, increment }),
  };
}

/**
 * The `sellerYearTotals` merge for one counted order.
 *
 * @template T
 * @param {string} fy
 * @param {string} sellerId
 * @param {number} amountPaise
 * @param {{ now: T, increment: (n: number) => T }} values
 */
export function yearTotalsDoc(fy, sellerId, amountPaise, { now, increment }) {
  return {
    fy,
    sellerId,
    deliveredSalesPaise: increment(amountPaise),
    deliveredOrders: increment(1),
    updatedAt: now,
  };
}

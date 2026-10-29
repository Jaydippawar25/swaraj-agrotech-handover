/**
 * M6.2 CR-2 — catalogue statistics (plan §2, Rev 4; SI-20).
 *
 * Per product: units sold in the last 30 days, and repeat buyers in the last
 * 90 days (distinct buyers who bought it in 2 or more distinct checkouts).
 * Counts only: no buyer, seller or name ever leaves this module.
 *
 * Reads the last 90 days of orders with the M6.1 admin reports' own query
 * (`ordersQuery` with `SALE_STATUSES`, through `readCapped` and its `DOC_CAP`),
 * so it uses the existing index `orders (status ASC, createdAt DESC)`. Buyer
 * and purchase ids are mapped here with this module's own field list; M6.1's
 * `OrderRow`, `toOrderRow` and `SALE_FIELDS` are untouched.
 *
 * Only **paid** orders count, as in M6.1's per-product totals (`productTotals`):
 * a refunded order is read by the shared query but not counted (plan §2, §6).
 *
 * Cached in `catalogueStats/current` (server-only: the rules' catch-all denies
 * clients) and reused for 6 hours; after that the next request recomputes and
 * overwrites it. Two concurrent recomputes are harmless: the last write wins.
 */

import { db, Timestamp } from "@/lib/firebase-admin";
import { ms, ordersQuery, readCapped, SALE_STATUSES } from "@/lib/reports/admin-server";
import { ReportDataError } from "@/lib/reports/metrics";
import { istDateOf, type ReportRange } from "@/lib/reports/range";

const DAY_MS = 24 * 60 * 60 * 1000;
export const UNITS_WINDOW_DAYS = 30;
export const REPEAT_WINDOW_DAYS = 90;
export const STATS_CACHE_MS = 6 * 60 * 60 * 1000;

/** The only order fields this module reads. */
export const STATS_FIELDS = ["buyerId", "purchaseId", "items", "status", "createdAt"];

export interface ProductStats {
  unitsSold30d: number;
  repeatBuyers90d: number;
}

export interface CatalogueStats {
  /** ISO time the numbers were computed. */
  computedAt: string;
  /** Only products with a non-zero count. */
  products: Record<string, ProductStats>;
}

/** An order as this module needs it. Never leaves the server. */
export interface StatsOrder {
  status: string;
  buyerId: string;
  purchaseId: string;
  createdAtMillis: number;
  items: Array<{ productId: string; qty: number }>;
}

function text(value: unknown, what: string): string {
  if (typeof value !== "string" || value.length === 0) throw new ReportDataError(`${what} is missing.`);
  return value;
}

/** The local mapping (plan Rev 4): one order document → `StatsOrder`. */
export function toStatsOrder(doc: FirebaseFirestore.QueryDocumentSnapshot): StatsOrder {
  const d = doc.data();
  const items = Array.isArray(d.items) ? d.items : [];
  return {
    status: String(d.status),
    buyerId: text(d.buyerId, `Order ${doc.id} buyerId`),
    purchaseId: text(d.purchaseId, `Order ${doc.id} purchaseId`),
    createdAtMillis: ms(d.createdAt),
    items: items.map((i: Record<string, unknown>) => ({
      productId: text(i.productId, `Order ${doc.id} item productId`),
      qty: i.qty as number,
    })),
  };
}

/**
 * Pure. Per product, from paid orders only:
 * - `unitsSold30d`: Σ item quantities in orders placed at or after `now − 30 days`;
 * - `repeatBuyers90d`: buyers with the product in 2+ distinct `purchaseId`s at
 *   or after `now − 90 days`. One checkout that bought it from two sellers (two
 *   orders, one purchase) counts once.
 * Products with both counts at zero are left out.
 */
export function computeProductStats(orders: readonly StatsOrder[], nowMillis: number): Record<string, ProductStats> {
  const unitsFrom = nowMillis - UNITS_WINDOW_DAYS * DAY_MS;
  const repeatFrom = nowMillis - REPEAT_WINDOW_DAYS * DAY_MS;
  const units = new Map<string, number>();
  const purchases = new Map<string, Map<string, Set<string>>>(); // product → buyer → purchases

  for (const order of orders) {
    if (order.status !== "paid") continue;
    if (order.createdAtMillis < repeatFrom || order.createdAtMillis > nowMillis) continue;
    for (const item of order.items) {
      if (!Number.isSafeInteger(item.qty) || item.qty < 0) {
        throw new ReportDataError(`An item of product ${item.productId} has an invalid quantity.`);
      }
      if (order.createdAtMillis >= unitsFrom) {
        units.set(item.productId, (units.get(item.productId) ?? 0) + item.qty);
      }
      const byBuyer = purchases.get(item.productId) ?? new Map<string, Set<string>>();
      const set = byBuyer.get(order.buyerId) ?? new Set<string>();
      set.add(order.purchaseId);
      byBuyer.set(order.buyerId, set);
      purchases.set(item.productId, byBuyer);
    }
  }

  const result: Record<string, ProductStats> = {};
  for (const productId of new Set([...units.keys(), ...purchases.keys()])) {
    const unitsSold30d = units.get(productId) ?? 0;
    let repeatBuyers90d = 0;
    for (const set of purchases.get(productId)?.values() ?? []) if (set.size >= 2) repeatBuyers90d += 1;
    if (unitsSold30d > 0 || repeatBuyers90d > 0) result[productId] = { unitsSold30d, repeatBuyers90d };
  }
  return result;
}

/** The last `days` days up to and including `now`, as the report query range. */
export function rollingRange(nowMillis: number, days: number): ReportRange {
  const fromMillis = nowMillis - days * DAY_MS;
  return { from: istDateOf(fromMillis), to: istDateOf(nowMillis), fromMillis, toMillis: nowMillis + 1, days };
}

const cacheRef = () => db.collection("catalogueStats").doc("current");

function isProducts(value: unknown): value is Record<string, ProductStats> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

/**
 * The cached stats when under 6 hours old; otherwise recomputed (one capped
 * read of 90 days of orders) and written back. Throws `ReportCapError` over the
 * cap and `ReportDataError` on corrupt data — never zeros.
 */
export async function getCatalogueStats(nowMillis: number = Date.now()): Promise<CatalogueStats> {
  const snap = await cacheRef().get();
  if (snap.exists) {
    const data = snap.data() ?? {};
    const computedMillis = (data.computedAt as { toMillis?: () => number } | undefined)?.toMillis?.();
    const age = typeof computedMillis === "number" ? nowMillis - computedMillis : Number.NaN;
    if (age >= 0 && age < STATS_CACHE_MS && isProducts(data.products)) {
      return { computedAt: new Date(computedMillis!).toISOString(), products: data.products };
    }
  }

  const docs = await readCapped(ordersQuery(rollingRange(nowMillis, REPEAT_WINDOW_DAYS), SALE_STATUSES), "orders", STATS_FIELDS);
  const products = computeProductStats(docs.map(toStatsOrder), nowMillis);
  await cacheRef().set({ computedAt: Timestamp.fromMillis(nowMillis), products });
  return { computedAt: new Date(nowMillis).toISOString(), products };
}

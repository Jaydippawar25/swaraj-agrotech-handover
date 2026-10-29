/**
 * M6.1 R2 — the admin report sections (plan §5.1 R2, Rev 5: one section per request).
 *
 * Server-only (Admin SDK). Every number comes from the pure functions in
 * `./metrics`; this file only reads Firestore, maps documents to plain rows and
 * shapes each section's response. Nothing here writes.
 *
 * Reads:
 *   - every date filter is a half-open `[from, to)` range of Firestore
 *     Timestamps built from the IST range (`./range`);
 *   - before reading documents, a `count()` of the same query runs; over
 *     `DOC_CAP` the section is refused with `ReportCapError` and nothing is read;
 *   - only the fields a section needs are read (`select(...)`).
 *
 * Indexes (real Firestore; the emulator does not enforce composites):
 *   - orders: `status ==` or `status in`, `createdAt` range, `orderBy(createdAt desc)`
 *     → the existing `orders (status ASC, createdAt DESC)`;
 *   - users, commissions, payouts by `createdAt`, rankRewards by `unlockedAt` or `decidedAt`:
 *     a range on one field → automatic single-field indexes;
 *   - client totals: `roles array-contains`, `status ==` → the existing
 *     `users (roles CONTAINS, status ASC)`.
 */

import { db, Timestamp } from "@/lib/firebase-admin";
import { millisOf } from "@/lib/delivery-config";
import {
  addSale,
  bucketizeInto,
  commissionSummary,
  compare,
  fulfilmentCounts,
  fulfilmentTimings,
  newClients,
  payoutSummary,
  productTotals,
  salesKpis,
  sellerTotals,
  sumSeries,
  countSeries,
  topN,
  isSale,
  ReportDataError,
  type CommissionRow,
  type OrderRow,
  type PayoutRow,
  type SalesKpis,
  type SeriesPoint,
  type UserRow,
} from "./metrics";
import { buckets, istDateOf, previousRange, shiftBuckets, type Bucket, type Granularity, type ReportRange } from "./range";
import { ranksReport, toRankRewardRow } from "./ranks-metrics";
import { readMoneySettings } from "@/lib/money-settings-server";
import { storedSteps } from "@/lib/ranks/config";

/** The most documents one section may read from one query (plan §2). */
export const DOC_CAP = 20_000;

export const ADMIN_SECTIONS = ["summary", "sales", "fulfilment", "products", "sellers", "network"] as const;
// M6.3: "ranks" (UX §2.10) replaced "rewards", the removed units-sold system's section.
export const SUPERADMIN_SECTIONS = ["commissions", "payouts", "ranks"] as const;
export type AdminSection = (typeof ADMIN_SECTIONS)[number] | (typeof SUPERADMIN_SECTIONS)[number];

export function isAdminSection(value: unknown): value is AdminSection {
  return (
    typeof value === "string" &&
    ((ADMIN_SECTIONS as readonly string[]).includes(value) || (SUPERADMIN_SECTIONS as readonly string[]).includes(value))
  );
}

export function isSuperadminSection(section: AdminSection): boolean {
  return (SUPERADMIN_SECTIONS as readonly string[]).includes(section);
}

/** A section whose query matched more than `DOC_CAP` documents. Nothing was read. */
export class ReportCapError extends Error {
  readonly code = "RANGE_TOO_LARGE";
  constructor(
    readonly collection: string,
    readonly count: number
  ) {
    super(`${collection}: ${count} records match this range, more than the ${DOC_CAP} one report can read. Choose a shorter range.`);
    this.name = "ReportCapError";
  }
}

type Query = FirebaseFirestore.Query;

/** `count()` first; read the documents only when the count is within the cap. */
export async function readCapped(query: Query, collection: string, fields: string[]) {
  const count = (await query.count().get()).data().count;
  if (count > DOC_CAP) throw new ReportCapError(collection, count);
  return (await query.select(...fields).get()).docs;
}

export function inRange(query: Query, field: string, range: ReportRange): Query {
  return query
    .where(field, ">=", Timestamp.fromMillis(range.fromMillis))
    .where(field, "<", Timestamp.fromMillis(range.toMillis));
}

/** Orders placed in the range with the given status(es), newest first — index `orders (status, createdAt DESC)`. */
export function ordersQuery(range: ReportRange, statuses: readonly string[]): Query {
  const base = db.collection("orders");
  const byStatus = statuses.length === 1 ? base.where("status", "==", statuses[0]) : base.where("status", "in", statuses);
  return inRange(byStatus, "createdAt", range).orderBy("createdAt", "desc");
}

/** A Timestamp field in milliseconds; a matched range field always has one. */
export function ms(value: unknown): number {
  const m = millisOf(value);
  if (m === null) throw new ReportDataError("A document in the range has no readable timestamp.");
  return m;
}

export function toOrderRow(doc: FirebaseFirestore.QueryDocumentSnapshot): OrderRow {
  const d = doc.data();
  const items = Array.isArray(d.items) ? d.items : [];
  return {
    id: doc.id,
    status: d.status,
    deliveryStatus: d.deliveryStatus,
    amountPaise: d.amountPaise,
    createdAtMillis: ms(d.createdAt),
    sellerId: d.sellerId,
    items: items.map((i: Record<string, unknown>) => ({
      productId: String(i.productId),
      name: typeof i.nameSnapshot === "string" ? i.nameSnapshot : undefined,
      qty: i.qty as number,
      pricePaise: i.pricePaiseSnapshot as number,
    })),
  };
}

export const SALE_STATUSES = ["paid", "refunded"] as const;
const SALE_FIELDS = ["status", "deliveryStatus", "amountPaise", "createdAt", "items"];

async function saleOrders(range: ReportRange): Promise<OrderRow[]> {
  return (await readCapped(ordersQuery(range, SALE_STATUSES), "orders", SALE_FIELDS)).map(toOrderRow);
}

// ---- response shapes ----------------------------------------------------

export interface SeriesRow {
  key: string;
  label: string;
  from: string;
  to: string;
  rangeLabel: string;
  partial: boolean;
}

export function seriesRows<V extends object>(points: SeriesPoint<V>[]): Array<SeriesRow & V> {
  return points.map(({ bucket, value }) => ({ ...bucketFields(bucket), ...value }));
}

function bucketFields(b: Bucket): SeriesRow {
  return { key: b.key, label: b.label, from: b.from, to: b.to, rangeLabel: b.rangeLabel, partial: b.partial };
}

const KPI_KEYS = ["grossPaise", "refundsPaise", "netPaise", "deliveredPaise", "orders", "aovPaise", "units"] as const;

// ---- sections -----------------------------------------------------------

/**
 * The IST date of the oldest document a query finds (ordered by `field`
 * ascending, one document read), or null when it finds none.
 */
export async function oldestDate(query: Query, field: string): Promise<string | null> {
  const snap = await query.orderBy(field, "asc").limit(1).select(field).get();
  if (snap.empty) return null;
  return istDateOf(ms(snap.docs[0].data()[field]));
}

/**
 * KPIs for this period and the previous one, with the change for each, and
 * `dataStartDate` — the IST date of the oldest order (any status), so the page
 * can say "no earlier data" instead of comparing with a period before the
 * data began (B5b fix). Single-field index on `orders.createdAt`.
 */
export async function summarySection(range: ReportRange) {
  const prev = previousRange(range);
  const [current, previous, dataStartDate] = await Promise.all([
    saleOrders(range),
    saleOrders(prev),
    oldestDate(db.collection("orders"), "createdAt"),
  ]);
  const now = salesKpis(current);
  const before = salesKpis(previous);
  const change = Object.fromEntries(KPI_KEYS.map((k) => [k, compare(now[k], before[k])])) as Record<
    (typeof KPI_KEYS)[number],
    ReturnType<typeof compare>
  >;
  return { current: now, previous: before, change, previousRange: { from: prev.from, to: prev.to }, dataStartDate };
}

/** Net sales and orders per bucket, the previous period aligned bucket for bucket, and the breakdown. */
export async function salesSection(range: ReportRange, granularity: Granularity) {
  const prev = previousRange(range);
  const [current, previous] = await Promise.all([saleOrders(range), saleOrders(prev)]);
  const list = buckets(range, granularity);
  const zero = () => ({ netPaise: 0, orders: 0 });
  const k: SalesKpis = salesKpis(current);
  return {
    breakdown: { grossPaise: k.grossPaise, refundsPaise: k.refundsPaise, netPaise: k.netPaise, deliveredPaise: k.deliveredPaise },
    series: seriesRows(bucketizeInto(current.filter(isSale), list, (o) => o.createdAtMillis, zero, addSale)),
    previous: {
      from: prev.from,
      to: prev.to,
      series: seriesRows(
        bucketizeInto(previous.filter(isSale), shiftBuckets(list, range.days), (o) => o.createdAtMillis, zero, addSale)
      ),
    },
  };
}

/** Paid orders by delivery status, and the order → shipped / shipped → delivered averages (D6). */
export async function fulfilmentSection(range: ReportRange) {
  const docs = await readCapped(ordersQuery(range, ["paid"]), "orders", [
    "status",
    "deliveryStatus",
    "createdAt",
    "shippedAt",
    "deliveredAt",
  ]);
  const rows = docs.map((doc) => {
    const d = doc.data();
    return {
      id: doc.id,
      status: d.status as string,
      deliveryStatus: d.deliveryStatus as string | undefined,
      amountPaise: 0,
      createdAtMillis: ms(d.createdAt),
      shippedAtMillis: millisOf(d.shippedAt),
      deliveredAtMillis: millisOf(d.deliveredAt),
    };
  });
  return { counts: fulfilmentCounts(rows), timings: fulfilmentTimings(rows) };
}

/** Top 10 products by units and by net sales (paid orders). */
export async function productsSection(range: ReportRange) {
  const docs = await readCapped(ordersQuery(range, ["paid"]), "orders", ["status", "createdAt", "items"]);
  const totals = productTotals(docs.map((doc) => ({ ...toOrderRow(doc), amountPaise: 0 })));
  return {
    byUnits: topN(totals, 10, (p) => p.units, (p) => p.name),
    byNetSales: topN(totals, 10, (p) => p.netPaise, (p) => p.name),
  };
}

/** Top 10 sellers by net sales, names joined in one getAll. */
export async function sellersSection(range: ReportRange) {
  const docs = await readCapped(ordersQuery(range, ["paid"]), "orders", [
    "status",
    "createdAt",
    "sellerId",
    "amountPaise",
    "items",
  ]);
  const top = topN(sellerTotals(docs.map(toOrderRow)), 10, (s) => s.netPaise, (s) => s.sellerId);
  const names = new Map<string, string>();
  if (top.length > 0) {
    const snaps = await db.getAll(...top.map((s) => db.collection("users").doc(s.sellerId)));
    for (const snap of snaps) {
      const name = snap.exists ? snap.data()?.name : undefined;
      if (typeof name === "string" && name.length > 0) names.set(snap.id, name);
    }
  }
  return { top: top.map((s) => ({ ...s, name: names.get(s.sellerId) ?? null })) };
}

/** New clients per bucket (by sign-up date), and today's active and suspended client totals. */
export async function networkSection(range: ReportRange, granularity: Granularity) {
  const users = db.collection("users");
  const [docs, active, suspended] = await Promise.all([
    readCapped(inRange(users, "createdAt", range), "users", ["roles", "createdAt"]),
    users.where("roles", "array-contains", "client").where("status", "==", "active").count().get(),
    users.where("roles", "array-contains", "client").where("status", "==", "suspended").count().get(),
  ]);
  const rows: UserRow[] = docs.map((doc) => {
    const d = doc.data();
    return { roles: Array.isArray(d.roles) ? d.roles : [], createdAtMillis: ms(d.createdAt) };
  });
  const clients = newClients(rows);
  return {
    newClients: clients.length,
    series: seriesRows(countSeries(clients, range, granularity, (u) => u.createdAtMillis).map((p) => ({
      bucket: p.bucket,
      value: { newClients: p.value },
    }))),
    activeClients: active.data().count,
    suspendedClients: suspended.data().count,
  };
}

/** Commission by status and by position (Seller, L1–L4), and the amount created per bucket (all statuses). */
export async function commissionsSection(range: ReportRange, granularity: Granularity) {
  const docs = await readCapped(inRange(db.collection("commissions"), "createdAt", range), "commissions", [
    "status",
    "sponsorPosition",
    "amountPaise",
    "createdAt",
  ]);
  const rows: CommissionRow[] = docs.map((doc) => {
    const d = doc.data();
    return { status: d.status, sponsorPosition: d.sponsorPosition, amountPaise: d.amountPaise, createdAtMillis: ms(d.createdAt) };
  });
  const summary = commissionSummary(rows);
  return {
    ...summary,
    series: seriesRows(
      sumSeries(rows, range, granularity, (r) => r.createdAtMillis, (r) => r.amountPaise).map((p) => ({
        bucket: p.bucket,
        value: { amountPaise: p.value },
      }))
    ),
  };
}

/** Payouts by status, and the amount requested per bucket (all statuses, by request date). */
export async function payoutsSection(range: ReportRange, granularity: Granularity) {
  const docs = await readCapped(inRange(db.collection("payouts"), "createdAt", range), "payouts", [
    "status",
    "amountPaise",
    "createdAt",
  ]);
  const rows: PayoutRow[] = docs.map((doc) => {
    const d = doc.data();
    return { status: d.status, amountPaise: d.amountPaise, createdAtMillis: ms(d.createdAt) };
  });
  const summary = payoutSummary(rows);
  return {
    ...summary,
    series: seriesRows(
      sumSeries(rows, range, granularity, (r) => r.createdAtMillis, (r) => r.amountPaise).map((p) => ({
        bucket: p.bucket,
        value: { amountPaise: p.value },
      }))
    ),
  };
}

/**
 * M6.3 D4 — rank rewards in the period (UX §2.10, plan A7 Q6a): unlocks by
 * `unlockedAt`, decisions (credited, handed over, not approved) by
 * `decidedAt`, and what is waiting now. Each read is one range or equality
 * filter (automatic single-field indexes) under the document cap; the counting
 * is `ranksReport`.
 */
export async function ranksSection(range: ReportRange) {
  const col = db.collection("rankRewards");
  const fields = ["stepId", "snapshot", "status"];
  const [unlocked, decided, pending, settings] = await Promise.all([
    readCapped(inRange(col, "unlockedAt", range), "rankRewards", fields),
    readCapped(inRange(col, "decidedAt", range), "rankRewards", fields),
    readCapped(col.where("status", "==", "pending"), "rankRewards", fields),
    readMoneySettings("ranks"),
  ]);
  const rows = (docs: FirebaseFirestore.QueryDocumentSnapshot[]) => docs.map((d) => toRankRewardRow(d.data()));
  return ranksReport(rows(unlocked), rows(decided), rows(pending), storedSteps(settings).map((s) => ({ id: s.id, name: s.name })));
}

/** Dispatches one section. */
export function runSection(section: AdminSection, range: ReportRange, granularity: Granularity) {
  switch (section) {
    case "summary":
      return summarySection(range);
    case "sales":
      return salesSection(range, granularity);
    case "fulfilment":
      return fulfilmentSection(range);
    case "products":
      return productsSection(range);
    case "sellers":
      return sellersSection(range);
    case "network":
      return networkSection(range, granularity);
    case "commissions":
      return commissionsSection(range, granularity);
    case "payouts":
      return payoutsSection(range, granularity);
    case "ranks":
      return ranksSection(range);
  }
}

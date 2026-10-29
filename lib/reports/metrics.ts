/**
 * M6.1 R1 — report metrics (plan §2, the metric definitions, Q10a).
 *
 * Pure functions over plain rows, so they are tested without Firestore. The
 * report routes read documents, map them to these rows (timestamps as UTC
 * milliseconds) and call these; nothing here reads, writes or formats.
 *
 * Money is integer paise throughout. A counted row whose amount or quantity is
 * not a whole number ≥ 0 throws `ReportDataError` rather than being skipped or
 * rounded: a report that silently drops money is the I-30 failure again, so
 * the route turns this into a 500.
 *
 * Every sales metric is by **order date** (`createdAt`, Q3a); a refunded order
 * counts in the period it was placed (Q10a), so Net = Gross − Refunds holds for
 * every period.
 */

import { buckets, type Bucket, type Granularity, type ReportRange } from "./range";

export class ReportDataError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ReportDataError";
  }
}

// ---- rows ---------------------------------------------------------------

export interface OrderItemRow {
  productId: string;
  name?: string;
  qty: number;
  pricePaise: number;
}

export interface OrderRow {
  id: string;
  status: string;
  deliveryStatus?: string;
  amountPaise: number;
  createdAtMillis: number;
  sellerId?: string;
  items?: OrderItemRow[];
}

export interface CommissionRow {
  status: string;
  /** 1 = the seller, 2–5 = sponsors L1–L4. */
  sponsorPosition: number;
  amountPaise: number;
  createdAtMillis: number;
}

export interface PayoutRow {
  status: string;
  amountPaise: number;
  createdAtMillis: number;
}

export interface UserRow {
  roles: readonly string[];
  createdAtMillis: number;
}

// ---- integer guards -----------------------------------------------------

function wholePaise(value: unknown, what: string): number {
  if (!Number.isSafeInteger(value) || (value as number) < 0) {
    throw new ReportDataError(`${what} is not a whole number of paise ≥ 0.`);
  }
  return value as number;
}

function wholeQty(value: unknown, what: string): number {
  if (!Number.isSafeInteger(value) || (value as number) < 0) {
    throw new ReportDataError(`${what} is not a whole quantity ≥ 0.`);
  }
  return value as number;
}

/** `numerator / denominator` rounded half up, for integers ≥ 0 and a denominator > 0. */
export function divideRoundHalfUp(numerator: number, denominator: number): number {
  return Math.floor((2 * numerator + denominator) / (2 * denominator));
}

// ---- sales (orders) -----------------------------------------------------

/** An order is a sale when it was paid; a refunded order was paid first. */
export function isSale(order: Pick<OrderRow, "status">): boolean {
  return order.status === "paid" || order.status === "refunded";
}

export interface SalesKpis {
  /** Σ amount of paid + refunded orders. */
  grossPaise: number;
  /** Σ amount of refunded orders. */
  refundsPaise: number;
  /** Gross − Refunds = Σ amount of paid orders. */
  netPaise: number;
  /** Net sales already delivered (the commission-earning part). */
  deliveredPaise: number;
  /** Count of paid + refunded orders. Pending, failed and cancelled are not orders. */
  orders: number;
  /** Count of paid orders (the AOV denominator). */
  paidOrders: number;
  /** Net ÷ paid orders, rounded half up to whole paise; null when there are no paid orders. */
  aovPaise: number | null;
  /** Σ item quantities of paid orders. */
  units: number;
}

export function salesKpis(orders: readonly OrderRow[]): SalesKpis {
  let grossPaise = 0;
  let refundsPaise = 0;
  let deliveredPaise = 0;
  let count = 0;
  let paidOrders = 0;
  let units = 0;

  for (const order of orders) {
    if (!isSale(order)) continue;
    const amount = wholePaise(order.amountPaise, `Order ${order.id} amountPaise`);
    count += 1;
    grossPaise += amount;
    if (order.status === "refunded") {
      refundsPaise += amount;
      continue;
    }
    paidOrders += 1;
    if (order.deliveryStatus === "delivered") deliveredPaise += amount;
    for (const item of order.items ?? []) {
      units += wholeQty(item.qty, `Order ${order.id} item ${item.productId} qty`);
    }
  }

  const netPaise = grossPaise - refundsPaise;
  return {
    grossPaise,
    refundsPaise,
    netPaise,
    deliveredPaise,
    orders: count,
    paidOrders,
    aovPaise: paidOrders === 0 ? null : divideRoundHalfUp(netPaise, paidOrders),
    units,
  };
}

/** Paid orders in the range by delivery status (the fulfilment section). */
export function fulfilmentCounts(orders: readonly OrderRow[]): { pending: number; shipped: number; delivered: number } {
  const counts = { pending: 0, shipped: 0, delivered: 0 };
  for (const order of orders) {
    if (order.status !== "paid") continue;
    const delivery = order.deliveryStatus ?? "pending";
    if (delivery === "shipped" || delivery === "delivered") counts[delivery] += 1;
    else counts.pending += 1;
  }
  return counts;
}

// ---- time series --------------------------------------------------------

export interface SeriesPoint<V> {
  bucket: Bucket;
  value: V;
}

/**
 * Sums rows into the range's buckets (every bucket present, empty ones at the
 * initial value). A row outside `[fromMillis, toMillis)` is not counted: the
 * caller queried that range, so such a row can only be a boundary mismatch,
 * and the tests pin that it never lands in an edge bucket.
 */
export function bucketize<R, V>(
  rows: readonly R[],
  range: ReportRange,
  granularity: Granularity,
  timeOf: (row: R) => number,
  initial: () => V,
  add: (acc: V, row: R) => V
): SeriesPoint<V>[] {
  return bucketizeInto(rows, buckets(range, granularity), timeOf, initial, add);
}

/**
 * `bucketize` over a given bucket list (e.g. `shiftBuckets(...)` for the
 * previous period). A row outside every bucket is not counted.
 */
export function bucketizeInto<R, V>(
  rows: readonly R[],
  list: readonly Bucket[],
  timeOf: (row: R) => number,
  initial: () => V,
  add: (acc: V, row: R) => V
): SeriesPoint<V>[] {
  const points = list.map((bucket) => ({ bucket, value: initial() }));
  for (const row of rows) {
    const t = timeOf(row);
    // Buckets are contiguous and few (≤ 366), so a scan is fine.
    const point = points.find((p) => t >= p.bucket.startMillis && t < p.bucket.endMillis);
    if (point) point.value = add(point.value, row);
  }
  return points;
}

/** The per-order accumulator behind `salesSeries`: net (paid only) and the order count (paid + refunded). */
export function addSale(acc: { netPaise: number; orders: number }, o: OrderRow): { netPaise: number; orders: number } {
  return {
    netPaise: acc.netPaise + (o.status === "paid" ? wholePaise(o.amountPaise, `Order ${o.id} amountPaise`) : 0),
    orders: acc.orders + 1,
  };
}

/** Net sales and order count per bucket, by order date. */
export function salesSeries(
  orders: readonly OrderRow[],
  range: ReportRange,
  granularity: Granularity
): SeriesPoint<{ netPaise: number; orders: number }>[] {
  return bucketize(orders.filter(isSale), range, granularity, (o) => o.createdAtMillis, () => ({ netPaise: 0, orders: 0 }), addSale);
}

export interface FulfilmentTimingRow {
  createdAtMillis: number;
  shippedAtMillis?: number | null;
  deliveredAtMillis?: number | null;
}

const roundTenth = (n: number) => Math.round(n * 10) / 10;

/**
 * Average days from order to shipped, and from shipped to delivered, to one
 * decimal. Only orders that have both ends count as samples (orders shipped
 * before M5.2 have no `shippedAt`); with no samples the average is null. The
 * first leg starts at the **order date** — no payment timestamp exists (D6).
 * A negative duration is corrupt data and throws.
 */
export function fulfilmentTimings(rows: readonly FulfilmentTimingRow[]): {
  avgOrderToShippedDays: number | null;
  orderToShippedSamples: number;
  avgShippedToDeliveredDays: number | null;
  shippedToDeliveredSamples: number;
} {
  const DAY = 24 * 60 * 60 * 1000;
  let toShipped = 0;
  let toShippedN = 0;
  let toDelivered = 0;
  let toDeliveredN = 0;
  for (const row of rows) {
    if (row.shippedAtMillis != null) {
      const d = row.shippedAtMillis - row.createdAtMillis;
      if (d < 0) throw new ReportDataError("An order was shipped before it was placed.");
      toShipped += d;
      toShippedN += 1;
      if (row.deliveredAtMillis != null) {
        const e = row.deliveredAtMillis - row.shippedAtMillis;
        if (e < 0) throw new ReportDataError("An order was delivered before it was shipped.");
        toDelivered += e;
        toDeliveredN += 1;
      }
    }
  }
  return {
    avgOrderToShippedDays: toShippedN === 0 ? null : roundTenth(toShipped / toShippedN / DAY),
    orderToShippedSamples: toShippedN,
    avgShippedToDeliveredDays: toDeliveredN === 0 ? null : roundTenth(toDelivered / toDeliveredN / DAY),
    shippedToDeliveredSamples: toDeliveredN,
  };
}

/** A count per bucket (new clients, unlocks, …). */
export function countSeries<R>(
  rows: readonly R[],
  range: ReportRange,
  granularity: Granularity,
  timeOf: (row: R) => number
): SeriesPoint<number>[] {
  return bucketize(rows, range, granularity, timeOf, () => 0, (n) => n + 1);
}

/** A paise sum per bucket. */
export function sumSeries<R>(
  rows: readonly R[],
  range: ReportRange,
  granularity: Granularity,
  timeOf: (row: R) => number,
  paiseOf: (row: R) => number
): SeriesPoint<number>[] {
  return bucketize(rows, range, granularity, timeOf, () => 0, (sum, r) => sum + wholePaise(paiseOf(r), "Amount"));
}

// ---- top N --------------------------------------------------------------

/**
 * The `n` highest by `score`, ties broken by `tieKey` ascending, so the same
 * data always gives the same table.
 */
export function topN<T>(items: readonly T[], n: number, score: (item: T) => number, tieKey: (item: T) => string): T[] {
  return [...items]
    .sort((a, b) => score(b) - score(a) || (tieKey(a) < tieKey(b) ? -1 : tieKey(a) > tieKey(b) ? 1 : 0))
    .slice(0, Math.max(0, n));
}

export interface ProductTotal {
  productId: string;
  name: string;
  units: number;
  netPaise: number;
}

/** Units and net sales per product, over paid orders (qty × the price snapshot). */
export function productTotals(orders: readonly OrderRow[]): ProductTotal[] {
  const totals = new Map<string, ProductTotal>();
  for (const order of orders) {
    if (order.status !== "paid") continue;
    for (const item of order.items ?? []) {
      const qty = wholeQty(item.qty, `Order ${order.id} item ${item.productId} qty`);
      const price = wholePaise(item.pricePaise, `Order ${order.id} item ${item.productId} price`);
      const row = totals.get(item.productId) ?? {
        productId: item.productId,
        name: item.name ?? item.productId,
        units: 0,
        netPaise: 0,
      };
      row.units += qty;
      row.netPaise += qty * price;
      totals.set(item.productId, row);
    }
  }
  return [...totals.values()];
}

export interface SellerTotal {
  sellerId: string;
  orders: number;
  units: number;
  netPaise: number;
}

/** Orders, units and net sales per seller, over paid orders. Names are joined by the route. */
export function sellerTotals(orders: readonly OrderRow[]): SellerTotal[] {
  const totals = new Map<string, SellerTotal>();
  for (const order of orders) {
    if (order.status !== "paid" || !order.sellerId) continue;
    const row = totals.get(order.sellerId) ?? { sellerId: order.sellerId, orders: 0, units: 0, netPaise: 0 };
    row.orders += 1;
    row.netPaise += wholePaise(order.amountPaise, `Order ${order.id} amountPaise`);
    for (const item of order.items ?? []) {
      row.units += wholeQty(item.qty, `Order ${order.id} item ${item.productId} qty`);
    }
    totals.set(order.sellerId, row);
  }
  return [...totals.values()];
}

// ---- commissions, payouts, users ---------------------------------------

export interface CountAndPaise {
  count: number;
  amountPaise: number;
}

const zero = (): CountAndPaise => ({ count: 0, amountPaise: 0 });

export const COMMISSION_STATUSES = ["pending", "available", "reversed"] as const;
export type CommissionStatus = (typeof COMMISSION_STATUSES)[number];

/** Position 1 is the seller; 2–5 are the sponsors L1–L4. */
export function positionLabel(position: number): string {
  return position === 1 ? "Seller" : `L${position - 1}`;
}

export interface CommissionSummary {
  totalPaise: number;
  byStatus: Record<CommissionStatus, CountAndPaise>;
  /** Positions 1–5 in order, every one present. */
  byPosition: Array<{ position: number; label: string } & CountAndPaise>;
}

export function commissionSummary(rows: readonly CommissionRow[]): CommissionSummary {
  const byStatus = { pending: zero(), available: zero(), reversed: zero() };
  const byPosition = [1, 2, 3, 4, 5].map((position) => ({ position, label: positionLabel(position), ...zero() }));
  let totalPaise = 0;

  for (const row of rows) {
    if (!(COMMISSION_STATUSES as readonly string[]).includes(row.status)) {
      throw new ReportDataError(`Unknown commission status: ${row.status}`);
    }
    if (!Number.isInteger(row.sponsorPosition) || row.sponsorPosition < 1 || row.sponsorPosition > 5) {
      throw new ReportDataError(`Commission position out of range: ${row.sponsorPosition}`);
    }
    const amount = wholePaise(row.amountPaise, "Commission amountPaise");
    const status = byStatus[row.status as CommissionStatus];
    status.count += 1;
    status.amountPaise += amount;
    const position = byPosition[row.sponsorPosition - 1];
    position.count += 1;
    position.amountPaise += amount;
    totalPaise += amount;
  }
  return { totalPaise, byStatus, byPosition };
}

export const PAYOUT_STATUSES = ["requested", "approved", "completed", "rejected"] as const;
export type PayoutStatus = (typeof PAYOUT_STATUSES)[number];

export function payoutSummary(rows: readonly PayoutRow[]): {
  totalPaise: number;
  byStatus: Record<PayoutStatus, CountAndPaise>;
} {
  const byStatus = { requested: zero(), approved: zero(), completed: zero(), rejected: zero() };
  let totalPaise = 0;
  for (const row of rows) {
    if (!(PAYOUT_STATUSES as readonly string[]).includes(row.status)) {
      throw new ReportDataError(`Unknown payout status: ${row.status}`);
    }
    const amount = wholePaise(row.amountPaise, "Payout amountPaise");
    byStatus[row.status as PayoutStatus].count += 1;
    byStatus[row.status as PayoutStatus].amountPaise += amount;
    totalPaise += amount;
  }
  return { totalPaise, byStatus };
}

/** Users holding the `client` role (whatever else they hold), for "new clients". */
export function newClients<U extends UserRow>(users: readonly U[]): U[] {
  return users.filter((u) => u.roles.includes("client"));
}

// ---- comparison ---------------------------------------------------------

/**
 * Current vs the previous period: the difference, and the ratio of change
 * (0.25 = +25 %). The ratio is null when there is nothing to compare against
 * (previous is 0 or either side is missing), never Infinity or NaN.
 */
export function compare(
  current: number | null,
  previous: number | null
): { delta: number | null; ratio: number | null } {
  if (current === null || previous === null) return { delta: null, ratio: null };
  const delta = current - previous;
  return { delta, ratio: previous === 0 ? null : delta / previous };
}

// ---- client reports (M6.1 B5, plan R4) ----------------------------------

export interface WalletRow {
  type: string;
  /** As stored: commission, reversal, rank-reward and pool credits are ≥ 0; a withdrawal is stored negative. */
  amountPaise: number;
  createdAtMillis: number;
}

export const WALLET_TYPES = ["commission", "withdrawal", "reversal", "rank_reward", "admin_pool"] as const;
export type WalletType = (typeof WALLET_TYPES)[number];

/**
 * Money in and out of the wallet. Credits are commissions, payout reversals,
 * rank rewards and Special admin pool shares (M6.3, each in its own row);
 * debits are withdrawals (stored as negative amounts, reported here as
 * positive). A row with the wrong sign or an unknown type is corrupt data
 * and throws, like every other amount in a report.
 */
export function walletMovement(rows: readonly WalletRow[]): {
  creditsPaise: number;
  debitsPaise: number;
  netPaise: number;
  byType: Record<WalletType, CountAndPaise>;
} {
  const byType = { commission: zero(), withdrawal: zero(), reversal: zero(), rank_reward: zero(), admin_pool: zero() };
  for (const row of rows) {
    if (!(WALLET_TYPES as readonly string[]).includes(row.type)) {
      throw new ReportDataError(`Unknown wallet transaction type: ${row.type}`);
    }
    if (!Number.isSafeInteger(row.amountPaise)) {
      throw new ReportDataError("Wallet amountPaise is not a whole number of paise.");
    }
    const debit = row.type === "withdrawal";
    if (debit ? row.amountPaise > 0 : row.amountPaise < 0) {
      throw new ReportDataError(`A ${row.type} wallet transaction has the wrong sign.`);
    }
    const entry = byType[row.type as WalletType];
    entry.count += 1;
    entry.amountPaise += Math.abs(row.amountPaise);
  }
  const creditsPaise =
    byType.commission.amountPaise +
    byType.reversal.amountPaise +
    byType.rank_reward.amountPaise +
    byType.admin_pool.amountPaise;
  const debitsPaise = byType.withdrawal.amountPaise;
  return { creditsPaise, debitsPaise, netPaise: creditsPaise - debitsPaise, byType };
}

/** Commission earned = pending + available created in the range; its pending part is reported too (UX change 5). */
export function commissionEarned(rows: readonly CommissionRow[]): { earnedPaise: number; pendingPaise: number } {
  const s = commissionSummary(rows);
  return {
    earnedPaise: s.byStatus.pending.amountPaise + s.byStatus.available.amountPaise,
    pendingPaise: s.byStatus.pending.amountPaise,
  };
}

/** A team level is shown only with at least this many members (UX approval change 1, plan R4). */
export const TEAM_MIN_MEMBERS = 3;

export type TeamLevel =
  | { level: number; label: string; members: number; teamSalesPaise: number }
  | { level: number; label: string; members: number; teamSalesPaise: null; hidden: "too_few_members" };

/** Whether a level with `members` people may show its sales. */
export function isLevelVisible(members: number): boolean {
  return members >= TEAM_MIN_MEMBERS;
}

/**
 * The team table under the privacy rule. A level with fewer than 3 members
 * sends its member count and nothing else: `teamSalesPaise: null` and
 * `hidden: "too_few_members"`. The total adds the visible levels only, so a
 * total minus the visible levels can never reveal a hidden one (D12).
 * `salesOf` is asked only for visible levels.
 */
export function teamLevels(
  members: readonly number[],
  salesOf: (levelIndex: number) => number
): { levels: TeamLevel[]; visibleTeamSalesPaise: number; hiddenLevels: number[]; totalMembers: number } {
  const levels: TeamLevel[] = [];
  const hiddenLevels: number[] = [];
  let visibleTeamSalesPaise = 0;
  members.forEach((count, i) => {
    const level = i + 1;
    const label = `L${level}`;
    if (!isLevelVisible(count)) {
      levels.push({ level, label, members: count, teamSalesPaise: null, hidden: "too_few_members" });
      hiddenLevels.push(level);
      return;
    }
    const sales = wholePaise(salesOf(i), `Team sales of level ${level}`);
    levels.push({ level, label, members: count, teamSalesPaise: sales });
    visibleTeamSalesPaise += sales;
  });
  return { levels, visibleTeamSalesPaise, hiddenLevels, totalMembers: members.reduce((n, m) => n + m, 0) };
}

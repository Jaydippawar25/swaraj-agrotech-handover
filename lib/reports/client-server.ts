/**
 * M6.1 R4 — the client's own report, one section per request (plan §5.1 R4;
 * UX approval changes 1 and 5; SI-14).
 *
 * Server-only (Admin SDK). Every section describes **the caller only**: the uid
 * comes from the verified token, passed in by the route, never from a request
 * parameter. Nothing here writes.
 *
 * Reads follow the admin reports (`./admin-server`): half-open IST Timestamp
 * ranges, `count()` before reading with the 20,000 cap, and `select(...)` of
 * the needed fields.
 *
 * Indexes (real Firestore; the emulator does not enforce composites):
 *   - my sales and team sales: `orders (sellerId ASC, status ASC, createdAt DESC)` (new);
 *   - my purchases: `orders (buyerId ASC, status ASC, createdAt DESC)` (new);
 *   - my commissions: `commissions (recipientId ASC, createdAt DESC)` (new);
 *   - my wallet: the existing `walletTransactions (userId ASC, createdAt DESC)`;
 *   - the downline (`users.sponsorId in […]`), my rank rewards (`rankRewards.uid ==`):
 *     automatic single-field indexes.
 *
 * Team privacy (approval change 1, D12): a level with fewer than 3 members
 * sends only its member count; its sales are never queried, and the team
 * total adds the visible levels only. No name or id of a team member is ever
 * returned.
 */

import { db } from "@/lib/firebase-admin";
import {
  commissionEarned,
  commissionSummary,
  compare,
  isLevelVisible,
  positionLabel,
  productTotals,
  salesKpis,
  salesSeries,
  sumSeries,
  teamLevels,
  TEAM_MIN_MEMBERS,
  topN,
  walletMovement,
  ReportDataError,
  type CommissionRow,
  type OrderRow,
  type WalletRow,
} from "./metrics";
import { previousRange, type Granularity, type ReportRange } from "./range";
import { toRankRewardRow } from "./ranks-metrics";
import { readMoneySettings } from "@/lib/money-settings-server";
import { nextStep, rankFor, storedSteps } from "@/lib/ranks/config";
import { DOC_CAP, inRange, ms, oldestDate, readCapped, ReportCapError, seriesRows, toOrderRow } from "./admin-server";

// M6.3: "ranks" (UX §2.10) replaced "rewards", the removed units-sold system's section.
export const CLIENT_SECTIONS = ["summary", "earnings", "team", "selling", "wallet", "buying", "ranks"] as const;
export type ClientSection = (typeof CLIENT_SECTIONS)[number];

export function isClientSection(value: unknown): value is ClientSection {
  return typeof value === "string" && (CLIENT_SECTIONS as readonly string[]).includes(value);
}

/** Downline traversal bounds (plan R4). */
export const TEAM_MAX_LEVELS = 4;
export const TEAM_MAX_MEMBERS = 5_000;
/** Firestore's `in` takes at most 30 values: the downline query (`sponsorId in […]`, nothing else). */
export const IN_BATCH = 30;

/**
 * Seller ids per team-sales query. Firestore expands `in` into one clause per
 * value and allows at most 100 filters plus sort orders in total. Each clause
 * here has 4 filters (`sellerId ==`, `status ==`, `createdAt >=`,
 * `createdAt <`) and the query has 2 sort orders (`createdAt`, `__name__`):
 * 4n + 2 ≤ 100 → n ≤ 24. With 30 the emulator refuses: "120 filters, 2 sort
 * orders" (D30).
 */
export const ORDERS_IN_BATCH = 24;

/** More than `TEAM_MAX_MEMBERS` people in the downline. Nothing else was read. */
export class TeamTooLargeError extends Error {
  readonly code = "TEAM_TOO_LARGE";
  constructor(readonly members: number) {
    super(`Your team has more than ${TEAM_MAX_MEMBERS.toLocaleString("en-IN")} members, too many for this report.`);
    this.name = "TeamTooLargeError";
  }
}

type Query = FirebaseFirestore.Query;

function chunks<T>(list: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

const SALE_FIELDS = ["status", "deliveryStatus", "amountPaise", "createdAt", "items"];

/** The caller's own sales in the range — `orders (sellerId, status, createdAt DESC)`. */
function mySalesQuery(uid: string, range: ReportRange): Query {
  return inRange(db.collection("orders").where("sellerId", "==", uid).where("status", "in", ["paid", "refunded"]), "createdAt", range).orderBy(
    "createdAt",
    "desc"
  );
}

async function mySales(uid: string, range: ReportRange): Promise<OrderRow[]> {
  return (await readCapped(mySalesQuery(uid, range), "orders", SALE_FIELDS)).map(toOrderRow);
}

/** The caller's commissions created in the range — `commissions (recipientId, createdAt DESC)`. */
async function myCommissions(uid: string, range: ReportRange): Promise<CommissionRow[]> {
  const query = inRange(db.collection("commissions").where("recipientId", "==", uid), "createdAt", range).orderBy("createdAt", "desc");
  const docs = await readCapped(query, "commissions", ["status", "sponsorPosition", "amountPaise", "createdAt"]);
  return docs.map((doc) => {
    const d = doc.data();
    return { status: d.status, sponsorPosition: d.sponsorPosition, amountPaise: d.amountPaise, createdAtMillis: ms(d.createdAt) };
  });
}

/**
 * The downline, level by level (L1…L4), following `users.sponsorId`. Every
 * member counts whatever their status. Stops at 4 levels; more than 5,000
 * members is refused. A repeated id (a cycle, which SI-5 forbids) is not
 * counted twice. Only document ids are read.
 */
export async function downline(uid: string): Promise<string[][]> {
  const levels: string[][] = [];
  const seen = new Set<string>([uid]);
  let frontier = [uid];
  let total = 0;
  for (let depth = 0; depth < TEAM_MAX_LEVELS; depth += 1) {
    const next: string[] = [];
    for (const batch of chunks(frontier, IN_BATCH)) {
      const snap = await db.collection("users").where("sponsorId", "in", batch).select().get();
      for (const doc of snap.docs) {
        if (seen.has(doc.id)) continue;
        seen.add(doc.id);
        next.push(doc.id);
      }
    }
    total += next.length;
    if (total > TEAM_MAX_MEMBERS) throw new TeamTooLargeError(total);
    levels.push(next);
    frontier = next;
  }
  return levels;
}

/**
 * Net sales (paid orders) in the range for each **visible** level's sellers,
 * in batches of at most `ORDERS_IN_BATCH` (24) seller ids (`sellerId in […]`,
 * `status == "paid"`).
 * Every batch is counted first; over 20,000 in total, nothing is read.
 * Hidden levels are not queried at all.
 */
async function visibleTeamSales(levels: string[][], range: ReportRange): Promise<Map<number, number>> {
  const queries: Array<{ level: number; query: Query }> = [];
  levels.forEach((ids, i) => {
    if (!isLevelVisible(ids.length)) return;
    for (const batch of chunks(ids, ORDERS_IN_BATCH)) {
      const query = inRange(
        db.collection("orders").where("sellerId", "in", batch).where("status", "==", "paid"),
        "createdAt",
        range
      ).orderBy("createdAt", "desc");
      queries.push({ level: i, query });
    }
  });

  const counts = await Promise.all(queries.map((q) => q.query.count().get()));
  const total = counts.reduce((n, c) => n + c.data().count, 0);
  if (total > DOC_CAP) throw new ReportCapError("orders (team)", total);

  const sales = new Map<number, number>();
  levels.forEach((ids, i) => {
    if (isLevelVisible(ids.length)) sales.set(i, 0);
  });
  const snaps = await Promise.all(queries.map((q) => q.query.select("amountPaise", "status", "createdAt").get()));
  snaps.forEach((snap, qi) => {
    const level = queries[qi].level;
    for (const doc of snap.docs) {
      const amount = doc.data().amountPaise;
      if (!Number.isSafeInteger(amount) || amount < 0) throw new ReportDataError("A team order's amountPaise is not a whole number of paise ≥ 0.");
      sales.set(level, (sales.get(level) ?? 0) + amount);
    }
  });
  return sales;
}

async function teamFor(levels: string[][], range: ReportRange) {
  const sales = await visibleTeamSales(levels, range);
  return teamLevels(
    levels.map((ids) => ids.length),
    (i) => sales.get(i) ?? 0
  );
}

const SUMMARY_KEYS = ["commissionEarnedPaise", "netSalesPaise", "units", "teamSalesPaise"] as const;

/**
 * The IST date of the caller's oldest sale (a paid or refunded order) or
 * commission, whichever is earlier; null when there is neither (B5b fix).
 * Indexes `orders (sellerId, status, createdAt ASC)` and
 * `commissions (recipientId, createdAt ASC)` (D47).
 */
async function callerDataStartDate(uid: string): Promise<string | null> {
  const [sale, commission] = await Promise.all([
    oldestDate(db.collection("orders").where("sellerId", "==", uid).where("status", "in", ["paid", "refunded"]), "createdAt"),
    oldestDate(db.collection("commissions").where("recipientId", "==", uid), "createdAt"),
  ]);
  if (sale === null) return commission;
  if (commission === null) return sale;
  return sale < commission ? sale : commission;
}

/**
 * The KPI tiles: commission earned (with its pending part), my net sales,
 * units sold and team sales (visible levels only), for this period and the
 * previous one, with the change for each.
 */
export async function summarySection(uid: string, range: ReportRange) {
  const prev = previousRange(range);
  const levels = await downline(uid);
  const [commNow, commPrev, salesNow, salesPrev, teamNow, teamPrev, dataStartDate] = await Promise.all([
    myCommissions(uid, range),
    myCommissions(uid, prev),
    mySales(uid, range),
    mySales(uid, prev),
    teamFor(levels, range),
    teamFor(levels, prev),
    callerDataStartDate(uid),
  ]);
  const figures = (comm: CommissionRow[], sales: OrderRow[], team: { visibleTeamSalesPaise: number }) => {
    const earned = commissionEarned(comm);
    const k = salesKpis(sales);
    return {
      commissionEarnedPaise: earned.earnedPaise,
      commissionPendingPaise: earned.pendingPaise,
      netSalesPaise: k.netPaise,
      units: k.units,
      teamSalesPaise: team.visibleTeamSalesPaise,
    };
  };
  const current = figures(commNow, salesNow, teamNow);
  const previous = figures(commPrev, salesPrev, teamPrev);
  const change = Object.fromEntries(SUMMARY_KEYS.map((k) => [k, compare(current[k], previous[k])])) as Record<
    (typeof SUMMARY_KEYS)[number],
    ReturnType<typeof compare>
  >;
  return {
    current,
    previous,
    change,
    previousRange: { from: prev.from, to: prev.to },
    hiddenLevels: teamNow.hiddenLevels,
    dataStartDate,
  };
}

/** Commission by status and by level ("You", L1–L4), and the amount earned per bucket. */
export async function earningsSection(uid: string, range: ReportRange, granularity: Granularity) {
  const rows = await myCommissions(uid, range);
  const s = commissionSummary(rows);
  const earned = commissionEarned(rows);
  return {
    earnedPaise: earned.earnedPaise,
    pendingPaise: earned.pendingPaise,
    byStatus: s.byStatus,
    // Per level, split by status (spec §7 my-earnings-by-level). The amounts come
    // from the same validated rows commissionSummary already checked.
    byLevel: s.byPosition.map((p) => {
      const at = (status: string) =>
        rows.filter((r) => r.sponsorPosition === p.position && r.status === status).reduce((n, r) => n + r.amountPaise, 0);
      return {
        ...p,
        label: p.position === 1 ? "You" : positionLabel(p.position),
        pendingPaise: at("pending"),
        availablePaise: at("available"),
        reversedPaise: at("reversed"),
      };
    }),
    series: seriesRows(
      sumSeries(
        rows.filter((r) => r.status !== "reversed"),
        range,
        granularity,
        (r) => r.createdAtMillis,
        (r) => r.amountPaise
      ).map((p) => ({ bucket: p.bucket, value: { earnedPaise: p.value } }))
    ),
  };
}

/** The downline per level, under the privacy rule. Counts and totals only — never names or ids. */
export async function teamSection(uid: string, range: ReportRange) {
  const levels = await downline(uid);
  const team = await teamFor(levels, range);
  return {
    levels: team.levels,
    totalMembers: team.totalMembers,
    visibleTeamSalesPaise: team.visibleTeamSalesPaise,
    hiddenLevels: team.hiddenLevels,
    minMembersShown: TEAM_MIN_MEMBERS,
    membersCountAllStatuses: true,
  };
}

/** My net sales per bucket, and my top products by net sales and by units. */
export async function sellingSection(uid: string, range: ReportRange, granularity: Granularity) {
  const orders = await mySales(uid, range);
  const k = salesKpis(orders);
  const totals = productTotals(orders);
  return {
    breakdown: { grossPaise: k.grossPaise, refundsPaise: k.refundsPaise, netPaise: k.netPaise, orders: k.orders, units: k.units },
    series: seriesRows(salesSeries(orders, range, granularity)),
    byNetSales: topN(totals, 10, (p) => p.netPaise, (p) => p.name),
    byUnits: topN(totals, 10, (p) => p.units, (p) => p.name),
  };
}

/** Wallet credits and debits in the range, by type — the existing `walletTransactions (userId, createdAt DESC)`. */
export async function walletSection(uid: string, range: ReportRange) {
  const query = inRange(db.collection("walletTransactions").where("userId", "==", uid), "createdAt", range).orderBy("createdAt", "desc");
  const docs = await readCapped(query, "walletTransactions", ["type", "amountPaise", "createdAt"]);
  const rows: WalletRow[] = docs.map((doc) => {
    const d = doc.data();
    return { type: d.type, amountPaise: d.amountPaise, createdAtMillis: ms(d.createdAt) };
  });
  return walletMovement(rows);
}

/** My purchases: paid orders where I am the buyer — `orders (buyerId, status, createdAt DESC)`. */
export async function buyingSection(uid: string, range: ReportRange) {
  const query = inRange(db.collection("orders").where("buyerId", "==", uid).where("status", "==", "paid"), "createdAt", range).orderBy(
    "createdAt",
    "desc"
  );
  const docs = await readCapped(query, "orders", ["status", "amountPaise", "createdAt"]);
  let totalPaise = 0;
  for (const doc of docs) {
    const amount = doc.data().amountPaise;
    if (!Number.isSafeInteger(amount) || amount < 0) throw new ReportDataError("A purchase's amountPaise is not a whole number of paise ≥ 0.");
    totalPaise += amount;
  }
  return { orders: docs.length, totalPaise };
}

/**
 * M6.3 D4 — the caller's ranks (UX §2.10): active members in their team (every
 * level, from the last refresh), their rank and next step under the current
 * steps, and the ranks they unlocked in the period with each reward's status.
 */
export async function ranksSection(uid: string, range: ReportRange) {
  const [stats, settings, rewards] = await Promise.all([
    db.collection("teamStats").doc(uid).get(),
    readMoneySettings("ranks"),
    db.collection("rankRewards").where("uid", "==", uid).select("stepId", "snapshot", "status", "unlockedAt").get(),
  ]);
  const raw = stats.exists ? stats.data()?.activeMembers : 0;
  const activeMembers = raw === undefined ? 0 : raw;
  if (!Number.isSafeInteger(activeMembers) || activeMembers < 0) throw new ReportDataError("Active members is not a whole number ≥ 0.");
  const steps = storedSteps(settings);
  const rank = rankFor(activeMembers, steps);
  const next = nextStep(activeMembers, steps);
  const unlockedInPeriod = rewards.docs
    .map((d) => ({ id: d.id, data: d.data(), at: d.data().unlockedAt == null ? null : ms(d.data().unlockedAt) }))
    .filter((r) => r.at !== null && r.at >= range.fromMillis && r.at < range.toMillis)
    .sort((a, b) => (b.at as number) - (a.at as number))
    .map((r) => {
      const row = toRankRewardRow(r.data);
      return { id: r.id, stepId: row.stepId, name: row.name, status: row.status };
    });
  return {
    activeMembers,
    rank: rank ? { id: rank.id, name: rank.name } : null,
    next: next ? { id: next.id, name: next.name, minMembers: next.minMembers, toGo: next.minMembers - activeMembers } : null,
    unlockedInPeriod,
  };
}

/** Dispatches one section, always for `uid` (the token's uid). */
export function runClientSection(section: ClientSection, uid: string, range: ReportRange, granularity: Granularity) {
  switch (section) {
    case "summary":
      return summarySection(uid, range);
    case "earnings":
      return earningsSection(uid, range, granularity);
    case "team":
      return teamSection(uid, range);
    case "selling":
      return sellingSection(uid, range, granularity);
    case "wallet":
      return walletSection(uid, range);
    case "buying":
      return buyingSection(uid, range);
    case "ranks":
      return ranksSection(uid, range);
  }
}

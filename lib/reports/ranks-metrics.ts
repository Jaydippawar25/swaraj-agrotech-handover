/**
 * M6.3 D4 — the "Ranks" report sections (UX §2.10, plan A7 Q6a). Pure: the
 * server reads, this module counts, so the maths is tested on its own.
 */

import { ReportDataError } from "./metrics";

/** One `rankRewards` document, as the report needs it. */
export interface RankRewardRow {
  stepId: string;
  /** The snapshot's name and reward (SI-22): a rank renamed or removed later keeps its row. */
  name: string;
  rewardType: "wallet" | "gift";
  amountPaise: number | null;
  status: "pending" | "credited" | "handed_over" | "rejected";
}

export interface RankReportRow {
  stepId: string;
  name: string;
  unlocked: number;
  creditedPaise: number;
  handedOver: number;
  rejected: number;
  /** Waiting **now** (point in time), not in the period. */
  waiting: number;
}

export interface RanksReport {
  unlocked: number;
  credited: { count: number; amountPaise: number };
  handedOver: number;
  rejected: number;
  waitingNow: { count: number; amountPaise: number };
  byRank: RankReportRow[];
}

const STATUSES = new Set(["pending", "credited", "handed_over", "rejected"]);

/** Reads one stored reward defensively; corrupt money is an error, never a silent zero (I-30). */
export function toRankRewardRow(data: Record<string, unknown>): RankRewardRow {
  const snapshot = (data.snapshot ?? {}) as { name?: unknown; reward?: { type?: unknown; amountPaise?: unknown } };
  const type = snapshot.reward?.type;
  if (type !== "wallet" && type !== "gift") throw new ReportDataError("A rank reward has no valid reward type.");
  const amount = snapshot.reward?.amountPaise;
  if (type === "wallet" && !(typeof amount === "number" && Number.isSafeInteger(amount) && amount > 0)) {
    throw new ReportDataError("A money rank reward has no whole-paise amount.");
  }
  if (typeof data.status !== "string" || !STATUSES.has(data.status)) throw new ReportDataError("A rank reward has an unknown status.");
  return {
    stepId: String(data.stepId ?? ""),
    name: typeof snapshot.name === "string" && snapshot.name.length > 0 ? snapshot.name : String(data.stepId ?? "—"),
    rewardType: type,
    amountPaise: type === "wallet" ? (amount as number) : null,
    status: data.status as RankRewardRow["status"],
  };
}

/**
 * - `unlockedRows`: rewards unlocked in the period (by `unlockedAt`);
 * - `decidedRows`: rewards decided in the period (by `decidedAt`): credited,
 *   handed over or not approved;
 * - `pendingRows`: every reward waiting now;
 * - `stepOrder`: the current steps (id, name), in team-size order. A rank no
 *   longer configured comes after them, named from its snapshot.
 */
export function ranksReport(
  unlockedRows: readonly RankRewardRow[],
  decidedRows: readonly RankRewardRow[],
  pendingRows: readonly RankRewardRow[],
  stepOrder: ReadonlyArray<{ id: string; name: string }>
): RanksReport {
  const rows = new Map<string, RankReportRow>();
  const row = (stepId: string, name: string) => {
    let r = rows.get(stepId);
    if (!r) {
      r = { stepId, name, unlocked: 0, creditedPaise: 0, handedOver: 0, rejected: 0, waiting: 0 };
      rows.set(stepId, r);
    }
    return r;
  };
  for (const s of stepOrder) row(s.id, s.name);

  const report: RanksReport = {
    unlocked: 0,
    credited: { count: 0, amountPaise: 0 },
    handedOver: 0,
    rejected: 0,
    waitingNow: { count: 0, amountPaise: 0 },
    byRank: [],
  };

  for (const r of unlockedRows) {
    report.unlocked += 1;
    row(r.stepId, r.name).unlocked += 1;
  }
  for (const r of decidedRows) {
    const target = row(r.stepId, r.name);
    if (r.status === "credited") {
      report.credited.count += 1;
      report.credited.amountPaise += r.amountPaise ?? 0;
      target.creditedPaise += r.amountPaise ?? 0;
    } else if (r.status === "handed_over") {
      report.handedOver += 1;
      target.handedOver += 1;
    } else if (r.status === "rejected") {
      report.rejected += 1;
      target.rejected += 1;
    }
  }
  for (const r of pendingRows) {
    report.waitingNow.count += 1;
    report.waitingNow.amountPaise += r.amountPaise ?? 0;
    row(r.stepId, r.name).waiting += 1;
  }

  const configured = new Set(stepOrder.map((s) => s.id));
  report.byRank = [
    ...stepOrder.map((s) => rows.get(s.id)!),
    ...[...rows.values()].filter((r) => !configured.has(r.stepId)).sort((a, b) => a.name.localeCompare(b.name)),
  ];
  if (!Number.isSafeInteger(report.credited.amountPaise) || !Number.isSafeInteger(report.waitingNow.amountPaise)) {
    throw new ReportDataError("Rank reward totals are not whole paise.");
  }
  return report;
}

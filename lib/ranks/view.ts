/**
 * M6.3 D4 — view logic for the rank pages (UX §2.2–§2.4, §2.9, §7). Pure: no
 * React, no Firebase, so it is unit-tested in `tests/m63.rank-ui-logic.test.ts`.
 */

import { formatCataloguePaise } from "@/lib/catalogue-price";
import type { RankReward, RankStep, StepChanges } from "@/lib/ranks/config";

export type RewardStatus = "pending" | "credited" | "handed_over" | "rejected";

/** ₹ with Indian grouping; paise shown only when there are some (UX principle 6). */
export const rupees = (paise: number) => formatCataloguePaise(paise);

/** "₹5,000" or the gift's text — a reward in a few words. */
export function rewardShort(reward: RankReward): string {
  return reward.type === "wallet" ? rupees(reward.amountPaise) : reward.description;
}

/** The member's wording: "₹5,000 to your wallet" or "Gift: Cap and bag" (UX §7). */
export function rewardForMember(reward: RankReward): string {
  return reward.type === "wallet" ? `${rupees(reward.amountPaise)} to your wallet` : `Gift: ${reward.description}`;
}

/** "{min} members · {minSales} · {reward}" (UX §7, the step line). */
export function stepLine(step: Pick<RankStep, "minMembers" | "minSalesPaise" | "minChains" | "reward">): string {
  const parts: string[] = [`${step.minMembers.toLocaleString("en-IN")} ${step.minMembers === 1 ? "member" : "members"}`];
  if (step.minChains && step.minChains > 0) {
    parts.push(`${step.minChains} ${step.minChains === 1 ? "chain" : "chains"}`);
  }
  if (step.minSalesPaise && step.minSalesPaise > 0) {
    parts.push(`${rupees(step.minSalesPaise)} sales`);
  }
  return `${parts.join(" + ")} · ${rewardShort(step.reward)}`;
}

/** The status pill: its words and its icon (UX §3, "Status pills"). */
export function rewardStatusPill(status: string): { label: string; icon: "clock" | "check" | "gift" | "cross"; tone: "muted" | "primary" | "danger" } {
  switch (status) {
    case "credited":
      return { label: "Credited", icon: "check", tone: "primary" };
    case "handed_over":
      return { label: "Handed over", icon: "gift", tone: "primary" };
    case "rejected":
      return { label: "Not approved", icon: "cross", tone: "danger" };
    default:
      return { label: "Waiting for approval", icon: "clock", tone: "muted" };
  }
}

/** The progress block on the rank page and the home card. */
export function rankProgress(
  statsOrMembers: number | { activeMembers: number; chainSalesPaise?: number; completedChainsCount?: number },
  next: { name: string; minMembers: number; minSalesPaise?: number; minChains?: number } | null,
  salesPaiseParam?: number
) {
  if (!next) return null;
  const activeMembers = typeof statsOrMembers === "number" ? statsOrMembers : statsOrMembers.activeMembers;
  const sales = typeof statsOrMembers === "number" ? (salesPaiseParam ?? 0) : (statsOrMembers.chainSalesPaise ?? salesPaiseParam ?? 0);
  const chains = typeof statsOrMembers === "object" ? (statsOrMembers.completedChainsCount ?? 0) : 0;

  const hasSalesReq = typeof next.minSalesPaise === "number" && next.minSalesPaise > 0;
  const hasChainsReq = typeof next.minChains === "number" && next.minChains > 0;
  const membersToGo = Math.max(0, next.minMembers - activeMembers);
  const salesToGo = hasSalesReq ? Math.max(0, (next.minSalesPaise as number) - sales) : 0;
  const chainsToGo = hasChainsReq ? Math.max(0, (next.minChains as number) - chains) : 0;

  if (!hasSalesReq && !hasChainsReq) {
    const toGo = membersToGo;
    return {
      value: Math.min(activeMembers, next.minMembers),
      max: next.minMembers,
      figures: `${activeMembers.toLocaleString("en-IN")} / ${next.minMembers.toLocaleString("en-IN")}`,
      toGoText: `${toGo.toLocaleString("en-IN")} more to reach ${next.name}`,
      valueText: `${activeMembers.toLocaleString("en-IN")} of ${next.minMembers.toLocaleString("en-IN")} members`,
    };
  }

  // Combined progress ratio for all conditions (AND)
  const memberRatio = Math.min(1, activeMembers / next.minMembers);
  const salesRatio = hasSalesReq ? Math.min(1, sales / (next.minSalesPaise as number)) : 1;
  const chainsRatio = hasChainsReq ? Math.min(1, chains / (next.minChains as number)) : 1;
  const combinedRatio = Math.min(memberRatio, salesRatio, chainsRatio);

  const toGoList: string[] = [];
  if (membersToGo > 0) toGoList.push(`${membersToGo.toLocaleString("en-IN")} more members`);
  if (chainsToGo > 0) toGoList.push(`${chainsToGo.toLocaleString("en-IN")} more chains`);
  if (salesToGo > 0) toGoList.push(`${rupees(salesToGo)} more sales`);
  const toGoText = toGoList.length > 0 ? `${toGoList.join(" and ")} to reach ${next.name}` : `Ready for ${next.name}`;

  const figureParts: string[] = [`${activeMembers.toLocaleString("en-IN")} / ${next.minMembers.toLocaleString("en-IN")} members`];
  if (hasChainsReq) figureParts.push(`${chains.toLocaleString("en-IN")} / ${next.minChains} chains`);
  if (hasSalesReq) figureParts.push(`${rupees(sales)} / ${rupees(next.minSalesPaise as number)} sales`);
  const figures = figureParts.join(" · ");

  return {
    value: Math.round(combinedRatio * 100),
    max: 100,
    figures,
    toGoText,
    valueText: figures,
  };
}

/** "just now", "12 min ago", "2 h ago", "3 days ago" (UX §2.1 times). */
export function relativeTime(iso: string | null, now = Date.now()): string {
  if (!iso) return "never";
  const diff = Math.max(0, now - new Date(iso).getTime());
  const min = Math.floor(diff / 60_000);
  if (min < 1) return "just now";
  if (min < 60) return `${min} min ago`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.floor(h / 24);
  return `${d} ${d === 1 ? "day" : "days"} ago`;
}

/** "14 Oct 2026, 09:12 IST". */
export function formatIst(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  const parts = new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("day")} ${get("month")} ${get("year")}, ${get("hour")}:${get("minute")} IST`;
}

/** "3 Oct 2026" (IST). */
export function formatIstDate(iso: string | null): string {
  if (!iso) return "—";
  return new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric" }).format(new Date(iso));
}

const describeReward = (r: RankReward) => (r.type === "wallet" ? rupees(r.amountPaise) : `Gift: ${r.description}`);
const members = (n: number) => `${n.toLocaleString("en-IN")} ${n === 1 ? "member" : "members"}`;

/**
 * The change list for the save dialog and the change history (UX §2.3.3, §7):
 * "Added Platinum: 250 members, ₹10,000", "Changed Silver: 60 → 50 members",
 * "Renamed Silver → Silver star", "Changed Gold: ₹5,000 → Gift: Trip",
 * "Removed Starter".
 */
export function describeChangeLines(changes: StepChanges): string[] {
  const lines: string[] = [];
  for (const s of changes.added) {
    const parts = [members(s.minMembers)];
    if (s.minChains) parts.push(`${s.minChains} chains`);
    if (s.minSalesPaise) parts.push(`${rupees(s.minSalesPaise)} sales`);
    lines.push(`Added ${s.name}: ${parts.join(" + ")}, ${describeReward(s.reward)}`);
  }
  for (const c of changes.changed) {
    for (const f of c.fields) {
      if (f.field === "name") lines.push(`Renamed ${String(f.before)} → ${String(f.after)}`);
      else if (f.field === "minMembers") lines.push(`Changed ${c.after.name}: ${members(f.before as number)} → ${members(f.after as number)}`);
      else if (f.field === "minSalesPaise") lines.push(`Changed ${c.after.name} sales: ${rupees(f.before as number)} → ${rupees(f.after as number)}`);
      else if (f.field === "minChains") lines.push(`Changed ${c.after.name} chains: ${f.before} → ${f.after}`);
      else lines.push(`Changed ${c.after.name}: ${describeReward(f.before as RankReward)} → ${describeReward(f.after as RankReward)}`);
    }
  }
  for (const s of changes.removed) lines.push(`Removed ${s.name}`);
  return lines;
}

/** The bulk bar's totals (UX §2.4.3): only actionable rows count. */
export function bulkSummary(rows: ReadonlyArray<{ id: string; snapshot: { reward: RankReward } }>, selected: ReadonlySet<string>) {
  let moneyCount = 0;
  let moneyPaise = 0;
  let giftCount = 0;
  for (const r of rows) {
    if (!selected.has(r.id)) continue;
    if (r.snapshot.reward.type === "wallet") {
      moneyCount += 1;
      moneyPaise += r.snapshot.reward.amountPaise;
    } else {
      giftCount += 1;
    }
  }
  return { count: moneyCount + giftCount, moneyCount, moneyPaise, giftCount };
}

/** "3 selected · ₹15,000 for 2 money rewards · 1 gift". */
export function bulkBarText(s: ReturnType<typeof bulkSummary>): string {
  const parts = [`${s.count} selected`];
  if (s.moneyCount > 0) parts.push(`${rupees(s.moneyPaise)} for ${s.moneyCount} money ${s.moneyCount === 1 ? "reward" : "rewards"}`);
  if (s.giftCount > 0) parts.push(`${s.giftCount} ${s.giftCount === 1 ? "gift" : "gifts"}`);
  return parts.join(" · ");
}

/** The bulk result's reasons, in plain words (UX §7). */
export function bulkReason(code: string): string {
  switch (code) {
    case "MEMBER_SUSPENDED":
      return "the member is suspended";
    case "NOT_PENDING":
      return "already handled by someone else";
    case "WRONG_TYPE":
      return "this action doesn't fit its reward type";
    default:
      return "couldn't be saved — try again";
  }
}

export type ParseResult = { ok: true; value: number } | { ok: false; error: string };

/** Whole rupees typed with optional Indian commas → paise (UX §2.3.3). No floats. */
export function parseWholeRupees(text: string): ParseResult {
  const t = text.trim().replace(/,/g, "");
  if (t === "" || !/^\d+(\.\d+)?$/.test(t)) return { ok: false, error: "Enter an amount above ₹0." };
  if (t.includes(".")) return { ok: false, error: "Enter whole rupees, no paise." };
  if (t.length > 13) return { ok: false, error: "Enter an amount above ₹0." };
  const rupeesValue = Number(t);
  if (rupeesValue <= 0) return { ok: false, error: "Enter an amount above ₹0." };
  return { ok: true, value: rupeesValue * 100 };
}

/** A whole number of members, 1 or more. */
export function parseMembers(text: string): ParseResult {
  const t = text.trim().replace(/,/g, "");
  if (!/^\d+$/.test(t) || Number(t) < 1 || t.length > 9) {
    return { ok: false, error: "Enter a whole number of members, 1 or more." };
  }
  return { ok: true, value: Number(t) };
}

/** Paise → the rupee digits an input shows ("100000" paise → "1000"). */
export function paiseToRupeeText(paise: number): string {
  return Number.isSafeInteger(paise) && paise % 100 === 0 ? String(paise / 100) : "";
}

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

/** "{min} members · {reward}" (UX §7, the step line). */
export function stepLine(step: Pick<RankStep, "minMembers" | "reward">): string {
  return `${step.minMembers.toLocaleString("en-IN")} ${step.minMembers === 1 ? "member" : "members"} · ${rewardShort(step.reward)}`;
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
export function rankProgress(activeMembers: number, next: { name: string; minMembers: number } | null) {
  if (!next) return null;
  const toGo = Math.max(0, next.minMembers - activeMembers);
  return {
    value: Math.min(activeMembers, next.minMembers),
    max: next.minMembers,
    figures: `${activeMembers.toLocaleString("en-IN")} / ${next.minMembers.toLocaleString("en-IN")}`,
    toGoText: `${toGo.toLocaleString("en-IN")} more to reach ${next.name}`,
    valueText: `${activeMembers.toLocaleString("en-IN")} of ${next.minMembers.toLocaleString("en-IN")} members`,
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
  for (const s of changes.added) lines.push(`Added ${s.name}: ${members(s.minMembers)}, ${describeReward(s.reward)}`);
  for (const c of changes.changed) {
    for (const f of c.fields) {
      if (f.field === "name") lines.push(`Renamed ${String(f.before)} → ${String(f.after)}`);
      else if (f.field === "minMembers") lines.push(`Changed ${c.after.name}: ${members(f.before as number)} → ${members(f.after as number)}`);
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

/**
 * M6.3 Part B — the Special admin profit pool: settings, eligibility, the
 * basis-point and paise maths, and the IST months. Pure: no Firebase, no React,
 * so the server, the page and the tests share one copy.
 *
 * Money is integer paise and percentages are integer basis points (plan §0
 * item 11): 6% = 600 bp. The pool maths uses BigInt for the one product that
 * can exceed 2^53 (net profit × bp), so every result is exact.
 *
 * M6.4 E4 (decisions 2, 5, 6; plan §2.4; SI-32): the pool is **yearly**. The
 * settings are the pool's share of a year's net profit (`poolBp`, default
 * 10%), the Special admin threshold on **yearly chain sales**
 * (`minChainSalesPaise`, default ₹1), five editable bands (a minimum and a
 * share of the pool each; shares sum to exactly 100%), and the unchanged hand
 * list. The monthly helpers (`poolMaths`, the months) stay for the read-only
 * past runs.
 */

export const REASON_MAX = 200;
/** At most this many recipients in one run: one transaction (plan B3 item 5). */
export const MAX_RECIPIENTS = 200;
/** ₹1,000 crore in paise: the net-profit ceiling (plan B3 item 1, Q28). */
export const MAX_NET_PROFIT_PAISE = 1_000_000_000_000;

export const DEFAULT_POOL_BP = 1000;
/** ₹1 in paise (decision 2). */
export const DEFAULT_MIN_CHAIN_SALES_PAISE = 100;
export const BAND_IDS = ["band1", "band2", "band3", "band4", "band5"] as const;
export type BandId = (typeof BAND_IDS)[number];
export const BAND_NAME_MAX = 40;

export type ManualAction = "include" | "exclude";

export interface ManualEntry {
  uid: string;
  action: ManualAction;
  reason: string;
  /** ISO time the entry was added. */
  at: string;
  /** The superadmin who added it. */
  by: string;
}

export interface Band {
  id: BandId;
  name: string;
  /** The least yearly chain sales for the band, whole rupees in paise. */
  minChainSalesPaise: number;
  /** The band's share of the pool, 0–10000 bp; the five sum to 10000. */
  allocationBp: number;
}

export interface PoolSettings {
  poolBp: number;
  minChainSalesPaise: number;
  bands: Band[];
  /**
   * False until the superadmin saves the bands themselves: the stored 20%
   * each is a placeholder (Q3), and the page warns until then.
   */
  bandsConfirmed: boolean;
  manual: ManualEntry[];
}

/** Decision 6: ₹1, ₹10,001, ₹25,001, ₹50,001, ₹75,001; Q3: 20% each. */
export const DEFAULT_BANDS: readonly Band[] = [
  { id: "band1", name: "Rank 1", minChainSalesPaise: 100, allocationBp: 2000 },
  { id: "band2", name: "Rank 2", minChainSalesPaise: 1_000_100, allocationBp: 2000 },
  { id: "band3", name: "Rank 3", minChainSalesPaise: 2_500_100, allocationBp: 2000 },
  { id: "band4", name: "Rank 4", minChainSalesPaise: 5_000_100, allocationBp: 2000 },
  { id: "band5", name: "Rank 5", minChainSalesPaise: 7_500_100, allocationBp: 2000 },
];

export const DEFAULT_SETTINGS: PoolSettings = {
  poolBp: DEFAULT_POOL_BP,
  minChainSalesPaise: DEFAULT_MIN_CHAIN_SALES_PAISE,
  bands: DEFAULT_BANDS.map((b) => ({ ...b })),
  bandsConfirmed: false,
  manual: [],
};

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isDocId = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length <= 1500 && !v.includes("/");
const whole = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v);

export type SettingsResult = { ok: true; settings: PoolSettings } | { ok: false; fieldErrors: Record<string, string> };

/**
 * The bands' rules (UX §2.8): exactly five with the fixed ids in order; a
 * name of 1–40 characters, no two alike; minimums in whole rupees, each above
 * the one before; shares whole basis points adding up to exactly 10000.
 * Field keys are `bands.{i}.{field}`, and `bands.total` for the sum.
 */
export function validateBands(input: unknown): { ok: true; bands: Band[] } | { ok: false; fieldErrors: Record<string, string> } {
  const fieldErrors: Record<string, string> = {};
  if (!Array.isArray(input) || input.length !== BAND_IDS.length) {
    return { ok: false, fieldErrors: { bands: "There must be exactly 5 bands." } };
  }
  const bands: Band[] = [];
  const names = new Set<string>();
  let total = 0;
  let totalKnown = true;
  input.forEach((raw, i) => {
    const b = isRecord(raw) ? raw : {};
    const name = typeof b.name === "string" ? b.name.trim() : "";
    if (b.id !== BAND_IDS[i]) fieldErrors[`bands.${i}.id`] = "The bands must be band1 to band5, in order.";
    if (name.length < 1 || name.length > BAND_NAME_MAX) fieldErrors[`bands.${i}.name`] = "Add a name.";
    else if (names.has(name.toLowerCase())) fieldErrors[`bands.${i}.name`] = "Two bands can't share a name.";
    names.add(name.toLowerCase());
    if (!whole(b.minChainSalesPaise) || b.minChainSalesPaise < 0 || b.minChainSalesPaise % 100 !== 0) {
      fieldErrors[`bands.${i}.minChainSalesPaise`] = "Enter whole rupees, 0 or more.";
    } else if (i > 0 && whole(input[i - 1]?.minChainSalesPaise) && b.minChainSalesPaise <= (input[i - 1].minChainSalesPaise as number)) {
      fieldErrors[`bands.${i}.minChainSalesPaise`] = "Each band's minimum must be above the one before.";
    }
    if (!whole(b.allocationBp) || b.allocationBp < 0 || b.allocationBp > 10000) {
      fieldErrors[`bands.${i}.allocationBp`] = "Enter a percentage from 0 to 100.";
      totalKnown = false;
    } else {
      total += b.allocationBp;
    }
    bands.push({ id: BAND_IDS[i], name, minChainSalesPaise: b.minChainSalesPaise as number, allocationBp: b.allocationBp as number });
  });
  if (totalKnown && total !== 10000) {
    fieldErrors["bands.total"] = `The shares add up to ${bpToShare(total)}%. They must add up to exactly 100%.`;
  }
  return Object.keys(fieldErrors).length > 0 ? { ok: false, fieldErrors } : { ok: true, bands };
}

/** Validates a full settings object (as stored, or as about to be stored). */
export function validateSettings(input: unknown): SettingsResult {
  const s = isRecord(input) ? input : {};
  const fieldErrors: Record<string, string> = {};

  if (!whole(s.poolBp) || s.poolBp < 1 || s.poolBp > 10000) {
    fieldErrors.poolBp = "Enter a percentage from 0.01 to 100.";
  }
  if (!whole(s.minChainSalesPaise) || s.minChainSalesPaise < 0) {
    fieldErrors.minChainSalesPaise = "Enter whole rupees, 0 or more.";
  } else if (s.minChainSalesPaise % 100 !== 0) {
    fieldErrors.minChainSalesPaise = "Enter whole rupees, no paise.";
  }
  const bands = validateBands(s.bands);
  if (!bands.ok) Object.assign(fieldErrors, bands.fieldErrors);

  const manual: ManualEntry[] = [];
  const seen = new Set<string>();
  const raw = s.manual === undefined ? [] : s.manual;
  if (!Array.isArray(raw)) {
    fieldErrors.manual = "The hand list must be a list.";
  } else {
    raw.forEach((e, i) => {
      const entry = isRecord(e) ? e : {};
      const reason = typeof entry.reason === "string" ? entry.reason.trim() : "";
      if (!isDocId(entry.uid)) fieldErrors[`manual.${i}.uid`] = "Choose a person.";
      else if (seen.has(entry.uid)) fieldErrors[`manual.${i}.uid`] = "Already on the list";
      if (entry.action !== "include" && entry.action !== "exclude") fieldErrors[`manual.${i}.action`] = "Choose add or keep out.";
      if (reason.length < 1 || reason.length > REASON_MAX) fieldErrors[`manual.${i}.reason`] = `Give a reason of 1 to ${REASON_MAX} characters.`;
      if (typeof entry.at !== "string" || typeof entry.by !== "string") fieldErrors[`manual.${i}.at`] = "Missing who and when.";
      if (isDocId(entry.uid)) seen.add(entry.uid);
      manual.push({
        uid: String(entry.uid),
        action: entry.action as ManualAction,
        reason,
        at: String(entry.at),
        by: String(entry.by),
      });
    });
  }

  if (Object.keys(fieldErrors).length > 0 || !bands.ok) return { ok: false, fieldErrors };
  return {
    ok: true,
    settings: {
      poolBp: s.poolBp as number,
      minChainSalesPaise: s.minChainSalesPaise as number,
      bands: bands.bands,
      bandsConfirmed: s.bandsConfirmed === true,
      manual,
    },
  };
}

/**
 * Stored settings, or the defaults when none are saved or the stored ones are
 * invalid. The monthly pool's old fields (`minBp`, `maxBp`,
 * `minLifetimeSalesPaise`) are ignored.
 */
export function storedSettings(data: unknown): PoolSettings {
  const defaults = (): PoolSettings => ({ ...DEFAULT_SETTINGS, bands: DEFAULT_BANDS.map((b) => ({ ...b })), manual: [] });
  if (data === null || data === undefined) return defaults();
  const merged = { ...defaults(), ...(isRecord(data) ? data : {}) };
  const r = validateSettings(merged);
  return r.ok ? r.settings : defaults();
}

export interface EligibilityUser {
  roles?: unknown;
  status?: unknown;
}

/**
 * Decision 2 (plan §2.4.2): an **active** user holding **both** admin and
 * client, and **not** superadmin, whose chain sales for the financial year
 * reach the threshold **or** who is added by hand, and who is **not** kept out
 * by hand. Returns why, or not eligible.
 */
export function isSpecialAdmin(
  uid: string,
  user: EligibilityUser | null | undefined,
  chainSalesPaise: number,
  settings: PoolSettings
): { eligible: true; why: "rule" | "manual" } | { eligible: false } {
  if (!user || user.status !== "active") return { eligible: false };
  const roles = Array.isArray(user.roles) ? user.roles : [];
  if (!roles.includes("admin") || !roles.includes("client") || roles.includes("superadmin")) return { eligible: false };
  const entry = settings.manual.find((m) => m.uid === uid);
  if (entry?.action === "exclude") return { eligible: false };
  if (chainSalesPaise >= settings.minChainSalesPaise) return { eligible: true, why: "rule" };
  if (entry?.action === "include") return { eligible: true, why: "manual" };
  return { eligible: false };
}

/**
 * A Special admin's band: the highest band whose minimum their chain sales
 * reach. Below band 1's minimum (only by hand, or a threshold under band 1)
 * is band 1 (plan §7.3, Q1).
 */
export function bandFor(chainSalesPaise: number, bands: readonly Band[]): Band {
  let found = bands[0];
  for (const band of bands) if (chainSalesPaise >= band.minChainSalesPaise) found = band;
  return found;
}

/** The band above, or null for the top band. */
export function nextBand(band: Pick<Band, "id">, bands: readonly Band[]): Band | null {
  const i = bands.findIndex((b) => b.id === band.id);
  return i >= 0 && i < bands.length - 1 ? bands[i + 1] : null;
}

/** Progress to the next band from ₹0 (Q9): floor(100 × sales / next minimum), at most 99; null in the top band. */
export function progressToNext(chainSalesPaise: number, next: Pick<Band, "minChainSalesPaise"> | null): number | null {
  if (!next) return null;
  if (next.minChainSalesPaise <= 0) return 99;
  const pct = Number((BigInt(Math.max(0, chainSalesPaise)) * BigInt(100)) / BigInt(next.minChainSalesPaise));
  return Math.min(99, pct);
}

/** 2000 bp → "20", 1250 → "12.5", 1 → "0.01" (UX §2.8 shares and totals). */
export function bpToShare(bp: number): string {
  const whole = Math.floor(bp / 100);
  const frac = bp % 100;
  return frac === 0 ? String(whole) : `${whole}.${String(frac).padStart(2, "0").replace(/0$/, "")}`;
}

/** "20" or "12.5" → bp; 0–100 with up to 2 decimals (a band's share may be 0). */
export function shareToBp(text: string): ParseResult {
  const t = text.trim();
  const m = /^(\d{1,3})(?:\.(\d+))?$/.exec(t);
  if (!m) return { ok: false, error: "Enter a percentage from 0 to 100." };
  if (m[2] !== undefined && m[2].length > 2) return { ok: false, error: "Use at most 2 decimal places." };
  const bp = Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0"));
  if (bp > 10000) return { ok: false, error: "Enter a percentage from 0 to 100." };
  return { ok: true, value: bp };
}

export type ParseResult = { ok: true; value: number } | { ok: false; error: string };

/** "6.5" or "6.50" → 650 bp; up to 2 decimals; 0.01–100 (UX §2.6.1, plan §0 item 11). No floats. */
export function percentToBp(text: string): ParseResult {
  const t = text.trim();
  const m = /^(\d{1,3})(?:\.(\d+))?$/.exec(t);
  if (!m) return { ok: false, error: "Enter a percentage from 0.01 to 100." };
  if (m[2] !== undefined && m[2].length > 2) return { ok: false, error: "Use at most 2 decimal places." };
  const bp = Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0"));
  if (bp < 1 || bp > 10000) return { ok: false, error: "Enter a percentage from 0.01 to 100." };
  return { ok: true, value: bp };
}

/** 650 → "6.50" (always two decimals, as the UX shows the range). */
export function bpToPercent(bp: number): string {
  return `${Math.floor(bp / 100)}.${String(bp % 100).padStart(2, "0")}`;
}

/** Whole rupees, commas allowed → paise; > 0 and at most ₹1,000 crore (plan B3). */
export function rupeesToPaise(text: string): ParseResult {
  const t = text.trim().replace(/,/g, "");
  if (/^\d+\.\d*$/.test(t)) return { ok: false, error: "Enter whole rupees, no paise." };
  if (!/^\d+$/.test(t)) return { ok: false, error: "Enter an amount above ₹0." };
  if (t.length > 11) return { ok: false, error: "Enter an amount up to ₹1,000 crore." };
  const paise = Number(t) * 100;
  if (paise <= 0) return { ok: false, error: "Enter an amount above ₹0." };
  if (paise > MAX_NET_PROFIT_PAISE) return { ok: false, error: "Enter an amount up to ₹1,000 crore." };
  return { ok: true, value: paise };
}

export interface PoolMaths {
  poolPaise: number;
  sharePaise: number;
  remainderPaise: number;
  payTotalPaise: number;
}

/**
 * Plan B3 step 2: pool = floor(net × bp / 10000), equal shares floor(pool / n),
 * the remainder stays with the company (Q4a). n = 0 → no shares, the whole
 * pool is the remainder. Exact for any valid input (BigInt for the product).
 */
export function poolMaths(netProfitPaise: number, bp: number, n: number): PoolMaths {
  for (const [name, v] of [["netProfitPaise", netProfitPaise], ["bp", bp], ["n", n]] as const) {
    if (!Number.isSafeInteger(v) || v < 0) throw new Error(`${name} must be a whole number ≥ 0.`);
  }
  const pool = (BigInt(netProfitPaise) * BigInt(bp)) / BigInt(10000);
  const share = n === 0 ? BigInt(0) : pool / BigInt(n);
  const payTotal = share * BigInt(n);
  const remainder = pool - payTotal;
  const out = { poolPaise: Number(pool), sharePaise: Number(share), remainderPaise: Number(remainder), payTotalPaise: Number(payTotal) };
  for (const v of Object.values(out)) {
    if (!Number.isSafeInteger(v)) throw new Error("The pool is too large to compute exactly.");
  }
  return out;
}

export interface BandMathsInput {
  bandId: BandId;
  allocationBp: number;
  /** The number of Special admins in the band. */
  members: number;
}

export interface BandMaths {
  bandId: BandId;
  allocationBp: number;
  bandSharePaise: number;
  members: number;
  /** Each member's share; 0 for a band with nobody. */
  sharePaise: number;
  paidPaise: number;
  keptPaise: number;
  /** False for a band with nobody in it ("Not paid"). */
  paid: boolean;
}

export interface YearPoolMaths {
  poolPaise: number;
  bands: BandMaths[];
  /** What the band shares' flooring leaves of the pool. */
  allocationRoundingPaise: number;
  payTotalPaise: number;
  /** The pool minus what is paid: the rounding plus every band's kept part. */
  companyKeepsPaise: number;
}

/**
 * Plan §2.4.4 step 3 (SI-32), in BigInt, every result checked safe:
 *   pool = floor(net × poolBp / 10000);
 *   bandShare_b = floor(pool × allocationBp_b / 10000), the rounding kept;
 *   a band with members: share = floor(bandShare / n), paid = share × n, kept = the rest;
 *   a band with nobody: nothing paid, its whole share kept ("Not paid");
 *   companyKeeps = pool − Σ paid.
 */
export function yearPoolMaths(netProfitPaise: number, poolBp: number, bands: readonly BandMathsInput[]): YearPoolMaths {
  for (const [name, v] of [["netProfitPaise", netProfitPaise], ["poolBp", poolBp]] as const) {
    if (!Number.isSafeInteger(v) || v < 0) throw new Error(`${name} must be a whole number ≥ 0.`);
  }
  const TEN_K = BigInt(10000);
  const pool = (BigInt(netProfitPaise) * BigInt(poolBp)) / TEN_K;
  let allocated = BigInt(0);
  let paidTotal = BigInt(0);
  const out: BandMaths[] = bands.map((b) => {
    if (!Number.isSafeInteger(b.allocationBp) || b.allocationBp < 0 || !Number.isSafeInteger(b.members) || b.members < 0) {
      throw new Error("A band's share and members must be whole numbers ≥ 0.");
    }
    const bandShare = (pool * BigInt(b.allocationBp)) / TEN_K;
    allocated += bandShare;
    const n = BigInt(b.members);
    const share = b.members > 0 ? bandShare / n : BigInt(0);
    const paid = share * n;
    paidTotal += paid;
    return {
      bandId: b.bandId,
      allocationBp: b.allocationBp,
      bandSharePaise: Number(bandShare),
      members: b.members,
      sharePaise: Number(share),
      paidPaise: Number(paid),
      keptPaise: Number(bandShare - paid),
      paid: b.members > 0,
    };
  });
  const result: YearPoolMaths = {
    poolPaise: Number(pool),
    bands: out,
    allocationRoundingPaise: Number(pool - allocated),
    payTotalPaise: Number(paidTotal),
    companyKeepsPaise: Number(pool - paidTotal),
  };
  const all = [result.poolPaise, result.allocationRoundingPaise, result.payTotalPaise, result.companyKeepsPaise, ...out.flatMap((b) => [b.bandSharePaise, b.sharePaise, b.paidPaise, b.keptPaise])];
  if (all.some((v) => !Number.isSafeInteger(v) || v < 0)) throw new Error("The pool is too large to compute exactly.");
  return result;
}

const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;

/** The IST year and month (1–12) at `nowMillis`. */
function istYearMonth(nowMillis: number): { y: number; m: number } {
  const d = new Date(nowMillis + IST_OFFSET_MS);
  return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1 };
}

const ym = (y: number, m: number) => `${y}-${String(m).padStart(2, "0")}`;

/** The last `count` completed IST months before the current one, newest first, as `yyyy-mm` (Q3a). */
export function completedMonths(nowMillis: number, count = 12): string[] {
  let { y, m } = istYearMonth(nowMillis);
  const out: string[] = [];
  for (let i = 0; i < count; i++) {
    m -= 1;
    if (m === 0) {
      m = 12;
      y -= 1;
    }
    out.push(ym(y, m));
  }
  return out;
}

/** A well-formed `yyyy-mm`. */
export function isMonthId(v: unknown): v is string {
  return typeof v === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(v);
}

/** True when `month` is before the current IST month (any completed month, not only the last 12). */
export function isCompletedMonth(month: string, nowMillis: number): boolean {
  if (!isMonthId(month)) return false;
  const { y, m } = istYearMonth(nowMillis);
  return month < ym(y, m);
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** "2026-09" → "September 2026". */
export function monthLabel(month: string): string {
  if (!isMonthId(month)) return month;
  const [y, m] = month.split("-");
  return `${MONTHS[Number(m) - 1]} ${y}`;
}

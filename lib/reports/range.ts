/**
 * M6.1 R1 — report date ranges, in IST (plan §2, §5.1 R1, Q7).
 *
 * Pure: no Firebase, no React. The report routes and the report pages compute
 * the same days, so an order placed at 23:30 IST is never counted in the next
 * day's bucket because a server ran in UTC.
 *
 * India Standard Time is a fixed UTC+05:30 with no daylight saving, so every
 * boundary is plain arithmetic on that offset — no `Intl` time-zone lookup,
 * whose data can differ between runtimes.
 *
 * A calendar date is an `IsoDate` ("YYYY-MM-DD", an IST date). A range is
 * inclusive of both dates as the user sees it, and half-open in time:
 * `[fromMillis, toMillis)`, where `toMillis` is 00:00 IST of the day after `to`.
 */

export const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;
export const DAY_MS = 24 * 60 * 60 * 1000;

/** The longest range a report accepts, in days, both ends included (Q7). */
export const MAX_RANGE_DAYS = 366;

/** Up to this many days a report defaults to daily buckets, then weekly up to the next. */
export const DAILY_MAX_DAYS = 31;
export const WEEKLY_MAX_DAYS = 120;

export type IsoDate = string;
export type Granularity = "day" | "week" | "month";

export const GRANULARITIES: readonly Granularity[] = ["day", "week", "month"];

export type PresetId =
  | "today"
  | "last7"
  | "last30"
  | "thisMonth"
  | "lastMonth"
  | "last90"
  | "thisYear"
  | "thisFy";

/** The presets in the order the range bar shows them; "Custom" is the UI's own entry. */
export const PRESETS: ReadonlyArray<{ id: PresetId; label: string }> = [
  { id: "today", label: "Today" },
  { id: "last7", label: "Last 7 days" },
  { id: "last30", label: "Last 30 days" },
  { id: "thisMonth", label: "This month" },
  { id: "lastMonth", label: "Last month" },
  { id: "last90", label: "Last 90 days" },
  { id: "thisYear", label: "This year" },
  { id: "thisFy", label: "This financial year" },
];

export interface ReportRange {
  from: IsoDate;
  to: IsoDate;
  /** 00:00 IST on `from`, as UTC milliseconds. */
  fromMillis: number;
  /** 00:00 IST on the day after `to`, as UTC milliseconds (exclusive). */
  toMillis: number;
  /** Calendar days, both ends included. */
  days: number;
}

export type RangeErrorCode = "INVALID_DATE" | "RANGE_INVERTED" | "RANGE_IN_FUTURE" | "RANGE_TOO_LONG";

export type RangeResult =
  | { ok: true; range: ReportRange }
  | { ok: false; code: RangeErrorCode; error: string };

export interface Bucket {
  /** "2026-09-30" (day), the Monday "2026-09-28" (week), or "2026-09" (month). */
  key: string;
  /** Short axis label: "30 Sep", "28 Sep", "Sep 2026". */
  label: string;
  /** The bucket's dates inside the range (clipped at both ends), for tooltips and tables. */
  from: IsoDate;
  to: IsoDate;
  /** "30 Sep 2026", "28 Sep – 4 Oct 2026", "1 – 30 Sep 2026". */
  rangeLabel: string;
  /** Clipped to the range: `[startMillis, endMillis)`. */
  startMillis: number;
  endMillis: number;
  /** True when the range clips a week or month bucket (fewer days than the full week or month). */
  partial: boolean;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

interface Ymd {
  y: number;
  m: number; // 1–12
  d: number;
}

const pad2 = (n: number) => String(n).padStart(2, "0");

function toIso({ y, m, d }: Ymd): IsoDate {
  return `${String(y).padStart(4, "0")}-${pad2(m)}-${pad2(d)}`;
}

/** Days since 1970-01-01 for a calendar date (no time zone involved). */
function epochDay({ y, m, d }: Ymd): number {
  return Date.UTC(y, m - 1, d) / DAY_MS;
}

function fromEpochDay(day: number): Ymd {
  const date = new Date(day * DAY_MS);
  return { y: date.getUTCFullYear(), m: date.getUTCMonth() + 1, d: date.getUTCDate() };
}

/**
 * A strict "YYYY-MM-DD" calendar date, or null. "2026-02-30", "2026-9-1" and
 * anything with a time part are refused.
 */
export function parseIsoDate(value: unknown): Ymd | null {
  if (typeof value !== "string") return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const ymd = { y: Number(match[1]), m: Number(match[2]), d: Number(match[3]) };
  if (ymd.m < 1 || ymd.m > 12 || ymd.d < 1) return null;
  const roundTrip = fromEpochDay(epochDay(ymd));
  return roundTrip.y === ymd.y && roundTrip.m === ymd.m && roundTrip.d === ymd.d ? ymd : null;
}

function mustParse(date: IsoDate): Ymd {
  const ymd = parseIsoDate(date);
  if (!ymd) throw new Error(`Not a calendar date: ${date}`);
  return ymd;
}

/** The IST calendar date of an instant. 2026-09-30T18:30Z is "2026-10-01". */
export function istDateOf(millis: number): IsoDate {
  return toIso(fromEpochDay(Math.floor((millis + IST_OFFSET_MS) / DAY_MS)));
}

/** 00:00 IST on `date`, as UTC milliseconds. */
export function istDayStartMillis(date: IsoDate): number {
  return epochDay(mustParse(date)) * DAY_MS - IST_OFFSET_MS;
}

export function addDays(date: IsoDate, days: number): IsoDate {
  return toIso(fromEpochDay(epochDay(mustParse(date)) + days));
}

/** Calendar days from `from` to `to`, both included (1 for a single day). */
export function daysInclusive(from: IsoDate, to: IsoDate): number {
  return epochDay(mustParse(to)) - epochDay(mustParse(from)) + 1;
}

/** Monday = 0 … Sunday = 6. */
function weekdayIndex(date: IsoDate): number {
  return (new Date(istDayStartMillis(date) + IST_OFFSET_MS).getUTCDay() + 6) % 7;
}

/** The Monday on or before `date`. */
export function mondayOf(date: IsoDate): IsoDate {
  return addDays(date, -weekdayIndex(date));
}

function firstOfMonth({ y, m }: Ymd): Ymd {
  return { y, m, d: 1 };
}

function lastOfMonth({ y, m }: Ymd): Ymd {
  return fromEpochDay(epochDay({ y: m === 12 ? y + 1 : y, m: m === 12 ? 1 : m + 1, d: 1 }) - 1);
}

/** Builds the range record. Assumes valid dates with `from <= to`; use `validateRange` for input. */
export function makeRange(from: IsoDate, to: IsoDate): ReportRange {
  return {
    from,
    to,
    fromMillis: istDayStartMillis(from),
    toMillis: istDayStartMillis(addDays(to, 1)),
    days: daysInclusive(from, to),
  };
}

/** A preset's dates as of `nowMillis`, in IST. Every preset ends today. */
export function presetRange(preset: PresetId, nowMillis: number): ReportRange {
  const today = istDateOf(nowMillis);
  const t = mustParse(today);
  switch (preset) {
    case "today":
      return makeRange(today, today);
    case "last7":
      return makeRange(addDays(today, -6), today);
    case "last30":
      return makeRange(addDays(today, -29), today);
    case "last90":
      return makeRange(addDays(today, -89), today);
    case "thisMonth":
      return makeRange(toIso(firstOfMonth(t)), today);
    case "lastMonth": {
      const prev = fromEpochDay(epochDay(firstOfMonth(t)) - 1);
      return makeRange(toIso(firstOfMonth(prev)), toIso(lastOfMonth(prev)));
    }
    case "thisYear":
      return makeRange(toIso({ y: t.y, m: 1, d: 1 }), today);
    case "thisFy":
      // The Indian financial year runs 1 April – 31 March.
      return makeRange(toIso({ y: t.m >= 4 ? t.y : t.y - 1, m: 4, d: 1 }), today);
  }
}

/**
 * Validates a requested range against "now": both strict dates, `from <= to`,
 * `to` not after today in IST, and at most `MAX_RANGE_DAYS` days.
 */
export function validateRange(from: unknown, to: unknown, nowMillis: number): RangeResult {
  if (!parseIsoDate(from) || !parseIsoDate(to)) {
    return { ok: false, code: "INVALID_DATE", error: "Dates must be real calendar dates written as YYYY-MM-DD." };
  }
  const f = from as IsoDate;
  const t = to as IsoDate;
  if (daysInclusive(f, t) < 1) {
    return { ok: false, code: "RANGE_INVERTED", error: "The start date is after the end date." };
  }
  if (daysInclusive(istDateOf(nowMillis), t) > 1) {
    return { ok: false, code: "RANGE_IN_FUTURE", error: "The end date is in the future." };
  }
  if (daysInclusive(f, t) > MAX_RANGE_DAYS) {
    return {
      ok: false,
      code: "RANGE_TOO_LONG",
      error: `A report covers at most ${MAX_RANGE_DAYS} days. Choose a shorter range.`,
    };
  }
  return { ok: true, range: makeRange(f, t) };
}

/** ≤ 31 days → day, ≤ 120 days → week, otherwise month. */
export function defaultGranularity(days: number): Granularity {
  if (days <= DAILY_MAX_DAYS) return "day";
  if (days <= WEEKLY_MAX_DAYS) return "week";
  return "month";
}

export function isGranularity(value: unknown): value is Granularity {
  return typeof value === "string" && (GRANULARITIES as readonly string[]).includes(value);
}

/** The bucket an instant falls in, by its IST date. Weeks start on Monday. */
export function bucketKey(millis: number, granularity: Granularity): string {
  const date = istDateOf(millis);
  if (granularity === "day") return date;
  if (granularity === "week") return mondayOf(date);
  return date.slice(0, 7);
}

/** "30 Sep", "28 Sep" or "Sep 2026" for a bucket key. */
export function bucketLabel(key: string, granularity: Granularity): string {
  if (granularity === "month") {
    const [y, m] = key.split("-").map(Number);
    return `${MONTHS[m - 1]} ${y}`;
  }
  const { m, d } = mustParse(key);
  return `${d} ${MONTHS[m - 1]}`;
}

/** "30 Sep 2026", "28 Sep – 4 Oct 2026", "28 Dec 2026 – 3 Jan 2027", "1 – 30 Sep 2026". */
export function formatDateSpan(from: IsoDate, to: IsoDate): string {
  const a = mustParse(from);
  const b = mustParse(to);
  if (from === to) return `${a.d} ${MONTHS[a.m - 1]} ${a.y}`;
  if (a.y !== b.y) return `${a.d} ${MONTHS[a.m - 1]} ${a.y} – ${b.d} ${MONTHS[b.m - 1]} ${b.y}`;
  if (a.m !== b.m) return `${a.d} ${MONTHS[a.m - 1]} – ${b.d} ${MONTHS[b.m - 1]} ${b.y}`;
  return `${a.d} – ${b.d} ${MONTHS[b.m - 1]} ${b.y}`;
}

/**
 * Every bucket the range touches, in order, including empty ones — a day with
 * no orders is a real zero and is drawn as one. The first and last week or
 * month are clipped to the range, so the buckets tile `[fromMillis, toMillis)`
 * exactly.
 */
export function buckets(range: ReportRange, granularity: Granularity): Bucket[] {
  const out: Bucket[] = [];
  let start: IsoDate = range.from;
  while (daysInclusive(start, range.to) >= 1) {
    let end: IsoDate;
    let fullStart: IsoDate;
    if (granularity === "day") {
      end = start;
      fullStart = start;
    } else if (granularity === "week") {
      fullStart = mondayOf(start);
      end = addDays(fullStart, 6);
    } else {
      fullStart = toIso(firstOfMonth(mustParse(start)));
      end = toIso(lastOfMonth(mustParse(start)));
    }
    const fullEnd = end;
    if (daysInclusive(end, range.to) < 1) end = range.to;

    const key = bucketKey(istDayStartMillis(start), granularity);
    out.push({
      key,
      label: bucketLabel(key, granularity),
      from: start,
      to: end,
      rangeLabel: formatDateSpan(start, end),
      startMillis: istDayStartMillis(start),
      endMillis: istDayStartMillis(addDays(end, 1)),
      partial: start !== fullStart || end !== fullEnd,
    });
    start = addDays(end, 1);
  }
  return out;
}

/**
 * The same buckets moved `days` earlier — the previous period's buckets,
 * aligned one for one with the current ones (bucket i ↔ bucket i). With
 * `days = range.days` they tile `previousRange(range)` exactly, so the totals
 * match it, and a week series stays aligned even when the previous period
 * would have bucketed differently on its own. A shifted week need not start
 * on a Monday (nor a shifted month on the 1st), so each shifted bucket is keyed
 * and labelled by its own first date; `partial` is carried over, since it
 * describes the slot.
 */
export function shiftBuckets(list: readonly Bucket[], days: number): Bucket[] {
  return list.map((b) => {
    const from = addDays(b.from, -days);
    const to = addDays(b.to, -days);
    return {
      key: from,
      label: bucketLabel(from, "day"),
      from,
      to,
      rangeLabel: formatDateSpan(from, to),
      startMillis: b.startMillis - days * DAY_MS,
      endMillis: b.endMillis - days * DAY_MS,
      partial: b.partial,
    };
  });
}

/** The comparison period: the same number of days, ending the day before `range.from`. */
export function previousRange(range: ReportRange): ReportRange {
  const to = addDays(range.from, -1);
  return makeRange(addDays(to, -(range.days - 1)), to);
}

/** "2026-09-01_2026-09-30", for file names. */
export function rangeStamp(range: { from: IsoDate; to: IsoDate }): string {
  return `${range.from}_${range.to}`;
}

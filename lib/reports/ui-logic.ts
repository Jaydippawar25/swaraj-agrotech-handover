/**
 * M6.1 B3 — the reports pages' decisions, as pure functions (UX spec §2.1,
 * §2.2, §3, §5). No React, no DOM, no Firebase, so the rules are tested in
 * node: URL ↔ range, the granularity rule, the KPI-change wording, the
 * "On this page" visibility and the KPI value size at narrow widths.
 */

import { formatDateSpan, defaultGranularity, isGranularity, presetRange, previousRange, validateRange, PRESETS } from "./range";
import type { Granularity, PresetId, ReportRange } from "./range";

export const DEFAULT_PRESET: PresetId = "last30";

/** Day buckets are offered only while they stay readable (UX §2.1): at most this many. */
export const MAX_DAILY_BUCKETS = 120;

export type RangeSelection = { kind: "preset"; preset: PresetId } | { kind: "custom" };

export interface ReportQueryState {
  selection: RangeSelection;
  range: ReportRange;
  /** What the page uses: the chosen granularity if allowed, else the default for the range. */
  granularity: Granularity;
  /** What the user picked (kept in the URL), or null to follow the default. */
  chosenGranularity: Granularity | null;
  /** True when the URL held something unusable and the default range was used instead. */
  fellBack: boolean;
}

function isPreset(value: unknown): value is PresetId {
  return typeof value === "string" && PRESETS.some((p) => p.id === value);
}

/** Granularity options for a range of `days`; Day is disabled beyond `MAX_DAILY_BUCKETS` days. */
export function granularityOptions(days: number): Array<{ value: Granularity; label: string; disabled: boolean }> {
  return [
    { value: "day", label: "Day", disabled: days > MAX_DAILY_BUCKETS },
    { value: "week", label: "Week", disabled: false },
    { value: "month", label: "Month", disabled: false },
  ];
}

/** The chosen granularity when it is allowed for the range, otherwise the range's default. */
export function resolveGranularity(chosen: Granularity | null, days: number): Granularity {
  if (chosen && !granularityOptions(days).find((o) => o.value === chosen)?.disabled) return chosen;
  return defaultGranularity(days);
}

/**
 * Reads the report state from the URL (`?preset=` or `?from=&to=`, plus `?g=`).
 * Anything unusable falls back to the default range (Last 30 days) rather than
 * showing an error page; `fellBack` lets the page say so.
 */
export function parseReportQuery(get: (key: string) => string | null, nowMillis: number): ReportQueryState {
  const g = get("g");
  const chosenGranularity = isGranularity(g) ? g : null;
  const finish = (selection: RangeSelection, range: ReportRange, fellBack: boolean): ReportQueryState => ({
    selection,
    range,
    granularity: resolveGranularity(chosenGranularity, range.days),
    chosenGranularity,
    fellBack,
  });

  const preset = get("preset");
  if (isPreset(preset)) return finish({ kind: "preset", preset }, presetRange(preset, nowMillis), false);

  const from = get("from");
  const to = get("to");
  if (from !== null || to !== null) {
    const checked = validateRange(from, to, nowMillis);
    if (checked.ok) return finish({ kind: "custom" }, checked.range, false);
  }

  const fellBack = preset !== null || from !== null || to !== null;
  return finish({ kind: "preset", preset: DEFAULT_PRESET }, presetRange(DEFAULT_PRESET, nowMillis), fellBack);
}

/** The URL query for a state: the preset by name, or the custom dates; `g` only when chosen. */
export function reportQueryString(state: Pick<ReportQueryState, "selection" | "range" | "chosenGranularity">): string {
  const params = new URLSearchParams();
  if (state.selection.kind === "preset") params.set("preset", state.selection.preset);
  else {
    params.set("from", state.range.from);
    params.set("to", state.range.to);
  }
  if (state.chosenGranularity) params.set("g", state.chosenGranularity);
  return params.toString();
}

/** The API query for one section. */
export function sectionQuery(section: string, range: ReportRange, granularity: Granularity): string {
  return new URLSearchParams({ section, from: range.from, to: range.to, g: granularity }).toString();
}

const GRANULARITY_WORD: Record<Granularity, string> = { day: "daily", week: "weekly", month: "monthly" };

/** "1 – 30 Sep 2026 · daily · compared with 2 – 31 Aug 2026 · India Standard Time". */
export function rangeContextLine(range: ReportRange, granularity: Granularity): string {
  const prev = previousRange(range);
  return [
    formatDateSpan(range.from, range.to),
    GRANULARITY_WORD[granularity],
    `compared with ${formatDateSpan(prev.from, prev.to)}`,
    "India Standard Time",
  ].join(" · ");
}

/** The inline reason a custom range can't be applied, or null when it can. */
export function customRangeError(from: string, to: string, nowMillis: number): string | null {
  if (!from || !to) return "Choose both dates.";
  const checked = validateRange(from, to, nowMillis);
  return checked.ok ? null : checked.error;
}

// ---- KPI change wording (UX §3) -----------------------------------------

export type ChangeTone = "positive" | "negative" | "neutral";

export interface KpiChange {
  /** "▲", "▼", "—" or "" — decorative; the words carry the meaning. */
  arrow: string;
  /** What the tile shows after the arrow. */
  text: string;
  /** The full sentence for assistive technology. */
  srText: string;
  tone: ChangeTone;
}

const percent = new Intl.NumberFormat("en-IN", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/**
 * Whether the previous period can be compared at all (B5b fix): only when the
 * report's data starts on or before the previous period's last day. With no
 * data at all (`dataStartDate` null), there is nothing earlier either.
 */
export function hasEarlierData(dataStartDate: string | null, previousTo: string): boolean {
  return dataStartDate !== null && dataStartDate <= previousTo;
}

/**
 * The change line under a KPI (B5b fix of the B4 wording):
 * - the previous period ends before the data starts → "no earlier data", no arrow;
 * - no basis (e.g. average order value with no paid orders then) → "no orders in <dates>";
 * - 0 → more than 0 → "▲ up from ₹0 in <dates>" ("up from 0" for counts);
 * - more than 0 → 0 → "▼ down to ₹0 vs <dates>";
 * - 0 → 0 → "no change";
 * - otherwise the percentage. Never "+∞%".
 * `invert` is for a figure where a rise is bad (refunds): the colours swap,
 * and with a `noun` the words say "more …" / "fewer …".
 */
export function kpiChange(input: {
  current: number | null;
  previous: number | null;
  ratio: number | null;
  previousLabel: string;
  /** The previous period's last day (IST), compared with `dataStartDate`. */
  previousTo: string;
  /** The IST date the report's data starts, or null when there is none. */
  dataStartDate: string | null;
  /** "money" shows ₹0, "count" shows 0. Default "money". */
  unit?: "money" | "count";
  invert?: boolean;
  noun?: string;
}): KpiChange {
  const { current, previous, ratio, previousLabel, previousTo, dataStartDate, unit = "money", invert = false, noun } = input;
  if (!hasEarlierData(dataStartDate, previousTo)) {
    return {
      arrow: "",
      text: "no earlier data",
      srText: `No earlier data to compare with ${previousLabel}.`,
      tone: "neutral",
    };
  }
  // No basis to compare: e.g. average order value when the previous period had no paid orders.
  if (previous === null) {
    return {
      arrow: "",
      text: `no orders in ${previousLabel}`,
      srText: `No orders in ${previousLabel} to compare with.`,
      tone: "neutral",
    };
  }
  if (current === null) {
    return {
      arrow: "",
      text: "no orders in this period",
      srText: `No orders in this period to compare with ${previousLabel}.`,
      tone: "neutral",
    };
  }
  if (current === previous) {
    return {
      arrow: "—",
      text: `no change vs ${previousLabel}`,
      srText: `No change compared with ${previousLabel}.`,
      tone: "neutral",
    };
  }
  const zero = unit === "money" ? "₹0" : "0";
  const up = current > previous;
  const good = invert ? !up : up;
  // A percentage from 0 would be infinite, and one to 0 says less than the words.
  if (previous === 0 || ratio === null) {
    return {
      arrow: "▲",
      text: `up from ${zero} in ${previousLabel}`,
      srText: `Up from ${zero} in ${previousLabel}.`,
      tone: good ? "positive" : "negative",
    };
  }
  if (current === 0) {
    return {
      arrow: "▼",
      text: `down to ${zero} vs ${previousLabel}`,
      srText: `Down to ${zero} compared with ${previousLabel}.`,
      tone: good ? "positive" : "negative",
    };
  }
  const pct = `${percent.format(Math.abs(ratio) * 100)}%`;
  const words = invert && noun ? ` ${up ? "more" : "fewer"} ${noun}` : "";
  return {
    arrow: up ? "▲" : "▼",
    text: `${pct}${words} vs ${previousLabel}`,
    srText: `${up ? "Up" : "Down"} ${pct}${words} compared with ${previousLabel}.`,
    tone: good ? "positive" : "negative",
  };
}

// ---- layout rules -------------------------------------------------------

/** "On this page" links show above 4 sections (approval change 3). */
export function showSectionChips(sectionCount: number): boolean {
  return sectionCount > 4;
}

/**
 * Which "On this page" link is current while scrolling (B4 polish a): the
 * last section whose top has passed `threshold` (a line a little below the
 * top of the viewport). Above the first section — the top of the page — it
 * is the first one. `tops` are the sections' tops relative to the viewport,
 * in page order.
 */
export function activeSectionIndex(tops: readonly number[], threshold: number): number {
  let active = 0;
  tops.forEach((top, i) => {
    if (top <= threshold) active = i;
  });
  return active;
}

/**
 * The KPI value's size classes (approval change 4). The tile is a container,
 * so the value starts small and steps up to `text-money` only when the tile is
 * wide enough for that many characters; it is never cut off, and a value that
 * still does not fit wraps rather than overflowing.
 */
export function kpiValueClass(text: string): string {
  const wrap = "[overflow-wrap:anywhere]";
  if (text.length <= 9) return `text-2xl @min-[11rem]:text-money ${wrap}`;
  if (text.length <= 12) return `text-xl @min-[13rem]:text-money ${wrap}`;
  return `text-lg @min-[15rem]:text-money ${wrap}`;
}

// ---- chart text ---------------------------------------------------------

/** "partial, 3 of 7 days" for a clipped week or month bucket; undefined when the bucket is whole. */
export function partialNote(bucket: { from: string; to: string; partial: boolean }, granularity: Granularity): string | undefined {
  if (!bucket.partial || granularity === "day") return undefined;
  const [fy, fm, fd] = bucket.from.split("-").map(Number);
  const [ty, tm, td] = bucket.to.split("-").map(Number);
  const days = Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / 86_400_000) + 1;
  const full = granularity === "week" ? 7 : new Date(Date.UTC(fy, fm, 0)).getUTCDate();
  return `partial, ${days} of ${full} days`;
}

/**
 * The one-sentence chart summary screen readers hear (UX spec §6), e.g.
 * "Net sales by day, 1 – 30 Sep 2026: ₹4,12,300.00 in total; highest on
 * 30 Sep 2026 (₹31,200.00)." An all-zero series says so plainly.
 */
export function seriesSummary(input: {
  title: string;
  span: string;
  points: Array<{ rangeLabel: string; value: number }>;
  format: (v: number) => string;
  total?: boolean;
  /** "highest on" for a time series; "led by" for a ranked list. */
  topPhrase?: string;
}): string {
  const { title, span, points, format, total = true, topPhrase = "highest on" } = input;
  if (points.length === 0 || points.every((p) => p.value === 0)) return `${title}, ${span}: nothing in this period.`;
  const sum = points.reduce((n, p) => n + p.value, 0);
  const top = points.reduce((best, p) => (p.value > best.value ? p : best), points[0]);
  const head = total ? `${format(sum)} in total; ${topPhrase}` : topPhrase;
  return `${title}, ${span}: ${head} ${top.rangeLabel} (${format(top.value)}).`;
}

/**
 * M6.1 B3 — chart scale helpers (UX spec §4.4). Pure: no React, no DOM.
 *
 * - `niceTicks`: a y axis from 0 to a clean maximum (0 / 20,000 / 40,000);
 * - `formatCompactRupees` / `formatCompactCount`: en-IN compact axis labels
 *   ("₹20k", "₹1.2L", "₹3.4Cr"); full values belong in the tooltip and table;
 * - `thinLabels`: which x labels to draw, always keeping the first and last;
 * - `nearestIndex`: the bucket nearest a pointer position.
 *
 * Axis labels are display only. No money is computed here: tooltips and
 * tables format the exact integer paise with `formatPaise`.
 */

/** The smallest "nice" step (1, 2, 2.5 or 5 × 10^k) that is ≥ `raw`. */
function niceStep(raw: number): number {
  if (raw <= 0) return 1;
  const exponent = Math.floor(Math.log10(raw));
  const base = 10 ** exponent;
  for (const m of [1, 2, 2.5, 5, 10]) {
    if (m * base >= raw - 1e-9 * base) return m * base;
  }
  return 10 * base;
}

/**
 * Ticks from 0 to a clean maximum that covers `max`, about `target` intervals.
 * A series that is all zero still gets an axis ([0, 1]) so it draws on the baseline.
 * Steps never go below 1, so counts never get fractional ticks.
 */
export function niceTicks(max: number, target = 4): { ticks: number[]; max: number } {
  if (!Number.isFinite(max) || max <= 0) return { ticks: [0, 1], max: 1 };
  const step = Math.max(1, niceStep(max / target));
  const top = Math.ceil(max / step - 1e-9) * step;
  const ticks: number[] = [];
  for (let v = 0; v <= top + step / 2; v += step) ticks.push(Math.round(v * 1e6) / 1e6);
  return { ticks, max: top };
}

/** One decimal, without a trailing ".0": 1.2, 20, 2.5. */
function oneDecimal(n: number): string {
  const r = Math.round(n * 10) / 10;
  return Number.isInteger(r) ? String(r) : r.toFixed(1);
}

/**
 * A count in Indian compact form: 950, 20k, 1.2L, 3.4Cr. A value that rounds
 * up into the next unit takes that unit (99,999 → "1L", never "100k"; 999 stays "999").
 */
export function formatCompactCount(n: number): string {
  const sign = n < 0 ? "-" : "";
  const a = Math.abs(n);
  const tenth = (v: number) => Math.round(v * 10) / 10;
  if (tenth(a) < 1e3) return `${sign}${oneDecimal(a)}`;
  if (tenth(a / 1e3) < 100) return `${sign}${oneDecimal(a / 1e3)}k`; // under one lakh
  if (tenth(a / 1e5) < 100) return `${sign}${oneDecimal(a / 1e5)}L`; // under one crore
  return `${sign}${oneDecimal(a / 1e7)}Cr`;
}

/** Paise as a compact rupee axis label: ₹950, ₹20k, ₹1.2L, ₹3.4Cr. */
export function formatCompactRupees(paise: number): string {
  const label = formatCompactCount(paise / 100);
  return label.startsWith("-") ? `-₹${label.slice(1)}` : `₹${label}`;
}

/**
 * The indices of the labels to draw for `count` evenly spaced labels, at most
 * `max` of them, always including the first and the last. The last label is
 * drawn right-aligned at its point, so a label closer to it than one full step
 * would collide: that label is dropped (B4 polish i).
 */
export function thinLabels(count: number, max: number): number[] {
  if (count <= 0) return [];
  if (count === 1) return [0];
  const budget = Math.max(2, Math.floor(max));
  if (count <= budget) return Array.from({ length: count }, (_, i) => i);
  const step = Math.ceil((count - 1) / (budget - 1));
  const kept: number[] = [];
  for (let i = 0; i < count - 1; i += step) kept.push(i);
  const last = count - 1;
  while (kept.length > 1 && last - kept[kept.length - 1] < step) kept.pop();
  kept.push(last);
  return kept;
}

/** The index of the position nearest `x` (positions ascending). Null for an empty list. */
export function nearestIndex(x: number, positions: readonly number[]): number | null {
  if (positions.length === 0) return null;
  let lo = 0;
  let hi = positions.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (positions[mid] < x) lo = mid + 1;
    else hi = mid;
  }
  if (lo > 0 && Math.abs(positions[lo - 1] - x) <= Math.abs(positions[lo] - x)) return lo - 1;
  return lo;
}

/** Evenly spaced centres for `count` points across `[start, end]` (one point sits in the middle). */
export function pointPositions(count: number, start: number, end: number): number[] {
  if (count <= 0) return [];
  if (count === 1) return [(start + end) / 2];
  const step = (end - start) / (count - 1);
  return Array.from({ length: count }, (_, i) => start + i * step);
}

/**
 * An SVG path for a bar with a rounded data end and a square baseline end.
 * Vertical bars grow up from `baseline`; horizontal bars grow right from it.
 */
export function barPath(
  orientation: "vertical" | "horizontal",
  baseline: number,
  offset: number,
  thickness: number,
  length: number,
  radius: number
): string {
  if (length <= 0 || thickness <= 0) return "";
  const r = Math.max(0, Math.min(radius, thickness / 2, length));
  if (orientation === "vertical") {
    const x0 = offset;
    const x1 = offset + thickness;
    const top = baseline - length;
    return [
      `M${x0},${baseline}`,
      `L${x0},${top + r}`,
      `Q${x0},${top} ${x0 + r},${top}`,
      `L${x1 - r},${top}`,
      `Q${x1},${top} ${x1},${top + r}`,
      `L${x1},${baseline}`,
      "Z",
    ].join(" ");
  }
  const y0 = offset;
  const y1 = offset + thickness;
  const end = baseline + length;
  return [
    `M${baseline},${y0}`,
    `L${end - r},${y0}`,
    `Q${end},${y0} ${end},${y0 + r}`,
    `L${end},${y1 - r}`,
    `Q${end},${y1} ${end - r},${y1}`,
    `L${baseline},${y1}`,
    "Z",
  ].join(" ");
}

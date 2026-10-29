/**
 * M6.4 E4 — financial years (decision 4: 1 April to 31 March, IST). Pure.
 *
 * An FY id is `FY{yyyy}-{yy}` ("FY2026-27"), never `yyyy-mm`, so it can't be
 * mistaken for a month. The one FY function is `fyOfMillis` in
 * `delivery-stats-rules.mjs`, which the delivery hook and the backfill share.
 */

import { fyOfMillis } from "./delivery-stats-rules.mjs";

const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;
const FY_ID = /^FY(\d{4})-(\d{2})$/;

/** The FY of an instant: `fyOf(Date.UTC(2026, 3, 1) - 5.5 h)` → "FY2026-27". */
export function fyOf(millis: number): string {
  return fyOfMillis(millis);
}

/** A well-formed FY id whose two years follow each other ("FY2025-26", not "FY2025-27"). */
export function isFyId(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const m = FY_ID.exec(value);
  return Boolean(m) && (Number(m![1]) + 1) % 100 === Number(m![2]);
}

/** The year the FY starts in: "FY2025-26" → 2025. */
export function fyStartYear(fy: string): number {
  if (!isFyId(fy)) throw new Error(`Not a financial year: ${fy}`);
  return Number(fy.slice(2, 6));
}

/** `[start, end)` in millis: 1 April 00:00 IST to the next 1 April 00:00 IST. */
export function fyRange(fy: string): { startMillis: number; endMillis: number } {
  const y = fyStartYear(fy);
  return { startMillis: Date.UTC(y, 3, 1) - IST_OFFSET_MS, endMillis: Date.UTC(y + 1, 3, 1) - IST_OFFSET_MS };
}

/** The FY before: "FY2026-27" → "FY2025-26". */
export function previousFy(fy: string): string {
  const y = fyStartYear(fy) - 1;
  return `FY${y}-${String((y + 1) % 100).padStart(2, "0")}`;
}

/** True once the FY has ended (its 31 March has passed in IST). */
export function isCompletedFy(fy: string, nowMillis: number): boolean {
  return isFyId(fy) && nowMillis >= fyRange(fy).endMillis;
}

/** The FY that most recently ended. */
export function lastCompletedFy(nowMillis: number): string {
  return previousFy(fyOf(nowMillis));
}

/** "FY2026-27" → "FY 2026–27" (an en dash). */
export function fyLabel(fy: string): string {
  return isFyId(fy) ? `FY ${fy.slice(2, 6)}–${fy.slice(7)}` : fy;
}

/** "FY2025-26" → "1 Apr 2025 – 31 Mar 2026". */
export function fyRangeLabel(fy: string): string {
  const y = fyStartYear(fy);
  return `1 Apr ${y} – 31 Mar ${y + 1}`;
}

/** The completed FYs among `fys`, newest first, each once (plan §7.3, Q29). */
export function completedFysOf(fys: Iterable<string>, nowMillis: number): string[] {
  return [...new Set(fys)].filter((fy) => isCompletedFy(fy, nowMillis)).sort((a, b) => (a < b ? 1 : a > b ? -1 : 0));
}

/**
 * M6.1 B3 — chart geometry (UX spec §3 "Geometry is not CSS", §4.4).
 *
 * The one source of every size and spacing the SVG charts use. These are SVG
 * user units passed as attributes (`strokeWidth`, `r`, `height`), not Tailwind
 * classes, so the token guard's "no hard-coded px class" rule holds and the
 * numbers live in one reviewed place. Colours are never here: marks use
 * `var(--chart-…)` tokens from `styles/globals.css`.
 */

export const CHART = {
  /** Line series stroke (2px, round join and cap). */
  lineWidth: 2,
  /** End and focus markers: r ≥ 4 (8px), with a 2px surface ring. */
  markerRadius: 4,
  activeMarkerRadius: 6,
  markerRing: 2,
  /** Bars: at most 24 thick, a 4 rounded data end, a 2 surface gap between neighbours. */
  barMaxThickness: 24,
  barRadius: 4,
  barGap: 2,
  /** A horizontal (ranked) bar row: the label line above, then the bar. */
  rowLabelHeight: 18,
  rowBarThickness: 16,
  rowGap: 12,
  /** The value band reserved at the right of horizontal bars, so a value at the tip always fits. */
  valueBand: 96,
  /** Hit targets are at least this wide, never only the painted mark. */
  hitMin: 24,
  /** Hairlines: gridlines, the baseline and the crosshair. */
  hairline: 1,
  /** The previous-period line: grey and dashed, so it reads in print and forced colours too. */
  compareDash: "4 4",
  /** Plot height by breakpoint, excluding the axis band. */
  plotHeightMobile: 200,
  plotHeightDesktop: 260,
  /** Container width below which the mobile height and label budget apply (the `sm` breakpoint). */
  mobileBelow: 640,
  /** Axis bands and padding around the plot. */
  axisLeft: 56,
  axisBottom: 28,
  padTop: 16,
  padRight: 16,
  /** Gap between a tick label and the plot. */
  tickGap: 8,
  /** At most this many x labels (the first and last are always kept). */
  maxXLabelsMobile: 6,
  maxXLabelsDesktop: 12,
  /** Tooltip offset from its anchor point. */
  tooltipOffset: 12,
} as const;

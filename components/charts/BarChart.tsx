"use client";

import React from "react";
import { motion, useReducedMotion } from "framer-motion";
import { CHART } from "@/lib/charts/spec";
import { barPath, niceTicks, thinLabels } from "@/lib/charts/scale";
import { chartGrow } from "@/lib/motion";
import { ChartFrame, type ChartGeometry } from "@/components/charts/ChartFrame";

/**
 * A bar chart (UX spec §4.1–§4.4, Q5a), one series in `--chart-1`:
 * - **vertical**: one column per bucket (orders, new clients, payouts), one y
 *   axis from 0, no number on every column — the tooltip and table carry them;
 * - **horizontal**: ranked categories (top products, levels), the label above
 *   each bar and the value at its tip, in a reserved band so it always fits.
 *
 * Bars are at most 24 thick with a 4 rounded data end, square at the baseline,
 * and a 2 surface gap between neighbours. The hit target is the whole band.
 */

export interface BarDatum {
  key: string;
  label: string;
  rangeLabel?: string;
  value: number;
  note?: string;
}

export interface BarChartProps {
  title: string;
  summary: string;
  orientation: "vertical" | "horizontal";
  data: BarDatum[];
  seriesName: string;
  formatValue: (v: number) => string;
  formatAxis: (v: number) => string;
  maxBars?: number;
}

const rowHeight = CHART.rowLabelHeight + CHART.rowBarThickness + CHART.rowGap;

function verticalLayout(geo: ChartGeometry, count: number, maxValue: number) {
  const plotH = geo.mobile ? CHART.plotHeightMobile : CHART.plotHeightDesktop;
  const top = CHART.padTop;
  const bottom = top + plotH;
  const left = CHART.axisLeft;
  const right = Math.max(left + 1, geo.width - CHART.padRight);
  const band = (right - left) / Math.max(1, count);
  const thickness = Math.max(1, Math.min(CHART.barMaxThickness, band - CHART.barGap));
  const { ticks, max } = niceTicks(maxValue);
  const y = (v: number) => bottom - (v / max) * plotH;
  const centre = (i: number) => left + i * band + band / 2;
  return { top, bottom, left, right, band, thickness, ticks, max, plotH, y, centre };
}

function horizontalLayout(geo: ChartGeometry, maxValue: number) {
  const barSpace = Math.max(1, geo.width - CHART.valueBand);
  const length = (v: number) => (maxValue > 0 ? (v / maxValue) * barSpace : 0);
  const rowTop = (i: number) => CHART.padTop + i * rowHeight;
  return { barSpace, length, rowTop };
}

/** A label trimmed to fit `room` (an estimate of 7 units per character); the full text is in the tooltip and table. */
function fit(text: string, room: number): string {
  const maxChars = Math.max(4, Math.floor(room / 7));
  return text.length <= maxChars ? text : `${text.slice(0, maxChars - 1)}…`;
}

export function BarChart({ title, summary, orientation, data, seriesName, formatValue, formatAxis, maxBars }: BarChartProps) {
  const reduce = useReducedMotion();
  const rows = maxBars ? data.slice(0, maxBars) : data;
  const count = rows.length;
  const maxValue = Math.max(0, ...rows.map((d) => d.value));
  const vertical = orientation === "vertical";

  const heightFor = (width: number) =>
    vertical
      ? CHART.padTop + (width > 0 && width < CHART.mobileBelow ? CHART.plotHeightMobile : CHART.plotHeightDesktop) + CHART.axisBottom
      : CHART.padTop + Math.max(1, count) * rowHeight;

  const detail = (d: BarDatum) => [d.rangeLabel ?? (vertical ? undefined : d.label), d.note].filter(Boolean).join(" · ") || undefined;

  return (
    <ChartFrame
      title={title}
      summary={summary}
      count={count}
      axis={vertical ? "x" : "y"}
      heightFor={heightFor}
      indexAt={(x, y, geo) => {
        if (vertical) {
          const l = verticalLayout(geo, count, maxValue);
          const i = Math.floor((x - l.left) / l.band);
          return i >= 0 && i < count ? i : null;
        }
        const i = Math.floor((y - CHART.padTop) / rowHeight);
        return i >= 0 && i < count ? i : null;
      }}
      anchorAt={(i, geo) => {
        if (vertical) {
          const l = verticalLayout(geo, count, maxValue);
          return { x: l.centre(i), y: l.y(rows[i].value) };
        }
        const h = horizontalLayout(geo, maxValue);
        return { x: h.length(rows[i].value), y: h.rowTop(i) + CHART.rowLabelHeight };
      }}
      tooltipRows={(i) => [
        { value: formatValue(rows[i].value), name: vertical ? seriesName : rows[i].label, detail: detail(rows[i]), stroke: "var(--chart-1)" },
      ]}
      announce={(i) => {
        const d = rows[i];
        const where = d.rangeLabel ?? d.label;
        return `${where}${d.note ? ` (${d.note})` : ""}: ${seriesName} ${formatValue(d.value)}.`;
      }}
    >
      {(geo, active) => {
        if (vertical) {
          const l = verticalLayout(geo, count, maxValue);
          const labels = thinLabels(count, geo.mobile ? CHART.maxXLabelsMobile : CHART.maxXLabelsDesktop);
          return (
            <svg width={geo.width} height={geo.height} viewBox={`0 0 ${geo.width} ${geo.height}`} aria-hidden="true" focusable="false">
              {l.ticks.map((t) => (
                <g key={t}>
                  <line x1={l.left} x2={l.right} y1={l.y(t)} y2={l.y(t)} stroke="var(--chart-grid)" strokeWidth={CHART.hairline} />
                  <text
                    x={l.left - CHART.tickGap}
                    y={l.y(t)}
                    textAnchor="end"
                    dominantBaseline="middle"
                    className="text-meta tabular-nums"
                    fill="var(--chart-axis)"
                  >
                    {formatAxis(t)}
                  </text>
                </g>
              ))}
              {rows.map((d, i) => (
                <motion.path
                  key={d.key}
                  d={barPath("vertical", l.bottom, l.centre(i) - l.thickness / 2, l.thickness, l.bottom - l.y(d.value), CHART.barRadius)}
                  fill="var(--chart-1)"
                  stroke={active === i ? "var(--text-muted)" : "none"}
                  strokeWidth={CHART.lineWidth}
                  style={{ transformBox: "fill-box", transformOrigin: "bottom" }}
                  variants={chartGrow}
                  custom={{ axis: "y", index: i }}
                  initial={reduce ? false : "hidden"}
                  animate="visible"
                />
              ))}
              {labels.map((i) => (
                <text
                  key={rows[i].key}
                  x={l.centre(i)}
                  y={l.bottom + CHART.axisBottom - CHART.tickGap}
                  textAnchor={count === 1 ? "middle" : i === 0 ? "start" : i === count - 1 ? "end" : "middle"}
                  className="text-meta"
                  fill="var(--chart-axis)"
                >
                  {rows[i].label}
                </text>
              ))}
            </svg>
          );
        }

        const h = horizontalLayout(geo, maxValue);
        return (
          <svg width={geo.width} height={geo.height} viewBox={`0 0 ${geo.width} ${geo.height}`} aria-hidden="true" focusable="false">
            {rows.map((d, i) => {
              const top = h.rowTop(i);
              const barTop = top + CHART.rowLabelHeight;
              const len = h.length(d.value);
              return (
                <g key={d.key}>
                  <text x={0} y={top + CHART.rowLabelHeight - CHART.tickGap / 2} className="text-meta" fill="var(--text)">
                    {fit(d.label, geo.width)}
                  </text>
                  <motion.path
                    d={barPath("horizontal", 0, barTop, CHART.rowBarThickness, len, CHART.barRadius)}
                    fill="var(--chart-1)"
                    stroke={active === i ? "var(--text-muted)" : "none"}
                    strokeWidth={CHART.lineWidth}
                    style={{ transformBox: "fill-box", transformOrigin: "left" }}
                    variants={chartGrow}
                    custom={{ axis: "x", index: i }}
                    initial={reduce ? false : "hidden"}
                    animate="visible"
                  />
                  <text
                    x={len + CHART.tickGap}
                    y={barTop + CHART.rowBarThickness / 2}
                    dominantBaseline="middle"
                    className="text-meta tabular-nums"
                    fill="var(--text-secondary)"
                  >
                    {formatValue(d.value)}
                  </text>
                </g>
              );
            })}
          </svg>
        );
      }}
    </ChartFrame>
  );
}

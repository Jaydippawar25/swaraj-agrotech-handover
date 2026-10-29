"use client";

import React from "react";
import { motion, useReducedMotion } from "framer-motion";
import { CHART } from "@/lib/charts/spec";
import { nearestIndex, niceTicks, pointPositions, thinLabels } from "@/lib/charts/scale";
import { chartDraw } from "@/lib/motion";
import { ChartFrame, CompareLegend, type ChartGeometry } from "@/components/charts/ChartFrame";
import type { TooltipRow } from "@/components/charts/ChartTooltip";

/**
 * A line chart for change over time (UX spec §4.1–§4.4, Q5a): one series in
 * `--chart-1`, optionally the previous period in grey, dashed, aligned bucket
 * for bucket. One y axis from 0. A null value is a gap, never a 0.
 */

export interface ChartPoint {
  key: string;
  label: string;
  rangeLabel: string;
  value: number | null;
  /** e.g. "partial, 3 of 7 days" */
  note?: string;
}

export interface LineChartProps {
  title: string;
  summary: string;
  series: ChartPoint[];
  previous?: ChartPoint[];
  seriesName: string;
  previousName?: string;
  formatValue: (v: number) => string;
  formatAxis: (v: number) => string;
}

function layout(geo: ChartGeometry, count: number, maxValue: number) {
  const plotH = geo.mobile ? CHART.plotHeightMobile : CHART.plotHeightDesktop;
  const top = CHART.padTop;
  const bottom = top + plotH;
  const left = CHART.axisLeft;
  const right = Math.max(left + 1, geo.width - CHART.padRight);
  const { ticks, max } = niceTicks(maxValue);
  const xs = pointPositions(count, left + CHART.markerRadius, right - CHART.markerRadius);
  const y = (v: number) => bottom - (v / max) * plotH;
  return { top, bottom, left, right, ticks, xs, y };
}

function pathFor(points: ChartPoint[], xs: number[], y: (v: number) => number): string {
  let d = "";
  let pen = false;
  points.forEach((p, i) => {
    if (p.value === null) {
      pen = false;
      return;
    }
    d += `${pen ? "L" : "M"}${xs[i]},${y(p.value)} `;
    pen = true;
  });
  return d.trim();
}

export function LineChart({ title, summary, series, previous, seriesName, previousName, formatValue, formatAxis }: LineChartProps) {
  // Framer applies `initial` only when the path mounts, so the line draws in
  // on first load and later data swaps don't redraw it (UX §4.9).
  const reduce = useReducedMotion();

  const count = series.length;
  const values = [...series, ...(previous ?? [])].map((p) => p.value ?? 0);
  const maxValue = Math.max(0, ...values);
  const heightFor = (width: number) =>
    CHART.padTop + (width > 0 && width < CHART.mobileBelow ? CHART.plotHeightMobile : CHART.plotHeightDesktop) + CHART.axisBottom;

  const lastIndex = (() => {
    for (let i = count - 1; i >= 0; i -= 1) if (series[i].value !== null) return i;
    return -1;
  })();

  const tooltipRows = (i: number): TooltipRow[] => {
    const rows: TooltipRow[] = [];
    const p = series[i];
    rows.push({
      value: p.value === null ? "No data" : formatValue(p.value),
      name: seriesName,
      detail: p.note ? `${p.rangeLabel} · ${p.note}` : p.rangeLabel,
      stroke: "var(--chart-1)",
    });
    const q = previous?.[i];
    if (q) {
      rows.push({
        value: q.value === null ? "No data" : formatValue(q.value),
        name: previousName ?? "Previous period",
        detail: q.rangeLabel,
        stroke: "var(--chart-compare)",
        dashed: true,
      });
    }
    return rows;
  };

  const announce = (i: number) => {
    const p = series[i];
    let text = `${p.rangeLabel}${p.note ? ` (${p.note})` : ""}: ${seriesName} ${p.value === null ? "no data" : formatValue(p.value)}.`;
    const q = previous?.[i];
    if (q) text += ` Previous period, ${q.rangeLabel}: ${q.value === null ? "no data" : formatValue(q.value)}.`;
    return text;
  };

  return (
    <ChartFrame
      title={title}
      summary={summary}
      count={count}
      axis="x"
      heightFor={heightFor}
      indexAt={(x, _y, geo) => nearestIndex(x, layout(geo, count, maxValue).xs)}
      anchorAt={(i, geo) => {
        const l = layout(geo, count, maxValue);
        return { x: l.xs[i], y: l.y(series[i].value ?? 0) };
      }}
      tooltipRows={tooltipRows}
      announce={announce}
      legend={previous ? <CompareLegend previousName={previousName ?? "Previous period"} /> : undefined}
    >
      {(geo, active) => {
        const l = layout(geo, count, maxValue);
        const labels = thinLabels(count, geo.mobile ? CHART.maxXLabelsMobile : CHART.maxXLabelsDesktop);
        const line = pathFor(series, l.xs, l.y);
        const prevLine = previous ? pathFor(previous, l.xs, l.y) : "";
        const end = lastIndex >= 0 ? series[lastIndex] : null;
        const endX = lastIndex >= 0 ? l.xs[lastIndex] : 0;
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
            {labels.map((i) => (
              <text
                key={series[i].key}
                x={l.xs[i]}
                y={l.bottom + CHART.axisBottom - CHART.tickGap}
                textAnchor={count === 1 ? "middle" : i === 0 ? "start" : i === count - 1 ? "end" : "middle"}
                className="text-meta"
                fill="var(--chart-axis)"
              >
                {series[i].label}
              </text>
            ))}
            {!previous && line && (
              <path
                d={`${line} L${l.xs[lastIndex]},${l.bottom} L${l.xs[series.findIndex((p) => p.value !== null)]},${l.bottom} Z`}
                fill="var(--chart-1)"
                fillOpacity={0.1}
                stroke="none"
              />
            )}
            {prevLine && (
              <path
                d={prevLine}
                fill="none"
                stroke="var(--chart-compare)"
                strokeWidth={CHART.lineWidth}
                strokeDasharray={CHART.compareDash}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            )}
            {line && (
              <motion.path
                d={line}
                fill="none"
                stroke="var(--chart-1)"
                strokeWidth={CHART.lineWidth}
                strokeLinejoin="round"
                strokeLinecap="round"
                variants={chartDraw}
                initial={reduce ? false : "hidden"}
                animate="visible"
              />
            )}
            {active !== null && (
              <line
                x1={l.xs[active]}
                x2={l.xs[active]}
                y1={l.top}
                y2={l.bottom}
                stroke="var(--chart-crosshair)"
                strokeWidth={CHART.hairline}
              />
            )}
            {end && end.value !== null && (
              <>
                <circle
                  cx={endX}
                  cy={l.y(end.value)}
                  r={CHART.markerRadius}
                  fill="var(--chart-1)"
                  stroke="var(--surface)"
                  strokeWidth={CHART.markerRing}
                />
                <text
                  x={endX > geo.width / 2 ? endX - CHART.tickGap : endX + CHART.tickGap}
                  y={Math.max(l.top + CHART.tickGap, l.y(end.value) - CHART.tickGap * 1.5)}
                  textAnchor={endX > geo.width / 2 ? "end" : "start"}
                  className="text-meta font-medium tabular-nums"
                  fill="var(--text)"
                >
                  {`${formatValue(end.value)} · ${end.label}`}
                </text>
              </>
            )}
            {active !== null && series[active].value !== null && (
              <circle
                cx={l.xs[active]}
                cy={l.y(series[active].value as number)}
                r={CHART.activeMarkerRadius}
                fill="var(--chart-1)"
                stroke="var(--surface)"
                strokeWidth={CHART.markerRing}
              />
            )}
            {active !== null && previous?.[active] && previous[active].value !== null && (
              <circle
                cx={l.xs[active]}
                cy={l.y(previous[active].value as number)}
                r={CHART.markerRadius}
                fill="var(--chart-compare)"
                stroke="var(--surface)"
                strokeWidth={CHART.markerRing}
              />
            )}
          </svg>
        );
      }}
    </ChartFrame>
  );
}

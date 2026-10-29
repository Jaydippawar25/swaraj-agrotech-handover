"use client";

import React from "react";

/**
 * The chart tooltip (UX spec §4.5): a `--surface` panel with a `--border`
 * border, `shadow-sm` and `rounded-md`. Each row leads with the value (strong,
 * `--text`) and follows with the series name, keyed by a short stroke of the
 * series colour. Labels arrive as React children, so names are always text,
 * never HTML.
 */

export interface TooltipRow {
  value: string;
  name: string;
  detail?: string;
  /** The stroke key: the series colour token and whether it is dashed. */
  stroke: string;
  dashed?: boolean;
}

export function ChartTooltip({
  rows,
  position,
}: {
  rows: TooltipRow[];
  /** Absolute placement inside the chart frame, already flipped to stay inside it. */
  position: React.CSSProperties;
}) {
  return (
    <div
      className="pointer-events-none absolute z-10 min-w-36 max-w-64 rounded-md border border-border bg-surface shadow-sm px-3 py-2 flex flex-col gap-2"
      style={position}
      aria-hidden="true"
    >
      {rows.map((row, i) => (
        <div key={i} className="flex flex-col gap-0.5">
          <span className="text-body font-semibold tabular-nums text-text">{row.value}</span>
          <span className="flex items-center gap-1.5 text-meta text-text-secondary">
            <svg width="14" height="4" viewBox="0 0 14 4" className="shrink-0" focusable="false">
              <line
                x1="0"
                y1="2"
                x2="14"
                y2="2"
                stroke={row.stroke}
                strokeWidth={2}
                strokeLinecap="round"
                strokeDasharray={row.dashed ? "3 3" : undefined}
              />
            </svg>
            {row.name}
          </span>
          {row.detail && <span className="text-meta text-text-muted">{row.detail}</span>}
        </div>
      ))}
    </div>
  );
}

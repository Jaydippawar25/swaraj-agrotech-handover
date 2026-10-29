"use client";

import React, { useCallback, useEffect, useId, useRef, useState } from "react";
import { CHART } from "@/lib/charts/spec";
import { ChartTooltip, type TooltipRow } from "@/components/charts/ChartTooltip";

/**
 * The shared chart frame (UX spec §4.4–§4.6, §6): sizing, the keyboard and
 * pointer layer, the tooltip and the announcements.
 *
 * - **One Tab stop.** The frame is `role="group"` with
 *   `aria-roledescription="chart"`, named by its visible title and described by
 *   a visually hidden summary. The SVG the child draws is `aria-hidden`.
 * - **Keyboard.** ←/→ (or ↑/↓ for ranked rows) move between points, Home/End
 *   jump to the ends, Escape hides the tooltip. Each keyboard move is
 *   announced through a polite live line.
 * - **Pointer.** The child says which point is nearest a position, so the hit
 *   target is the whole band, never only the painted mark.
 */

export interface ChartGeometry {
  width: number;
  height: number;
  mobile: boolean;
}

export interface ChartFrameProps {
  title: string;
  summary: string;
  count: number;
  /** "x": the points run left to right (lines, columns); "y": top to bottom (ranked bars). */
  axis: "x" | "y";
  /** The frame's height for a measured width. */
  heightFor: (width: number) => number;
  indexAt: (x: number, y: number, geo: ChartGeometry) => number | null;
  anchorAt: (index: number, geo: ChartGeometry) => { x: number; y: number };
  tooltipRows: (index: number) => TooltipRow[];
  announce: (index: number) => string;
  legend?: React.ReactNode;
  children: (geo: ChartGeometry, active: number | null) => React.ReactNode;
}

export function ChartFrame({
  title,
  summary,
  count,
  axis,
  heightFor,
  indexAt,
  anchorAt,
  tooltipRows,
  announce,
  legend,
  children,
}: ChartFrameProps) {
  const titleId = useId();
  const summaryId = useId();
  const plotRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [active, setActive] = useState<number | null>(null);
  const [spoken, setSpoken] = useState("");

  useEffect(() => {
    const el = plotRef.current;
    if (!el) return;
    const observer = new ResizeObserver((entries) => {
      const next = Math.floor(entries[0]?.contentRect.width ?? 0);
      setWidth((prev) => (prev === next ? prev : next));
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const geo: ChartGeometry = { width, height: heightFor(width), mobile: width > 0 && width < CHART.mobileBelow };

  const moveTo = useCallback(
    (index: number) => {
      const clamped = Math.max(0, Math.min(count - 1, index));
      setActive(clamped);
      setSpoken(announce(clamped));
    },
    [announce, count]
  );

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (count === 0) return;
    const next = axis === "x" ? "ArrowRight" : "ArrowDown";
    const prev = axis === "x" ? "ArrowLeft" : "ArrowUp";
    if (e.key === next) moveTo(active === null ? 0 : active + 1);
    else if (e.key === prev) moveTo(active === null ? count - 1 : active - 1);
    else if (e.key === "Home") moveTo(0);
    else if (e.key === "End") moveTo(count - 1);
    else if (e.key === "Escape") {
      setActive(null);
      return;
    } else return;
    e.preventDefault();
  };

  const onPointer = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = plotRef.current?.getBoundingClientRect();
    if (!rect || width === 0) return;
    setActive(indexAt(e.clientX - rect.left, e.clientY - rect.top, geo));
  };

  let tooltip: React.ReactNode = null;
  if (active !== null && active < count && width > 0) {
    const { x, y } = anchorAt(active, geo);
    const off = CHART.tooltipOffset;
    const position: React.CSSProperties = {
      ...(x > width / 2 ? { right: width - x + off } : { left: x + off }),
      ...(y > geo.height / 2 ? { bottom: geo.height - y + off } : { top: y + off }),
    };
    tooltip = <ChartTooltip rows={tooltipRows(active)} position={position} />;
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <p id={titleId} className="m-0 text-label text-text-secondary">
          {title}
        </p>
        {legend}
      </div>
      <div
        role="group"
        aria-roledescription="chart"
        aria-labelledby={titleId}
        aria-describedby={summaryId}
        tabIndex={0}
        onKeyDown={onKeyDown}
        onBlur={() => setActive(null)}
        className="relative rounded-md outline-none focus-visible:shadow-focus-ring"
      >
        <p id={summaryId} className="sr-only">
          {summary}
        </p>
        <p className="sr-only" aria-live="polite">
          {spoken}
        </p>
        <div
          ref={plotRef}
          className="relative w-full touch-pan-y"
          style={{ height: geo.height }}
          onPointerMove={onPointer}
          onPointerDown={onPointer}
          onPointerLeave={(e) => {
            if (e.pointerType === "mouse") setActive(null);
          }}
        >
          {width > 0 && children(geo, active)}
          {tooltip}
        </div>
      </div>
    </div>
  );
}

/** The two-item legend for a chart with a previous-period line (UX §4.4). */
export function CompareLegend({ previousName }: { previousName: string }) {
  return (
    <ul className="m-0 p-0 list-none flex flex-wrap items-center gap-x-4 gap-y-1 text-meta text-text-secondary">
      <li className="flex items-center gap-1.5">
        <svg width="16" height="4" viewBox="0 0 16 4" aria-hidden="true" focusable="false">
          <line x1="0" y1="2" x2="16" y2="2" stroke="var(--chart-1)" strokeWidth={CHART.lineWidth} strokeLinecap="round" />
        </svg>
        This period
      </li>
      <li className="flex items-center gap-1.5">
        <svg width="16" height="4" viewBox="0 0 16 4" aria-hidden="true" focusable="false">
          <line
            x1="0"
            y1="2"
            x2="16"
            y2="2"
            stroke="var(--chart-compare)"
            strokeWidth={CHART.lineWidth}
            strokeDasharray={CHART.compareDash}
          />
        </svg>
        {previousName}
      </li>
    </ul>
  );
}

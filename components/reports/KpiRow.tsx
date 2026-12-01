"use client";

import React from "react";
import { Skeleton } from "@/components/ui/Skeleton";
import { ErrorState } from "@/components/ui/ErrorState";
import { KpiDelta } from "@/components/reports/KpiDelta";
import type { SectionState } from "@/components/reports/useReport";

/**
 * The KPI row — the `summary` section of a report page (UX spec §2.3/§2.4).
 * Recreated with luxury 3D agricultural styling matching the reference mockup:
 * mint, sky blue, lavender and amber gradients with decorative corner graphics.
 */

export interface KpiTile {
  label: string;
  text: string;
  current: number | null;
  previous: number | null;
  ratio: number | null;
  note?: React.ReactNode;
  instead?: string;
  unit?: "money" | "count";
  invert?: boolean;
  noun?: string;
}

export interface KpiFrame {
  previousLabel: string;
  previousTo: string;
  dataStartDate: string | null;
  tiles: KpiTile[];
}

function kpiCardClass(index: number) {
  switch (index % 4) {
    case 0:
      return "sw-reports-kpi-card sw-reports-kpi-mint";
    case 1:
      return "sw-reports-kpi-card sw-reports-kpi-blue";
    case 2:
      return "sw-reports-kpi-card sw-reports-kpi-purple";
    case 3:
      return "sw-reports-kpi-card sw-reports-kpi-amber";
    default:
      return "sw-reports-kpi-card sw-reports-kpi-mint";
  }
}

function kpiCornerImage(index: number) {
  switch (index % 4) {
    case 0:
      return "/images/reports-kpi-coins.png";
    case 1:
      return "/images/reports-kpi-bag.png";
    case 2:
      return "/images/reports-kpi-tag.png";
    case 3:
      return "/images/reports-kpi-boxes.png";
    default:
      return "/images/reports-kpi-coins.png";
  }
}

function kpiIcon(index: number) {
  switch (index % 4) {
    case 0:
      return (
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="sw-reports-icon-cart">
          <circle cx="9" cy="21" r="1" />
          <circle cx="20" cy="21" r="1" />
          <path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6" />
        </svg>
      );
    case 1:
      return (
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="sw-reports-icon-orders">
          <path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" />
          <rect x="8" y="2" width="8" height="4" rx="1" ry="1" />
          <path d="M9 14h6" />
          <path d="M9 18h6" />
          <path d="M9 10h6" />
        </svg>
      );
    case 2:
      return (
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="sw-reports-icon-aov">
          <polyline points="23 6 13.5 15.5 8.5 10.5 1 18" />
          <polyline points="17 6 23 6 23 12" />
        </svg>
      );
    case 3:
      return (
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="sw-reports-icon-packs">
          <path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z" />
          <path d="m3.3 7 8.7 5 8.7-5" />
          <path d="M12 22V12" />
        </svg>
      );
    default:
      return null;
  }
}

export function KpiRow<T>({
  state,
  tiles,
  exportButton,
}: {
  state: SectionState<T>;
  tiles: (data: T) => KpiFrame;
  exportButton: (data: T | null, disabled: boolean) => React.ReactNode;
}) {
  if (state.status === "idle" || state.status === "forbidden") return null;
  const ready = state.data !== null && state.status === "ready";

  return (
    <section aria-labelledby="summary-heading" className="sw-report-section flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3 mb-1">
        <div className="flex items-center gap-2.5">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" className="text-primary">
            <line x1="18" y1="20" x2="18" y2="10" />
            <line x1="12" y1="20" x2="12" y2="4" />
            <line x1="6" y1="20" x2="6" y2="14" />
          </svg>
          <h2 id="summary-heading" className="m-0 text-2xl font-black text-text tracking-tight">
            Summary
          </h2>
          <span className="sw-reports-summary-dash" />
        </div>
        <div className="print:hidden">{exportButton(ready ? state.data : null, !ready || state.refreshing)}</div>
      </div>
      <KpiBody state={state} tiles={tiles} />
    </section>
  );
}

function KpiBody<T>({ state, tiles }: { state: SectionState<T>; tiles: (data: T) => KpiFrame }) {
  const d = state.data;
  if (state.status === "loading" && d === null) {
    return (
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4" aria-busy="true">
        <span className="sr-only">Loading the summary</span>
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-32 rounded-2xl" />
        ))}
      </div>
    );
  }
  if (state.status === "error") {
    return (
      <ErrorState
        title="Couldn't load the summary"
        message={state.needsIndex ? "An index is still building on Firestore; try again in a few minutes." : state.error}
        onRetry={state.retry}
      />
    );
  }
  if (state.status === "capped") {
    return (
      <p role="status" className="m-0 text-body text-text-secondary">
        Too many records for one report. Choose a shorter range.
      </p>
    );
  }
  if (d === null) return null;

  const { previousLabel, previousTo, dataStartDate, tiles: list } = tiles(d);
  return (
    <div
      aria-busy={state.refreshing || undefined}
      className={`grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-5 transition-opacity duration-fast ${state.refreshing ? "opacity-50" : ""}`}
    >
      {list.map((t, idx) => (
        <div key={t.label} className={kpiCardClass(idx)}>
          {/* Card 4 top-right floating tea leaves */}
          {idx === 3 && (
            /* eslint-disable-next-line @next/next/no-img-element */
            <img
              src="/images/reports-kpi4-top-leaves.png"
              alt=""
              aria-hidden="true"
              className="sw-reports-kpi4-leaves"
            />
          )}

          {/* Top row: Icon box and Label */}
          <div className="flex items-center gap-2.5 relative z-10">
            <div className={`sw-reports-kpi-iconbox sw-reports-kpi-iconbox-${idx % 4}`}>
              {kpiIcon(idx)}
            </div>
            <span className="sw-reports-label-text">
              {t.label}
            </span>
          </div>

          {/* Main big metric value */}
          <div className="relative z-10">
            <span className="sw-reports-kpi-val block tabular-nums">
              {t.text}
            </span>
          </div>

          {/* Bottom row: Delta comparison change line with constrained width for plenty of space */}
          <div className="relative z-10 flex flex-col gap-0.5 sw-reports-kpi-delta">
            {t.note && <span className="text-text-secondary">{t.note}</span>}
            {t.instead ? (
              <span className="text-text-muted">{t.instead}</span>
            ) : (
              <KpiDelta
                current={t.current}
                previous={t.previous}
                ratio={t.ratio}
                previousLabel={previousLabel}
                previousTo={previousTo}
                dataStartDate={dataStartDate}
                unit={t.unit}
                invert={t.invert}
                noun={t.noun}
              />
            )}
          </div>

          {/* Corner agricultural decor illustration */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={kpiCornerImage(idx)}
            alt=""
            aria-hidden="true"
            className="sw-reports-kpi-corner-img"
          />
        </div>
      ))}
    </div>
  );
}

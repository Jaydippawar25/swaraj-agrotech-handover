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
      <div className="flex items-center justify-between gap-3">
        <h2 id="summary-heading" className="m-0 text-base font-semibold text-text tracking-tight">
          Summary
        </h2>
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
  const iconBgs = [
    "bg-primary-soft text-primary",
    "bg-sky-50 dark:bg-sky-900/40 text-sky-700 dark:text-sky-300",
    "bg-surface-muted text-text-secondary",
    "bg-gold-soft text-gold",
  ];
  return (
    <div
      aria-busy={state.refreshing || undefined}
      className={`grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 transition-opacity duration-fast ${state.refreshing ? "opacity-50" : ""}`}
    >
      {list.map((t, idx) => (
        <div
          key={t.label}
          className="flex items-start gap-3.5 rounded-2xl border border-border bg-surface px-5 py-4 shadow-[0_4px_18px_-10px_rgba(18,104,44,0.12)] transition-all hover:border-primary/30"
        >
          <div className={`w-11 h-11 rounded-full flex items-center justify-center shrink-0 mt-0.5 ${iconBgs[idx % iconBgs.length]}`}>
            {kpiIcon(idx)}
          </div>
          <div className="min-w-0 flex-1 flex flex-col gap-0.5">
            <span className="text-2xl font-extrabold font-display tracking-tight text-text tabular-nums leading-tight truncate">
              {t.text}
            </span>
            <span className="text-xs font-medium text-text-secondary truncate">
              {t.label}
            </span>
            <div className="mt-1 text-[11px] flex flex-col gap-0.5">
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
          </div>
        </div>
      ))}
    </div>
  );
}

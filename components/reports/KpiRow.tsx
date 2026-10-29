"use client";

import React from "react";
import { StatCard } from "@/components/ui/StatCard";
import { Skeleton } from "@/components/ui/Skeleton";
import { ErrorState } from "@/components/ui/ErrorState";
import { KpiDelta } from "@/components/reports/KpiDelta";
import { kpiValueClass } from "@/lib/reports/ui-logic";
import type { SectionState } from "@/components/reports/useReport";

/**
 * The KPI row — the `summary` section of a report page (UX spec §2.3/§2.4).
 *
 * B4 polish c: the tiles sit under a small "Summary" heading row whose right
 * side holds the summary's "Export CSV". Every state is the section's own:
 * skeleton tiles on first load, one `ErrorState` (never four zeros), the cap
 * message, and the 50% hold on refetch. At narrow widths each value steps
 * down in size and is never cut off (approval change 4).
 */

export interface KpiTile {
  label: string;
  text: string;
  current: number | null;
  previous: number | null;
  ratio: number | null;
  /** A line shown above the change line, e.g. "incl. ₹640.00 pending" (approval change 5). */
  note?: React.ReactNode;
  /** Replaces the change line, e.g. "no orders" for a period with none. */
  instead?: string;
  /** "money" (₹0) or "count" (0) for the up-from / down-to wording. Default "money". */
  unit?: "money" | "count";
  invert?: boolean;
  noun?: string;
}

/** What the KPI row needs from a summary response besides its tiles. */
export interface KpiFrame {
  previousLabel: string;
  /** The previous period's last day (IST). */
  previousTo: string;
  /** The IST date the data starts (server: `dataStartDate`), or null. */
  dataStartDate: string | null;
  tiles: KpiTile[];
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
        <h2 id="summary-heading" className="m-0 text-title text-text">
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
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4" aria-busy="true">
        <span className="sr-only">Loading the summary</span>
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-28" />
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
      className={`grid grid-cols-2 lg:grid-cols-4 gap-4 transition-opacity duration-fast ${state.refreshing ? "opacity-50" : ""}`}
    >
      {list.map((t) => (
        <div key={t.label} className="@container min-w-0">
          <StatCard
            label={t.label}
            value={<span className={kpiValueClass(t.text)}>{t.text}</span>}
            subtext={
              <span className="flex flex-col gap-0.5">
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
              </span>
            }
          />
        </div>
      ))}
    </div>
  );
}

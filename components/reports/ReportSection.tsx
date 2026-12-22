"use client";

import React, { useId, useState } from "react";
import { motion } from "framer-motion";
import { Skeleton } from "@/components/ui/Skeleton";
import { ErrorState } from "@/components/ui/ErrorState";
import { EmptyState } from "@/components/ui/EmptyState";
import { chartFade } from "@/lib/motion";
import type { SectionState } from "@/components/reports/useReport";

/**
 * One report section (UX spec §2.1, §4.7, §4.8; approval change 2).
 * Styled with luxury glassmorphic card, rounded corners, icons, and table toggle.
 */

function sectionIcon(id: string) {
  switch (id) {
    case "sales":
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
          <ellipse cx="12" cy="5" rx="9" ry="3" />
          <path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3" />
          <path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5" />
        </svg>
      );
    case "fulfilment":
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <rect x="1" y="3" width="15" height="13" />
          <polygon points="16 8 20 8 23 11 23 16 16 16 16 8" />
          <circle cx="5.5" cy="18.5" r="2.5" />
          <circle cx="18.5" cy="18.5" r="2.5" />
        </svg>
      );
    case "network":
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="18" cy="5" r="3" />
          <circle cx="6" cy="12" r="3" />
          <circle cx="18" cy="19" r="3" />
          <line x1="8.59" y1="13.51" x2="15.42" y2="17.49" />
          <line x1="15.41" y1="6.51" x2="8.59" y2="10.49" />
        </svg>
      );
    case "products":
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z" />
          <path d="m3.3 7 8.7 5 8.7-5" />
          <path d="M12 22V12" />
        </svg>
      );
    case "sellers":
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
          <circle cx="9" cy="7" r="4" />
          <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
          <path d="M16 3.13a4 4 0 0 1 0 7.75" />
        </svg>
      );
    case "commissions":
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="8" r="6" />
          <path d="M15.477 12.89 17 22l-5-3-5 3 1.523-9.11" />
        </svg>
      );
    case "payouts":
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <rect x="2" y="5" width="20" height="14" rx="2" />
          <line x1="2" y1="10" x2="22" y2="10" />
        </svg>
      );
    default:
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <line x1="18" y1="20" x2="18" y2="10" />
          <line x1="12" y1="20" x2="12" y2="4" />
          <line x1="6" y1="20" x2="6" y2="14" />
        </svg>
      );
  }
}

export function ReportSection<T>({
  id,
  title,
  level = 2,
  description,
  state,
  isEmpty,
  emptyText,
  body,
  chart,
  table,
  exportButton,
}: {
  id: string;
  title: string;
  level?: 2 | 3;
  description?: string;
  state: SectionState<T>;
  isEmpty: (data: T) => boolean;
  emptyText: string;
  body?: (data: T) => React.ReactNode;
  chart?: (data: T) => React.ReactNode;
  table?: (data: T) => React.ReactNode;
  exportButton?: (data: T | null, disabled: boolean) => React.ReactNode;
}) {
  const headingId = useId();
  const [asTable, setAsTable] = useState(false);
  if (state.status === "forbidden" || state.status === "idle") return null;

  const Heading = level === 2 ? "h2" : "h3";
  const data = state.data;
  const ready = data !== null && (state.status === "ready" || state.status === "rangeError");
  const empty = ready && isEmpty(data as T);
  const toolbarDisabled = !ready || state.refreshing;

  let content: React.ReactNode;
  if (state.status === "loading" && data === null) {
    content = (
      <div aria-busy="true" className="flex flex-col gap-3">
        <span className="sr-only">Loading {title}</span>
        <Skeleton className="h-6 w-1/2" />
        <Skeleton className="h-52 w-full rounded-2xl" />
      </div>
    );
  } else if (state.status === "error") {
    content = (
      <ErrorState
        title={`Couldn't load ${title.toLowerCase()}`}
        message={
          state.needsIndex
            ? "An index is still building on Firestore; try again in a few minutes."
            : state.error
        }
        onRetry={state.retry}
      />
    );
  } else if (state.status === "capped") {
    content = (
      <p role="status" className="m-0 py-6 text-body text-text-secondary">
        Too many records for one report. Choose a shorter range.
      </p>
    );
  } else if (!ready) {
    content = (
      <p className="m-0 py-6 text-body text-text-secondary">Choose a valid period above to load this section.</p>
    );
  } else if (empty && !(asTable && table)) {
    content = (
      <>
        {body?.(data as T)}
        <EmptyState title={emptyText} />
      </>
    );
  } else if (empty && asTable && table) {
    const d = data as T;
    content = (
      <div className="flex flex-col gap-5">
        {body?.(d)}
        {table(d)}
      </div>
    );
  } else {
    const d = data as T;
    content = (
      <motion.div
        key={state.refreshing ? "refreshing" : "settled"}
        variants={chartFade}
        initial={false}
        animate="visible"
        className="flex flex-col gap-5"
      >
        {body?.(d)}
        {chart && <div className={asTable ? "hidden print:block" : ""}>{chart(d)}</div>}
        {table && <div className={chart && !asTable ? "hidden print:block" : ""}>{table(d)}</div>}
      </motion.div>
    );
  }

  return (
    <section id={id} aria-labelledby={headingId} className="sw-report-section scroll-mt-24">
      <div className="rounded-2xl border border-border bg-surface shadow-[0_4px_18px_-10px_rgba(18,104,44,0.12)] overflow-hidden flex flex-col">
        {/* Clean soft-mint header bar matching Products */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between px-5 sm:px-6 py-4 border-b border-border bg-surface-muted/50">
          {/* Left: Soft circular icon bubble, Title & Description */}
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-10 h-10 rounded-full bg-primary-soft text-primary flex items-center justify-center shrink-0">
              {sectionIcon(id)}
            </div>
            <div className="min-w-0">
              <Heading id={headingId} className="m-0 text-base sm:text-lg font-bold tracking-tight text-text leading-snug">
                {title}
              </Heading>
              {description && <p className="m-0 mt-0.5 text-xs font-medium text-text-secondary">{description}</p>}
            </div>
          </div>

          {/* Right: Table/Chart Toggle and Export CSV */}
          <div className="flex flex-wrap items-center gap-2 print:hidden self-start sm:self-center shrink-0">
            {chart && table && (
              <button
                type="button"
                aria-pressed={asTable}
                disabled={toolbarDisabled}
                onClick={() => setAsTable((v) => !v)}
                className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full border border-emerald-200 dark:border-border bg-white dark:bg-surface text-[#146c2e] dark:text-primary text-xs font-bold shadow-2xs hover:bg-emerald-50 dark:hover:bg-surface-muted disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer"
              >
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0">
                  <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z" />
                  <circle cx="12" cy="12" r="3" />
                </svg>
                <span>{asTable ? "View as chart" : "View as table"}</span>
              </button>
            )}
            {exportButton?.(ready ? data : null, toolbarDisabled)}
          </div>
        </div>

        <div
          aria-busy={state.refreshing || undefined}
          className={`p-5 sm:p-6 ${state.refreshing ? "opacity-50 transition-opacity duration-fast" : "transition-opacity duration-fast"}`}
        >
          {content}
        </div>
      </div>
    </section>
  );
}

"use client";

import React, { useId, useState } from "react";
import { motion } from "framer-motion";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Skeleton } from "@/components/ui/Skeleton";
import { ErrorState } from "@/components/ui/ErrorState";
import { EmptyState } from "@/components/ui/EmptyState";
import { chartFade } from "@/lib/motion";
import type { SectionState } from "@/components/reports/useReport";

/**
 * One report section (UX spec §2.1, §4.7, §4.8; approval change 2). Every state
 * is its own:
 * - first load → skeleton blocks of the section's size;
 * - refetch → the previous content stays at 50% opacity, `aria-busy`, no flash;
 * - error → `ErrorState` with a Retry for this section only;
 * - cap (422) → a plain message in place of the content;
 * - empty → `EmptyState`, distinct from an error;
 * - 403 → the section is not rendered at all (SI-14: no teaser).
 *
 * `body` is always shown (figures); `chart` and `table` are toggled by "View as
 * table" (`aria-pressed`). In print both are shown.
 */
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
  const toolbarDisabled = !ready || empty || state.refreshing;

  let content: React.ReactNode;
  if (state.status === "loading" && data === null) {
    content = (
      <div aria-busy="true" className="flex flex-col gap-3">
        <span className="sr-only">Loading {title}</span>
        <Skeleton className="h-6 w-1/2" />
        <Skeleton className="h-52 w-full" />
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
  } else if (empty) {
    content = (
      <>
        {body?.(data as T)}
        <EmptyState title={emptyText} />
      </>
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
      <Card className="gap-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <Heading id={headingId} className="m-0 text-title text-text">
              {title}
            </Heading>
            {description && <p className="m-0 mt-1 text-meta text-text-secondary">{description}</p>}
          </div>
          <div className="flex flex-wrap gap-2 print:hidden">
            {chart && table && (
              <Button
                variant="ghost"
                size="sm"
                aria-pressed={asTable}
                disabled={toolbarDisabled}
                onClick={() => setAsTable((v) => !v)}
                className="min-h-11 md:min-h-0"
              >
                {asTable ? "View as chart" : "View as table"}
              </Button>
            )}
            {exportButton?.(ready ? data : null, toolbarDisabled)}
          </div>
        </div>
        <div aria-busy={state.refreshing || undefined} className={state.refreshing ? "opacity-50 transition-opacity duration-fast" : "transition-opacity duration-fast"}>
          {content}
        </div>
      </Card>
    </section>
  );
}

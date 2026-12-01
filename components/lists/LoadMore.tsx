"use client";

import React from "react";
import { Button } from "@/components/ui/Button";

/**
 * "Load more" under a paged list (M6.1 B6, plan R6 "B6 UI spec"):
 * - an outline button, centred, with the kit's spinner while fetching;
 * - when there is no next page, a muted "That's everything" line instead;
 * - after a load, a polite live region says "25 more loaded";
 * - a failed load shows an inline error with Retry, and the rows stay.
 */
export function LoadMore({
  hasMore,
  loading,
  error,
  announcement,
  onLoadMore,
  label = "Load more",
  showEndMessage = false,
}: {
  hasMore: boolean;
  loading: boolean;
  error: string;
  announcement: string;
  onLoadMore: () => void;
  label?: string;
  showEndMessage?: boolean;
}) {
  if (!hasMore && !loading && !error && !showEndMessage) {
    return (
      <p className="sr-only" aria-live="polite">
        {announcement}
      </p>
    );
  }

  return (
    <div className="flex flex-col items-center gap-2 mt-4">
      {hasMore ? (
        <Button variant="outline" loading={loading} onClick={onLoadMore} className="min-h-11 md:min-h-10">
          {label}
        </Button>
      ) : showEndMessage ? (
        <p className="m-0 text-meta text-text-muted">That&apos;s everything</p>
      ) : null}
      {error && (
        <div role="alert" className="flex flex-wrap items-center justify-center gap-2 text-body text-danger">
          <span>Couldn&apos;t load more: {error}</span>
          <Button variant="ghost" size="sm" onClick={onLoadMore} disabled={loading} className="min-h-11 md:min-h-0">
            Retry
          </Button>
        </div>
      )}
      <p className="sr-only" aria-live="polite">
        {announcement}
      </p>
    </div>
  );
}

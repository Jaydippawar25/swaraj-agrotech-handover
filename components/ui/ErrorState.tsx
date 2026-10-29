"use client";

import React from "react";
import { Button } from "@/components/ui/Button";

/**
 * Consistent error state with a retry (M5.1b, plan §5.3).
 *
 * Used instead of silently rendering zeros when a query fails — the I-30 lesson
 * from the M5 diagnosis: a failure must never look like an empty account.
 */
export function ErrorState({
  title = "Something went wrong",
  message,
  onRetry,
  className = "",
}: {
  title?: string;
  message?: React.ReactNode;
  onRetry?: () => void;
  className?: string;
}) {
  return (
    <div
      role="alert"
      className={`flex flex-col items-start gap-3 p-6 rounded-xl border border-[color-mix(in_oklab,var(--danger)_20%,transparent)] bg-[color-mix(in_oklab,var(--danger)_8%,transparent)] ${className}`}
    >
      <p className="m-0 text-title text-danger">{title}</p>
      {message && <p className="m-0 text-body text-text-secondary">{message}</p>}
      {onRetry && (
        <Button variant="outline" size="sm" onClick={onRetry}>
          Retry
        </Button>
      )}
    </div>
  );
}

"use client";

import React from "react";
import { useLanguage } from "@/components/LanguageProvider";

/**
 * The single page heading (M5.1b, plan §5.1 / §5.6).
 *
 * Every page renders exactly one of these, which is what guarantees exactly one
 * `<h1>` per page. Title, a one-line description, and at most one primary
 * action — on mobile the action drops under the title and goes full width.
 */
export function PageHeader({
  title,
  description,
  action,
  actionInline = false,
  className = "",
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  action?: React.ReactNode;
  /**
   * Keep a small secondary action (e.g. Print) beside the title on mobile
   * instead of dropping it under the title at full width (M6.1 B5, polish e).
   * Additive; the default layout is unchanged.
   */
  actionInline?: boolean;
  className?: string;
}) {
  const { t } = useLanguage();

  const renderedTitle = typeof title === "string" ? t(title) : title;
  const renderedDescription = typeof description === "string" ? t(description) : description;

  if (actionInline) {
    return (
      <div className={`flex flex-row items-start justify-between gap-3 mb-8 ${className}`}>
        <div className="min-w-0">
          <h1 className="m-0 font-display text-display text-text">{renderedTitle}</h1>
          {renderedDescription && (
            <p className="m-0 mt-2 text-body text-text-secondary max-w-2xl">{renderedDescription}</p>
          )}
        </div>
        {action && <div className="shrink-0">{action}</div>}
      </div>
    );
  }
  return (
    <div
      className={`flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between mb-8 ${className}`}
    >
      <div className="min-w-0">
        <h1 className="m-0 font-display text-display text-text">{renderedTitle}</h1>
        {renderedDescription && (
          <p className="m-0 mt-2 text-body text-text-secondary max-w-2xl">{renderedDescription}</p>
        )}
      </div>
      {action && (
        <div className="shrink-0 [&>*]:w-full [&>*]:sm:w-auto w-full sm:w-auto">{action}</div>
      )}
    </div>
  );
}

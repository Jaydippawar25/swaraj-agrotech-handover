import React from "react";

/**
 * Consistent empty state (M5.1b, plan §5.3).
 * One icon, one line of plain language, and at most one action.
 */
export function EmptyState({
  icon,
  title,
  description,
  action,
  className = "",
}: {
  icon?: React.ReactNode;
  title: string;
  description?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`flex flex-col items-center justify-center text-center gap-3 py-12 px-6 border border-border rounded-xl bg-surface ${className}`}
    >
      {icon && (
        <span className="inline-flex items-center justify-center w-10 h-10 rounded-full bg-surface-muted text-text-muted">
          {icon}
        </span>
      )}
      <p className="m-0 text-title text-text">{title}</p>
      {description && (
        <p className="m-0 text-body text-text-secondary max-w-[46ch]">{description}</p>
      )}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

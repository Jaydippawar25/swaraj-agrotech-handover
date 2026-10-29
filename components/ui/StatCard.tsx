import React from "react";

export function StatCard({
  label,
  value,
  subtext,
  subtextColor = "text-text-muted",
}: {
  label: React.ReactNode;
  value: React.ReactNode;
  subtext?: React.ReactNode;
  subtextColor?: string;
}) {
  return (
    <div className="border border-border rounded-xl bg-surface p-5 flex flex-col gap-2.5">
      <span className="text-label text-text-secondary">{label}</span>
      <span className="font-display text-money leading-none font-medium tracking-[-0.02em] tabular-nums text-text">
        {value}
      </span>
      {subtext && (
        <span className={`text-meta flex items-center gap-1.25 ${subtextColor}`}>
          {subtext}
        </span>
      )}
    </div>
  );
}

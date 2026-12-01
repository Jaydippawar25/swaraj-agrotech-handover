"use client";

import React from "react";
import { useLanguage } from "@/components/LanguageProvider";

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
  const { t } = useLanguage();

  let renderedLabel = label;
  if (typeof label === "string") {
    renderedLabel = t(label);
  }

  let renderedSubtext = subtext;
  if (typeof subtext === "string") {
    if (subtext.endsWith(" total")) {
      const num = subtext.replace(/ total$/, "");
      renderedSubtext = `${num} ${t("total")}`;
    } else {
      renderedSubtext = t(subtext);
    }
  }

  return (
    <div className="border border-border rounded-xl bg-surface p-5 shadow-xs flex flex-col gap-2.5 transition-shadow duration-fast hover:shadow-sm">
      <span className="text-label text-text-secondary">{renderedLabel}</span>
      <span className="font-display text-money leading-none font-medium tracking-[-0.02em] tabular-nums text-text">
        {value}
      </span>
      {subtext && (
        <span className={`text-meta flex items-center gap-1.25 ${subtextColor}`}>
          {renderedSubtext}
        </span>
      )}
    </div>
  );
}

"use client";

import React from "react";
import { useLanguage } from "@/components/LanguageProvider";

type Align = "left" | "right" | "center";

/*
 * Alignment classes are literal strings (v0.5.2). Tailwind only generates
 * classes it finds written out in the source, so a class built at runtime from
 * `align` was never generated: every cell stayed right-aligned on desktop under
 * left-aligned headings. Keep these maps literal.
 */
const TH_ALIGN: Record<Align, string> = {
  left: "text-left",
  right: "text-right",
  center: "text-center",
};

const TD_ALIGN: Record<Align, string> = {
  left: "@sm:text-left",
  right: "@sm:text-right",
  center: "@sm:text-center",
};

export function Table({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={`@container border border-border rounded-2xl bg-surface shadow-[0_6px_22px_-12px_rgba(18,104,44,0.10)] overflow-x-auto sw-scroll ${className}`}>
      <table className="w-full border-collapse text-body">
        {children}
      </table>
    </div>
  );
}

export function Thead({ children }: { children: React.ReactNode }) {
  return <thead className="hidden @sm:table-header-group bg-gradient-to-r from-[#eef8ff] via-[#f6fcf8] to-[#e6f6ea] dark:from-surface-muted dark:via-surface-muted dark:to-surface-muted">{children}</thead>;
}

export function Tbody({ children }: { children: React.ReactNode }) {
  return <tbody className="block @sm:table-row-group">{children}</tbody>;
}

export function Tr({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return (
    <tr className={`
      flex flex-col @sm:table-row
      border-b border-border last:border-0 @sm:border-none
      p-4 @sm:p-0 gap-1 @sm:gap-0
      transition-colors duration-fast ease-out
      hover:bg-primary-soft/40 ${className}
    `}>
      {children}
    </tr>
  );
}

export function Th({ children, className = "", align = "left" }: { children: React.ReactNode; className?: string; align?: Align }) {
  const { t } = useLanguage();
  const renderedChildren = typeof children === "string" ? t(children) : children;

  return (
    <th
      scope="col"
      className={`px-5 py-3 text-[11px] font-bold uppercase tracking-wider text-text-secondary border-b border-border ${TH_ALIGN[align]} ${className}`}
    >
      {renderedChildren}
    </th>
  );
}

export function Td({ children, className = "", align = "left", label }: { children: React.ReactNode; className?: string; align?: Align; label?: string }) {
  const { t } = useLanguage();
  const renderedLabel = label ? t(label) : label;

  return (
    <td className={`
      flex @sm:table-cell justify-between items-center @sm:items-start @sm:align-middle
      py-1.5 @sm:py-3.25 px-0 @sm:px-5
      border-none @sm:border-solid @sm:border-b @sm:border-border
      text-right ${TD_ALIGN[align]} ${className}
    `}>
      {renderedLabel && <span className="@sm:hidden text-meta font-medium text-text-muted text-left">{renderedLabel}</span>}
      <div className="@sm:contents">{children}</div>
    </td>
  );
}

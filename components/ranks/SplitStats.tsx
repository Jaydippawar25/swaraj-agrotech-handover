import React from "react";

/**
 * M6.4 E5 — the direct / further down / total split on the rank card (UX §2.6,
 * decision 7). A `<dl>` (term = label, definition = number), Total last. On a
 * phone, three stacked rows; from `sm`, a row of three stat cards (the
 * `StatCard` look, kept as a definition list for screen readers).
 */

const STATS = [
  { key: "direct", label: "Direct", helper: "People you invited whose first order was delivered." },
  { key: "chain", label: "Further down", helper: "Active members they brought in, at every level below." },
  { key: "total", label: "Total", helper: "Everyone who counts toward your rank." },
] as const;

export function SplitStats({ direct, chain, total }: { direct: number; chain: number; total: number }) {
  const value = { direct, chain, total };
  return (
    <dl className="m-0 grid grid-cols-1 gap-2 sm:grid-cols-3 sm:gap-4">
      {STATS.map((s) => (
        <div
          key={s.key}
          className="grid grid-cols-[1fr_auto] items-baseline gap-x-4 gap-y-1 border-b border-border pb-3 last:border-b-0 last:pb-0 sm:flex sm:flex-col sm:items-start sm:gap-2.5 sm:border sm:rounded-xl sm:bg-surface sm:p-5 sm:last:border-b sm:last:pb-5"
        >
          <dt className="text-label text-text-secondary">{s.label}</dt>
          <dd className="m-0 font-display text-title sm:text-money leading-none font-medium tracking-[-0.02em] tabular-nums text-text">
            {value[s.key].toLocaleString("en-IN")}
          </dd>
          <dd className="m-0 col-span-2 text-meta text-text-muted">{s.helper}</dd>
        </div>
      ))}
    </dl>
  );
}

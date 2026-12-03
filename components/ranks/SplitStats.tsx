import React from "react";

/**
 * M6.4 E5 — the direct / further down / total split on the rank card (UX §2.6,
 * decision 7). Styled as three pastel summary cards while keeping `<dl>`, `<dt>`,
 * and `<dd>` semantics intact for screen readers.
 */

const STATS = [
  {
    key: "direct",
    label: "Direct",
    helper: "People you invited whose first order was delivered.",
    cardClass: "sw-rank-split-green",
    iconClass: "sw-rank-split-icon-green",
  },
  {
    key: "chain",
    label: "Further down",
    helper: "Active members they brought in, at every level below.",
    cardClass: "sw-rank-split-amber",
    iconClass: "sw-rank-split-icon-amber",
  },
  {
    key: "total",
    label: "Total",
    helper: "Everyone who counts toward your rank.",
    cardClass: "sw-rank-split-purple",
    iconClass: "sw-rank-split-icon-purple",
  },
] as const;

export function SplitStats({
  direct,
  chain,
  total,
}: {
  direct: number;
  chain: number;
  total: number;
}) {
  const value = { direct, chain, total };

  return (
    <dl className="m-0 grid grid-cols-1 gap-4 sm:grid-cols-3">
      {STATS.map((s) => (
        <div
          key={s.key}
          className={`sw-rank-split-card ${s.cardClass} flex items-start gap-3.5`}
        >
          <span
            className={`inline-flex items-center justify-center w-10 h-10 rounded-full shrink-0 ${s.iconClass}`}
            aria-hidden="true"
          >
            <SplitIcon kind={s.key} />
          </span>

          <div className="min-w-0 flex flex-col gap-1">
            <dt className="font-sans font-bold text-label text-text">{s.label}</dt>
            <dd className="m-0 font-sans font-extrabold text-3xl leading-none tracking-tight tabular-nums text-text">
              {value[s.key].toLocaleString("en-IN")}
            </dd>
            <dd className="m-0 text-meta text-text-secondary leading-snug mt-1">
              {s.helper}
            </dd>
          </div>
        </div>
      ))}
    </dl>
  );
}

function SplitIcon({ kind }: { kind: "direct" | "chain" | "total" }) {
  if (kind === "direct") {
    return (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
        <path d="M21 3 3 10.5l7.2 3.1L13.3 21 21 3Z" />
      </svg>
    );
  }
  if (kind === "chain") {
    return (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
        <circle cx="9" cy="8" r="3" />
        <path d="M3 19a6 6 0 0 1 12 0z" />
        <circle cx="17" cy="9" r="2.3" />
        <path d="M16 19h6a4.5 4.5 0 0 0-6-4.2z" />
      </svg>
    );
  }
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
      <path d="m12 3 9 4.5-9 4.5-9-4.5L12 3Z" />
      <path d="m3 12 9 4.5 9-4.5" />
      <path d="m3 16.5 9 4.5 9-4.5" />
    </svg>
  );
}

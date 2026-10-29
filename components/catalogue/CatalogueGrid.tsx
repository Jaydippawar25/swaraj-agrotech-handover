"use client";

import React, { useId } from "react";

/**
 * M6.2 CR-2 — the "All products" grid (UX spec §2.3.1–§2.3.2): 2 columns on a
 * phone, 3 from `sm`, 4 from `lg`. The page passes the cards, or an empty state.
 */
export function CatalogueGrid({ count, notice, children }: { count: number; notice?: React.ReactNode; children: React.ReactNode }) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-3">
      <h2 id={headingId} className="m-0 text-title text-text">
        All products · {count}
      </h2>
      {notice}
      {children}
    </section>
  );
}

export function GridList({ children }: { children: React.ReactNode }) {
  return <ul className="m-0 p-0 list-none grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-4">{children}</ul>;
}

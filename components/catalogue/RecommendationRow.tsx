"use client";

import React, { useCallback, useEffect, useId, useRef, useState } from "react";
import { useReducedMotion } from "framer-motion";
import { Button } from "@/components/ui/Button";
import type { RowKey } from "@/lib/catalogue/view";

/**
 * M6.2 CR-2 — one recommendation row (UX spec §2.3.4).
 *
 * A single horizontal list with snap (touch: native swipe), the next card
 * peeking. From `md`, on a fine pointer, two arrow buttons scroll it by 90% of
 * its width (instant under reduced motion) and are disabled at either end.
 * Keyboard users Tab through the cards' actions; the focused card scrolls into
 * view with a margin.
 */

export const ROW_COPY: Record<RowKey, { title: string; subtitle: string }> = {
  best: { title: "Best sellers", subtitle: "Most packs sold in the last 30 days." },
  reordered: { title: "Most reordered", subtitle: "Bought again by the same members in the last 90 days." },
  new: { title: "New arrivals", subtitle: "Added to the catalogue in the last 30 days." },
};

function Chevron({ direction }: { direction: "back" | "forward" }) {
  return (
    <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d={direction === "back" ? "m15 6-6 6 6 6" : "m9 6 6 6-6 6"} />
    </svg>
  );
}

export function RecommendationRow({ rowKey, children }: { rowKey: RowKey; children: React.ReactNode }) {
  const headingId = useId();
  const listRef = useRef<HTMLUListElement>(null);
  const reduceMotion = useReducedMotion();
  const [atStart, setAtStart] = useState(true);
  const [atEnd, setAtEnd] = useState(false);

  const measure = useCallback(() => {
    const el = listRef.current;
    if (!el) return;
    setAtStart(el.scrollLeft <= 1);
    setAtEnd(el.scrollLeft + el.clientWidth >= el.scrollWidth - 1);
  }, []);

  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    const observer = new ResizeObserver(() => measure());
    observer.observe(el);
    return () => observer.disconnect();
  }, [measure]);

  const scroll = (direction: 1 | -1) => {
    const el = listRef.current;
    if (!el) return;
    el.scrollBy({ left: direction * el.clientWidth * 0.9, behavior: reduceMotion ? "auto" : "smooth" });
  };

  const { title, subtitle } = ROW_COPY[rowKey];

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-3">
      <div className="flex items-end justify-between gap-3">
        <div className="min-w-0">
          <h2 id={headingId} className="m-0 text-title text-text">
            {title}
          </h2>
          <p className="m-0 text-meta text-text-secondary">{subtitle}</p>
        </div>
        <div className="hidden md:flex [@media(pointer:coarse)]:hidden gap-2 shrink-0">
          <Button variant="outline" size="icon" onClick={() => scroll(-1)} disabled={atStart} aria-label={`Scroll ${title} back`} className="min-h-11 min-w-11">
            <Chevron direction="back" />
          </Button>
          <Button variant="outline" size="icon" onClick={() => scroll(1)} disabled={atEnd} aria-label={`Scroll ${title} forward`} className="min-h-11 min-w-11">
            <Chevron direction="forward" />
          </Button>
        </div>
      </div>
      <ul
        ref={listRef}
        onScroll={measure}
        className="m-0 p-0 list-none flex gap-3 overflow-x-auto snap-x snap-mandatory sw-scroll pb-2"
      >
        {children}
      </ul>
    </section>
  );
}

/** A row item: fixed width so the next card peeks, snapping, with a focus scroll margin. */
export function RowItem({ children }: { children: React.ReactNode }) {
  return <li className="w-40 md:w-48 shrink-0 snap-start scroll-mx-4">{children}</li>;
}

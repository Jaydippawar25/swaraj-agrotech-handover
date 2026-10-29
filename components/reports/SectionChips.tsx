"use client";

import React, { useEffect, useRef, useState } from "react";
import { activeSectionIndex } from "@/lib/reports/ui-logic";

/**
 * "On this page" links (UX spec §2.1, approval change 3): anchor chips to each
 * section, shown when the page has more than 4 sections (the caller decides
 * with `showSectionChips`).
 *
 * B4 polish:
 * - (a) the current chip (`aria-current="true"`) follows scrolling in both
 *   directions: it is the last section whose top has passed a line a quarter
 *   of the way down the viewport, and the first section at the top of the
 *   page. A tap marks its section at once and scrolls there; tracking takes
 *   over again when that scroll settles.
 * - (b) the row scrolls sideways by swipe, trackpad or keyboard focus, with
 *   its scrollbar hidden (`scrollbar-width: none`), so no stray line shows.
 *
 * Hidden in print.
 */
export function SectionChips({ sections }: { sections: Array<{ id: string; label: string }> }) {
  const [current, setCurrent] = useState(0);
  const pinnedUntil = useRef(0);
  const chipRefs = useRef<Array<HTMLAnchorElement | null>>([]);
  const navRef = useRef<HTMLElement>(null);

  useEffect(() => {
    let frame = 0;
    const measure = () => {
      frame = 0;
      if (Date.now() < pinnedUntil.current) return;
      const tops = sections.map((s) => document.getElementById(s.id)?.getBoundingClientRect().top ?? Infinity);
      setCurrent(activeSectionIndex(tops, window.innerHeight * 0.25));
    };
    const onScroll = () => {
      if (!frame) frame = window.requestAnimationFrame(measure);
    };
    const release = () => {
      pinnedUntil.current = 0;
      onScroll();
    };
    frame = window.requestAnimationFrame(measure);
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    window.addEventListener("scrollend", release);
    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      window.removeEventListener("scrollend", release);
    };
  }, [sections]);

  // Keep the current chip visible in the row, scrolling the row sideways only
  // (scrollIntoView could also scroll the page back up to the row).
  useEffect(() => {
    const nav = navRef.current;
    const chip = chipRefs.current[current];
    if (!nav || !chip) return;
    const left = chip.offsetLeft;
    const right = left + chip.offsetWidth;
    if (left < nav.scrollLeft || right > nav.scrollLeft + nav.clientWidth) {
      nav.scrollTo({ left: Math.max(0, left - (nav.clientWidth - chip.offsetWidth) / 2) });
    }
  }, [current]);

  return (
    <nav ref={navRef} aria-label="On this page" className="relative mb-6 -mx-1 overflow-x-auto scrollbar-none print:hidden">
      <ul className="m-0 p-1 list-none flex gap-2 w-max">
        {sections.map((s, i) => (
          <li key={s.id}>
            <a
              ref={(el) => {
                chipRefs.current[i] = el;
              }}
              href={`#${s.id}`}
              onClick={() => {
                setCurrent(i);
                // Hold the tapped chip while the page scrolls to it; `scrollend`
                // (or this fallback, where scrollend is unsupported) hands back.
                pinnedUntil.current = Date.now() + 1000;
              }}
              aria-current={current === i ? "true" : undefined}
              className={`inline-flex items-center min-h-11 md:min-h-8 px-3 rounded-full border text-label no-underline transition-colors duration-fast ease-out outline-none focus-visible:shadow-focus-ring ${
                current === i
                  ? "border-primary bg-primary-soft text-primary"
                  : "border-border bg-surface text-text-secondary hover:bg-surface-muted"
              }`}
            >
              {s.label}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}

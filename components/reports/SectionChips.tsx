"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { activeSectionIndex } from "@/lib/reports/ui-logic";

/**
 * "On this page" links (UX spec §2.1, approval change 3): anchor chips to each
 * section, shown when the page has more than 4 sections (the caller decides
 * with `showSectionChips`).
 *
 * Visual polish matching the reference mockup with section icons, active green
 * pill highlight, and soft glass background for idle chips.
 */

function chipIcon(id: string) {
  switch (id) {
    case "earnings":
      return (
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <ellipse cx="12" cy="7" rx="7" ry="2.5" />
          <path d="M5 7v5c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5V7" />
          <path d="M5 12v5c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5v-5" />
        </svg>
      );
    case "team":
      return (
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
          <circle cx="9" cy="7" r="4" />
          <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
          <path d="M16 3.13a4 4 0 0 1 0 7.75" />
        </svg>
      );
    case "selling":
      return (
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z" />
          <line x1="7" y1="7" x2="7.01" y2="7" />
        </svg>
      );
    case "wallet":
      return (
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M19 7V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />
          <path d="M3 7h18v10H3z" />
        </svg>
      );
    case "buying":
      return (
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="9" cy="20" r="1.2" fill="currentColor" />
          <circle cx="18" cy="20" r="1.2" fill="currentColor" />
          <path d="M2 3h3l2.2 11.2a2 2 0 0 0 2 1.6h8.8a2 2 0 0 0 1.9-1.5L21 7H6.2" />
        </svg>
      );
    case "sales":
      return (
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
          <line x1="18" y1="20" x2="18" y2="10" />
          <line x1="12" y1="20" x2="12" y2="4" />
          <line x1="6" y1="20" x2="6" y2="14" />
        </svg>
      );
    case "fulfilment":
      return (
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <rect x="1" y="3" width="15" height="13" />
          <polygon points="16 8 20 8 23 11 23 16 16 16 16 8" />
          <circle cx="5.5" cy="18.5" r="2.5" />
          <circle cx="18.5" cy="18.5" r="2.5" />
        </svg>
      );
    case "products":
      return (
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z" />
          <path d="m3.3 7 8.7 5 8.7-5" />
          <path d="M12 22V12" />
        </svg>
      );
    case "sellers":
      return (
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
          <circle cx="9" cy="7" r="4" />
          <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
          <path d="M16 3.13a4 4 0 0 1 0 7.75" />
        </svg>
      );
    case "network":
      return (
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="18" cy="5" r="3" />
          <circle cx="6" cy="12" r="3" />
          <circle cx="18" cy="19" r="3" />
          <line x1="8.59" y1="13.51" x2="15.42" y2="17.49" />
          <line x1="15.41" y1="6.51" x2="8.59" y2="10.49" />
        </svg>
      );
    case "commissions":
      return (
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="8" r="6" />
          <path d="M15.477 12.89 17 22l-5-3-5 3 1.523-9.11" />
        </svg>
      );
    case "payouts":
      return (
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <rect x="2" y="5" width="20" height="14" rx="2" />
          <line x1="2" y1="10" x2="22" y2="10" />
        </svg>
      );
    case "ranks":
      return (
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="m2 4 3 12h14l3-12-6 7-4-7-4 7-6-7zm3 16h14" />
        </svg>
      );
    default:
      return null;
  }
}

export function SectionChips({ sections }: { sections: Array<{ id: string; label: string }> }) {
  const [current, setCurrent] = useState(() => {
    if (typeof window === "undefined") return 0;
    const hash = window.location.hash.replace("#", "");
    if (!hash) return 0;
    const idx = sections.findIndex((s) => s.id === hash);
    return idx >= 0 ? idx : 0;
  });

  const clickPinnedRef = useRef<number | null>(null);
  const clickTimeRef = useRef<number>(0);
  const scrollEndTimerRef = useRef<NodeJS.Timeout | null>(null);
  const chipRefs = useRef<Array<HTMLAnchorElement | null>>([]);
  const navRef = useRef<HTMLElement>(null);

  // Scroll to URL hash target on initial load if present
  useEffect(() => {
    if (typeof window === "undefined") return;
    const hash = window.location.hash.replace("#", "");
    if (!hash) return;
    const idx = sections.findIndex((s) => s.id === hash);
    if (idx >= 0) {
      clickPinnedRef.current = idx;
      clickTimeRef.current = Date.now();
      const timer = setTimeout(() => {
        setCurrent(idx);
        const el = document.getElementById(hash);
        if (el) {
          const navHeight = navRef.current?.offsetHeight ?? 48;
          const headerOffset = navHeight + 20;
          const elementPosition = el.getBoundingClientRect().top;
          const offsetPosition = elementPosition + window.pageYOffset - headerOffset;
          window.scrollTo({ top: Math.max(0, offsetPosition), behavior: "smooth" });
        }
      }, 100);
      return () => clearTimeout(timer);
    }
  }, [sections]);

  useEffect(() => {
    let frame = 0;
    const measure = () => {
      frame = 0;
      // When recently clicked, keep the clicked tab active
      if (clickPinnedRef.current !== null) return;

      // At top of the page (<100px), always highlight the first section
      if (window.scrollY < 100) {
        setCurrent(0);
        return;
      }

      // When near the bottom of page, activate the lowest visible section
      const docHeight = document.documentElement.scrollHeight || document.body.scrollHeight;
      const atBottom = window.innerHeight + window.scrollY >= docHeight - 80;
      if (atBottom) {
        for (let idx = sections.length - 1; idx >= 0; idx--) {
          const el = document.getElementById(sections[idx].id);
          if (el) {
            const rect = el.getBoundingClientRect();
            if (rect.top < window.innerHeight && rect.bottom > 0) {
              setCurrent(idx);
              return;
            }
          }
        }
      }

      const tops = sections.map((s) => {
        const el = document.getElementById(s.id);
        return el ? el.getBoundingClientRect().top : Infinity;
      });

      // Standard threshold matching the tested specification (200px)
      const threshold = 200;
      setCurrent(activeSectionIndex(tops, threshold));
    };

    const onScroll = () => {
      if (clickPinnedRef.current !== null) {
        // While click-pinned, debounce release so smooth scroll can finish
        if (scrollEndTimerRef.current) clearTimeout(scrollEndTimerRef.current);
        scrollEndTimerRef.current = setTimeout(() => {
          clickPinnedRef.current = null;
        }, 400);
        return;
      }
      if (!frame) frame = window.requestAnimationFrame(measure);
    };

    const onManualInteract = () => {
      // If user manually wheels or touches after 600ms of click, release pin
      if (Date.now() - clickTimeRef.current > 600) {
        if (clickPinnedRef.current !== null) {
          if (scrollEndTimerRef.current) clearTimeout(scrollEndTimerRef.current);
          clickPinnedRef.current = null;
          measure();
        }
      }
    };

    frame = window.requestAnimationFrame(measure);
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    window.addEventListener("wheel", onManualInteract, { passive: true });
    window.addEventListener("touchmove", onManualInteract, { passive: true });

    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      if (scrollEndTimerRef.current) clearTimeout(scrollEndTimerRef.current);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      window.removeEventListener("wheel", onManualInteract);
      window.removeEventListener("touchmove", onManualInteract);
    };
  }, [sections]);

  useEffect(() => {
    const nav = navRef.current;
    const chip = chipRefs.current[current];
    if (!nav || !chip) return;
    const left = chip.offsetLeft;
    const right = left + chip.offsetWidth;
    if (left < nav.scrollLeft || right > nav.scrollLeft + nav.clientWidth) {
      nav.scrollTo({
        left: Math.max(0, left - (nav.clientWidth - chip.offsetWidth) / 2),
        behavior: "smooth",
      });
    }
  }, [current]);

  const onChipClick = useCallback((e: React.MouseEvent, index: number, id: string) => {
    e.preventDefault();
    clickTimeRef.current = Date.now();
    clickPinnedRef.current = index;
    setCurrent(index);

    const el = document.getElementById(id);
    if (el) {
      const navHeight = navRef.current?.offsetHeight ?? 48;
      const headerOffset = navHeight + 20;
      const elementPosition = el.getBoundingClientRect().top;
      const offsetPosition = elementPosition + window.pageYOffset - headerOffset;
      window.scrollTo({
        top: Math.max(0, offsetPosition),
        behavior: "smooth",
      });
      try {
        window.history.replaceState(null, "", `#${id}`);
      } catch {}
    }
  }, []);

  return (
    <nav ref={navRef} aria-label="On this page" className="sticky top-15 z-10 py-2.5 bg-white/85 dark:bg-bg/90 backdrop-blur-md rounded-2xl border border-emerald-100/90 dark:border-border px-2.5 shadow-[0_6px_18px_-12px_rgba(18,104,44,0.16)] overflow-x-auto scrollbar-none print:hidden">
      <ul className="m-0 p-0 list-none flex items-center gap-1.5 w-max">
        {sections.map((s, i) => {
          const active = current === i;
          return (
            <li key={s.id}>
              <a
                ref={(el) => {
                  chipRefs.current[i] = el;
                }}
                href={`#${s.id}`}
                onClick={(e) => onChipClick(e, i, s.id)}
                aria-current={active ? "true" : undefined}
                className={`inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full text-xs font-semibold no-underline transition-all border outline-none cursor-pointer ${
                  active
                    ? "sw-brand-pill-active"
                    : "bg-surface text-text-secondary border-border hover:bg-surface-muted hover:text-text shadow-2xs"
                }`}
              >
                <span className="shrink-0">{chipIcon(s.id)}</span>
                <span>{s.label}</span>
              </a>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

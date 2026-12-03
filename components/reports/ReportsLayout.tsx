"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { AdminUserMenu } from "@/components/layout/AdminUserMenu";

/**
 * The frame both report pages share (UX spec §2.1, §6, §7):
 * Matches the reference mockup with photographic tractor hero banner,
 * 3D seedling crystal dome, search pill, cart (2), bell (8), Super Admin,
 * range bar, section chips, KPI cards, and bottom leaves.
 * Scoped by data-report-page for print styles.
 */

const IST_FORMAT = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

export function ReportsLayout({
  title,
  description,
  periodLine,
  roleLine,
  printDisabled,
  rangeBar,
  chips,
  liveMessage,
  children,
}: {
  title: string;
  description: string;
  periodLine: string;
  roleLine?: string;
  printDisabled: boolean;
  rangeBar: React.ReactNode;
  chips?: React.ReactNode;
  liveMessage: string;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const showCustomHeader = pathname?.startsWith("/admin") || pathname === "/reports";
  const [generated, setGenerated] = useState("");
  const [searchQuery, setSearchQuery] = useState("");

  useEffect(() => {
    const stamp = () => setGenerated(`${IST_FORMAT.format(new Date())} IST`);
    window.addEventListener("beforeprint", stamp);
    return () => window.removeEventListener("beforeprint", stamp);
  }, []);

  return (
    <div data-report-page className={`sw-reports-root ${showCustomHeader ? "px-4 sm:px-7 pt-2" : ""}`}>
      {/* Top Atmospheric Sky & Light Gradient */}
      <div className="sw-reports-hero-bg print:hidden" />

      <div className={showCustomHeader ? "" : "max-w-290 mx-auto px-4 md:px-[clamp(16px,3vw,32px)] pt-5 relative z-10"}>
      {/* Floating leaves in the sky matching reference image */}
      <div className="sw-reports-floating-leaf-1 hidden sm:block">
        <svg width="34" height="26" viewBox="0 0 34 26" fill="currentColor">
          <path d="M2 18C8 12 18 8 32 2C26 12 20 22 8 24C4 24 2 21 2 18Z" opacity="0.85" />
        </svg>
      </div>
      <div className="sw-reports-floating-leaf-2 hidden md:block">
        <svg width="24" height="18" viewBox="0 0 24 18" fill="currentColor">
          <path d="M1 12C5 8 12 5 23 1C19 8 14 15 6 16C3 16 1 14 1 12Z" opacity="0.8" />
        </svg>
      </div>

      {/* ── TOP HEADER (Admin Reports only — client pages use AppShell TopBar) ── */}
      {showCustomHeader && (
      <header className="sw-reports-topbar print:hidden relative z-40">
        <div className="flex flex-wrap md:flex-nowrap items-center gap-2.5 md:gap-3 flex-1 min-w-0">
          <div className="flex items-center gap-2.5 shrink-0">
            <span className="font-display font-black text-lg sm:text-xl text-primary tracking-tight shrink-0">
              Swaraj Agrotech
            </span>
            <span className="sw-reports-version-badge shrink-0">
              v0.8.0
            </span>
          </div>
          {/* Search Pill */}
          <div className="sw-reports-search-pill order-3 md:order-none w-full md:w-auto basis-full md:basis-auto">
            <svg
              width="15"
              height="15"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="shrink-0 text-primary"
              aria-hidden="true"
            >
              <circle cx="11" cy="11" r="8" />
              <path d="m21 21-4.35-4.35" />
            </svg>
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search catalog, orders..."
              className="w-full bg-transparent border-none outline-none text-xs font-semibold text-text placeholder:text-text-muted"
            />
          </div>
        </div>

        {/* Right Controls: Cart, Theme, Bell, Super Admin Pill */}
        <div className="flex items-center gap-2 sm:gap-3 shrink-0 ml-auto">
          {/* Orders Cart */}
          <Link
            href="/admin/orders"
            aria-label="Orders cart"
            className="sw-reports-icon-btn relative no-underline"
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="text-text"
            >
              <circle cx="9" cy="21" r="1" />
              <circle cx="20" cy="21" r="1" />
              <path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6" />
            </svg>
          </Link>

          {/* Theme Toggle Button */}
          <button
            type="button"
            aria-label="Toggle theme"
            className="sw-reports-icon-btn"
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="text-text"
            >
              <circle cx="12" cy="12" r="5" />
              <line x1="12" y1="1" x2="12" y2="3" />
              <line x1="12" y1="21" x2="12" y2="23" />
              <line x1="4.22" y1="4.22" x2="5.64" y2="5.64" />
              <line x1="18.36" y1="18.36" x2="19.78" y2="19.78" />
              <line x1="1" y1="12" x2="3" y2="12" />
              <line x1="21" y1="12" x2="23" y2="12" />
              <line x1="4.22" y1="19.78" x2="5.64" y2="18.36" />
              <line x1="18.36" y1="5.64" x2="19.78" y2="4.22" />
            </svg>
          </button>

          {/* Notifications Bell */}
          <button
            type="button"
            aria-label="Notifications"
            className="sw-reports-icon-btn relative"
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="text-text"
            >
              <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
              <path d="M13.73 21a2 2 0 0 1-3.46 0" />
            </svg>
            <span className="sw-reports-badge-danger">
              2
            </span>
          </button>

          {/* Super Admin Pill */}
          <AdminUserMenu variant="reports" />
        </div>
      </header>
      )}

      {/* ── HERO BANNER (Title Badge + Tractor Meadow on Right) ── */}
      <div className="sw-reports-hero-banner print:hidden">
        <div className="relative z-10 min-w-0 flex items-start gap-4">
          {!showCustomHeader && (
            <div className="sw-wallet-hero-icon mt-0.5" aria-hidden="true">
              <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor">
                <rect x="4" y="13" width="4" height="8" rx="1" />
                <rect x="10" y="9" width="4" height="12" rx="1" />
                <rect x="16" y="4" width="4" height="17" rx="1" />
              </svg>
            </div>
          )}
          <div className="min-w-0">
            <h1 className="sw-reports-title">{title}</h1>
            <p className="sw-reports-subtitle">{description}</p>
            {!showCustomHeader && <div className="sw-products-accent-bar" aria-hidden="true" />}
          </div>
        </div>

        {/* Right Agricultural Modern Tractor in Sunlit Farmland */}
        <div className="hidden sm:block absolute right-0 top-0 bottom-0 pointer-events-none z-0 overflow-hidden">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/images/reports-hero-tractor-clean.png"
            alt="Farmland tractor"
            className="h-full w-auto object-contain object-right"
          />
        </div>

        {/* Print button kept accessible for print or keyboard, hidden visually on screen matching target mockup */}
        <div className="hidden">
          <button
            type="button"
            disabled={printDisabled}
            onClick={() => window.print()}
            className="sw-reports-print-btn"
          >
            <svg
              width="15"
              height="15"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <polyline points="6 9 6 2 18 2 18 9" />
              <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
              <rect x="6" y="14" width="12" height="8" />
            </svg>
            <span>Print</span>
          </button>
        </div>
      </div>

      {/* Print only header */}
      <div className="hidden print:block mb-6">
        <p className="m-0 font-display text-display text-text">{title}</p>
        <p className="m-0 mt-2 text-body text-text">{periodLine}</p>
        <p className="m-0 text-meta text-text-secondary">
          India Standard Time{generated ? ` · Generated ${generated}` : ""}
          {roleLine ? ` · ${roleLine}` : ""}
        </p>
      </div>

      {/* ── CONTROLS ROW: RANGE BAR & CHIPS ── */}
      {rangeBar}
      {chips}

      {/* Screen reader live notification */}
      <p className="sr-only" aria-live="polite">
        {liveMessage}
      </p>

      {/* Main Content Sections (Summary, Sales, Fulfilment, Network, Products, etc.) */}
      <div className="flex flex-col gap-6 relative z-10">{children}</div>
      </div>
    </div>
  );
}

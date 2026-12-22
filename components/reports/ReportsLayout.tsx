"use client";

import React, { useEffect, useState } from "react";
import { AdminHeroBanner } from "@/components/layout/AdminHeroBanner";

/**
 * Shared frame for report pages (scoped by data-report-page for print styles).
 * Branded emerald hero header matching the Swaraj logo & landing page.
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
  const [generated, setGenerated] = useState("");

  useEffect(() => {
    const stamp = () => setGenerated(`${IST_FORMAT.format(new Date())} IST`);
    window.addEventListener("beforeprint", stamp);
    return () => window.removeEventListener("beforeprint", stamp);
  }, []);

  return (
    <div data-report-page className="sw-reports-root flex flex-col gap-5">
      {/* Branded Photo Hero Header */}
      <AdminHeroBanner
        bgImage="/pillar-drone.jpg"
        bgPosition="object-[66%_42%]"
        bgFrameClass="w-[62%] sm:w-[52%] lg:w-[46%]"
        eyebrow="Analytics & Insights"
        title={title}
        description={description}
        actions={
          <button
            type="button"
            disabled={printDisabled}
            onClick={() => window.print()}
            className="inline-flex items-center justify-center gap-2 h-11 px-5 rounded-full bg-[#12682c] text-white text-xs font-bold shadow-lg shadow-emerald-950/20 hover:bg-[#0d5022] disabled:opacity-50 transition-all cursor-pointer shrink-0"
          >
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <polyline points="6 9 6 2 18 2 18 9" />
              <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
              <rect x="6" y="14" width="12" height="8" />
            </svg>
            <span>Print Report</span>
          </button>
        }
      />

      {/* Print only header */}
      <div className="hidden print:block mb-6">
        <p className="m-0 font-display text-display text-text">{title}</p>
        <p className="m-0 mt-2 text-body text-text">{periodLine}</p>
        <p className="m-0 text-meta text-text-secondary">
          India Standard Time{generated ? ` · Generated ${generated}` : ""}
          {roleLine ? ` · ${roleLine}` : ""}
        </p>
      </div>

      {/* Controls: Range Bar & Section Navigation Chips */}
      {rangeBar}
      {chips}

      {/* Screen reader live notification */}
      <p className="sr-only" aria-live="polite">
        {liveMessage}
      </p>

      {/* Main Content Sections */}
      <div className="flex flex-col gap-6">{children}</div>
    </div>
  );
}

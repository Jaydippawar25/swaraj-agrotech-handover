"use client";

import React, { useEffect, useState } from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/Button";

/**
 * The frame both report pages share (UX spec §2.1, §6, §7): the page's one
 * `<h1>` with Print, a print-only header, the range bar, the "On this page"
 * links, a page-level live region for range changes, and the sections.
 * `data-report-page` scopes the print styles in `styles/globals.css`.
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

  // The print header's timestamp is taken when the browser prepares to print.
  useEffect(() => {
    const stamp = () => setGenerated(`${IST_FORMAT.format(new Date())} IST`);
    window.addEventListener("beforeprint", stamp);
    return () => window.removeEventListener("beforeprint", stamp);
  }, []);

  return (
    <div data-report-page className="w-full">
      <PageHeader
        title={title}
        description={description}
        className="print:hidden"
        actionInline
        action={
          <Button variant="outline" size="sm" disabled={printDisabled} onClick={() => window.print()} className="min-h-11 md:min-h-0">
            Print
          </Button>
        }
      />
      <div className="hidden print:block mb-6">
        <p className="m-0 font-display text-display text-text">{title}</p>
        <p className="m-0 mt-2 text-body text-text">{periodLine}</p>
        <p className="m-0 text-meta text-text-secondary">
          India Standard Time{generated ? ` · Generated ${generated}` : ""}
          {roleLine ? ` · ${roleLine}` : ""}
        </p>
      </div>
      {rangeBar}
      {chips}
      <p className="sr-only" aria-live="polite">
        {liveMessage}
      </p>
      <div className="flex flex-col gap-6">{children}</div>
    </div>
  );
}

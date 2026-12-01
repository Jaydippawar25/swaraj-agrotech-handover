"use client";

import React from "react";
import { csvFileName, toCsv, type CsvColumn } from "@/lib/reports/csv";

/**
 * Downloads the table on screen as CSV (UX spec §7): built in the browser from
 * the data already loaded, with `lib/reports/csv` (BOM, CRLF, RFC 4180, the
 * formula guard, money as ₹ and paise). File name
 * `swaraj-<report>-<from>_<to>.csv`. Disabled while there is nothing real to
 * export (loading, error, empty) — never a file of headers only.
 *
 * Styled as a luxury glass pill with green download icon matching the mockup.
 */
export function ExportCsvButton<T>({
  report,
  label,
  text = "Export CSV",
  range,
  rows,
  columns,
  disabled = false,
}: {
  report: string;
  label: string;
  text?: string;
  range: { from: string; to: string };
  rows: T[];
  columns: CsvColumn<T>[];
  disabled?: boolean;
}) {
  const onExport = () => {
    const blob = new Blob([toCsv(rows, columns)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = csvFileName(report, range);
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <button
      type="button"
      onClick={onExport}
      disabled={disabled || rows.length === 0}
      aria-label={`Export ${label} as CSV`}
      className="sw-reports-action-pill disabled:opacity-50 disabled:cursor-not-allowed print:hidden"
    >
      <svg
        width="13"
        height="13"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="text-primary shrink-0"
      >
        <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
        <polyline points="7 10 12 15 17 10" />
        <line x1="12" y1="15" x2="12" y2="3" />
      </svg>
      <span>{text}</span>
    </button>
  );
}

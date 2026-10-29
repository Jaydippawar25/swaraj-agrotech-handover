"use client";

import React from "react";
import { Button } from "@/components/ui/Button";
import { csvFileName, toCsv, type CsvColumn } from "@/lib/reports/csv";

/**
 * Downloads the table on screen as CSV (UX spec §7): built in the browser from
 * the data already loaded, with `lib/reports/csv` (BOM, CRLF, RFC 4180, the
 * formula guard, money as ₹ and paise). File name
 * `swaraj-<report>-<from>_<to>.csv`. Disabled while there is nothing real to
 * export (loading, error, empty) — never a file of headers only.
 *
 * B4 polish g: the visible `text` says what is exported ("Export CSV" for a
 * section's main table, "Export by level" for an extra one), and `label`
 * makes the accessible name unique on the page: "Export <label> as CSV".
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
    <Button
      variant="outline"
      size="sm"
      onClick={onExport}
      disabled={disabled || rows.length === 0}
      aria-label={`Export ${label} as CSV`}
      className="min-h-11 md:min-h-0 print:hidden"
    >
      {text}
    </Button>
  );
}

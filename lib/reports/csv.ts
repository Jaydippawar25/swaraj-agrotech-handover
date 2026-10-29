/**
 * M6.1 R1 — CSV export (plan §5.1 R1, Q6a).
 *
 * Pure: no Firebase, no React, no DOM. The page builds the file text here and
 * hands it to the browser as a download; nothing is written to the repository.
 *
 * - RFC 4180: a field containing a comma, a double quote, CR or LF is quoted,
 *   and its quotes are doubled. Records end with CRLF, which is the CSV
 *   standard (this text is generated at runtime, never committed).
 * - A UTF-8 byte-order mark leads the text so Excel reads "₹" and Marathi or
 *   Hindi names correctly instead of guessing a code page.
 * - Formula injection: a **text** cell that starts with `=`, `+`, `-`, `@`, a
 *   tab or a CR gets a leading `'`, so a product or user name such as
 *   `=HYPERLINK(...)` is shown as text, not run. Numbers this module produces
 *   itself (counts, paise, rupee text) are not text cells and are never
 *   prefixed, so a negative amount stays a number.
 * - Money appears twice: "<header> (₹)" with exactly two decimals, built from
 *   the integer with no float arithmetic, and "<header> (paise)", the raw integer.
 */

export const BOM = "﻿";
export const CRLF = "\r\n";

const FORMULA_TRIGGERS = ["=", "+", "-", "@", "\t", "\r"];

export type CsvKind = "text" | "integer" | "money" | "decimal";

export interface CsvColumn<T> {
  header: string;
  /**
   * Default "text". "integer" and "money" values must be safe integers (money in
   * paise). "decimal" values must be finite numbers, written with `decimals`
   * fixed places (default 1) — e.g. a percentage change (D22, B4 polish j).
   */
  kind?: CsvKind;
  /** Places for a "decimal" column. */
  decimals?: number;
  value: (row: T) => string | number | null | undefined;
}

/**
 * Paise as rupee text with exactly two decimals, from the integer:
 * 1010 → "10.10", 5 → "0.05", 0 → "0.00", -250 → "-2.50".
 */
export function paiseToRupeesText(paise: number): string {
  if (!Number.isSafeInteger(paise)) {
    throw new Error(`Not a whole number of paise: ${paise}`);
  }
  const sign = paise < 0 ? "-" : "";
  const abs = Math.abs(paise);
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
}

/** RFC 4180 quoting only: quote when needed, double any quote. */
export function quoteField(text: string): string {
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** A text cell: the formula guard, then quoting. null and undefined are empty. */
export function textCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return "";
  const text = String(value);
  const guarded = FORMULA_TRIGGERS.some((c) => text.startsWith(c)) ? `'${text}` : text;
  return quoteField(guarded);
}

function integerCell(value: string | number | null | undefined, header: string): string {
  if (value === null || value === undefined) return "";
  if (typeof value !== "number" || !Number.isSafeInteger(value)) {
    throw new Error(`Column "${header}" expects a whole number, got ${String(value)}`);
  }
  return String(value);
}

/** The header row for `columns`, with each money column expanded to (₹) and (paise). */
export function csvHeaders<T>(columns: readonly CsvColumn<T>[]): string[] {
  return columns.flatMap((c) => (c.kind === "money" ? [`${c.header} (₹)`, `${c.header} (paise)`] : [c.header]));
}

/**
 * A number this module writes itself, so it is never formula-guarded: a
 * negative change stays a number in Excel ("-12.5", not "'-12.5").
 */
function decimalCell(value: string | number | null | undefined, header: string, decimals: number): string {
  if (value === null || value === undefined) return "";
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new Error(`Column "${header}" expects a finite number, got ${String(value)}`);
  }
  const text = value.toFixed(decimals);
  // "-0.0" would read as a negative change; zero has no sign.
  return Number(text) === 0 ? (0).toFixed(decimals) : text;
}

function rowCells<T>(row: T, columns: readonly CsvColumn<T>[]): string[] {
  return columns.flatMap((c) => {
    const value = c.value(row);
    if (c.kind === "money") {
      const paise = integerCell(value, c.header);
      return paise === "" ? ["", ""] : [paiseToRupeesText(Number(paise)), paise];
    }
    if (c.kind === "integer") return [integerCell(value, c.header)];
    if (c.kind === "decimal") return [decimalCell(value, c.header, c.decimals ?? 1)];
    return [textCell(value)];
  });
}

/** The whole file: BOM, the header record, one record per row, each ending in CRLF. */
export function toCsv<T>(rows: readonly T[], columns: readonly CsvColumn<T>[]): string {
  const records = [csvHeaders(columns).map(textCell), ...rows.map((row) => rowCells(row, columns))];
  return BOM + records.map((cells) => cells.join(",") + CRLF).join("");
}

/**
 * "swaraj-sales-2026-09-01_2026-09-30.csv". The report name is reduced to
 * lower-case letters, digits and hyphens so it is safe on every file system.
 */
export function csvFileName(report: string, range: { from: string; to: string }): string {
  const slug =
    report
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "report";
  return `swaraj-${slug}-${range.from}_${range.to}.csv`;
}

import React from "react";
import { Table, Thead, Tbody, Tr, Th, Td } from "@/components/ui/Table";
import { formatPaise } from "@/lib/money";
import type { CsvColumn } from "@/lib/reports/csv";

/**
 * A report table (UX spec §4.7, §6). Its columns are the CSV's columns: the
 * same `CsvColumn` definitions feed both, so the table and the export cannot
 * drift apart. A money column shows rupees here (`formatPaise`); the CSV adds
 * the raw-paise twin (§7).
 *
 * - `<caption>` names the table (visually hidden when the card heading already says it);
 * - column headers are `scope="col"`; the first cell of a row is its `scope="row"` header;
 * - numbers are right-aligned with tabular figures;
 * - every value is rendered as text — names are never inserted as HTML.
 */

export interface ReportColumn<T> extends CsvColumn<T> {
  /** Custom display for the table only (the CSV still uses `value`). */
  display?: (row: T) => React.ReactNode;
}

function cellText<T>(column: ReportColumn<T>, row: T): React.ReactNode {
  if (column.display) return column.display(row);
  const value = column.value(row);
  if (value === null || value === undefined || value === "") return "—";
  if (column.kind === "money" && typeof value === "number") return formatPaise(value);
  if (column.kind === "integer" && typeof value === "number") return value.toLocaleString("en-IN");
  return String(value);
}

export function ReportTable<T>({
  caption,
  columns,
  rows,
  rowKey,
}: {
  caption: string;
  columns: ReportColumn<T>[];
  rows: T[];
  rowKey: (row: T, index: number) => string;
}) {
  const numeric = (c: ReportColumn<T>) => c.kind === "money" || c.kind === "integer";
  return (
    <Table>
      <caption className="sr-only">{caption}</caption>
      <Thead>
        <Tr>
          {columns.map((c) => (
            <Th key={c.header} align={numeric(c) ? "right" : "left"}>
              {c.kind === "money" ? `${c.header} (₹)` : c.header}
            </Th>
          ))}
        </Tr>
      </Thead>
      <Tbody>
        {rows.map((row, index) => (
          <Tr key={rowKey(row, index)}>
            {columns.map((c, ci) =>
              ci === 0 ? (
                <th
                  key={c.header}
                  scope="row"
                  className="flex @sm:table-cell justify-between items-center @sm:items-start py-1.5 @sm:py-3.25 px-0 @sm:px-5 border-none @sm:border-solid @sm:border-b @sm:border-border text-left font-medium text-text"
                >
                  {cellText(c, row)}
                </th>
              ) : (
                <Td key={c.header} align={numeric(c) ? "right" : "left"} label={c.header} className={numeric(c) ? "tabular-nums" : ""}>
                  {cellText(c, row)}
                </Td>
              )
            )}
          </Tr>
        ))}
      </Tbody>
    </Table>
  );
}

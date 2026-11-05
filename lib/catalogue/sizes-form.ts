/**
 * M6.4 E3b — the admin product form's sizes editor (UX §2.2), as pure
 * functions: the rows as typed, their field errors, duplicates, and the
 * `sizes` list the product routes accept. The server checks everything again
 * (`lib/catalogue/sizes.ts`); ids are made by the server, so a new row has none.
 *
 * v0.7.0 (SI-35): for the superadmin only (`withBase`), each row also has a
 * base price: required, ₹0.01–₹1,00,000, never above the selling price. An
 * admin's rows have no base price at all.
 */

import { rupeesToPaiseExact } from "@/lib/price-input";
import { formatCataloguePaise, paiseToRupeesInput } from "@/lib/catalogue-price";
import {
  MAX_SIZE_AMOUNT,
  MAX_SIZE_PRICE_PAISE,
  MAX_SIZES,
  MIN_SIZE_PRICE_PAISE,
  SIZE_UNITS,
  STANDARD_SIZE_ID,
  sizeLabel,
  type SizeInput,
  type SizeUnit,
} from "@/lib/catalogue/sizes";
import type { ProductSize } from "@/lib/types";
import { BASE_PRICE_ERRORS, MAX_BASE_PRICE_PAISE, MIN_BASE_PRICE_PAISE } from "@/lib/catalogue/base-prices";

export interface SizeRow {
  /** A stable key for React and focus, never sent. */
  key: string;
  /** The saved size's id; absent for a new row. */
  id?: string;
  amountText: string;
  unit: SizeUnit | "";
  priceText: string;
  /** v0.7.0: the base price as typed (the superadmin's form only). */
  baseText?: string;
}

export const SIZE_FORM_ERRORS = {
  amount: "Enter a quantity above 0.",
  decimals: "Use at most 2 decimals.",
  unit: "Choose a unit.",
  price: "Enter a price from ₹0.01 to ₹1,00,000.",
  none: "Add at least one size.",
  tooMany: "At most 10 sizes.",
} as const;

const AMOUNT = /^\d+(\.\d{1,2})?$/;
const TOO_MANY_DECIMALS = /^\d+\.\d{3,}$/;

let counter = 0;
/** A new empty row (UX §2.2: a new product starts with one). */
export function newSizeRow(): SizeRow {
  counter += 1;
  return { key: `row-${counter}`, amountText: "", unit: "", priceText: "", baseText: "" };
}

/**
 * The rows for a saved product's sizes. v0.7.0: with the superadmin's base
 * prices (`GET /api/admin/products/[id]/base-prices`), each row's base too.
 */
export function rowsFromSizes(sizes: readonly ProductSize[] | undefined, bases?: Readonly<Record<string, number>>): SizeRow[] {
  return (sizes ?? []).map((s) => ({
    key: `saved-${s.id}`,
    id: s.id,
    amountText: s.amount === null ? "" : String(s.amount),
    unit: s.unit ?? "",
    priceText: Number.isInteger(s.pricePaise) ? paiseToRupeesInput(s.pricePaise) : "",
    ...(bases ? { baseText: Object.hasOwn(bases, s.id) ? paiseToRupeesInput(bases[s.id]) : "" } : {}),
  }));
}

/** The migrated "Standard" size, still without an amount and unit (UX §2.2: "Standard" shows in their place). */
export function isStandardRow(row: SizeRow): boolean {
  return row.id === STANDARD_SIZE_ID && row.unit === "" && row.amountText.trim() === "";
}

export interface SizeRowCheck {
  label: string | null;
  amount: number | null;
  pricePaise: number | null;
  amountError: string | null;
  unitError: string | null;
  priceError: string | null;
  /** v0.7.0: only with `withBase`; otherwise null. */
  basePricePaise: number | null;
  baseError: string | null;
}

/** v0.7.0: the superadmin's base price for a row selling at `pricePaise` (null while that isn't valid). */
function checkBase(baseText: string, pricePaise: number | null): { basePricePaise: number | null; baseError: string | null } {
  const text = baseText.trim();
  if (text === "") return { basePricePaise: null, baseError: BASE_PRICE_ERRORS.missing };
  if (TOO_MANY_DECIMALS.test(text)) return { basePricePaise: null, baseError: SIZE_FORM_ERRORS.decimals };
  const base = rupeesToPaiseExact(text);
  if (!base.ok || base.paise < MIN_BASE_PRICE_PAISE || base.paise > MAX_BASE_PRICE_PAISE) {
    return { basePricePaise: null, baseError: BASE_PRICE_ERRORS.range };
  }
  if (pricePaise !== null && base.paise > pricePaise) return { basePricePaise: null, baseError: BASE_PRICE_ERRORS.aboveSelling };
  return { basePricePaise: base.paise, baseError: null };
}

export function checkSizeRow(row: SizeRow, withBase = false): SizeRowCheck {
  const standard = isStandardRow(row);
  let amount: number | null = null;
  let amountError: string | null = null;
  let unitError: string | null = null;
  if (!standard) {
    const text = row.amountText.trim();
    if (TOO_MANY_DECIMALS.test(text)) amountError = SIZE_FORM_ERRORS.decimals;
    else if (!AMOUNT.test(text) || Number(text) <= 0 || Number(text) > MAX_SIZE_AMOUNT) amountError = SIZE_FORM_ERRORS.amount;
    else amount = Number(text);
    if (row.unit === "" || !(SIZE_UNITS as readonly string[]).includes(row.unit)) unitError = SIZE_FORM_ERRORS.unit;
  }
  let pricePaise: number | null = null;
  let priceError: string | null = null;
  const price = rupeesToPaiseExact(row.priceText);
  if (!price.ok) {
    priceError = TOO_MANY_DECIMALS.test(row.priceText.trim()) ? SIZE_FORM_ERRORS.decimals : SIZE_FORM_ERRORS.price;
  } else if (price.paise < MIN_SIZE_PRICE_PAISE || price.paise > MAX_SIZE_PRICE_PAISE) {
    priceError = SIZE_FORM_ERRORS.price;
  } else {
    pricePaise = price.paise;
  }
  const label = standard ? sizeLabel(null, null) : amount !== null && !unitError ? sizeLabel(amount, row.unit as SizeUnit) : null;
  const base = withBase ? checkBase(row.baseText ?? "", pricePaise) : { basePricePaise: null, baseError: null };
  return { label, amount, pricePaise, amountError, unitError, priceError, ...base };
}

/** "You already have {label}." on every row after the first with that label. */
export function duplicateErrors(rows: readonly SizeRow[]): Record<string, string> {
  const seen = new Set<string>();
  const out: Record<string, string> = {};
  for (const row of rows) {
    const label = checkSizeRow(row).label;
    if (label === null) continue;
    if (seen.has(label)) out[row.key] = `You already have ${label}.`;
    seen.add(label);
  }
  return out;
}

/**
 * The `sizes` to save, or the first problem (count, a field, a duplicate).
 * v0.7.0: with `withBase` (the superadmin), each size carries its base price.
 */
export function sizesToSave(rows: readonly SizeRow[], withBase = false): { ok: true; sizes: SizeInput[] } | { ok: false; error: string } {
  if (rows.length === 0) return { ok: false, error: SIZE_FORM_ERRORS.none };
  if (rows.length > MAX_SIZES) return { ok: false, error: SIZE_FORM_ERRORS.tooMany };
  const dupes = duplicateErrors(rows);
  const sizes: SizeInput[] = [];
  for (const row of rows) {
    const c = checkSizeRow(row, withBase);
    const error = c.amountError ?? c.unitError ?? c.priceError ?? c.baseError ?? dupes[row.key];
    if (error) return { ok: false, error };
    const standard = isStandardRow(row);
    sizes.push({
      ...(row.id ? { id: row.id } : {}),
      amount: standard ? null : c.amount,
      unit: standard ? null : (row.unit as SizeUnit),
      pricePaise: c.pricePaise!,
      ...(withBase ? { basePricePaise: c.basePricePaise! } : {}),
    });
  }
  return { ok: true, sizes };
}

/** Moves the row at `from` by `delta` (−1 up, +1 down); out of range is a no-op. */
export function moveRow<T>(rows: readonly T[], from: number, delta: -1 | 1): T[] {
  const to = from + delta;
  if (from < 0 || from >= rows.length || to < 0 || to >= rows.length) return [...rows];
  const next = [...rows];
  const [row] = next.splice(from, 1);
  next.splice(to, 0, row);
  return next;
}

/** The products table's Sizes cell: "{n} sizes · from {₹}", "1 size · {₹}", or "No sizes". */
export function sizesCell(sizes: readonly ProductSize[] | undefined): string {
  const valid = (sizes ?? []).filter((s) => Number.isInteger(s.pricePaise) && s.pricePaise > 0);
  if (valid.length === 0) return "No sizes";
  const lowest = formatCataloguePaise(Math.min(...valid.map((s) => s.pricePaise)));
  return valid.length === 1 ? `1 size · ${lowest}` : `${valid.length} sizes · from ${lowest}`;
}

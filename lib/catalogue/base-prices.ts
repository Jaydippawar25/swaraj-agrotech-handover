/**
 * v0.7.0 — a base price per size (owner approval 2026-10-28; SI-29 amended,
 * SI-35). Pure: no Firebase, no React. The product routes, the base-prices
 * route, checkout, the admin form and the tests share it.
 *
 * - A size's base price is what the company pays for one unit, GST included:
 *   whole paise, ₹0.01–₹1,00,000, never above that size's selling price.
 * - It is private. It lives only in `productCosts/{productId}`
 *   (`{ sizes: { [sizeId]: basePricePaise }, updatedAt, updatedBy }`), a
 *   server-only collection, and only the superadmin sets or reads it. The
 *   public product keeps `sizes[].ready`: whether the size has a valid base
 *   price, never the value.
 * - A size without a base price can't be sold.
 * - Commission is paid on the base price minus the GST percentage:
 *   `commissionBasePaise(base × pack × packs, gstBp)` (`lib/gst.ts`), so
 *   ₹1,200 at 18% → ₹984. The selling price no longer affects commission.
 */

import { commissionBasePaise } from "@/lib/gst";

export const MIN_BASE_PRICE_PAISE = 1;
export const MAX_BASE_PRICE_PAISE = 10_000_000; // ₹1,00,000

export const BASE_PRICE_ERRORS = {
  range: "Enter a base price from ₹0.01 to ₹1,00,000.",
  aboveSelling: "Base price can't be more than the selling price.",
  missing: "Add a base price.",
  superadminOnly: "Only the superadmin can set base prices.",
  belowBase: "This price is below the size's base price. Ask the superadmin.",
} as const;

export function isValidBasePrice(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) >= MIN_BASE_PRICE_PAISE && (value as number) <= MAX_BASE_PRICE_PAISE;
}

/** The problem with a base price for a size selling at `sellingPricePaise`, or null. */
export function basePriceError(base: unknown, sellingPricePaise: unknown): string | null {
  if (!isValidBasePrice(base)) return BASE_PRICE_ERRORS.range;
  if (!Number.isSafeInteger(sellingPricePaise) || base > (sellingPricePaise as number)) return BASE_PRICE_ERRORS.aboveSelling;
  return null;
}

/** A plain object (`{}` or `Object.create(null)`), not an array, a class instance or a primitive. */
function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/**
 * The valid base prices a `productCosts` document stores, by size id. Only
 * the `sizes` map's own keys count, and only a valid base price, so a corrupt
 * entry reads as no base price (the size isn't sellable).
 */
export function storedBasePrices(costs: unknown): Record<string, number> {
  const sizes = isPlainObject(costs) ? costs.sizes : undefined;
  if (!isPlainObject(sizes)) return {};
  const out: Record<string, number> = {};
  for (const [sizeId, base] of Object.entries(sizes)) {
    if (isValidBasePrice(base)) out[sizeId] = base;
  }
  return out;
}

/** The size's stored base price, if `productCosts` holds a valid one. */
export function findBasePrice(costs: unknown, sizeId: string): number | null {
  const prices = storedBasePrices(costs);
  return Object.hasOwn(prices, sizeId) ? prices[sizeId] : null;
}

/** Whether a size with this base price can be sold at this selling price. */
export function isSellableBase(base: number | null | undefined, sellingPricePaise: unknown): boolean {
  return base !== null && base !== undefined && basePriceError(base, sellingPricePaise) === null;
}

/** The stored sizes with `ready` set from the base prices (the product routes write these). */
export function withReady<T extends { id: string; pricePaise: number }>(sizes: readonly T[], bases: Readonly<Record<string, number>>): Array<T & { ready: boolean }> {
  return sizes.map((s) => ({ ...s, ready: Object.hasOwn(bases, s.id) && isSellableBase(bases[s.id], s.pricePaise) }));
}

/** Whether buyers may see a size: the product route marked it ready. */
export function isSizeReady(size: { ready?: unknown } | null | undefined): boolean {
  return size?.ready === true;
}

/** The products table's note: "{n} waiting for a base price", or null when every size is ready. */
export function waitingForBasePriceText(sizes: ReadonlyArray<{ ready?: unknown }> | undefined): string | null {
  const n = (sizes ?? []).filter((s) => !isSizeReady(s)).length;
  return n === 0 ? null : `${n} waiting for a base price`;
}

/** Checkout's refusal for a size without a valid base price. */
export function notOnSaleYetError(productName: string): string {
  return `${productName} isn't on sale yet.`;
}

/**
 * One order line's commission base: the base price × the pack × the packs,
 * minus GST, floored (`commissionBasePaise`). Throws on anything outside the
 * caps (fail closed): by them the line is at most 10^7 × 100 × 999 paise.
 */
export function lineCommissionBasePaise(basePricePaise: number, packSize: number, qty: number, gstBp: number): number {
  if (!isValidBasePrice(basePricePaise)) throw new Error(`Invalid base price: ${basePricePaise}`);
  if (!Number.isInteger(packSize) || packSize < 1 || packSize > 100) throw new Error(`Invalid pack size: ${packSize}`);
  if (!Number.isInteger(qty) || qty < 1 || qty > 999) throw new Error(`Invalid quantity: ${qty}`);
  return commissionBasePaise(basePricePaise * packSize * qty, gstBp);
}

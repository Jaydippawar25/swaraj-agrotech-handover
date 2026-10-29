/**
 * M6.4 E3b — the seller's "Sell {product}" form (UX §2.3), as pure functions:
 * one row per catalogue size, checked when the seller sells it, with a pack of
 * 1–100 and stock in packs. The server checks everything again
 * (`PUT /api/me/listings/[productId]`); this only decides what the dialog shows
 * and sends. No price is ever entered: the pack price is the size price × N.
 *
 * v0.7.0 (SI-35): a size that isn't ready (no base price yet) shows, disabled,
 * as "{label} · Not on sale yet". The seller can't change it, and an offer
 * they already have on it is sent back unchanged, so it isn't lost.
 */

import { MAX_AVAILABLE_PACKS, MAX_PACK_SIZE, type OfferInput } from "@/lib/catalogue/sizes";
import { isSizeReady } from "@/lib/catalogue/base-prices";
import type { ListingOffer, ProductSize } from "@/lib/types";

export interface OfferRow {
  sizeId: string;
  label: string;
  sizePricePaise: number;
  checked: boolean;
  packText: string;
  stockText: string;
  /** The saved pack, when editing an offer that exists (for the "pack changed" note). */
  savedPackSize: number | null;
  /** v0.7.0: the size has a base price, so the seller can offer it. */
  ready: boolean;
}

export const OFFER_FORM_ERRORS = {
  none: "Choose at least one size.",
  pack: "A pack holds 1 to 100.",
  stock: "Enter whole packs, 0 or more.",
} as const;

const whole = (text: string): number | null => {
  const t = text.trim();
  if (!/^\d+$/.test(t)) return null;
  const n = Number(t);
  return Number.isSafeInteger(n) ? n : null;
};

/** The rows for a product's sizes: saved offers checked with their values, the rest unchecked (pack 1, 0 packs). */
export function offerRows(sizes: readonly ProductSize[], saved: Record<string, ListingOffer> | null | undefined): OfferRow[] {
  return sizes.map((size) => {
    const offer = saved && Object.hasOwn(saved, size.id) ? saved[size.id] : null;
    return {
      sizeId: size.id,
      label: size.label,
      sizePricePaise: size.pricePaise,
      checked: Boolean(offer && offer.active !== false),
      packText: String(offer?.packSize ?? 1),
      stockText: String(offer?.availablePacks ?? 0),
      savedPackSize: offer ? offer.packSize : null,
      ready: isSizeReady(size),
    };
  });
}

export interface RowCheck {
  pack: number | null;
  stock: number | null;
  packError: string | null;
  stockError: string | null;
}

export function checkRow(row: OfferRow): RowCheck {
  const pack = whole(row.packText);
  const stock = whole(row.stockText);
  return {
    pack,
    stock,
    packError: pack === null || pack < 1 || pack > MAX_PACK_SIZE ? OFFER_FORM_ERRORS.pack : null,
    stockError: stock === null || stock > MAX_AVAILABLE_PACKS ? OFFER_FORM_ERRORS.stock : null,
  };
}

/** The offers to send, or the first problem. Only checked rows are sent (an unchecked size stops selling). */
export function offersToSave(rows: readonly OfferRow[]): { ok: true; offers: OfferInput[] } | { ok: false; error: string } {
  const checked = rows.filter((r) => r.checked);
  if (checked.length === 0) return { ok: false, error: OFFER_FORM_ERRORS.none };
  const offers: OfferInput[] = [];
  for (const row of checked) {
    const c = checkRow(row);
    if (c.packError) return { ok: false, error: c.packError };
    if (c.stockError) return { ok: false, error: c.stockError };
    offers.push({ sizeId: row.sizeId, packSize: c.pack!, availablePacks: c.stock!, active: true });
  }
  return { ok: true, offers };
}

/** The pack's price for the meta line, or null while the pack isn't valid. */
export function rowPackPricePaise(row: OfferRow): number | null {
  const c = checkRow(row);
  return c.packError ? null : row.sizePricePaise * c.pack!;
}

/** Whether to show "Changing the pack size: check your stock is counted in the new packs." */
export function packChanged(row: OfferRow): boolean {
  const c = checkRow(row);
  return row.checked && row.savedPackSize !== null && c.pack !== null && c.pack !== row.savedPackSize;
}

/** The row's text: "{label} · {₹} each", or "{label} · Not on sale yet" for a size that isn't ready. */
export function offerRowText(row: Pick<OfferRow, "label" | "ready">, sizePriceText: string): string {
  return row.ready ? `${row.label} · ${sizePriceText} each` : `${row.label} · Not on sale yet`;
}

/** The success toast: "{product}: {n} {size/sizes} on sale". */
export function savedToast(productName: string, offers: readonly OfferInput[]): string {
  const n = offers.length;
  return `${productName}: ${n} ${n === 1 ? "size" : "sizes"} on sale`;
}

/**
 * The `/store` Offers cell (UX §2.3): "100 ml · pack of 6 · 10 packs" per
 * offer in the product's size order, a size the admin removed as "{id} · No
 * longer sold", up to 3 lines, then "+{n} more".
 */
export function offerCellLines(sizes: readonly ProductSize[] | undefined, offers: Record<string, ListingOffer> | undefined): { lines: string[]; more: number } {
  const entries = Object.entries(offers ?? {});
  const order = new Map((sizes ?? []).map((s, i) => [s.id, i] as const));
  const byOrder = entries.sort(([a], [b]) => (order.get(a) ?? Number.MAX_SAFE_INTEGER) - (order.get(b) ?? Number.MAX_SAFE_INTEGER));
  const lines = byOrder.map(([sizeId, offer]) => {
    const size = (sizes ?? []).find((s) => s.id === sizeId);
    if (!size) return "No longer sold";
    const paused = offer.active === false ? " · paused" : "";
    return `${size.label} · pack of ${offer.packSize} · ${offer.availablePacks} ${offer.availablePacks === 1 ? "pack" : "packs"}${paused}`;
  });
  return { lines: lines.slice(0, 3), more: Math.max(0, lines.length - 3) };
}

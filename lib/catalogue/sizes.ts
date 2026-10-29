/**
 * M6.4 E3a — product sizes, pack prices and seller offers (plan §2.3,
 * decision 9, SI-30). Pure: no Firebase, no React. The product routes, the
 * listings route, checkout, verify, refund and the tests share it.
 *
 * - A product has 1–10 sizes, each an amount and a unit (or the migrated
 *   "Standard" size) with its own price, ₹0.01–₹1,00,000 (Q18).
 * - Size ids are made by the server: `sz_` + 8 base-36 characters; a migrated
 *   size is `standard`. Ids match `^[a-z0-9_]{1,40}$`, so they are safe as map
 *   keys in dotted update paths (`offers.{sizeId}.availablePacks`).
 * - A seller offers a size as "pack of N" (1–100) with stock in packs
 *   (0–1,000,000). A pack's price is always the size price × N, computed here
 *   and on the server; a seller never sets a price.
 * - v0.7.0: a size sent by the superadmin may carry its private base price
 *   (`lib/catalogue/base-prices.ts`). It is checked here and stored only in
 *   `productCosts`, never on the product.
 */

import type { ListingOffer, ProductSize } from "@/lib/types";
import { basePriceError } from "@/lib/catalogue/base-prices";

export const SIZE_UNITS = ["ml", "l", "g", "kg", "piece"] as const;
export type SizeUnit = (typeof SIZE_UNITS)[number];

export const MAX_SIZES = 10;
export const MIN_SIZE_PRICE_PAISE = 1;
export const MAX_SIZE_PRICE_PAISE = 10_000_000; // ₹1,00,000
export const MAX_SIZE_AMOUNT = 100_000;
export const MIN_PACK_SIZE = 1;
export const MAX_PACK_SIZE = 100;
export const MAX_AVAILABLE_PACKS = 1_000_000;
export const STANDARD_SIZE_ID = "standard";
export const STANDARD_SIZE_LABEL = "Standard";

const SIZE_ID = /^[a-z0-9_]{1,40}$/;
const AMOUNT = /^\d+(\.\d{1,2})?$/;

export type { ProductSize, ListingOffer };

/** A size id as the server makes them (or `standard`). */
export function isSizeId(value: unknown): value is string {
  return typeof value === "string" && SIZE_ID.test(value);
}

/** A new size id: `sz_` + 8 lowercase base-36 characters. */
export function newSizeId(random: () => number = Math.random): string {
  let out = "";
  for (let i = 0; i < 8; i++) out += Math.floor(random() * 36).toString(36);
  return `sz_${out}`;
}

/** "100 ml", "1 l", "58 g", "1 piece", "6 pieces"; "Standard" for the migrated size. */
export function sizeLabel(amount: number | null, unit: SizeUnit | null): string {
  if (amount === null || unit === null) return STANDARD_SIZE_LABEL;
  const unitText = unit === "piece" && amount !== 1 ? "pieces" : unit;
  return `${amount} ${unitText}`;
}

export function isValidSizePrice(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) >= MIN_SIZE_PRICE_PAISE && (value as number) <= MAX_SIZE_PRICE_PAISE;
}

export function isValidPackSize(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) >= MIN_PACK_SIZE && (value as number) <= MAX_PACK_SIZE;
}

export function isValidAvailablePacks(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) >= 0 && (value as number) <= MAX_AVAILABLE_PACKS;
}

/** A pack's price: the catalogue size price × the pack quantity (both checked, safe by the caps). */
export function packPricePaise(sizePricePaise: number, packSize: number): number {
  if (!Number.isSafeInteger(sizePricePaise) || sizePricePaise < 0 || sizePricePaise > MAX_SIZE_PRICE_PAISE) {
    throw new Error(`Invalid size price: ${sizePricePaise}`);
  }
  if (!isValidPackSize(packSize)) throw new Error(`Invalid pack size: ${packSize}`);
  return sizePricePaise * packSize;
}

/** The lowest size price ("from ₹X"), or null without a valid size. */
export function fromPricePaise(sizes: ReadonlyArray<{ pricePaise: unknown }> | null | undefined): number | null {
  const prices = (sizes ?? []).map((s) => s.pricePaise).filter((p): p is number => Number.isSafeInteger(p) && (p as number) >= 0);
  return prices.length === 0 ? null : Math.min(...prices);
}

/** The product's size with that id, if the product has one. */
export function findSize(product: { sizes?: unknown } | null | undefined, sizeId: string): ProductSize | null {
  const sizes = Array.isArray(product?.sizes) ? (product!.sizes as ProductSize[]) : [];
  return sizes.find((s) => s && s.id === sizeId) ?? null;
}

export const SIZE_ERRORS = {
  count: "Add at least one size. At most 10 sizes.",
  amount: "Enter an amount above 0.",
  unit: "Choose a unit.",
  price: "Enter a price from ₹0.01 to ₹1,00,000.",
  id: "That size isn't one of this product's sizes.",
  standard: "Only the migrated Standard size has no amount or unit.",
  shape: "Invalid size.",
} as const;

/** One size as a request sends it: `id` only for a size the product already has. */
export interface SizeInput {
  id?: string;
  amount: number | null;
  unit: SizeUnit | null;
  pricePaise: number;
  /** v0.7.0: the private base price; only a superadmin may send it (the product routes check). */
  basePricePaise?: number;
}

export type SizesResult<T> = { ok: true; value: T } | { ok: false; error: string; index: number | null };

const SIZE_KEYS = ["id", "amount", "unit", "pricePaise", "basePricePaise"];

/**
 * The shape of a sizes list (before any read): 1–10 objects with only the
 * known keys, an amount (> 0, ≤ 2 decimals) and a unit from the list, or both
 * null (the Standard size, which must keep its id), a price ₹0.01–₹1,00,000,
 * an optional id of the server's pattern, and no two sizes with the same
 * label or id ("You already have {label}."). v0.7.0: an optional base price,
 * ₹0.01–₹1,00,000 and never above the size's selling price.
 */
export function parseSizesInput(input: unknown): SizesResult<SizeInput[]> {
  if (!Array.isArray(input) || input.length === 0 || input.length > MAX_SIZES) {
    return { ok: false, error: SIZE_ERRORS.count, index: null };
  }
  const out: SizeInput[] = [];
  const labels = new Set<string>();
  const ids = new Set<string>();
  for (let index = 0; index < input.length; index++) {
    const raw = input[index];
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return { ok: false, error: SIZE_ERRORS.shape, index };
    const s = raw as Record<string, unknown>;
    if (Object.keys(s).some((k) => !SIZE_KEYS.includes(k))) return { ok: false, error: SIZE_ERRORS.shape, index };
    if (s.id !== undefined && !isSizeId(s.id)) return { ok: false, error: SIZE_ERRORS.id, index };

    let amount: number | null;
    let unit: SizeUnit | null;
    if (s.amount === null && s.unit === null) {
      if (s.id !== STANDARD_SIZE_ID) return { ok: false, error: SIZE_ERRORS.standard, index };
      amount = null;
      unit = null;
    } else {
      if (typeof s.amount !== "number" || !(s.amount > 0) || s.amount > MAX_SIZE_AMOUNT || !AMOUNT.test(String(s.amount))) {
        return { ok: false, error: SIZE_ERRORS.amount, index };
      }
      if (typeof s.unit !== "string" || !(SIZE_UNITS as readonly string[]).includes(s.unit)) {
        return { ok: false, error: SIZE_ERRORS.unit, index };
      }
      amount = s.amount;
      unit = s.unit as SizeUnit;
    }
    if (!isValidSizePrice(s.pricePaise)) return { ok: false, error: SIZE_ERRORS.price, index };
    if (s.basePricePaise !== undefined) {
      const baseError = basePriceError(s.basePricePaise, s.pricePaise);
      if (baseError) return { ok: false, error: baseError, index };
    }

    const label = sizeLabel(amount, unit);
    if (labels.has(label)) return { ok: false, error: `You already have ${label}.`, index };
    labels.add(label);
    if (typeof s.id === "string") {
      if (ids.has(s.id)) return { ok: false, error: SIZE_ERRORS.id, index };
      ids.add(s.id);
    }
    out.push({
      ...(typeof s.id === "string" ? { id: s.id } : {}),
      amount,
      unit,
      pricePaise: s.pricePaise as number,
      ...(s.basePricePaise !== undefined ? { basePricePaise: s.basePricePaise as number } : {}),
    });
  }
  return { ok: true, value: out };
}

/**
 * The stored sizes for a checked input: a sent id must be one of the
 * product's current sizes (ids are made by the server, never by a client); a
 * size without an id gets a new one, never reused. Order is kept.
 */
export function resolveSizes(
  input: SizeInput[],
  existing: ReadonlyArray<{ id: string }>,
  makeId: () => string = newSizeId
): SizesResult<ProductSize[]> {
  const known = new Set(existing.map((s) => s.id));
  const taken = new Set(existing.map((s) => s.id));
  const out: ProductSize[] = [];
  for (let index = 0; index < input.length; index++) {
    const s = input[index];
    let id = s.id;
    if (id !== undefined) {
      if (!known.has(id)) return { ok: false, error: SIZE_ERRORS.id, index };
    } else {
      do {
        id = makeId();
      } while (taken.has(id));
    }
    taken.add(id);
    out.push({ id, amount: s.amount, unit: s.unit, label: sizeLabel(s.amount, s.unit), pricePaise: s.pricePaise });
  }
  return { ok: true, value: out };
}

export const OFFER_ERRORS = {
  count: "Offer at least one size, at most one entry per size.",
  shape: "Invalid offer. Prices are set by Swaraj Agrotech.",
  sizeId: "That size isn't one of this product's sizes.",
  duplicate: "One pack quantity per size.",
  packSize: "Choose a pack of 1 to 100.",
  availablePacks: "Enter packs in stock from 0 to 1,000,000.",
  active: "active must be true or false.",
} as const;

/** One offer as the seller sends it. A price is never accepted. */
export interface OfferInput extends ListingOffer {
  sizeId: string;
}

const OFFER_KEYS = ["sizeId", "packSize", "availablePacks", "active"];

/** The shape of a seller's offers (before any read): 1–10, one per size, only the four keys. */
export function parseOffersInput(input: unknown): SizesResult<OfferInput[]> {
  if (!Array.isArray(input) || input.length === 0 || input.length > MAX_SIZES) {
    return { ok: false, error: OFFER_ERRORS.count, index: null };
  }
  const seen = new Set<string>();
  const out: OfferInput[] = [];
  for (let index = 0; index < input.length; index++) {
    const raw = input[index];
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return { ok: false, error: OFFER_ERRORS.shape, index };
    const o = raw as Record<string, unknown>;
    if (Object.keys(o).some((k) => !OFFER_KEYS.includes(k))) return { ok: false, error: OFFER_ERRORS.shape, index };
    if (!isSizeId(o.sizeId)) return { ok: false, error: OFFER_ERRORS.sizeId, index };
    if (seen.has(o.sizeId)) return { ok: false, error: OFFER_ERRORS.duplicate, index };
    seen.add(o.sizeId);
    if (!isValidPackSize(o.packSize)) return { ok: false, error: OFFER_ERRORS.packSize, index };
    if (!isValidAvailablePacks(o.availablePacks)) return { ok: false, error: OFFER_ERRORS.availablePacks, index };
    if (typeof o.active !== "boolean") return { ok: false, error: OFFER_ERRORS.active, index };
    out.push({ sizeId: o.sizeId, packSize: o.packSize, availablePacks: o.availablePacks, active: o.active });
  }
  return { ok: true, value: out };
}

/** The offers map a listing stores: `{ [sizeId]: { packSize, availablePacks, active } }`. */
export function offersMap(offers: OfferInput[]): Record<string, ListingOffer> {
  return Object.fromEntries(offers.map((o) => [o.sizeId, { packSize: o.packSize, availablePacks: o.availablePacks, active: o.active }]));
}

/** An order item's size and pack; an item from before M6.4 (no `sizeId`) is `standard`, pack 1. */
export function itemSizeAndPack(item: { sizeId?: unknown; packSize?: unknown }): { sizeId: string; packSize: number } {
  if (item.sizeId === undefined) return { sizeId: STANDARD_SIZE_ID, packSize: 1 };
  return { sizeId: String(item.sizeId), packSize: Number(item.packSize) };
}

/** A plain object (`{}` or `Object.create(null)`), not an array, a class instance or a primitive. */
function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/**
 * The listing's offer for a size, if it stores one. M6.4 E3b: only the offers
 * map's own key counts, and only a plain object value, so a size id such as
 * "__proto__", "constructor" or "toString" never finds an inherited property.
 */
export function findOffer(listing: { offers?: unknown } | null | undefined, sizeId: string): ListingOffer | null {
  const offers = listing?.offers;
  if (!isPlainObject(offers) || !Object.hasOwn(offers, sizeId)) return null;
  const offer = offers[sizeId];
  return isPlainObject(offer) ? (offer as unknown as ListingOffer) : null;
}

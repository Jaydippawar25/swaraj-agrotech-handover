/**
 * M6.4 E3b — the buyer's "Select unit" picker on `/products/[id]` (UX §2.4,
 * Option A, Q23; U3, U4). Pure: no React, no Firebase, so
 * `tests/m64.unit-picker-logic.test.ts` pins it directly.
 *
 * An option is a size in a pack: "100 ml · Pack of 6". Its sellers are the
 * other clients whose active listing has an active offer of that size and
 * pack. An option with nobody in stock is shown last and disabled ("Out of
 * stock"). Prices come from the catalogue: the pack price is the size price ×
 * the pack (the server prices the order the same way).
 *
 * v0.7.0 (SI-35): a size that isn't ready (no base price yet) isn't offered.
 */

import { formatCataloguePaise } from "@/lib/catalogue-price";
import { findOffer } from "@/lib/catalogue/sizes";
import { isSizeReady } from "@/lib/catalogue/base-prices";
import type { ListingOffer, ProductSize } from "@/lib/types";

/** The fields the picker reads from a listing. */
export interface PickerListing {
  id: string;
  sellerId: string;
  sellerName: string;
  sponsorId: string | null;
  active: boolean;
  offers?: Record<string, ListingOffer>;
}

export interface SellerOptionData {
  listingId: string;
  sellerId: string;
  sellerName: string;
  sponsorId: string | null;
  availablePacks: number;
}

export interface UnitOptionData {
  /** `{sizeId}:{packSize}` */
  key: string;
  sizeId: string;
  sizeLabel: string;
  packSize: number;
  unitPricePaise: number;
  packPricePaise: number;
  /** Sellers with stock first (most packs first), then the rest; ties by name. */
  sellers: SellerOptionData[];
  inStock: boolean;
}

/** The most packs one line may hold (SI-26). */
export const MAX_PACKS_PER_LINE = 999;
/** "Only {k} left" at this many packs or fewer. */
export const LOW_STOCK = 5;

const validPrice = (v: unknown): v is number => Number.isInteger(v) && (v as number) > 0;

/**
 * Every unit on sale by someone other than the viewer: in-stock options in the
 * product's size order (then by pack), then the out-of-stock ones.
 */
export function unitOptions(
  sizes: readonly ProductSize[] | undefined,
  listings: readonly PickerListing[],
  viewerUid: string | null | undefined
): UnitOptionData[] {
  const options = new Map<string, UnitOptionData>();
  const sizeOrder = new Map<string, number>();
  (sizes ?? []).forEach((size, index) => sizeOrder.set(size.id, index));

  for (const listing of listings) {
    if (!listing.active || listing.sellerId === viewerUid) continue;
    for (const size of sizes ?? []) {
      if (!validPrice(size.pricePaise) || !isSizeReady(size)) continue;
      const offer = findOffer(listing, size.id);
      if (!offer || offer.active !== true || !Number.isInteger(offer.packSize) || offer.packSize < 1) continue;
      const key = `${size.id}:${offer.packSize}`;
      let option = options.get(key);
      if (!option) {
        option = {
          key,
          sizeId: size.id,
          sizeLabel: size.label,
          packSize: offer.packSize,
          unitPricePaise: size.pricePaise,
          packPricePaise: size.pricePaise * offer.packSize,
          sellers: [],
          inStock: false,
        };
        options.set(key, option);
      }
      const availablePacks = Number.isInteger(offer.availablePacks) && offer.availablePacks > 0 ? offer.availablePacks : 0;
      option.sellers.push({
        listingId: listing.id,
        sellerId: listing.sellerId,
        sellerName: listing.sellerName,
        sponsorId: listing.sponsorId ?? null,
        availablePacks,
      });
      if (availablePacks > 0) option.inStock = true;
    }
  }

  for (const option of options.values()) {
    option.sellers.sort(
      (a, b) =>
        Number(b.availablePacks > 0) - Number(a.availablePacks > 0) ||
        b.availablePacks - a.availablePacks ||
        a.sellerName.localeCompare(b.sellerName, "en", { sensitivity: "base" }) ||
        (a.sellerId < b.sellerId ? -1 : a.sellerId > b.sellerId ? 1 : 0)
    );
  }

  return [...options.values()].sort(
    (a, b) =>
      Number(b.inStock) - Number(a.inStock) ||
      (sizeOrder.get(a.sizeId) ?? 0) - (sizeOrder.get(b.sizeId) ?? 0) ||
      a.packSize - b.packSize
  );
}

/**
 * The option's text (UX §2.4 copy): "{label} · Pack of {N} · {₹pack} ·
 * {₹unit} each", or "{label} · {₹}" for a pack of 1.
 */
export function optionText(option: Pick<UnitOptionData, "sizeLabel" | "packSize" | "unitPricePaise" | "packPricePaise">): string {
  if (option.packSize === 1) return `${option.sizeLabel} · ${formatCataloguePaise(option.unitPricePaise)}`;
  return `${option.sizeLabel} · Pack of ${option.packSize} · ${formatCataloguePaise(option.packPricePaise)} · ${formatCataloguePaise(option.unitPricePaise)} each`;
}

/** The option's accessible name: "100 ml, pack of 6, ₹270, ₹45 each". */
export function optionAccessibleName(option: Pick<UnitOptionData, "sizeLabel" | "packSize" | "unitPricePaise" | "packPricePaise" | "inStock">): string {
  const base =
    option.packSize === 1
      ? `${option.sizeLabel}, ${formatCataloguePaise(option.unitPricePaise)}`
      : `${option.sizeLabel}, pack of ${option.packSize}, ${formatCataloguePaise(option.packPricePaise)}, ${formatCataloguePaise(option.unitPricePaise)} each`;
  return option.inStock ? base : `${base}, out of stock`;
}

/** U4: the only option in stock is pre-selected; with several, nothing is. */
export function initialOptionKey(options: readonly UnitOptionData[]): string | null {
  const inStock = options.filter((o) => o.inStock);
  return inStock.length === 1 ? inStock[0].key : null;
}

/** The sellers a buyer can pick for an option: those with stock. */
export function sellersInStock(option: UnitOptionData | null | undefined): SellerOptionData[] {
  return (option?.sellers ?? []).filter((s) => s.availablePacks > 0);
}

/** One seller in stock for the option → pre-selected; several → none. */
export function initialSellerId(option: UnitOptionData | null | undefined): string | null {
  const sellers = sellersInStock(option);
  return sellers.length === 1 ? sellers[0].sellerId : null;
}

/** "Only {k} left" when k ≤ 5, else "{k} packs left" (UX §2.4 copy). */
export function sellerStockText(availablePacks: number): string {
  return availablePacks <= LOW_STOCK ? `Only ${availablePacks} left` : `${availablePacks} packs left`;
}

/** The quantity stepper's upper bound: the seller's stock, at most 999. */
export function maxPacks(seller: Pick<SellerOptionData, "availablePacks"> | null | undefined): number {
  return Math.max(0, Math.min(MAX_PACKS_PER_LINE, seller?.availablePacks ?? 0));
}

/** A quantity kept inside 1…max (0 when nothing can be bought). */
export function clampPacks(qty: number, max: number): number {
  if (max < 1) return 0;
  if (!Number.isFinite(qty)) return 1;
  return Math.min(max, Math.max(1, Math.floor(qty)));
}

/** The button's text: "Add to cart · ₹{total}", or "Select a unit" (disabled) with no option chosen. */
export function addButtonText(option: Pick<UnitOptionData, "packPricePaise"> | null | undefined, qty: number): string {
  if (!option) return "Select a unit";
  return `Add to cart · ${formatCataloguePaise(option.packPricePaise * Math.max(0, qty))}`;
}

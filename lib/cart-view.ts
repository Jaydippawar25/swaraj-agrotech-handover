/**
 * Pure view helpers for `/cart` (M5.1c, plan §4.16).
 *
 * The cart page used to re-read two documents per item on every cart change and
 * swap the whole page for a spinner while it did. These helpers let it cache
 * product and listing details by `productId_sellerId`, fetch only what it is
 * missing, and drop the result of a run that a later one has superseded.
 *
 * Deliberately dependency-free: no React, no Firebase, no imports at all. Every
 * function here is pure (`createRunGuard` returns a closure over its own
 * counter), so `tests/m51c.cart-view.test.ts` exercises it directly in the
 * project's `node` Vitest environment, with no DOM stack (plan §6).
 *
 * M6.4 E3b (plan §2.3, UX §2.5): a cart line is a product, a seller **and a
 * size**, bought in packs: the key is `{productId}_{sellerId}_{sizeId}` and the
 * listing is read separately (`listingIdOf`). A line also fails when the
 * seller changed the pack size since it was added ("pack changed") or the
 * size is no longer sold ("size gone"). A line from before M6.4 has no size
 * and reads as the migrated `standard` size, pack 1.
 */

/** The size id a line without one is read as (the migrated "Standard" size). */
export const LEGACY_SIZE_ID = "standard";

/** The fields the view needs from a `CartItem`. `CartItem` satisfies this. */
export interface CartViewItem {
  productId: string;
  sellerId: string;
  sellerName: string;
  qty: number;
  pricePaiseSnapshot: number;
  /** M6.4 E3b: the size and pack the line was added with; absent before M6.4. */
  sizeId?: string;
  sizeLabel?: string;
  packSize?: number;
}

/** What one `products/{id}` + `productListings/{id}_{sellerId}` read yields. */
export interface CartItemDetails {
  productName?: string;
  productImageUrl?: string;
  currentActive?: boolean;
  currentPricePaise?: number;
  listingActive?: boolean;
  /** M6.4 E3b: the seller's current pack for the line's size (undefined while unknown). */
  currentPackSize?: number;
  /** M6.4 E3b: false when the size or the seller's offer of it is gone or paused. */
  sizeAvailable?: boolean;
  /** M6.4 E3b: the product's GST rate, for the "Incl. {gst}% GST" meta line. */
  gstBp?: number;
}

/** Details by `detailKey`. A present-but-empty entry means "read, found nothing". */
export type CartDetailCache = Record<string, CartItemDetails>;

/** A cart item joined with whatever details the cache holds for it. */
export type CartRow = CartViewItem &
  CartItemDetails & {
    key: string;
    /** True until the cache has an entry for this row's key. */
    detailsPending: boolean;
  };

/** The line's size id, `standard` for a line from before M6.4. */
export function lineSizeId(item: Pick<CartViewItem, "sizeId">): string {
  return item.sizeId ?? LEGACY_SIZE_ID;
}

/** The line's pack size, 1 for a line from before M6.4. */
export function linePackSize(item: Pick<CartViewItem, "packSize">): number {
  return item.packSize ?? 1;
}

/**
 * The cache key and the line's identity: `${productId}_${sellerId}_${sizeId}`
 * (M6.4 E3b). The same product from one seller in two sizes is two lines.
 */
export function detailKey(item: Pick<CartViewItem, "productId" | "sellerId" | "sizeId">): string {
  return `${item.productId}_${item.sellerId}_${lineSizeId(item)}`;
}

/** The `productListings` document ID for the line: `${productId}_${sellerId}`. */
export function listingIdOf(item: Pick<CartViewItem, "productId" | "sellerId">): string {
  return `${item.productId}_${item.sellerId}`;
}

/** Whether two lines are the same product, seller and size. */
export function sameLine(a: Pick<CartViewItem, "productId" | "sellerId" | "sizeId">, b: Pick<CartViewItem, "productId" | "sellerId" | "sizeId">): boolean {
  return detailKey(a) === detailKey(b);
}

/** The most packs one line may hold (SI-26). */
export const MAX_LINE_PACKS = 999;

/**
 * The cart after adding `item`: the same line (product, seller, size) with the
 * same pack adds its packs (capped at 999); with another pack it is replaced,
 * since its price and stock are for the new pack; otherwise it is appended.
 */
export function mergeCartItem<T extends CartViewItem>(items: readonly T[], item: T): T[] {
  const index = items.findIndex((i) => sameLine(i, item));
  if (index < 0) return [...items, item];
  const existing = items[index];
  const next = [...items];
  next[index] =
    linePackSize(existing) === linePackSize(item)
      ? { ...existing, qty: Math.min(MAX_LINE_PACKS, existing.qty + item.qty) }
      : item;
  return next;
}

/** True when the cache has an entry, including an empty one. */
function isCached(cache: CartDetailCache, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(cache, key);
}

/**
 * The keys that still need fetching: de-duplicated, in first-seen order.
 *
 * A cached entry counts even when it is empty (`{}`), which is what a missing
 * product document produces — otherwise that item would be refetched forever.
 */
export function missingDetailKeys(items: readonly CartViewItem[], cache: CartDetailCache): string[] {
  const seen = new Set<string>();
  const missing: string[] = [];
  for (const item of items) {
    const key = detailKey(item);
    if (seen.has(key)) continue;
    seen.add(key);
    if (!isCached(cache, key)) missing.push(key);
  }
  return missing;
}

/**
 * The display rows.
 *
 * Quantity and the snapshot price come from the cart item and are never taken
 * from the cache — that is what lets a quantity change render immediately, with
 * no refetch. The item is spread last so its fields always win.
 */
export function buildRows(items: readonly CartViewItem[], cache: CartDetailCache): CartRow[] {
  return items.map((item) => {
    const key = detailKey(item);
    const cached = isCached(cache, key);
    return {
      ...(cached ? cache[key] : {}),
      ...item,
      key,
      detailsPending: !cached,
    };
  });
}

/**
 * Drops the results of superseded runs.
 *
 * Each fetch takes an id from `next()` and applies its result only while
 * `isCurrent(id)` holds, so a slow earlier run can never overwrite a later
 * one's data — the stale-quantity flicker in §4.16's finding.
 */
export interface RunGuard {
  /** Starts a new run and returns its id, invalidating every earlier run. */
  next(): number;
  /** True only for the most recently started run. */
  isCurrent(id: number): boolean;
}

export function createRunGuard(): RunGuard {
  let current = 0;
  return {
    next() {
      current += 1;
      return current;
    },
    isCurrent(id: number) {
      return id === current;
    },
  };
}

/*
 * The validity predicates below reproduce the v0.3.3 page exactly, including
 * the one inconsistency between them, which is preserved deliberately:
 *
 *   - a row's own error banner guards on `currentPricePaise !== undefined`;
 *   - the page-level "has invalid items" check does not.
 *
 * They agree in practice. `currentPricePaise` and `currentActive` are written
 * together from the same product document, so when the price is undefined the
 * product is undefined too and `isRowUnavailable` is already true. Keeping both
 * shapes means B5b changes no behaviour, and the test pins that down.
 */

/** The price moved since the item was added. */
export function isRowPriceChanged(row: Pick<CartRow, "currentPricePaise" | "pricePaiseSnapshot">): boolean {
  return row.currentPricePaise !== undefined && row.currentPricePaise !== row.pricePaiseSnapshot;
}

/** The product or the seller's listing is inactive, or was never read. */
export function isRowUnavailable(row: Pick<CartRow, "currentActive" | "listingActive">): boolean {
  return !row.currentActive || !row.listingActive;
}

/** M6.4 E3b: the size, or the seller's offer of it, is no longer on sale. */
export function isRowSizeGone(row: Pick<CartRow, "sizeAvailable">): boolean {
  return row.sizeAvailable === false;
}

/** M6.4 E3b: the seller sells this size in another pack now (checkout would refuse the line). */
export function isRowPackChanged(row: Pick<CartRow, "currentPackSize" | "packSize">): boolean {
  return row.currentPackSize !== undefined && row.currentPackSize !== linePackSize(row);
}

/** What the row's inline error banner keys off. */
export function hasRowError(row: CartRow): boolean {
  return isRowPriceChanged(row) || isRowUnavailable(row) || isRowSizeGone(row) || isRowPackChanged(row);
}

/** What the page-level guard keys off (no `undefined` guard; see the note above). */
export function isRowInvalid(row: CartRow): boolean {
  return (
    !row.currentActive ||
    !row.listingActive ||
    row.currentPricePaise !== row.pricePaiseSnapshot ||
    isRowSizeGone(row) ||
    isRowPackChanged(row)
  );
}

export type RowProblem = "unavailable" | "sizeGone" | "packChanged" | "priceChanged" | null;

/**
 * The one problem a row's banner names (UX §2.5), most serious first: the
 * product or listing gone, the size gone, the pack changed, then the price.
 */
export function rowProblem(row: CartRow): RowProblem {
  if (isRowUnavailable(row)) return "unavailable";
  if (isRowSizeGone(row)) return "sizeGone";
  if (isRowPackChanged(row)) return "packChanged";
  if (isRowPriceChanged(row)) return "priceChanged";
  return null;
}

/** An order line's "{label} · Pack of {N}" from its snapshots, or null for an order from before M6.4. */
export function orderLineMeta(item: { sizeLabelSnapshot?: string; packSize?: number }): string | null {
  if (!item.sizeLabelSnapshot) return null;
  return `${item.sizeLabelSnapshot} · Pack of ${item.packSize ?? 1}`;
}

/** "{label} · Pack of {N}", or null for a line from before M6.4 with no size (UX §2.5). */
export function lineMeta(item: Pick<CartViewItem, "sizeLabel" | "packSize">): string | null {
  if (!item.sizeLabel) return null;
  return `${item.sizeLabel} · Pack of ${linePackSize(item)}`;
}

/** True when any row would block checkout. */
export function hasInvalidItems(rows: readonly CartRow[]): boolean {
  return rows.some(isRowInvalid);
}

/** Only a fully valid row contributes to a total. */
export function isRowCountable(row: CartRow): boolean {
  return Boolean(
    row.currentActive &&
      row.listingActive &&
      row.currentPricePaise === row.pricePaiseSnapshot &&
      !isRowSizeGone(row) &&
      !isRowPackChanged(row)
  );
}

/** The sum, in paise, of the countable rows. */
export function sumRowsPaise(rows: readonly CartRow[]): number {
  return rows.reduce((acc, row) => (isRowCountable(row) ? acc + row.pricePaiseSnapshot * row.qty : acc), 0);
}

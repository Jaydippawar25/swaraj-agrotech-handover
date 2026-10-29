/**
 * M6.2 CR-2 — the catalogue page's view rules, as pure functions (UX spec
 * §2.3, approved with changes 1 and 2). No React, no Firebase, so
 * `tests/m62.catalogue-view.test.ts` pins them directly.
 *
 * - search: name or category, case-insensitive substring;
 * - categories: grouped trimmed and case-insensitively, the first spelling seen
 *   is shown, sorted alphabetically;
 * - five sorts, every one tie-broken by name (then id, so the order is total);
 * - rows: Best sellers, Most reordered, New arrivals — up to 10 each, shown
 *   only when 3 or more products qualify;
 * - badges: only with their row (and its top 10), at most two, in priority
 *   order, and never a row's own badge on the cards in that row.
 *
 * M6.4 E3b (plan §2.3, Q24): a product's price is its sizes'; the cards show
 * "from {lowest size price}" and the price sorts use `fromPricePaise`. The
 * caller's listing carries its offers (one per size) instead of one quantity.
 */

import type { ListingOffer, ProductSize } from "@/lib/types";

export interface CatalogueProduct {
  id: string;
  name: string;
  category: string;
  /** The lowest size price; null when the product has no valid size (not sellable). */
  fromPricePaise: number | null;
  /** The product's sizes, in display order (the seller's offers dialog lists them). */
  sizes: ProductSize[];
  /** Null when unreadable. */
  createdAtMillis: number | null;
  imageUrl: string;
}

export interface ProductStats {
  unitsSold30d: number;
  repeatBuyers90d: number;
}

export type StatsByProduct = Record<string, ProductStats>;

/** The caller's listing for a product, if any. */
export type ListingState =
  | { kind: "none" }
  | { kind: "listed"; listingId: string; offers: Record<string, ListingOffer> }
  | { kind: "paused"; listingId: string; offers: Record<string, ListingOffer> };

export type SortKey = "best" | "reordered" | "newest" | "price_asc" | "price_desc";
export type RowKey = "best" | "reordered" | "new";
export type BadgeKey = RowKey;

export const SORT_OPTIONS: ReadonlyArray<{ key: SortKey; label: string; needsStats: boolean }> = [
  { key: "best", label: "Best selling", needsStats: true },
  { key: "reordered", label: "Most reordered", needsStats: true },
  { key: "newest", label: "Newest", needsStats: false },
  { key: "price_asc", label: "Price: low to high", needsStats: false },
  { key: "price_desc", label: "Price: high to low", needsStats: false },
];

export const ROW_MIN = 3;
export const ROW_MAX = 10;
export const NEW_WINDOW_DAYS = 30;
/** The catalogue loads at most this many products (UX §2.3.8). */
export const PRODUCT_CAP = 500;
const DAY_MS = 24 * 60 * 60 * 1000;

const NO_STATS: ProductStats = { unitsSold30d: 0, repeatBuyers90d: 0 };
const statsOf = (stats: StatsByProduct | null, id: string) => stats?.[id] ?? NO_STATS;

// ---- search and categories ------------------------------------------------

export function categoryKey(category: string): string {
  return category.trim().toLowerCase();
}

/** Distinct categories, grouped case-insensitively, first spelling shown, alphabetical. */
export function categoryGroups(products: readonly CatalogueProduct[]): Array<{ key: string; label: string }> {
  const groups = new Map<string, string>();
  for (const p of products) {
    const key = categoryKey(p.category);
    if (key && !groups.has(key)) groups.set(key, p.category.trim());
  }
  return [...groups.entries()]
    .map(([key, label]) => ({ key, label }))
    .sort((a, b) => a.label.localeCompare(b.label, "en", { sensitivity: "base" }) || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}

export function matchesSearch(product: CatalogueProduct, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return product.name.toLowerCase().includes(q) || product.category.toLowerCase().includes(q);
}

export interface CatalogueFilters {
  query: string;
  /** A `categoryKey`, or null for All. */
  category: string | null;
  notListedOnly: boolean;
}

export const NO_FILTERS: CatalogueFilters = { query: "", category: null, notListedOnly: false };

export function filterProducts(
  products: readonly CatalogueProduct[],
  filters: CatalogueFilters,
  listingOf: (productId: string) => ListingState
): CatalogueProduct[] {
  return products.filter(
    (p) =>
      matchesSearch(p, filters.query) &&
      (filters.category === null || categoryKey(p.category) === filters.category) &&
      (!filters.notListedOnly || listingOf(p.id).kind === "none")
  );
}

/**
 * Rows show only in the page's default view (UX §2.3.3): no search, category
 * All, "Not listed yet" off, **and the sort equal to the page's default sort**
 * (v0.4.2). Any other sort hides them, so the re-ordered grid sits right under
 * the toolbar; choosing the default sort again brings them back.
 */
export function rowsVisible(filters: CatalogueFilters, sort: SortKey, pageDefaultSort: SortKey): boolean {
  return (
    filters.query.trim() === "" &&
    filters.category === null &&
    !filters.notListedOnly &&
    sort === pageDefaultSort
  );
}

// ---- sorting --------------------------------------------------------------

export function compareByName(a: CatalogueProduct, b: CatalogueProduct): number {
  return a.name.localeCompare(b.name, "en", { sensitivity: "base" }) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

/** Descending on a number, with nulls last. */
function desc(a: number | null, b: number | null): number {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return b - a;
}

/** Ascending on a number, with nulls last. */
function asc(a: number | null, b: number | null): number {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return a - b;
}

export function sortProducts(products: readonly CatalogueProduct[], sort: SortKey, stats: StatsByProduct | null): CatalogueProduct[] {
  const compare = (a: CatalogueProduct, b: CatalogueProduct): number => {
    const sa = statsOf(stats, a.id);
    const sb = statsOf(stats, b.id);
    switch (sort) {
      case "best":
        return sb.unitsSold30d - sa.unitsSold30d || compareByName(a, b);
      case "reordered":
        return sb.repeatBuyers90d - sa.repeatBuyers90d || sb.unitsSold30d - sa.unitsSold30d || compareByName(a, b);
      case "newest":
        return desc(a.createdAtMillis, b.createdAtMillis) || compareByName(a, b);
      case "price_asc":
        return asc(a.fromPricePaise, b.fromPricePaise) || compareByName(a, b);
      case "price_desc":
        return desc(a.fromPricePaise, b.fromPricePaise) || compareByName(a, b);
    }
  };
  return [...products].sort(compare);
}

/** The note shown under "All products" when a stats sort has nothing to rank (UX §7, v0.4.2). */
export const ALL_TIES_NOTE: Record<"best" | "reordered", string> = {
  best: "No sales in the last 30 days yet, so these are in name order.",
  reordered: "No reorders in the last 90 days yet, so these are in name order.",
};

/**
 * The all-ties note to show, or null: only for a stats sort (Best selling,
 * Most reordered), only with stats loaded, and only when every product in the
 * (non-empty) list has 0 for that stat — the sort then falls back to name order.
 */
export function allTiesNote(products: readonly CatalogueProduct[], sort: SortKey, stats: StatsByProduct | null): string | null {
  if ((sort !== "best" && sort !== "reordered") || !stats || products.length === 0) return null;
  const value = (p: CatalogueProduct) => (sort === "best" ? statsOf(stats, p.id).unitsSold30d : statsOf(stats, p.id).repeatBuyers90d);
  return products.every((p) => value(p) === 0) ? ALL_TIES_NOTE[sort] : null;
}

/** Best selling when stats are available, otherwise Newest (UX §2.3.3). */
export function defaultSort(statsAvailable: boolean): SortKey {
  return statsAvailable ? "best" : "newest";
}

// ---- recommendation rows --------------------------------------------------

export interface RecommendationRow {
  key: RowKey;
  products: CatalogueProduct[];
}

/**
 * The rows to show, in page order, each with up to 10 products and only when
 * 3 or more qualify. Without stats (null), only New arrivals can show.
 */
export function recommendationRows(
  products: readonly CatalogueProduct[],
  stats: StatsByProduct | null,
  nowMillis: number
): RecommendationRow[] {
  const candidates: RecommendationRow[] = [];
  if (stats) {
    candidates.push({
      key: "best",
      products: sortProducts(products.filter((p) => statsOf(stats, p.id).unitsSold30d >= 1), "best", stats),
    });
    candidates.push({
      key: "reordered",
      products: sortProducts(products.filter((p) => statsOf(stats, p.id).repeatBuyers90d >= 1), "reordered", stats),
    });
  }
  const newFrom = nowMillis - NEW_WINDOW_DAYS * DAY_MS;
  candidates.push({
    key: "new",
    products: sortProducts(products.filter((p) => p.createdAtMillis !== null && p.createdAtMillis >= newFrom), "newest", stats),
  });
  return candidates
    .filter((row) => row.products.length >= ROW_MIN)
    .map((row) => ({ key: row.key, products: row.products.slice(0, ROW_MAX) }));
}

// ---- badges ---------------------------------------------------------------

const BADGE_PRIORITY: readonly BadgeKey[] = ["best", "reordered", "new"];
export const MAX_BADGES = 2;

/**
 * A product's badges: one per shown row whose top 10 holds it, in priority
 * order, without `context`'s own badge when the card sits in that row, and at
 * most two (approval change 2).
 */
export function badgesFor(productId: string, rows: readonly RecommendationRow[], context: RowKey | "grid"): BadgeKey[] {
  return BADGE_PRIORITY.filter(
    (key) => key !== context && rows.some((row) => row.key === key && row.products.some((p) => p.id === productId))
  ).slice(0, MAX_BADGES);
}

// ---- the caller's offers ----------------------------------------------------

/**
 * How many of the product's sizes the caller has on sale: active offers of a
 * size the product still has, with at least one pack (M6.4 E3b).
 */
export function sizesOnSale(product: Pick<CatalogueProduct, "sizes">, offers: Record<string, ListingOffer>): number {
  return product.sizes.filter((size) => {
    const offer = Object.hasOwn(offers, size.id) ? offers[size.id] : null;
    return Boolean(offer && offer.active !== false && offer.availablePacks > 0);
  }).length;
}

// ---- quantity input -------------------------------------------------------

/** A whole number 0 or more, typed as text (UX §2.3.7); null otherwise. */
export function parseQuantity(text: string): number | null {
  const trimmed = text.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const value = Number(trimmed);
  return Number.isSafeInteger(value) ? value : null;
}

/** "{n} h ago" for the freshness line; under an hour is "just now". */
export function freshnessLabel(computedAtMillis: number, nowMillis: number): string {
  const hours = Math.floor((nowMillis - computedAtMillis) / (60 * 60 * 1000));
  return hours < 1 ? "updated just now" : `updated ${hours} h ago`;
}

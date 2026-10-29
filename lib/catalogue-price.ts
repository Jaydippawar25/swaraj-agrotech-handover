/**
 * Catalogue prices in integer paise (M5.2 P6, plan §4.3).
 *
 * Pure: no Firebase, no React, no imports. Every reader of a product's price —
 * the server at `checkout/init` and every screen — goes through
 * `productPricePaise`, so they all see the same integer.
 *
 * P6 step 3 (B7): `pricePaise` is the only price. The legacy rupee float
 * `price`, and the rounding fallback that read it during the transition, are
 * gone; no float multiplication remains (SI-13). A product without a valid
 * `pricePaise` has no price, and every caller treats that as unsellable.
 *
 * `lib/money.ts` is protected and is not changed; `formatCataloguePaise` is the
 * catalogue's own display rule.
 */

/** A product's `pricePaise` when that is an integer ≥ 0, otherwise `null` (no valid price). */
export function productPricePaise(p: { pricePaise?: unknown }): number | null {
  if (Number.isInteger(p.pricePaise) && (p.pricePaise as number) >= 0) {
    return p.pricePaise as number;
  }
  return null;
}

/**
 * Formats catalogue paise as rupees: no decimals for a whole-rupee price
 * ("₹3,000"), exactly two otherwise ("₹10.10", never "₹10.1").
 */
export function formatCataloguePaise(paise: number): string {
  const digits = paise % 100 === 0 ? 0 : 2;
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(paise / 100);
}

/**
 * `formatCataloguePaise(productPricePaise(p))` for display sites, with
 * `fallback` when the product has no valid price.
 */
export function formatProductPrice(
  p: { pricePaise?: unknown },
  fallback = "—"
): string {
  const paise = productPricePaise(p);
  return paise === null ? fallback : formatCataloguePaise(paise);
}

/**
 * M6.4 E3a (plan §2.3, Q24): "from ₹540", the lowest size price the server
 * derived (`fromPricePaise`), with `fallback` when there is none. A product's
 * price is now per size; `productPricePaise` stays only for the sizes
 * migration and its tests.
 */
export function formatFromPrice(p: { fromPricePaise?: unknown }, fallback = "—"): string {
  const paise = p.fromPricePaise;
  return Number.isInteger(paise) && (paise as number) >= 0 ? `from ${formatCataloguePaise(paise as number)}` : fallback;
}

/**
 * M6.4 E3b (UX §2.4, Q24): a product card's price line from its sizes. One
 * valid size → its price ("₹45"); several → "from ₹45" (the lowest); none →
 * `fallback` ("Price unavailable"). A size price is valid when it is a whole
 * number of paise above 0.
 */
export function formatSizesPrice(p: { sizes?: unknown }, fallback = "Price unavailable"): string {
  const prices = (Array.isArray(p.sizes) ? p.sizes : [])
    .map((s) => (s as { pricePaise?: unknown } | null)?.pricePaise)
    .filter((v): v is number => Number.isInteger(v) && (v as number) > 0);
  if (prices.length === 0) return fallback;
  const lowest = formatCataloguePaise(Math.min(...prices));
  return prices.length === 1 ? lowest : `from ${lowest}`;
}

/**
 * Paise → the rupee text an input field shows, built from the integer with no
 * float division: 1055 → "10.55", 1000 → "10", 1010 → "10.10".
 * Anything that is not an integer ≥ 0 gives "".
 */
export function paiseToRupeesInput(paise: number): string {
  if (!Number.isInteger(paise) || paise < 0) return "";
  const rupees = Math.floor(paise / 100);
  const fraction = paise % 100;
  return fraction === 0 ? String(rupees) : `${rupees}.${String(fraction).padStart(2, "0")}`;
}

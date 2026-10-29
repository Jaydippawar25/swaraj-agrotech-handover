/**
 * M6.4 E2 — GST in basis points (plan §2.2, decision 8, SI-29).
 *
 * Pure: no Firebase, no React. A product's GST rate is an integer number of
 * basis points, 0–10000 (18% = 1800), parsed from the typed **string** (never
 * through a float), and the commission base of an order line is the amount
 * without that percentage, floored, computed in BigInt:
 *   ₹1,000 at 18% → 100000 × (10000 − 1800) / 10000 = 82000 paise (₹820).
 * v0.7.0 (SI-29 amended): the amount is the line's **base price** (what the
 * company pays, GST included), not its selling price
 * (`lib/catalogue/base-prices.ts`).
 */

export const MAX_GST_BP = 10000;

/** The product form's quick picks (UX §2.2; v0.7.0 adds 12%): 0%, 5%, 12%, 18%, 40%. */
export const GST_QUICK_PICKS_BP: readonly number[] = [0, 500, 1200, 1800, 4000];

/** At most two decimals, no sign, no exponent, no separators. */
const PERCENT = /^\d+(\.\d{1,2})?$/;
const TOO_MANY_DECIMALS = /^\d+\.\d{3,}$/;

export const GST_ERRORS = {
  range: "Enter a rate from 0 to 100.",
  decimals: "Use at most 2 decimal places.",
} as const;

export type GstParseResult = { ok: true; gstBp: number } | { ok: false; error: string };

/**
 * A typed rate → basis points: "18" → 1800, "12.5" → 1250, "0.25" → 25.
 * More than 2 decimals → "Use at most 2 decimal places."; anything else that
 * isn't a plain number from 0 to 100 ("-1", "1e1", "100.01", "") → "Enter a
 * rate from 0 to 100."
 */
export function percentToGstBp(input: string): GstParseResult {
  const trimmed = typeof input === "string" ? input.trim() : "";
  if (TOO_MANY_DECIMALS.test(trimmed)) return { ok: false, error: GST_ERRORS.decimals };
  if (!PERCENT.test(trimmed)) return { ok: false, error: GST_ERRORS.range };
  const [whole, fraction = ""] = trimmed.split(".");
  if (whole.length > 3) return { ok: false, error: GST_ERRORS.range };
  const gstBp = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  if (gstBp > MAX_GST_BP) return { ok: false, error: GST_ERRORS.range };
  return { ok: true, gstBp };
}

/** Whether `value` is a stored GST rate: an integer from 0 to 10000. */
export function isValidGstBp(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) >= 0 && (value as number) <= MAX_GST_BP;
}

/** Basis points → the rate as typed: 1800 → "18", 1250 → "12.5", 25 → "0.25". */
export function gstBpToPercent(gstBp: number): string {
  if (!isValidGstBp(gstBp)) return "";
  const whole = Math.floor(gstBp / 100);
  const fraction = gstBp % 100;
  if (fraction === 0) return String(whole);
  return `${whole}.${String(fraction).padStart(2, "0").replace(/0$/, "")}`;
}

/** A product's `gstBp` when it is valid, otherwise `null` (the product isn't sellable). */
export function productGstBp(p: { gstBp?: unknown } | null | undefined): number | null {
  return isValidGstBp(p?.gstBp) ? (p!.gstBp as number) : null;
}

/**
 * The commission base of one line: `floor(lineTotalPaise × (10000 − gstBp) / 10000)`,
 * in BigInt so the product never loses precision. Throws on a line total that
 * isn't a safe integer ≥ 0 or an invalid rate (fail closed).
 */
export function commissionBasePaise(lineTotalPaise: number, gstBp: number): number {
  if (!Number.isSafeInteger(lineTotalPaise) || lineTotalPaise < 0) {
    throw new Error(`Invalid line total: ${lineTotalPaise}`);
  }
  if (!isValidGstBp(gstBp)) throw new Error(`Invalid GST rate: ${gstBp}`);
  const base = (BigInt(lineTotalPaise) * BigInt(MAX_GST_BP - gstBp)) / BigInt(MAX_GST_BP);
  const result = Number(base);
  if (!Number.isSafeInteger(result)) throw new Error("Commission base is not a safe integer");
  return result;
}

/**
 * The product form's GST helper (v0.7.0, owner copy fix 2026-10-28): the
 * superadmin sees both prices, an admin only the selling price.
 */
export function gstHelperText(withBase: boolean): string {
  return withBase ? "Included in both prices." : "Included in the price.";
}

/** The "Incl. {gst}% GST" meta line (UX §2.5, Q26), or null for 0% or an unknown rate. */
export function gstMetaLine(gstBp: unknown): string | null {
  return isValidGstBp(gstBp) && gstBp > 0 ? `Incl. ${gstBpToPercent(gstBp)}% GST` : null;
}

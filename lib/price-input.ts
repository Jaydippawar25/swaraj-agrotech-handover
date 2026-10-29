/**
 * Price input parsing for the admin catalogue form (M5.1c §4.13).
 *
 * Pure and UI-only. It exists because the form accepted `parseFloat("10.555")`
 * and stored `10.555` rupees, which is not a representable amount: the money
 * boundary is paise, and `10.555` silently becomes 1055.5 paise downstream.
 *
 * This guards the *input*. It does not change the stored shape: `price` is still
 * rupees, and the paise migration is M5.2 (P6). `lib/money.ts` is protected and
 * is not touched here.
 */

/** At most two decimals, no sign, no exponent, no separators. */
const RUPEES = /^\d+(\.\d{1,2})?$/;

export type PriceParseResult =
  | { ok: true; rupees: number }
  | { ok: false; error: string };

/**
 * Parses a price typed into a form field.
 *
 * Deliberately stricter than `Number()`: it rejects `"1e3"`, `"1,000"`, `".5"`,
 * `"10."` and `"-1"`, all of which `parseFloat` would either accept or silently
 * truncate. Surrounding whitespace is trimmed, since it comes free with a paste.
 */
export function parseRupeePrice(input: string): PriceParseResult {
  const trimmed = input.trim();

  if (trimmed.length === 0) {
    return { ok: false, error: "Enter a price." };
  }

  if (!RUPEES.test(trimmed)) {
    return { ok: false, error: "Enter a price with at most 2 decimals." };
  }

  return { ok: true, rupees: Number(trimmed) };
}

export type PaiseParseResult =
  | { ok: true; paise: number }
  | { ok: false; error: string };

/**
 * M5.2 P6: the same rules and messages as `parseRupeePrice`, but the result is
 * integer paise computed from the **string** — the integer part × 100 plus the
 * fraction padded to two digits — so no float multiplication is involved and
 * `"10.10"` is exactly 1010.
 */
export function rupeesToPaiseExact(input: string): PaiseParseResult {
  const parsed = parseRupeePrice(input);
  if (!parsed.ok) return parsed;

  const [whole, fraction = ""] = input.trim().split(".");
  const paise = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));

  // Beyond 2^53 the integer itself is no longer exact.
  if (!Number.isSafeInteger(paise)) {
    return { ok: false, error: "Enter a smaller price." };
  }
  return { ok: true, paise };
}

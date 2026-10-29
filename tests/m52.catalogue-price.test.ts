import { describe, it, expect } from 'vitest';
import {
  formatCataloguePaise,
  formatProductPrice,
  paiseToRupeesInput,
  productPricePaise,
} from '../lib/catalogue-price';
import { parseRupeePrice, rupeesToPaiseExact } from '../lib/price-input';

/**
 * M5.2 B2 — P6 step 1 (plan §4.3): catalogue prices in integer paise.
 *
 * `productPricePaise` is the single read path for a product's price, and the
 * only place the legacy rupee float is multiplied (it rounds). F7 was three
 * client sites computing `price * 100` without rounding.
 */

/**
 * A document as Firestore hands it back: it may still carry the legacy `price`
 * field. Typed loosely on purpose, because step 3 no longer reads it (B7).
 */
const doc = (data: Record<string, unknown>): { pricePaise?: unknown } => data;

describe('productPricePaise', () => {
  // Rewritten in B7 under the approved exception (ii): P6 step 3 removed the
  // legacy `price` fallback, so these cases now pin that it is gone.
  it('an integer pricePaise is the price, and a stray legacy price is ignored', () => {
    expect(productPricePaise({ pricePaise: 1010 })).toBe(1010);
    expect(productPricePaise({ pricePaise: 0 })).toBe(0);
    expect(productPricePaise(doc({ pricePaise: 1010, price: 99 }))).toBe(1010);
  });

  it('a legacy price-only product has no price: the fallback is gone', () => {
    expect(productPricePaise(doc({ price: 10.1 }))).toBeNull();
    expect(productPricePaise(doc({ price: 19.99 }))).toBeNull();
    expect(productPricePaise(doc({ price: 0.07 }))).toBeNull();
    expect(productPricePaise(doc({ price: 3000 }))).toBeNull();
  });

  it('an invalid pricePaise is no price, whatever the legacy price says', () => {
    expect(productPricePaise(doc({ pricePaise: 1010.5, price: 10.1 }))).toBeNull();
    expect(productPricePaise(doc({ pricePaise: -1, price: 10.1 }))).toBeNull();
    expect(productPricePaise(doc({ pricePaise: '1010', price: 10.1 }))).toBeNull();
  });

  it('returns null when there is no valid pricePaise at all', () => {
    expect(productPricePaise({})).toBeNull();
    expect(productPricePaise({ pricePaise: Number.NaN })).toBeNull();
    expect(productPricePaise({ pricePaise: Number.POSITIVE_INFINITY })).toBeNull();
    expect(productPricePaise({ pricePaise: null })).toBeNull();
    expect(productPricePaise({ pricePaise: 10.5 })).toBeNull();
  });
});

describe('formatCataloguePaise', () => {
  it('shows no decimals for a whole-rupee price', () => {
    expect(formatCataloguePaise(300000)).toBe('₹3,000');
    expect(formatCataloguePaise(0)).toBe('₹0');
  });

  it('shows exactly two decimals otherwise', () => {
    expect(formatCataloguePaise(1010)).toBe('₹10.10');
    expect(formatCataloguePaise(1999)).toBe('₹19.99');
    expect(formatCataloguePaise(7)).toBe('₹0.07');
  });

  it('formatProductPrice composes the two, with a fallback for no price', () => {
    expect(formatProductPrice({ pricePaise: 1010 })).toBe('₹10.10');
    expect(formatProductPrice({ pricePaise: 300000 })).toBe('₹3,000');
    expect(formatProductPrice(doc({ price: 3000 }))).toBe('—');
    expect(formatProductPrice({})).toBe('—');
    expect(formatProductPrice({}, '-')).toBe('-');
  });
});

describe('paiseToRupeesInput', () => {
  it('builds the text from the integer', () => {
    expect(paiseToRupeesInput(1055)).toBe('10.55');
    expect(paiseToRupeesInput(1000)).toBe('10');
    expect(paiseToRupeesInput(1010)).toBe('10.10');
    expect(paiseToRupeesInput(7)).toBe('0.07');
    expect(paiseToRupeesInput(0)).toBe('0');
  });

  it('round-trips through rupeesToPaiseExact', () => {
    for (const paise of [0, 7, 10, 99, 100, 1010, 1055, 1999, 300000, 123456789]) {
      const parsed = rupeesToPaiseExact(paiseToRupeesInput(paise));
      expect(parsed).toEqual({ ok: true, paise });
    }
  });

  it('gives "" for anything that is not an integer >= 0', () => {
    expect(paiseToRupeesInput(10.5)).toBe('');
    expect(paiseToRupeesInput(-1)).toBe('');
  });
});

describe('rupeesToPaiseExact', () => {
  it.each([
    ['10.10', 1010],
    ['10.1', 1010],
    ['0.07', 7],
    ['19.99', 1999],
    ['1234567.89', 123456789],
    ['10', 1000],
    ['  10.55 ', 1055],
    ['0', 0],
  ])('%s → %i paise, with no float error', (input, paise) => {
    expect(rupeesToPaiseExact(input)).toEqual({ ok: true, paise });
  });

  it.each(['', '   ', 'abc', '10.555', '1e3', '1,000', '.5', '10.', '-1', '+1'])(
    'rejects %j with exactly parseRupeePrice’s message',
    (input) => {
      const exact = rupeesToPaiseExact(input);
      const legacy = parseRupeePrice(input);
      expect(exact.ok).toBe(false);
      expect(legacy.ok).toBe(false);
      if (!exact.ok && !legacy.ok) expect(exact.error).toBe(legacy.error);
    }
  );

  it('refuses an amount too large to be an exact integer', () => {
    expect(rupeesToPaiseExact('999999999999999999')).toEqual({ ok: false, error: 'Enter a smaller price.' });
  });
});

describe('F7 regression — the old client `price * 100` versus pricePaise', () => {
  // The float the old sites multiplied, and the paise the server charges. After
  // step 3 the amount comes only from the stored integer; a float is never read.
  it.each([
    [19.99, 1999],
    [0.07, 7],
    [1.1, 110],
    [4.35, 435],
    [1234567.89, 123456789],
  ])('price %d: the old product is not %i; the stored pricePaise is', (price, paise) => {
    expect(price * 100).not.toBe(paise);
    expect(Number.isInteger(price * 100)).toBe(false);
    expect(productPricePaise({ pricePaise: paise })).toBe(paise);
    expect(productPricePaise(doc({ price }))).toBeNull();
  });

  it('10.1 happens to multiply exactly in IEEE-754 (a control)', () => {
    expect(10.1 * 100).toBe(1010);
    expect(productPricePaise({ pricePaise: 1010 })).toBe(1010);
  });
});

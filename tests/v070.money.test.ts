import { describe, it, expect } from 'vitest';
import {
  BASE_PRICE_ERRORS,
  MAX_BASE_PRICE_PAISE,
  basePriceError,
  findBasePrice,
  isSellableBase,
  isSizeReady,
  isValidBasePrice,
  lineCommissionBasePaise,
  notOnSaleYetError,
  storedBasePrices,
  waitingForBasePriceText,
  withReady,
} from '../lib/catalogue/base-prices';
import { GST_QUICK_PICKS_BP, gstBpToPercent, gstHelperText, percentToGstBp } from '../lib/gst';
import { calculateCommissionDistribution, calculateCommissionPool } from '../lib/commission-engine';
import { parseSizesInput, SIZE_ERRORS } from '../lib/catalogue/sizes';
import { checkSizeRow, rowsFromSizes, sizesToSave, type SizeRow } from '../lib/catalogue/sizes-form';
import { unitOptions, type PickerListing } from '../lib/catalogue/unit-picker';
import { offerRowText, offerRows, offersToSave } from '../lib/catalogue/offers-form';
import type { ProductSize } from '../lib/types';

/**
 * v0.7.0 — a base price per size; commission on the base price minus GST
 * (owner approval 2026-10-28; SI-29 amended, SI-35). Pure: the money rule, the
 * base-price helpers, the 12% quick pick, and the screens' rules (the admin
 * form, the buyer's picker, the seller's offers dialog).
 */

/** The 5-level split the commission tests use (`settings/commission`). */
const DISTRIBUTIONS = { length1: [100], length2: [60, 40], length3: [50, 30, 20], length4: [40, 30, 20, 10], length5: [40, 25, 15, 12, 8] };
const CHAIN = ['seller', 'up1', 'up2', 'up3', 'up4'];

/** The engine, unchanged: the pool from a base, then the split for a chain of `n`. */
const payout = (basePaise: number, overallPercentage: number, n: number) => {
  const pool = calculateCommissionPool(basePaise, overallPercentage);
  const key = `length${n}` as keyof typeof DISTRIBUTIONS;
  return { pool, shares: calculateCommissionDistribution(pool, CHAIN.slice(0, n), DISTRIBUTIONS[key]).map((d) => d.amountPaise) };
};

describe('the money: commission on the base price minus GST (owner option a)', () => {
  it('₹1,200 base at 18% → line base 98400 paise (₹984)', () => {
    expect(lineCommissionBasePaise(120000, 1, 1, 1800)).toBe(98400);
  });

  it('at an overall 20%: the pool is 19680 (₹196.80), split by the existing distributions, never more than the pool', () => {
    const base = lineCommissionBasePaise(120000, 1, 1, 1800);
    for (const n of [1, 2, 3, 4, 5]) {
      const { pool, shares } = payout(base, 20, n);
      expect(pool).toBe(19680);
      expect(shares.reduce((a, b) => a + b, 0)).toBe(19680);
    }
    // 5 levels, 40/25/15/12/8: 7872, 4920, 2952, 2361, 1574 floored; the 1 paisa left goes to the seller.
    expect(payout(base, 20, 5).shares).toEqual([7873, 4920, 2952, 2361, 1574]);
    expect(payout(base, 20, 2).shares).toEqual([11808, 7872]);
  });

  it('a pack of 6 × 2 packs: the base price × 6 × 2, minus GST', () => {
    // ₹45 base × 6 × 2 = ₹540 at 18% → ₹442.80
    expect(lineCommissionBasePaise(4500, 6, 2, 1800)).toBe(44280);
    expect(lineCommissionBasePaise(4500, 6, 2, 1800)).toBe(lineCommissionBasePaise(4500 * 12, 1, 1, 1800));
  });

  it('0% GST: the line base is the base price itself', () => {
    expect(lineCommissionBasePaise(120000, 1, 1, 0)).toBe(120000);
    expect(lineCommissionBasePaise(1011, 3, 7, 0)).toBe(1011 * 21);
  });

  it('odd paise are floored, never rounded up', () => {
    expect(lineCommissionBasePaise(101, 1, 1, 1800)).toBe(82); // 82.82
    expect(lineCommissionBasePaise(1, 1, 1, 500)).toBe(0); // 0.95
    expect(lineCommissionBasePaise(1010, 1, 1, 1250)).toBe(883); // 883.75
    expect(lineCommissionBasePaise(333, 3, 1, 1200)).toBe(879); // 999 × 0.88 = 879.12
    expect(payout(879, 20, 1).pool).toBe(175); // 175.8 floored
  });

  it('the largest line by the caps stays exact (BigInt)', () => {
    expect(lineCommissionBasePaise(MAX_BASE_PRICE_PAISE, 100, 999, 1800)).toBe(819_180_000_000);
  });

  it('throws on anything outside the caps (fail closed)', () => {
    expect(() => lineCommissionBasePaise(0, 1, 1, 0)).toThrow();
    expect(() => lineCommissionBasePaise(MAX_BASE_PRICE_PAISE + 1, 1, 1, 0)).toThrow();
    expect(() => lineCommissionBasePaise(10.5, 1, 1, 0)).toThrow();
    expect(() => lineCommissionBasePaise(100, 0, 1, 0)).toThrow();
    expect(() => lineCommissionBasePaise(100, 101, 1, 0)).toThrow();
    expect(() => lineCommissionBasePaise(100, 1, 1000, 0)).toThrow();
    expect(() => lineCommissionBasePaise(100, 1, 1, 10001)).toThrow();
  });

  it('the selling price has no part: the line base takes only the base price, pack, packs and GST', () => {
    // Two products with the same base (₹1,200) and selling prices ₹2,360 and ₹1,500 pay the same.
    expect(lineCommissionBasePaise.length).toBe(4);
    const a = lineCommissionBasePaise(120000, 1, 1, 1800);
    const b = lineCommissionBasePaise(120000, 1, 1, 1800);
    expect(payout(a, 20, 5)).toEqual(payout(b, 20, 5));
  });
});

describe('base prices: the stored value and its checks', () => {
  it('whole paise from ₹0.01 to ₹1,00,000', () => {
    expect(isValidBasePrice(1)).toBe(true);
    expect(isValidBasePrice(10_000_000)).toBe(true);
    for (const v of [0, -1, 10_000_001, 1.5, '100', null, undefined, NaN]) expect(isValidBasePrice(v)).toBe(false);
  });

  it('never above the size\'s selling price', () => {
    expect(basePriceError(120000, 236000)).toBeNull();
    expect(basePriceError(236000, 236000)).toBeNull();
    expect(basePriceError(236001, 236000)).toBe(BASE_PRICE_ERRORS.aboveSelling);
    expect(basePriceError(0, 236000)).toBe(BASE_PRICE_ERRORS.range);
    expect(basePriceError(12.5, 236000)).toBe(BASE_PRICE_ERRORS.range);
    expect(isSellableBase(null, 100)).toBe(false);
    expect(isSellableBase(100, 100)).toBe(true);
    expect(isSellableBase(101, 100)).toBe(false);
  });

  it('the stored map: only own keys with a valid value count', () => {
    const costs = { sizes: { a: 100, b: 0, c: '5', d: 2.5, e: 10_000_001 } };
    expect(storedBasePrices(costs)).toEqual({ a: 100 });
    expect(findBasePrice(costs, 'a')).toBe(100);
    expect(findBasePrice(costs, 'b')).toBeNull();
    expect(findBasePrice(costs, 'toString')).toBeNull();
    expect(findBasePrice(costs, '__proto__')).toBeNull();
    expect(findBasePrice(undefined, 'a')).toBeNull();
    expect(findBasePrice({ sizes: [100] }, '0')).toBeNull();
    expect(findBasePrice({ sizes: null }, 'a')).toBeNull();
  });

  it('withReady sets each size\'s ready from the base prices, never the value', () => {
    const sizes = [
      { id: 'a', pricePaise: 236000 },
      { id: 'b', pricePaise: 500 },
      { id: 'c', pricePaise: 500 },
    ];
    const out = withReady(sizes, { a: 120000, c: 501 });
    expect(out).toEqual([
      { id: 'a', pricePaise: 236000, ready: true },
      { id: 'b', pricePaise: 500, ready: false },
      { id: 'c', pricePaise: 500, ready: false },
    ]);
    expect(JSON.stringify(out)).not.toContain('120000');
  });

  it('ready is only the exact true; the table counts the rest', () => {
    expect(isSizeReady({ ready: true })).toBe(true);
    for (const r of [false, 'true', 1, undefined]) expect(isSizeReady({ ready: r })).toBe(false);
    expect(waitingForBasePriceText([{ ready: true }, { ready: false }, {}])).toBe('2 waiting for a base price');
    expect(waitingForBasePriceText([{ ready: true }])).toBeNull();
    expect(waitingForBasePriceText(undefined)).toBeNull();
  });

  it('checkout\'s refusal: "{product} isn\'t on sale yet."', () => {
    expect(notOnSaleYetError('Neem oil')).toBe("Neem oil isn't on sale yet.");
  });

  it('the product body: a size may carry a base price, checked against its selling price', () => {
    expect(parseSizesInput([{ amount: 100, unit: 'ml', pricePaise: 236000, basePricePaise: 120000 }])).toEqual({
      ok: true,
      value: [{ amount: 100, unit: 'ml', pricePaise: 236000, basePricePaise: 120000 }],
    });
    expect(parseSizesInput([{ amount: 100, unit: 'ml', pricePaise: 236000 }])).toEqual({
      ok: true,
      value: [{ amount: 100, unit: 'ml', pricePaise: 236000 }],
    });
    expect(parseSizesInput([{ amount: 100, unit: 'ml', pricePaise: 100, basePricePaise: 101 }])).toEqual({ ok: false, error: BASE_PRICE_ERRORS.aboveSelling, index: 0 });
    expect(parseSizesInput([{ amount: 100, unit: 'ml', pricePaise: 100, basePricePaise: 0 }])).toEqual({ ok: false, error: BASE_PRICE_ERRORS.range, index: 0 });
    expect(parseSizesInput([{ amount: 100, unit: 'ml', pricePaise: 100, basePricePaise: 1.5 }])).toEqual({ ok: false, error: BASE_PRICE_ERRORS.range, index: 0 });
    // `ready` is the server's; a client can't send it.
    expect(parseSizesInput([{ amount: 100, unit: 'ml', pricePaise: 100, ready: true }])).toEqual({ ok: false, error: SIZE_ERRORS.shape, index: 0 });
  });
});

describe('the 12% GST quick pick', () => {
  it('the quick picks are 0, 5, 12, 18 and 40%', () => {
    expect(GST_QUICK_PICKS_BP).toEqual([0, 500, 1200, 1800, 4000]);
    expect(GST_QUICK_PICKS_BP.map(gstBpToPercent)).toEqual(['0', '5', '12', '18', '40']);
    expect(percentToGstBp('12')).toEqual({ ok: true, gstBp: 1200 });
  });

  it('the GST helper: "Included in both prices." for the superadmin, "Included in the price." for an admin', () => {
    expect(gstHelperText(true)).toBe('Included in both prices.');
    expect(gstHelperText(false)).toBe('Included in the price.');
  });
});

describe('the admin form: base prices for the superadmin only', () => {
  const row = (over: Partial<SizeRow>): SizeRow => ({ key: 'k', amountText: '100', unit: 'ml', priceText: '2360', ...over });

  it('an admin\'s rows have no base price and send none', () => {
    const r = row({});
    expect(checkSizeRow(r)).toMatchObject({ basePricePaise: null, baseError: null });
    expect(sizesToSave([r])).toEqual({ ok: true, sizes: [{ amount: 100, unit: 'ml', pricePaise: 236000 }] });
    // Even a typed base is never sent without withBase.
    expect(sizesToSave([row({ baseText: '1200' })])).toEqual({ ok: true, sizes: [{ amount: 100, unit: 'ml', pricePaise: 236000 }] });
    expect(rowsFromSizes([{ id: 'standard', amount: null, unit: null, label: 'Standard', pricePaise: 100 }])[0]).not.toHaveProperty('baseText');
  });

  it('the superadmin\'s rows: base ₹1,200 and selling ₹2,360 are sent together', () => {
    expect(sizesToSave([row({ baseText: '1200' })], true)).toEqual({
      ok: true,
      sizes: [{ amount: 100, unit: 'ml', pricePaise: 236000, basePricePaise: 120000 }],
    });
  });

  it('the superadmin\'s errors: missing, out of range, too many decimals, above the selling price', () => {
    expect(sizesToSave([row({ baseText: '' })], true)).toEqual({ ok: false, error: 'Add a base price.' });
    expect(sizesToSave([row({ baseText: '0' })], true)).toEqual({ ok: false, error: 'Enter a base price from ₹0.01 to ₹1,00,000.' });
    expect(sizesToSave([row({ baseText: '100000.01', priceText: '100000' })], true)).toEqual({ ok: false, error: 'Enter a base price from ₹0.01 to ₹1,00,000.' });
    expect(sizesToSave([row({ baseText: '12.345' })], true)).toEqual({ ok: false, error: 'Use at most 2 decimals.' });
    expect(sizesToSave([row({ baseText: '2360.01' })], true)).toEqual({ ok: false, error: "Base price can't be more than the selling price." });
    expect(sizesToSave([row({ baseText: '2360' })], true)).toMatchObject({ ok: true });
  });

  it('rows from saved sizes and the superadmin\'s base prices', () => {
    const sizes: ProductSize[] = [
      { id: 'sz_ml100aa', amount: 100, unit: 'ml', label: '100 ml', pricePaise: 236000, ready: true },
      { id: 'sz_l1aaaaa', amount: 1, unit: 'l', label: '1 l', pricePaise: 40000, ready: false },
    ];
    expect(rowsFromSizes(sizes, { sz_ml100aa: 120000 }).map((r) => [r.id, r.priceText, r.baseText])).toEqual([
      ['sz_ml100aa', '2360', '1200'],
      ['sz_l1aaaaa', '400', ''],
    ]);
  });
});

describe('a size that isn\'t ready can\'t be bought or offered', () => {
  const SIZES: ProductSize[] = [
    { id: 'sz_ml100aa', amount: 100, unit: 'ml', label: '100 ml', pricePaise: 4500, ready: true },
    { id: 'sz_l1aaaaa', amount: 1, unit: 'l', label: '1 l', pricePaise: 40000, ready: false },
    { id: 'standard', amount: null, unit: null, label: 'Standard', pricePaise: 1010 },
  ];
  const listing: PickerListing = {
    id: 'neem_s1', sellerId: 's1', sellerName: 'S1', sponsorId: null, active: true,
    offers: {
      sz_ml100aa: { packSize: 6, availablePacks: 10, active: true },
      sz_l1aaaaa: { packSize: 1, availablePacks: 10, active: true },
      standard: { packSize: 1, availablePacks: 10, active: true },
    },
  };

  it('the buyer\'s Select unit shows only ready sizes', () => {
    expect(unitOptions(SIZES, [listing], 'me').map((o) => o.key)).toEqual(['sz_ml100aa:6']);
  });

  it('the seller\'s dialog shows them, disabled, as "{label} · Not on sale yet"', () => {
    const rows = offerRows(SIZES, null);
    expect(rows.map((r) => [r.sizeId, r.ready])).toEqual([
      ['sz_ml100aa', true],
      ['sz_l1aaaaa', false],
      ['standard', false],
    ]);
    expect(offerRowText(rows[0], '₹45')).toBe('100 ml · ₹45 each');
    expect(offerRowText(rows[1], '₹400')).toBe('1 l · Not on sale yet');
    expect(offerRowText(rows[2], '₹10.10')).toBe('Standard · Not on sale yet');
  });

  it('an offer the seller already has on a size that isn\'t ready is kept as it was', () => {
    const rows = offerRows(SIZES, { sz_ml100aa: { packSize: 6, availablePacks: 10, active: true }, sz_l1aaaaa: { packSize: 2, availablePacks: 3, active: true } });
    expect(offersToSave(rows)).toEqual({
      ok: true,
      offers: [
        { sizeId: 'sz_ml100aa', packSize: 6, availablePacks: 10, active: true },
        { sizeId: 'sz_l1aaaaa', packSize: 2, availablePacks: 3, active: true },
      ],
    });
  });
});

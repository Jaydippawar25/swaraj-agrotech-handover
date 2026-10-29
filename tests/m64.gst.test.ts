import { describe, it, expect } from 'vitest';
import {
  GST_ERRORS,
  GST_QUICK_PICKS_BP,
  MAX_GST_BP,
  commissionBasePaise,
  gstBpToPercent,
  gstMetaLine,
  isValidGstBp,
  percentToGstBp,
  productGstBp,
} from '../lib/gst';
import { parseProductCreate, parseProductUpdate } from '../lib/catalogue/product-input';

/**
 * M6.4 E2 — `lib/gst.ts` (plan §2.2, decision 8, SI-29) and the product body
 * check `lib/catalogue/product-input.ts`. Pure.
 */

describe('percentToGstBp: the typed rate → basis points, from the string', () => {
  it.each([
    ['0', 0],
    ['5', 500],
    ['18', 1800],
    ['40', 4000],
    ['12.5', 1250],
    ['0.01', 1],
    ['0.25', 25],
    ['100', 10000],
    ['100.00', 10000],
    [' 18 ', 1800],
    ['018', 1800],
  ])('%j → %i', (input, bp) => {
    expect(percentToGstBp(input)).toEqual({ ok: true, gstBp: bp });
  });

  it.each([
    ['100.01', GST_ERRORS.range],
    ['101', GST_ERRORS.range],
    ['1000', GST_ERRORS.range],
    ['-1', GST_ERRORS.range],
    ['1e1', GST_ERRORS.range],
    ['', GST_ERRORS.range],
    ['abc', GST_ERRORS.range],
    ['.5', GST_ERRORS.range],
    ['5.', GST_ERRORS.range],
    ['1,8', GST_ERRORS.range],
    ['18%', GST_ERRORS.range],
    ['1.234', GST_ERRORS.decimals],
    ['12.555', GST_ERRORS.decimals],
  ])('%j is refused: %s', (input, error) => {
    expect(percentToGstBp(input)).toEqual({ ok: false, error });
  });

  it('the messages are the UX copy', () => {
    expect(GST_ERRORS).toEqual({ range: 'Enter a rate from 0 to 100.', decimals: 'Use at most 2 decimal places.' });
  });
});

describe('the stored rate', () => {
  it('is an integer from 0 to 10000', () => {
    expect(MAX_GST_BP).toBe(10000);
    for (const v of [0, 1, 1800, 10000]) expect(isValidGstBp(v)).toBe(true);
    for (const v of [-1, 10001, 12.5, NaN, '1800', null, undefined]) expect(isValidGstBp(v)).toBe(false);
    expect(productGstBp({ gstBp: 1800 })).toBe(1800);
    expect(productGstBp({ gstBp: 0 })).toBe(0);
    expect(productGstBp({})).toBeNull();
    expect(productGstBp({ gstBp: 18.5 })).toBeNull();
    expect(productGstBp(null)).toBeNull();
  });

  it('shows as typed, and round-trips', () => {
    expect(gstBpToPercent(1800)).toBe('18');
    expect(gstBpToPercent(1250)).toBe('12.5');
    expect(gstBpToPercent(1205)).toBe('12.05');
    expect(gstBpToPercent(25)).toBe('0.25');
    expect(gstBpToPercent(10)).toBe('0.1');
    expect(gstBpToPercent(0)).toBe('0');
    expect(gstBpToPercent(10000)).toBe('100');
    expect(gstBpToPercent(-1)).toBe('');
    for (let bp = 0; bp <= 10000; bp += 7) expect(percentToGstBp(gstBpToPercent(bp))).toEqual({ ok: true, gstBp: bp });
  });

  // v0.7.0 (pre-approved change 3): the quick picks gain 12%.
  it('the quick picks are 0, 5, 12, 18 and 40%', () => {
    expect(GST_QUICK_PICKS_BP).toEqual([0, 500, 1200, 1800, 4000]);
  });
});

describe('commissionBasePaise: floor(line × (10000 − gstBp) / 10000)', () => {
  it('₹1,000 at 18% → 82000 paise (₹820)', () => {
    expect(commissionBasePaise(100000, 1800)).toBe(82000);
  });

  it('floors odd paise, never rounding up', () => {
    expect(commissionBasePaise(101, 1800)).toBe(82); // 82.82
    expect(commissionBasePaise(1, 500)).toBe(0); // 0.95
    expect(commissionBasePaise(1010, 1250)).toBe(883); // 883.75
    expect(commissionBasePaise(99999, 1)).toBe(99989); // 99989.0001
  });

  it('0% is the line itself; 100% is 0', () => {
    expect(commissionBasePaise(123457, 0)).toBe(123457);
    expect(commissionBasePaise(123457, 10000)).toBe(0);
    expect(commissionBasePaise(0, 1800)).toBe(0);
  });

  it('is exact in BigInt where line × 10000 passes 2^53', () => {
    const line = 999_900_000_000; // ≈ the E3 cap: ₹1,00,000 × 100 per pack × 999 packs
    expect(line * 10000).toBeGreaterThan(Number.MAX_SAFE_INTEGER);
    expect(commissionBasePaise(line, 1800)).toBe(819_918_000_000);
    expect(commissionBasePaise(Number.MAX_SAFE_INTEGER, 1)).toBe(Number((BigInt(Number.MAX_SAFE_INTEGER) * BigInt(9999)) / BigInt(10000)));
  });

  it('throws on an unsafe or negative line, or an invalid rate (fail closed)', () => {
    expect(() => commissionBasePaise(Number.MAX_SAFE_INTEGER + 1, 0)).toThrow();
    expect(() => commissionBasePaise(-1, 0)).toThrow();
    expect(() => commissionBasePaise(10.5, 0)).toThrow();
    expect(() => commissionBasePaise(100, 10001)).toThrow();
    expect(() => commissionBasePaise(100, 18.5)).toThrow();
  });
});

describe('the display helpers (UX §2.5, Q26)', () => {
  it('"Incl. {gst}% GST" only when the rate is above 0', () => {
    expect(gstMetaLine(1800)).toBe('Incl. 18% GST');
    expect(gstMetaLine(1250)).toBe('Incl. 12.5% GST');
    expect(gstMetaLine(0)).toBeNull();
    expect(gstMetaLine(undefined)).toBeNull();
    expect(gstMetaLine(18.5)).toBeNull();
  });

  // v0.7.0 (pre-approved change 1): the "Commission on {₹base} after GST" line
  // and its helper `showsCommissionBase` are removed (the base is private, SI-35).
});

describe('the product body (lib/catalogue/product-input.ts)', () => {
  // M6.4 E3a: the body carries sizes instead of pricePaise (the sizes rules are m64.sizes.test.ts).
  const valid = { name: ' Neem oil ', category: ' Oils ', imageUrl: '', active: true, gstBp: 1800, sizes: [{ amount: 1, unit: 'l', pricePaise: 100000 }] };

  it('a create needs every field; text is trimmed', () => {
    expect(parseProductCreate(valid)).toEqual({ ok: true, value: { ...valid, name: 'Neem oil', category: 'Oils' } });
    for (const field of Object.keys(valid)) {
      const { [field]: _dropped, ...rest } = valid as Record<string, unknown>;
      void _dropped;
      expect(parseProductCreate(rest)).toMatchObject({ ok: false, field });
    }
  });

  it.each([
    ['gstBp', 12.5],
    ['gstBp', 10001],
    ['gstBp', -1],
    ['gstBp', '1800'],
    ['sizes', []],
    ['sizes', [{ amount: 1, unit: 'l', pricePaise: 10.5 }]],
    ['sizes', 'x'],
    ['name', ''],
    ['name', 'x'.repeat(121)],
    ['category', '   '],
    ['category', 'x'.repeat(61)],
    ['imageUrl', 5],
    ['active', 'yes'],
  ])('refuses %s = %j', (field, value) => {
    expect(parseProductCreate({ ...valid, [field]: value })).toMatchObject({ ok: false, field });
    expect(parseProductUpdate({ [field]: value })).toMatchObject({ ok: false, field });
  });

  it('never accepts createdBy, createdAt, updatedAt, updatedBy or any other key', () => {
    for (const key of ['createdBy', 'createdAt', 'updatedAt', 'updatedBy', 'price', 'pricePaise']) {
      expect(parseProductCreate({ ...valid, [key]: 'x' })).toEqual({ ok: false, field: null, error: 'Invalid request' });
      expect(parseProductUpdate({ active: false, [key]: 'x' })).toEqual({ ok: false, field: null, error: 'Invalid request' });
    }
  });

  it('an update takes any non-empty subset', () => {
    expect(parseProductUpdate({ active: false })).toEqual({ ok: true, value: { active: false } });
    expect(parseProductUpdate({ gstBp: 500, name: 'A' })).toEqual({ ok: true, value: { gstBp: 500, name: 'A' } });
    expect(parseProductUpdate({})).toMatchObject({ ok: false, field: null });
    expect(parseProductUpdate(null)).toMatchObject({ ok: false, field: null });
    expect(parseProductUpdate([])).toMatchObject({ ok: false, field: null });
  });
});

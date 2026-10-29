import { describe, it, expect } from 'vitest';
import {
  MAX_AVAILABLE_PACKS,
  MAX_PACK_SIZE,
  MAX_SIZE_PRICE_PAISE,
  SIZE_ERRORS,
  SIZE_UNITS,
  STANDARD_SIZE_ID,
  findOffer,
  findSize,
  fromPricePaise,
  isSizeId,
  itemSizeAndPack,
  newSizeId,
  offersMap,
  packPricePaise,
  parseOffersInput,
  parseSizesInput,
  resolveSizes,
  sizeLabel,
  type SizeInput,
} from '../lib/catalogue/sizes';
import { parseProductCreate, parseProductUpdate } from '../lib/catalogue/product-input';
import { formatFromPrice } from '../lib/catalogue-price';
import { commissionBasePaise } from '../lib/gst';

/**
 * M6.4 E3a — `lib/catalogue/sizes.ts` (plan §2.3, decision 9, SI-30, Q18–Q22):
 * size and offer validation, labels, ids, `fromPricePaise`, the pack price and
 * the caps; and the product body's `sizes`. Pure.
 */

const size = (amount: number | null, unit: string | null, pricePaise: number, id?: string) => ({
  ...(id ? { id } : {}),
  amount,
  unit,
  pricePaise,
});

describe('labels and ids', () => {
  it('labels: "100 ml", "1 l", "58 g", "1 piece", "6 pieces", and "Standard" for the migrated size', () => {
    expect(sizeLabel(100, 'ml')).toBe('100 ml');
    expect(sizeLabel(1, 'l')).toBe('1 l');
    expect(sizeLabel(0.5, 'kg')).toBe('0.5 kg');
    expect(sizeLabel(58, 'g')).toBe('58 g');
    expect(sizeLabel(1, 'piece')).toBe('1 piece');
    expect(sizeLabel(6, 'piece')).toBe('6 pieces');
    expect(sizeLabel(null, null)).toBe('Standard');
  });

  it('units are ml, l, g, kg and piece (Q19)', () => {
    expect(SIZE_UNITS).toEqual(['ml', 'l', 'g', 'kg', 'piece']);
  });

  it('a new id is sz_ + 8 base-36 characters and is safe as a map key', () => {
    for (let i = 0; i < 50; i++) {
      const id = newSizeId();
      expect(id).toMatch(/^sz_[0-9a-z]{8}$/);
      expect(isSizeId(id)).toBe(true);
    }
    expect(isSizeId(STANDARD_SIZE_ID)).toBe(true);
    for (const bad of ['', 'a.b', 'A1', 'a/b', 'x'.repeat(41), 'sz-1', 12]) expect(isSizeId(bad)).toBe(false);
  });
});

describe('parseSizesInput (the shape, before any read)', () => {
  it('accepts 1–10 sizes in order', () => {
    const r = parseSizesInput([size(100, 'ml', 4500), size(1, 'l', 39900)]);
    expect(r).toEqual({ ok: true, value: [size(100, 'ml', 4500), size(1, 'l', 39900)] });
    const ten = Array.from({ length: 10 }, (_, i) => size(i + 1, 'g', 100));
    expect(parseSizesInput(ten).ok).toBe(true);
  });

  it.each([
    ['none', []],
    ['eleven', Array.from({ length: 11 }, (_, i) => size(i + 1, 'g', 100))],
    ['not a list', { a: 1 }],
  ])('refuses %s', (_label, input) => {
    expect(parseSizesInput(input)).toMatchObject({ ok: false, error: SIZE_ERRORS.count });
  });

  it('prices from ₹0.01 to ₹1,00,000 (Q18), whole paise', () => {
    expect(MAX_SIZE_PRICE_PAISE).toBe(10_000_000);
    expect(parseSizesInput([size(1, 'l', 1)]).ok).toBe(true);
    expect(parseSizesInput([size(1, 'l', 10_000_000)]).ok).toBe(true);
    for (const p of [0, 10_000_001, 10.5, -1]) {
      expect(parseSizesInput([size(1, 'l', p)])).toMatchObject({ ok: false, error: SIZE_ERRORS.price, index: 0 });
    }
  });

  it('an amount above 0 with at most 2 decimals, and a unit from the list', () => {
    for (const a of [0, -1, 1.234, Number.NaN]) {
      expect(parseSizesInput([size(a, 'ml', 100)])).toMatchObject({ ok: false, error: SIZE_ERRORS.amount });
    }
    expect(parseSizesInput([size(10, 'dozen', 100)])).toMatchObject({ ok: false, error: SIZE_ERRORS.unit });
    expect(parseSizesInput([size(10, null, 100)])).toMatchObject({ ok: false, error: SIZE_ERRORS.unit });
  });

  it('no amount and no unit is only the migrated Standard size, which keeps its id', () => {
    expect(parseSizesInput([size(null, null, 1010, 'standard')]).ok).toBe(true);
    expect(parseSizesInput([size(null, null, 1010)])).toMatchObject({ ok: false, error: SIZE_ERRORS.standard });
    expect(parseSizesInput([size(null, null, 1010, 'sz_abcdefgh')])).toMatchObject({ ok: false, error: SIZE_ERRORS.standard });
  });

  it('no two sizes with the same label: "You already have 100 ml."', () => {
    expect(parseSizesInput([size(100, 'ml', 100), size(100, 'ml', 200)])).toEqual({ ok: false, error: 'You already have 100 ml.', index: 1 });
  });

  it('only the known keys: a price-like extra key or a bad id is refused', () => {
    expect(parseSizesInput([{ ...size(1, 'l', 100), label: 'x' }])).toMatchObject({ ok: false, error: SIZE_ERRORS.shape });
    expect(parseSizesInput([size(1, 'l', 100, 'A.B')])).toMatchObject({ ok: false, error: SIZE_ERRORS.id });
    expect(parseSizesInput([size(1, 'l', 100, 'sz_a'), size(2, 'l', 100, 'sz_a')])).toMatchObject({ ok: false, error: SIZE_ERRORS.id });
  });
});

describe('resolveSizes (ids made by the server)', () => {
  let n = 0;
  const makeId = () => `sz_${String(++n).padStart(8, '0')}`;

  it('a size without an id gets a new one; a kept id must be the product\'s', () => {
    n = 0;
    const r = resolveSizes([size(1, 'l', 39900, 'sz_keep0001'), size(100, 'ml', 4500)] as SizeInput[], [{ id: 'sz_keep0001' }], makeId);
    expect(r).toEqual({
      ok: true,
      value: [
        { id: 'sz_keep0001', amount: 1, unit: 'l', label: '1 l', pricePaise: 39900 },
        { id: 'sz_00000001', amount: 100, unit: 'ml', label: '100 ml', pricePaise: 4500 },
      ],
    });
    expect(resolveSizes([size(1, 'l', 100, 'sz_invented')] as SizeInput[], [{ id: 'sz_keep0001' }])).toMatchObject({ ok: false, error: SIZE_ERRORS.id });
    expect(resolveSizes([size(1, 'l', 100, 'standard')] as SizeInput[], [])).toMatchObject({ ok: false, error: SIZE_ERRORS.id });
  });

  it('a new id never collides with an existing one', () => {
    const ids = ['sz_00000001', 'sz_00000002'];
    let i = 0;
    const r = resolveSizes([size(1, 'l', 100)] as SizeInput[], [{ id: 'sz_00000001' }], () => ids[i++]);
    expect(r.ok && r.value[0].id).toBe('sz_00000002');
  });
});

describe('prices', () => {
  it('a pack costs the size price × the pack quantity', () => {
    expect(packPricePaise(4500, 6)).toBe(27000);
    expect(packPricePaise(10_000_000, 100)).toBe(1_000_000_000);
    expect(() => packPricePaise(4500, 0)).toThrow();
    expect(() => packPricePaise(4500, 101)).toThrow();
    expect(() => packPricePaise(10_000_001, 1)).toThrow();
  });

  it('at the caps every engine product stays a safe integer, and the GST base is exact', () => {
    const line = packPricePaise(MAX_SIZE_PRICE_PAISE, MAX_PACK_SIZE) * 999;
    expect(Number.isSafeInteger(line * 100 * 50)).toBe(true);
    expect(commissionBasePaise(line, 1800)).toBe((line / 10000) * 8200);
  });

  it('fromPricePaise is the lowest size price; "from ₹X"', () => {
    expect(fromPricePaise([{ pricePaise: 39900 }, { pricePaise: 4500 }, { pricePaise: 12000 }])).toBe(4500);
    expect(fromPricePaise([])).toBeNull();
    expect(fromPricePaise(undefined)).toBeNull();
    expect(formatFromPrice({ fromPricePaise: 54000 })).toBe('from ₹540');
    expect(formatFromPrice({ fromPricePaise: 4550 })).toBe('from ₹45.50');
    expect(formatFromPrice({})).toBe('—');
  });
});

describe('offers', () => {
  const offer = (sizeId: string, packSize: number, availablePacks: number, active = true) => ({ sizeId, packSize, availablePacks, active });

  it('one per size: a pack of 1–100 and 0–1,000,000 packs', () => {
    const r = parseOffersInput([offer('sz_a', 6, 10), offer('standard', 1, 0, false)]);
    if (!r.ok) throw new Error(r.error);
    expect(offersMap(r.value)).toEqual({
      sz_a: { packSize: 6, availablePacks: 10, active: true },
      standard: { packSize: 1, availablePacks: 0, active: false },
    });
    expect(MAX_AVAILABLE_PACKS).toBe(1_000_000);
    expect(parseOffersInput([offer('sz_a', 100, 1_000_000)]).ok).toBe(true);
  });

  it.each([
    ['no offers', []],
    ['two for one size', [offer('sz_a', 1, 1), offer('sz_a', 2, 1)]],
    ['a pack of 0', [offer('sz_a', 0, 1)]],
    ['a pack of 101', [offer('sz_a', 101, 1)]],
    ['a pack of 1.5', [offer('sz_a', 1.5, 1)]],
    ['negative stock', [offer('sz_a', 1, -1)]],
    ['too much stock', [offer('sz_a', 1, 1_000_001)]],
    ['a bad size id', [offer('SZ.A', 1, 1)]],
    ['a price', [{ ...offer('sz_a', 1, 1), pricePaise: 1 }]],
    ['a pack price', [{ ...offer('sz_a', 1, 1), packPricePaise: 1 }]],
    ['active not a boolean', [{ ...offer('sz_a', 1, 1), active: 'yes' }]],
  ])('refuses %s', (_label, input) => {
    expect(parseOffersInput(input).ok).toBe(false);
  });

  it('finds a size and an offer; an item from before M6.4 is standard, pack 1', () => {
    expect(findSize({ sizes: [{ id: 'sz_a', pricePaise: 1 }] }, 'sz_a')).toMatchObject({ id: 'sz_a' });
    expect(findSize({ sizes: [{ id: 'sz_a' }] }, 'sz_b')).toBeNull();
    expect(findSize({}, 'sz_a')).toBeNull();
    expect(findOffer({ offers: { sz_a: { packSize: 6 } } }, 'sz_a')).toEqual({ packSize: 6 });
    expect(findOffer({ availableQty: 3 } as unknown as { offers?: unknown }, 'standard')).toBeNull();
    expect(itemSizeAndPack({})).toEqual({ sizeId: 'standard', packSize: 1 });
    expect(itemSizeAndPack({ sizeId: 'sz_a', packSize: 6 })).toEqual({ sizeId: 'sz_a', packSize: 6 });
  });
});

describe("findOffer finds only the offers map's own plain-object entries (E3b hardening)", () => {
  const listing = { offers: { sz_a: { packSize: 6, availablePacks: 2, active: true } } };

  it.each(['__proto__', 'constructor', 'toString', 'hasOwnProperty', 'valueOf'])('"%s" finds nothing', (key) => {
    expect(findOffer(listing, key)).toBeNull();
    expect(findOffer({ offers: {} }, key)).toBeNull();
  });

  it('an own key holding a non-object, an array or a class instance finds nothing', () => {
    expect(findOffer({ offers: { sz_a: 6 } }, 'sz_a')).toBeNull();
    expect(findOffer({ offers: { sz_a: null } }, 'sz_a')).toBeNull();
    expect(findOffer({ offers: { sz_a: [6, 2] } }, 'sz_a')).toBeNull();
    expect(findOffer({ offers: { sz_a: new Date() } }, 'sz_a')).toBeNull();
  });

  it('an offers value that is an array or not an object finds nothing; a null-prototype map works', () => {
    expect(findOffer({ offers: [{ packSize: 6 }] }, '0')).toBeNull();
    expect(findOffer({ offers: 'sz_a' }, 'sz_a')).toBeNull();
    const bare = Object.assign(Object.create(null), { sz_a: { packSize: 6, availablePacks: 1, active: true } });
    expect(findOffer({ offers: bare }, 'sz_a')).toMatchObject({ packSize: 6 });
  });

  it('a real own entry is still found', () => {
    expect(findOffer(listing, 'sz_a')).toEqual({ packSize: 6, availablePacks: 2, active: true });
  });
});

describe('the product body: sizes instead of pricePaise', () => {
  const valid = { name: 'Neem oil', category: 'Oils', imageUrl: '', active: true, gstBp: 1800, sizes: [size(100, 'ml', 4500)] };

  it('a create needs sizes; pricePaise is no longer accepted', () => {
    expect(parseProductCreate(valid)).toMatchObject({ ok: true });
    const { sizes: _s, ...noSizes } = valid;
    void _s;
    expect(parseProductCreate(noSizes)).toMatchObject({ ok: false, field: 'sizes' });
    expect(parseProductCreate({ ...valid, pricePaise: 4500 })).toEqual({ ok: false, field: null, error: 'Invalid request' });
  });

  it('an update may send sizes alone; invalid sizes are refused on the field', () => {
    expect(parseProductUpdate({ sizes: [size(1, 'l', 100)] })).toMatchObject({ ok: true });
    expect(parseProductUpdate({ sizes: [] })).toMatchObject({ ok: false, field: 'sizes' });
    expect(parseProductUpdate({ pricePaise: 100 })).toMatchObject({ ok: false, field: null });
  });
});

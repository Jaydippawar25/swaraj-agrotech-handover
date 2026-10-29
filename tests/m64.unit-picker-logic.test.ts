import { describe, it, expect } from 'vitest';
import {
  addButtonText,
  clampPacks,
  initialOptionKey,
  initialSellerId,
  maxPacks,
  optionAccessibleName,
  optionText,
  sellerStockText,
  sellersInStock,
  unitOptions,
  type PickerListing,
} from '../lib/catalogue/unit-picker';
import { offerCellLines, offerRows, offersToSave, packChanged, rowPackPricePaise, savedToast, OFFER_FORM_ERRORS } from '../lib/catalogue/offers-form';
import { SIZE_FORM_ERRORS, duplicateErrors, moveRow, rowsFromSizes, sizesCell, sizesToSave, type SizeRow } from '../lib/catalogue/sizes-form';
import { formatSizesPrice } from '../lib/catalogue-price';
import type { ProductSize } from '../lib/types';

/**
 * M6.4 E3b — the screens' rules (UX §2.2–§2.4), pure: the buyer's "Select
 * unit" options (Option A, U4), the seller's offers form, and the admin's
 * sizes editor.
 */

// v0.7.0 (pre-approved change 2): every size is ready (it has a base price).
const SIZES: ProductSize[] = [
  { id: 'sz_ml100aa', amount: 100, unit: 'ml', label: '100 ml', pricePaise: 4500, ready: true },
  { id: 'sz_l1aaaaa', amount: 1, unit: 'l', label: '1 l', pricePaise: 40000, ready: true },
  { id: 'standard', amount: null, unit: null, label: 'Standard', pricePaise: 1010, ready: true },
];

const listing = (sellerId: string, offers: PickerListing['offers'], over: Partial<PickerListing> = {}): PickerListing => ({
  id: `neem_${sellerId}`,
  sellerId,
  sellerName: sellerId.toUpperCase(),
  sponsorId: null,
  active: true,
  offers,
  ...over,
});

const offer = (packSize: number, availablePacks: number, active = true) => ({ packSize, availablePacks, active });

describe('unit options (Option A: unit first, then seller)', () => {
  const listings = [
    listing('s1', { sz_ml100aa: offer(6, 10), standard: offer(1, 0) }),
    listing('s2', { sz_ml100aa: offer(6, 2), sz_l1aaaaa: offer(1, 4) }),
    listing('s3', { sz_ml100aa: offer(12, 3) }),
    listing('me', { sz_l1aaaaa: offer(1, 50) }),
    listing('paused', { sz_l1aaaaa: offer(1, 50) }, { active: false }),
    listing('s4', { sz_l1aaaaa: offer(2, 5, false), sz_gonexxxx: offer(1, 9) }),
  ];
  const options = unitOptions(SIZES, listings, 'me');

  it('one option per size and pack sold by someone else; in stock first, in size order, then by pack; out of stock last', () => {
    expect(options.map((o) => [o.key, o.inStock])).toEqual([
      ['sz_ml100aa:6', true],
      ['sz_ml100aa:12', true],
      ['sz_l1aaaaa:1', true],
      ['standard:1', false],
    ]);
  });

  it('the viewer\'s own listing, a paused listing, a paused offer and a removed size are left out', () => {
    expect(options.find((o) => o.key === 'sz_l1aaaaa:1')?.sellers.map((s) => s.sellerId)).toEqual(['s2']);
    expect(options.some((o) => o.key === 'sz_l1aaaaa:2' || o.sizeId === 'sz_gonexxxx')).toBe(false);
  });

  it('prices from the catalogue: pack = size price × pack', () => {
    const o = options[0];
    expect([o.unitPricePaise, o.packPricePaise]).toEqual([4500, 27000]);
    expect(options[1].packPricePaise).toBe(54000);
  });

  it('the option text and its accessible name (UX §2.4 copy)', () => {
    expect(optionText(options[0])).toBe('100 ml · Pack of 6 · ₹270 · ₹45 each');
    expect(optionText(options[2])).toBe('1 l · ₹400');
    expect(optionAccessibleName(options[0])).toBe('100 ml, pack of 6, ₹270, ₹45 each');
    expect(optionAccessibleName(options[3])).toBe('Standard, ₹10.10, out of stock');
  });

  it('sellers with stock, most packs first; "Only {k} left" at 5 or fewer', () => {
    expect(sellersInStock(options[0]).map((s) => [s.sellerId, s.availablePacks])).toEqual([['s1', 10], ['s2', 2]]);
    expect(sellerStockText(10)).toBe('10 packs left');
    expect(sellerStockText(5)).toBe('Only 5 left');
    expect(sellerStockText(1)).toBe('Only 1 left');
    expect(sellersInStock(options[3])).toEqual([]);
  });

  it('U4: several units → nothing pre-selected; exactly one in stock → it is', () => {
    expect(initialOptionKey(options)).toBeNull();
    const single = unitOptions(SIZES, [listing('s1', { sz_ml100aa: offer(6, 10), standard: offer(1, 0) })], 'me');
    expect(initialOptionKey(single)).toBe('sz_ml100aa:6');
    expect(initialOptionKey([])).toBeNull();
  });

  it('one seller in stock for the unit → pre-selected; several → none', () => {
    expect(initialSellerId(options[0])).toBeNull();
    expect(initialSellerId(options[1])).toBe('s3');
    expect(initialSellerId(null)).toBeNull();
  });

  it('the packs stepper stops at the stock, at most 999; the button reads the total or "Select a unit"', () => {
    expect(maxPacks({ availablePacks: 10 })).toBe(10);
    expect(maxPacks({ availablePacks: 5000 })).toBe(999);
    expect(maxPacks(null)).toBe(0);
    expect(clampPacks(12, 10)).toBe(10);
    expect(clampPacks(0, 10)).toBe(1);
    expect(clampPacks(3.7, 10)).toBe(3);
    expect(clampPacks(1, 0)).toBe(0);
    expect(addButtonText(options[0], 2)).toBe('Add to cart · ₹540');
    expect(addButtonText(null, 2)).toBe('Select a unit');
  });

  it('no sellers → no options (the page shows "No sellers are offering this product right now.")', () => {
    expect(unitOptions(SIZES, [], 'me')).toEqual([]);
    expect(unitOptions(undefined, listings, 'me')).toEqual([]);
  });

  it('the card price line: one size → its price; several → "from"; none → "Price unavailable"', () => {
    expect(formatSizesPrice({ sizes: SIZES })).toBe('from ₹10.10');
    expect(formatSizesPrice({ sizes: [SIZES[0]] })).toBe('₹45');
    expect(formatSizesPrice({ sizes: [] })).toBe('Price unavailable');
    expect(formatSizesPrice({})).toBe('Price unavailable');
  });
});

describe('the seller\'s offers form (UX §2.3)', () => {
  it('adding: nothing checked, Save refused with "Choose at least one size."', () => {
    const rows = offerRows(SIZES, null);
    expect(rows.every((r) => !r.checked)).toBe(true);
    expect(offersToSave(rows)).toEqual({ ok: false, error: OFFER_FORM_ERRORS.none });
  });

  it('editing: the saved offers checked with their values; a paused offer unchecked', () => {
    const rows = offerRows(SIZES, { sz_ml100aa: offer(6, 10), sz_l1aaaaa: offer(1, 3, false) });
    expect(rows.map((r) => [r.sizeId, r.checked, r.packText, r.stockText])).toEqual([
      ['sz_ml100aa', true, '6', '10'],
      ['sz_l1aaaaa', false, '1', '3'],
      ['standard', false, '1', '0'],
    ]);
  });

  it('sends only the checked sizes, never a price; the pack price is shown', () => {
    const rows = offerRows(SIZES, null).map((r, i) => (i === 0 ? { ...r, checked: true, packText: '6', stockText: '10' } : r));
    expect(offersToSave(rows)).toEqual({ ok: true, offers: [{ sizeId: 'sz_ml100aa', packSize: 6, availablePacks: 10, active: true }] });
    expect(rowPackPricePaise(rows[0])).toBe(27000);
    expect(savedToast('Neem oil', [{ sizeId: 'a', packSize: 1, availablePacks: 1, active: true }])).toBe('Neem oil: 1 size on sale');
  });

  it('a pack of 1–100 and whole packs 0 or more; 0 packs is allowed', () => {
    const base = { ...offerRows(SIZES, null)[0], checked: true };
    expect(offersToSave([{ ...base, packText: '0' }])).toEqual({ ok: false, error: OFFER_FORM_ERRORS.pack });
    expect(offersToSave([{ ...base, packText: '101' }])).toEqual({ ok: false, error: OFFER_FORM_ERRORS.pack });
    expect(offersToSave([{ ...base, stockText: '-1' }])).toEqual({ ok: false, error: OFFER_FORM_ERRORS.stock });
    expect(offersToSave([{ ...base, stockText: '2.5' }])).toEqual({ ok: false, error: OFFER_FORM_ERRORS.stock });
    expect(offersToSave([{ ...base, stockText: '0' }])).toMatchObject({ ok: true });
  });

  it('changing a saved pack shows the stock note', () => {
    const [row] = offerRows(SIZES, { sz_ml100aa: offer(6, 10) });
    expect(packChanged(row)).toBe(false);
    expect(packChanged({ ...row, packText: '12' })).toBe(true);
  });

  it('the /store cell: up to 3 lines in size order, "+n more", a removed size "No longer sold"', () => {
    expect(offerCellLines(SIZES, { sz_l1aaaaa: offer(1, 1), sz_ml100aa: offer(6, 10) })).toEqual({
      lines: ['100 ml · pack of 6 · 10 packs', '1 l · pack of 1 · 1 pack'],
      more: 0,
    });
    const many = offerCellLines(SIZES, { sz_ml100aa: offer(6, 10), sz_l1aaaaa: offer(1, 1), standard: offer(1, 2, false), sz_gonexxxx: offer(1, 1) });
    expect(many).toEqual({ lines: ['100 ml · pack of 6 · 10 packs', '1 l · pack of 1 · 1 pack', 'Standard · pack of 1 · 2 packs · paused'], more: 1 });
    expect(offerCellLines(SIZES, { sz_gonexxxx: offer(1, 1) }).lines).toEqual(['No longer sold']);
  });
});

describe('the admin\'s sizes editor (UX §2.2)', () => {
  const row = (over: Partial<SizeRow>): SizeRow => ({ key: 'k', amountText: '', unit: '', priceText: '', ...over });

  it('rows from saved sizes; the Standard size keeps no amount or unit and is saved with its id', () => {
    const rows = rowsFromSizes(SIZES);
    expect(rows.map((r) => [r.id, r.amountText, r.unit, r.priceText])).toEqual([
      ['sz_ml100aa', '100', 'ml', '45'],
      ['sz_l1aaaaa', '1', 'l', '400'],
      ['standard', '', '', '10.10'],
    ]);
    expect(sizesToSave(rows)).toEqual({
      ok: true,
      sizes: [
        { id: 'sz_ml100aa', amount: 100, unit: 'ml', pricePaise: 4500 },
        { id: 'sz_l1aaaaa', amount: 1, unit: 'l', pricePaise: 40000 },
        { id: 'standard', amount: null, unit: null, pricePaise: 1010 },
      ],
    });
  });

  it('a new row has no id; the field errors are the UX copy', () => {
    expect(sizesToSave([row({ key: 'a', amountText: '100', unit: 'ml', priceText: '45' })])).toEqual({
      ok: true,
      sizes: [{ amount: 100, unit: 'ml', pricePaise: 4500 }],
    });
    expect(sizesToSave([row({ amountText: '0', unit: 'ml', priceText: '45' })])).toEqual({ ok: false, error: SIZE_FORM_ERRORS.amount });
    expect(sizesToSave([row({ amountText: '1.234', unit: 'ml', priceText: '45' })])).toEqual({ ok: false, error: SIZE_FORM_ERRORS.decimals });
    expect(sizesToSave([row({ amountText: '1', unit: '', priceText: '45' })])).toEqual({ ok: false, error: SIZE_FORM_ERRORS.unit });
    expect(sizesToSave([row({ amountText: '1', unit: 'l', priceText: '0' })])).toEqual({ ok: false, error: SIZE_FORM_ERRORS.price });
    expect(sizesToSave([row({ amountText: '1', unit: 'l', priceText: '100000.01' })])).toEqual({ ok: false, error: SIZE_FORM_ERRORS.price });
    expect(sizesToSave([row({ amountText: '1', unit: 'l', priceText: '4.555' })])).toEqual({ ok: false, error: SIZE_FORM_ERRORS.decimals });
    expect(sizesToSave([])).toEqual({ ok: false, error: SIZE_FORM_ERRORS.none });
  });

  it('a duplicate size: "You already have 100 ml." on the second row', () => {
    const rows = [row({ key: 'a', amountText: '100', unit: 'ml', priceText: '45' }), row({ key: 'b', amountText: '100', unit: 'ml', priceText: '50' })];
    expect(duplicateErrors(rows)).toEqual({ b: 'You already have 100 ml.' });
    expect(sizesToSave(rows)).toEqual({ ok: false, error: 'You already have 100 ml.' });
  });

  it('↑/↓ reorder; the table cell "{n} sizes · from {₹}"', () => {
    expect(moveRow(['a', 'b', 'c'], 0, 1)).toEqual(['b', 'a', 'c']);
    expect(moveRow(['a', 'b', 'c'], 2, -1)).toEqual(['a', 'c', 'b']);
    expect(moveRow(['a', 'b'], 0, -1)).toEqual(['a', 'b']);
    expect(sizesCell(SIZES)).toBe('3 sizes · from ₹10.10');
    expect(sizesCell([SIZES[0]])).toBe('1 size · ₹45');
    expect(sizesCell([])).toBe('No sizes');
  });
});

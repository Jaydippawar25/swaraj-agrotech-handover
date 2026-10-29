import { describe, it, expect } from 'vitest';
import {
  MAX_LINE_PACKS,
  buildRows,
  detailKey,
  hasInvalidItems,
  hasRowError,
  isRowCountable,
  isRowPackChanged,
  isRowSizeGone,
  lineMeta,
  linePackSize,
  lineSizeId,
  listingIdOf,
  mergeCartItem,
  missingDetailKeys,
  orderLineMeta,
  rowProblem,
  sameLine,
  sumRowsPaise,
  type CartDetailCache,
  type CartViewItem,
} from '../lib/cart-view';

/**
 * M6.4 E3b — cart lines in sizes and packs (plan §2.3, UX §2.5): the line key,
 * merging an added line, and the line states the cart and checkout show —
 * price changed, pack changed, size no longer sold — each blocking checkout
 * and leaving the line out of the total. Pure.
 */

const line = (over: Partial<CartViewItem> = {}): CartViewItem => ({
  productId: 'neem',
  sellerId: 's1',
  sellerName: 'Sam',
  sizeId: 'sz_ml100aa',
  sizeLabel: '100 ml',
  packSize: 6,
  qty: 2,
  pricePaiseSnapshot: 27000,
  ...over,
});

const OK = { currentActive: true, listingActive: true, currentPricePaise: 27000, currentPackSize: 6, sizeAvailable: true };

describe('keys', () => {
  it('a line is product, seller and size; the listing id is product and seller', () => {
    expect(detailKey(line())).toBe('neem_s1_sz_ml100aa');
    expect(listingIdOf(line())).toBe('neem_s1');
    expect(detailKey(line({ sizeId: 'sz_l1aaaaa' }))).not.toBe(detailKey(line()));
  });

  it('a line from before M6.4 (no size) is the Standard size, pack 1', () => {
    const legacy = line({ sizeId: undefined, sizeLabel: undefined, packSize: undefined });
    expect(lineSizeId(legacy)).toBe('standard');
    expect(linePackSize(legacy)).toBe(1);
    expect(detailKey(legacy)).toBe('neem_s1_standard');
    expect(lineMeta(legacy)).toBeNull();
  });

  it('two sizes of one product from one seller are two lines, each fetched once', () => {
    const items = [line(), line({ sizeId: 'sz_l1aaaaa', packSize: 1 }), line()];
    expect(missingDetailKeys(items, {})).toEqual(['neem_s1_sz_ml100aa', 'neem_s1_sz_l1aaaaa']);
    expect(sameLine(items[0], items[2])).toBe(true);
    expect(sameLine(items[0], items[1])).toBe(false);
  });
});

describe('mergeCartItem (adding to the cart)', () => {
  it('a new line is appended', () => {
    expect(mergeCartItem([line()], line({ sizeId: 'sz_l1aaaaa', packSize: 1, qty: 1 }))).toHaveLength(2);
  });

  it('the same line with the same pack adds packs, at most 999', () => {
    expect(mergeCartItem([line({ qty: 2 })], line({ qty: 3 }))).toEqual([line({ qty: 5 })]);
    expect(mergeCartItem([line({ qty: 998 })], line({ qty: 5 }))[0].qty).toBe(MAX_LINE_PACKS);
  });

  it('the same line with another pack replaces it (its price and stock are for the new pack)', () => {
    const next = mergeCartItem([line({ qty: 4 })], line({ packSize: 12, qty: 1, pricePaiseSnapshot: 54000 }));
    expect(next).toEqual([line({ packSize: 12, qty: 1, pricePaiseSnapshot: 54000 })]);
  });

  it('never mutates the cart it was given', () => {
    const items = [line({ qty: 2 })];
    mergeCartItem(items, line({ qty: 3 }));
    expect(items[0].qty).toBe(2);
  });
});

describe('line states (UX §2.5)', () => {
  const rowWith = (details: CartDetailCache[string], over: Partial<CartViewItem> = {}) =>
    buildRows([line(over)], { [detailKey(line(over))]: details })[0];

  it('a valid line: no problem, counted, checkout allowed', () => {
    const row = rowWith(OK);
    expect(rowProblem(row)).toBeNull();
    expect(hasRowError(row)).toBe(false);
    expect(isRowCountable(row)).toBe(true);
    expect(hasInvalidItems([row])).toBe(false);
    expect(sumRowsPaise([row])).toBe(54000);
  });

  it('the seller changed the pack: "packChanged", not counted, checkout blocked', () => {
    const row = rowWith({ ...OK, currentPackSize: 12 });
    expect(isRowPackChanged(row)).toBe(true);
    expect(rowProblem(row)).toBe('packChanged');
    expect(isRowCountable(row)).toBe(false);
    expect(hasInvalidItems([row])).toBe(true);
    expect(sumRowsPaise([row])).toBe(0);
  });

  it('the size is no longer sold: "sizeGone", not counted, checkout blocked', () => {
    const row = rowWith({ ...OK, sizeAvailable: false, currentPackSize: undefined });
    expect(isRowSizeGone(row)).toBe(true);
    expect(rowProblem(row)).toBe('sizeGone');
    expect(isRowCountable(row)).toBe(false);
    expect(hasInvalidItems([row])).toBe(true);
  });

  it('the size price changed: the pack price differs, "priceChanged"', () => {
    const row = rowWith({ ...OK, currentPricePaise: 30000 });
    expect(rowProblem(row)).toBe('priceChanged');
    expect(hasInvalidItems([row])).toBe(true);
  });

  it('an unavailable product or listing wins over every other problem', () => {
    expect(rowProblem(rowWith({ ...OK, listingActive: false, currentPackSize: 12 }))).toBe('unavailable');
    expect(rowProblem(rowWith({ ...OK, currentActive: false, sizeAvailable: false }))).toBe('unavailable');
  });

  it('a legacy line on the migrated Standard offer, pack 1, is valid', () => {
    const legacy = { sizeId: undefined, sizeLabel: undefined, packSize: undefined, pricePaiseSnapshot: 1010 };
    const row = rowWith({ ...OK, currentPricePaise: 1010, currentPackSize: 1 }, legacy);
    expect(rowProblem(row)).toBeNull();
    expect(isRowCountable(row)).toBe(true);
  });
});

describe('the meta lines', () => {
  it('cart: "{label} · Pack of {N}"', () => {
    expect(lineMeta(line())).toBe('100 ml · Pack of 6');
    expect(lineMeta(line({ sizeLabel: 'Standard', packSize: 1 }))).toBe('Standard · Pack of 1');
  });

  it('orders: from the snapshots; none for an order from before M6.4', () => {
    expect(orderLineMeta({ sizeLabelSnapshot: '100 ml', packSize: 6 })).toBe('100 ml · Pack of 6');
    expect(orderLineMeta({})).toBeNull();
  });
});

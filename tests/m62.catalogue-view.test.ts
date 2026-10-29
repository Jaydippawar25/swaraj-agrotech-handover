import { describe, it, expect } from 'vitest';
import {
  NO_FILTERS,
  ROW_MAX,
  badgesFor,
  categoryGroups,
  defaultSort,
  filterProducts,
  freshnessLabel,
  matchesSearch,
  parseQuantity,
  recommendationRows,
  rowsVisible,
  allTiesNote,
  sortProducts,
  type CatalogueProduct,
  type ListingState,
  type StatsByProduct,
} from '@/lib/catalogue/view';

/**
 * M6.2 CR-2 — the catalogue view rules (plan Rev 5 §6; UX spec §2.3 with
 * approval change 2): search, category grouping, the five sorts with the name
 * tie-break, row qualification (3+ products, top 10), and badges (only with
 * their row, at most two, never a row's own badge on its cards). Pure.
 */

const NOW = Date.UTC(2026, 9, 12, 12, 0, 0);
const DAY = 24 * 60 * 60 * 1000;

// M6.4 E3b (pre-approved fixture, plan §6.2): a product's price is its lowest size price (fromPricePaise).
function product(id: string, over: Partial<CatalogueProduct> = {}): CatalogueProduct {
  return { id, name: id, category: 'Seeds', fromPricePaise: 1000, sizes: [], createdAtMillis: NOW - 100 * DAY, imageUrl: '', ...over };
}
const ids = (list: readonly CatalogueProduct[]) => list.map((p) => p.id);
const none = (): ListingState => ({ kind: 'none' });

describe('search', () => {
  it('matches the name or the category, case-insensitively, ignoring outer spaces', () => {
    const p = product('a', { name: 'Organic Tomato Seeds', category: 'Vegetables' });
    expect(matchesSearch(p, 'tomato')).toBe(true);
    expect(matchesSearch(p, '  TOMATO ')).toBe(true);
    expect(matchesSearch(p, 'vegeta')).toBe(true);
    expect(matchesSearch(p, 'potato')).toBe(false);
    expect(matchesSearch(p, '')).toBe(true);
  });
});

describe('category grouping', () => {
  it('groups trimmed and case-insensitively, shows the first spelling, sorted alphabetically', () => {
    const groups = categoryGroups([
      product('a', { category: 'Seeds' }),
      product('b', { category: ' seeds ' }),
      product('c', { category: 'fertiliser' }),
      product('d', { category: 'Tools' }),
      product('e', { category: 'FERTILISER' }),
      product('f', { category: '   ' }),
    ]);
    expect(groups).toEqual([
      { key: 'fertiliser', label: 'fertiliser' },
      { key: 'seeds', label: 'Seeds' },
      { key: 'tools', label: 'Tools' },
    ]);
  });

  it('a category filter matches every spelling of its group', () => {
    const list = [product('a', { category: 'Seeds' }), product('b', { category: ' seeds ' }), product('c', { category: 'Tools' })];
    expect(ids(filterProducts(list, { ...NO_FILTERS, category: 'seeds' }, none))).toEqual(['a', 'b']);
  });
});

describe('filters', () => {
  it('"Not listed yet" hides listed and paused products', () => {
    const list = [product('a'), product('b'), product('c')];
    const listingOf = (id: string): ListingState =>
      // M6.4 E3b (pre-approved, plan §6.2): a listing carries its offers.
      id === 'a' ? { kind: 'listed', listingId: 'a_u', offers: { standard: { packSize: 1, availablePacks: 2, active: true } } } : id === 'b' ? { kind: 'paused', listingId: 'b_u', offers: {} } : { kind: 'none' };
    expect(ids(filterProducts(list, { ...NO_FILTERS, notListedOnly: true }, listingOf))).toEqual(['c']);
    expect(ids(filterProducts(list, NO_FILTERS, listingOf))).toEqual(['a', 'b', 'c']);
  });

  it('rows show only in the default view (filters), with the default sort', () => {
    expect(rowsVisible(NO_FILTERS, 'best', 'best')).toBe(true);
    expect(rowsVisible({ ...NO_FILTERS, query: ' ' }, 'best', 'best')).toBe(true);
    expect(rowsVisible({ ...NO_FILTERS, query: 'x' }, 'best', 'best')).toBe(false);
    expect(rowsVisible({ ...NO_FILTERS, category: 'seeds' }, 'best', 'best')).toBe(false);
    expect(rowsVisible({ ...NO_FILTERS, notListedOnly: true }, 'best', 'best')).toBe(false);
  });

  it('v0.4.2: any sort but the page default hides the rows; the default brings them back', () => {
    for (const sort of ['reordered', 'newest', 'price_asc', 'price_desc'] as const) {
      expect(rowsVisible(NO_FILTERS, sort, 'best'), sort).toBe(false);
    }
    expect(rowsVisible(NO_FILTERS, 'best', 'best')).toBe(true);
    // Without stats the page default is Newest: that sort shows the rows, Best selling would not.
    expect(rowsVisible(NO_FILTERS, 'newest', 'newest')).toBe(true);
    expect(rowsVisible(NO_FILTERS, 'best', 'newest')).toBe(false);
    // A filter still hides them, whatever the sort.
    expect(rowsVisible({ ...NO_FILTERS, query: 'x' }, 'newest', 'newest')).toBe(false);
  });
});

describe('allTiesNote (v0.4.2)', () => {
  const list = [product('a'), product('b'), product('c')];
  const zero: StatsByProduct = { a: { unitsSold30d: 0, repeatBuyers90d: 0 } };

  it('is the copy-table note when every product has 0 for the chosen stats sort', () => {
    expect(allTiesNote(list, 'best', zero)).toBe('No sales in the last 30 days yet, so these are in name order.');
    expect(allTiesNote(list, 'reordered', zero)).toBe('No reorders in the last 90 days yet, so these are in name order.');
    expect(allTiesNote(list, 'best', {})).toBe('No sales in the last 30 days yet, so these are in name order.');
  });

  it('is null as soon as one product has a non-zero value for that stat', () => {
    expect(allTiesNote(list, 'best', { b: { unitsSold30d: 1, repeatBuyers90d: 0 } })).toBeNull();
    expect(allTiesNote(list, 'reordered', { c: { unitsSold30d: 0, repeatBuyers90d: 1 } })).toBeNull();
  });

  it('looks only at the chosen stat', () => {
    const sold: StatsByProduct = { a: { unitsSold30d: 5, repeatBuyers90d: 0 } };
    expect(allTiesNote(list, 'best', sold)).toBeNull();
    expect(allTiesNote(list, 'reordered', sold)).toBe('No reorders in the last 90 days yet, so these are in name order.');
  });

  it('is null for the other sorts, without stats, and for an empty list', () => {
    for (const sort of ['newest', 'price_asc', 'price_desc'] as const) expect(allTiesNote(list, sort, zero), sort).toBeNull();
    expect(allTiesNote(list, 'best', null)).toBeNull();
    expect(allTiesNote([], 'best', zero)).toBeNull();
  });
});

describe('the five sorts, each tie-broken by name', () => {
  const list = [
    product('p1', { name: 'Beta', fromPricePaise: 300, createdAtMillis: NOW - 3 * DAY }),
    product('p2', { name: 'alpha', fromPricePaise: 100, createdAtMillis: NOW - 1 * DAY }),
    product('p3', { name: 'Gamma', fromPricePaise: 300, createdAtMillis: NOW - 1 * DAY }),
    product('p4', { name: 'Delta', fromPricePaise: null, createdAtMillis: null }),
  ];
  const stats: StatsByProduct = {
    p1: { unitsSold30d: 5, repeatBuyers90d: 1 },
    p2: { unitsSold30d: 5, repeatBuyers90d: 2 },
    p3: { unitsSold30d: 9, repeatBuyers90d: 1 },
  };

  it('Best selling: units desc, then name (case-insensitive)', () => {
    expect(ids(sortProducts(list, 'best', stats))).toEqual(['p3', 'p2', 'p1', 'p4']);
  });

  it('Most reordered: repeat buyers desc, then units desc, then name', () => {
    expect(ids(sortProducts(list, 'reordered', stats))).toEqual(['p2', 'p3', 'p1', 'p4']);
  });

  it('Newest: createdAt desc (unknown last), then name', () => {
    expect(ids(sortProducts(list, 'newest', stats))).toEqual(['p2', 'p3', 'p1', 'p4']);
  });

  it('Price low to high and high to low: no price last, ties by name', () => {
    expect(ids(sortProducts(list, 'price_asc', stats))).toEqual(['p2', 'p1', 'p3', 'p4']);
    expect(ids(sortProducts(list, 'price_desc', stats))).toEqual(['p1', 'p3', 'p2', 'p4']);
  });

  it('without stats, the stats sorts fall back to the name order', () => {
    expect(ids(sortProducts(list, 'best', null))).toEqual(['p2', 'p1', 'p4', 'p3']);
  });

  it('never changes the input array', () => {
    const copy = [...list];
    sortProducts(list, 'best', stats);
    expect(list).toEqual(copy);
  });

  it('the default sort is Best selling with stats, Newest without', () => {
    expect(defaultSort(true)).toBe('best');
    expect(defaultSort(false)).toBe('newest');
  });
});

describe('recommendation rows', () => {
  const many = Array.from({ length: 12 }, (_, i) => product(`p${String(i).padStart(2, '0')}`, { createdAtMillis: NOW - i * DAY }));

  it('a row shows only with 3 or more qualifying products', () => {
    const stats: StatsByProduct = { p00: { unitsSold30d: 1, repeatBuyers90d: 0 }, p01: { unitsSold30d: 2, repeatBuyers90d: 0 } };
    const old = many.map((p) => ({ ...p, createdAtMillis: NOW - 100 * DAY }));
    expect(recommendationRows(old, stats, NOW)).toEqual([]);
    const three = { ...stats, p02: { unitsSold30d: 1, repeatBuyers90d: 0 } };
    expect(recommendationRows(old, three, NOW).map((r) => r.key)).toEqual(['best']);
  });

  it('each row holds at most 10, in its own order', () => {
    const stats: StatsByProduct = Object.fromEntries(many.map((p, i) => [p.id, { unitsSold30d: i + 1, repeatBuyers90d: 12 - i }]));
    const rows = recommendationRows(many, stats, NOW);
    expect(rows.map((r) => r.key)).toEqual(['best', 'reordered', 'new']);
    for (const row of rows) expect(row.products).toHaveLength(ROW_MAX);
    expect(rows[0].products[0].id).toBe('p11'); // most units
    expect(rows[1].products[0].id).toBe('p00'); // most repeat buyers
    expect(rows[2].products[0].id).toBe('p00'); // newest
  });

  it('New arrivals: created in the last 30 days (the edge included), and needs no stats', () => {
    const list = [
      product('edge', { createdAtMillis: NOW - 30 * DAY }),
      product('older', { createdAtMillis: NOW - 30 * DAY - 1 }),
      product('n1', { createdAtMillis: NOW - DAY }),
      product('n2', { createdAtMillis: NOW - 2 * DAY }),
      product('none', { createdAtMillis: null }),
    ];
    const rows = recommendationRows(list, null, NOW);
    expect(rows.map((r) => r.key)).toEqual(['new']);
    expect(ids(rows[0].products)).toEqual(['n1', 'n2', 'edge']);
  });

  it('without stats only New arrivals can show', () => {
    expect(recommendationRows(many, null, NOW).map((r) => r.key)).toEqual(['new']);
  });
});

describe('badges', () => {
  const list = Array.from({ length: 12 }, (_, i) => product(`p${String(i).padStart(2, '0')}`, { createdAtMillis: NOW - i * DAY }));
  const stats: StatsByProduct = Object.fromEntries(list.map((p, i) => [p.id, { unitsSold30d: 12 - i, repeatBuyers90d: 12 - i }]));
  const rows = recommendationRows(list, stats, NOW);

  it('in the grid: every row the product is in, in priority order, at most two', () => {
    expect(badgesFor('p00', rows, 'grid')).toEqual(['best', 'reordered']);
  });

  it('never a row’s own badge on the cards in that row', () => {
    expect(badgesFor('p00', rows, 'best')).toEqual(['reordered', 'new']);
    expect(badgesFor('p00', rows, 'reordered')).toEqual(['best', 'new']);
    expect(badgesFor('p00', rows, 'new')).toEqual(['best', 'reordered']);
  });

  it('only with a shown row, and only for its top 10', () => {
    expect(badgesFor('p11', rows, 'grid')).toEqual([]); // outside every row's top 10
    const fewStats: StatsByProduct = { p00: { unitsSold30d: 1, repeatBuyers90d: 1 } };
    const fewRows = recommendationRows(list, fewStats, NOW); // only New arrivals qualifies
    expect(badgesFor('p00', fewRows, 'grid')).toEqual(['new']);
  });
});

describe('quantity and freshness', () => {
  it('parseQuantity accepts whole numbers 0 and up only', () => {
    expect(parseQuantity('0')).toBe(0);
    expect(parseQuantity(' 12 ')).toBe(12);
    for (const bad of ['', '-1', '1.5', '1e3', 'abc', ' ', '99999999999999999999']) expect(parseQuantity(bad), bad).toBeNull();
  });

  it('freshnessLabel says "just now" under an hour, else whole hours', () => {
    expect(freshnessLabel(NOW - 59 * 60 * 1000, NOW)).toBe('updated just now');
    expect(freshnessLabel(NOW - 2.5 * 60 * 60 * 1000, NOW)).toBe('updated 2 h ago');
  });
});

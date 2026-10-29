import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * M5.2 B2 — `POST /api/checkout/init` reads the price through
 * `productPricePaise` (plan §4.3 step 1).
 *
 * `pricePaise` wins over a conflicting legacy `price`; a product with no valid
 * price is refused with 400 before any write. Since P6 step 3 (B7) that
 * includes a legacy price-only product: the `price` fallback is gone.
 */

type Data = Record<string, unknown>;
type Ref = { id: string; path: string };

const PRODUCTS: Record<string, Data> = {
  // M6.4 E2 (pre-approved fixture, plan §6.2): a sellable product has a GST rate.
  // M6.4 E3a (pre-approved fixture, plan §6.2): the price is a size's; the
  // legacy cases keep their meaning as a size with a float price and with none.
  p_paise: { name: 'Paise wins', price: 99, active: true, gstBp: 0, sizes: [{ id: 'standard', amount: null, unit: null, label: 'Standard', pricePaise: 1010 }] },
  p_legacy: { name: 'Legacy float', price: 19.99, active: true, sizes: [{ id: 'standard', amount: null, unit: null, label: 'Standard', pricePaise: 19.99 }] },
  p_noprice: { name: 'No price', active: true, sizes: [{ id: 'standard', amount: null, unit: null, label: 'Standard' }] },
};

const batchSets: Array<{ path: string; data: Data }> = [];
const writes: string[] = [];

vi.mock('@/lib/firebase-admin', () => {
  const docData = (col: string, id: string): Data | undefined => {
    if (col === 'users') return { roles: ['client'], status: 'active', sponsorId: null };
    if (col === 'addresses') {
      return { name: 'Cleo', street: '1 Test Road', city: 'Pune', state: 'MH', postalCode: '411001', country: 'India', phone: '9999999999' };
    }
    if (col === 'products') return PRODUCTS[id];
    // v0.7.0 (pre-approved change 2): the sellable product's size has a base price.
    if (col === 'productCosts' && id === 'p_paise') return { sizes: { standard: 1010 } };
    if (col === 'productListings') return { active: true, offers: { standard: { packSize: 1, availablePacks: 10, active: true } } };
    return undefined;
  };

  type MockDoc = Ref & {
    get: () => Promise<{ exists: boolean; id: string; data: () => Data | undefined }>;
    collection: (sub: string) => { doc: (subId: string) => MockDoc };
  };

  let generated = 0;
  const makeDoc = (col: string, id: string): MockDoc => ({
    id,
    path: `${col}/${id}`,
    get: async () => {
      const data = docData(col, id);
      return { exists: data !== undefined, id, data: () => data };
    },
    collection: (sub: string) => ({ doc: (subId: string) => makeDoc(sub, subId) }),
  });

  return {
    auth: {
      verifyIdToken: vi.fn(async (token: string) => {
        if (token === 'buyer_token') return { uid: 'buyer1' };
        throw new Error('Invalid token');
      }),
    },
    db: {
      collection: (col: string) => ({
        doc: (id?: string) => makeDoc(col, id ?? `gen${++generated}`),
      }),
      // v0.5.3 fix 7 (pre-approved): checkout reads and writes in one
      // transaction now; its writes are recorded like the batch's were.
      runTransaction: async (cb: (t: unknown) => unknown) =>
        cb({
          get: (ref: MockDoc) => ref.get(),
          set: (ref: Ref, data: Data) => {
            writes.push(`txn-set:${ref.path}`);
            batchSets.push({ path: ref.path, data });
          },
        }),
      batch: () => ({
        set: (ref: Ref, data: Data) => {
          writes.push(`batch-set:${ref.path}`);
          batchSets.push({ path: ref.path, data });
        },
        commit: async () => {
          writes.push('batch-commit');
        },
      }),
    },
    FieldValue: { serverTimestamp: vi.fn(() => 'TIMESTAMP') },
    Timestamp: { fromDate: vi.fn() },
  };
});

import { POST } from '../app/api/checkout/init/route';

const init = (items: Array<{ productId: string; qty: number }>) =>
  POST(
    new Request('http://localhost/api/checkout/init', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer buyer_token' },
      body: JSON.stringify({
        addressId: 'addr1',
        // M6.4 E3a (pre-approved, plan §6.2): each item names its size and pack.
        items: items.map((i) => ({ ...i, sellerId: 'seller1', sizeId: 'standard', packSize: 1 })),
      }),
    })
  );

const orderItems = () =>
  batchSets.filter((s) => s.path.startsWith('orders/')).flatMap((s) => s.data.items as Data[]);

beforeEach(() => {
  vi.clearAllMocks();
  batchSets.length = 0;
  writes.length = 0;
});

describe('checkout/init — the price comes from productPricePaise', () => {
  it('pricePaise wins over a conflicting legacy price', async () => {
    const res = await init([{ productId: 'p_paise', qty: 2 }]);

    expect(res.status).toBe(200);
    expect((await res.json()).amountPaise).toBe(2020);
    // M6.4 E2 (pre-approved, plan §6.2): the item also keeps its GST rate, line total and commission base.
    // v0.7.0 (pre-approved change 1): the commission base left the item (it is private).
    expect(orderItems()).toEqual([
      // M6.4 E3a (pre-approved, plan §6.2): + the size and pack snapshots.
      { productId: 'p_paise', nameSnapshot: 'Paise wins', sizeId: 'standard', sizeLabelSnapshot: 'Standard', unitPricePaiseSnapshot: 1010, packSize: 1, pricePaiseSnapshot: 1010, qty: 2, gstBp: 0, lineTotalPaise: 2020 },
    ]);
  });

  // Rewritten in B7 under the approved exception (ii): P6 step 3 removed the
  // legacy fallback, so a price-only product can no longer be bought.
  it('a legacy price-only product has no price after step 3 → 400, before any write', async () => {
    const res = await init([{ productId: 'p_legacy', qty: 1 }]);

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'Product Legacy float has no valid price' });
    expect(writes).toEqual([]);
  });

  it('a product with no valid price → 400, before any write', async () => {
    const res = await init([
      { productId: 'p_paise', qty: 1 },
      { productId: 'p_noprice', qty: 1 },
    ]);

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'Product No price has no valid price' });
    expect(writes).toEqual([]);
  });
});

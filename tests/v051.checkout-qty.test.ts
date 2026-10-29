import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * v0.5.1 fix 2 (SI-26) — `POST /api/checkout/init` takes whole-number
 * quantities from 1 to 999 only. Anything else is 400 "Invalid quantity for
 * {product}", before any stock or price maths, and nothing is written.
 */

type Data = Record<string, unknown>;
type Ref = { id: string; path: string };

const writes: string[] = [];
const batchSets: Array<{ path: string; data: Data }> = [];

vi.mock('@/lib/firebase-admin', () => {
  const docData = (col: string, id: string): Data | undefined => {
    if (col === 'users') return { roles: ['client'], status: 'active', sponsorId: null };
    if (col === 'addresses') {
      return { name: 'Cleo', street: '1 Test Road', city: 'Pune', state: 'MH', postalCode: '411001', country: 'India', phone: '9999999999' };
    }
    // M6.4 E2 (pre-approved fixture, plan §6.2): a sellable product has a GST rate.
    // M6.4 E3a (pre-approved fixture, plan §6.2): sizes and offers.
    if (col === 'products' && id === 'p1') return { name: 'Seed', active: true, gstBp: 0, sizes: [{ id: 'standard', amount: null, unit: null, label: 'Standard', pricePaise: 1010 }] };
    // v0.7.0 (pre-approved change 2): the size has a base price.
    if (col === 'productCosts' && id === 'p1') return { sizes: { standard: 1010 } };
    // Plenty of stock, so a refusal is never a stock refusal.
    if (col === 'productListings') return { active: true, offers: { standard: { packSize: 1, availablePacks: 5000, active: true } } };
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
      collection: (col: string) => ({ doc: (id?: string) => makeDoc(col, id ?? `gen${++generated}`) }),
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

const init = (qty: unknown) =>
  POST(
    new Request('http://localhost/api/checkout/init', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer buyer_token' },
      // M6.4 E3a (pre-approved, plan §6.2): the item names its size and pack.
      body: JSON.stringify({ addressId: 'addr1', items: [{ productId: 'p1', sellerId: 'seller1', sizeId: 'standard', packSize: 1, qty }] }),
    })
  );

beforeEach(() => {
  writes.length = 0;
  batchSets.length = 0;
});

describe('v0.5.1 fix 2 — checkout quantities are whole numbers from 1 to 999', () => {
  it.each([1.5, 'abc', 0, -1, 1000, '2', null, Number.MAX_SAFE_INTEGER + 2])(
    'qty %j → 400 "Invalid quantity for Seed", nothing written',
    async (qty) => {
      const res = await init(qty);
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: 'Invalid quantity for Seed' });
      expect(writes).toEqual([]);
    }
  );

  it('qty 2 still works: one purchase and one order, priced in integer paise', async () => {
    const res = await init(2);
    expect(res.status).toBe(200);
    expect((await res.json()).amountPaise).toBe(2020);
    // v0.5.3 fix 7 (pre-approved): written in the transaction (was 'batch-set:').
    // v0.7.0 (owner decision S1, 2026-10-28): + the order's private commission record.
    expect(writes.filter((w) => w.startsWith('txn-set:')).map((w) => w.split('/')[0])).toEqual([
      'txn-set:purchases',
      'txn-set:orders',
      'txn-set:orderCommissionBases',
    ]);
    const order = batchSets.find((s) => s.path.startsWith('orders/'))!;
    // M6.4 E2 (pre-approved, plan §6.2): the item also keeps its GST rate, line total and commission base.
    // v0.7.0 (pre-approved change 1): the commission base left the item (it is private).
    expect(order.data.items).toEqual([
      // M6.4 E3a (pre-approved, plan §6.2): + the size and pack snapshots.
      { productId: 'p1', nameSnapshot: 'Seed', sizeId: 'standard', sizeLabelSnapshot: 'Standard', unitPricePaiseSnapshot: 1010, packSize: 1, pricePaiseSnapshot: 1010, qty: 2, gstBp: 0, lineTotalPaise: 2020 },
    ]);
  });

  it('the bounds 1 and 999 are accepted', async () => {
    expect((await init(1)).status).toBe(200);
    expect((await init(999)).status).toBe(200);
  });
});

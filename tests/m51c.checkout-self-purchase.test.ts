import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * M5.1c P1 (§4.11) — `POST /api/checkout/init` refuses a self-purchase.
 *
 * A client selling a product could buy it from themselves. Nothing stopped it,
 * and the result was a real order that paid the buyer commission on their own
 * purchase — the sponsor chain starts at the seller, who was also the buyer.
 *
 * The check sits immediately after body validation and **before any Firestore
 * access**, so these tests assert something stronger than a status code: with a
 * self-item in the cart the mocked database records **zero reads and zero
 * writes**. That is what makes the refusal cheap and unambiguous.
 */

type Snap = { exists: boolean; id: string; data: () => Record<string, unknown> | undefined };
type Ref = { path?: string } | undefined;
type MockDoc = {
  id: string;
  path: string;
  get: () => Promise<Snap>;
  set: (...a: unknown[]) => void;
  update: (...a: unknown[]) => void;
  collection: (sub: string) => { doc: (subId: string) => MockDoc };
};

/** Every Firestore access the route makes, in order. */
const dbCalls: string[] = [];
const writes: string[] = [];

vi.mock('@/lib/firebase-admin', () => {
  const addressDoc = {
    exists: true,
    id: 'addr1',
    data: () => ({
      name: 'Cleo Client',
      street: '1 Test Road',
      city: 'Pune',
      state: 'MH',
      postalCode: '411001',
      country: 'India',
      phone: '9999999999',
      isDefault: true,
    }),
  };

  // v0.5.3 fix 7 (pre-approved): the documents, shared by the plain reads and
  // the transaction's reads, which now carry the checkout (the transaction
  // used to see nothing).
  const snapOf = (col: string, id: string): Snap => {
    if (col === 'users') {
      return { exists: true, id, data: () => ({ roles: ['client'], status: 'active', name: 'Cleo' }) };
    }
    if (col === 'addresses') return addressDoc;
    if (col === 'products') {
      // M6.4 E2 (pre-approved fixture, plan §6.2): a sellable product has a GST rate.
      // M6.4 E3a (pre-approved fixture, plan §6.2): sizes and offers.
      return { exists: true, id, data: () => ({ name: 'Seed', active: true, gstBp: 0, sizes: [{ id: 'standard', amount: null, unit: null, label: 'Standard', pricePaise: 10000 }] }) };
    }
    // v0.7.0 (pre-approved change 2): the size has a base price.
    if (col === 'productCosts') return { exists: true, id, data: () => ({ sizes: { standard: 10000 } }) };
    if (col === 'productListings') {
      return {
        exists: true,
        id,
        data: () => ({ active: true, offers: { standard: { packSize: 1, availablePacks: 10, active: true } }, sellerId: id.split('_')[1], sellerName: 'Sam Seller' }),
      };
    }
    return { exists: false, id, data: () => undefined };
  };

  const makeDoc = (col: string, id: string): MockDoc => ({
    id,
    path: `${col}/${id}`,
    get: async () => {
      dbCalls.push(`get:${col}/${id}`);
      return snapOf(col, id);
    },
    set: (...a: unknown[]) => {
      writes.push(`set:${col}/${id}`);
      void a;
    },
    update: (...a: unknown[]) => {
      writes.push(`update:${col}/${id}`);
      void a;
    },
    collection: (sub: string) => ({ doc: (subId: string) => makeDoc(sub, subId) }),
  });

  const db = {
    collection: (col: string) => ({
      doc: (id?: string) => makeDoc(col, id ?? 'generated'),
      where: () => ({
        get: async () => {
          dbCalls.push(`query:${col}`);
          return { docs: [], empty: true, forEach: () => {} };
        },
      }),
    }),
    // The normal-cart cases run on past the guard; give them enough of a database
    // to finish quietly, so a real failure is not buried in noise.
    batch: () => ({
      set: (ref: Ref) => writes.push(`batch-set:${ref?.path}`),
      update: (ref: Ref) => writes.push(`batch-update:${ref?.path}`),
      commit: async () => {
        writes.push('batch-commit');
      },
    }),
    runTransaction: async (cb: (txn: unknown) => unknown) => {
      dbCalls.push('runTransaction');
      return cb({
        get: async (ref: Ref) => {
          dbCalls.push(`txn-get:${ref?.path}`);
          const [col, id] = String(ref?.path).split('/');
          return snapOf(col, id);
        },
        set: (ref: Ref) => writes.push(`txn-set:${ref?.path}`),
        update: (ref: Ref) => writes.push(`txn-update:${ref?.path}`),
      });
    },
  };

  return {
    auth: {
      verifyIdToken: vi.fn(async (token: string) => {
        const map: Record<string, string> = {
          client_token: 'client1',
          seller_token: 'seller1',
        };
        if (map[token]) return { uid: map[token] };
        throw new Error('Invalid token');
      }),
    },
    db,
    FieldValue: { serverTimestamp: vi.fn(() => 'TIMESTAMP'), increment: vi.fn((n: number) => ({ _inc: n })) },
    Timestamp: { fromDate: vi.fn() },
  };
});

// M6.4 E3a (pre-approved, plan §6.2): every request item names its size and pack.
import { POST } from '../app/api/checkout/init/route';

const post = (token: string, body: unknown) =>
  POST(
    new Request('http://localhost/api/checkout/init', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    })
  );

beforeEach(() => {
  vi.clearAllMocks();
  dbCalls.length = 0;
  writes.length = 0;
});

describe('a self-purchase is refused, before Firestore is touched', () => {
  it('buyer === seller gives 400 SELF_PURCHASE', async () => {
    const res = await post('client_token', {
      addressId: 'addr1',
      items: [{ productId: 'p1', sellerId: 'client1', sizeId: 'standard', packSize: 1, qty: 1 }],
    });

    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.code).toBe('SELF_PURCHASE');
    expect(body.error).toBe("You can't buy your own listing.");
  });

  it('records ZERO Firestore reads: no address, user, product or listing is read', async () => {
    await post('client_token', {
      addressId: 'addr1',
      items: [{ productId: 'p1', sellerId: 'client1', sizeId: 'standard', packSize: 1, qty: 1 }],
    });

    expect(dbCalls).toEqual([]);
  });

  it('records ZERO writes, and never opens a transaction', async () => {
    await post('client_token', {
      addressId: 'addr1',
      items: [{ productId: 'p1', sellerId: 'client1', sizeId: 'standard', packSize: 1, qty: 1 }],
    });

    expect(writes).toEqual([]);
    expect(dbCalls).not.toContain('runTransaction');
  });

  it('a mixed cart with one self-item is refused as a whole', async () => {
    const res = await post('client_token', {
      addressId: 'addr1',
      items: [
        { productId: 'p1', sellerId: 'seller9', sizeId: 'standard', packSize: 1, qty: 2 },
        { productId: 'p2', sellerId: 'client1', sizeId: 'standard', packSize: 1, qty: 1 }, // the caller's own
        { productId: 'p3', sellerId: 'seller8', sizeId: 'standard', packSize: 1, qty: 1 },
      ],
    });

    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe('SELF_PURCHASE');
    expect(dbCalls).toEqual([]);
    expect(writes).toEqual([]);
  });

  it('the self-item is caught wherever it sits in the cart', async () => {
    for (const items of [
      [{ productId: 'p1', sellerId: 'client1', sizeId: 'standard', packSize: 1, qty: 1 }, { productId: 'p2', sellerId: 's2', sizeId: 'standard', packSize: 1, qty: 1 }],
      [{ productId: 'p1', sellerId: 's2', sizeId: 'standard', packSize: 1, qty: 1 }, { productId: 'p2', sellerId: 'client1', sizeId: 'standard', packSize: 1, qty: 1 }],
    ]) {
      dbCalls.length = 0;
      writes.length = 0;
      const res = await post('client_token', { addressId: 'addr1', items });
      expect(res.status).toBe(400);
      expect(writes).toEqual([]);
    }
  });

  it('the check is per caller: the same cart is fine for a different buyer', async () => {
    const items = [{ productId: 'p1', sellerId: 'client1', sizeId: 'standard', packSize: 1, qty: 1 }];

    // seller1 buying client1's listing is an ordinary purchase.
    const res = await post('seller_token', { addressId: 'addr1', items });
    expect(res.status).not.toBe(400);
  });
});

describe('a normal cart is unaffected', () => {
  it('proceeds past the self-purchase check and reads the address', async () => {
    const res = await post('client_token', {
      addressId: 'addr1',
      items: [{ productId: 'p1', sellerId: 'seller9', sizeId: 'standard', packSize: 1, qty: 1 }],
    });

    // Whatever the rest of the route does, it got past the guard. v0.5.3 fix 7
    // (pre-approved; was: the address read first): the caller's pre-check is
    // the first thing after it, and in the transaction the caller comes before
    // the address.
    expect(dbCalls.length).toBeGreaterThan(0);
    expect(dbCalls[0]).toBe('get:users/client1');
    expect(dbCalls.slice(1, 4)).toEqual(['runTransaction', 'txn-get:users/client1', 'txn-get:addresses/addr1']);

    const body = await res.json();
    expect(body.code).not.toBe('SELF_PURCHASE');
  });

  it('body validation still runs first: no items is still 400 without the new code', async () => {
    const res = await post('client_token', { addressId: 'addr1', items: [] });
    expect(res.status).toBe(400);

    const body = await res.json();
    expect(body.code).not.toBe('SELF_PURCHASE');
    expect(body.error).toBe('Missing items or address');
    expect(dbCalls).toEqual([]);
  });

  it('an item with no sellerId is not mistaken for a self-item', async () => {
    const res = await post('client_token', {
      addressId: 'addr1',
      items: [{ productId: 'p1', sizeId: 'standard', packSize: 1, qty: 1 }],
    });

    expect((await res.json()).code).not.toBe('SELF_PURCHASE');
  });

  it('an unauthenticated request is still 401, before any of this', async () => {
    const res = await POST(
      new Request('http://localhost/api/checkout/init', { method: 'POST', body: '{}' })
    );
    expect(res.status).toBe(401);
    expect(dbCalls).toEqual([]);
  });
});

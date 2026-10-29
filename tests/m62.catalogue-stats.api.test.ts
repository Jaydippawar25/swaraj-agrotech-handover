import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { Query, Timestamp, type Firestore } from 'firebase-admin/firestore';

/**
 * M6.2 CR-2 — catalogue statistics (plan §2, §6; SI-20), against the Firestore
 * emulator (project `demo-m62-catalogue-stats`) with the real route and server
 * module: units in 30 days; repeat buyers in 90 days by distinct checkout;
 * paid orders only; the window edges; counts only in the response; who may
 * call it; the 6-hour cache; the document cap; failures never zeros.
 *
 * Time-dependent cases call `getCatalogueStats(now)` with an explicit `now`, so
 * the edges and the cache age are exact without faking the clock.
 */

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

vi.mock('@/lib/firebase-admin', async () =>
  (await import('./helpers/emulator-admin')).emulatorAdmin('demo-m62-catalogue-stats', {
    client_token: 'c1',
    both_token: 'ac1',
    admin_token: 'a1',
    super_token: 'sa1',
    suspended_token: 's1',
  })
);

import { db as mockedDb } from '@/lib/firebase-admin';
import { reseed } from './helpers/emulator-admin';
import { GET } from '../app/api/catalogue/stats/route';
import { getCatalogueStats, STATS_CACHE_MS } from '@/lib/catalogue/stats-server';

const db = mockedDb as unknown as Firestore;
const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;

const USERS: Array<[string, string, Record<string, unknown>]> = [
  ['users', 'c1', { roles: ['client'], status: 'active', name: 'Cleo Client' }],
  ['users', 'ac1', { roles: ['admin', 'client'], status: 'active', name: 'Cass Both' }],
  ['users', 'a1', { roles: ['admin'], status: 'active', name: 'Ada Admin' }],
  ['users', 'sa1', { roles: ['superadmin'], status: 'active', name: 'Sam Super' }],
  ['users', 's1', { roles: ['client'], status: 'suspended', name: 'Sus Pended' }],
];

let seq = 0;
/** An order in the shape checkout writes, with names that must never leak. */
function order(
  createdAtMillis: number,
  opts: { buyer: string; purchase: string; seller?: string; status?: string; items: Array<[productId: string, qty: number]> }
): [string, string, Record<string, unknown>] {
  seq += 1;
  return [
    'orders',
    `o${seq}`,
    {
      purchaseId: opts.purchase,
      buyerId: opts.buyer,
      buyerName: `Buyer ${opts.buyer}`,
      sellerId: opts.seller ?? 'seller_one',
      sellerName: `Seller ${opts.seller ?? 'seller_one'}`,
      status: opts.status ?? 'paid',
      deliveryStatus: 'pending',
      amountPaise: 1000,
      createdAt: Timestamp.fromMillis(createdAtMillis),
      updatedAt: Timestamp.fromMillis(createdAtMillis),
      items: opts.items.map(([productId, qty]) => ({ productId, qty, nameSnapshot: `Name of ${productId}`, pricePaiseSnapshot: 500 })),
    },
  ];
}

async function seed(entries: Array<[string, string, Record<string, unknown>]>) {
  await reseed(db, ['users', 'orders', 'catalogueStats'], [...USERS, ...entries]);
}

async function call(token: string) {
  const res = await GET(new Request('http://localhost/api/catalogue/stats', { headers: token ? { Authorization: `Bearer ${token}` } : {} }));
  const text = await res.text();
  return { status: res.status, headers: res.headers, text, body: JSON.parse(text) as Record<string, unknown> };
}

beforeEach(() => {
  seq = 0;
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('units in the last 30 days', () => {
  it('sums item quantities over paid orders, across orders and items', async () => {
    const now = Date.now();
    await seed([
      order(now - 1 * DAY, { buyer: 'b1', purchase: 'p1', items: [['seeds', 3], ['tools', 1]] }),
      order(now - 2 * DAY, { buyer: 'b2', purchase: 'p2', items: [['seeds', 2]] }),
    ]);
    const stats = await getCatalogueStats(now);
    expect(stats.products.seeds.unitsSold30d).toBe(5);
    expect(stats.products.tools.unitsSold30d).toBe(1);
  });

  it('counts only paid orders: pending, failed, cancelled and refunded do not count', async () => {
    const now = Date.now();
    await seed([
      order(now - DAY, { buyer: 'b1', purchase: 'p1', items: [['seeds', 1]] }),
      ...['pending', 'failed', 'cancelled', 'refunded'].map((status, i) =>
        order(now - DAY, { buyer: `x${i}`, purchase: `px${i}`, status, items: [['seeds', 10]] })
      ),
      order(now - DAY, { buyer: 'y', purchase: 'py', status: 'refunded', items: [['onlyrefunded', 4]] }),
    ]);
    const stats = await getCatalogueStats(now);
    expect(stats.products.seeds).toEqual({ unitsSold30d: 1, repeatBuyers90d: 0 });
    expect(stats.products.onlyrefunded).toBeUndefined();
  });

  it('the 30-day edge: exactly 30 days ago counts, a millisecond earlier does not', async () => {
    const now = Date.now();
    await seed([
      order(now - 30 * DAY, { buyer: 'b1', purchase: 'p1', items: [['edge', 2]] }),
      order(now - 30 * DAY - 1, { buyer: 'b2', purchase: 'p2', items: [['edge', 7]] }),
    ]);
    const stats = await getCatalogueStats(now);
    expect(stats.products.edge.unitsSold30d).toBe(2);
  });
});

describe('repeat buyers in the last 90 days', () => {
  it('one buyer in two checkouts counts once; two buyers with one checkout each do not count', async () => {
    const now = Date.now();
    await seed([
      order(now - 1 * DAY, { buyer: 'b1', purchase: 'p1', items: [['seeds', 1]] }),
      order(now - 40 * DAY, { buyer: 'b1', purchase: 'p2', items: [['seeds', 1]] }),
      order(now - 50 * DAY, { buyer: 'b1', purchase: 'p3', items: [['seeds', 1]] }),
      order(now - 2 * DAY, { buyer: 'b2', purchase: 'p4', items: [['tools', 1]] }),
      order(now - 3 * DAY, { buyer: 'b3', purchase: 'p5', items: [['tools', 1]] }),
    ]);
    const stats = await getCatalogueStats(now);
    expect(stats.products.seeds.repeatBuyers90d).toBe(1);
    expect(stats.products.tools.repeatBuyers90d).toBe(0);
  });

  it('the same product from two sellers in one checkout is not a repeat; two checkouts are', async () => {
    const now = Date.now();
    await seed([
      // One checkout (p1), two seller orders.
      order(now - DAY, { buyer: 'b1', purchase: 'p1', seller: 's1', items: [['seeds', 1]] }),
      order(now - DAY, { buyer: 'b1', purchase: 'p1', seller: 's2', items: [['seeds', 1]] }),
      // Two checkouts.
      order(now - DAY, { buyer: 'b2', purchase: 'p2', seller: 's1', items: [['tools', 1]] }),
      order(now - 5 * DAY, { buyer: 'b2', purchase: 'p3', seller: 's2', items: [['tools', 1]] }),
    ]);
    const stats = await getCatalogueStats(now);
    expect(stats.products.seeds.repeatBuyers90d).toBe(0);
    expect(stats.products.tools.repeatBuyers90d).toBe(1);
  });

  it('a refunded second checkout does not make a repeat buyer', async () => {
    const now = Date.now();
    await seed([
      order(now - DAY, { buyer: 'b1', purchase: 'p1', items: [['seeds', 1]] }),
      order(now - 2 * DAY, { buyer: 'b1', purchase: 'p2', status: 'refunded', items: [['seeds', 1]] }),
    ]);
    expect((await getCatalogueStats(now)).products.seeds.repeatBuyers90d).toBe(0);
  });

  it('the 90-day edge: exactly 90 days ago counts, a millisecond earlier does not', async () => {
    const now = Date.now();
    await seed([
      order(now - DAY, { buyer: 'b1', purchase: 'p1', items: [['in', 1]] }),
      order(now - 90 * DAY, { buyer: 'b1', purchase: 'p2', items: [['in', 1]] }),
      order(now - DAY, { buyer: 'b2', purchase: 'p3', items: [['out', 1]] }),
      order(now - 90 * DAY - 1, { buyer: 'b2', purchase: 'p4', items: [['out', 1]] }),
    ]);
    const stats = await getCatalogueStats(now);
    expect(stats.products.in.repeatBuyers90d).toBe(1);
    expect(stats.products.out.repeatBuyers90d).toBe(0);
  });

  it('products with both counts at zero are left out', async () => {
    const now = Date.now();
    await seed([order(now - 60 * DAY, { buyer: 'b1', purchase: 'p1', items: [['old', 3]] })]);
    expect((await getCatalogueStats(now)).products).toEqual({});
  });
});

describe('GET /api/catalogue/stats — access and response', () => {
  beforeEach(async () => {
    const now = Date.now();
    await seed([
      order(now - DAY, { buyer: 'buyer_alpha', purchase: 'purchase_1', seller: 'seller_beta', items: [['seeds', 2]] }),
      order(now - 10 * DAY, { buyer: 'buyer_alpha', purchase: 'purchase_2', seller: 'seller_gamma', items: [['seeds', 1]] }),
    ]);
  });

  it('an active client gets { computedAt, products }, private and not stored', async () => {
    const { status, body, headers } = await call('client_token');
    expect(status).toBe(200);
    expect(Object.keys(body).sort()).toEqual(['computedAt', 'products']);
    expect(typeof body.computedAt).toBe('string');
    expect(body.products).toEqual({ seeds: { unitsSold30d: 3, repeatBuyers90d: 1 } });
    expect(headers.get('Cache-Control')).toBe('private, no-store');
  });

  it('an admin who is also a client may call it', async () => {
    expect((await call('both_token')).status).toBe(200);
  });

  it('admin-only, superadmin-only and suspended callers are refused; no token is 401', async () => {
    expect((await call('admin_token')).status).toBe(403);
    expect((await call('super_token')).status).toBe(403);
    const suspended = await call('suspended_token');
    expect(suspended.status).toBe(403);
    expect(suspended.body.code).toBe('ACCOUNT_SUSPENDED');
    expect((await call('')).status).toBe(401);
  });

  it('holds no buyer or seller id or name anywhere (SI-20), and neither does the cache', async () => {
    const { text } = await call('client_token');
    // The seeded ids and names, and the order fields that would carry them.
    const forbidden = [
      'buyer_alpha', 'seller_beta', 'seller_gamma', 'purchase_1', 'purchase_2', 'Buyer buyer_alpha',
      'Seller seller_beta', 'Name of seeds', 'Cleo Client', 'c1',
      'buyerId', 'sellerId', 'buyerName', 'sellerName', 'purchaseId', 'nameSnapshot',
    ];
    for (const needle of forbidden) expect(text, needle).not.toContain(needle);
    const cache = JSON.stringify((await db.collection('catalogueStats').doc('current').get()).data());
    for (const needle of forbidden) expect(cache, needle).not.toContain(needle);
  });
});

describe('the 6-hour cache', () => {
  it('is reused within 6 hours, and recomputed after', async () => {
    const t0 = Date.now() - 12 * HOUR;
    await seed([order(t0 - DAY, { buyer: 'b1', purchase: 'p1', items: [['seeds', 1]] })]);

    const first = await getCatalogueStats(t0);
    expect(first.products.seeds.unitsSold30d).toBe(1);
    const cached = await db.collection('catalogueStats').doc('current').get();
    expect((cached.data()!.computedAt as Timestamp).toMillis()).toBe(t0);
    expect(cached.data()!.products).toEqual({ seeds: { unitsSold30d: 1, repeatBuyers90d: 0 } });

    // A new sale after the cache was written.
    await db.collection('orders').doc('late').set(order(t0 + HOUR, { buyer: 'b2', purchase: 'p2', items: [['seeds', 4]] })[2]);

    const within = await getCatalogueStats(t0 + STATS_CACHE_MS - 1);
    expect(within).toEqual(first);

    const after = await getCatalogueStats(t0 + STATS_CACHE_MS);
    expect(after.products.seeds.unitsSold30d).toBe(5);
    expect(after.computedAt).toBe(new Date(t0 + STATS_CACHE_MS).toISOString());
    const rewritten = await db.collection('catalogueStats').doc('current').get();
    expect((rewritten.data()!.computedAt as Timestamp).toMillis()).toBe(t0 + STATS_CACHE_MS);
  });

  it('a cache from the future or with a malformed shape is recomputed', async () => {
    const now = Date.now();
    await seed([order(now - DAY, { buyer: 'b1', purchase: 'p1', items: [['seeds', 2]] })]);
    await db.collection('catalogueStats').doc('current').set({ computedAt: Timestamp.fromMillis(now + HOUR), products: { seeds: { unitsSold30d: 99, repeatBuyers90d: 0 } } });
    expect((await getCatalogueStats(now)).products.seeds.unitsSold30d).toBe(2);
    await db.collection('catalogueStats').doc('current').set({ computedAt: 'yesterday', products: [] });
    expect((await getCatalogueStats(now)).products.seeds.unitsSold30d).toBe(2);
  });
});

describe('the document cap and failures', () => {
  it('over the cap is 422 RANGE_TOO_LARGE, and no order is read', async () => {
    await seed([]);
    const aggregateProto = Object.getPrototypeOf(db.collection('orders').count());
    vi.spyOn(aggregateProto, 'get').mockResolvedValue({ data: () => ({ count: 20001 }) } as never);
    const read = vi.spyOn(Query.prototype, 'get');
    const { status, body } = await call('client_token');
    expect(status).toBe(422);
    expect(body).toMatchObject({ code: 'RANGE_TOO_LARGE', collection: 'orders', count: 20001 });
    expect(read).not.toHaveBeenCalled();
  });

  it('a failed query is a 500 with a message, never zeros', async () => {
    await seed([]);
    vi.spyOn(Query.prototype, 'get').mockRejectedValue(new Error('UNAVAILABLE: the backend is down'));
    const aggregateProto = Object.getPrototypeOf(db.collection('orders').count());
    vi.spyOn(aggregateProto, 'get').mockResolvedValue({ data: () => ({ count: 3 }) } as never);
    const { status, body } = await call('client_token');
    expect(status).toBe(500);
    expect(body.code).toBe('QUERY_FAILED');
    expect(body.products).toBeUndefined();
  });

  it('a corrupt order (no buyer) is a 500, never a silent zero', async () => {
    const now = Date.now();
    const [col, id, data] = order(now - DAY, { buyer: 'b1', purchase: 'p1', items: [['seeds', 1]] });
    delete (data as Record<string, unknown>).buyerId;
    await seed([[col, id, data]]);
    const { status, body } = await call('client_token');
    expect(status).toBe(500);
    expect(body.code).toBe('REPORT_DATA_INVALID');
  });
});

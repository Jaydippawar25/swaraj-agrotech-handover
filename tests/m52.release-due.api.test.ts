import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fake, ts, type Data } from './helpers/fake-firestore';

vi.mock('@/lib/firebase-admin', async () => await import('./helpers/fake-firestore'));

import { GET, POST } from '../app/api/admin/orders/release-due/route';

/**
 * M5.2 B4 — `/api/admin/orders/release-due` (plan §4.1, Q2a, Q3a).
 *
 * GET counts and writes nothing. POST releases due orders — `shippedAt` past
 * the cutoff, or (the fallback) no `shippedAt` and `updatedAt` past it — each in
 * its own transaction, caller first (SI-7), re-checked on fresh data, at most
 * 200 per call.
 */

const DAY = 24 * 60 * 60 * 1000;
const daysAgo = (n: number) => ts(Date.now() - n * DAY);

const shipped = (extra: Data): Data => ({
  buyerId: 'buyer1',
  sellerId: 'seller1',
  status: 'paid',
  deliveryStatus: 'shipped',
  items: [{ productId: 'p1', nameSnapshot: 'Seed', pricePaiseSnapshot: 1000, qty: 1 }],
  amountPaise: 1000,
  ...extra,
});

function seed() {
  fake.reset();
  fake.tokens = { admin_token: 'admin1', super_token: 'super1', client_token: 'client1', suspended_token: 'sus1' };
  fake.seed('users/admin1', { roles: ['admin'], status: 'active' });
  fake.seed('users/super1', { roles: ['superadmin'], status: 'active' });
  fake.seed('users/client1', { roles: ['client'], status: 'active' });
  fake.seed('users/sus1', { roles: ['admin'], status: 'suspended' });

  fake.seed('orders/r_due', shipped({ shippedAt: daysAgo(8), updatedAt: daysAgo(8) }));
  fake.seed('orders/r_recent', shipped({ shippedAt: daysAgo(2), updatedAt: daysAgo(2) }));
  fake.seed('orders/r_legacy_due', shipped({ updatedAt: daysAgo(10) }));
  fake.seed('orders/r_legacy_recent', shipped({ updatedAt: daysAgo(0.5) }));
  fake.seed('orders/r_pending', { ...shipped({ updatedAt: daysAgo(30) }), deliveryStatus: 'pending' });
  fake.seed('orders/r_unpaid', { ...shipped({ shippedAt: daysAgo(30) }), status: 'pending' });
}

const get = (token: string) =>
  GET(new Request('http://localhost/api/admin/orders/release-due', { headers: { Authorization: `Bearer ${token}` } }));
const post = (token: string) =>
  POST(
    new Request('http://localhost/api/admin/orders/release-due', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    })
  );

const statusOf = (id: string) => fake.docs.get(`orders/${id}`)?.deliveryStatus;

beforeEach(seed);

describe('release-due GET — counts, writes nothing', () => {
  it('counts both queries, reports the fallback, and uses the default of 7 days', async () => {
    const res = await get('admin_token');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ due: 2, dueViaFallback: 1, autoConfirmDays: 7 });
    expect(fake.transactions).toBe(0);
    expect(fake.committed).toEqual([]);
  });

  it('runs exactly the two planned queries', async () => {
    await get('admin_token');
    const queries = fake.log.filter((l) => l.startsWith('query:'));
    expect(queries).toHaveLength(2);
    expect(queries[0]).toMatch(/^query:orders\?status==paid&deliveryStatus==shipped&shippedAt<=\d+$/);
    // M6.1 B6 (approved): the fallback now reads only old orders (updatedAt <= cutoff), paged.
    expect(queries[1]).toMatch(/^query:orders\?status==paid&deliveryStatus==shipped&updatedAt<=\d+$/);
  });

  it('follows settings/delivery: with N = 1, the 2-day-old order is due too', async () => {
    fake.seed('settings/delivery', { autoConfirmDays: 1 });
    expect(await (await get('admin_token')).json()).toEqual({ due: 3, dueViaFallback: 1, autoConfirmDays: 1 });
  });

  it('a superadmin may read it; a client and a suspended admin may not', async () => {
    expect((await get('super_token')).status).toBe(200);
    expect((await get('client_token')).status).toBe(403);
    expect((await get('suspended_token')).status).toBe(403);
  });
});

describe('release-due POST — releases', () => {
  it('releases exactly the due orders as "system", recording the admin who ran it', async () => {
    const res = await post('admin_token');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      released: 2, releasedViaFallback: 1, skipped: 0, errors: [], remaining: 0, autoConfirmDays: 7,
    });

    expect(statusOf('r_due')).toBe('delivered');
    expect(statusOf('r_legacy_due')).toBe('delivered');
    expect(statusOf('r_recent')).toBe('shipped');
    expect(statusOf('r_legacy_recent')).toBe('shipped');
    expect(statusOf('r_pending')).toBe('pending');

    for (const id of ['r_due', 'r_legacy_due']) {
      expect(fake.docs.get(`orders/${id}`)).toMatchObject({
        deliveredBy: 'system', deliveredByUid: 'admin1', deliveredAt: 'TIMESTAMP',
      });
    }
  });

  it('each order is its own transaction, and each reads the caller first', async () => {
    await post('admin_token');
    expect(fake.transactions).toBe(2);
    const txnReads = fake.txnLog().filter((l) => l.startsWith('txn-get:users/') || l.startsWith('txn-get:orders/'));
    expect(txnReads).toEqual([
      'txn-get:users/admin1', 'txn-get:orders/r_due',
      'txn-get:users/admin1', 'txn-get:orders/r_legacy_due',
    ]);
  });

  it('a re-run is a no-op', async () => {
    await post('admin_token');
    const committed = fake.committed.length;
    const res = await post('admin_token');
    expect(await res.json()).toMatchObject({ released: 0, skipped: 0, remaining: 0 });
    expect(fake.committed.length).toBe(committed);
  });

  it('re-checks inside the transaction: an order confirmed in the meantime is skipped', async () => {
    fake.beforeTxn = (n) => {
      if (n === 1) fake.seed('orders/r_due', { ...fake.docs.get('orders/r_due')!, deliveryStatus: 'delivered' });
    };
    const body = await (await post('admin_token')).json();
    expect(body).toMatchObject({ released: 1, skipped: 1, errors: [] });
    expect(fake.docs.get('orders/r_due')?.deliveredBy).toBeUndefined();
  });

  it('one failure does not block the others, and the failed order is left untouched', async () => {
    // M6.3 D5 (pre-approved, plan §6.2): the failure moves to the delivery-stats read.
    fake.failReads.add('deliveryStats/order_r_due');
    const body = await (await post('admin_token')).json();
    expect(body.released).toBe(1);
    expect(body.errors).toEqual([
      { orderId: 'r_due', error: 'injected failure reading deliveryStats/order_r_due' },
    ]);
    expect(statusOf('r_due')).toBe('shipped');
    expect(statusOf('r_legacy_due')).toBe('delivered');
  });

  it('caps a run at 200 orders and reports the remainder', async () => {
    for (let i = 0; i < 205; i++) {
      fake.seed(`orders/bulk_${String(i).padStart(3, '0')}`, shipped({ shippedAt: daysAgo(9) }));
    }
    const first = await (await post('admin_token')).json();
    expect(first.released).toBe(200);
    expect(first.remaining).toBe(207 - 200);

    const second = await (await post('admin_token')).json();
    expect(second.released).toBe(7);
    expect(second.remaining).toBe(0);
  });

  it('a client and a suspended admin are refused, with no transaction and no write', async () => {
    expect((await post('client_token')).status).toBe(403);
    expect((await post('suspended_token')).status).toBe(403);
    expect(fake.transactions).toBe(0);
    expect(fake.committed).toEqual([]);
  });

  it('an admin demoted mid-run is stopped by the in-transaction caller read (SI-7)', async () => {
    fake.beforeTxn = () => fake.seed('users/admin1', { roles: ['client'], status: 'active' });
    const res = await post('admin_token');
    expect(res.status).toBe(403);
    expect(fake.committed).toEqual([]);
  });

  it('an invalid stored autoConfirmDays fails closed: 503, nothing released', async () => {
    fake.seed('settings/delivery', { autoConfirmDays: 2.5 });
    const res = await post('admin_token');
    expect(res.status).toBe(503);
    expect((await res.json()).code).toBe('DELIVERY_CONFIG_INVALID');
    expect(fake.committed).toEqual([]);
  });
});

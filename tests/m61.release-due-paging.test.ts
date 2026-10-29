import { describe, it, expect, beforeAll, vi } from 'vitest';
import { Query, Timestamp, type Firestore } from 'firebase-admin/firestore';

/**
 * M6.1 B6 — release-due's fallback, paged (plan §5.1 R6, Rev 8), on the
 * emulator (project `demo-m61-release-due`), with the real route and the real
 * delivery path.
 *
 * The fixture has 230 old shipped orders without `shippedAt` (more than one
 * page of 200), recent ones without it, and orders with `shippedAt` (the
 * direct query). The fallback must release exactly the orders the old
 * unbounded read released, never read the recent ones, count each order once,
 * and leave the delivery path's calls as they were.
 */

vi.mock('@/lib/firebase-admin', async () =>
  (await import('./helpers/emulator-admin')).emulatorAdmin('demo-m61-release-due', { admin_token: 'aa_admin' })
);

// The delivery path, wrapped (not replaced) so its calls can be counted.
vi.mock('@/lib/delivery-server', async () => {
  const actual = await vi.importActual<typeof import('../lib/delivery-server')>('../lib/delivery-server');
  return { ...actual, deliverOrderInTxn: vi.fn(actual.deliverOrderInTxn) };
});

import { db as mockedDb } from '@/lib/firebase-admin';
import { deliverOrderInTxn } from '@/lib/delivery-server';
import { reseed } from './helpers/emulator-admin';
import { GET, POST } from '../app/api/admin/orders/release-due/route';

const db = mockedDb as unknown as Firestore;
const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.now();
const old = (i: number) => Timestamp.fromMillis(NOW - 30 * DAY + i * 1000);
const recent = Timestamp.fromMillis(NOW - DAY);

const call = async (method: 'GET' | 'POST') => {
  const req = new Request('http://localhost/api/admin/orders/release-due', { method, headers: { Authorization: 'Bearer admin_token' } });
  const res = await (method === 'GET' ? GET(req) : POST(req));
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
};

const OLD_FALLBACK = Array.from({ length: 230 }, (_, i) => `old_${String(i).padStart(3, '0')}`);
const RECENT_FALLBACK = Array.from({ length: 5 }, (_, i) => `recent_${i}`);
const DIRECT = Array.from({ length: 10 }, (_, i) => `direct_${i}`);

/** The pre-B6 rule, applied to every paid, shipped order: the reference set. */
async function dueByTheOldRule(): Promise<string[]> {
  const cutoff = NOW - 7 * DAY;
  const all = await db.collection('orders').where('status', '==', 'paid').where('deliveryStatus', '==', 'shipped').get();
  return all.docs
    .filter((d) => {
      const data = d.data();
      const shipped = data.shippedAt as Timestamp | undefined;
      const updated = data.updatedAt as Timestamp | undefined;
      return shipped ? shipped.toMillis() <= cutoff : !!updated && updated.toMillis() <= cutoff;
    })
    .map((d) => d.id)
    .sort();
}

let expectedDue: string[] = [];

beforeAll(async () => {
  const order = (extra: Record<string, unknown>) => ({
    status: 'paid',
    deliveryStatus: 'shipped',
    sellerId: 'seller',
    buyerId: 'buyer',
    amountPaise: 1000,
    items: [{ productId: 'p', qty: 1, pricePaiseSnapshot: 1000 }],
    createdAt: old(0),
    ...extra,
  });
  const entries: Array<[string, string, Record<string, unknown>]> = [
    ['users', 'aa_admin', { roles: ['admin'], status: 'active' }],
    ['settings', 'delivery', { autoConfirmDays: 7 }],
  ];
  OLD_FALLBACK.forEach((id, i) => entries.push(['orders', id, order({ updatedAt: old(i) })]));
  RECENT_FALLBACK.forEach((id) => entries.push(['orders', id, order({ updatedAt: recent })]));
  DIRECT.forEach((id, i) => entries.push(['orders', id, order({ shippedAt: old(i), updatedAt: old(i) })]));
  entries.push(['orders', 'direct_recent', order({ shippedAt: recent, updatedAt: recent })]);
  entries.push(['orders', 'pending_old', order({ deliveryStatus: 'pending', updatedAt: old(1) })]);
  entries.push(['orders', 'unpaid_old', order({ status: 'pending', updatedAt: old(1) })]);
  await reseed(db, ['users', 'settings', 'orders', 'commissions', 'deliveryStats', 'memberActivity', 'sellerTotals'], entries);
  expectedDue = await dueByTheOldRule();
}, 60000);

describe('release-due fallback paging', () => {
  it('the reference set is 230 old fallback orders plus 10 direct ones', () => {
    expect(expectedDue).toEqual([...DIRECT, ...OLD_FALLBACK].sort());
  });

  it('GET counts the same orders as the old rule, each once', async () => {
    const { status, body } = await call('GET');
    expect(status).toBe(200);
    expect(body).toEqual({ due: 240, dueViaFallback: 230, autoConfirmDays: 7 });
  });

  it('recent orders without shippedAt are never read; the fallback reads in pages of 200', async () => {
    const original = Query.prototype.get;
    const returned: string[][] = [];
    const spy = vi.spyOn(Query.prototype, 'get').mockImplementation(async function (this: Query) {
      const snap = await original.call(this);
      returned.push(snap.docs.map((d) => d.id));
      return snap;
    });
    await call('GET');
    spy.mockRestore();
    const read = returned.flat();
    for (const id of [...RECENT_FALLBACK, 'direct_recent', 'pending_old', 'unpaid_old']) expect(read).not.toContain(id);
    // The direct query, then fallback pages of 200 and 40 (the 230 old orders plus the
    // 10 direct ones, whose updatedAt is also old: read, and dropped in memory).
    expect(returned.map((r) => r.length)).toEqual([10, 200, 40]);
  });

  it('POST releases the same orders as before, 200 per call, with a correct remaining', async () => {
    vi.mocked(deliverOrderInTxn).mockClear();
    const first = await call('POST');
    expect(first.body).toMatchObject({ released: 200, skipped: 0, errors: [], remaining: 40 });
    const second = await call('POST');
    expect(second.body).toMatchObject({ released: 40, skipped: 0, errors: [], remaining: 0 });
    expect((first.body.releasedViaFallback as number) + (second.body.releasedViaFallback as number)).toBe(230);
    const third = await call('POST');
    expect(third.body).toMatchObject({ released: 0, remaining: 0 });

    const delivered = await db.collection('orders').where('deliveryStatus', '==', 'delivered').get();
    expect(delivered.docs.map((d) => d.id).sort()).toEqual(expectedDue);

    // The delivery path was called once per released order, exactly as before: system, by the admin.
    const calls = vi.mocked(deliverOrderInTxn).mock.calls;
    expect(calls).toHaveLength(240);
    expect(new Set(calls.map((c) => c[1].orderId)).size).toBe(240);
    for (const c of calls) expect(c[2]).toEqual({ deliveredBy: 'system', deliveredByUid: 'aa_admin' });
  }, 180000);
});

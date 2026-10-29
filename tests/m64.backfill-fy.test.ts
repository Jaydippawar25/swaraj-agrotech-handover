import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest';
import { Timestamp, type Firestore } from 'firebase-admin/firestore';
import { formatReport, openDb, resolveTarget, run } from '../scripts/migrate/backfill-delivery-stats.mjs';
import { recordDeliveryStats } from '../lib/delivery-stats-server';
import type { Order } from '../lib/types';

/**
 * M6.4 E4 — the backfill's yearly totals (plan §2.4.3 approach (a); plan
 * §6.1): a counted marker written before M6.4 (no `fy`) is `fy-missing` and
 * gets its year totals once; an order with no marker gets exactly what the
 * live hook writes, for the financial year of its delivery date; a re-run
 * changes nothing; every write bumps `chainSalesInputs/state.version`.
 *
 * Emulator projects of its own: `demo-m64-backfill-fy` (the backfill) and
 * `demo-m64-backfill-fy-live` (the live hook, for comparison).
 */

const PROJECT = 'demo-m64-backfill-fy';
const LIVE = 'demo-m64-backfill-fy-live';
const TIMEOUT = 30000;
const COLLECTIONS = ['orders', 'deliveryStats', 'memberActivity', 'sellerTotals', 'sellerYearTotals', 'chainSalesInputs'];
const IST = (5 * 60 + 30) * 60 * 1000;

/** 31 Mar 2026 23:00 IST (FY2025-26) and 1 Apr 2026 01:00 IST (FY2026-27). */
const MARCH = Timestamp.fromMillis(Date.UTC(2026, 2, 31, 23) - IST);
const APRIL = Timestamp.fromMillis(Date.UTC(2026, 3, 1, 1) - IST);

const ORDERS: Record<string, Record<string, unknown>> = {
  old1: { buyerId: 'b1', sellerId: 's1', amountPaise: 1000, status: 'paid', deliveryStatus: 'delivered', deliveredAt: MARCH, updatedAt: MARCH },
  old2: { buyerId: 'b2', sellerId: 's1', amountPaise: 2500, status: 'paid', deliveryStatus: 'delivered', deliveredAt: APRIL, updatedAt: APRIL },
  new1: { buyerId: 'b3', sellerId: 's2', amountPaise: 700, status: 'paid', deliveryStatus: 'delivered', deliveredAt: MARCH, updatedAt: MARCH },
  skip: { sellerId: 's2', amountPaise: 100, status: 'paid', deliveryStatus: 'delivered', deliveredAt: APRIL },
};

/** The M6.3 markers (no fy) and their totals, as the live hook left them before M6.4. */
const M63_STATE: Array<[string, string, Record<string, unknown>]> = [
  ['deliveryStats', 'order_old1', { orderId: 'old1', buyerId: 'b1', sellerId: 's1', amountPaise: 1000, createdAt: MARCH }],
  ['deliveryStats', 'order_old2', { orderId: 'old2', buyerId: 'b2', sellerId: 's1', amountPaise: 2500, createdAt: APRIL }],
  ['deliveryStats', 'order_skip', { skipped: true, reason: 'missing-buyerId', createdAt: APRIL }],
  ['memberActivity', 'b1', { firstDeliveredAt: MARCH, firstOrderId: 'old1' }],
  ['memberActivity', 'b2', { firstDeliveredAt: APRIL, firstOrderId: 'old2' }],
  ['sellerTotals', 's1', { deliveredSalesPaise: 3500, deliveredOrders: 2, updatedAt: APRIL }],
];

let db: Firestore;
let live: Firestore;

async function reset(target: Firestore, entries: Array<[string, string, Record<string, unknown>]>) {
  for (const col of COLLECTIONS) await target.recursiveDelete(target.collection(col));
  const batch = target.batch();
  for (const [id, data] of Object.entries(ORDERS)) batch.set(target.collection('orders').doc(id), data);
  for (const [col, id, data] of entries) batch.set(target.collection(col).doc(id), data);
  await batch.commit();
}

const norm = (v: unknown): unknown =>
  v instanceof Timestamp ? 'TS' : v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, norm(x)])) : v;
async function docs(target: Firestore, col: string) {
  const snap = await target.collection(col).get();
  return Object.fromEntries(snap.docs.map((d) => [d.id, norm(d.data())]));
}
const version = async (target: Firestore) => (await target.doc('chainSalesInputs/state').get()).data()?.version ?? 0;

beforeAll(async () => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('FIRESTORE_EMULATOR_HOST is not set: run this suite through `npm test`.');
  db = await openDb(resolveTarget({ project: PROJECT }));
  live = await openDb(resolveTarget({ project: LIVE }));
});

beforeEach(async () => {
  await reset(db, M63_STATE);
}, TIMEOUT);

describe('backfill-delivery-stats — the financial year (M6.4)', () => {
  it('a dry run plans fy-missing for the M6.3 markers and count for the new order, writing nothing', async () => {
    const before = await docs(db, 'deliveryStats');
    const { rows, totals, errors } = await run(db, {});
    expect(errors).toEqual([]);
    expect(Object.fromEntries(rows.map((r) => [r.id, [r.action, r.fy]]))).toEqual({
      old1: ['fy-missing', 'FY2025-26'],
      old2: ['fy-missing', 'FY2026-27'],
      new1: ['count', 'FY2025-26'],
      skip: ['already-done', 'FY2026-27'],
    });
    expect(totals).toMatchObject({ writes: 0, 'fy-missing': 2, count: 1, 'already-done': 1 });
    expect(await docs(db, 'deliveryStats')).toEqual(before);
    expect(await docs(db, 'sellerYearTotals')).toEqual({});
    expect(await version(db)).toBe(0);
    expect(formatReport({ rows, totals, errors }, { target: { mode: 'emulator', projectId: PROJECT } })).toContain('-> fy-missing  fy=FY2025-26');
  }, TIMEOUT);

  it('--apply completes the fy-missing markers once and counts the new order for its delivery\'s year; lifetime totals unchanged for old orders', async () => {
    const { totals, errors } = await run(db, { apply: true });
    expect(errors).toEqual([]);
    expect(totals.writes).toBe(3);
    const markers = await docs(db, 'deliveryStats');
    expect(markers.order_old1).toEqual({ orderId: 'old1', buyerId: 'b1', sellerId: 's1', amountPaise: 1000, fy: 'FY2025-26', createdAt: 'TS' });
    expect(markers.order_old2).toMatchObject({ fy: 'FY2026-27' });
    expect(markers.order_new1).toMatchObject({ fy: 'FY2025-26', amountPaise: 700 });
    expect(markers.order_skip).toEqual({ skipped: true, reason: 'missing-buyerId', createdAt: 'TS' });
    expect(await docs(db, 'sellerYearTotals')).toEqual({
      'FY2025-26_s1': { fy: 'FY2025-26', sellerId: 's1', deliveredSalesPaise: 1000, deliveredOrders: 1, updatedAt: 'TS' },
      'FY2026-27_s1': { fy: 'FY2026-27', sellerId: 's1', deliveredSalesPaise: 2500, deliveredOrders: 1, updatedAt: 'TS' },
      'FY2025-26_s2': { fy: 'FY2025-26', sellerId: 's2', deliveredSalesPaise: 700, deliveredOrders: 1, updatedAt: 'TS' },
    });
    // The M6.3 lifetime totals are not counted again; the new order adds to s2's.
    expect((await docs(db, 'sellerTotals')).s1).toMatchObject({ deliveredSalesPaise: 3500, deliveredOrders: 2 });
    expect((await docs(db, 'sellerTotals')).s2).toMatchObject({ deliveredSalesPaise: 700, deliveredOrders: 1 });
    // Every write bumped the inputs version (a stale yearly preview is then refused).
    expect(await version(db)).toBe(3);
  }, TIMEOUT);

  it('a second --apply changes nothing and leaves the inputs version alone', async () => {
    await run(db, { apply: true });
    const state = await Promise.all(COLLECTIONS.map((c) => docs(db, c)));
    const again = await run(db, { apply: true });
    expect(again.totals).toMatchObject({ writes: 0, 'already-done': 4 });
    expect(again.totals['fy-missing']).toBeUndefined();
    expect(await Promise.all(COLLECTIONS.map((c) => docs(db, c)))).toEqual(state);
    expect(await version(db)).toBe(3);
  }, TIMEOUT);

  it('a new order is backfilled exactly as the live hook writes it (delivered in the same year)', async () => {
    await reset(db, []);
    await reset(live, []);
    // The live hook takes the year from the clock: set it to new1's delivery.
    vi.useFakeTimers({ toFake: ['Date'], shouldAdvanceTime: true });
    vi.setSystemTime(MARCH.toMillis());
    try {
      await live.runTransaction(async (t) => {
        const snap = await t.get(live.collection('orders').doc('new1'));
        const write = await recordDeliveryStats(t, live, { id: 'new1', ...snap.data() } as unknown as Order);
        write?.();
      });
    } finally {
      vi.useRealTimers();
    }
    await run(db, { apply: true });
    for (const col of ['memberActivity', 'sellerYearTotals']) {
      const b = await docs(db, col);
      const l = await docs(live, col);
      expect(Object.keys(b).filter((k) => k.includes('s2') || k === 'b3')).toEqual(Object.keys(l));
      for (const k of Object.keys(l)) expect(b[k]).toEqual(l[k]);
    }
    expect((await docs(db, 'deliveryStats')).order_new1).toEqual((await docs(live, 'deliveryStats')).order_new1);
  }, TIMEOUT);
});

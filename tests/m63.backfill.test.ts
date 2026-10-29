import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { Timestamp, type Firestore } from 'firebase-admin/firestore';
import {
  USAGE,
  formatReport,
  openDb,
  parseArgs,
  resolveTarget,
  run,
  GuardError,
} from '../scripts/migrate/backfill-delivery-stats.mjs';
import { recordDeliveryStats } from '../lib/delivery-stats-server';
import type { Order } from '../lib/types';

/**
 * M6.3 D2 — scripts/migrate/backfill-delivery-stats.mjs (plan A3, Rev 4).
 *
 * Emulator-based, inside `npm test`, on two projects of its own so nothing
 * else clears these documents:
 * - `demo-m63-backfill`: the backfill runs here;
 * - `demo-m63-live`: the same orders go through the live hook
 *   (`recordDeliveryStats`) one by one, in delivery order — the state the
 *   backfill must reproduce.
 */

const BACKFILL_PROJECT = 'demo-m63-backfill';
const LIVE_PROJECT = 'demo-m63-live';
const SCRIPT = path.resolve(__dirname, '../scripts/migrate/backfill-delivery-stats.mjs');
const EMULATOR_TIMEOUT_MS = 30000;
// M6.4 E4 (pre-approved, plan §6.2): the state includes the year totals.
const STATS = ['deliveryStats', 'memberActivity', 'sellerTotals', 'sellerYearTotals'];

const T = (day: number) => Timestamp.fromMillis(Date.UTC(2026, 8, day));

/** One order per case the backfill meets. */
const ORDERS: Record<string, Record<string, unknown>> = {
  // b1: two deliveries; the earlier one (a1) is the first.
  a1: { buyerId: 'b1', sellerId: 's1', amountPaise: 1000, status: 'paid', deliveryStatus: 'delivered', deliveredAt: T(10), updatedAt: T(10) },
  a2: { buyerId: 'b1', sellerId: 's1', amountPaise: 2000, status: 'paid', deliveryStatus: 'delivered', deliveredAt: T(30), updatedAt: T(30) },
  // b2: delivered before M5.2 (no deliveredAt) — dated by updatedAt, and the earliest of all.
  a3: { buyerId: 'b2', sellerId: 's1', amountPaise: 500, status: 'paid', deliveryStatus: 'delivered', updatedAt: T(5), createdAt: T(1) },
  a4: { buyerId: 'b2', sellerId: 's2', amountPaise: 700, status: 'paid', deliveryStatus: 'delivered', deliveredAt: T(20), updatedAt: T(20) },
  // Incomplete: skipped, with only a marker.
  bad1: { sellerId: 's2', amountPaise: 100, status: 'paid', deliveryStatus: 'delivered', deliveredAt: T(15) },
  bad2: { buyerId: 'b3', sellerId: 's2', amountPaise: 10.5, status: 'paid', deliveryStatus: 'delivered', deliveredAt: T(25) },
  // Delivered but not paid (should be impossible): reported, nothing written.
  np: { buyerId: 'b4', sellerId: 's2', amountPaise: 900, status: 'refunded', deliveryStatus: 'delivered', deliveredAt: T(12) },
  // Not delivered: never read.
  pend: { buyerId: 'b5', sellerId: 's1', amountPaise: 800, status: 'paid', deliveryStatus: 'shipped', updatedAt: T(2) },
};

/** The live hook's processing order: delivery date (deliveredAt, else updatedAt). */
const LIVE_ORDER = ['a3', 'a1', 'bad1', 'a4', 'bad2', 'a2'];

let backfillDb: Firestore;
let liveDb: Firestore;

async function reset(db: Firestore) {
  for (const col of ['orders', ...STATS]) await db.recursiveDelete(db.collection(col));
  const batch = db.batch();
  for (const [id, data] of Object.entries(ORDERS)) batch.set(db.collection('orders').doc(id), data);
  await batch.commit();
}

async function deliverLive(db: Firestore, orderId: string) {
  // M6.4 E4 (pre-approved): the live hook takes the FY from the clock; the
  // orders are delivered in September 2026, so the clock is set to then.
  vi.useFakeTimers({ toFake: ['Date'], shouldAdvanceTime: true });
  vi.setSystemTime(Date.UTC(2026, 8, 30));
  try {
    await db.runTransaction(async (t) => {
      const snap = await t.get(db.collection('orders').doc(orderId));
      const write = await recordDeliveryStats(t, db, { id: orderId, ...snap.data() } as unknown as Order);
      write?.();
    });
  } finally {
    vi.useRealTimers();
  }
}

/** Every stats document, with each timestamp replaced by 'TS'. */
async function statsState(db: Firestore) {
  const norm = (v: unknown): unknown =>
    v instanceof Timestamp ? 'TS' : v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, norm(x)]))
      : v;
  const out: Record<string, unknown> = {};
  for (const col of STATS) {
    const snap = await db.collection(col).get();
    for (const d of snap.docs) out[`${col}/${d.id}`] = norm(d.data());
  }
  return out;
}

beforeAll(async () => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) {
    throw new Error('FIRESTORE_EMULATOR_HOST is not set: run this suite through `npm test`.');
  }
  backfillDb = await openDb(resolveTarget({ project: BACKFILL_PROJECT }));
  liveDb = await openDb(resolveTarget({ project: LIVE_PROJECT }));
});

beforeEach(async () => {
  await reset(backfillDb);
  await reset(liveDb);
}, EMULATOR_TIMEOUT_MS);

describe('backfill-delivery-stats', () => {
  it('a dry run plans every case and writes nothing', async () => {
    const { rows, totals, errors } = await run(backfillDb, {});
    expect(await statsState(backfillDb)).toEqual({});
    expect(errors).toEqual([]);
    expect(Object.fromEntries(rows.map((r) => [r.id, [r.action, r.dateSource]]))).toEqual({
      a1: ['count', 'deliveredAt'],
      a2: ['count', 'deliveredAt'],
      a3: ['count', 'updatedAt'],
      a4: ['count', 'deliveredAt'],
      bad1: ['skip-missing-buyerId', 'deliveredAt'],
      bad2: ['skip-invalid-amountPaise', 'deliveredAt'],
      np: ['not-paid', 'deliveredAt'],
    });
    expect(rows.map((r) => r.id)).not.toContain('pend');
    expect(totals).toMatchObject({ orders: 7, writes: 0, count: 4, 'not-paid': 1, 'dated-by-updatedAt': 1 });
  }, EMULATOR_TIMEOUT_MS);

  it('from scratch, --apply produces exactly what live deliveries would have', async () => {
    for (const id of LIVE_ORDER) await deliverLive(liveDb, id);
    const { totals, errors } = await run(backfillDb, { apply: true });

    expect(errors).toEqual([]);
    expect(totals.writes).toBe(6);
    const live = await statsState(liveDb);
    expect(await statsState(backfillDb)).toEqual(live);
    expect(Object.keys(live).sort()).toEqual([
      'deliveryStats/order_a1',
      'deliveryStats/order_a2',
      'deliveryStats/order_a3',
      'deliveryStats/order_a4',
      'deliveryStats/order_bad1',
      'deliveryStats/order_bad2',
      'memberActivity/b1',
      'memberActivity/b2',
      'sellerTotals/s1',
      'sellerTotals/s2',
      'sellerYearTotals/FY2026-27_s1',
      'sellerYearTotals/FY2026-27_s2',
    ]);
    expect(live['sellerTotals/s1']).toEqual({ deliveredSalesPaise: 3500, deliveredOrders: 3, updatedAt: 'TS' });
    expect(live['sellerTotals/s2']).toEqual({ deliveredSalesPaise: 700, deliveredOrders: 1, updatedAt: 'TS' });
    expect(live['deliveryStats/order_bad1']).toEqual({ skipped: true, reason: 'missing-buyerId', createdAt: 'TS' });
  }, EMULATOR_TIMEOUT_MS);

  it('the first delivery date is the earliest one, falling back to updatedAt before M5.2', async () => {
    await run(backfillDb, { apply: true });
    const b1 = (await backfillDb.doc('memberActivity/b1').get()).data();
    const b2 = (await backfillDb.doc('memberActivity/b2').get()).data();
    expect(b1?.firstOrderId).toBe('a1');
    expect((b1?.firstDeliveredAt as Timestamp).toMillis()).toBe(T(10).toMillis());
    expect(b2?.firstOrderId).toBe('a3');
    expect((b2?.firstDeliveredAt as Timestamp).toMillis()).toBe(T(5).toMillis());
  }, EMULATOR_TIMEOUT_MS);

  it('a second --apply changes nothing', async () => {
    await run(backfillDb, { apply: true });
    const once = await statsState(backfillDb);
    const { totals } = await run(backfillDb, { apply: true });
    expect(totals.writes).toBe(0);
    expect(totals['already-done']).toBe(6);
    expect(await statsState(backfillDb)).toEqual(once);
  }, EMULATOR_TIMEOUT_MS);

  it('an order the live hook already recorded is never counted twice', async () => {
    await deliverLive(backfillDb, 'a1');
    const { totals } = await run(backfillDb, { apply: true });
    expect(totals.writes).toBe(5);
    expect(totals['already-done']).toBe(1);
    const s1 = (await backfillDb.doc('sellerTotals/s1').get()).data();
    expect(s1).toMatchObject({ deliveredSalesPaise: 3500, deliveredOrders: 3 });
  }, EMULATOR_TIMEOUT_MS);

  it('the report lists each order and the summary', async () => {
    const result = await run(backfillDb, {});
    const text = formatReport(result, { target: { mode: 'emulator', projectId: BACKFILL_PROJECT } });
    expect(text).toContain('DRY RUN (nothing written)');
    expect(text).toContain('a3  buyer="b2"');
    expect(text).toContain('(updatedAt)  -> count');
    expect(text).toContain('skip-missing-buyerId');
    expect(text).toMatch(/not-paid\s+1/);
  }, EMULATOR_TIMEOUT_MS);
});

describe('backfill-delivery-stats — the environment guard (the price migration\'s own)', () => {
  it('refuses the dev project on the emulator, even with the flag', () => {
    expect(() => resolveTarget({ project: 'swaraj-agrotech', iUnderstandDev: true })).toThrow(GuardError);
  });

  it('parses the same flags, without --drop-legacy', () => {
    expect(parseArgs(['--apply', '--project', 'demo-x'])).toEqual({ apply: true, project: 'demo-x', iUnderstandDev: false, help: false });
    expect(() => parseArgs(['--drop-legacy'])).toThrow(GuardError);
    expect(() => parseArgs(['--project'])).toThrow(GuardError);
    expect(USAGE).toContain('--i-understand-dev');
  });

  it('the CLI exits 2 on a refused target, and prints help with exit 0', () => {
    const env = { ...process.env };
    const refused = spawnSync(process.execPath, [SCRIPT, '--project', 'not-a-demo'], { env, encoding: 'utf8' });
    expect(refused.status).toBe(2);
    expect(refused.stderr).toContain('REFUSED');
    const help = spawnSync(process.execPath, [SCRIPT, '--help'], { env, encoding: 'utf8' });
    expect(help.status).toBe(0);
    expect(help.stdout).toContain('Usage:');
  });
});

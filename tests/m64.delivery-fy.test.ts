import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { fake } from './helpers/fake-firestore';

vi.mock('@/lib/firebase-admin', async () => await import('./helpers/fake-firestore'));

import { POST } from '../app/api/orders/update-delivery/route';

/**
 * M6.4 E4 — the delivery hook's yearly totals (plan §2.4.3 approach (a),
 * SI-31): the marker records the financial year (the server clock at
 * delivery), a counted order adds to `sellerYearTotals/{fy}_{sellerId}` once,
 * with no extra read, and the commission and wallet writes are unchanged. On
 * the in-memory fake, through the real route.
 */

const USERS = {
  buyer1: { roles: ['client'], status: 'active' },
  seller1: { roles: ['client'], status: 'active' },
};

const order = (over: Record<string, unknown> = {}) => ({
  buyerId: 'buyer1',
  sellerId: 'seller1',
  status: 'paid',
  deliveryStatus: 'shipped',
  items: [{ productId: 'p1', nameSnapshot: 'Seed', pricePaiseSnapshot: 1000, qty: 3 }],
  amountPaise: 3000,
  ...over,
});

const IST = (5 * 60 + 30) * 60 * 1000;

function seed() {
  fake.reset();
  fake.tokens = { buyer_token: 'buyer1' };
  for (const [uid, data] of Object.entries(USERS)) fake.seed(`users/${uid}`, data);
  fake.seed('orders/o1', order());
  fake.seed('orders/o2', order({ amountPaise: 4500 }));
  fake.seed('orders/o3', order({ amountPaise: 700 }));
  fake.seed('orders/bad', order({ buyerId: undefined }));
  fake.seed('commissions/comm_o1_seller1', { orderId: 'o1', recipientId: 'seller1', amountPaise: 180, status: 'pending' });
}

const confirm = (orderId: string) =>
  POST(
    new Request('http://localhost/api/orders/update-delivery', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer buyer_token' },
      body: JSON.stringify({ orderId, deliveryStatus: 'delivered' }),
    })
  );

const at = (millis: number) => vi.setSystemTime(new Date(millis));
/** The FieldValue sentinel the hook writes, as a plain number (as `m63.delivery-stats.test.ts` reads it). */
const incrementOf = (v: unknown): number | null => {
  const o = v as { operand?: number; __increment?: number } | null;
  return o && typeof o === 'object' ? (o.operand ?? o.__increment ?? null) : null;
};
const writesTo = (prefix: string) => fake.committed.filter((w) => w.path.startsWith(prefix));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  seed();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('the marker records the delivery\'s financial year', () => {
  it('31 Mar 23:59:59 IST counts for the old year, 1 Apr 00:00 IST for the new one', async () => {
    at(Date.UTC(2026, 2, 31, 23, 59, 59) - IST);
    expect((await confirm('o1')).status).toBe(200);
    at(Date.UTC(2026, 3, 1) - IST);
    expect((await confirm('o2')).status).toBe(200);

    expect(fake.docs.get('deliveryStats/order_o1')?.fy).toBe('FY2025-26');
    expect(fake.docs.get('deliveryStats/order_o2')?.fy).toBe('FY2026-27');
    const years = writesTo('sellerYearTotals/');
    expect(years.map((w) => w.path)).toEqual(['sellerYearTotals/FY2025-26_seller1', 'sellerYearTotals/FY2026-27_seller1']);
    expect(years.map((w) => [w.op, w.merge, w.data.fy, w.data.sellerId, incrementOf(w.data.deliveredSalesPaise), incrementOf(w.data.deliveredOrders)])).toEqual([
      ['set', true, 'FY2025-26', 'seller1', 3000, 1],
      ['set', true, 'FY2026-27', 'seller1', 4500, 1],
    ]);
  });
});

describe('once per order, with no extra read', () => {
  it('the year totals are a merge after sellerTotals; the only reads are the marker and the activity, as before', async () => {
    at(Date.UTC(2026, 9, 25, 6));
    expect((await confirm('o3')).status).toBe(200);
    const log = fake.txnLog();
    expect(log.filter((l) => /sellerYearTotals/.test(l))).toEqual(['set:sellerYearTotals/FY2026-27_seller1']);
    expect(log.some((l) => l.startsWith('txn-get:sellerYearTotals') || l.startsWith('txn-query:sellerYearTotals'))).toBe(false);
    expect(log.slice(-4)).toEqual(['set:deliveryStats/order_o3', 'set:memberActivity/buyer1', 'set:sellerTotals/seller1', 'set:sellerYearTotals/FY2026-27_seller1']);
  });

  it('a second confirm is refused and adds nothing to the year', async () => {
    at(Date.UTC(2026, 9, 25, 6));
    expect((await confirm('o3')).status).toBe(200);
    const once = writesTo('sellerYearTotals/').length;
    expect((await confirm('o3')).status).toBe(400);
    expect(writesTo('sellerYearTotals/').length).toBe(once);
  });

  it('a skipped order writes only its skipped marker: no fy, no year totals', async () => {
    fake.tokens = { ...fake.tokens, admin_token: 'admin1' };
    fake.seed('users/admin1', { roles: ['admin'], status: 'active' });
    at(Date.UTC(2026, 9, 25, 6));
    const res = await POST(
      new Request('http://localhost/api/orders/update-delivery', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer admin_token' },
        body: JSON.stringify({ orderId: 'bad', deliveryStatus: 'delivered' }),
      })
    );
    expect(res.status).toBe(200);
    expect(fake.docs.get('deliveryStats/order_bad')).toMatchObject({ skipped: true, reason: 'missing-buyerId' });
    expect(fake.docs.get('deliveryStats/order_bad')?.fy).toBeUndefined();
    expect(writesTo('sellerYearTotals/')).toEqual([]);
  });
});

describe('the commission writes are unchanged', () => {
  it('the commission is released and credited exactly as before', async () => {
    at(Date.UTC(2026, 9, 25, 6));
    expect((await confirm('o1')).status).toBe(200);
    expect(fake.docs.get('commissions/comm_o1_seller1')?.status).toBe('available');
    expect(writesTo('walletTransactions/').map((w) => w.path)).toEqual(['walletTransactions/wallet_txn_comm_comm_o1_seller1']);
    const log = fake.txnLog();
    // Every write that isn't delivery statistics comes before the statistics writes.
    const firstStats = log.findIndex((l) => /^set:(deliveryStats|memberActivity|sellerTotals|sellerYearTotals)\//.test(l));
    expect(log.slice(firstStats).every((l) => /^set:(deliveryStats|memberActivity|sellerTotals|sellerYearTotals)\//.test(l))).toBe(true);
  });
});

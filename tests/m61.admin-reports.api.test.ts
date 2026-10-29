import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import { Query, Timestamp, type Firestore } from 'firebase-admin/firestore';

/**
 * M6.1 B2 — `GET /api/admin/reports`, one section per request (plan §5.1 R2,
 * Rev 5; SI-14), against the Firestore emulator.
 *
 * `@/lib/firebase-admin` is replaced by a real Admin SDK Firestore on its own
 * emulator project, `demo-m61-reports`, so the suites that clear
 * `demo-swaraj-agrotech` cannot race this one (M5.2 D11). Only token
 * verification is faked. Every query, count and select runs for real.
 *
 * The range is September 2025, so it is always in the past; the previous
 * period is 2–31 August 2025.
 */

const EMULATOR_TIMEOUT_MS = 30000;

vi.mock('@/lib/firebase-admin', async () => {
  const { initializeApp, getApps } = await import('firebase-admin/app');
  const { getFirestore, Timestamp, FieldValue } = await import('firebase-admin/firestore');
  const app = getApps().find((a) => a.name === 'm61-reports') ?? initializeApp({ projectId: 'demo-m61-reports' }, 'm61-reports');
  const tokens: Record<string, string> = {
    super_token: 'sa',
    admin_token: 'ad',
    client_token: 'cl',
    suspended_admin_token: 'sad',
  };
  return {
    db: getFirestore(app),
    Timestamp,
    FieldValue,
    auth: {
      verifyIdToken: async (token: string) => {
        if (tokens[token]) return { uid: tokens[token] };
        throw new Error('Invalid token');
      },
    },
  };
});

import { db as mockedDb } from '@/lib/firebase-admin';
import { GET as AdminReports } from '../app/api/admin/reports/route';
import { buckets, istDayStartMillis, makeRange } from '../lib/reports/range';

const db = mockedDb as unknown as Firestore;

/** A Timestamp at hh:mm IST on an IST date. */
const ist = (date: string, hh = 12, mm = 0) => Timestamp.fromMillis(istDayStartMillis(date) + (hh * 60 + mm) * 60 * 1000);
const DAY = 24 * 60 * 60 * 1000;
const plusDays = (t: Timestamp, days: number) => Timestamp.fromMillis(t.toMillis() + days * DAY);

const FROM = '2025-09-01';
const TO = '2025-09-30';

type Body = Record<string, unknown> & { data: Record<string, unknown> };

async function call(section: string | null, token = 'super_token', params: Record<string, string> = {}) {
  const q = new URLSearchParams({ ...(section === null ? {} : { section }), from: FROM, to: TO, ...params });
  const res = await AdminReports(
    new Request(`http://localhost/api/admin/reports?${q.toString()}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    })
  );
  return { status: res.status, body: (await res.json()) as Body };
}

const o1Created = ist('2025-09-10', 12);
const o2Created = ist('2025-09-30', 23, 30); // 18:00 UTC — still 30 Sep in IST

const FIXTURES: Record<string, Record<string, Record<string, unknown>>> = {
  users: {
    sa: { roles: ['superadmin'], status: 'active', name: 'Owner' },
    ad: { roles: ['admin'], status: 'active', name: 'Admin' },
    cl: { roles: ['client'], status: 'active', name: 'Client' },
    sad: { roles: ['admin'], status: 'suspended', name: 'Suspended admin' },
    s1: { roles: ['client'], status: 'active', name: 'Asha Seller', createdAt: ist('2025-09-03', 10) },
    s2: { roles: ['client', 'admin'], status: 'active', name: 'Bala Seller', createdAt: ist('2025-09-30', 23, 30) },
    s3: { roles: ['client'], status: 'suspended', name: 'Old', createdAt: ist('2025-08-15') },
    ad2: { roles: ['admin'], status: 'active', name: 'New admin', createdAt: ist('2025-09-12') },
    late: { roles: ['client'], status: 'active', name: 'Late', createdAt: ist('2025-10-01', 0, 15) },
  },
  orders: {
    o1: { status: 'paid', deliveryStatus: 'delivered', sellerId: 's1', amountPaise: 300000, createdAt: o1Created,
      shippedAt: plusDays(o1Created, 2), deliveredAt: plusDays(o1Created, 5),
      items: [{ productId: 'p1', nameSnapshot: 'Seed drill', qty: 2, pricePaiseSnapshot: 150000 }] },
    o2: { status: 'paid', deliveryStatus: 'shipped', sellerId: 's2', amountPaise: 1010, createdAt: o2Created,
      shippedAt: plusDays(o2Created, 1),
      items: [{ productId: 'p2', nameSnapshot: 'Neem oil', qty: 1, pricePaiseSnapshot: 1010 }] },
    o3: { status: 'paid', deliveryStatus: 'pending', sellerId: 's2', amountPaise: 3998, createdAt: ist('2025-09-01', 0, 0),
      items: [{ productId: 'p3', nameSnapshot: 'Gloves', qty: 2, pricePaiseSnapshot: 1999 }] },
    o4: { status: 'refunded', deliveryStatus: 'shipped', sellerId: 's1', amountPaise: 50000, createdAt: ist('2025-09-15', 9),
      items: [{ productId: 'p1', nameSnapshot: 'Seed drill', qty: 7, pricePaiseSnapshot: 50000 }] },
    o5: { status: 'cancelled', deliveryStatus: 'pending', sellerId: 's1', amountPaise: 9999, createdAt: ist('2025-09-11'),
      items: [{ productId: 'p1', qty: 9, pricePaiseSnapshot: 1111 }] },
    o6: { status: 'failed', deliveryStatus: 'pending', sellerId: 's1', amountPaise: 8888, createdAt: ist('2025-09-12'),
      items: [{ productId: 'p1', qty: 8, pricePaiseSnapshot: 1111 }] },
    o7: { status: 'pending', deliveryStatus: 'pending', sellerId: 's1', amountPaise: 7777, createdAt: ist('2025-09-13'),
      items: [{ productId: 'p1', qty: 7, pricePaiseSnapshot: 1111 }] },
    // Exactly 00:00 IST on 1 Oct: the range is half-open, so this is out.
    o8: { status: 'paid', deliveryStatus: 'pending', sellerId: 's1', amountPaise: 99999, createdAt: ist('2025-10-01', 0, 0), items: [] },
    // The previous period, 2–31 Aug.
    o9: { status: 'paid', deliveryStatus: 'pending', sellerId: 's1', amountPaise: 777, createdAt: ist('2025-08-31', 23, 59), items: [] },
    o10: { status: 'paid', deliveryStatus: 'pending', sellerId: 's1', amountPaise: 5000, createdAt: ist('2025-08-02', 0, 30), items: [] },
    o11: { status: 'refunded', deliveryStatus: 'pending', sellerId: 's1', amountPaise: 2000, createdAt: ist('2025-08-20'), items: [] },
    // Before the previous period.
    o12: { status: 'paid', deliveryStatus: 'pending', sellerId: 's1', amountPaise: 123, createdAt: ist('2025-08-01', 23, 0), items: [] },
    // June 2025 only: corrupt money, for the REPORT_DATA_INVALID case.
    bad: { status: 'paid', deliveryStatus: 'pending', sellerId: 's1', amountPaise: 10.5, createdAt: ist('2025-06-10'), items: [] },
  },
  commissions: {
    c1: { status: 'pending', sponsorPosition: 1, amountPaise: 1000, createdAt: ist('2025-09-05') },
    c2: { status: 'available', sponsorPosition: 2, amountPaise: 600, createdAt: ist('2025-09-30', 23, 30) },
    c3: { status: 'reversed', sponsorPosition: 5, amountPaise: 50, createdAt: ist('2025-09-15') },
    c4: { status: 'available', sponsorPosition: 1, amountPaise: 9000, createdAt: ist('2025-10-01', 0, 0) },
  },
  payouts: {
    p1: { status: 'requested', userId: 's1', amountPaise: 5000, createdAt: ist('2025-09-12') },
    p2: { status: 'completed', userId: 's2', amountPaise: 2500, createdAt: ist('2025-09-20') },
    p3: { status: 'completed', userId: 's2', amountPaise: 1, createdAt: ist('2025-08-30') },
  },
  // M6.3 D5 (pre-approved, plan §6.2): rank rewards replace the reward unlocks.
  rankRewards: {
    s1_b: { uid: 's1', stepId: 'b', snapshot: { name: 'Bronze', minMembers: 5, reward: { type: 'wallet', amountPaise: 100000 } }, status: 'credited', unlockedAt: ist('2025-09-05'), decidedAt: ist('2025-09-06') },
    s2_b: { uid: 's2', stepId: 'b', snapshot: { name: 'Bronze', minMembers: 5, reward: { type: 'wallet', amountPaise: 100000 } }, status: 'pending', unlockedAt: ist('2025-09-06') },
    s1_s: { uid: 's1', stepId: 's', snapshot: { name: 'Silver', minMembers: 20, reward: { type: 'gift', description: 'Cap' } }, status: 'handed_over', unlockedAt: ist('2025-09-07'), decidedAt: ist('2025-09-08') },
    s2_x: { uid: 's2', stepId: 'x', snapshot: { name: 'Legacy', minMembers: 1, reward: { type: 'wallet', amountPaise: 5000 } }, status: 'rejected', unlockedAt: ist('2025-08-20'), decidedAt: ist('2025-09-08') },
    cl_b: { uid: 'cl', stepId: 'b', snapshot: { name: 'Bronze', minMembers: 5, reward: { type: 'wallet', amountPaise: 100000 } }, status: 'pending', unlockedAt: ist('2025-10-02') },
  },
  moneySettings: {
    ranks: {
      steps: [
        { id: 'b', name: 'Bronze', minMembers: 5, reward: { type: 'wallet', amountPaise: 100000 } },
        { id: 's', name: 'Silver', minMembers: 20, reward: { type: 'gift', description: 'Cap' } },
      ],
    },
  },
};

beforeAll(async () => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) {
    throw new Error('FIRESTORE_EMULATOR_HOST is not set: run this suite through `npm test`.');
  }
  for (const name of Object.keys(FIXTURES)) {
    await db.recursiveDelete(db.collection(name));
  }
  const batch = db.batch();
  for (const [collection, docs] of Object.entries(FIXTURES)) {
    for (const [id, data] of Object.entries(docs)) batch.set(db.collection(collection).doc(id), data);
  }
  await batch.commit();
}, EMULATOR_TIMEOUT_MS);

afterEach(() => {
  vi.restoreAllMocks();
});

const OPERATIONAL = ['summary', 'sales', 'fulfilment', 'products', 'sellers', 'network'];
const MONEY = ['commissions', 'payouts', 'ranks'];

describe('access (SI-14)', () => {
  it.each(OPERATIONAL)('an admin gets the operational section %s', async (section) => {
    const { status, body } = await call(section, 'admin_token');
    expect(status).toBe(200);
    expect(body.section).toBe(section);
  });

  it.each(MONEY)('an admin asking for the superadmin section %s gets 403', async (section) => {
    const { status, body } = await call(section, 'admin_token');
    expect(status).toBe(403);
    expect(body.code).toBe('FORBIDDEN');
    expect(body.data).toBeUndefined();
  });

  it.each([...OPERATIONAL, ...MONEY])('a superadmin gets %s', async (section) => {
    const { status } = await call(section, 'super_token');
    expect(status).toBe(200);
  });

  it.each([...OPERATIONAL, ...MONEY])('a client gets 403 for %s', async (section) => {
    const { status, body } = await call(section, 'client_token');
    expect(status).toBe(403);
    expect(body.data).toBeUndefined();
  });

  it('a suspended admin gets 403', async () => {
    const { status, body } = await call('summary', 'suspended_admin_token');
    expect(status).toBe(403);
    expect(body.code).toBe('ACCOUNT_SUSPENDED');
  });

  it('no token is 401', async () => {
    expect((await call('summary', '')).status).toBe(401);
  });

  it('an unknown or missing section is 400', async () => {
    expect(await call('everything', 'super_token')).toMatchObject({ status: 400, body: { code: 'INVALID_SECTION' } });
    expect(await call(null, 'super_token')).toMatchObject({ status: 400, body: { code: 'INVALID_SECTION' } });
  });
});

describe('range and granularity errors are 400 with their codes', () => {
  it.each([
    [{ from: '2025-09-30', to: '2025-09-01' }, 'RANGE_INVERTED'],
    [{ from: '2025-09-01', to: '2099-01-01' }, 'RANGE_IN_FUTURE'],
    [{ from: '2025-02-30', to: '2025-03-01' }, 'INVALID_DATE'],
    [{ from: '2024-09-01', to: '2025-09-30' }, 'RANGE_TOO_LONG'],
    [{ g: 'year' }, 'INVALID_GRANULARITY'],
  ])('%j → %s', async (params, code) => {
    const { status, body } = await call('sales', 'super_token', params as Record<string, string>);
    expect(status).toBe(400);
    expect(body.code).toBe(code);
  });

  it('a missing g defaults by range length (30 days → day)', async () => {
    const { body } = await call('sales');
    expect(body.granularity).toBe('day');
    expect((body.data.series as unknown[]).length).toBe(30);
  });
});

describe('the document cap and failures (never zeros)', () => {
  it('over the cap is 422 RANGE_TOO_LARGE, and no document is read', async () => {
    const aggregateProto = Object.getPrototypeOf(db.collection('orders').count());
    vi.spyOn(aggregateProto, 'get').mockResolvedValue({ data: () => ({ count: 20001 }) } as never);
    const read = vi.spyOn(Query.prototype, 'get');

    const { status, body } = await call('sales');
    expect(status).toBe(422);
    expect(body).toMatchObject({ code: 'RANGE_TOO_LARGE', collection: 'orders', count: 20001 });
    expect(body.data).toBeUndefined();
    expect(read).not.toHaveBeenCalled();
  });

  it('exactly the cap is still read', async () => {
    const aggregateProto = Object.getPrototypeOf(db.collection('orders').count());
    vi.spyOn(aggregateProto, 'get').mockResolvedValue({ data: () => ({ count: 20000 }) } as never);
    const read = vi.spyOn(Query.prototype, 'get');
    const { status } = await call('products');
    expect(status).toBe(200);
    expect(read).toHaveBeenCalled();
  });

  it('a failed query is 500 with a message, not zeros', async () => {
    vi.spyOn(Query.prototype, 'get').mockRejectedValue(new Error('UNAVAILABLE: the backend is down'));
    const { status, body } = await call('summary');
    expect(status).toBe(500);
    expect(body.code).toBe('QUERY_FAILED');
    expect(String(body.error)).toContain('the backend is down');
    expect(body.data).toBeUndefined();
    expect(body.needsIndex).toBeUndefined();
  });

  it('a missing index is 500 with needsIndex: true', async () => {
    vi.spyOn(Query.prototype, 'get').mockRejectedValue(
      new Error('FAILED_PRECONDITION: The query requires an index. You can create it here: …')
    );
    const { status, body } = await call('products');
    expect(status).toBe(500);
    expect(body).toMatchObject({ code: 'INDEX_REQUIRED', needsIndex: true });
    expect(body.data).toBeUndefined();
  });

  it('corrupt money (a fractional amount) is 500 REPORT_DATA_INVALID', async () => {
    const { status, body } = await call('summary', 'super_token', { from: '2025-06-01', to: '2025-06-30' });
    expect(status).toBe(500);
    expect(body.code).toBe('REPORT_DATA_INVALID');
    expect(body.data).toBeUndefined();
  });
});

describe('numbers (plan §2)', () => {
  it('summary: this period, the previous one, and the change — Net = Gross − Refunds', async () => {
    const { body } = await call('summary');
    const { current, previous, change, previousRange } = body.data as Record<string, Record<string, unknown>>;
    expect(current).toEqual({
      grossPaise: 355008,
      refundsPaise: 50000,
      netPaise: 305008,
      deliveredPaise: 300000,
      orders: 4, // paid + refunded; cancelled, failed and pending excluded
      paidOrders: 3,
      aovPaise: 101669,
      units: 5, // paid orders only: not the refunded 7, nor cancelled/failed/pending
    });
    expect(current.netPaise).toBe((current.grossPaise as number) - (current.refundsPaise as number));
    expect(previous).toMatchObject({ grossPaise: 7777, refundsPaise: 2000, netPaise: 5777, orders: 3, paidOrders: 2 });
    expect(previousRange).toEqual({ from: '2025-08-02', to: '2025-08-31' });
    // B6 (B5b fix): the IST date of the oldest order, any status (the June fixture).
    expect(body.data.dataStartDate).toBe('2025-06-10');
    expect(change.netPaise).toEqual({ delta: 305008 - 5777, ratio: (305008 - 5777) / 5777 });
    expect(change.deliveredPaise).toEqual({ delta: 300000, ratio: null }); // nothing delivered before
  });

  it('sales: an order at 23:30 IST lands on its own day, and the start of the range is included', async () => {
    const { body } = await call('sales');
    const series = body.data.series as Array<{ key: string; netPaise: number; orders: number }>;
    const byKey = Object.fromEntries(series.map((p) => [p.key, p]));
    expect(byKey['2025-09-30']).toMatchObject({ netPaise: 1010, orders: 1 });
    expect(byKey['2025-09-01']).toMatchObject({ netPaise: 3998, orders: 1 });
    expect(byKey['2025-09-10']).toMatchObject({ netPaise: 300000, orders: 1 });
    expect(byKey['2025-09-15']).toMatchObject({ netPaise: 0, orders: 1 }); // refunded: an order, no net
    expect(series.reduce((n, p) => n + p.netPaise, 0)).toBe(305008); // o8 at 00:00 IST on 1 Oct is out
  });

  it('sales: the breakdown, and Net = Gross − Refunds', async () => {
    const { body } = await call('sales');
    expect(body.data.breakdown).toEqual({ grossPaise: 355008, refundsPaise: 50000, netPaise: 305008, deliveredPaise: 300000 });
  });

  it('sales: the previous period is aligned bucket for bucket', async () => {
    const { body } = await call('sales');
    const series = body.data.series as Array<{ from: string }>;
    const previous = body.data.previous as { from: string; to: string; series: Array<{ from: string; netPaise: number; orders: number }> };
    expect(previous.from).toBe('2025-08-02');
    expect(previous.to).toBe('2025-08-31');
    expect(previous.series).toHaveLength(series.length);
    expect(previous.series[0]).toMatchObject({ from: '2025-08-02', netPaise: 5000, orders: 1 });
    expect(previous.series[18]).toMatchObject({ from: '2025-08-20', netPaise: 0, orders: 1 }); // the refunded one
    expect(previous.series[29]).toMatchObject({ from: '2025-08-31', netPaise: 777, orders: 1 });
    expect(previous.series.reduce((n, p) => n + p.netPaise, 0)).toBe(5777); // o12 on 1 Aug is out
  });

  it('sales by week: partial edge buckets, and the previous period has the same number of buckets', async () => {
    const { body } = await call('sales', 'super_token', { g: 'week' });
    const series = body.data.series as Array<{ key: string; partial: boolean }>;
    const expected = buckets(makeRange(FROM, TO), 'week');
    expect(series.map((p) => p.key)).toEqual(expected.map((b) => b.key));
    expect(series[0].partial).toBe(false); // 1 Sep 2025 is a Monday
    expect(series[series.length - 1].partial).toBe(true); // ends Tue 30 Sep
    expect((body.data.previous as { series: unknown[] }).series).toHaveLength(series.length);
  });

  it('fulfilment: paid orders by delivery status, and the timings from the order date', async () => {
    const { body } = await call('fulfilment');
    expect(body.data.counts).toEqual({ pending: 1, shipped: 1, delivered: 1 });
    expect(body.data.timings).toEqual({
      avgOrderToShippedDays: 1.5, // (2 + 1) / 2
      orderToShippedSamples: 2,
      avgShippedToDeliveredDays: 3,
      shippedToDeliveredSamples: 1,
    });
  });

  it('fulfilment: no samples gives null averages, not 0', async () => {
    const { body } = await call('fulfilment', 'super_token', { from: '2025-07-01', to: '2025-07-31' });
    expect(body.data.timings).toEqual({
      avgOrderToShippedDays: null,
      orderToShippedSamples: 0,
      avgShippedToDeliveredDays: null,
      shippedToDeliveredSamples: 0,
    });
  });

  it('products: top by units (ties by name) and by net sales, paid orders only', async () => {
    const { body } = await call('products');
    const byUnits = body.data.byUnits as Array<{ productId: string; units: number }>;
    const byNet = body.data.byNetSales as Array<{ productId: string; netPaise: number }>;
    expect(byUnits.map((p) => [p.productId, p.units])).toEqual([['p3', 2], ['p1', 2], ['p2', 1]]);
    expect(byNet.map((p) => [p.productId, p.netPaise])).toEqual([['p1', 300000], ['p3', 3998], ['p2', 1010]]);
  });

  it('sellers: top by net sales with names joined', async () => {
    const { body } = await call('sellers');
    expect(body.data.top).toEqual([
      { sellerId: 's1', name: 'Asha Seller', orders: 1, units: 2, netPaise: 300000 },
      { sellerId: 's2', name: 'Bala Seller', orders: 2, units: 3, netPaise: 5008 },
    ]);
  });

  it('network: new clients by sign-up date in IST; active and suspended client totals', async () => {
    const { body } = await call('network');
    // s1 (3 Sep) and s2 (30 Sep, 23:30 IST, client + admin); not ad2 (admin only), not late (1 Oct), not s3 (Aug).
    expect(body.data.newClients).toBe(2);
    const series = body.data.series as Array<{ key: string; newClients: number }>;
    const byKey = Object.fromEntries(series.map((p) => [p.key, p.newClients]));
    expect(byKey['2025-09-03']).toBe(1);
    expect(byKey['2025-09-30']).toBe(1);
    expect(body.data.activeClients).toBe(4); // cl, s1, s2, late
    expect(body.data.suspendedClients).toBe(1); // s3
  });

  it('commissions: by status, by position and per bucket', async () => {
    const { body } = await call('commissions');
    expect(body.data.totalPaise).toBe(1650);
    expect(body.data.byStatus).toEqual({
      pending: { count: 1, amountPaise: 1000 },
      available: { count: 1, amountPaise: 600 },
      reversed: { count: 1, amountPaise: 50 },
    });
    const byPosition = body.data.byPosition as Array<{ label: string; amountPaise: number }>;
    expect(byPosition.map((p) => [p.label, p.amountPaise])).toEqual([
      ['Seller', 1000], ['L1', 600], ['L2', 0], ['L3', 0], ['L4', 50],
    ]);
    const series = body.data.series as Array<{ key: string; amountPaise: number }>;
    expect(series.find((p) => p.key === '2025-09-30')?.amountPaise).toBe(600);
  });

  it('payouts: by status and per bucket', async () => {
    const { body } = await call('payouts');
    expect(body.data.totalPaise).toBe(7500);
    expect(body.data.byStatus).toMatchObject({
      requested: { count: 1, amountPaise: 5000 },
      completed: { count: 1, amountPaise: 2500 },
    });
  });

  // M6.3 D5 (pre-approved, plan §6.2): the rank equivalent of the old rewards test.
  it('ranks: unlocks and decisions in the period, what waits now, each rank in step order', async () => {
    const { body } = await call('ranks');
    expect(body.data).toEqual({
      unlocked: 3,
      credited: { count: 1, amountPaise: 100000 },
      handedOver: 1,
      rejected: 1,
      waitingNow: { count: 2, amountPaise: 200000 },
      byRank: [
        { stepId: 'b', name: 'Bronze', unlocked: 2, creditedPaise: 100000, handedOver: 0, rejected: 0, waiting: 2 },
        { stepId: 's', name: 'Silver', unlocked: 1, creditedPaise: 0, handedOver: 1, rejected: 0, waiting: 0 },
        { stepId: 'x', name: 'Legacy', unlocked: 0, creditedPaise: 0, handedOver: 0, rejected: 1, waiting: 0 },
      ],
    });
  });
});

describe('each response holds only its own section', () => {
  const KEYS: Record<string, string[]> = {
    // B6 (B5b fix): + dataStartDate. Changed assertion.
    summary: ['change', 'current', 'dataStartDate', 'previous', 'previousRange'],
    sales: ['breakdown', 'previous', 'series'],
    fulfilment: ['counts', 'timings'],
    products: ['byNetSales', 'byUnits'],
    sellers: ['top'],
    network: ['activeClients', 'newClients', 'series', 'suspendedClients'],
    commissions: ['byPosition', 'byStatus', 'series', 'totalPaise'],
    payouts: ['byStatus', 'series', 'totalPaise'],
    ranks: ['byRank', 'credited', 'handedOver', 'rejected', 'unlocked', 'waitingNow'],
  };

  it.each(Object.keys(KEYS))('%s', async (section) => {
    const { body } = await call(section);
    expect(Object.keys(body).sort()).toEqual(['data', 'granularity', 'range', 'section']);
    expect(body.range).toEqual({ from: FROM, to: TO, days: 30 });
    expect(Object.keys(body.data).sort()).toEqual(KEYS[section]);
  });
});

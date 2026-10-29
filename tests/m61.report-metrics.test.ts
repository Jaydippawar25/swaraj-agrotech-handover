import { describe, it, expect } from 'vitest';
import {
  ReportDataError,
  commissionSummary,
  compare,
  countSeries,
  divideRoundHalfUp,
  bucketizeInto,
  commissionEarned,
  isLevelVisible,
  teamLevels,
  TEAM_MIN_MEMBERS,
  walletMovement,
  fulfilmentCounts,
  fulfilmentTimings,
  isSale,
  newClients,
  payoutSummary,
  positionLabel,
  productTotals,
  salesKpis,
  salesSeries,
  sellerTotals,
  sumSeries,
  topN,
  type CommissionRow,
  type OrderRow,
  type PayoutRow,
} from '../lib/reports/metrics';
import { ranksReport } from '../lib/reports/ranks-metrics';
import { buckets, istDayStartMillis, makeRange, shiftBuckets } from '../lib/reports/range';

/**
 * M6.1 B1 — the plan §2 metric definitions, on plain rows (plan §6).
 *
 * The fixture holds every order status the code writes: paid (delivered,
 * shipped, pending delivery), refunded, cancelled, failed and pending. Only
 * paid and refunded orders are sales; a refund counts in the period the order
 * was placed (Q10a), so Net = Gross − Refunds.
 */

/** 12:00 IST on a date. */
const noonIst = (date: string) => istDayStartMillis(date) + 12 * 60 * 60 * 1000;

const order = (o: Partial<OrderRow> & Pick<OrderRow, 'id' | 'status' | 'amountPaise'>): OrderRow => ({
  createdAtMillis: noonIst('2026-09-10'),
  deliveryStatus: 'pending',
  sellerId: 's1',
  items: [],
  ...o,
});

const FIXTURE: OrderRow[] = [
  order({ id: 'paid_delivered', status: 'paid', deliveryStatus: 'delivered', amountPaise: 300000, sellerId: 's1',
    items: [{ productId: 'p1', name: 'Seed drill', qty: 2, pricePaise: 150000 }] }),
  order({ id: 'paid_shipped', status: 'paid', deliveryStatus: 'shipped', amountPaise: 1010, sellerId: 's2',
    items: [{ productId: 'p2', name: 'Neem oil', qty: 1, pricePaise: 1010 }] }),
  order({ id: 'paid_pending', status: 'paid', deliveryStatus: 'pending', amountPaise: 3998, sellerId: 's2',
    items: [{ productId: 'p3', name: 'Gloves', qty: 2, pricePaise: 1999 }] }),
  order({ id: 'refunded', status: 'refunded', deliveryStatus: 'shipped', amountPaise: 50000, sellerId: 's1',
    items: [{ productId: 'p1', name: 'Seed drill', qty: 7, pricePaise: 50000 }] }),
  order({ id: 'cancelled', status: 'cancelled', amountPaise: 9999, items: [{ productId: 'p1', qty: 9, pricePaise: 1111 }] }),
  order({ id: 'failed', status: 'failed', amountPaise: 8888, items: [{ productId: 'p1', qty: 8, pricePaise: 1111 }] }),
  order({ id: 'pending', status: 'pending', amountPaise: 7777, items: [{ productId: 'p1', qty: 7, pricePaise: 1111 }] }),
];

describe('sales KPIs (plan §2)', () => {
  const k = salesKpis(FIXTURE);

  it('gross = paid + refunded; pending, failed and cancelled are excluded', () => {
    expect(k.grossPaise).toBe(300000 + 1010 + 3998 + 50000);
  });

  it('refunds = refunded orders', () => {
    expect(k.refundsPaise).toBe(50000);
  });

  it('net = gross − refunds = Σ paid', () => {
    expect(k.netPaise).toBe(k.grossPaise - k.refundsPaise);
    expect(k.netPaise).toBe(300000 + 1010 + 3998);
  });

  it('delivered = net sales whose delivery is delivered', () => {
    expect(k.deliveredPaise).toBe(300000);
  });

  it('orders counts paid + refunded; paidOrders counts paid', () => {
    expect(k.orders).toBe(4);
    expect(k.paidOrders).toBe(3);
  });

  it('units = Σ qty of paid orders only (not the refunded 7, nor cancelled/failed/pending)', () => {
    expect(k.units).toBe(2 + 1 + 2);
  });

  it('AOV = net ÷ paid orders, rounded half up to whole paise', () => {
    // 305008 / 3 = 101669.33… → 101669
    expect(k.aovPaise).toBe(101669);
  });

  it('every figure is an integer', () => {
    for (const [key, value] of Object.entries(k)) {
      expect(Number.isInteger(value), key).toBe(true);
    }
  });

  it('with no orders: zeros, and AOV is null (not 0, not NaN)', () => {
    expect(salesKpis([])).toEqual({
      grossPaise: 0, refundsPaise: 0, netPaise: 0, deliveredPaise: 0, orders: 0, paidOrders: 0, aovPaise: null, units: 0,
    });
  });

  it('with only refunded orders: AOV is null and net is 0', () => {
    const only = salesKpis([order({ id: 'r', status: 'refunded', amountPaise: 500 })]);
    expect(only).toMatchObject({ grossPaise: 500, refundsPaise: 500, netPaise: 0, orders: 1, paidOrders: 0, aovPaise: null });
  });

  it('isSale', () => {
    expect(['paid', 'refunded'].map((status) => isSale({ status }))).toEqual([true, true]);
    expect(['pending', 'failed', 'cancelled', 'anything'].map((status) => isSale({ status }))).toEqual([false, false, false, false]);
  });
});

describe('integer paise only', () => {
  it('divideRoundHalfUp rounds .5 up and everything else to the nearest', () => {
    expect(divideRoundHalfUp(1001, 2)).toBe(501); // 500.5
    expect(divideRoundHalfUp(1, 2)).toBe(1); // 0.5
    expect(divideRoundHalfUp(1000, 3)).toBe(333); // 333.33
    expect(divideRoundHalfUp(2000, 3)).toBe(667); // 666.67
    expect(divideRoundHalfUp(0, 5)).toBe(0);
    expect(divideRoundHalfUp(10, 5)).toBe(2);
  });

  it('AOV of 1001 over two orders is 501', () => {
    const k = salesKpis([
      order({ id: 'a', status: 'paid', amountPaise: 1000 }),
      order({ id: 'b', status: 'paid', amountPaise: 1 }),
    ]);
    expect(k.aovPaise).toBe(501);
  });

  it.each([10.5, -1, NaN, '1000', Number.MAX_SAFE_INTEGER + 2])(
    'a counted order with amountPaise %j throws ReportDataError (never skipped, never rounded)',
    (amountPaise) => {
      const bad = order({ id: 'bad', status: 'paid', amountPaise: amountPaise as number });
      expect(() => salesKpis([bad])).toThrow(ReportDataError);
    }
  );

  it('a non-integer quantity on a paid order throws', () => {
    const bad = order({ id: 'bad', status: 'paid', amountPaise: 100, items: [{ productId: 'p', qty: 1.5, pricePaise: 100 }] });
    expect(() => salesKpis([bad])).toThrow(ReportDataError);
    expect(() => productTotals([bad])).toThrow(ReportDataError);
  });

  it('an uncounted (cancelled) order is not validated, because it is not counted', () => {
    expect(() => salesKpis([order({ id: 'c', status: 'cancelled', amountPaise: 1.5 })])).not.toThrow();
  });
});

describe('fulfilment', () => {
  it('counts paid orders by delivery status; refunded and unpaid are not in it', () => {
    expect(fulfilmentCounts(FIXTURE)).toEqual({ pending: 1, shipped: 1, delivered: 1 });
  });

  it('a paid order with no deliveryStatus is pending', () => {
    expect(fulfilmentCounts([order({ id: 'x', status: 'paid', amountPaise: 1, deliveryStatus: undefined })])).toEqual({
      pending: 1, shipped: 0, delivered: 0,
    });
  });
});

describe('time series, bucketed in IST', () => {
  const range = makeRange('2026-09-28', '2026-10-04');

  it('every day of the range is present; empty days are zero', () => {
    const series = salesSeries([], range, 'day');
    expect(series).toHaveLength(7);
    expect(series.every((p) => p.value.netPaise === 0 && p.value.orders === 0)).toBe(true);
  });

  it('an order at 23:30 IST lands on that day; one at 00:15 IST the next day lands on the next', () => {
    const series = salesSeries(
      [
        order({ id: 'late', status: 'paid', amountPaise: 100, createdAtMillis: Date.parse('2026-09-30T18:00:00Z') }),
        order({ id: 'early', status: 'paid', amountPaise: 200, createdAtMillis: Date.parse('2026-09-30T18:45:00Z') }),
      ],
      range,
      'day'
    );
    const byKey = Object.fromEntries(series.map((p) => [p.bucket.key, p.value]));
    expect(byKey['2026-09-30']).toEqual({ netPaise: 100, orders: 1 });
    expect(byKey['2026-10-01']).toEqual({ netPaise: 200, orders: 1 });
  });

  it('a refunded order counts as an order but adds nothing to net', () => {
    const series = salesSeries([order({ id: 'r', status: 'refunded', amountPaise: 900, createdAtMillis: noonIst('2026-09-29') })], range, 'day');
    expect(series[1].value).toEqual({ netPaise: 0, orders: 1 });
  });

  it('rows outside [fromMillis, toMillis) are not counted, not even in the edge buckets', () => {
    const series = countSeries(
      [range.fromMillis - 1, range.fromMillis, range.toMillis - 1, range.toMillis],
      range,
      'day',
      (t) => t
    );
    expect(series[0].value).toBe(1);
    expect(series[6].value).toBe(1);
    expect(series.reduce((n, p) => n + p.value, 0)).toBe(2);
  });

  it('the series total equals the KPI net for the same rows', () => {
    const inRange = FIXTURE.map((o, i) => ({ ...o, createdAtMillis: noonIst(i % 2 ? '2026-09-29' : '2026-10-03') }));
    const series = salesSeries(inRange, range, 'week');
    expect(series.reduce((n, p) => n + p.value.netPaise, 0)).toBe(salesKpis(inRange).netPaise);
    expect(series.reduce((n, p) => n + p.value.orders, 0)).toBe(salesKpis(inRange).orders);
  });

  it('sumSeries sums paise and refuses a fraction', () => {
    const rows = [{ t: noonIst('2026-09-28'), a: 5 }, { t: noonIst('2026-09-28'), a: 7 }];
    expect(sumSeries(rows, range, 'day', (r) => r.t, (r) => r.a)[0].value).toBe(12);
    expect(() => sumSeries([{ t: noonIst('2026-09-28'), a: 0.5 }], range, 'day', (r) => r.t, (r) => r.a)).toThrow(ReportDataError);
  });
});

describe('top N', () => {
  it('products by units and by net sales, paid orders only', () => {
    const totals = productTotals(FIXTURE);
    expect(totals).toEqual(
      expect.arrayContaining([
        { productId: 'p1', name: 'Seed drill', units: 2, netPaise: 300000 },
        { productId: 'p2', name: 'Neem oil', units: 1, netPaise: 1010 },
        { productId: 'p3', name: 'Gloves', units: 2, netPaise: 3998 },
      ])
    );
    expect(totals).toHaveLength(3);
    const byUnits = topN(totals, 10, (p) => p.units, (p) => p.name);
    expect(byUnits.map((p) => p.productId)).toEqual(['p3', 'p1', 'p2']); // a tie on 2 units, broken by name
    expect(topN(totals, 1, (p) => p.netPaise, (p) => p.name).map((p) => p.productId)).toEqual(['p1']);
  });

  it('sellers by net sales', () => {
    const sellers = topN(sellerTotals(FIXTURE), 10, (s) => s.netPaise, (s) => s.sellerId);
    expect(sellers).toEqual([
      { sellerId: 's1', orders: 1, units: 2, netPaise: 300000 },
      { sellerId: 's2', orders: 2, units: 3, netPaise: 5008 },
    ]);
  });

  it('topN is stable and never returns more than asked', () => {
    const items = [{ k: 'b', s: 1 }, { k: 'a', s: 1 }, { k: 'c', s: 3 }];
    expect(topN(items, 2, (i) => i.s, (i) => i.k).map((i) => i.k)).toEqual(['c', 'a']);
    expect(topN(items, 0, (i) => i.s, (i) => i.k)).toEqual([]);
    expect(items.map((i) => i.k)).toEqual(['b', 'a', 'c']); // input not mutated
  });
});

describe('commissions and payouts', () => {
  const t = noonIst('2026-09-10');
  const comms: CommissionRow[] = [
    { status: 'pending', sponsorPosition: 1, amountPaise: 1000, createdAtMillis: t },
    { status: 'available', sponsorPosition: 2, amountPaise: 600, createdAtMillis: t },
    { status: 'available', sponsorPosition: 1, amountPaise: 400, createdAtMillis: t },
    { status: 'reversed', sponsorPosition: 5, amountPaise: 50, createdAtMillis: t },
  ];

  it('by status and by position (Seller, L1…L4), every bucket present', () => {
    const s = commissionSummary(comms);
    expect(s.totalPaise).toBe(2050);
    expect(s.byStatus).toEqual({
      pending: { count: 1, amountPaise: 1000 },
      available: { count: 2, amountPaise: 1000 },
      reversed: { count: 1, amountPaise: 50 },
    });
    expect(s.byPosition.map((p) => [p.label, p.count, p.amountPaise])).toEqual([
      ['Seller', 2, 1400], ['L1', 1, 600], ['L2', 0, 0], ['L3', 0, 0], ['L4', 1, 50],
    ]);
    expect(positionLabel(1)).toBe('Seller');
    expect(positionLabel(5)).toBe('L4');
  });

  it('an unknown status, a bad position or a fractional amount throws', () => {
    expect(() => commissionSummary([{ ...comms[0], status: 'paid' }])).toThrow(ReportDataError);
    expect(() => commissionSummary([{ ...comms[0], sponsorPosition: 6 }])).toThrow(ReportDataError);
    expect(() => commissionSummary([{ ...comms[0], amountPaise: 1.25 }])).toThrow(ReportDataError);
  });

  it('payouts by status', () => {
    const rows: PayoutRow[] = [
      { status: 'requested', amountPaise: 5000, createdAtMillis: t },
      { status: 'completed', amountPaise: 2500, createdAtMillis: t },
      { status: 'completed', amountPaise: 2500, createdAtMillis: t },
    ];
    expect(payoutSummary(rows)).toEqual({
      totalPaise: 10000,
      byStatus: {
        requested: { count: 1, amountPaise: 5000 },
        approved: { count: 0, amountPaise: 0 },
        completed: { count: 2, amountPaise: 5000 },
        rejected: { count: 0, amountPaise: 0 },
      },
    });
    expect(() => payoutSummary([{ status: 'paid', amountPaise: 1, createdAtMillis: t }])).toThrow(ReportDataError);
  });
});

describe('new clients and rank unlocks', () => {
  it('new clients are users holding the client role, whatever else they hold', () => {
    const users = [
      { id: 'c', roles: ['client'], createdAtMillis: 1 },
      { id: 'ac', roles: ['admin', 'client'], createdAtMillis: 1 },
      { id: 'a', roles: ['admin'], createdAtMillis: 1 },
      { id: 's', roles: ['superadmin'], createdAtMillis: 1 },
    ];
    expect(newClients(users).map((u) => u.id)).toEqual(['c', 'ac']);
  });

  // M6.3 D5 (pre-approved, plan §6.2): the rank equivalent of the old tier-unlock
  // test — ranks in the configured steps' order, from the snapshots, zero counts
  // included, a rank no longer configured after them.
  it('unlocks per rank, in step order, named from the snapshot', () => {
    const row = (stepId: string, name: string) => ({ stepId, name, rewardType: 'gift' as const, amountPaise: null, status: 'pending' as const });
    const steps = [
      { id: 'g', name: 'Gold' },
      { id: 'b', name: 'Bronze' },
    ];
    const report = ranksReport([row('b', 'Bronze'), row('b', 'Bronze'), row('old', 'Legacy')], [], [], steps);
    expect(report.unlocked).toBe(3);
    expect(report.byRank.map((r) => [r.stepId, r.name, r.unlocked])).toEqual([
      ['g', 'Gold', 0],
      ['b', 'Bronze', 2],
      ['old', 'Legacy', 1],
    ]);
    expect(ranksReport([], [], [], []).byRank).toEqual([]);
  });
});

describe('previous-period comparison', () => {
  it('delta and ratio', () => {
    expect(compare(150, 100)).toEqual({ delta: 50, ratio: 0.5 });
    expect(compare(50, 100)).toEqual({ delta: -50, ratio: -0.5 });
    expect(compare(100, 100)).toEqual({ delta: 0, ratio: 0 });
  });

  it('nothing to compare against gives a null ratio, never Infinity or NaN', () => {
    expect(compare(100, 0)).toEqual({ delta: 100, ratio: null });
    expect(compare(0, 0)).toEqual({ delta: 0, ratio: null });
    expect(compare(null, 100)).toEqual({ delta: null, ratio: null });
    expect(compare(100, null)).toEqual({ delta: null, ratio: null });
  });
});

describe('fulfilment timings (B2; from the order date, D6)', () => {
  const DAY = 24 * 60 * 60 * 1000;

  it('averages to one decimal, counting only orders with both ends', () => {
    expect(
      fulfilmentTimings([
        { createdAtMillis: 0, shippedAtMillis: 2 * DAY, deliveredAtMillis: 5 * DAY },
        { createdAtMillis: 0, shippedAtMillis: 1 * DAY },
        { createdAtMillis: 0, shippedAtMillis: DAY / 3 },
        { createdAtMillis: 0 }, // not shipped
        { createdAtMillis: 0, shippedAtMillis: null, deliveredAtMillis: 4 * DAY }, // pre-M5.2: no shippedAt
      ])
    ).toEqual({
      avgOrderToShippedDays: 1.1, // (2 + 1 + 0.333) / 3 = 1.111
      orderToShippedSamples: 3,
      avgShippedToDeliveredDays: 3,
      shippedToDeliveredSamples: 1,
    });
  });

  it('no samples → null averages, not 0', () => {
    expect(fulfilmentTimings([{ createdAtMillis: 0 }])).toEqual({
      avgOrderToShippedDays: null, orderToShippedSamples: 0, avgShippedToDeliveredDays: null, shippedToDeliveredSamples: 0,
    });
  });

  it('a negative duration is corrupt data and throws', () => {
    expect(() => fulfilmentTimings([{ createdAtMillis: DAY, shippedAtMillis: 0 }])).toThrow(ReportDataError);
    expect(() => fulfilmentTimings([{ createdAtMillis: 0, shippedAtMillis: DAY, deliveredAtMillis: 0 }])).toThrow(ReportDataError);
  });
});

describe('bucketizeInto (B2)', () => {
  it('sums into the shifted buckets of the previous period', () => {
    const r = makeRange('2026-09-01', '2026-09-30');
    const prev = shiftBuckets(buckets(r, 'day'), r.days);
    const rows = [noonIst('2026-08-02'), noonIst('2026-08-31'), noonIst('2026-08-01'), noonIst('2026-09-01')];
    const points = bucketizeInto(rows, prev, (t) => t, () => 0, (n) => n + 1);
    expect(points[0].value).toBe(1);
    expect(points[29].value).toBe(1);
    expect(points.reduce((n, p) => n + p.value, 0)).toBe(2); // 1 Aug and 1 Sep are outside
  });
});

describe('client report helpers (B5)', () => {
  const t = 1;

  it('walletMovement: credits are commissions and reversals; withdrawals (stored negative) are debits', () => {
    expect(
      walletMovement([
        { type: 'commission', amountPaise: 300, createdAtMillis: t },
        { type: 'withdrawal', amountPaise: -1000, createdAtMillis: t },
        { type: 'reversal', amountPaise: 1000, createdAtMillis: t },
      ])
    ).toEqual({
      creditsPaise: 1300,
      debitsPaise: 1000,
      netPaise: 300,
      byType: {
        commission: { count: 1, amountPaise: 300 },
        withdrawal: { count: 1, amountPaise: 1000 },
        reversal: { count: 1, amountPaise: 1000 },
        // M6.3 D2 (pre-approved, plan §6.2): the two new credit types, each its own row.
        rank_reward: { count: 0, amountPaise: 0 },
        admin_pool: { count: 0, amountPaise: 0 },
      },
    });
  });

  it('walletMovement: a wrong sign, a fraction or an unknown type throws', () => {
    expect(() => walletMovement([{ type: 'withdrawal', amountPaise: 1000, createdAtMillis: t }])).toThrow(ReportDataError);
    expect(() => walletMovement([{ type: 'commission', amountPaise: -1, createdAtMillis: t }])).toThrow(ReportDataError);
    expect(() => walletMovement([{ type: 'commission', amountPaise: 1.5, createdAtMillis: t }])).toThrow(ReportDataError);
    expect(() => walletMovement([{ type: 'purchase', amountPaise: 1, createdAtMillis: t }])).toThrow(ReportDataError);
  });

  it('commissionEarned: pending + available; the pending part separately; reversed excluded', () => {
    expect(
      commissionEarned([
        { status: 'pending', sponsorPosition: 1, amountPaise: 500, createdAtMillis: t },
        { status: 'available', sponsorPosition: 2, amountPaise: 300, createdAtMillis: t },
        { status: 'reversed', sponsorPosition: 3, amountPaise: 100, createdAtMillis: t },
      ])
    ).toEqual({ earnedPaise: 800, pendingPaise: 500 });
  });

  it('the privacy threshold is 3 members', () => {
    expect(TEAM_MIN_MEMBERS).toBe(3);
    expect([0, 1, 2, 3, 4].map(isLevelVisible)).toEqual([false, false, false, true, true]);
  });

  it('teamLevels: 1 and 2 members hidden, 3 shown; the total adds visible levels only', () => {
    const asked: number[] = [];
    const team = teamLevels([3, 2, 1, 3], (i) => {
      asked.push(i);
      return [6000, 7000, 9000, 300][i];
    });
    expect(team.levels).toEqual([
      { level: 1, label: 'L1', members: 3, teamSalesPaise: 6000 },
      { level: 2, label: 'L2', members: 2, teamSalesPaise: null, hidden: 'too_few_members' },
      { level: 3, label: 'L3', members: 1, teamSalesPaise: null, hidden: 'too_few_members' },
      { level: 4, label: 'L4', members: 3, teamSalesPaise: 300 },
    ]);
    expect(team.visibleTeamSalesPaise).toBe(6300);
    expect(team.hiddenLevels).toEqual([2, 3]);
    expect(team.totalMembers).toBe(9);
    expect(asked).toEqual([0, 3]); // a hidden level's sales are never asked for
  });

  it('teamLevels: a fractional visible total throws', () => {
    expect(() => teamLevels([3], () => 1.5)).toThrow(ReportDataError);
  });
});

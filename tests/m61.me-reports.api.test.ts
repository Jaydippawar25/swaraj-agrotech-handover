import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import { Query, Timestamp, type Firestore } from 'firebase-admin/firestore';

/**
 * M6.1 B5 — `GET /api/me/reports`, the client's own report (plan §5.1 R4;
 * SI-14; UX approval changes 1 and 5), against the Firestore emulator on its
 * own project, `demo-m61-me-reports`. Only token verification is faked.
 *
 * The caller `me` has a downline of 3 / 2 / 1 / 3 members on L1–L4 (so L2 and
 * L3 are hidden), a fifth-level member who must not be counted, and a second
 * client `other` whose data must never appear. The range is September 2025;
 * the previous period is 2–31 August 2025.
 */

const EMULATOR_TIMEOUT_MS = 60000;

vi.mock('@/lib/firebase-admin', async () => {
  const { initializeApp, getApps } = await import('firebase-admin/app');
  const { getFirestore, Timestamp, FieldValue } = await import('firebase-admin/firestore');
  const app = getApps().find((a) => a.name === 'm61-me-reports') ?? initializeApp({ projectId: 'demo-m61-me-reports' }, 'm61-me-reports');
  const tokens: Record<string, string> = {
    me_token: 'me',
    other_token: 'other',
    admin_token: 'admin_only',
    suspended_token: 'suspended_client',
    big_token: 'big',
    huge_token: 'huge',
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
import { GET as MyReports } from '../app/api/me/reports/route';
import { istDayStartMillis } from '../lib/reports/range';

const db = mockedDb as unknown as Firestore;
const ist = (date: string, hh = 12, mm = 0) => Timestamp.fromMillis(istDayStartMillis(date) + (hh * 60 + mm) * 60 * 1000);

const FROM = '2025-09-01';
const TO = '2025-09-30';

type Body = Record<string, unknown> & { data: Record<string, unknown> };

async function call(section: string | null, token = 'me_token', params: Record<string, string> = {}) {
  const q = new URLSearchParams({ ...(section === null ? {} : { section }), from: FROM, to: TO, ...params });
  const res = await MyReports(
    new Request(`http://localhost/api/me/reports?${q.toString()}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} })
  );
  return { status: res.status, body: (await res.json()) as Body };
}

const client = (name: string, sponsorId: string | null, status = 'active') => ({ roles: ['client'], status, name, sponsorId });
const order = (sellerId: string, status: string, amountPaise: number, createdAt: Timestamp, extra: Record<string, unknown> = {}) => ({
  sellerId,
  buyerId: 'someone',
  status,
  deliveryStatus: 'pending',
  amountPaise,
  createdAt,
  items: [],
  ...extra,
});

/** Team member ids and names: none of these may appear in any response. */
const MEMBERS: Record<string, { sponsor: string; name: string; status?: string }> = {
  member_l1_a: { sponsor: 'me', name: 'Private Person LA' },
  member_l1_b: { sponsor: 'me', name: 'Private Person LB' },
  member_l1_c: { sponsor: 'me', name: 'Private Person LC', status: 'suspended' }, // counted whatever the status
  member_l2_a: { sponsor: 'member_l1_a', name: 'Private Person MA' },
  member_l2_b: { sponsor: 'member_l1_a', name: 'Private Person MB' },
  member_l3_a: { sponsor: 'member_l2_a', name: 'Private Person NA' },
  member_l4_a: { sponsor: 'member_l3_a', name: 'Private Person OA' },
  member_l4_b: { sponsor: 'member_l3_a', name: 'Private Person OB' },
  member_l4_c: { sponsor: 'member_l3_a', name: 'Private Person OC' },
  member_l5_a: { sponsor: 'member_l4_a', name: 'Private Person PA' }, // fifth level: never counted
};

const FIXTURES: Record<string, Record<string, Record<string, unknown>>> = {
  users: {
    me: client('Me Myself', null),
    other: client('Other Client', null),
    admin_only: { roles: ['admin'], status: 'active', name: 'Admin' },
    suspended_client: client('Suspended Client', null, 'suspended'),
    big: client('Big Sponsor', null),
    ...Object.fromEntries(Object.entries(MEMBERS).map(([id, m]) => [id, client(m.name, m.sponsor, m.status)])),
  },
  orders: {
    // My own sales.
    m1: order('me', 'paid', 10000, ist('2025-09-05'), { items: [{ productId: 'p1', nameSnapshot: 'Seed drill', qty: 2, pricePaiseSnapshot: 5000 }] }),
    m2: order('me', 'refunded', 3000, ist('2025-09-06'), { items: [{ productId: 'p1', nameSnapshot: 'Seed drill', qty: 9, pricePaiseSnapshot: 333 }] }),
    m3: order('me', 'paid', 2000, ist('2025-09-30', 23, 30), { items: [{ productId: 'p2', nameSnapshot: 'Neem oil', qty: 1, pricePaiseSnapshot: 2000 }] }),
    m4: order('me', 'cancelled', 4444, ist('2025-09-07')),
    m5: order('me', 'paid', 4000, ist('2025-08-10'), { items: [{ productId: 'p1', nameSnapshot: 'Seed drill', qty: 1, pricePaiseSnapshot: 4000 }] }),
    // The team's sales.
    t1: order('member_l1_a', 'paid', 1000, ist('2025-09-03')),
    t2: order('member_l1_b', 'paid', 2000, ist('2025-09-04')),
    t3: order('member_l1_c', 'paid', 3000, ist('2025-09-05')),
    t4: order('member_l1_a', 'refunded', 500, ist('2025-09-06')), // not net sales
    t5: order('member_l2_a', 'paid', 7000, ist('2025-09-07')), // hidden level
    t6: order('member_l3_a', 'paid', 9000, ist('2025-09-08')), // hidden level
    t7: order('member_l4_a', 'paid', 100, ist('2025-09-09')),
    t8: order('member_l4_b', 'paid', 200, ist('2025-09-10')),
    t9: order('member_l5_a', 'paid', 50000, ist('2025-09-11')), // fifth level: never counted
    t10: order('member_l1_a', 'paid', 600, ist('2025-08-20')), // previous period
    // Purchases.
    x1: order('other', 'paid', 1500, ist('2025-09-07'), { buyerId: 'me' }),
    x2: order('other', 'pending', 999, ist('2025-09-08'), { buyerId: 'me' }),
    x3: order('me', 'paid', 777, ist('2025-08-01'), { buyerId: 'other' }),
    // The other client's sale, in range.
    o1: order('other', 'paid', 88888, ist('2025-09-12')),
  },
  commissions: {
    k1: { recipientId: 'me', status: 'pending', sponsorPosition: 1, amountPaise: 500, createdAt: ist('2025-09-05') },
    k2: { recipientId: 'me', status: 'available', sponsorPosition: 2, amountPaise: 300, createdAt: ist('2025-09-06') },
    k3: { recipientId: 'me', status: 'reversed', sponsorPosition: 3, amountPaise: 100, createdAt: ist('2025-09-07') },
    k4: { recipientId: 'other', status: 'available', sponsorPosition: 1, amountPaise: 999, createdAt: ist('2025-09-05') },
    k5: { recipientId: 'me', status: 'available', sponsorPosition: 1, amountPaise: 200, createdAt: ist('2025-08-15') },
  },
  walletTransactions: {
    w1: { userId: 'me', type: 'commission', amountPaise: 300, createdAt: ist('2025-09-06') },
    w2: { userId: 'me', type: 'withdrawal', amountPaise: -1000, createdAt: ist('2025-09-08') },
    w3: { userId: 'me', type: 'reversal', amountPaise: 1000, createdAt: ist('2025-09-09') },
    w4: { userId: 'other', type: 'commission', amountPaise: 5000, createdAt: ist('2025-09-06') },
  },
  // M6.3 D5 (pre-approved, plan §6.2): the rank data replaces the units-sold data.
  teamStats: {
    me: { activeMembers: 12, rankId: 's', rankName: 'Silver' },
  },
  rankRewards: {
    me_b: { uid: 'me', stepId: 'b', snapshot: { name: 'Bronze', minMembers: 5, reward: { type: 'wallet', amountPaise: 100000 } }, status: 'credited', unlockedAt: ist('2025-08-01') },
    me_s: { uid: 'me', stepId: 's', snapshot: { name: 'Silver', minMembers: 10, reward: { type: 'gift', description: 'Cap' } }, status: 'pending', unlockedAt: ist('2025-09-10') },
    other_g: { uid: 'other', stepId: 'g', snapshot: { name: 'Gold', minMembers: 20, reward: { type: 'wallet', amountPaise: 500000 } }, status: 'pending', unlockedAt: ist('2025-09-10') },
  },
  moneySettings: {
    ranks: {
      steps: [
        { id: 'b', name: 'Bronze', minMembers: 5, reward: { type: 'wallet', amountPaise: 100000 } },
        { id: 's', name: 'Silver', minMembers: 10, reward: { type: 'gift', description: 'Cap' } },
        { id: 'g', name: 'Gold', minMembers: 20, reward: { type: 'wallet', amountPaise: 500000 } },
      ],
    },
  },
};

/** `big` has 35 direct members, each with one paid order of ₹1 in range: two `in` batches (24 + 11, D30). */
const BIG_MEMBERS = Array.from({ length: 35 }, (_, i) => `big_member_${String(i).padStart(2, '0')}`);
/** `huge` has 5,001 direct members: over the 5,000 cap. */
const HUGE_MEMBERS = 5001;

async function writeAll(entries: Array<[string, string, Record<string, unknown>]>) {
  for (let i = 0; i < entries.length; i += 450) {
    const batch = db.batch();
    for (const [collection, id, data] of entries.slice(i, i + 450)) batch.set(db.collection(collection).doc(id), data);
    await batch.commit();
  }
}

beforeAll(async () => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) {
    throw new Error('FIRESTORE_EMULATOR_HOST is not set: run this suite through `npm test`.');
  }
  for (const name of [...Object.keys(FIXTURES)]) await db.recursiveDelete(db.collection(name));
  const entries: Array<[string, string, Record<string, unknown>]> = [];
  for (const [collection, docs] of Object.entries(FIXTURES)) {
    for (const [id, data] of Object.entries(docs)) entries.push([collection, id, data]);
  }
  BIG_MEMBERS.forEach((id) => {
    entries.push(['users', id, client(`Big member ${id}`, 'big')]);
    entries.push(['orders', `big_order_${id}`, order(id, 'paid', 100, ist('2025-09-15'))]);
  });
  entries.push(['users', 'huge', client('Huge Sponsor', null)]);
  for (let i = 0; i < HUGE_MEMBERS; i += 1) entries.push(['users', `huge_member_${i}`, { roles: ['client'], status: 'active', sponsorId: 'huge' }]);
  await writeAll(entries);
}, EMULATOR_TIMEOUT_MS);

afterEach(() => {
  vi.restoreAllMocks();
});

const SECTIONS = ['summary', 'earnings', 'team', 'selling', 'wallet', 'buying', 'ranks'];

describe('access: the caller only (SI-14)', () => {
  it.each(SECTIONS)('a client gets %s', async (section) => {
    const { status, body } = await call(section);
    expect(status).toBe(200);
    expect(body.section).toBe(section);
    expect(Object.keys(body).sort()).toEqual(['data', 'granularity', 'range', 'section']);
  });

  it('a non-client (admin only) gets 403', async () => {
    expect(await call('summary', 'admin_token')).toMatchObject({ status: 403, body: { code: 'FORBIDDEN' } });
  });

  it('a suspended client gets 403', async () => {
    expect(await call('summary', 'suspended_token')).toMatchObject({ status: 403, body: { code: 'ACCOUNT_SUSPENDED' } });
  });

  it('no token is 401; an unknown section 400; range errors 400 with their codes', async () => {
    expect((await call('summary', '')).status).toBe(401);
    expect(await call('everything')).toMatchObject({ status: 400, body: { code: 'INVALID_SECTION' } });
    expect(await call('summary', 'me_token', { to: '2099-01-01' })).toMatchObject({ status: 400, body: { code: 'RANGE_IN_FUTURE' } });
    expect(await call('summary', 'me_token', { g: 'year' })).toMatchObject({ status: 400, body: { code: 'INVALID_GRANULARITY' } });
  });

  it.each(SECTIONS)('a uid parameter is ignored: %s is identical with ?uid=other', async (section) => {
    const plain = await call(section);
    const spoofed = await call(section, 'me_token', { uid: 'other', userId: 'other', recipientId: 'other' });
    expect(spoofed.body).toEqual(plain.body);
  });

  it("a client with no sale and no commission has dataStartDate null (B6, B5b fix)", async () => {
    expect((await call("summary", "big_token")).body.data.dataStartDate).toBeNull();
  });

  it("the other client's figures never appear", async () => {
    expect((await call('buying')).body.data).toEqual({ orders: 1, totalPaise: 1500 }); // not other's ₹7.77
    const other = await call('buying', 'other_token');
    expect(other.body.data).toEqual({ orders: 0, totalPaise: 0 }); // x3 is August
  });
});

describe('every section, on the fixtures', () => {
  it('summary: commission earned with its pending part, my sales, units, and team sales of the visible levels', async () => {
    const { body } = await call('summary');
    expect(body.data.current).toEqual({
      commissionEarnedPaise: 800, // pending 500 + available 300; the reversed 100 is not earned
      commissionPendingPaise: 500,
      netSalesPaise: 12000, // 10000 + 2000; the refunded 3000 and the cancelled order are not net
      units: 3,
      teamSalesPaise: 6300, // L1 6000 + L4 300; hidden L2 and L3 left out
    });
    expect(body.data.previous).toEqual({
      commissionEarnedPaise: 200,
      commissionPendingPaise: 0,
      netSalesPaise: 4000,
      units: 1,
      teamSalesPaise: 600,
    });
    expect(body.data.previousRange).toEqual({ from: '2025-08-02', to: '2025-08-31' });
    expect(body.data.hiddenLevels).toEqual([2, 3]);
    expect((body.data.change as Record<string, unknown>).commissionEarnedPaise).toEqual({ delta: 600, ratio: 3 });
    // B6 (B5b fix): the oldest of my sales (x3, sold by me on 1 Aug) and my commissions (k5, 15 Aug).
    expect(body.data.dataStartDate).toBe('2025-08-01');
  });

  it('earnings: by status, by level (You, L1–L4) split by status, and earned per day', async () => {
    const { body } = await call('earnings');
    expect(body.data.earnedPaise).toBe(800);
    expect(body.data.pendingPaise).toBe(500);
    const byLevel = body.data.byLevel as Array<Record<string, unknown>>;
    expect(byLevel.map((l) => [l.label, l.pendingPaise, l.availablePaise, l.reversedPaise])).toEqual([
      ['You', 500, 0, 0],
      ['L1', 0, 300, 0],
      ['L2', 0, 0, 100],
      ['L3', 0, 0, 0],
      ['L4', 0, 0, 0],
    ]);
    const series = body.data.series as Array<{ key: string; earnedPaise: number }>;
    const byKey = Object.fromEntries(series.map((p) => [p.key, p.earnedPaise]));
    expect([byKey['2025-09-05'], byKey['2025-09-06'], byKey['2025-09-07']]).toEqual([500, 300, 0]); // reversed not earned
  });

  it('selling: the breakdown, an order at 23:30 IST on its own day, top products', async () => {
    const { body } = await call('selling');
    expect(body.data.breakdown).toEqual({ grossPaise: 15000, refundsPaise: 3000, netPaise: 12000, orders: 3, units: 3 });
    const series = body.data.series as Array<{ key: string; netPaise: number }>;
    expect(series.find((p) => p.key === '2025-09-30')?.netPaise).toBe(2000);
    expect((body.data.byNetSales as Array<{ productId: string }>).map((p) => p.productId)).toEqual(['p1', 'p2']);
  });

  it('wallet: credits and debits by type (withdrawals are stored negative)', async () => {
    const { body } = await call('wallet');
    expect(body.data).toEqual({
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

  it('buying: my paid purchases only', async () => {
    expect((await call('buying')).body.data).toEqual({ orders: 1, totalPaise: 1500 });
  });

  // M6.3 D5 (pre-approved, plan §6.2): the rank equivalent of the old rewards test.
  it('ranks: my team, my rank, the next step, and what I unlocked in the period', async () => {
    const { body } = await call('ranks');
    expect(body.data).toEqual({
      activeMembers: 12,
      rank: { id: 's', name: 'Silver' },
      next: { id: 'g', name: 'Gold', minMembers: 20, toGo: 8 },
      unlockedInPeriod: [{ id: 'me_s', stepId: 's', name: 'Silver', status: 'pending' }],
    });
  });
});

describe('team privacy (approval change 1, D12)', () => {
  it('levels with 3 / 2 / 1 / 3 members: shown, hidden, hidden, shown', async () => {
    const { body } = await call('team');
    expect(body.data.levels).toEqual([
      { level: 1, label: 'L1', members: 3, teamSalesPaise: 6000 },
      { level: 2, label: 'L2', members: 2, teamSalesPaise: null, hidden: 'too_few_members' },
      { level: 3, label: 'L3', members: 1, teamSalesPaise: null, hidden: 'too_few_members' },
      { level: 4, label: 'L4', members: 3, teamSalesPaise: 300 },
    ]);
  });

  it('a hidden level sends its member count and nothing else', async () => {
    const levels = (await call('team')).body.data.levels as Array<Record<string, unknown>>;
    for (const l of levels.filter((x) => x.hidden)) {
      expect(Object.keys(l).sort()).toEqual(['hidden', 'label', 'level', 'members', 'teamSalesPaise']);
      expect(l.teamSalesPaise).toBeNull();
    }
  });

  it('the total adds the visible levels only, and names the hidden ones', async () => {
    const { body } = await call('team');
    expect(body.data.visibleTeamSalesPaise).toBe(6300);
    expect(body.data.hiddenLevels).toEqual([2, 3]);
    expect(body.data.totalMembers).toBe(9); // the fifth-level member is not counted
    expect(body.data.membersCountAllStatuses).toBe(true); // the suspended L1 member counts
    expect(body.data.minMembersShown).toBe(3);
  });

  it('the hidden levels\' sales (7000, 9000) appear nowhere in any section', async () => {
    for (const section of SECTIONS) {
      const json = JSON.stringify((await call(section)).body);
      expect(json, section).not.toMatch(/\b7000\b|\b9000\b|\b16000\b|\b22300\b/);
    }
  });

  it('no team member name or id appears in any response', async () => {
    const needles = [...Object.keys(MEMBERS), ...Object.values(MEMBERS).map((m) => m.name), 'Other Client', 'Me Myself'];
    for (const section of SECTIONS) {
      const json = JSON.stringify((await call(section)).body);
      for (const needle of needles) expect(json, `${section} leaks ${needle}`).not.toContain(needle);
    }
  });
});

describe('traversal and batching', () => {
  it('more than 30 sellers are queried in batches (24 + 11, never over 30): sellerId in […], status == paid', async () => {
    const where = vi.spyOn(Query.prototype, 'where');
    const { status, body } = await call('team', 'big_token');
    expect(status).toBe(200);
    expect(body.data.levels).toEqual([
      { level: 1, label: 'L1', members: 35, teamSalesPaise: 3500 },
      { level: 2, label: 'L2', members: 0, teamSalesPaise: null, hidden: 'too_few_members' },
      { level: 3, label: 'L3', members: 0, teamSalesPaise: null, hidden: 'too_few_members' },
      { level: 4, label: 'L4', members: 0, teamSalesPaise: null, hidden: 'too_few_members' },
    ]);
    // The field-path overload: (field, op, value).
    const calls = where.mock.calls as unknown as Array<[string, string, unknown]>;
    const inSizes = calls
      .filter(([field, op]) => field === 'sellerId' && op === 'in')
      .map(([, , value]) => (value as unknown[]).length);
    expect(inSizes.length).toBeGreaterThanOrEqual(2);
    expect(Math.max(...inSizes)).toBeLessThanOrEqual(30);
    // 24, not 30: Firestore's 100-filter limit after expanding `in` (D30).
    expect(inSizes).toContain(24);
    expect(inSizes).toContain(11);
    const statusEq = calls.filter(([field, op, value]) => field === 'status' && op === '==' && value === 'paid');
    expect(statusEq.length).toBeGreaterThanOrEqual(2);
  }, 30_000); // D93: under full parallel emulator load this case once took 5012 ms against the 5 s default

  it('more than 5,000 members is 422 TEAM_TOO_LARGE', async () => {
    const { status, body } = await call('team', 'huge_token');
    expect(status).toBe(422);
    expect(body.code).toBe('TEAM_TOO_LARGE');
    expect(body.data).toBeUndefined();
  }, EMULATOR_TIMEOUT_MS);

  it('the team orders over the combined cap are 422 RANGE_TOO_LARGE', async () => {
    const aggregateProto = Object.getPrototypeOf(db.collection('orders').count());
    vi.spyOn(aggregateProto, 'get').mockResolvedValue({ data: () => ({ count: 7000 }) } as never);
    const { status, body } = await call('team', 'big_token'); // two batches × 7,000 is fine…
    expect(status).toBe(200);
    vi.restoreAllMocks();
    const proto2 = Object.getPrototypeOf(db.collection('orders').count());
    vi.spyOn(proto2, 'get').mockResolvedValue({ data: () => ({ count: 10001 }) } as never);
    const capped = await call('team', 'big_token'); // …two × 10,001 is over 20,000
    expect(capped.status).toBe(422);
    expect(capped.body).toMatchObject({ code: 'RANGE_TOO_LARGE', collection: 'orders (team)', count: 20002 });
    expect(body.data).toBeDefined();
  }, 30000); // B6: a longer timeout (two team reports) when emulator suites run in parallel; no assertion changed

  it('over the cap on my own sales: 422 and no document read', async () => {
    const aggregateProto = Object.getPrototypeOf(db.collection('orders').count());
    vi.spyOn(aggregateProto, 'get').mockResolvedValue({ data: () => ({ count: 20001 }) } as never);
    const read = vi.spyOn(Query.prototype, 'get');
    const { status, body } = await call('selling');
    expect(status).toBe(422);
    expect(body.code).toBe('RANGE_TOO_LARGE');
    expect(read).not.toHaveBeenCalled();
  });

  it('a failed query is 500 with a message, never zeros', async () => {
    vi.spyOn(Query.prototype, 'get').mockRejectedValue(new Error('UNAVAILABLE: down'));
    const { status, body } = await call('wallet');
    expect(status).toBe(500);
    expect(body.code).toBe('QUERY_FAILED');
    expect(body.data).toBeUndefined();
  });
});

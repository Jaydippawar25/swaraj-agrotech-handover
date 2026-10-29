import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * M5.1b §7.1 / §7.5 — admin overview and the additive `userName` on the payouts list.
 *
 * The overview endpoint exists because the old dashboard read collections with the
 * client SDK, was denied by rules, and rendered an error; and because one tile
 * queried a collection that does not exist and silently showed 0. So the two
 * behaviours these tests care about most are:
 *   - role/status gating, and
 *   - **a failure returns 500, never zeros** (the I-30 lesson).
 */

type Data = Record<string, unknown>;
type PayoutFixture = { id: string; bankSnapshot?: Record<string, string>; [field: string]: unknown };
type MockDoc = { id: string; data: () => Data };
/** The chainable query the mock builds; aggregations read from `state`. */
type MockQuery = {
  where: (field: string, op: string, value: unknown) => MockQuery;
  orderBy: () => MockQuery;
  /** Additive (M6.1 B6, D2): GET /api/admin/payouts reads .limit(n + 1). */
  limit: () => MockQuery;
  count: () => { get: () => Promise<{ data: () => { count: number } }> };
  aggregate: () => { get: () => Promise<{ data: () => { count: number; total: number } }> };
  get: () => Promise<{ docs: MockDoc[]; empty: boolean; forEach: (fn: (d: MockDoc) => void) => void }>;
};

/** Per-test control over what the aggregations return or throw. */
const state: {
  failWith: Error | null;
  counts: Record<string, number>;
  sums: Record<string, number>;
  commission: unknown;
  ranks: unknown;
  users: Record<string, Data>;
  payouts: PayoutFixture[];
} = {
  failWith: null,
  counts: {},
  sums: {},
  commission: undefined,
  ranks: undefined,
  users: {},
  payouts: [],
};

vi.mock('@/lib/firebase-admin', () => {
  /** Builds a chainable query whose aggregations read from `state`. */
  const makeQuery = (collection: string, clauses: string[] = []): MockQuery => {
    const key = () => [collection, ...clauses].join('|');
    return {
      where: (field: string, _op: string, value: unknown) =>
        makeQuery(collection, [...clauses, `${field}=${String(value)}`]),
      orderBy: () => makeQuery(collection, clauses),
      limit: () => makeQuery(collection, clauses), // Additive (M6.1 B6, D2).
      count: () => ({
        get: async () => {
          if (state.failWith) throw state.failWith;
          return { data: () => ({ count: state.counts[key()] ?? 0 }) };
        },
      }),
      aggregate: () => ({
        get: async () => {
          if (state.failWith) throw state.failWith;
          return {
            data: () => ({
              count: state.counts[key()] ?? 0,
              total: state.sums[key()] ?? 0,
            }),
          };
        },
      }),
      get: async () => {
        if (state.failWith) throw state.failWith;
        const docs = (collection === 'payouts' ? state.payouts : []).map((d) => ({
          id: d.id,
          data: () => d,
        }));
        return { docs, empty: docs.length === 0, forEach: (fn: (d: MockDoc) => void) => docs.forEach(fn) };
      },
    };
  };

  const db = {
    collection: (name: string) => ({
      ...makeQuery(name),
      doc: (id: string) => ({
        path: `${name}/${id}`,
        id,
        get: async () => {
          if (name === 'users' && state.users[id]) {
            return { exists: true, id, data: () => state.users[id] };
          }
          if (name === 'settings' && id === 'commission') {
            return { exists: state.commission !== undefined, id, data: () => state.commission };
          }
          if (name === 'moneySettings' && id === 'ranks') {
            return { exists: state.ranks !== undefined, id, data: () => state.ranks };
          }
          return { exists: false, id, data: () => undefined };
        },
      }),
    }),
    getAll: async (...refs: Array<{ id: string }>) =>
      refs.map((r) => {
        const id = r.id;
        return state.users[id]
          ? { exists: true, id, data: () => state.users[id] }
          : { exists: false, id, data: () => undefined };
      }),
  };

  return {
    auth: {
      verifyIdToken: vi.fn(async (token: string) => {
        const map: Record<string, string> = {
          admin_token: 'admin1',
          superadmin_token: 'superadmin1',
          client_token: 'client1',
          suspended_token: 'suspendedadmin',
        };
        if (map[token]) return { uid: map[token] };
        throw new Error('Invalid token');
      }),
    },
    db,
    FieldValue: { serverTimestamp: vi.fn(() => 'TIMESTAMP') },
    Timestamp: { fromDate: vi.fn() },
  };
});

vi.mock('firebase-admin/firestore', () => ({
  AggregateField: {
    count: () => ({ _t: 'count' }),
    sum: (f: string) => ({ _t: 'sum', f }),
  },
}));

import { GET as OverviewRoute } from '../app/api/admin/overview/route';
import { GET as AdminPayoutsRoute } from '../app/api/admin/payouts/route';

const req = (url: string, token: string) =>
  new Request(`http://localhost${url}`, {
    method: 'GET',
    headers: { Authorization: `Bearer ${token}` },
  });

const validCommission = {
  overallPercentage: 10,
  distributions: {
    length1: [100],
    length2: [60, 40],
    length3: [50, 30, 20],
    length4: [40, 30, 20, 10],
    length5: [40, 25, 15, 12, 8],
  },
};

beforeEach(() => {
  vi.clearAllMocks();
  state.failWith = null;
  state.commission = validCommission;
  state.ranks = {
    steps: [
      { id: 't1', name: 'Bronze', minMembers: 2, reward: { type: 'wallet', amountPaise: 10000 } },
      { id: 't2', name: 'Silver', minMembers: 5, reward: { type: 'gift', description: 'Cap' } },
    ],
  };
  state.payouts = [];
  state.users = {
    admin1: { roles: ['admin'], status: 'active', name: 'Ada Admin' },
    superadmin1: { roles: ['superadmin'], status: 'active', name: 'Sam Super' },
    client1: { roles: ['client'], status: 'active', name: 'Cleo Client' },
    suspendedadmin: { roles: ['admin'], status: 'suspended', name: 'Sus Pended' },
  };
  state.counts = {
    'orders|status=paid|deliveryStatus=pending': 3,
    'orders|status=paid|deliveryStatus=shipped': 2,
    'payouts|status=requested': 2,
    'payouts|status=approved': 1,
    'users|roles=client|status=active': 7,
    'users|status=suspended': 1,
    'invites|status=pending': 4,
    'invites|status=pending|role=client': 3,
    products: 12,
    'products|active=true': 9,
  };
  state.sums = {
    'payouts|status=requested': 1240000,
    'payouts|status=approved': 500000,
  };
});

describe('GET /api/admin/overview — access control', () => {
  it('a client is refused', async () => {
    const res = await OverviewRoute(req('/api/admin/overview', 'client_token'));
    expect(res.status).toBe(403);
  });

  it('a suspended admin is refused (A3)', async () => {
    const res = await OverviewRoute(req('/api/admin/overview', 'suspended_token'));
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe('ACCOUNT_SUSPENDED');
  });

  it('an invalid token is refused', async () => {
    const res = await OverviewRoute(req('/api/admin/overview', 'nope_token'));
    expect(res.status).toBe(401);
  });

  it('a missing bearer header is refused', async () => {
    const res = await OverviewRoute(new Request('http://localhost/api/admin/overview'));
    expect(res.status).toBe(401);
  });
});

describe('GET /api/admin/overview — payload', () => {
  it('an admin gets the counts and no config block', async () => {
    const res = await OverviewRoute(req('/api/admin/overview', 'admin_token'));
    expect(res.status).toBe(200);
    const body = await res.json();

    expect(body.ordersAwaitingDispatch).toBe(3);
    expect(body.ordersInTransit).toBe(2);
    expect(body.payoutsRequested).toEqual({ count: 2, amountPaise: 1240000 });
    expect(body.payoutsApproved).toEqual({ count: 1, amountPaise: 500000 });
    expect(body.activeClients).toBe(7);
    expect(body.suspendedUsers).toBe(1);
    expect(body.products).toEqual({ total: 12, active: 9 });

    // Only a superadmin can act on configuration, so only they are shown it.
    expect(body.config).toBeUndefined();
  });

  it('an admin sees only pending CLIENT invites, matching the invites GET scope', async () => {
    const res = await OverviewRoute(req('/api/admin/overview', 'admin_token'));
    expect((await res.json()).pendingInvites).toBe(3);
  });

  it('a superadmin sees all pending invites', async () => {
    const res = await OverviewRoute(req('/api/admin/overview', 'superadmin_token'));
    expect((await res.json()).pendingInvites).toBe(4);
  });

  it('a superadmin gets the config health block', async () => {
    const res = await OverviewRoute(req('/api/admin/overview', 'superadmin_token'));
    expect(res.status).toBe(200);
    // M6.3 D5 (pre-approved, plan §6.2): the reward-tier count removed; the rank steps instead.
    // M6.3 D6 (pre-approved): one added key, the latest completed month whose pool isn't paid (yyyy-mm).
    // M6.4 E4 (pre-approved, plan §6.2): the key is now the last completed financial year whose pool
    // isn't paid or closed (FY…), and null when that year had no delivered sales — as in this mock.
    expect((await res.json()).config).toEqual({ commissionValid: true, rankSteps: 2, poolNotRunYear: null });
  });

  it('reports an invalid commission config as not valid', async () => {
    state.commission = { overallPercentage: 10, distributions: { length1: [100] } };
    const res = await OverviewRoute(req('/api/admin/overview', 'superadmin_token'));
    expect((await res.json()).config.commissionValid).toBe(false);
  });

  it('reports a missing commission config as not valid', async () => {
    state.commission = undefined;
    const res = await OverviewRoute(req('/api/admin/overview', 'superadmin_token'));
    expect((await res.json()).config.commissionValid).toBe(false);
  });

  it('reports zero rank steps when none are configured', async () => {
    state.ranks = undefined;
    const res = await OverviewRoute(req('/api/admin/overview', 'superadmin_token'));
    expect((await res.json()).config.rankSteps).toBe(0);
  });

  it('a genuine zero is still reported as zero', async () => {
    state.counts['orders|status=paid|deliveryStatus=pending'] = 0;
    const res = await OverviewRoute(req('/api/admin/overview', 'admin_token'));
    expect(res.status).toBe(200);
    expect((await res.json()).ordersAwaitingDispatch).toBe(0);
  });
});

describe('GET /api/admin/overview — fails loudly, never zeros (I-30)', () => {
  it('an aggregation failure returns 500 with a clear message and no counts', async () => {
    state.failWith = new Error('boom from Firestore');

    const res = await OverviewRoute(req('/api/admin/overview', 'admin_token'));
    expect(res.status).toBe(500);

    const body = await res.json();
    expect(body.code).toBe('AGGREGATION_FAILED');
    expect(body.error).toContain('boom from Firestore');

    // Crucially: no zeroed counts are handed back that could be mistaken for data.
    expect(body.ordersAwaitingDispatch).toBeUndefined();
    expect(body.payoutsRequested).toBeUndefined();
    expect(body.products).toBeUndefined();
    expect(body.activeClients).toBeUndefined();
  });

  it('a missing-index failure says so explicitly', async () => {
    state.failWith = new Error(
      'FAILED_PRECONDITION: The query requires an index. You can create it here: https://console.firebase.google.com/...'
    );

    const res = await OverviewRoute(req('/api/admin/overview', 'superadmin_token'));
    expect(res.status).toBe(500);

    const body = await res.json();
    expect(body.code).toBe('INDEX_REQUIRED');
    expect(body.error).toMatch(/needs an index/i);
    expect(body.ordersAwaitingDispatch).toBeUndefined();
  });

  it('the failure path never returns a 200', async () => {
    state.failWith = new Error('any failure at all');
    for (const token of ['admin_token', 'superadmin_token']) {
      const res = await OverviewRoute(req('/api/admin/overview', token));
      expect(res.status).not.toBe(200);
    }
  });
});

describe('GET /api/admin/payouts — additive userName (§7.5)', () => {
  beforeEach(() => {
    state.users.user1 = { roles: ['client'], status: 'active', name: 'Cleo Client' };
    state.payouts = [
      {
        id: 'p1',
        userId: 'user1',
        amountPaise: 620000,
        status: 'requested',
        bankSnapshot: { holderName: 'Cleo Client', ifsc: 'HDFC0001234', last4: '4417' },
      },
      { id: 'p2', userId: 'ghost_user', amountPaise: 100000, status: 'approved' },
    ];
  });

  it('adds userName without disturbing the existing fields', async () => {
    const res = await AdminPayoutsRoute(req('/api/admin/payouts', 'admin_token'));
    expect(res.status).toBe(200);
    const { payouts } = await res.json();

    expect(payouts).toHaveLength(2);
    expect(payouts[0]).toMatchObject({
      id: 'p1',
      userId: 'user1',
      amountPaise: 620000,
      status: 'requested',
      userName: 'Cleo Client',
    });
    // Timestamps are still normalised to millis, as before.
    expect(typeof payouts[0].createdAt).toBe('number');
    expect(typeof payouts[0].updatedAt).toBe('number');
  });

  it('userName is null when the user no longer exists', async () => {
    const res = await AdminPayoutsRoute(req('/api/admin/payouts', 'admin_token'));
    const { payouts } = await res.json();
    expect(payouts[1].userName).toBeNull();
  });

  it('no accountNumber appears anywhere in the response', async () => {
    // Even if a bank document somehow carried one, it must never reach this API.
    state.users.user1.accountNumber = '123456789012';
    state.payouts[0].bankSnapshot!.accountNumber = '123456789012';

    const res = await AdminPayoutsRoute(req('/api/admin/payouts', 'admin_token'));
    const raw = await res.text();

    expect(raw).not.toContain('accountNumber');
    expect(raw).not.toContain('123456789012');
  });

  it('only the masked last4 is exposed for the destination', async () => {
    const res = await AdminPayoutsRoute(req('/api/admin/payouts', 'admin_token'));
    const { payouts } = await res.json();
    expect(payouts[0].bankSnapshot).toEqual({
      holderName: 'Cleo Client',
      ifsc: 'HDFC0001234',
      last4: '4417',
    });
  });

  it('a suspended admin is still refused', async () => {
    const res = await AdminPayoutsRoute(req('/api/admin/payouts', 'suspended_token'));
    expect(res.status).toBe(403);
  });

  it('a client is still refused', async () => {
    const res = await AdminPayoutsRoute(req('/api/admin/payouts', 'client_token'));
    expect(res.status).toBe(403);
  });
});

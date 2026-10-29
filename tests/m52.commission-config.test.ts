import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * M5.2 B1 — POST /api/admin/commission-config, whole-number percentages
 * (I-39, plan Q11a, §4.5).
 *
 * The engine checks each distribution with an exact `=== 100`, which is only
 * safe for whole numbers. The route now refuses any non-integer percentage
 * with 400 NON_INTEGER_PERCENTAGE before a transaction is started, so nothing
 * is written. The existing checks keep their order and their messages.
 */

type Ref = { path: string; id: string };
type UserDoc = { roles: string[]; status: string };

const txnLog: Array<{ op: 'get' | 'set'; path: string; data?: unknown }> = [];
const state: { users: Record<string, UserDoc>; transactions: number } = {
  users: {},
  transactions: 0,
};

vi.mock('@/lib/firebase-admin', () => {
  const snap = (id: string) =>
    state.users[id]
      ? { exists: true, id, data: () => state.users[id] }
      : { exists: false, id, data: () => undefined };

  const t = {
    get: async (ref: Ref) => {
      txnLog.push({ op: 'get', path: ref.path });
      return snap(ref.id);
    },
    set: (ref: Ref, data: unknown) => txnLog.push({ op: 'set', path: ref.path, data }),
  };

  return {
    auth: {
      verifyIdToken: vi.fn(async (token: string) => {
        const map: Record<string, string> = {
          superadmin_token: 'super1',
          admin_token: 'admin1',
          client_token: 'client1',
        };
        if (map[token]) return { uid: map[token] };
        throw new Error('Invalid token');
      }),
    },
    db: {
      collection: (name: string) => ({
        doc: (id: string) => ({
          path: `${name}/${id}`,
          id,
          get: async () => snap(id),
        }),
      }),
      runTransaction: vi.fn(async (cb: (txn: typeof t) => Promise<unknown>) => {
        state.transactions += 1;
        return cb(t);
      }),
    },
    FieldValue: { serverTimestamp: vi.fn(() => 'TIMESTAMP') },
    Timestamp: { fromDate: vi.fn() },
  };
});

import { POST } from '../app/api/admin/commission-config/route';

const validConfig = () => ({
  overallPercentage: 10,
  distributions: {
    length1: [100],
    length2: [60, 40],
    length3: [50, 30, 20],
    length4: [40, 30, 20, 10],
    length5: [40, 25, 20, 10, 5],
  },
});

const post = (token: string, body: unknown) =>
  POST(
    new Request('http://localhost/api/admin/commission-config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    })
  );

const writes = () => txnLog.filter((e) => e.op === 'set');

beforeEach(() => {
  vi.clearAllMocks();
  txnLog.length = 0;
  state.transactions = 0;
  state.users = {
    super1: { roles: ['superadmin'], status: 'active' },
    admin1: { roles: ['admin'], status: 'active' },
    client1: { roles: ['client'], status: 'active' },
  };
});

describe('POST /api/admin/commission-config — whole-number percentages (I-39)', () => {
  it('a decimal overallPercentage → 400 NON_INTEGER_PERCENTAGE, no transaction, no write', async () => {
    const res = await post('superadmin_token', { ...validConfig(), overallPercentage: 10.5 });

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: 'Percentages must be whole numbers.',
      code: 'NON_INTEGER_PERCENTAGE',
    });
    expect(state.transactions).toBe(0);
    expect(writes()).toEqual([]);
  });

  it('a decimal distribution value ([33.33, 33.33, 33.34]) → 400 NON_INTEGER_PERCENTAGE, no write', async () => {
    const body = validConfig();
    body.distributions.length3 = [33.33, 33.33, 33.34];
    const res = await post('superadmin_token', body);

    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe('NON_INTEGER_PERCENTAGE');
    expect(state.transactions).toBe(0);
    expect(writes()).toEqual([]);
  });

  it('whole numbers that sum to 100 → saved, caller re-read first', async () => {
    const res = await post('superadmin_token', validConfig());

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true, message: 'Commission configuration saved' });
    expect(txnLog[0]).toEqual({ op: 'get', path: 'users/super1' });
    // v0.5.3 fix 9 (pre-approved): the save is logged in the same transaction.
    expect(writes()).toEqual([
      {
        op: 'set',
        path: 'settings/commission',
        data: { ...validConfig(), updatedAt: 'TIMESTAMP', updatedBy: 'super1' },
      },
      {
        op: 'set',
        path: expect.stringMatching(/^moneySettingsLog\//),
        data: { setting: 'commission', before: null, after: validConfig(), byUid: 'super1', at: 'TIMESTAMP' },
      },
    ]);
  });

  it('the existing sum-mismatch check still → 400 with its existing message', async () => {
    const body = validConfig();
    body.distributions.length2 = [60, 30];
    const res = await post('superadmin_token', body);

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: 'length2 distribution does not total exactly 100% (was 90%)',
    });
    expect(state.transactions).toBe(0);
    expect(writes()).toEqual([]);
  });

  it.each([
    ['admin', 'admin_token'],
    ['client', 'client_token'],
  ])('a non-superadmin (%s) → 403, no write', async (_role, token) => {
    const res = await post(token, validConfig());

    expect(res.status).toBe(403);
    expect(state.transactions).toBe(0);
    expect(writes()).toEqual([]);
  });
});

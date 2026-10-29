import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * M5.1b §7.2 — PATCH /api/me/profile (decision Q6).
 *
 * The point of these tests is what the route *doesn't* do. It is a
 * self-service endpoint, so the interesting risk is a crafted body writing
 * something administrative: roles, status, sponsorId, email. Only `name` may
 * ever reach the document, and the caller is re-read inside the transaction
 * before the write (SI-7).
 */

type Data = Record<string, unknown>;
type Ref = { path: string };

const txnLog: Array<{ op: 'get' | 'set' | 'update'; path: string; data?: Data }> = [];

const state: { users: Record<string, Data>; usersInTxn: Record<string, Data> | null } = {
  users: {},
  usersInTxn: null,
};

vi.mock('@/lib/firebase-admin', () => {
  const t = {
    get: async (ref: Ref) => {
      txnLog.push({ op: 'get', path: ref.path });
      const id = String(ref.path).split('/')[1];
      const store = state.usersInTxn ?? state.users;
      return store[id]
        ? { exists: true, id, data: () => store[id] }
        : { exists: false, id, data: () => undefined };
    },
    set: (ref: Ref, data: Data) => txnLog.push({ op: 'set', path: ref.path, data }),
    update: (ref: Ref, data: Data) => txnLog.push({ op: 'update', path: ref.path, data }),
  };

  return {
    auth: {
      verifyIdToken: vi.fn(async (token: string) => {
        const map: Record<string, string> = {
          client_token: 'client1',
          admin_token: 'admin1',
          suspended_token: 'suspended1',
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
          get: async () =>
            state.users[id]
              ? { exists: true, id, data: () => state.users[id] }
              : { exists: false, id, data: () => undefined },
        }),
      }),
      runTransaction: vi.fn(async (cb: (txn: typeof t) => unknown) => cb(t)),
    },
    FieldValue: { serverTimestamp: vi.fn(() => 'TIMESTAMP') },
    Timestamp: { fromDate: vi.fn() },
  };
});

import { PATCH } from '../app/api/me/profile/route';

const patch = (token: string, body: unknown) =>
  PATCH(
    new Request('http://localhost/api/me/profile', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    })
  );

const writes = () => txnLog.filter((e) => e.op === 'set' || e.op === 'update');

beforeEach(() => {
  vi.clearAllMocks();
  txnLog.length = 0;
  state.usersInTxn = null;
  state.users = {
    client1: { roles: ['client'], status: 'active', name: 'Cleo Client' },
    admin1: { roles: ['admin'], status: 'active', name: 'Ada Admin' },
    suspended1: { roles: ['client'], status: 'suspended', name: 'Sus Pended' },
  };
});

describe('PATCH /api/me/profile — name only', () => {
  it('saves a trimmed name and returns it', async () => {
    const res = await patch('client_token', { name: '  Cleo Kumari  ' });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ name: 'Cleo Kumari' });

    expect(writes()).toEqual([
      { op: 'update', path: 'users/client1', data: { name: 'Cleo Kumari', updatedAt: 'TIMESTAMP' } },
    ]);
  });

  it('an admin may rename themselves too — this endpoint is not client-only', async () => {
    const res = await patch('admin_token', { name: 'Ada A' });
    expect(res.status).toBe(200);
    expect(writes()[0].path).toBe('users/admin1');
  });

  it('nothing but name and updatedAt is ever written', async () => {
    const res = await patch('client_token', {
      name: 'Cleo K',
      roles: ['superadmin'],
      status: 'active',
      sponsorId: 'someone_else',
      email: 'attacker@example.com',
      uid: 'another_user',
    });

    expect(res.status).toBe(200);
    expect(Object.keys(writes()[0].data!).sort()).toEqual(['name', 'updatedAt']);
  });
});

describe('PATCH /api/me/profile — validation', () => {
  it.each([
    ['a missing name', {}],
    ['a non-string name', { name: 42 }],
    ['an empty name', { name: '' }],
    ['a whitespace-only name', { name: '   ' }],
    ['an over-long name', { name: 'x'.repeat(81) }],
  ])('%s is refused with no write', async (_label, body) => {
    const res = await patch('client_token', body);
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe('INVALID_NAME');
    expect(txnLog).toHaveLength(0);
  });

  it('exactly 80 characters is accepted', async () => {
    const res = await patch('client_token', { name: 'x'.repeat(80) });
    expect(res.status).toBe(200);
  });
});

describe('PATCH /api/me/profile — access control and call order', () => {
  it('a suspended user is refused with no write', async () => {
    const res = await patch('suspended_token', { name: 'New Name' });
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe('ACCOUNT_SUSPENDED');
    expect(writes()).toHaveLength(0);
  });

  it('an invalid token is refused', async () => {
    const res = await patch('nope_token', { name: 'New Name' });
    expect(res.status).toBe(401);
    expect(txnLog).toHaveLength(0);
  });

  it('a missing bearer header is refused', async () => {
    const res = await PATCH(new Request('http://localhost/api/me/profile', { method: 'PATCH' }));
    expect(res.status).toBe(401);
  });

  it('the caller read is the first t.get and comes before the write (SI-7)', async () => {
    await patch('client_token', { name: 'Cleo K' });
    expect(txnLog[0]).toMatchObject({ op: 'get', path: 'users/client1' });
    expect(txnLog[1].op).toBe('update');
  });

  it('a suspension landing between the pre-check and the transaction blocks the write', async () => {
    state.usersInTxn = { client1: { roles: ['client'], status: 'suspended' } };

    const res = await patch('client_token', { name: 'Cleo K' });
    expect(res.status).toBe(403);
    expect(writes()).toHaveLength(0);
  });
});

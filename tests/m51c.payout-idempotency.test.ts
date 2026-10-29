import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * M5.1c P2 (§4.12, closes I-10) — the payout idempotency key is validated, and
 * an existing payout must belong to the caller.
 *
 * The key is caller-supplied and the payout ID derives from it (`req_{key}`), so
 * two things were wrong:
 *
 *   1. **No validation.** A `/` in the key changes the document path, and an
 *      unbounded string makes an unbounded ID.
 *   2. **No ownership check.** Passing another user's key returned *their*
 *      payout as this caller's success — leaking that it exists and its ID, and
 *      telling the caller a withdrawal had been requested when it had not.
 *
 * The read order inside the transaction is unchanged, and is asserted here:
 * caller → idempotency → bank → wallet, with every read before every write.
 */

type Op = { op: 'get' | 'set' | 'update'; path: string };
type Data = Record<string, unknown>;
type Ref = { path: string };

const ops: Op[] = [];
let transactionsStarted = 0;

const state: {
  users: Record<string, Data>;
  bankAccounts: Record<string, Data>;
  wallets: Record<string, Data>;
  payouts: Record<string, Data>;
} = { users: {}, bankAccounts: {}, wallets: {}, payouts: {} };

vi.mock('@/lib/firebase-admin', () => {
  const store = (col: string): Record<string, Data> =>
    col === 'users' ? state.users
      : col === 'bankAccounts' ? state.bankAccounts
      : col === 'wallets' ? state.wallets
      : state.payouts;

  const t = {
    get: async (ref: Ref) => {
      const path = String(ref.path);
      ops.push({ op: 'get', path });
      const [col, id] = path.split('/');
      const rec = store(col)[id];
      return rec
        ? { exists: true, id, data: () => rec }
        : { exists: false, id, data: () => undefined };
    },
    set: (ref: Ref) => ops.push({ op: 'set', path: String(ref.path) }),
    update: (ref: Ref) => ops.push({ op: 'update', path: String(ref.path) }),
  };

  return {
    auth: {
      verifyIdToken: vi.fn(async (token: string) => {
        const map: Record<string, string> = { client_token: 'client1', other_token: 'other1' };
        if (map[token]) return { uid: map[token] };
        throw new Error('Invalid token');
      }),
    },
    db: {
      collection: (col: string) => ({
        doc: (id?: string) => {
          const key = id ?? 'generated_id';
          return {
            path: `${col}/${key}`,
            id: key,
            get: async () => {
              const rec = store(col)[key];
              return rec
                ? { exists: true, id: key, data: () => rec }
                : { exists: false, id: key, data: () => undefined };
            },
          };
        },
      }),
      runTransaction: vi.fn(async (cb: (txn: typeof t) => unknown) => {
        transactionsStarted += 1;
        return cb(t);
      }),
    },
    FieldValue: {
      serverTimestamp: vi.fn(() => 'TIMESTAMP'),
      increment: vi.fn((v: number) => ({ _increment: v })),
    },
    Timestamp: { fromDate: vi.fn() },
  };
});

import { POST } from '../app/api/payouts/request/route';

const request = (token: string, body: unknown) =>
  POST(
    new Request('http://localhost/api/payouts/request', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    })
  );

const writes = () => ops.filter((o) => o.op !== 'get');

beforeEach(() => {
  vi.clearAllMocks();
  ops.length = 0;
  transactionsStarted = 0;

  state.users = {
    client1: { roles: ['client'], status: 'active', name: 'Cleo Client' },
    other1: { roles: ['client'], status: 'active', name: 'Otto Other' },
  };
  state.bankAccounts = {
    client1: { uid: 'client1', holderName: 'Cleo Client', ifsc: 'HDFC0001234', last4: '4417' },
    other1: { uid: 'other1', holderName: 'Otto Other', ifsc: 'HDFC0009999', last4: '9999' },
  };
  state.wallets = { client1: { balancePaise: 500000 }, other1: { balancePaise: 500000 } };
  state.payouts = {};
});

describe('another caller cannot reuse a key (409, no writes)', () => {
  it("someone else's key gives 409 IDEMPOTENCY_KEY_CONFLICT", async () => {
    // other1 already holds req_shared.
    state.payouts.req_shared = {
      id: 'req_shared',
      userId: 'other1',
      amountPaise: 999,
      status: 'requested',
    };

    const res = await request('client_token', { amountPaise: 10000, idempotencyKey: 'shared' });

    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe('IDEMPOTENCY_KEY_CONFLICT');
  });

  it('nothing is written, and the wallet is never even read', async () => {
    state.payouts.req_shared = { id: 'req_shared', userId: 'other1', amountPaise: 999, status: 'requested' };

    await request('client_token', { amountPaise: 10000, idempotencyKey: 'shared' });

    expect(writes()).toEqual([]);
    expect(ops.some((o) => o.path.startsWith('wallets/'))).toBe(false);
  });

  it("the other user's payout details do not leak into the response", async () => {
    state.payouts.req_shared = { id: 'req_shared', userId: 'other1', amountPaise: 777777, status: 'requested' };

    const raw = await (await request('client_token', { amountPaise: 10000, idempotencyKey: 'shared' })).text();

    expect(raw).not.toContain('777777');
    expect(raw).not.toContain('other1');
    expect(raw).not.toContain('req_shared');
  });
});

describe('the key is validated before any transaction', () => {
  it.each([
    ['a slash', 'has/slash'],
    ['an empty string', ''],
    ['129 characters', 'x'.repeat(129)],
    ['a space', 'has space'],
    ['a dot-dot path', '..'],
  ])('%s gives 400 INVALID_IDEMPOTENCY_KEY and starts no transaction', async (_label, key) => {
    const res = await request('client_token', { amountPaise: 10000, idempotencyKey: key });

    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe('INVALID_IDEMPOTENCY_KEY');
    expect(transactionsStarted).toBe(0);
    expect(ops).toEqual([]);
  });

  it.each([
    ['a number', 12345],
    ['an object', { key: 'x' }],
    ['an array', ['x']],
    ['a boolean', true],
  ])('a non-string key (%s) gives 400 and starts no transaction', async (_label, key) => {
    const res = await request('client_token', { amountPaise: 10000, idempotencyKey: key });

    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe('INVALID_IDEMPOTENCY_KEY');
    expect(transactionsStarted).toBe(0);
  });

  it.each([
    ['letters and digits', 'abc123'],
    ['an underscore', 'client1_1727000000000_ab12cd34'],
    ['a hyphen', 'a-b-c'],
    ['a single character', 'a'],
    ['exactly 128 characters', 'y'.repeat(128)],
  ])('a valid key (%s) is accepted', async (_label, key) => {
    const res = await request('client_token', { amountPaise: 10000, idempotencyKey: key });

    expect(res.status).toBe(200);
    expect(transactionsStarted).toBe(1);
  });
});

describe('the existing behaviour is untouched', () => {
  it('an absent key still creates a payout, with a generated ID', async () => {
    const res = await request('client_token', { amountPaise: 10000 });

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.message).toBe('Payout requested');
    expect(writes().some((w) => w.path === 'payouts/generated_id')).toBe(true);
  });

  it('a null key behaves like an absent one', async () => {
    const res = await request('client_token', { amountPaise: 10000, idempotencyKey: null });
    expect(res.status).toBe(200);
  });

  it("the caller's own retry returns the original payout, with no writes", async () => {
    state.payouts.req_mine = {
      id: 'req_mine',
      userId: 'client1',
      amountPaise: 10000,
      status: 'requested',
    };

    const res = await request('client_token', { amountPaise: 10000, idempotencyKey: 'mine' });
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.payoutId).toBe('req_mine');
    expect(body.message).toBe('Payout already requested');
    expect(writes()).toEqual([]);
  });

  it('the ID format is still req_{key}', async () => {
    await request('client_token', { amountPaise: 10000, idempotencyKey: 'k9' });
    expect(writes().some((w) => w.path === 'payouts/req_k9')).toBe(true);
  });

  it('an invalid amount is still refused, and before the key check', async () => {
    const res = await request('client_token', { amountPaise: -5, idempotencyKey: 'bad/key' });

    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe('Invalid amount');
    expect(transactionsStarted).toBe(0);
  });

  it('a missing bank account still gives 409 BANK_DETAILS_REQUIRED', async () => {
    delete state.bankAccounts.client1;

    const res = await request('client_token', { amountPaise: 10000, idempotencyKey: 'k1' });
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe('BANK_DETAILS_REQUIRED');
    expect(writes()).toEqual([]);
  });

  it('an insufficient balance is still 400', async () => {
    state.wallets.client1 = { balancePaise: 1 };

    const res = await request('client_token', { amountPaise: 10000, idempotencyKey: 'k1' });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe('Insufficient balance');
    expect(writes()).toEqual([]);
  });
});

describe('the read order is unchanged', () => {
  it('is caller -> idempotency -> bank -> wallet, with every read before every write', async () => {
    await request('client_token', { amountPaise: 10000, idempotencyKey: 'k1' });

    const reads = ops.filter((o) => o.op === 'get').map((o) => o.path);
    expect(reads).toEqual([
      'users/client1',
      'payouts/req_k1',
      'bankAccounts/client1',
      'wallets/client1',
    ]);

    const firstWrite = ops.findIndex((o) => o.op !== 'get');
    expect(firstWrite).toBeGreaterThan(0);
    expect(ops.slice(firstWrite).some((o) => o.op === 'get')).toBe(false);
  });

  it('the caller is still the first read on the conflict path too (SI-7)', async () => {
    state.payouts.req_shared = { id: 'req_shared', userId: 'other1', amountPaise: 1, status: 'requested' };

    await request('client_token', { amountPaise: 10000, idempotencyKey: 'shared' });

    expect(ops[0]).toMatchObject({ op: 'get', path: 'users/client1' });
    expect(ops[1]).toMatchObject({ op: 'get', path: 'payouts/req_shared' });
  });

  it('a suspended caller never reaches the transaction at all', async () => {
    state.users.client1.status = 'suspended';

    const res = await request('client_token', { amountPaise: 10000, idempotencyKey: 'k1' });

    // `loadCaller` is a pre-check outside the transaction (SI-7 keeps the
    // authoritative re-read inside it), so a suspended caller is refused before
    // any transactional read happens.
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe('ACCOUNT_SUSPENDED');
    expect(transactionsStarted).toBe(0);
    expect(ops).toEqual([]);
  });
});

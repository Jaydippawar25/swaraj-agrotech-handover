import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * M5.1b §7.4 — the payout-request bank requirement and masked snapshot
 * (decisions Q4a, Q4b, Q5).
 *
 * `POST /api/payouts/request` is a money route, so the change to it is additive
 * only: one extra read and one extra field. These tests pin down exactly that,
 * and nothing about the existing behaviour:
 *
 *   - no bank details on file → 409 BANK_DETAILS_REQUIRED, **no writes**;
 *   - with them → the payout carries `{ holderName, ifsc, last4 }` and no
 *     account number, even when the stored document has one;
 *   - an idempotent retry still returns the original payout;
 *   - the call order is caller → idempotency → bank → wallet → writes, so the
 *     SI-7 caller read is still the first `t.get` and reads still precede writes.
 */

const FULL_ACCOUNT = '123456784417';

type Data = Record<string, unknown>;
type Ref = { path: string };

const txnLog: Array<{ op: 'get' | 'set' | 'update'; path: string; data?: Data }> = [];

const state: {
  users: Record<string, Data>;
  bankAccounts: Record<string, Data>;
  wallets: Record<string, Data>;
  payouts: Record<string, Data>;
} = { users: {}, bankAccounts: {}, wallets: {}, payouts: {} };

vi.mock('@/lib/firebase-admin', () => {
  const t = {
    get: async (ref: Ref) => {
      const path = String(ref.path);
      txnLog.push({ op: 'get', path });
      const [collection, id] = path.split('/');
      const store =
        collection === 'users'
          ? state.users
          : collection === 'bankAccounts'
          ? state.bankAccounts
          : collection === 'wallets'
          ? state.wallets
          : state.payouts;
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
          nobank_token: 'nobank1',
        };
        if (map[token]) return { uid: map[token] };
        throw new Error('Invalid token');
      }),
    },
    db: {
      collection: (name: string) => ({
        doc: (id?: string) => {
          const key = id ?? 'generated_id';
          return {
            path: `${name}/${key}`,
            id: key,
            // Used by loadCaller's pre-check, outside the transaction.
            get: async () =>
              state.users[key]
                ? { exists: true, id: key, data: () => state.users[key] }
                : { exists: false, id: key, data: () => undefined },
          };
        },
      }),
      runTransaction: vi.fn(async (cb: (txn: typeof t) => unknown) => cb(t)),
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

const writes = () => txnLog.filter((e) => e.op === 'set' || e.op === 'update');
const payoutWrite = () => writes().find((w) => w.path.startsWith('payouts/'));

beforeEach(() => {
  vi.clearAllMocks();
  txnLog.length = 0;
  state.users = {
    client1: { roles: ['client'], status: 'active', name: 'Cleo Client' },
    nobank1: { roles: ['client'], status: 'active', name: 'Noah Nobank' },
  };
  state.wallets = { client1: { balancePaise: 500000 }, nobank1: { balancePaise: 500000 } };
  state.bankAccounts = {
    client1: {
      uid: 'client1',
      holderName: 'Cleo Client',
      // Present in the stored document on purpose: the snapshot must not pick it up.
      accountNumber: FULL_ACCOUNT,
      last4: '4417',
      ifsc: 'HDFC0001234',
      bankName: 'HDFC Bank',
    },
  };
  state.payouts = {};
});

describe('a payout requires bank details on file (Q4a)', () => {
  it('without them the request is 409 BANK_DETAILS_REQUIRED and nothing is written', async () => {
    const res = await request('nobank_token', { amountPaise: 10000 });

    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe('BANK_DETAILS_REQUIRED');

    // Crucially, the wallet is untouched: a refused request must not move money.
    expect(writes()).toHaveLength(0);
  });

  it('the wallet is never even read when the bank details are missing', async () => {
    await request('nobank_token', { amountPaise: 10000 });
    expect(txnLog.some((e) => e.path.startsWith('wallets/'))).toBe(false);
  });

  it('with them the request succeeds', async () => {
    const res = await request('client_token', { amountPaise: 10000 });
    expect(res.status).toBe(200);
    expect((await res.json()).success).toBe(true);
  });
});

describe('the payout stores a masked destination (Q4b, Q5)', () => {
  it('bankSnapshot carries holder, IFSC and last4 only', async () => {
    await request('client_token', { amountPaise: 10000 });

    expect(payoutWrite()!.data!.bankSnapshot).toEqual({
      holderName: 'Cleo Client',
      ifsc: 'HDFC0001234',
      last4: '4417',
    });
  });

  it('the full account number never reaches the payout document', async () => {
    await request('client_token', { amountPaise: 10000 });

    const serialised = JSON.stringify(writes());
    expect(serialised).not.toContain(FULL_ACCOUNT);
    expect(serialised).not.toContain('accountNumber');
  });

  it('the full account number never appears in the response', async () => {
    const res = await request('client_token', { amountPaise: 10000 });
    const raw = await res.text();
    expect(raw).not.toContain(FULL_ACCOUNT);
    expect(raw).not.toContain('accountNumber');
  });

  it('a partial bank document yields nulls, not a partial leak', async () => {
    state.bankAccounts.client1 = { uid: 'client1', accountNumber: FULL_ACCOUNT };

    await request('client_token', { amountPaise: 10000 });
    expect(payoutWrite()!.data!.bankSnapshot).toEqual({
      holderName: null,
      ifsc: null,
      last4: null,
    });
  });

  it('the existing payout fields are unchanged', async () => {
    await request('client_token', { amountPaise: 10000, idempotencyKey: 'k1' });

    expect(payoutWrite()!.data).toMatchObject({
      id: 'req_k1',
      userId: 'client1',
      amountPaise: 10000,
      status: 'requested',
      createdAt: 'TIMESTAMP',
      updatedAt: 'TIMESTAMP',
    });
  });
});

describe('the existing behaviour is untouched', () => {
  it('an idempotent retry still returns the original payout and writes nothing', async () => {
    state.payouts.req_k1 = { id: 'req_k1', userId: 'client1', amountPaise: 10000, status: 'requested' };

    const res = await request('client_token', { amountPaise: 10000, idempotencyKey: 'k1' });
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.payoutId).toBe('req_k1');
    expect(body.message).toBe('Payout already requested');
    expect(writes()).toHaveLength(0);
  });

  it('an idempotent retry does not require bank details — the payout already exists', async () => {
    state.payouts.req_k2 = { id: 'req_k2', userId: 'nobank1', amountPaise: 10000, status: 'requested' };

    const res = await request('nobank_token', { amountPaise: 10000, idempotencyKey: 'k2' });
    expect(res.status).toBe(200);
    expect((await res.json()).payoutId).toBe('req_k2');
  });

  it('an insufficient balance is still 400, after the bank check', async () => {
    state.wallets.client1 = { balancePaise: 100 };

    const res = await request('client_token', { amountPaise: 10000 });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe('Insufficient balance');
    expect(writes()).toHaveLength(0);
  });

  it('an invalid amount is refused before the transaction', async () => {
    const res = await request('client_token', { amountPaise: -5 });
    expect(res.status).toBe(400);
    expect(txnLog).toHaveLength(0);
  });

  it('the wallet is still debited by the requested amount', async () => {
    await request('client_token', { amountPaise: 10000 });

    expect(writes()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          op: 'update',
          path: 'wallets/client1',
          data: expect.objectContaining({ balancePaise: { _increment: -10000 } }),
        }),
      ])
    );
  });
});

describe('call order inside the transaction', () => {
  it('is caller → idempotency → bank → wallet, and every read precedes every write', async () => {
    await request('client_token', { amountPaise: 10000, idempotencyKey: 'k1' });

    const reads = txnLog.filter((e) => e.op === 'get').map((e) => e.path);
    expect(reads).toEqual([
      'users/client1',
      'payouts/req_k1',
      'bankAccounts/client1',
      'wallets/client1',
    ]);

    const firstWriteAt = txnLog.findIndex((e) => e.op !== 'get');
    expect(txnLog.slice(firstWriteAt).some((e) => e.op === 'get')).toBe(false);
  });

  it('the caller read is still the first t.get (SI-7)', async () => {
    await request('client_token', { amountPaise: 10000 });
    expect(txnLog[0]).toMatchObject({ op: 'get', path: 'users/client1' });
  });
});

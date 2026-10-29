import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * M5.1b §7.2 — GET / PUT /api/me/bank-details.
 *
 * Two invariants dominate this file, both from decision Q5:
 *   1. **The full account number never leaves the server.** Every assertion that
 *      matters is made against the raw response text, not a parsed field, so a
 *      leak anywhere in the payload fails the test.
 *   2. **`confirmAccountNumber` is validated server-side** and never stored.
 *      The form checks it as the user types; that is a convenience. This is the
 *      check that counts, so it is asserted independently of any UI.
 *
 * Plus the §5.6a pattern: the caller read is the first `t.get` in the
 * transaction and comes before the single write, so a concurrent suspension
 * cannot slip a write through.
 */

const FULL_ACCOUNT = '123456784417';

/** Records every transaction operation, in order, for the call-order tests. */
type Data = Record<string, unknown>;
type Ref = { path: string };

const txnLog: Array<{ op: 'get' | 'set' | 'update'; path: string; data?: Data }> = [];

const state: {
  users: Record<string, Data>;
  bankAccounts: Record<string, Data>;
  /** Set to make `requireActiveCallerInTxn` see a different document than loadCaller did. */
  usersInTxn: Record<string, Data> | null;
} = { users: {}, bankAccounts: {}, usersInTxn: null };

vi.mock('@/lib/firebase-admin', () => {
  const docFor = (collection: string, id: string) => ({
    path: `${collection}/${id}`,
    id,
    get: async () => {
      const store = collection === 'users' ? state.users : state.bankAccounts;
      return store[id]
        ? { exists: true, id, data: () => store[id] }
        : { exists: false, id, data: () => undefined };
    },
  });

  const t = {
    get: async (ref: Ref) => {
      txnLog.push({ op: 'get', path: ref.path });
      const [collection, id] = String(ref.path).split('/');
      if (collection === 'users') {
        const store = state.usersInTxn ?? state.users;
        return store[id]
          ? { exists: true, id, data: () => store[id] }
          : { exists: false, id, data: () => undefined };
      }
      const rec = state.bankAccounts[id];
      return rec ? { exists: true, id, data: () => rec } : { exists: false, id, data: () => undefined };
    },
    set: (ref: Ref, data: Data) => {
      txnLog.push({ op: 'set', path: ref.path, data });
    },
    update: (ref: Ref, data: Data) => {
      txnLog.push({ op: 'update', path: ref.path, data });
    },
  };

  return {
    auth: {
      verifyIdToken: vi.fn(async (token: string) => {
        const map: Record<string, string> = {
          client_token: 'client1',
          admin_token: 'admin1',
          superadmin_client_token: 'superclient1',
          suspended_token: 'suspended1',
        };
        if (map[token]) return { uid: map[token] };
        throw new Error('Invalid token');
      }),
    },
    db: {
      collection: (name: string) => ({ doc: (id: string) => docFor(name, id) }),
      runTransaction: vi.fn(async (cb: (txn: typeof t) => unknown) => cb(t)),
    },
    FieldValue: { serverTimestamp: vi.fn(() => 'TIMESTAMP') },
    Timestamp: { fromDate: vi.fn() },
  };
});

import { GET, PUT } from '../app/api/me/bank-details/route';

const get = (token: string) =>
  GET(new Request('http://localhost/api/me/bank-details', { headers: { Authorization: `Bearer ${token}` } }));

const put = (token: string, body: unknown) =>
  PUT(
    new Request('http://localhost/api/me/bank-details', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    })
  );

const validBody = {
  holderName: 'Cleo Client',
  accountNumber: FULL_ACCOUNT,
  confirmAccountNumber: FULL_ACCOUNT,
  ifsc: 'HDFC0001234',
  bankName: 'HDFC Bank',
};

/** Sets and updates always carry their data. */
const writes = () =>
  txnLog.filter((e) => e.op === 'set' || e.op === 'update') as Array<Required<(typeof txnLog)[number]>>;

beforeEach(() => {
  vi.clearAllMocks();
  txnLog.length = 0;
  state.usersInTxn = null;
  state.users = {
    client1: { roles: ['client'], status: 'active', name: 'Cleo Client' },
    admin1: { roles: ['admin'], status: 'active', name: 'Ada Admin' },
    superclient1: { roles: ['superadmin', 'client'], status: 'active', name: 'Sam Super' },
    suspended1: { roles: ['client'], status: 'suspended', name: 'Sus Pended' },
  };
  state.bankAccounts = {};
});

describe('GET /api/me/bank-details', () => {
  it('returns null when nothing is on file', async () => {
    const res = await get('client_token');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ bankDetails: null });
  });

  it('returns only the masked view — never the account number (Q5)', async () => {
    state.bankAccounts.client1 = {
      uid: 'client1',
      holderName: 'Cleo Client',
      accountNumber: FULL_ACCOUNT,
      last4: '4417',
      ifsc: 'HDFC0001234',
      bankName: 'HDFC Bank',
      updatedAt: { toMillis: () => 1737000000000 },
    };

    const res = await get('client_token');
    const raw = await res.text();

    expect(raw).not.toContain('accountNumber');
    expect(raw).not.toContain(FULL_ACCOUNT);

    expect(JSON.parse(raw)).toEqual({
      bankDetails: {
        holderName: 'Cleo Client',
        last4: '4417',
        ifsc: 'HDFC0001234',
        bankName: 'HDFC Bank',
        updatedAt: 1737000000000,
      },
    });
  });

  it('a plain admin is refused', async () => {
    const res = await get('admin_token');
    expect(res.status).toBe(403);
  });

  it('a superadmin who is also a client is allowed', async () => {
    const res = await get('superadmin_client_token');
    expect(res.status).toBe(200);
  });

  it('a suspended client is refused', async () => {
    const res = await get('suspended_token');
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe('ACCOUNT_SUSPENDED');
  });

  it('an unauthenticated request is refused', async () => {
    const res = await GET(new Request('http://localhost/api/me/bank-details'));
    expect(res.status).toBe(401);
  });
});

describe('PUT /api/me/bank-details — the confirmation is checked on the server', () => {
  it('a mismatch is 400 ACCOUNT_NUMBER_MISMATCH, with no transaction and no write', async () => {
    const res = await put('client_token', { ...validBody, confirmAccountNumber: '999999994417' });

    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe('ACCOUNT_NUMBER_MISMATCH');

    // Rejected before any Firestore work at all.
    expect(txnLog).toHaveLength(0);
    expect(state.bankAccounts.client1).toBeUndefined();
  });

  it('a missing confirmation is refused', async () => {
    const body: Record<string, unknown> = { ...validBody };
    delete body.confirmAccountNumber;
    const res = await put('client_token', body);
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe('INVALID_BANK_DETAILS');
    expect(writes()).toHaveLength(0);
  });

  it('confirmAccountNumber is never written to the document', async () => {
    const res = await put('client_token', validBody);
    expect(res.status).toBe(200);

    const written = writes();
    expect(written).toHaveLength(1);
    expect(written[0].path).toBe('bankAccounts/client1');
    expect(Object.keys(written[0].data)).not.toContain('confirmAccountNumber');
  });
});

describe('PUT /api/me/bank-details — validation', () => {
  it.each([
    ['a missing holder name', { holderName: undefined }, 'INVALID_BANK_DETAILS'],
    ['a one-character holder name', { holderName: 'C' }, 'INVALID_BANK_DETAILS'],
    ['an over-long holder name', { holderName: 'x'.repeat(101) }, 'INVALID_BANK_DETAILS'],
    ['a non-string account number', { accountNumber: 123456789 }, 'INVALID_BANK_DETAILS'],
    ['a missing IFSC', { ifsc: undefined }, 'INVALID_BANK_DETAILS'],
  ])('%s is refused', async (_label, patch, code) => {
    const body: Record<string, unknown> = { ...validBody, ...patch };
    for (const [k, v] of Object.entries(patch)) if (v === undefined) delete body[k];

    const res = await put('client_token', body);
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe(code);
    expect(writes()).toHaveLength(0);
  });

  it.each([
    ['too short', '12345678'],
    ['too long', '1234567890123456789'],
    ['letters', '12345678abc'],
    ['spaced', '1234 5678 9012'],
  ])('an account number that is %s is refused', async (_label, accountNumber) => {
    const res = await put('client_token', {
      ...validBody,
      accountNumber,
      confirmAccountNumber: accountNumber,
    });
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe('INVALID_ACCOUNT_NUMBER');
    expect(writes()).toHaveLength(0);
  });

  it.each([
    ['HDFC1001234', 'the fifth character must be 0'],
    ['HDF00001234', 'the first four must be letters'],
    ['HDFC000123', 'too short'],
    ['HDFC00012345', 'too long'],
    ['', 'empty'],
  ])('IFSC %s is refused (%s)', async (ifsc) => {
    const res = await put('client_token', { ...validBody, ifsc });
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe('INVALID_IFSC');
    expect(writes()).toHaveLength(0);
  });

  it('a lowercase IFSC is accepted and stored uppercased', async () => {
    const res = await put('client_token', { ...validBody, ifsc: 'hdfc0001234' });
    expect(res.status).toBe(200);
    expect(writes()[0].data.ifsc).toBe('HDFC0001234');
  });

  it('an over-long bank name is refused', async () => {
    const res = await put('client_token', { ...validBody, bankName: 'x'.repeat(81) });
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe('INVALID_BANK_NAME');
    expect(writes()).toHaveLength(0);
  });

  it('the bank name is optional and stored as null when omitted', async () => {
    const body: Record<string, unknown> = { ...validBody };
    delete body.bankName;
    const res = await put('client_token', body);
    expect(res.status).toBe(200);
    expect(writes()[0].data.bankName).toBeNull();
  });
});

describe('PUT /api/me/bank-details — success', () => {
  it('stores the number and derives last4, and returns neither', async () => {
    const res = await put('client_token', validBody);
    expect(res.status).toBe(200);

    const raw = await res.text();
    expect(raw).not.toContain(FULL_ACCOUNT);
    expect(raw).not.toContain('accountNumber');
    expect(raw).not.toContain('confirmAccountNumber');

    expect(JSON.parse(raw).bankDetails).toEqual({
      holderName: 'Cleo Client',
      last4: '4417',
      ifsc: 'HDFC0001234',
      bankName: 'HDFC Bank',
      updatedAt: null,
    });

    const doc = writes()[0].data;
    expect(doc.accountNumber).toBe(FULL_ACCOUNT);
    expect(doc.last4).toBe('4417');
    expect(doc.uid).toBe('client1');
  });

  it('createdAt is set on the first save and preserved on a change', async () => {
    await put('client_token', validBody);
    expect(writes()[0].data.createdAt).toBe('TIMESTAMP');

    txnLog.length = 0;
    state.bankAccounts.client1 = { createdAt: 'ORIGINAL', accountNumber: FULL_ACCOUNT };

    await put('client_token', { ...validBody, accountNumber: '555555559999', confirmAccountNumber: '555555559999' });
    expect(writes()[0].data.createdAt).toBe('ORIGINAL');
    expect(writes()[0].data.last4).toBe('9999');
  });

  it('a holder name is trimmed', async () => {
    await put('client_token', { ...validBody, holderName: '  Cleo Client  ' });
    expect(writes()[0].data.holderName).toBe('Cleo Client');
  });
});

describe('PUT /api/me/bank-details — access control', () => {
  it('a plain admin is refused before any Firestore work', async () => {
    const res = await put('admin_token', validBody);
    expect(res.status).toBe(403);
    expect(txnLog).toHaveLength(0);
  });

  it('a suspended client is refused', async () => {
    const res = await put('suspended_token', validBody);
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe('ACCOUNT_SUSPENDED');
    expect(writes()).toHaveLength(0);
  });

  it('an invalid token is refused', async () => {
    const res = await put('nope_token', validBody);
    expect(res.status).toBe(401);
    expect(txnLog).toHaveLength(0);
  });
});

describe('PUT /api/me/bank-details — the §5.6a in-transaction caller check', () => {
  it('the caller read is the first t.get and comes before the single write', async () => {
    await put('client_token', validBody);

    expect(txnLog[0]).toMatchObject({ op: 'get', path: 'users/client1' });

    const firstWriteAt = txnLog.findIndex((e) => e.op === 'set' || e.op === 'update');
    expect(firstWriteAt).toBeGreaterThan(0);
    expect(txnLog.slice(firstWriteAt).filter((e) => e.op === 'get')).toHaveLength(0);
    expect(writes()).toHaveLength(1);
  });

  it('a suspension landing between the pre-check and the transaction blocks the write', async () => {
    // loadCaller sees an active client; the transaction sees the suspension.
    state.usersInTxn = { client1: { roles: ['client'], status: 'suspended' } };

    const res = await put('client_token', validBody);
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe('ACCOUNT_SUSPENDED');
    expect(writes()).toHaveLength(0);
  });

  it('a client role removed between the pre-check and the transaction blocks the write', async () => {
    state.usersInTxn = { client1: { roles: ['admin'], status: 'active' } };

    const res = await put('client_token', validBody);
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe('FORBIDDEN');
    expect(writes()).toHaveLength(0);
  });
});

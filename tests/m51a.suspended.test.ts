import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Mock } from 'vitest';
import type { NextRequest } from 'next/server';

/**
 * I-11 + §5.6a — suspension must block every mutating route, and the
 * authoritative check happens INSIDE the transaction that performs the write.
 *
 * The mock deliberately disagrees with itself for the `racing` user: the plain
 * `.get()` pre-check sees `active`, while the in-transaction `t.get` sees
 * `suspended`. That simulates a suspension landing between the two, which is
 * exactly the race SI-7 exists to close.
 */

const txnCalls: string[] = [];

vi.mock('@/lib/firebase-admin', () => {
  const tSetMock = vi.fn();
  const tUpdateMock = vi.fn();
  const tDeleteMock = vi.fn();

  // status as seen by the PRE-CHECK (outside the transaction)
  const preCheckStatus: Record<string, Record<string, unknown>> = {
    suspended_user: { roles: ['client', 'admin', 'superadmin'], status: 'suspended' },
    nostatus_user: { roles: ['client', 'admin', 'superadmin'] }, // A5: missing status fails closed
    racing: { roles: ['client', 'admin', 'superadmin'], status: 'active' },
    demoted: { roles: ['superadmin'], status: 'active' },
    active_user: { roles: ['client', 'admin', 'superadmin'], status: 'active', sponsorId: null },
  };

  // status as seen INSIDE the transaction
  const inTxnStatus: Record<string, Record<string, unknown>> = {
    ...preCheckStatus,
    racing: { roles: ['client', 'admin', 'superadmin'], status: 'suspended' }, // suspended mid-flight
    demoted: { roles: ['admin'], status: 'active' }, // demoted mid-flight
  };

  return {
    auth: {
      verifyIdToken: vi.fn(async (token: string) => {
        const map: Record<string, string> = {
          suspended_token: 'suspended_user',
          nostatus_token: 'nostatus_user',
          racing_token: 'racing',
          demoted_token: 'demoted',
          active_token: 'active_user',
        };
        if (map[token]) return { uid: map[token] };
        throw new Error('Invalid token');
      }),
    },
    db: {
      collection: vi.fn((col: string) => {
        const ref = {
          where: vi.fn(() => ({
            limit: vi.fn(() => ({ __query: true })),
            __query: true,
            // Additive (M6.1 B6, D2): the payouts tab totals, where(status).count().
            count: vi.fn(() => ({ get: async () => ({ data: () => ({ count: 0 }) }) })),
          })),
          orderBy: vi.fn(() => ({
            get: async () => ({ docs: [], empty: true, forEach: () => {} }),
            // Additive (M6.1 B6, D2): the paged lists read orderBy(...).limit(n).get().
            limit: vi.fn(() => ({ get: async () => ({ docs: [], empty: true, forEach: () => {} }) })),
          })),
          get: async () => ({ docs: [], empty: true, forEach: () => {} }),
          // Additive (M6.1 B6, D2): the payouts "All" total, collection.count().
          count: vi.fn(() => ({ get: async () => ({ data: () => ({ count: 0 }) }) })),
          doc: vi.fn((id: string) => ({
            path: `${col}/${id || 'new_id'}`,
            id: id || 'new_id',
            get: async () => {
              if (col === 'users' && preCheckStatus[id]) {
                return { exists: true, data: () => preCheckStatus[id] };
              }
              if (col === 'orders' && id === 'order1') {
                return {
                  exists: true,
                  id,
                  data: () => ({
                    sellerId: 'seller1',
                    buyerId: 'active_user',
                    status: 'paid',
                    deliveryStatus: 'shipped',
                    items: [],
                    amountPaise: 1000,
                    commissionSnapshot: { overallPercentage: 10, distributions: { length1: [100] } },
                  }),
                };
              }
              return { exists: false };
            },
          })),
        };
        return ref;
      }),
      runTransaction: vi.fn(async (cb: (txn: unknown) => unknown) => {
        txnCalls.length = 0;
        return cb({
          get: async (queryOrRef: { __query?: boolean; path?: string }) => {
            if (queryOrRef?.__query) {
              txnCalls.push('get:query');
              return { docs: [], empty: true, forEach: () => {} };
            }
            const path = String(queryOrRef.path);
            txnCalls.push(`get:${path}`);
            const id = path.split('/')[1];
            if (path.startsWith('users/') && inTxnStatus[id]) {
              return { exists: true, data: () => inTxnStatus[id] };
            }
            if (path.startsWith('payouts/')) {
              return { exists: true, data: () => ({ status: 'requested', amountPaise: 100, userId: 'active_user' }) };
            }
            if (path.startsWith('wallets/')) {
              return { exists: true, data: () => ({ balancePaise: 100000 }) };
            }
            if (path.startsWith('purchases/')) {
              return { exists: true, data: () => ({ buyerId: 'racing', status: 'pending', razorpayOrderId: 'ro1' }) };
            }
            if (path.startsWith('orders/')) {
              return { exists: true, id, data: () => ({ sellerId: 'seller1', status: 'paid', deliveryStatus: 'shipped', items: [] }) };
            }
            if (path.startsWith('invites/')) {
              return { exists: true, data: () => ({ role: 'client' }) };
            }
            return { exists: false };
          },
          set: (...a: unknown[]) => { txnCalls.push('WRITE:set'); return tSetMock(...a); },
          update: (...a: unknown[]) => { txnCalls.push('WRITE:update'); return tUpdateMock(...a); },
          delete: (...a: unknown[]) => { txnCalls.push('WRITE:delete'); return tDeleteMock(...a); },
        });
      }),
    },
    FieldValue: { serverTimestamp: vi.fn(() => 'TIMESTAMP'), increment: vi.fn((v: number) => ({ _inc: v })) },
    Timestamp: { fromDate: vi.fn((d: Date) => ({ _d: d })) },
    tSetMock,
    tUpdateMock,
    tDeleteMock,
  };
});

import { POST as PayoutRequest } from '../app/api/payouts/request/route';
import { POST as PayoutProcess } from '../app/api/admin/payouts/process/route';
import { POST as OrderCancel } from '../app/api/orders/cancel/route';
import { POST as UpdateDelivery } from '../app/api/orders/update-delivery/route';
import { POST as CreateInvite } from '../app/api/admin/invites/route';
import { DELETE as DeleteInvite } from '../app/api/admin/invites/[token]/route';
import { POST as CommissionConfig } from '../app/api/admin/commission-config/route';
import { POST as RanksConfig } from '../app/api/admin/ranks-config/route';
import { PATCH as PatchUser } from '../app/api/admin/users/[uid]/route';
import { GET as AdminUsers } from '../app/api/admin/users/route';
import { GET as AdminOrders } from '../app/api/admin/orders/route';
import { GET as AdminPayouts } from '../app/api/admin/payouts/route';

const req = (url: string, token: string, body?: unknown, method = 'POST') =>
  new Request(`http://localhost${url}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

const validCommissionConfig = {
  overallPercentage: 10,
  distributions: {
    length1: [100],
    length2: [60, 40],
    length3: [50, 30, 20],
    length4: [40, 30, 20, 10],
    length5: [40, 25, 15, 12, 8],
  },
};

/** Every mutating route, with a request body that would otherwise succeed. */
const MUTATING_ROUTES: Array<{
  name: string;
  call: (token: string) => Promise<Response>;
  transactional: boolean;
}> = [
  {
    name: 'payouts/request',
    transactional: true,
    call: (t) => PayoutRequest(req('/api/payouts/request', t, { amountPaise: 100 })),
  },
  {
    name: 'admin/payouts/process',
    transactional: true,
    call: (t) => PayoutProcess(req('/api/admin/payouts/process', t, { payoutId: 'p1', status: 'approved' })),
  },
  {
    name: 'orders/cancel',
    transactional: true,
    call: (t) => OrderCancel(req('/api/orders/cancel', t, { orderId: 'order1' })),
  },
  {
    name: 'orders/update-delivery',
    transactional: true,
    call: (t) => UpdateDelivery(req('/api/orders/update-delivery', t, { orderId: 'order1', deliveryStatus: 'delivered' })),
  },
  {
    name: 'admin/invites POST',
    transactional: true,
    call: (t) => CreateInvite(req('/api/admin/invites', t, { role: 'client' }) as unknown as NextRequest),
  },
  {
    name: 'admin/invites DELETE',
    transactional: true,
    call: (t) =>
      DeleteInvite(req('/api/admin/invites/tok1', t, undefined, 'DELETE') as unknown as NextRequest, {
        params: Promise.resolve({ token: 'tok1' }),
      }),
  },
  {
    name: 'admin/commission-config',
    transactional: true,
    call: (t) => CommissionConfig(req('/api/admin/commission-config', t, validCommissionConfig)),
  },
  {
    // M6.3 D5 (pre-approved, plan §6.2): the rank settings replace the reward settings.
    name: 'admin/ranks-config',
    transactional: true,
    call: (t) => RanksConfig(req('/api/admin/ranks-config', t, { steps: [] })),
  },
  {
    name: 'admin/users/[uid] PATCH',
    transactional: true,
    call: (t) =>
      PatchUser(req('/api/admin/users/target', t, { status: 'suspended' }) as unknown as NextRequest, {
        params: Promise.resolve({ uid: 'target' }),
      }),
  },
];

const PRIVILEGED_READS: Array<{ name: string; call: (t: string) => Promise<Response> }> = [
  { name: 'admin/users GET', call: (t) => AdminUsers(req('/api/admin/users', t, undefined, 'GET') as unknown as NextRequest) },
  { name: 'admin/orders GET', call: (t) => AdminOrders(req('/api/admin/orders', t, undefined, 'GET')) },
  { name: 'admin/payouts GET', call: (t) => AdminPayouts(req('/api/admin/payouts', t, undefined, 'GET')) },
];

describe('M5.1a I-11 — a suspended caller is refused by every mutating route', () => {
  let tSetMock: Mock, tUpdateMock: Mock, tDeleteMock: Mock;

  beforeEach(async () => {
    vi.clearAllMocks();
    const mod = (await import('@/lib/firebase-admin')) as unknown as { tSetMock: Mock; tUpdateMock: Mock; tDeleteMock: Mock };
    tSetMock = mod.tSetMock;
    tUpdateMock = mod.tUpdateMock;
    tDeleteMock = mod.tDeleteMock;
  });

  it.each(MUTATING_ROUTES.map((r) => [r.name, r] as const))(
    '%s refuses a suspended caller and writes nothing',
    async (_name, route) => {
      const res = await route.call('suspended_token');
      expect(res.status).toBe(403);
      expect((await res.json()).code).toBe('ACCOUNT_SUSPENDED');
      expect(tSetMock).not.toHaveBeenCalled();
      expect(tUpdateMock).not.toHaveBeenCalled();
      expect(tDeleteMock).not.toHaveBeenCalled();
    }
  );

  it.each(MUTATING_ROUTES.map((r) => [r.name, r] as const))(
    '%s fails closed when status is missing entirely (A5)',
    async (_name, route) => {
      const res = await route.call('nostatus_token');
      expect(res.status).toBe(403);
      expect((await res.json()).code).toBe('ACCOUNT_SUSPENDED');
      expect(tSetMock).not.toHaveBeenCalled();
      expect(tUpdateMock).not.toHaveBeenCalled();
      expect(tDeleteMock).not.toHaveBeenCalled();
    }
  );
});

describe('M5.1a §5.6a — the suspension race is closed inside the transaction', () => {
  let tSetMock: Mock, tUpdateMock: Mock, tDeleteMock: Mock;

  beforeEach(async () => {
    vi.clearAllMocks();
    const mod = (await import('@/lib/firebase-admin')) as unknown as { tSetMock: Mock; tUpdateMock: Mock; tDeleteMock: Mock };
    tSetMock = mod.tSetMock;
    tUpdateMock = mod.tUpdateMock;
    tDeleteMock = mod.tDeleteMock;
  });

  it.each(MUTATING_ROUTES.filter((r) => r.transactional).map((r) => [r.name, r] as const))(
    '%s aborts when the caller is suspended between the pre-check and the transaction',
    async (_name, route) => {
      // `racing` reads as active on the plain .get() but suspended on t.get().
      const res = await route.call('racing_token');
      expect(res.status).toBe(403);
      expect((await res.json()).code).toBe('ACCOUNT_SUSPENDED');
      expect(tSetMock).not.toHaveBeenCalled();
      expect(tUpdateMock).not.toHaveBeenCalled();
      expect(tDeleteMock).not.toHaveBeenCalled();
    }
  );

  it.each(MUTATING_ROUTES.filter((r) => r.transactional).map((r) => [r.name, r] as const))(
    '%s reads the caller first, before any other read and before any write',
    async (_name, route) => {
      await route.call('racing_token');
      expect(txnCalls.length).toBeGreaterThan(0);
      expect(txnCalls[0]).toBe('get:users/racing');
      expect(txnCalls.filter((c) => c.startsWith('WRITE:'))).toEqual([]);
    }
  );

  it('payout approval aborts when the caller is demoted mid-flight (role re-check)', async () => {
    const res = await PayoutProcess(
      req('/api/admin/payouts/process', 'demoted_token', { payoutId: 'p1', status: 'approved' })
    );
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe('FORBIDDEN');
    expect(tUpdateMock).not.toHaveBeenCalled();
    expect(tSetMock).not.toHaveBeenCalled();
  });

  it('a suspended caller does not get an idempotent success from payouts/request', async () => {
    const res = await PayoutRequest(
      req('/api/payouts/request', 'racing_token', { amountPaise: 100, idempotencyKey: 'idem1' })
    );
    expect(res.status).toBe(403);
    const body = await res.json();
    expect(body.code).toBe('ACCOUNT_SUSPENDED');
    expect(body.success).toBeUndefined();
    // the caller read happened before the idempotency probe
    expect(txnCalls[0]).toBe('get:users/racing');
  });
});

describe('M5.1a A3 — suspended admins lose privileged reads too', () => {
  beforeEach(() => vi.clearAllMocks());

  it.each(PRIVILEGED_READS.map((r) => [r.name, r] as const))(
    '%s refuses a suspended admin',
    async (_name, route) => {
      const res = await route.call('suspended_token');
      expect(res.status).toBe(403);
      expect((await res.json()).code).toBe('ACCOUNT_SUSPENDED');
    }
  );

  it.each(PRIVILEGED_READS.map((r) => [r.name, r] as const))(
    '%s still serves an active admin',
    async (_name, route) => {
      const res = await route.call('active_token');
      expect(res.status).toBe(200);
    }
  );
});

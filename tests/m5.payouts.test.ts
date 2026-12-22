import { describe, it, expect, vi, beforeEach } from 'vitest';
import { POST as PayoutRequestRoute } from '../app/api/payouts/request/route';
import { POST as PayoutProcessRoute } from '../app/api/admin/payouts/process/route';
import type { Mock } from 'vitest';
import { GET as PayoutListRoute } from '../app/api/admin/payouts/route';

/** The only part of a document reference these mocks hand around. */
type MockRef = { path: string; id?: string };

vi.mock('@/lib/firebase-admin', async () => {
  const tSetMock = vi.fn();
  const tUpdateMock = vi.fn();
  
  const mockT = {
    get: async (ref: MockRef) => {
      // SI-7: every mutating route now re-reads the caller inside the transaction.
      if (ref.path === 'users/superadmin1') {
        return { exists: true, data: () => ({ roles: ['superadmin'], status: 'active' }) };
      }
      if (ref.path === 'users/admin1') {
        return { exists: true, data: () => ({ roles: ['admin'], status: 'active' }) };
      }
      if (ref.path === 'users/user1') {
        return { exists: true, data: () => ({ roles: ['client'], status: 'active' }) };
      }
      if (ref.path === 'users/poor_user') {
        return { exists: true, data: () => ({ roles: ['client'], status: 'active' }) };
      }
      if (ref.path === 'users/suspended_user') {
        return { exists: true, data: () => ({ roles: ['client'], status: 'suspended' }) };
      }
      // M5.1b §7.4: a payout request now requires bank details on file, so the
      // two clients that request payouts here need one (fixture-only, the
      // category §8.2 permits). `poor_user` has one too, otherwise the
      // insufficient-balance case would stop at the bank check instead.
      if (ref.path === 'bankAccounts/user1' || ref.path === 'bankAccounts/poor_user') {
        return {
          exists: true,
          data: () => ({
            holderName: 'Cleo Client',
            ifsc: 'HDFC0001234',
            last4: '4417',
            // Present in the stored document, and deliberately never read into
            // the payout snapshot — asserted in tests/m51b.payout-bank.test.ts.
            accountNumber: '123456784417',
          }),
        };
      }
      if (ref.path.includes('wallets/user1')) {
        return { exists: true, data: () => ({ balancePaise: 5000 }) };
      }
      if (ref.path.includes('wallets/poor_user')) {
        return { exists: true, data: () => ({ balancePaise: 100 }) };
      }
      if (ref.path.includes('payouts/req_idem1')) {
        return { exists: true, id: 'req_idem1', data: () => ({ status: 'requested', amountPaise: 2000, userId: 'user1' }) };
      }
      if (ref.path.includes('payouts/p2_rejected')) {
        return { exists: true, data: () => ({ status: 'rejected', amountPaise: 2000, userId: 'user1' }) };
      }
      if (ref.path.includes('payouts/p1')) {
        return { exists: true, data: () => ({ status: 'requested', amountPaise: 2000, userId: 'user1' }) };
      }
      return { exists: false };
    },
    set: tSetMock,
    update: tUpdateMock
  };

  return {
    auth: {
      verifyIdToken: vi.fn(async (token) => {
        if (token === 'admin_token') return { uid: 'admin1' };
        if (token === 'superadmin_token') return { uid: 'superadmin1' };
        if (token === 'poor_token') return { uid: 'poor_user' };
        if (token === 'suspended_token') return { uid: 'suspended_user' };
        if (token === 'unauth_token') throw new Error("Invalid token");
        return { uid: 'user1' };
      })
    },
    db: {
      collection: vi.fn((col) => ({
        // GET /api/admin/payouts lists the queue via orderBy(...).get()
        orderBy: vi.fn(() => ({
          get: async () => ({
            docs: [
              { id: 'p1', data: () => ({ userId: 'user1', amountPaise: 2000, status: 'requested' }) }
            ]
          }),
          // Additive (M6.1 B6, D2): the page is read with .limit(n).get().
          limit: vi.fn(() => ({
            get: async () => ({
              docs: [{ id: 'p1', data: () => ({ userId: 'user1', amountPaise: 2000, status: 'requested' }) }],
            }),
          })),
        })),
        // Additive (M6.1 B6, D2): the per-tab totals, count() and where(status).count().
        count: vi.fn(() => ({ get: async () => ({ data: () => ({ count: 1 }) }) })),
        where: vi.fn(() => ({ count: vi.fn(() => ({ get: async () => ({ data: () => ({ count: 1 }) }) })) })),
        doc: vi.fn((id) => ({
          path: `${col}/${id || 'new_id'}`,
          id: id || 'new_id',
          get: async () => {
            if (col === 'users' && id === 'admin1') return { exists: true, data: () => ({ roles: ['admin'], status: 'active' }) };
            if (col === 'users' && id === 'superadmin1') return { exists: true, data: () => ({ roles: ['superadmin'], status: 'active' }) };
            if (col === 'users' && id === 'user1') return { exists: true, data: () => ({ roles: ['client'], status: 'active' }) };
            if (col === 'users' && id === 'poor_user') return { exists: true, data: () => ({ roles: ['client'], status: 'active' }) };
            if (col === 'users' && id === 'suspended_user') return { exists: true, data: () => ({ roles: ['client'], status: 'suspended' }) };
            return { exists: false };
          }
        }))
      })),
      runTransaction: vi.fn(async (cb) => {
        return await cb(mockT);
      }),
      // GET /api/admin/payouts batch-reads the distinct users to add the
      // additive `userName` field (M5.1b §7.5).
      getAll: vi.fn(async (...refs: MockRef[]) =>
        refs.map((r: MockRef) => {
          const id = r.id;
          if (id === 'user1') return { exists: true, id, data: () => ({ name: 'Cleo Client' }) };
          return { exists: false, id, data: () => undefined };
        })
      )
    },
    FieldValue: {
      serverTimestamp: vi.fn(() => 'TIMESTAMP'),
      increment: vi.fn((val) => ({ _increment: val }))
    },
    tSetMock,
    tUpdateMock
  };
});

describe('M5 Payouts logic', () => {
  let tSetMock: Mock;
  let tUpdateMock: Mock;

  beforeEach(async () => {
    vi.clearAllMocks();
    const mockModule = (await import('@/lib/firebase-admin')) as unknown as {
      tSetMock: Mock;
      tUpdateMock: Mock;
    };
    tSetMock = mockModule.tSetMock;
    tUpdateMock = mockModule.tUpdateMock;
  });

  it('1. Request Payout: valid request deducts wallet', async () => {
    const req = new Request('http://localhost/api/payouts/request', {
      method: 'POST',
      headers: { 'Authorization': 'Bearer test_token' },
      body: JSON.stringify({ amountPaise: 2000 })
    });
    
    const res = await PayoutRequestRoute(req);
    expect(res.status).toBe(200);

    // Checks Wallet deduction
    expect(tUpdateMock).toHaveBeenCalledWith(
      expect.objectContaining({ path: 'wallets/user1' }),
      expect.objectContaining({ balancePaise: { _increment: -2000 } })
    );

    // Checks Payout created in requested state awaiting Superadmin approval
    expect(tSetMock).toHaveBeenCalledWith(
      expect.objectContaining({ path: expect.stringMatching(/^payouts\//) }),
      expect.objectContaining({ status: 'requested', amountPaise: 2000, userId: 'user1' })
    );
  });

  it('2. Request Payout: idempotent request does not deduct wallet twice', async () => {
    const req = new Request('http://localhost/api/payouts/request', {
      method: 'POST',
      headers: { 'Authorization': 'Bearer test_token' },
      body: JSON.stringify({ amountPaise: 2000, idempotencyKey: 'idem1' })
    });
    
    const res = await PayoutRequestRoute(req);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.message).toBe('Payout already requested');
    
    expect(tUpdateMock).not.toHaveBeenCalled();
    expect(tSetMock).not.toHaveBeenCalled();
  });

  it('3. Request Payout: unauthorized request', async () => {
    const req = new Request('http://localhost/api/payouts/request', {
      method: 'POST',
      headers: { 'Authorization': 'Bearer unauth_token' },
      body: JSON.stringify({ amountPaise: 2000 })
    });
    const res = await PayoutRequestRoute(req);
    expect(res.status).toBe(401);
  });

  it('4. Request Payout: insufficient funds throws', async () => {
    const req = new Request('http://localhost/api/payouts/request', {
      method: 'POST',
      headers: { 'Authorization': 'Bearer poor_token' },
      body: JSON.stringify({ amountPaise: 2000 }) // wallet has 100
    });
    
    const res = await PayoutRequestRoute(req);
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toBe('Insufficient balance');
    
    // Asserts no deduction happens
    expect(tUpdateMock).not.toHaveBeenCalled();
    expect(tSetMock).not.toHaveBeenCalled();
  });

  it('5. Process Payout: unauthorized admin', async () => {
    const req = new Request('http://localhost/api/admin/payouts/process', {
      method: 'POST',
      headers: { 'Authorization': 'Bearer test_token' }, // user1 is not admin
      body: JSON.stringify({ payoutId: 'p1', status: 'approved' })
    });
    
    const res = await PayoutProcessRoute(req);
    expect(res.status).toBe(403);
  });

  it('6. Process Payout: approve (D1: superadmin only)', async () => {
    const req = new Request('http://localhost/api/admin/payouts/process', {
      method: 'POST',
      headers: { 'Authorization': 'Bearer superadmin_token' },
      body: JSON.stringify({ payoutId: 'p1', status: 'approved' })
    });
    
    const res = await PayoutProcessRoute(req);
    expect(res.status).toBe(200);
  });

  it('7. Process Payout: repeated rejection cannot refund twice', async () => {
    const req = new Request('http://localhost/api/admin/payouts/process', {
      method: 'POST',
      headers: { 'Authorization': 'Bearer superadmin_token' },
      body: JSON.stringify({ payoutId: 'p2_rejected', status: 'rejected' })
    });
    
    const res = await PayoutProcessRoute(req);
    expect(res.status).toBe(500); // Because transition is invalid
    
    expect(tUpdateMock).not.toHaveBeenCalled();
  });

  it('8. Process Payout: reject refunds wallet', async () => {
    const req = new Request('http://localhost/api/admin/payouts/process', {
      method: 'POST',
      headers: { 'Authorization': 'Bearer superadmin_token' },
      body: JSON.stringify({ payoutId: 'p1', status: 'rejected' })
    });
    
    const res = await PayoutProcessRoute(req);
    expect(res.status).toBe(200);
    
    // Wallet refunded
    expect(tUpdateMock).toHaveBeenCalledWith(
      expect.objectContaining({ path: 'wallets/user1' }),
      expect.objectContaining({ balancePaise: { _increment: 2000 } })
    );
  });

  it('9. D1: a plain Admin cannot process a payout', async () => {
    const req = new Request('http://localhost/api/admin/payouts/process', {
      method: 'POST',
      headers: { 'Authorization': 'Bearer admin_token' },
      body: JSON.stringify({ payoutId: 'p1', status: 'approved' })
    });

    const res = await PayoutProcessRoute(req);
    expect(res.status).toBe(403);
    const body = await res.json();
    expect(body.error).toContain('Superadmin only');

    // Nothing was written.
    expect(tUpdateMock).not.toHaveBeenCalled();
    expect(tSetMock).not.toHaveBeenCalled();
  });

  it('10. D1: an Admin can still view the payout queue', async () => {
    const req = new Request('http://localhost/api/admin/payouts', {
      method: 'GET',
      headers: { 'Authorization': 'Bearer admin_token' }
    });

    const res = await PayoutListRoute(req);
    expect(res.status).toBe(200);
  });
});

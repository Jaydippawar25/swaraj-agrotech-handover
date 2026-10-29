import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Mock } from 'vitest';

/**
 * I-16 — `checkout/verify` used to mark an order paid even when
 * `settings/commission` was missing, silently producing a paid order with no
 * commissions at all. SI-9: it must now fail closed, writing nothing.
 */

// Swapped per-test to exercise the missing / invalid / valid cases.
let commissionConfigDoc: { exists: boolean; data?: () => Record<string, unknown> } = { exists: false };

const txnCalls: string[] = [];

vi.mock('@/lib/firebase-admin', () => {
  const mockSet = vi.fn();
  const mockUpdate = vi.fn();

  const orderDoc = {
    id: 'order1',
    ref: { path: 'orders/order1' },
    data: () => ({
      purchaseId: 'purchase1',
      sellerId: 'seller1',
      buyerId: 'buyer1',
      items: [{ productId: 'prod1', qty: 1 }],
      amountPaise: 100000,
      // v0.5.1 fix 3 (pre-approved): an unpaid order is pending, as checkout/init writes it.
      status: 'pending',
    }),
  };

  return {
    auth: { verifyIdToken: vi.fn(async () => ({ uid: 'buyer1' })) },
    db: {
      collection: vi.fn((col: string) => ({
        where: vi.fn(() => ({ __query: col })),
        doc: vi.fn((id: string) => ({
          path: `${col}/${id || 'new'}`,
          id: id || 'new',
          // used by loadCaller's pre-check, outside the transaction
          get: async () => {
            if (col === 'users' && id === 'buyer1') {
              return { exists: true, data: () => ({ roles: ['client'], status: 'active' }) };
            }
            return { exists: false };
          },
        })),
      })),
      runTransaction: vi.fn(async (cb: (t: unknown) => unknown) => {
        txnCalls.length = 0;
        return cb({
          get: async (ref: { __query?: string; path?: string }) => {
            if (ref?.__query === 'orders') {
              txnCalls.push('get:ordersQuery');
              return { empty: false, docs: [orderDoc], forEach: (fn: (d: typeof orderDoc) => void) => [orderDoc].forEach(fn) };
            }
            const path = String(ref.path);
            txnCalls.push(`get:${path}`);
            if (path === 'users/buyer1') return { exists: true, data: () => ({ roles: ['client'], status: 'active' }) };
            if (path === 'users/seller1') return { exists: true, data: () => ({ roles: ['client'], status: 'active', sponsorId: null }) };
            if (path === 'purchases/purchase1') {
              return { exists: true, data: () => ({ buyerId: 'buyer1', status: 'pending', razorpayOrderId: 'ro1' }) };
            }
            if (path === 'settings/commission') return commissionConfigDoc;
            if (path === 'productListings/prod1_seller1') {
              // M6.4 E3a (pre-approved fixture, plan §6.2): sizes and offers.
              return { exists: true, data: () => ({ offers: { standard: { packSize: 1, availablePacks: 10, active: true } }, active: true }) };
            }
            return { exists: false };
          },
          set: (...a: unknown[]) => { txnCalls.push('WRITE:set'); return mockSet(...a); },
          update: (...a: unknown[]) => { txnCalls.push('WRITE:update'); return mockUpdate(...a); },
        });
      }),
    },
    FieldValue: { serverTimestamp: vi.fn(() => 'TIMESTAMP') },
    Timestamp: { fromDate: vi.fn() },
    mockSet,
    mockUpdate,
  };
});

import { POST as CheckoutVerify } from '../app/api/checkout/verify/route';

const validConfig = {
  overallPercentage: 10,
  distributions: {
    length1: [100],
    length2: [60, 40],
    length3: [50, 30, 20],
    length4: [40, 30, 20, 10],
    length5: [40, 25, 15, 12, 8],
  },
};

const verifyReq = () =>
  new Request('http://localhost/api/checkout/verify', {
    method: 'POST',
    headers: { Authorization: 'Bearer test_token', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      purchaseId: 'purchase1',
      razorpayOrderId: 'ro1',
      razorpayPaymentId: 'mock_pay_1',
      // v0.5.1 fix 7 (pre-approved): all three payment details are now required.
      razorpaySignature: 'mock_signature',
    }),
  });

describe('M5.1a I-16 — checkout fails closed without a valid commission config', () => {
  let mockSet: Mock, mockUpdate: Mock;

  beforeEach(async () => {
    vi.clearAllMocks();
    const mod = (await import('@/lib/firebase-admin')) as unknown as { mockSet: Mock; mockUpdate: Mock };
    mockSet = mod.mockSet;
    mockUpdate = mod.mockUpdate;
    process.env.NEXT_PUBLIC_ENABLE_MOCK_PAYMENT = 'true';
  });

  it('1. a missing commission config returns 503 and writes nothing', async () => {
    commissionConfigDoc = { exists: false };

    const res = await CheckoutVerify(verifyReq());
    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body.code).toBe('COMMISSION_CONFIG_MISSING');

    // The purchase stays pending, no order is marked paid, no stock is deducted.
    expect(mockSet).not.toHaveBeenCalled();
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(txnCalls.filter((c) => c.startsWith('WRITE:'))).toEqual([]);
  });

  it.each([
    ['a missing length3', { ...validConfig, distributions: { ...validConfig.distributions, length3: undefined } }],
    ['a non-array length5', { ...validConfig, distributions: { ...validConfig.distributions, length5: 'nope' } }],
    ['no distributions at all', { overallPercentage: 10 }],
    ['a non-numeric overallPercentage', { ...validConfig, overallPercentage: '10' }],
  ])('2. %s returns 503 COMMISSION_CONFIG_INVALID and writes nothing', async (_label, cfg) => {
    commissionConfigDoc = { exists: true, data: () => cfg };

    const res = await CheckoutVerify(verifyReq());
    expect(res.status).toBe(503);
    expect((await res.json()).code).toBe('COMMISSION_CONFIG_INVALID');
    expect(mockSet).not.toHaveBeenCalled();
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it('3. a valid config still completes the purchase as before', async () => {
    commissionConfigDoc = { exists: true, data: () => validConfig };

    const res = await CheckoutVerify(verifyReq());
    expect(res.status).toBe(200);

    // commission written
    expect(mockSet).toHaveBeenCalledWith(
      expect.objectContaining({ path: 'commissions/comm_order1_seller1' }),
      expect.objectContaining({ status: 'pending', amountPaise: 10000 })
    );
    // purchase marked paid
    expect(mockUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ path: 'purchases/purchase1' }),
      expect.objectContaining({ status: 'paid' })
    );
    // order marked paid, and the snapshot is now always attached
    expect(mockUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ path: 'orders/order1' }),
      expect.objectContaining({ status: 'paid', commissionSnapshot: validConfig })
    );
  });

  it('4. the caller read is the first read in the transaction (SI-7)', async () => {
    commissionConfigDoc = { exists: true, data: () => validConfig };
    await CheckoutVerify(verifyReq());
    expect(txnCalls[0]).toBe('get:users/buyer1');
  });

  it('5. every read happens before the first write', async () => {
    commissionConfigDoc = { exists: true, data: () => validConfig };
    await CheckoutVerify(verifyReq());
    const firstWrite = txnCalls.findIndex((c) => c.startsWith('WRITE:'));
    expect(firstWrite).toBeGreaterThan(-1);
    expect(txnCalls.slice(firstWrite).filter((c) => c.startsWith('get:'))).toEqual([]);
  });
});

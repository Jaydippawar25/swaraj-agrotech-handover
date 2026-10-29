import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { Mock } from 'vitest';

/**
 * v0.5.1 fix 7 — `POST /api/checkout/verify`'s error handling.
 *
 * - A missing or non-string `razorpayOrderId`, `razorpayPaymentId` or
 *   `razorpaySignature` is 400 "Missing payment details", before anything else
 *   (no transaction).
 * - An unknown internal error is a generic 400 "Payment could not be verified.",
 *   with the detail logged on the server and never sent to the client.
 * - The route's own refusals, `CheckoutError` (503) and the caller errors keep
 *   their responses.
 */

/** What the transaction's purchase read does in this test. */
let purchaseRead: 'ok' | 'missing' | 'explode' = 'ok';
let commissionConfig: { exists: boolean; data?: () => Record<string, unknown> } = { exists: false };

vi.mock('@/lib/firebase-admin', () => {
  const mockSet = vi.fn();
  const mockUpdate = vi.fn();
  const runTransaction = vi.fn(async (cb: (t: unknown) => unknown) =>
    cb({
      get: async (ref: { path?: string; __query?: string }) => {
        if (ref.__query === 'orders') {
          const orderDoc = {
            id: 'order1',
            ref: { path: 'orders/order1' },
            data: () => ({ purchaseId: 'purchase1', sellerId: 'seller1', buyerId: 'buyer1', items: [{ productId: 'prod1', qty: 1 }], amountPaise: 1000, status: 'pending' }),
          };
          return { empty: false, docs: [orderDoc], forEach: (fn: (d: typeof orderDoc) => void) => [orderDoc].forEach(fn) };
        }
        if (ref.path === 'users/buyer1') return { exists: true, data: () => ({ roles: ['client'], status: 'active' }) };
        if (ref.path === 'purchases/purchase1') {
          if (purchaseRead === 'explode') {
            throw new Error('13 INTERNAL: firestore backend exploded at projects/secret-project/databases/(default)');
          }
          if (purchaseRead === 'missing') return { exists: false };
          return { exists: true, data: () => ({ buyerId: 'buyer1', status: 'pending', razorpayOrderId: 'ro1' }) };
        }
        // M6.4 E3a (pre-approved fixture, plan §6.2): sizes and offers.
        if (ref.path === 'productListings/prod1_seller1') return { exists: true, data: () => ({ offers: { standard: { packSize: 1, availablePacks: 10, active: true } }, active: true }) };
        if (ref.path === 'settings/commission') return commissionConfig;
        return { exists: false };
      },
      set: mockSet,
      update: mockUpdate,
    })
  );
  return {
    auth: {
      verifyIdToken: vi.fn(async (token: string) => {
        if (token === 'buyer_token') return { uid: 'buyer1' };
        if (token === 'sus_token') return { uid: 'sus1' };
        throw new Error('Invalid token');
      }),
    },
    db: {
      collection: vi.fn((col: string) => ({
        where: vi.fn(() => ({ __query: col })),
        doc: vi.fn((id: string) => ({
          path: `${col}/${id}`,
          id,
          get: async () => {
            if (col === 'users' && id === 'buyer1') return { exists: true, data: () => ({ roles: ['client'], status: 'active' }) };
            if (col === 'users' && id === 'sus1') return { exists: true, data: () => ({ roles: ['client'], status: 'suspended' }) };
            return { exists: false };
          },
        })),
      })),
      runTransaction,
    },
    FieldValue: { serverTimestamp: vi.fn(() => 'TIMESTAMP') },
    mockSet,
    mockUpdate,
    runTransaction,
  };
});

import { POST as verify } from '../app/api/checkout/verify/route';

const FULL = { purchaseId: 'purchase1', razorpayOrderId: 'ro1', razorpayPaymentId: 'pay_1', razorpaySignature: 'mock_signature' };

const call = (body: unknown, token = 'buyer_token') =>
  verify(
    new Request('http://localhost/api/checkout/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    })
  );

let mocks: { mockSet: Mock; mockUpdate: Mock; runTransaction: Mock };
let errorSpy: ReturnType<typeof vi.spyOn>;

beforeEach(async () => {
  vi.clearAllMocks();
  mocks = (await import('@/lib/firebase-admin')) as unknown as typeof mocks;
  process.env.NEXT_PUBLIC_ENABLE_MOCK_PAYMENT = 'true';
  purchaseRead = 'ok';
  commissionConfig = { exists: false };
  errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  errorSpy.mockRestore();
});

describe('v0.5.1 fix 7 — missing payment details', () => {
  it.each([
    ['no razorpayOrderId', { ...FULL, razorpayOrderId: undefined }],
    ['no razorpayPaymentId', { ...FULL, razorpayPaymentId: undefined }],
    ['no razorpaySignature', { ...FULL, razorpaySignature: undefined }],
    ['a numeric razorpayPaymentId', { ...FULL, razorpayPaymentId: 12345 }],
    ['an object razorpaySignature', { ...FULL, razorpaySignature: { sig: 'x' } }],
    ['an empty razorpayOrderId', { ...FULL, razorpayOrderId: '' }],
    ['nothing but the purchase', { purchaseId: 'purchase1' }],
  ])('%s → 400 "Missing payment details", no transaction', async (_label, body) => {
    const res = await call(body);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'Missing payment details' });
    expect(mocks.runTransaction).not.toHaveBeenCalled();
  });
});

describe('v0.5.1 fix 7 — unknown errors are generic', () => {
  it('an internal error returns the generic message, logs the detail, and writes nothing', async () => {
    purchaseRead = 'explode';
    const res = await call(FULL);
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body).toEqual({ error: 'Payment could not be verified.' });
    expect(JSON.stringify(body)).not.toMatch(/INTERNAL|secret-project|exploded/);

    const logged = errorSpy.mock.calls.flat().map((a) => (a instanceof Error ? a.message : String(a))).join(' ');
    expect(logged).toContain('firestore backend exploded');
    expect(mocks.mockSet).not.toHaveBeenCalled();
    expect(mocks.mockUpdate).not.toHaveBeenCalled();
  });

  it('malformed JSON is generic too, not the parser message', async () => {
    const res = await verify(
      new Request('http://localhost/api/checkout/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer buyer_token' },
        body: '{not json',
      })
    );
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'Payment could not be verified.' });
  });
});

describe('v0.5.1 fix 7 — the existing mappings stay as they are', () => {
  it("the route's own refusal keeps its wording (purchase not found → 400)", async () => {
    purchaseRead = 'missing';
    const res = await call(FULL);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'Purchase not found' });
  });

  it('CheckoutError is still 503 with its code', async () => {
    const res = await call(FULL);
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: 'Checkout is temporarily unavailable', code: 'COMMISSION_CONFIG_MISSING' });
  });

  it('a suspended caller is still refused by the caller check (403)', async () => {
    const res = await call(FULL, 'sus_token');
    expect(res.status).toBe(403);
    expect(mocks.runTransaction).not.toHaveBeenCalled();
  });

  it('a complete, valid payment still succeeds', async () => {
    commissionConfig = {
      exists: true,
      data: () => ({
        overallPercentage: 10,
        distributions: { length1: [100], length2: [60, 40], length3: [50, 30, 20], length4: [40, 30, 20, 10], length5: [40, 25, 15, 12, 8] },
      }),
    };
    const res = await call(FULL);
    expect(res.status).toBe(200);
    expect(mocks.mockUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ path: 'purchases/purchase1' }),
      expect.objectContaining({ status: 'paid', razorpayPaymentId: 'pay_1', razorpaySignature: 'mock_signature' })
    );
  });
});

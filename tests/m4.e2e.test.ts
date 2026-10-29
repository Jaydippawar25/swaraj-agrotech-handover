import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Mock } from 'vitest';
import { POST as CheckoutVerifyRoute } from '../app/api/checkout/verify/route';

/**
 * The shapes these mocks pass to `t.get`: a document reference, or one of the
 * query objects the route builds. Only the fields the mock actually reads.
 */
type MockRef = {
  path?: string;
  id?: string;
  isMockQuery?: boolean;
  where?: unknown;
  _queryOptions?: { collectionId?: string };
  __query?: string;
};
/** A snapshot as the mocks build it, enough for `forEach` callbacks. */
type MockSnap = { id: string; data: () => Record<string, unknown> };
import { POST as UpdateDeliveryRoute } from '../app/api/orders/update-delivery/route';

// Mock Firebase Admin
vi.mock('@/lib/firebase-admin', () => {
  const mockSet = vi.fn();
  const mockUpdate = vi.fn();
  const mockBatchUpdate = vi.fn();
  const mockBatchCommit = vi.fn();
  
  const mockRunTransaction = vi.fn(async (cb) => {
    const t = {
      get: async (ref: MockRef) => {
        // Return mock data for transaction gets
        if (ref.path === 'purchases/purchase123') return { exists: true, data: () => ({ buyerId: 'buyer1', status: 'pending', razorpayOrderId: 'ro123' }) };
        if (ref.path === 'settings/commission') return { exists: true, data: () => ({ overallPercentage: 10, distributions: { length1: [100], length2: [60,40], length3: [50,30,20], length4: [40,30,20,10], length5: [40,25,15,12,8] } }) };
        // M6.4 E3a (pre-approved fixture, plan §6.2): sizes and offers.
        if (ref.path === 'productListings/prod1_seller1') return { exists: true, data: () => ({ offers: { standard: { packSize: 1, availablePacks: 10, active: true } }, active: true }) };
        if (ref.path === 'users/seller1') return { exists: true, data: () => ({ sponsorId: 'sponsor1', roles: ['client'], status: 'active' }) }; 
        if (ref.path === 'users/sponsor1') return { exists: true, data: () => ({ sponsorId: null, roles: ['client'], status: 'active' }) }; 
        if (ref.path === 'users/admin1') return { exists: true, data: () => ({ roles: ['superadmin'], status: 'active' }) };
        if (ref.path === 'users/buyer1') return { exists: true, data: () => ({ roles: ['client'], status: 'active' }) };
        if (ref.path === 'orders/order123') return { exists: true, id: 'order123', data: () => ({ sellerId: 'seller1', status: 'paid', deliveryStatus: 'shipped', items: [] }) };
        
        // For delivery test
        if (ref.path === 'orders/order123') return { id: 'order123', exists: true, data: () => ({ 
          purchaseId: 'purchase123', 
          sellerId: 'seller1', 
          amountPaise: 100000, 
          status: 'paid',
          deliveryStatus: 'shipped',
          items: [{ productId: 'prod1', qty: 1 }],
          commissionSnapshot: { overallPercentage: 10, distributions: { length1: [100], length2: [60,40] } } 
        }) };

        // Handling queries in transaction
        if (ref.isMockQuery || ref.where) {
          if (ref.path && ref.path.includes('carts')) {
            return { empty: false, forEach: (fn: (d: MockSnap) => void) => fn({ id: 'item1', data: () => ({ productId: 'prod1', qty: 1, pricePaise: 100000, sellerId: 'seller1' }) }) };
          }
          
          if (ref.path && ref.path.includes('orders') || (ref._queryOptions && ref._queryOptions.collectionId === 'orders')) {
            // v0.5.1 fix 3 (pre-approved): the unpaid order is pending, as checkout/init writes it.
            const orderDocMock = { id: 'order123', ref: { path: 'orders/order123' }, data: () => ({ purchaseId: 'purchase123', sellerId: 'seller1', items: [{ productId: 'prod1', qty: 1 }], amountPaise: 100000, status: 'pending' }) };
            return { 
              empty: false, 
              docs: [orderDocMock],
              forEach: (fn: (d: MockSnap) => void) => [orderDocMock].forEach(fn) 
            };
          }

          // Otherwise assume commissions query
          const commDocMock1 = { id: 'comm_order123_seller1', ref: { id: 'comm_order123_seller1', path: 'commissions/comm_order123_seller1' }, data: () => ({ status: 'pending', amountPaise: 1000, recipientId: 'seller1' }) };
          const commDocMock2 = { id: 'comm_order123_sponsor1', ref: { id: 'comm_order123_sponsor1', path: 'commissions/comm_order123_sponsor1' }, data: () => ({ status: 'pending', amountPaise: 1000, recipientId: 'sponsor1' }) };

          return { 
            empty: false, 
            docs: [commDocMock1, commDocMock2],
            forEach: (fn: (d: MockSnap) => void) => [commDocMock1, commDocMock2].forEach(fn) 
          };
        }

        return { exists: false };
      },
      set: mockSet,
      update: mockUpdate,
    };
    return await cb(t);
  });

  return {
    auth: {
      verifyIdToken: vi.fn(async (token) => {
        if (token === 'admin_token') return { uid: 'admin1' };
        return { uid: 'buyer1' };
      })
    },
    db: {
      collection: vi.fn((col) => {
        const mockQuery = {
          isMockQuery: true,
          path: col,
          get: async () => {
            if (col === 'commissions') {
              return [
                { ref: { id: 'comm_order123_seller1' }, data: () => ({ status: 'pending', amountPaise: 6000 }) },
                { ref: { id: 'comm_order123_sponsor1' }, data: () => ({ status: 'pending', amountPaise: 4000 }) }
              ];
            }
            return [];
          },
          where: vi.fn().mockReturnThis()
        };

        return {
          doc: vi.fn((id) => ({ 
            path: `${col}/${id}`, 
            get: async () => {
              if (col === 'users' && id === 'admin1') return { id, exists: true, data: () => ({ roles: ['superadmin'], status: 'active' }) };
              if (col === 'users' && id === 'buyer1') return { id, exists: true, data: () => ({ roles: ['client'], status: 'active' }) };
              if (col === 'orders' && id === 'order123') return { id, exists: true, data: () => ({ sellerId: 'seller1', status: 'paid', deliveryStatus: 'shipped' }) };
              return { id, exists: false };
            },
            ref: { id }
          })),
          where: vi.fn().mockReturnValue(mockQuery),
          get: mockQuery.get
        };
      }),
      runTransaction: mockRunTransaction,
      batch: vi.fn(() => ({
        update: mockBatchUpdate,
        commit: mockBatchCommit
      }))
    },
    FieldValue: {
      serverTimestamp: vi.fn(() => 'TIMESTAMP')
    },
    mockSet,
    mockUpdate,
    mockBatchUpdate,
    mockBatchCommit
  };
});


describe('M4 E2E - Checkout to Delivery Lifecycle', () => {
  let mockSet: Mock;
  let mockUpdate: Mock;

  beforeEach(async () => {
    vi.clearAllMocks();
    const mockModule = (await import('@/lib/firebase-admin')) as unknown as {
      mockSet: Mock;
      mockUpdate: Mock;
    };
    mockSet = mockModule.mockSet;
    mockUpdate = mockModule.mockUpdate;
    process.env.NEXT_PUBLIC_ENABLE_MOCK_PAYMENT = 'true';
  });

  it('1. Checkout verify -> pending commissions -> delivery -> available', async () => {
    // 1. Checkout verify
    const checkoutReq = new Request('http://localhost/api/checkout/verify', {
      method: 'POST',
      headers: { 'Authorization': 'Bearer test_token' },
      // v0.5.1 fix 7 (pre-approved): all three payment details are now required.
      body: JSON.stringify({ purchaseId: 'purchase123', razorpayOrderId: 'ro123', razorpayPaymentId: 'mock_pay_123', razorpaySignature: 'mock_signature' })
    });
    
    const checkoutRes = await CheckoutVerifyRoute(checkoutReq);
    expect(checkoutRes.status).toBe(200);

    // Verify Commissions were created as pending
    expect(mockSet).toHaveBeenCalledWith(
      expect.objectContaining({ path: 'commissions/comm_order123_seller1' }),
      expect.objectContaining({ status: 'pending', amountPaise: 6000 }) 
    );
    expect(mockSet).toHaveBeenCalledWith(
      expect.objectContaining({ path: 'commissions/comm_order123_sponsor1' }),
      expect.objectContaining({ status: 'pending', amountPaise: 4000 }) 
    );

    // 2. Delivery Update
    const deliveryReq = new Request('http://localhost/api/orders/update-delivery', {
      method: 'POST',
      headers: { 'Authorization': 'Bearer admin_token' },
      body: JSON.stringify({ orderId: 'order123', deliveryStatus: 'delivered' })
    });

    const deliveryRes = await UpdateDeliveryRoute(deliveryReq);
    expect(deliveryRes.status).toBe(200);

    // Verify commissions were marked available WITHOUT recalculating amounts (amountPaise is preserved by simply setting status)
    expect(mockUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'comm_order123_seller1' }),
      expect.objectContaining({ status: 'available' })
    );
    expect(mockUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'comm_order123_sponsor1' }),
      expect.objectContaining({ status: 'available' })
    );
  });
});

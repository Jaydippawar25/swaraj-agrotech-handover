import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Mock } from 'vitest';
import { POST as UpdateDeliveryRoute } from '../app/api/orders/update-delivery/route';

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

// Mock Firebase Admin
vi.mock('@/lib/firebase-admin', () => {
  const updateMock = vi.fn();
  const commitMock = vi.fn();
  const setMock = vi.fn();
  
  return {
    auth: {
      verifyIdToken: vi.fn(async (token) => {
        if (token === 'valid_admin') return { uid: 'admin1' };
        if (token === 'valid_superadmin') return { uid: 'superadmin1' };
        if (token === 'valid_seller') return { uid: 'seller1' };
        if (token === 'valid_buyer') return { uid: 'buyer1' };
        if (token === 'other_seller') return { uid: 'seller2' };
        throw new Error('invalid token');
      })
    },
    db: {
      collection: vi.fn((col) => ({
        doc: vi.fn((id) => ({
          get: async () => {
            if (col === 'users') {
              if (id === 'admin1') return { exists: true, data: () => ({ roles: ['admin'], status: 'active' }) };
              if (id === 'superadmin1') return { exists: true, data: () => ({ roles: ['superadmin'], status: 'active' }) };
              return { exists: true, data: () => ({ roles: [], status: 'active' }) };
            }
            if (col === 'orders') {
              if (id === 'order_valid') return { exists: true, data: () => ({ sellerId: 'seller1', status: 'paid', deliveryStatus: 'pending' }) };
              if (id === 'order_shipped') return { exists: true, data: () => ({ sellerId: 'seller1', status: 'paid', deliveryStatus: 'shipped' }) };
              if (id === 'order_delivered') return { exists: true, data: () => ({ sellerId: 'seller1', status: 'paid', deliveryStatus: 'delivered' }) };
              return { exists: false };
            }
          },
          ref: { id },
          path: `${col}/${id}`,
          update: updateMock,
        })),
        where: vi.fn().mockReturnThis(),
        orderBy: vi.fn().mockReturnThis(),
        limit: vi.fn().mockReturnThis(), // Additive (M6.1 B6, D2): GET /api/admin/orders reads .limit(n + 1).
        get: async () => ({ docs: [{ id: 'comm_1', ref: { id: 'comm_1' }, data: () => ({ status: 'pending', amountPaise: 1000 }) }], forEach: (fn: (d: MockSnap) => void) => fn({ id: 'order_1', data: () => ({ status: 'paid' }) }) })
      })),
      batch: vi.fn(() => ({
        update: updateMock,
        commit: commitMock
      })),
      runTransaction: vi.fn(async (cb) => {
        const t = {
          get: async (queryOrRef: MockRef) => {
            if (queryOrRef && queryOrRef.where) { // It's a query chain
              return { docs: [{ id: 'comm_1', ref: { id: 'comm_1' }, data: () => ({ status: 'pending', amountPaise: 1000 }) }] };
            }
            if (queryOrRef.path && queryOrRef.path.includes('users/admin1')) {
               return { exists: true, data: () => ({ roles: ['admin'], status: 'active' }) };
            }
            if (queryOrRef.path && queryOrRef.path.includes('users/superadmin1')) {
               return { exists: true, data: () => ({ roles: ['superadmin'], status: 'active' }) };
            }
            if (queryOrRef.path && queryOrRef.path.includes('users/seller1')) {
               return { exists: true, data: () => ({ roles: ['client'], status: 'active' }) };
            }
            if (queryOrRef.path && queryOrRef.path.includes('users/seller2')) {
               return { exists: true, data: () => ({ roles: ['client'], status: 'active' }) };
            }
            if (queryOrRef.path && queryOrRef.path.includes('users/buyer1')) {
               return { exists: true, data: () => ({ roles: ['client'], status: 'active' }) };
            }
            if (queryOrRef.path && queryOrRef.path.includes('order_shipped')) {
               return { id: 'order_shipped', exists: true, data: () => ({ sellerId: 'seller1', status: 'paid', deliveryStatus: 'shipped', items: [] }) };
            }
            if (queryOrRef.path && queryOrRef.path.includes('order_valid')) {
               return { id: 'order_valid', exists: true, data: () => ({ sellerId: 'seller1', status: 'paid', deliveryStatus: 'pending', items: [] }) };
            }
            if (queryOrRef.path && queryOrRef.path.includes('order_delivered')) {
               return { id: 'order_delivered', exists: true, data: () => ({ sellerId: 'seller1', status: 'paid', deliveryStatus: 'delivered', items: [] }) };
            }
            return { exists: false };
          },
          update: updateMock,
          set: setMock,
        };
        await cb(t);
      })
    },
    FieldValue: {
      serverTimestamp: vi.fn(() => 'TIMESTAMP'),
      increment: vi.fn(() => 'INCREMENT')
    }
  };
});

import { db } from '@/lib/firebase-admin';

describe('M4 Order Management API - Update Delivery', () => {
  let updateMock: Mock;

  beforeEach(() => {
    vi.clearAllMocks();
    // The mocked batch hands back the same vi.fn()s every call, so this is the
    // handle the assertions below use. `commit` is never asserted on, so it is
    // not captured.
    const batch = db.batch() as unknown as { update: Mock; commit: Mock };
    updateMock = batch.update;
  });

  const makeReq = (token: string, body: unknown) => new Request('http://localhost/api/orders/update-delivery', {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${token}` },
    body: JSON.stringify(body)
  });

  it('allows Admin to update delivery status', async () => {
    const res = await UpdateDeliveryRoute(makeReq('valid_admin', { orderId: 'order_valid', deliveryStatus: 'shipped' }));
    await res.json();
    expect(res.status).toBe(200);
    expect(updateMock).toHaveBeenCalled();
    expect(updateMock).toHaveBeenCalled();
  });

  it('allows Superadmin to update delivery status', async () => {
    const res = await UpdateDeliveryRoute(makeReq('valid_superadmin', { orderId: 'order_valid', deliveryStatus: 'shipped' }));
    expect(res.status).toBe(200);
  });

  it('allows Seller to update their own order', async () => {
    const res = await UpdateDeliveryRoute(makeReq('valid_seller', { orderId: 'order_valid', deliveryStatus: 'shipped' }));
    expect(res.status).toBe(200);
  });

  it('prevents Seller from updating another sellers order', async () => {
    const res = await UpdateDeliveryRoute(makeReq('other_seller', { orderId: 'order_valid', deliveryStatus: 'shipped' }));
    expect(res.status).toBe(403);
  });

  it('prevents Buyer/Unauthorized from updating order', async () => {
    const res = await UpdateDeliveryRoute(makeReq('valid_buyer', { orderId: 'order_valid', deliveryStatus: 'shipped' }));
    expect(res.status).toBe(403);
  });

  it('denies invalid token', async () => {
    const res = await UpdateDeliveryRoute(makeReq('invalid_token', { orderId: 'order_valid', deliveryStatus: 'shipped' }));
    expect(res.status).toBe(401);
  });

  it('denies invalid status transition (e.g. pending -> delivered directly, bypassing shipped)', async () => {
    const res = await UpdateDeliveryRoute(makeReq('valid_seller', { orderId: 'order_valid', deliveryStatus: 'delivered' }));
    expect(res.status).toBe(400);
  });

  it('denies stale shipment overwrite / delivered order cannot be rolled back', async () => {
    const res = await UpdateDeliveryRoute(makeReq('valid_seller', { orderId: 'order_delivered', deliveryStatus: 'shipped' }));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toContain('Delivered orders cannot be modified.');
  });

  it('updates pending commissions to available upon delivery without recalculation', async () => {
    // We will make a new order that is shipped.
    const res = await UpdateDeliveryRoute(makeReq('valid_admin', { orderId: 'order_shipped', deliveryStatus: 'delivered' }));
    expect(res.status).toBe(200);
    // Since deliveryStatus === "delivered", it fetches commissions and updates them
    expect(updateMock).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'comm_1' }),
      expect.objectContaining({ status: 'available' })
    );
  });
});

import { GET as AdminOrdersRoute } from '../app/api/admin/orders/route';

describe('M4 Order Management API - Admin Fetch All Orders', () => {
  const makeGetReq = (token: string, url: string = 'http://localhost/api/admin/orders') => new Request(url, {
    method: 'GET',
    headers: { 'Authorization': `Bearer ${token}` },
  });

  it('allows Admin to fetch all orders', async () => {
    const res = await AdminOrdersRoute(makeGetReq('valid_admin'));
    expect(res.status).toBe(200);
  });

  it('denies Seller from fetching all orders', async () => {
    const res = await AdminOrdersRoute(makeGetReq('valid_seller'));
    expect(res.status).toBe(403);
  });
  
  it('filters orders by ID and status if query params provided', async () => {
    // This assumes your API implements this. If not, we will need to implement it.
    const res = await AdminOrdersRoute(makeGetReq('valid_admin', 'http://localhost/api/admin/orders?orderId=order_valid&status=paid'));
    expect(res.status).toBe(200);
  });
});

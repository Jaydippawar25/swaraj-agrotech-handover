import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fake, ts, type Data } from './helpers/fake-firestore';

vi.mock('@/lib/firebase-admin', async () => await import('./helpers/fake-firestore'));

import { POST as updateDelivery } from '../app/api/orders/update-delivery/route';
import { deriveDeliveryActor } from '../lib/order-transitions';

/**
 * v0.5.3 fix 2 — an admin who buys acts as the buyer (`deriveDeliveryActor`,
 * SI-11). The checks run seller, then buyer, then admin.
 *
 * Through the real update-delivery route (fake Firestore, the real delivery
 * path): an admin + client buyer can't mark their own purchase shipped; after
 * the seller ships it they confirm it as the buyer (`deliveredBy: "buyer"`); a
 * seller who is an admin still can't deliver their own order; an uninvolved
 * admin still can.
 */

const order = (sellerId: string, buyerId: string, deliveryStatus: 'pending' | 'shipped'): Data => ({
  buyerId,
  sellerId,
  status: 'paid',
  deliveryStatus,
  items: [{ productId: 'p1', nameSnapshot: 'Seed', pricePaiseSnapshot: 1000, qty: 1 }],
  amountPaise: 1000,
  ...(deliveryStatus === 'shipped' ? { shippedAt: ts(Date.now()) } : {}),
});

beforeEach(() => {
  fake.reset();
  fake.tokens = {
    adminbuyer_token: 'admin_buyer',
    seller_token: 'seller1',
    selleradmin_token: 'seller_admin',
    other_token: 'other_admin',
  };
  fake.seed('users/admin_buyer', { roles: ['admin', 'client'], status: 'active' });
  fake.seed('users/seller1', { roles: ['client'], status: 'active' });
  fake.seed('users/seller_admin', { roles: ['admin', 'client'], status: 'active' });
  fake.seed('users/other_admin', { roles: ['admin'], status: 'active' });
  fake.seed('users/buyer1', { roles: ['client'], status: 'active' });

  // The admin + client bought from seller1; the seller earns the commission.
  fake.seed('orders/o_bought', order('seller1', 'admin_buyer', 'pending'));
  fake.seed('commissions/comm_o_bought_seller1', { orderId: 'o_bought', recipientId: 'seller1', amountPaise: 100, status: 'pending' });
  // seller_admin sells to buyer1, already shipped.
  fake.seed('orders/o_sold', order('seller_admin', 'buyer1', 'shipped'));
  fake.seed('commissions/comm_o_sold_seller_admin', { orderId: 'o_sold', recipientId: 'seller_admin', amountPaise: 100, status: 'pending' });
});

const call = (token: string, body: unknown) =>
  updateDelivery(
    new Request('http://localhost/api/orders/update-delivery', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    })
  );

const orderOf = (id: string) => fake.docs.get(`orders/${id}`);

describe('v0.5.3 fix 2 — deriveDeliveryActor: seller, then buyer, then admin', () => {
  const o = { sellerId: 's1', buyerId: 'b1' };

  it('a buyer who holds an admin or superadmin role is "buyer"', () => {
    expect(deriveDeliveryActor({ uid: 'b1', roles: ['admin', 'client'] }, o)).toBe('buyer');
    expect(deriveDeliveryActor({ uid: 'b1', roles: ['superadmin', 'client'] }, o)).toBe('buyer');
  });

  it('a seller who holds an admin role is still "seller"; an uninvolved admin is "admin"', () => {
    expect(deriveDeliveryActor({ uid: 's1', roles: ['admin', 'client'] }, o)).toBe('seller');
    expect(deriveDeliveryActor({ uid: 'a1', roles: ['admin'] }, o)).toBe('admin');
  });
});

describe('v0.5.3 fix 2 — through update-delivery', () => {
  it('the admin-buyer is refused on "shipped" for their own purchase (403), writing nothing', async () => {
    const res = await call('adminbuyer_token', { orderId: 'o_bought', deliveryStatus: 'shipped' });
    expect(res.status).toBe(403);
    expect((await res.json()).error).toBe('Unauthorized. Only the seller or an admin can mark an order shipped.');
    expect(fake.committed).toEqual([]);
    expect(orderOf('o_bought')?.deliveryStatus).toBe('pending');
  });

  it('after the seller ships it, the admin-buyer confirms it as the buyer (deliveredBy "buyer")', async () => {
    expect((await call('seller_token', { orderId: 'o_bought', deliveryStatus: 'shipped' })).status).toBe(200);
    expect(orderOf('o_bought')?.deliveryStatus).toBe('shipped');

    const res = await call('adminbuyer_token', { orderId: 'o_bought', deliveryStatus: 'delivered' });
    expect(res.status).toBe(200);
    expect(orderOf('o_bought')).toMatchObject({ deliveryStatus: 'delivered', deliveredBy: 'buyer', deliveredByUid: 'admin_buyer' });
    // The commissions are released as for any buyer confirmation.
    expect(fake.docs.get('commissions/comm_o_bought_seller1')?.status).toBe('available');
  });

  it("a seller who is an admin still can't deliver their own order (403)", async () => {
    const res = await call('selleradmin_token', { orderId: 'o_sold', deliveryStatus: 'delivered' });
    expect(res.status).toBe(403);
    expect(fake.committed).toEqual([]);
    expect(orderOf('o_sold')?.deliveryStatus).toBe('shipped');
  });

  it('an uninvolved admin still confirms on the buyer’s behalf (deliveredBy "admin")', async () => {
    const res = await call('other_token', { orderId: 'o_sold', deliveryStatus: 'delivered' });
    expect(res.status).toBe(200);
    expect(orderOf('o_sold')).toMatchObject({ deliveryStatus: 'delivered', deliveredBy: 'admin', deliveredByUid: 'other_admin' });
  });
});

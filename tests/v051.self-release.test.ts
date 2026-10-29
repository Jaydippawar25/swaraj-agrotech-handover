import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fake, ts, type Data } from './helpers/fake-firestore';

vi.mock('@/lib/firebase-admin', async () => await import('./helpers/fake-firestore'));

import { POST as releaseDue } from '../app/api/admin/orders/release-due/route';
import { POST as updateDelivery } from '../app/api/orders/update-delivery/route';
import { POST as saveDeliveryConfig } from '../app/api/admin/delivery-config/route';
import { isValidAutoConfirmDays, resolveAutoConfirmDays } from '../lib/delivery-config';

/**
 * v0.5.1 fix 4 — nobody releases commission they earn (owner policy Q11,
 * decision 2; SI-11).
 *
 * - `autoConfirmDays` is 1–30: a stored 0 is invalid and release-due refuses.
 * - release-due skips, with the reason "caller earns commission", an order whose
 *   seller is the caller or on which the caller receives any commission, and
 *   still releases an uninvolved order.
 * - update-delivery refuses an admin who earns commission on the order (403
 *   `CALLER_EARNS_COMMISSION`) and allows an uninvolved admin; the buyer can
 *   still confirm.
 */

const DAY = 24 * 60 * 60 * 1000;

const shipped = (sellerId: string, extra: Data = {}): Data => ({
  buyerId: 'buyer1',
  sellerId,
  status: 'paid',
  deliveryStatus: 'shipped',
  items: [{ productId: 'p1', nameSnapshot: 'Seed', pricePaiseSnapshot: 1000, qty: 1 }],
  amountPaise: 1000,
  shippedAt: ts(Date.now() - 8 * DAY),
  updatedAt: ts(Date.now() - 8 * DAY),
  ...extra,
});

const commission = (orderId: string, recipientId: string): Data => ({
  orderId, recipientId, amountPaise: 50, status: 'pending',
});

beforeEach(() => {
  fake.reset();
  fake.tokens = {
    upline_token: 'upline_admin',
    other_token: 'other_admin',
    buyer_token: 'buyer1',
    super_token: 'super1',
    buyeradmin_token: 'buyer_admin',
  };
  // An admin + client who sells, and is also in a seller's sponsor chain.
  fake.seed('users/upline_admin', { roles: ['admin', 'client'], status: 'active' });
  fake.seed('users/other_admin', { roles: ['admin'], status: 'active' });
  fake.seed('users/buyer1', { roles: ['client'], status: 'active' });
  fake.seed('users/super1', { roles: ['superadmin'], status: 'active' });
  fake.seed('users/buyer_admin', { roles: ['admin', 'client'], status: 'active' });

  // o_own: the caller is the seller. o_upline: the caller is an upline recipient.
  // o_free: the caller has nothing to do with it.
  fake.seed('orders/o_own', shipped('upline_admin'));
  fake.seed('commissions/comm_o_own_upline_admin', commission('o_own', 'upline_admin'));
  fake.seed('orders/o_upline', shipped('seller1'));
  fake.seed('commissions/comm_o_upline_seller1', commission('o_upline', 'seller1'));
  fake.seed('commissions/comm_o_upline_upline_admin', commission('o_upline', 'upline_admin'));
  fake.seed('orders/o_free', shipped('seller2'));
  fake.seed('commissions/comm_o_free_seller2', commission('o_free', 'seller2'));
});

const req = (url: string, token: string, body?: unknown) =>
  new Request(`http://localhost${url}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

const deliveryOf = (id: string) => fake.docs.get(`orders/${id}`)?.deliveryStatus;
const commissionStatus = (id: string) => fake.docs.get(`commissions/${id}`)?.status;

describe('v0.5.1 fix 4 — auto-confirm is 1–30 days', () => {
  it('0 is no longer a valid number of days', () => {
    expect(isValidAutoConfirmDays(0)).toBe(false);
    expect(isValidAutoConfirmDays(1)).toBe(true);
    expect(resolveAutoConfirmDays({ autoConfirmDays: 0 })).toBeNull();
  });

  it('a stored 0 makes release-due refuse with the existing "config invalid" response, releasing nothing', async () => {
    fake.seed('settings/delivery', { autoConfirmDays: 0 });
    const res = await releaseDue(req('/api/admin/orders/release-due', 'other_token'));
    expect(res.status).toBe(503);
    expect((await res.json()).code).toBe('DELIVERY_CONFIG_INVALID');
    expect(fake.transactions).toBe(0);
    expect(fake.committed).toEqual([]);
  });

  it('the superadmin can no longer save 0, and can save 1', async () => {
    const zero = await saveDeliveryConfig(req('/api/admin/delivery-config', 'super_token', { autoConfirmDays: 0 }));
    expect(zero.status).toBe(400);
    expect(await zero.json()).toEqual({
      error: 'autoConfirmDays must be a whole number from 1 to 30.',
      code: 'INVALID_AUTO_CONFIRM_DAYS',
    });
    expect(fake.committed).toEqual([]);

    const one = await saveDeliveryConfig(req('/api/admin/delivery-config', 'super_token', { autoConfirmDays: 1 }));
    expect(one.status).toBe(200);
  });
});

describe('v0.5.1 fix 4 — release-due never releases an order whose commission the caller earns', () => {
  it('skips the order the caller sells and the one they earn upline commission on; releases the uninvolved one', async () => {
    const res = await releaseDue(req('/api/admin/orders/release-due', 'upline_token'));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({ released: 1, skipped: 2, errors: [], remaining: 0 });
    expect(body.skippedReasons).toEqual(
      expect.arrayContaining([
        { orderId: 'o_own', reason: 'caller earns commission' },
        { orderId: 'o_upline', reason: 'caller earns commission' },
      ])
    );
    expect(body.skippedReasons).toHaveLength(2);

    expect(deliveryOf('o_free')).toBe('delivered');
    expect(deliveryOf('o_own')).toBe('shipped');
    expect(deliveryOf('o_upline')).toBe('shipped');
    expect(commissionStatus('comm_o_own_upline_admin')).toBe('pending');
    expect(commissionStatus('comm_o_upline_upline_admin')).toBe('pending');
    expect(commissionStatus('comm_o_upline_seller1')).toBe('pending');
    expect(commissionStatus('comm_o_free_seller2')).toBe('available');
    // Nothing at all was written for the two skipped orders.
    expect(fake.committed.filter((w) => /o_own|o_upline/.test(w.path))).toEqual([]);
  });

  it('the commissions are read inside each transaction, after the caller and the order, before any write', async () => {
    await releaseDue(req('/api/admin/orders/release-due', 'upline_token'));
    const log = fake.txnLog();
    const at = log.indexOf('txn-query:commissions?orderId==o_upline');
    expect(at).toBeGreaterThan(-1);
    expect(log.slice(at - 2, at)).toEqual(['txn-get:users/upline_admin', 'txn-get:orders/o_upline']);
  });

  it('an uninvolved admin releases all three', async () => {
    const body = await (await releaseDue(req('/api/admin/orders/release-due', 'other_token'))).json();
    expect(body).toMatchObject({ released: 3, skipped: 0, errors: [] });
    expect(body.skippedReasons).toBeUndefined();
    for (const id of ['o_own', 'o_upline', 'o_free']) expect(deliveryOf(id)).toBe('delivered');
  });
});

describe('v0.5.1 fix 4 — update-delivery: an admin who earns commission may not confirm', () => {
  const confirm = (token: string, orderId: string) =>
    updateDelivery(req('/api/orders/update-delivery', token, { orderId, deliveryStatus: 'delivered' }));

  it('an admin who is an upline commission recipient → 403 CALLER_EARNS_COMMISSION, no writes', async () => {
    const res = await confirm('upline_token', 'o_upline');
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe('CALLER_EARNS_COMMISSION');
    expect(fake.committed).toEqual([]);
    expect(deliveryOf('o_upline')).toBe('shipped');
  });

  it('an admin who is the seller is still refused (403)', async () => {
    const res = await confirm('upline_token', 'o_own');
    expect(res.status).toBe(403);
    expect(fake.committed).toEqual([]);
  });

  it('an uninvolved admin confirms: deliveredBy "admin", commissions released', async () => {
    const res = await confirm('other_token', 'o_upline');
    expect(res.status).toBe(200);
    expect(fake.docs.get('orders/o_upline')).toMatchObject({ deliveryStatus: 'delivered', deliveredBy: 'admin', deliveredByUid: 'other_admin' });
    expect(commissionStatus('comm_o_upline_upline_admin')).toBe('available');
  });

  it('the buyer can still confirm their own order', async () => {
    const res = await confirm('buyer_token', 'o_upline');
    expect(res.status).toBe(200);
    expect(fake.docs.get('orders/o_upline')).toMatchObject({ deliveryStatus: 'delivered', deliveredBy: 'buyer', deliveredByUid: 'buyer1' });
  });

  it("an admin who is the order's buyer confirms as before, even when they also earn commission on it", async () => {
    fake.seed('orders/o_bought', shipped('seller1', { buyerId: 'buyer_admin' }));
    fake.seed('commissions/comm_o_bought_buyer_admin', commission('o_bought', 'buyer_admin'));
    const res = await confirm('buyeradmin_token', 'o_bought');
    expect(res.status).toBe(200);
    expect(deliveryOf('o_bought')).toBe('delivered');
  });

  it('marking shipped is unchanged for an admin who earns commission', async () => {
    fake.seed('orders/o_to_ship', { ...shipped('seller1'), deliveryStatus: 'pending' });
    fake.seed('commissions/comm_o_to_ship_upline_admin', commission('o_to_ship', 'upline_admin'));
    const res = await updateDelivery(req('/api/orders/update-delivery', 'upline_token', { orderId: 'o_to_ship', deliveryStatus: 'shipped' }));
    expect(res.status).toBe(200);
    expect(deliveryOf('o_to_ship')).toBe('shipped');
  });
});

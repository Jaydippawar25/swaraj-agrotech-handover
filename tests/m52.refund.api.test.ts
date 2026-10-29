import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fake, ts, type Data } from './helpers/fake-firestore';

vi.mock('@/lib/firebase-admin', async () => await import('./helpers/fake-firestore'));

import { POST as refund } from '../app/api/admin/orders/refund/route';
import { POST as updateDelivery } from '../app/api/orders/update-delivery/route';
import { POST as releaseDue } from '../app/api/admin/orders/release-due/route';

/**
 * M5.2 B6 — `POST /api/admin/orders/refund` (plan §4.2 Rev 5, SI-12).
 *
 * Superadmin only; paid and not yet delivered; every commission still pending.
 * One transaction: caller → existing refund (idempotent) → order → commissions
 * → purchase → listings, then every write. No wallet, reward or payout document
 * is touched. A refunded order can no longer be delivered, by hand or by
 * release-due.
 */

const DAY = 24 * 60 * 60 * 1000;

const order = (extra: Data = {}): Data => ({
  purchaseId: 'p1',
  buyerId: 'buyer1',
  sellerId: 'seller1',
  status: 'paid',
  deliveryStatus: 'pending',
  amountPaise: 5000,
  items: [
    { productId: 'prod1', nameSnapshot: 'Seed', pricePaiseSnapshot: 1000, qty: 3 },
    { productId: 'prod2', nameSnapshot: 'Gone', pricePaiseSnapshot: 1000, qty: 2 },
  ],
  ...extra,
});

function seed() {
  fake.reset();
  fake.tokens = {
    super_token: 'super1', admin_token: 'admin1', client_token: 'client1',
    sus_token: 'sus1', buyer_token: 'buyer1',
  };
  fake.seed('users/super1', { roles: ['superadmin'], status: 'active' });
  fake.seed('users/admin1', { roles: ['admin'], status: 'active' });
  fake.seed('users/client1', { roles: ['client'], status: 'active' });
  fake.seed('users/sus1', { roles: ['superadmin'], status: 'suspended' });
  fake.seed('users/buyer1', { roles: ['client'], status: 'active' });

  fake.seed('orders/o1', order());
  fake.seed('purchases/p1', { buyerId: 'buyer1', amountPaise: 5000, status: 'paid' });
  fake.seed('commissions/comm_o1_seller1', { orderId: 'o1', recipientId: 'seller1', amountPaise: 300, status: 'pending' });
  fake.seed('commissions/comm_o1_sponsor1', { orderId: 'o1', recipientId: 'sponsor1', amountPaise: 200, status: 'pending' });
  // M6.4 E3a (pre-approved fixture, plan §6.2): sizes and offers.
  fake.seed('productListings/prod1_seller1', { productId: 'prod1', sellerId: 'seller1', offers: { standard: { packSize: 1, availablePacks: 7, active: true } }, active: true });
  // prod2's listing is missing on purpose: it is skipped and recorded, not refused.
}

const post = (token: string, body: unknown) =>
  refund(
    new Request('http://localhost/api/admin/orders/refund', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    })
  );

const REFUND = { orderId: 'o1', reason: '  Buyer cancelled before dispatch  ' };
// M6.3 D5 (optional, plan §6.2): + the delivery statistics and rank collections.
const MONEY_COLLECTIONS =
  /^(wallets|walletTransactions|rewardProgress|rewardTransactions|rewardUnlocks|payouts|deliveryStats|memberActivity|sellerTotals|teamStats|rankUnlocks|rankRewards)\//;

beforeEach(seed);

describe('refund — success', () => {
  it('refunds a pending order: reads first in the planned order, then every write', async () => {
    const res = await post('super_token', REFUND);
    expect(res.status).toBe(200);
    expect(fake.txnLog()).toEqual([
      'txn-get:users/super1',
      'txn-get:refunds/refund_o1',
      'txn-get:orders/o1',
      'txn-query:commissions?orderId==o1',
      'txn-get:purchases/p1',
      'txn-get:productListings/prod1_seller1',
      'txn-get:productListings/prod2_seller1',
      'update:orders/o1',
      'update:commissions/comm_o1_seller1',
      'update:commissions/comm_o1_sponsor1',
      'update:productListings/prod1_seller1',
      'set:refunds/refund_o1',
      'update:purchases/p1',
    ]);
  });

  it('writes exactly the planned fields', async () => {
    const body = await (await post('super_token', REFUND)).json();
    const writes = Object.fromEntries(fake.committed.map((w) => [w.path, w.data]));

    expect(writes['orders/o1']).toEqual({ status: 'refunded', refundedAt: 'TIMESTAMP', updatedAt: 'TIMESTAMP' });
    expect(writes['commissions/comm_o1_seller1']).toEqual({ status: 'reversed', reversedAt: 'TIMESTAMP' });
    expect(writes['commissions/comm_o1_sponsor1']).toEqual({ status: 'reversed', reversedAt: 'TIMESTAMP' });
    // M6.4 E3a (pre-approved, plan §6.2): the packs go back to the same offer (the legacy items are "standard", pack 1).
    expect(writes['productListings/prod1_seller1']).toEqual({ 'offers.standard.availablePacks': { __increment: 3 }, updatedAt: 'TIMESTAMP' });
    expect(writes['purchases/p1']).toEqual({ refundedPaise: { __increment: 5000 } });
    expect(writes['refunds/refund_o1']).toEqual({
      orderId: 'o1',
      purchaseId: 'p1',
      buyerId: 'buyer1',
      sellerId: 'seller1',
      amountPaise: 5000,
      reason: 'Buyer cancelled before dispatch',
      refundedBy: 'super1',
      provider: 'mock',
      // M6.4 E3a (pre-approved, plan §6.2): entries are {listingId}:{sizeId}.
      stockRestored: ['prod1_seller1:standard'],
      stockSkipped: ['prod2_seller1:standard'],
      createdAt: 'TIMESTAMP',
    });

    expect(body.alreadyRefunded).toBe(false);
    expect(body.refund).toMatchObject({ id: 'refund_o1', orderId: 'o1', amountPaise: 5000, provider: 'mock' });
  });

  it('refunds a shipped order too', async () => {
    fake.seed('orders/o1', order({ deliveryStatus: 'shipped', shippedAt: ts(Date.now()) }));
    expect((await post('super_token', REFUND)).status).toBe(200);
    expect(fake.docs.get('orders/o1')?.status).toBe('refunded');
  });

  it('an order with no commissions can be refunded', async () => {
    fake.docs.delete('commissions/comm_o1_seller1');
    fake.docs.delete('commissions/comm_o1_sponsor1');
    expect((await post('super_token', REFUND)).status).toBe(200);
  });

  it('reads and writes no wallet, reward or payout document', async () => {
    await post('super_token', REFUND);
    expect(fake.log.filter((l) => MONEY_COLLECTIONS.test(l.split(':')[1] ?? ''))).toEqual([]);
    expect(fake.committed.filter((w) => MONEY_COLLECTIONS.test(w.path))).toEqual([]);
  });
});

describe('refund — idempotent', () => {
  it('a retry after success is 200 alreadyRefunded, with no writes and no status check', async () => {
    await post('super_token', REFUND);
    const committed = fake.committed.length;
    fake.log.length = 0;

    const res = await post('super_token', REFUND);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.alreadyRefunded).toBe(true);
    expect(body.refund).toMatchObject({ id: 'refund_o1', orderId: 'o1', reason: 'Buyer cancelled before dispatch' });
    expect(fake.committed.length).toBe(committed);
    expect(fake.txnLog()).toEqual(['txn-get:users/super1', 'txn-get:refunds/refund_o1']);
  });
});

describe('refund — refused', () => {
  const expectNoWrites = () => expect(fake.committed).toEqual([]);

  it.each(['admin_token', 'client_token', 'sus_token'])('%s → 403, no transaction', async (token) => {
    expect((await post(token, REFUND)).status).toBe(403);
    expect(fake.transactions).toBe(0);
    expectNoWrites();
  });

  it('a superadmin demoted before the transaction reads the caller → 403 (SI-7)', async () => {
    fake.beforeTxn = () => fake.seed('users/super1', { roles: ['admin'], status: 'active' });
    expect((await post('super_token', REFUND)).status).toBe(403);
    expectNoWrites();
  });

  it.each([undefined, '', '  ', 'ab', '  ab  ', 'x'.repeat(201), 42])('reason %j → 400 before any transaction', async (reason) => {
    const res = await post('super_token', { orderId: 'o1', reason });
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe('INVALID_REASON');
    expect(fake.transactions).toBe(0);
  });

  it('a missing orderId → 400', async () => {
    expect((await post('super_token', { reason: 'Valid reason' })).status).toBe(400);
    expect(fake.transactions).toBe(0);
  });

  it('a missing order → 404', async () => {
    const res = await post('super_token', { orderId: 'nope', reason: 'Valid reason' });
    expect(res.status).toBe(404);
    expectNoWrites();
  });

  it('a delivered order → 409 REFUND_NOT_ALLOWED, no writes', async () => {
    fake.seed('orders/o1', order({ deliveryStatus: 'delivered' }));
    const res = await post('super_token', REFUND);
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe('REFUND_NOT_ALLOWED');
    expectNoWrites();
  });

  it.each(['pending', 'cancelled'])('a %s (unpaid) order → 409, no writes', async (status) => {
    fake.seed('orders/o1', order({ status }));
    expect((await post('super_token', REFUND)).status).toBe(409);
    expectNoWrites();
  });

  it('any commission that is not pending → 409 REFUND_NOT_ALLOWED, no writes', async () => {
    fake.seed('commissions/comm_o1_sponsor1', { orderId: 'o1', recipientId: 'sponsor1', amountPaise: 200, status: 'available' });
    const res = await post('super_token', REFUND);
    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/already available/);
    expectNoWrites();
  });

  it('a missing purchase → 409 PURCHASE_MISSING, no writes', async () => {
    fake.docs.delete('purchases/p1');
    const res = await post('super_token', REFUND);
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe('PURCHASE_MISSING');
    expectNoWrites();
  });
});

describe('after a refund, the order can no longer be delivered', () => {
  it('update-delivery refuses the buyer’s confirm with 400', async () => {
    fake.seed('orders/o1', order({ deliveryStatus: 'shipped', shippedAt: ts(Date.now()) }));
    await post('super_token', REFUND);
    const committed = fake.committed.length;

    const res = await updateDelivery(
      new Request('http://localhost/api/orders/update-delivery', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer buyer_token' },
        body: JSON.stringify({ orderId: 'o1', deliveryStatus: 'delivered' }),
      })
    );
    expect(res.status).toBe(400);
    expect(fake.committed.length).toBe(committed);
    expect(fake.docs.get('orders/o1')?.status).toBe('refunded');
  });

  it('release-due skips a refunded order, even one long past the cutoff', async () => {
    fake.seed('users/admin1', { roles: ['admin'], status: 'active' });
    fake.seed('orders/o1', order({ deliveryStatus: 'shipped', shippedAt: ts(Date.now() - 30 * DAY) }));
    await post('super_token', REFUND);
    const committed = fake.committed.length;

    const res = await releaseDue(
      new Request('http://localhost/api/admin/orders/release-due', {
        method: 'POST',
        headers: { Authorization: 'Bearer admin_token' },
      })
    );
    expect(await res.json()).toMatchObject({ released: 0, errors: [] });
    expect(fake.committed.length).toBe(committed);
    expect(fake.docs.get('orders/o1')?.status).toBe('refunded');
  });
});

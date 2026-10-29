import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { Firestore } from 'firebase-admin/firestore';

/**
 * v0.5.1 fix 3 — a cancelled order can't be revived (`POST /api/checkout/verify`,
 * owner decision 1).
 *
 * On the emulator (project `demo-v051-purchase`), with the real cancel and verify
 * routes and the real commission path. In a two-seller purchase, one seller
 * cancels their pending order before the buyer pays: verify refuses with 409
 * `PURCHASE_CHANGED` and writes nothing — no stock deducted, no commission, no
 * status changed. With both orders still pending, payment works as before.
 */

vi.mock('@/lib/firebase-admin', async () =>
  (await import('./helpers/emulator-admin')).emulatorAdmin('demo-v051-purchase', {
    buyer_token: 'buyer1',
    sellerA_token: 'sellerA',
  })
);

import { db as mockedDb } from '@/lib/firebase-admin';
import { reseed } from './helpers/emulator-admin';
import { POST as cancel } from '../app/api/orders/cancel/route';
import { POST as verify } from '../app/api/checkout/verify/route';

const db = mockedDb as unknown as Firestore;
const COLLECTIONS = ['users', 'settings', 'purchases', 'orders', 'productListings', 'commissions'];

const order = (sellerId: string, productId: string) => ({
  purchaseId: 'pur1',
  buyerId: 'buyer1',
  sellerId,
  sponsorId: null,
  items: [{ productId, nameSnapshot: 'Seed', pricePaiseSnapshot: 1000, qty: 2 }],
  amountPaise: 2000,
  currency: 'INR',
  status: 'pending',
  deliveryStatus: 'pending',
  paymentMethod: 'razorpay',
});

beforeEach(async () => {
  process.env.NEXT_PUBLIC_ENABLE_MOCK_PAYMENT = 'true';
  await reseed(db, COLLECTIONS, [
    ['users', 'buyer1', { uid: 'buyer1', roles: ['client'], status: 'active', sponsorId: null }],
    ['users', 'sellerA', { uid: 'sellerA', roles: ['client'], status: 'active', sponsorId: null }],
    ['users', 'sellerB', { uid: 'sellerB', roles: ['client'], status: 'active', sponsorId: null }],
    ['settings', 'commission', {
      overallPercentage: 10,
      distributions: { length1: [100], length2: [60, 40], length3: [50, 30, 20], length4: [40, 30, 20, 10], length5: [40, 25, 15, 12, 8] },
    }],
    ['purchases', 'pur1', { buyerId: 'buyer1', amountPaise: 4000, currency: 'INR', status: 'pending', razorpayOrderId: 'ro1' }],
    ['orders', 'oA', order('sellerA', 'p1')],
    ['orders', 'oB', order('sellerB', 'p2')],
    // M6.4 E3a (pre-approved fixture, plan §6.2): sizes and offers.
    ['productListings', 'p1_sellerA', { productId: 'p1', sellerId: 'sellerA', active: true, offers: { standard: { packSize: 1, availablePacks: 10, active: true } } }],
    ['productListings', 'p2_sellerB', { productId: 'p2', sellerId: 'sellerB', active: true, offers: { standard: { packSize: 1, availablePacks: 10, active: true } } }],
  ]);
});

const post = (handler: (r: Request) => Promise<Response>, token: string, body: unknown) =>
  handler(
    new Request('http://localhost/api', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    })
  );

const PAY = { purchaseId: 'pur1', razorpayOrderId: 'ro1', razorpayPaymentId: 'pay_1', razorpaySignature: 'mock_signature' };

/** Every document of the collections the payment could touch, as plain JSON. */
async function dump() {
  const out: Record<string, unknown> = {};
  for (const name of COLLECTIONS) {
    for (const d of (await db.collection(name).get()).docs) out[`${name}/${d.id}`] = JSON.parse(JSON.stringify(d.data()));
  }
  return out;
}

const statusOf = async (path: string) => (await db.doc(path).get()).data()?.status;
// M6.4 E3a (pre-approved, plan §6.2): the stock of the migrated standard offer (the asserted numbers are unchanged).
const stockOf = async (id: string) => (await db.collection('productListings').doc(id).get()).data()?.offers?.standard?.availablePacks;

describe('v0.5.1 fix 3 — verify refuses a purchase with an order that is no longer pending', () => {
  it('a seller cancels their order in a two-seller purchase → 409 PURCHASE_CHANGED, nothing written', async () => {
    expect((await post(cancel, 'sellerA_token', { orderId: 'oA' })).status).toBe(200);
    expect(await statusOf('orders/oA')).toBe('cancelled');

    const before = await dump();
    const res = await post(verify, 'buyer_token', PAY);
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({
      error: 'Part of this order changed before payment. Please check out again.',
      code: 'PURCHASE_CHANGED',
    });

    // No stock deducted, no commission created, no status changed.
    expect(await dump()).toEqual(before);
    expect(await stockOf('p1_sellerA')).toBe(10);
    expect(await stockOf('p2_sellerB')).toBe(10);
    expect((await db.collection('commissions').get()).size).toBe(0);
    expect(await statusOf('purchases/pur1')).toBe('pending');
    expect(await statusOf('orders/oA')).toBe('cancelled');
    expect(await statusOf('orders/oB')).toBe('pending');
  });

  it('a retry is refused the same way: the cancelled order is never revived', async () => {
    await post(cancel, 'sellerA_token', { orderId: 'oA' });
    expect((await post(verify, 'buyer_token', PAY)).status).toBe(409);
    expect((await post(verify, 'buyer_token', PAY)).status).toBe(409);
    expect(await statusOf('orders/oA')).toBe('cancelled');
  });

  it('with both orders still pending, payment works as before', async () => {
    const res = await post(verify, 'buyer_token', PAY);
    expect(res.status).toBe(200);

    expect(await statusOf('purchases/pur1')).toBe('paid');
    expect(await statusOf('orders/oA')).toBe('paid');
    expect(await statusOf('orders/oB')).toBe('paid');
    expect(await stockOf('p1_sellerA')).toBe(8);
    expect(await stockOf('p2_sellerB')).toBe(8);
    const commissions = (await db.collection('commissions').get()).docs.map((d) => [d.id, d.data().amountPaise, d.data().status]);
    expect(commissions.sort()).toEqual([
      ['comm_oA_sellerA', 200, 'pending'],
      ['comm_oB_sellerB', 200, 'pending'],
    ]);
  });
});

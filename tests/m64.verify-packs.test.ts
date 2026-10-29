import { describe, it, expect, beforeEach, vi } from 'vitest';
import { Timestamp, type Firestore } from 'firebase-admin/firestore';

/**
 * M6.4 E3a — `POST /api/checkout/verify` deducts stock per offer, in packs
 * (plan §2.3, SI-30; X8), on the emulator (project `demo-m64-verify-packs`),
 * through the real checkout/init and verify routes.
 *
 * - Each offer (listing and size) loses exactly the packs bought; two lines on
 *   one offer are summed; another offer of the same listing is untouched.
 * - An offer whose pack size changed, or that is gone or paused, after
 *   checkout → 409 PURCHASE_CHANGED, and nothing is written.
 * - An order from before M6.4 (items without sizeId) is verified on the
 *   "standard" offer, pack 1.
 * - The commission of a pack line still comes from the E2 base: GST on the
 *   pack price, per line.
 */

vi.mock('@/lib/firebase-admin', async () =>
  (await import('./helpers/emulator-admin')).emulatorAdmin('demo-m64-verify-packs', { buyer_token: 'buyer1' })
);

import { db as mockedDb } from '@/lib/firebase-admin';
import { reseed } from './helpers/emulator-admin';
import { POST as checkoutInit } from '../app/api/checkout/init/route';
import { POST as verify } from '../app/api/checkout/verify/route';

const db = mockedDb as unknown as Firestore;
const COLLECTIONS = ['users', 'settings', 'products', 'productListings', 'purchases', 'orders', 'commissions', 'productCosts', 'orderCommissionBases'];
const CREATED = Timestamp.fromMillis(Date.UTC(2026, 9, 1));
const SIZES = [
  { id: 'sz_ml100aa', amount: 100, unit: 'ml', label: '100 ml', pricePaise: 4500 },
  { id: 'sz_l1aaaaa', amount: 1, unit: 'l', label: '1 l', pricePaise: 39900 },
];
const OFFERS = {
  sz_ml100aa: { packSize: 6, availablePacks: 10, active: true },
  sz_l1aaaaa: { packSize: 1, availablePacks: 4, active: true },
};

beforeEach(async () => {
  process.env.NEXT_PUBLIC_ENABLE_MOCK_PAYMENT = 'true';
  await reseed(db, COLLECTIONS, [
    ['users', 'buyer1', { uid: 'buyer1', roles: ['client'], status: 'active', name: 'Bea', sponsorId: null }],
    ['users/buyer1/addresses', 'addr1', {
      name: 'Bea', street: '1 Test Road', city: 'Pune', state: 'MH', postalCode: '411001', country: 'India',
      phone: '9999999999', isDefault: true, createdAt: CREATED, updatedAt: CREATED,
    }],
    ['users', 'seller1', { uid: 'seller1', roles: ['client'], status: 'active', name: 'Sam', sponsorId: null }],
    ['settings', 'commission', {
      overallPercentage: 10,
      distributions: { length1: [100], length2: [60, 40], length3: [50, 30, 20], length4: [40, 30, 20, 10], length5: [40, 25, 15, 12, 8] },
    }],
    ['products', 'neem', { name: 'Neem oil', active: true, category: 'Oils', imageUrl: '', gstBp: 1800, sizes: SIZES, fromPricePaise: 4500 }],
    ['productListings', 'neem_seller1', { productId: 'neem', sellerId: 'seller1', active: true, offers: OFFERS }],
    // v0.7.0 (pre-approved change 2): each size's base price, equal to its selling price.
    ['productCosts', 'neem', { sizes: { sz_ml100aa: 4500, sz_l1aaaaa: 39900 } }],
  ]);
}, 30000);

const post = (handler: (r: Request) => Promise<Response>, body: unknown) =>
  handler(
    new Request('http://localhost/api', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer buyer_token' },
      body: JSON.stringify(body),
    })
  );

const line = (extra: Record<string, unknown> = {}) => ({ productId: 'neem', sellerId: 'seller1', sizeId: 'sz_ml100aa', packSize: 6, qty: 2, ...extra });

async function placeOrder(items: unknown[]) {
  const res = await post(checkoutInit, { addressId: 'addr1', items });
  expect(res.status).toBe(200);
  const body = await res.json();
  return { purchaseId: body.purchaseId, razorpayOrderId: body.razorpayOrderId, razorpayPaymentId: 'pay_1', razorpaySignature: 'mock_signature' };
}

const offers = async () => (await db.collection('productListings').doc('neem_seller1').get()).data()?.offers;

async function dump() {
  const out: Record<string, unknown> = {};
  for (const name of COLLECTIONS) {
    for (const d of (await db.collection(name).get()).docs) out[`${name}/${d.id}`] = JSON.parse(JSON.stringify(d.data()));
  }
  return out;
}

describe('stock per offer, in packs', () => {
  it('each offer loses exactly its packs; the other offer keeps its stock', async () => {
    const pay = await placeOrder([line(), line({ sizeId: 'sz_l1aaaaa', packSize: 1, qty: 3 })]);
    expect((await post(verify, pay)).status).toBe(200);
    expect(await offers()).toEqual({
      sz_ml100aa: { packSize: 6, availablePacks: 8, active: true },
      sz_l1aaaaa: { packSize: 1, availablePacks: 1, active: true },
    });
  }, 30000);

  it('two lines on one offer are summed: 2 + 3 packs → 5 deducted', async () => {
    const pay = await placeOrder([line({ qty: 2 }), line({ qty: 3 })]);
    expect((await post(verify, pay)).status).toBe(200);
    expect((await offers()).sz_ml100aa.availablePacks).toBe(5);
    expect((await offers()).sz_l1aaaaa).toEqual(OFFERS.sz_l1aaaaa);
  }, 30000);

  it('two lines on one offer that together pass the stock are refused with the existing message', async () => {
    const pay = await placeOrder([line({ qty: 6 }), line({ qty: 4 })]);
    await db.collection('productListings').doc('neem_seller1').update({ 'offers.sz_ml100aa.availablePacks': 9 });
    const res = await post(verify, pay);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'Insufficient stock for listing neem_seller1. Available: 9, Required: 10' });
  }, 30000);
});

describe('the offer changed after checkout → 409 PURCHASE_CHANGED, nothing written', () => {
  it.each([
    ['the pack size changed', { 'offers.sz_ml100aa.packSize': 12 }],
    ['the offer was paused', { 'offers.sz_ml100aa.active': false }],
  ])('%s', async (_label, change) => {
    const pay = await placeOrder([line()]);
    await db.collection('productListings').doc('neem_seller1').update(change);
    const before = await dump();
    const res = await post(verify, pay);
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({
      error: 'Part of this order changed before payment. Please check out again.',
      code: 'PURCHASE_CHANGED',
    });
    expect(await dump()).toEqual(before);
    expect((await db.collection('commissions').get()).size).toBe(0);
  }, 30000);

  it('the offer was removed', async () => {
    const pay = await placeOrder([line()]);
    await db.collection('productListings').doc('neem_seller1').update({ offers: { sz_l1aaaaa: OFFERS.sz_l1aaaaa } });
    const before = await dump();
    const res = await post(verify, pay);
    expect(res.status).toBe(409);
    expect(await dump()).toEqual(before);
  }, 30000);
});

describe('an order from before M6.4 (no sizeId) is verified on "standard", pack 1', () => {
  const legacyOrder = {
    purchaseId: 'pur1', buyerId: 'buyer1', sellerId: 'seller1', sponsorId: null,
    items: [{ productId: 'neem', nameSnapshot: 'Neem oil', pricePaiseSnapshot: 1000, qty: 3 }],
    amountPaise: 3000, currency: 'INR', status: 'pending', deliveryStatus: 'pending', paymentMethod: 'razorpay',
  };
  const PAY = { purchaseId: 'pur1', razorpayOrderId: 'ro1', razorpayPaymentId: 'pay_1', razorpaySignature: 'mock_signature' };

  beforeEach(async () => {
    await reseed(db, ['purchases', 'orders'], [
      ['purchases', 'pur1', { buyerId: 'buyer1', amountPaise: 3000, currency: 'INR', status: 'pending', razorpayOrderId: 'ro1' }],
      ['orders', 'o1', legacyOrder],
    ]);
  }, 30000);

  it('the migrated standard offer loses 3 packs; commissions as before (pool from amountPaise)', async () => {
    await db.collection('productListings').doc('neem_seller1').update({ 'offers.standard': { packSize: 1, availablePacks: 7, active: true } });
    expect((await post(verify, PAY)).status).toBe(200);
    expect((await offers()).standard.availablePacks).toBe(4);
    const c = (await db.collection('commissions').doc('comm_o1_seller1').get()).data();
    // v0.7.0 (pre-approved change 1): the same figures; a new record no longer keeps the base.
    expect(c).toMatchObject({ amountPaise: 300, commissionPoolPaise: 300 });
    expect(c).not.toHaveProperty('commissionBasePaise');
  }, 30000);

  it('a listing that was never migrated (no standard offer) → 409, nothing written', async () => {
    await db.collection('productListings').doc('neem_seller1').set({ productId: 'neem', sellerId: 'seller1', active: true, availableQty: 7 });
    const before = await dump();
    expect((await post(verify, PAY)).status).toBe(409);
    expect(await dump()).toEqual(before);
  }, 30000);
});

describe('commission on a pack line: the E2 base, GST on the pack price', () => {
  it('2 packs of 6 × 100 ml at 18%: line 54000, base 44280, pool 4428 (10%) to the seller', async () => {
    const pay = await placeOrder([line()]);
    expect((await post(verify, pay)).status).toBe(200);
    const c = (await db.collection('commissions').get()).docs.map((d) => d.data());
    expect(c).toHaveLength(1);
    // v0.7.0 (pre-approved change 1): the same figures; the record no longer keeps the base.
    expect(c[0]).toMatchObject({ recipientId: 'seller1', orderTotalPaise: 54000, commissionPoolPaise: 4428, amountPaise: 4428 });
  }, 30000);
});

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { Timestamp, type Firestore } from 'firebase-admin/firestore';

/**
 * M6.4 E2 — the commission pool is computed from the order's commission base,
 * the price without GST (plan §2.2, SI-29; X5), on the emulator (project
 * `demo-m64-commission-base`).
 *
 * - `generatePendingCommissionsForOrders`: the pool is
 *   `floor(commissionBasePaise × overallPercentage / 100)`, the shares the
 *   engine's (unchanged); the record keeps `orderTotalPaise` and adds
 *   `commissionBasePaise`. An order without a base (placed before M6.4) gives
 *   exactly the commissions it gave before; a base that is present but
 *   invalid throws.
 * - End to end through checkout/init and checkout/verify: a ₹1,000 product at
 *   18% pays commission on ₹820; an invalid base makes verify refuse and
 *   write nothing.
 *
 * v0.7.0 (pre-approved changes 1 and 2): new commission records no longer keep
 * `commissionBasePaise`; the product's size has a base price, here equal to its
 * selling price, so every figure is unchanged; the order's base is in the
 * private `orderCommissionBases/{orderId}`, where the invalid base is planted.
 */

vi.mock('@/lib/firebase-admin', async () =>
  (await import('./helpers/emulator-admin')).emulatorAdmin('demo-m64-commission-base', { buyer_token: 'buyer1' })
);

import { db as mockedDb } from '@/lib/firebase-admin';
import { reseed } from './helpers/emulator-admin';
import { generatePendingCommissionsForOrders } from '../lib/commission-server';
import { calculateCommissionDistribution, calculateCommissionPool } from '../lib/commission-engine';
import { POST as checkoutInit } from '../app/api/checkout/init/route';
import { POST as verify } from '../app/api/checkout/verify/route';
import type { CommissionConfig } from '../lib/types';

const db = mockedDb as unknown as Firestore;
const COLLECTIONS = ['users', 'settings', 'products', 'productListings', 'purchases', 'orders', 'commissions', 'productCosts', 'orderCommissionBases'];
const CONFIG = {
  overallPercentage: 18,
  distributions: { length1: [100], length2: [60, 40], length3: [50, 30, 20], length4: [40, 30, 20, 10], length5: [40, 25, 15, 12, 8] },
};
const CREATED = Timestamp.fromMillis(Date.UTC(2026, 9, 1));

beforeEach(async () => {
  process.env.NEXT_PUBLIC_ENABLE_MOCK_PAYMENT = 'true';
  await reseed(db, COLLECTIONS, [
    ['users', 'buyer1', { uid: 'buyer1', roles: ['client'], status: 'active', name: 'Bea', sponsorId: null }],
    ['users/buyer1/addresses', 'addr1', {
      name: 'Bea', street: '1 Test Road', city: 'Pune', state: 'MH', postalCode: '411001', country: 'India',
      phone: '9999999999', isDefault: true, createdAt: CREATED, updatedAt: CREATED,
    }],
    ['users', 'seller1', { uid: 'seller1', roles: ['client'], status: 'active', name: 'Sam', sponsorId: 'sponsor1' }],
    ['users', 'sponsor1', { uid: 'sponsor1', roles: ['client'], status: 'active', name: 'Sid', sponsorId: null }],
    ['settings', 'commission', CONFIG],
    // M6.4 E3a: the price is the Standard size; the listing holds the Standard offer, pack 1.
    ['products', 'neem', { name: 'Neem oil', gstBp: 1800, active: true, category: 'Oils', imageUrl: '', sizes: [{ id: 'standard', amount: null, unit: null, label: 'Standard', pricePaise: 100000 }] }],
    ['productListings', 'neem_seller1', { productId: 'neem', sellerId: 'seller1', active: true, offers: { standard: { packSize: 1, availablePacks: 10, active: true } } }],
    // v0.7.0 (pre-approved change 2): the size's base price, equal to its selling price.
    ['productCosts', 'neem', { sizes: { standard: 100000 } }],
  ]);
}, 30000);

const ORDER = { id: 'o1', purchaseId: 'pur1', sellerId: 'seller1', buyerId: 'buyer1', amountPaise: 100000 };

/** The helper's planned writes for `order`, inside a real (read-only) transaction. */
const plan = (order: Record<string, unknown>) =>
  db.runTransaction((t) => generatePendingCommissionsForOrders(t, [order], CONFIG as unknown as CommissionConfig));

/** What the commissions were before M6.4: the pool from `amountPaise`, the engine's shares. */
const before = (amountPaise: number) => {
  const pool = calculateCommissionPool(amountPaise, CONFIG.overallPercentage);
  return { pool, shares: calculateCommissionDistribution(pool, ['seller1', 'sponsor1'], CONFIG.distributions.length2).map((d) => d.amountPaise) };
};

describe('generatePendingCommissionsForOrders: the pool from the base', () => {
  it('₹1,000 at 18% (base 82000): pool 14760, shares 8856 and 5904; the record keeps the total, not the base', async () => {
    const writes = await plan({ ...ORDER, commissionBasePaise: 82000 });
    expect(writes.map((w) => w.ref.id)).toEqual(['comm_o1_seller1', 'comm_o1_sponsor1']);
    expect(writes.map((w) => w.data.amountPaise)).toEqual([8856, 5904]);
    for (const w of writes) {
      // v0.7.0 (pre-approved change 1): no commissionBasePaise on a new record.
      expect(w.data).toMatchObject({ orderTotalPaise: 100000, commissionPoolPaise: 14760, status: 'pending' });
      expect(w.data).not.toHaveProperty('commissionBasePaise');
    }
    expect(writes[0].data.snapshot).toEqual({ overallPercentage: 18, distributionUsed: [60, 40] });
  }, 30000);

  it('an order without a base (before M6.4) gives exactly the commissions it gave before', async () => {
    const writes = await plan({ ...ORDER });
    const was = before(100000);
    expect(was).toEqual({ pool: 18000, shares: [10800, 7200] });
    expect(writes.map((w) => w.data.amountPaise)).toEqual(was.shares);
    for (const w of writes) {
      // v0.7.0 (pre-approved change 1): no commissionBasePaise on a new record.
      expect(w.data).toMatchObject({ orderTotalPaise: 100000, commissionPoolPaise: was.pool });
    }
  }, 30000);

  it('odd amounts: a legacy order and a 0% order with its base match the old maths, paisa for paisa', async () => {
    for (const amount of [1, 99, 1011, 33333, 123457]) {
      const legacy = await plan({ ...ORDER, amountPaise: amount });
      const zero = await plan({ ...ORDER, amountPaise: amount, commissionBasePaise: amount });
      const was = before(amount);
      const pool = (ws: typeof legacy) => (ws.length ? ws[0].data.commissionPoolPaise : 0);
      expect(pool(legacy)).toBe(was.pool > 0 ? was.pool : 0);
      expect(legacy.map((w) => w.data.amountPaise)).toEqual(was.pool > 0 ? was.shares : []);
      expect(zero.map((w) => w.data)).toEqual(legacy.map((w) => w.data));
    }
  }, 30000);

  it('a base of 0 (100% GST) pays nothing', async () => {
    expect(await plan({ ...ORDER, commissionBasePaise: 0 })).toEqual([]);
  }, 30000);

  it.each([
    ['negative', -1],
    ['above the order total', 100001],
    ['a float', 82000.5],
    ['a string', '82000'],
    ['null', null],
  ])('a base that is %s throws', async (_label, base) => {
    await expect(plan({ ...ORDER, commissionBasePaise: base })).rejects.toThrow('invalid commission base');
  }, 30000);
});

const post = (handler: (r: Request) => Promise<Response>, body: unknown) =>
  handler(
    new Request('http://localhost/api', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer buyer_token' },
      body: JSON.stringify(body),
    })
  );

async function dump() {
  const out: Record<string, unknown> = {};
  for (const name of COLLECTIONS) {
    for (const d of (await db.collection(name).get()).docs) out[`${name}/${d.id}`] = JSON.parse(JSON.stringify(d.data()));
  }
  return out;
}

/** Checks out one ₹1,000 bottle and returns what verify needs. */
async function placeOrder() {
  const res = await post(checkoutInit, { addressId: 'addr1', items: [{ productId: 'neem', sellerId: 'seller1', sizeId: 'standard', packSize: 1, qty: 1 }] });
  expect(res.status).toBe(200);
  const body = await res.json();
  return { purchaseId: body.purchaseId, razorpayOrderId: body.razorpayOrderId, razorpayPaymentId: 'pay_1', razorpaySignature: 'mock_signature' };
}

const commissions = async () =>
  Object.fromEntries((await db.collection('commissions').get()).docs.map((d) => [d.id, d.data()]));

describe('end to end: checkout/init then checkout/verify', () => {
  it('a ₹1,000 product at 18% pays commission on ₹820: pool 14760, 8856 to the seller, 5904 to the sponsor', async () => {
    const pay = await placeOrder();
    expect((await post(verify, pay)).status).toBe(200);
    const c = await commissions();
    expect(Object.keys(c).sort()).toEqual(expect.arrayContaining([expect.stringMatching(/^comm_.+_seller1$/), expect.stringMatching(/^comm_.+_sponsor1$/)]));
    // v0.7.0 (pre-approved change 1): the records no longer keep the base.
    const rows = Object.values(c).map((r) => [r.recipientId, r.amountPaise, r.commissionPoolPaise, r.commissionBasePaise, r.orderTotalPaise]);
    expect(rows.sort()).toEqual([
      ['seller1', 8856, 14760, undefined, 100000],
      ['sponsor1', 5904, 14760, undefined, 100000],
    ]);
    const total = Object.values(c).reduce((n, r) => n + (r.amountPaise as number), 0);
    expect(total).toBe(14760);
  }, 30000);

  it('an order placed before M6.4 (no base) is paid exactly as before', async () => {
    await reseed(db, ['purchases', 'orders'], [
      ['purchases', 'pur1', { buyerId: 'buyer1', amountPaise: 100000, currency: 'INR', status: 'pending', razorpayOrderId: 'ro1' }],
      ['orders', 'o1', {
        purchaseId: 'pur1', buyerId: 'buyer1', sellerId: 'seller1', sponsorId: 'sponsor1',
        items: [{ productId: 'neem', nameSnapshot: 'Neem oil', pricePaiseSnapshot: 100000, qty: 1 }],
        amountPaise: 100000, currency: 'INR', status: 'pending', deliveryStatus: 'pending', paymentMethod: 'razorpay',
      }],
    ]);
    const res = await post(verify, { purchaseId: 'pur1', razorpayOrderId: 'ro1', razorpayPaymentId: 'pay_1', razorpaySignature: 'mock_signature' });
    expect(res.status).toBe(200);
    const c = await commissions();
    // v0.7.0 (pre-approved change 1): the same figures; the record no longer keeps the base.
    expect(c.comm_o1_seller1).toMatchObject({ amountPaise: 10800, commissionPoolPaise: 18000, orderTotalPaise: 100000 });
    expect(c.comm_o1_sponsor1).toMatchObject({ amountPaise: 7200, commissionPoolPaise: 18000 });
  }, 30000);

  it('an order whose stored base is invalid: verify refuses and writes nothing', async () => {
    const pay = await placeOrder();
    const orderId = (await db.collection('orders').get()).docs[0].id;
    // v0.7.0 (pre-approved change 1): the base is planted in the private record.
    await db.collection('orderCommissionBases').doc(orderId).update({ commissionBasePaise: 100001 });
    const was = await dump();
    const res = await post(verify, pay);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'Payment could not be verified.' });
    expect(await dump()).toEqual(was);
    expect((await db.collection('commissions').get()).size).toBe(0);
  }, 30000);
});

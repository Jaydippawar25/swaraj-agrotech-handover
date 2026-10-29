import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { Timestamp, type Firestore } from 'firebase-admin/firestore';

/**
 * v0.5.3 fix 7 — SI-7 in checkout and the rank refresh.
 *
 * On the emulator (project `demo-v053-checkout`), through the real routes:
 * - `POST /api/checkout/init` loads the caller, then re-reads them inside one
 *   transaction as an active **client** (decision 1a) before the address,
 *   products and listings, and writes the purchase and its orders there. An
 *   active admin-only account is refused (403 `FORBIDDEN`), a suspended client
 *   too (403 `ACCOUNT_SUSPENDED`), including one suspended between the
 *   pre-check and the transaction; a normal checkout writes exactly what it
 *   did before.
 * - `POST /api/admin/ranks/refresh` re-reads the caller inside the lease
 *   transaction: a superadmin suspended (or demoted) before the lease is taken
 *   is refused and no lease is taken. The automatic refresh (no caller) runs.
 */

vi.mock('@/lib/firebase-admin', async () =>
  (await import('./helpers/emulator-admin')).emulatorAdmin('demo-v053-checkout', {
    client_token: 'client1',
    adminonly_token: 'admin_only',
    suspended_token: 'suspended_client',
    super_token: 'super1',
  })
);

import { db as mockedDb } from '@/lib/firebase-admin';
import { reseed } from './helpers/emulator-admin';
import { POST as checkoutInit } from '../app/api/checkout/init/route';
import { POST as refreshNow } from '../app/api/admin/ranks/refresh/route';
import { refreshRanks } from '../lib/ranks/refresh-server';

const db = mockedDb as unknown as Firestore;

const ADDRESS = {
  name: 'Cleo Client', street: '1 Test Road', city: 'Pune', state: 'MH',
  postalCode: '411001', country: 'India', phone: '9999999999', isDefault: true,
};
const CREATED = Timestamp.fromMillis(Date.UTC(2026, 9, 1));

beforeEach(async () => {
  await reseed(db, ['users', 'products', 'productListings', 'purchases', 'orders', 'rankRefresh', 'teamStats', 'rankUnlocks', 'rankRewards', 'productCosts', 'orderCommissionBases'], [
    ['users', 'client1', { uid: 'client1', roles: ['client'], status: 'active', name: 'Cleo', sponsorId: null }],
    ['users', 'admin_only', { uid: 'admin_only', roles: ['admin'], status: 'active', name: 'Ada' }],
    ['users', 'suspended_client', { uid: 'suspended_client', roles: ['client'], status: 'suspended', name: 'Sus' }],
    ['users', 'super1', { uid: 'super1', roles: ['superadmin'], status: 'active', name: 'Boss' }],
    ['users', 'sellerA', { uid: 'sellerA', roles: ['client'], status: 'active', name: 'Sam', sponsorId: 'up1' }],
    ['users', 'sellerB', { uid: 'sellerB', roles: ['client'], status: 'active', name: 'Sue', sponsorId: null }],
    ['users', 'up1', { uid: 'up1', roles: ['client'], status: 'active', name: 'Up', sponsorId: null }],
    ...(['client1', 'admin_only', 'suspended_client'].map(
      (uid) => ['users/' + uid + '/addresses', 'addr1', { ...ADDRESS, createdAt: CREATED, updatedAt: CREATED }] as [string, string, Record<string, unknown>]
    )),
    // M6.4 E2 (pre-approved fixture, plan §6.2): a sellable product has a GST rate.
    // M6.4 E3a (pre-approved fixture, plan §6.2): sizes and offers.
    ['products', 'p1', { name: 'Seed', active: true, category: 'Seeds', imageUrl: '', gstBp: 0, sizes: [{ id: 'standard', amount: null, unit: null, label: 'Standard', pricePaise: 1010 }] }],
    ['products', 'p2', { name: 'Hoe', active: true, category: 'Tools', imageUrl: '', gstBp: 0, sizes: [{ id: 'standard', amount: null, unit: null, label: 'Standard', pricePaise: 25000 }] }],
    ['productListings', 'p1_sellerA', { productId: 'p1', sellerId: 'sellerA', active: true, offers: { standard: { packSize: 1, availablePacks: 10, active: true } } }],
    ['productListings', 'p2_sellerA', { productId: 'p2', sellerId: 'sellerA', active: true, offers: { standard: { packSize: 1, availablePacks: 10, active: true } } }],
    ['productListings', 'p1_sellerB', { productId: 'p1', sellerId: 'sellerB', active: true, offers: { standard: { packSize: 1, availablePacks: 10, active: true } } }],
    // v0.7.0 (pre-approved change 2): each size has a base price.
    ['productCosts', 'p1', { sizes: { standard: 1010 } }],
    ['productCosts', 'p2', { sizes: { standard: 25000 } }],
  ]);
});

afterEach(() => {
  vi.restoreAllMocks();
});

// M6.4 E3a (pre-approved, plan §6.2): each item names its size and pack.
const CART = {
  addressId: 'addr1',
  items: [
    { productId: 'p1', sellerId: 'sellerA', sizeId: 'standard', packSize: 1, qty: 2 },
    { productId: 'p2', sellerId: 'sellerA', sizeId: 'standard', packSize: 1, qty: 1 },
    { productId: 'p1', sellerId: 'sellerB', sizeId: 'standard', packSize: 1, qty: 3 },
  ],
};

const checkout = (token: string, body: unknown = CART) =>
  checkoutInit(
    new Request('http://localhost/api/checkout/init', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    })
  );

const written = async () => ({
  purchases: (await db.collection('purchases').get()).size,
  orders: (await db.collection('orders').get()).size,
});

/** Runs `before` at the start of the next transaction, then the real transaction. */
function beforeNextTransaction(before: () => Promise<unknown>) {
  const original = db.runTransaction.bind(db);
  vi.spyOn(db, 'runTransaction').mockImplementationOnce((async (fn: never, opts?: never) => {
    await before();
    return original(fn, opts);
  }) as never);
}

describe('v0.5.3 fix 7 — checkout: clients only, re-checked in the transaction', () => {
  it('an active admin-only account is refused (403 FORBIDDEN), nothing written', async () => {
    const res = await checkout('adminonly_token');
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: 'Forbidden', code: 'FORBIDDEN' });
    expect(await written()).toEqual({ purchases: 0, orders: 0 });
  });

  it('a suspended client is refused (403 ACCOUNT_SUSPENDED), nothing written', async () => {
    const res = await checkout('suspended_token');
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe('ACCOUNT_SUSPENDED');
    expect(await written()).toEqual({ purchases: 0, orders: 0 });
  });

  it('a client suspended between the pre-check and the transaction is refused there, nothing written', async () => {
    beforeNextTransaction(() => db.collection('users').doc('client1').update({ status: 'suspended' }));
    const res = await checkout('client_token');
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe('ACCOUNT_SUSPENDED');
    expect(await written()).toEqual({ purchases: 0, orders: 0 });
  });

  it('a client who lost the client role mid-flight is refused (FORBIDDEN)', async () => {
    beforeNextTransaction(() => db.collection('users').doc('client1').update({ roles: ['admin'] }));
    const res = await checkout('client_token');
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe('FORBIDDEN');
    expect(await written()).toEqual({ purchases: 0, orders: 0 });
  });

  it('a normal client checkout writes exactly what it did before', async () => {
    const res = await checkout('client_token');
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(Object.keys(body).sort()).toEqual(['amountPaise', 'message', 'purchaseId', 'razorpayOrderId']);
    expect(body).toMatchObject({ amountPaise: 2020 + 25000 + 3030, message: 'Checkout initialized' });
    expect(body.razorpayOrderId).toMatch(/^mock_order_\d+_\d+$/);

    const addressSnapshot = { id: 'addr1', ...ADDRESS, createdAt: CREATED, updatedAt: CREATED };

    const purchase = (await db.collection('purchases').doc(body.purchaseId).get()).data()!;
    expect(purchase.createdAt).toBeInstanceOf(Timestamp);
    expect({ ...purchase, createdAt: 'T' }).toEqual({
      buyerId: 'client1',
      amountPaise: 30050,
      currency: 'INR',
      status: 'pending',
      paymentMethod: 'razorpay',
      shippingAddressSnapshot: addressSnapshot,
      razorpayOrderId: body.razorpayOrderId,
      createdAt: 'T',
    });

    const orders = (await db.collection('orders').get()).docs.map((d) => d.data());
    expect(orders).toHaveLength(2);
    for (const o of orders) expect(o.createdAt).toBeInstanceOf(Timestamp);
    const bySeller = Object.fromEntries(orders.map((o) => [o.sellerId, { ...o, createdAt: 'T' }]));
    const common = {
      purchaseId: body.purchaseId, buyerId: 'client1', currency: 'INR', status: 'pending', deliveryStatus: 'pending',
      paymentMethod: 'razorpay', shippingAddressSnapshot: addressSnapshot, createdAt: 'T',
    };
    expect(bySeller.sellerA).toEqual({
      ...common,
      sellerId: 'sellerA',
      sponsorId: 'up1',
      amountPaise: 27020,
      // M6.4 E2 (pre-approved, plan §6.2): the order's commission base and each item's GST snapshot.
      // v0.7.0 (pre-approved change 1): the commission bases left the order and its items (they are private).
      items: [
        // M6.4 E3a (pre-approved, plan §6.2): + the size and pack snapshots.
        { productId: 'p1', nameSnapshot: 'Seed', sizeId: 'standard', sizeLabelSnapshot: 'Standard', unitPricePaiseSnapshot: 1010, packSize: 1, pricePaiseSnapshot: 1010, qty: 2, gstBp: 0, lineTotalPaise: 2020 },
        { productId: 'p2', nameSnapshot: 'Hoe', sizeId: 'standard', sizeLabelSnapshot: 'Standard', unitPricePaiseSnapshot: 25000, packSize: 1, pricePaiseSnapshot: 25000, qty: 1, gstBp: 0, lineTotalPaise: 25000 },
      ],
    });
    expect(bySeller.sellerB).toEqual({
      ...common,
      sellerId: 'sellerB',
      sponsorId: null,
      amountPaise: 3030,
      items: [{ productId: 'p1', nameSnapshot: 'Seed', sizeId: 'standard', sizeLabelSnapshot: 'Standard', unitPricePaiseSnapshot: 1010, packSize: 1, pricePaiseSnapshot: 1010, qty: 3, gstBp: 0, lineTotalPaise: 3030 }],
    });

    // No stock is deducted at checkout/init.
    // M6.4 E3a (pre-approved, plan §6.2): the stock of the standard offer (the asserted number is unchanged).
    expect((await db.collection('productListings').doc('p1_sellerA').get()).data()?.offers?.standard?.availablePacks).toBe(10);
  });

  it('a worded refusal inside the transaction still writes nothing (insufficient stock)', async () => {
    const res = await checkout('client_token', { addressId: 'addr1', items: [{ productId: 'p1', sellerId: 'sellerA', sizeId: 'standard', packSize: 1, qty: 11 }] });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'Insufficient stock for Seed. Available: 10, Requested: 11' });
    expect(await written()).toEqual({ purchases: 0, orders: 0 });
  });
});

describe('v0.5.3 fix 7 — Update now re-reads the caller inside the lease transaction', () => {
  const refresh = (token: string) =>
    refreshNow(new Request('http://localhost/api/admin/ranks/refresh', { method: 'POST', headers: { Authorization: `Bearer ${token}` } }));
  const leaseState = async () => (await db.collection('rankRefresh').doc('state').get()).data();

  it('a superadmin suspended before the lease is taken is refused, and no lease is taken', async () => {
    beforeNextTransaction(() => db.collection('users').doc('super1').update({ status: 'suspended' }));
    const res = await refresh('super_token');
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe('ACCOUNT_SUSPENDED');
    expect(await leaseState()).toBeUndefined();
  });

  it('a superadmin demoted before the lease is taken is refused (FORBIDDEN)', async () => {
    beforeNextTransaction(() => db.collection('users').doc('super1').update({ roles: ['admin'] }));
    const res = await refresh('super_token');
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe('FORBIDDEN');
    expect(await leaseState()).toBeUndefined();
  });

  it('an active superadmin still runs it', async () => {
    const res = await refresh('super_token');
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ users: expect.any(Number), changedStats: expect.any(Number), newUnlocks: 0 });
    expect((await leaseState())?.lastRunAt).toBeInstanceOf(Timestamp);
  });

  it('the automatic refresh (no caller, as /api/me/rank runs it) is unchanged', async () => {
    const out = await refreshRanks();
    expect(out.running).toBe(false);
  });
});

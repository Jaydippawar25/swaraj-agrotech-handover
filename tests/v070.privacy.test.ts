import { describe, it, expect, beforeAll, beforeEach, afterAll, afterEach, vi } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { assertFails, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { collection, doc, getDoc, getDocs, query, setDoc, updateDoc, where } from 'firebase/firestore';
import { Timestamp, type Firestore } from 'firebase-admin/firestore';

/**
 * v0.7.0 — base prices are private (SI-35), on the emulator (project
 * `demo-v070-privacy`):
 * - `firestore.rules` (unchanged): its catch-all denies every client read and
 *   write of `productCosts` and `orderCommissionBases`, for everyone, the
 *   superadmin included;
 * - a planted base price (₹1,234.57) travels the whole flow: the superadmin
 *   sets it, a seller offers the size, a buyer checks out and pays, the seller
 *   ships and the buyer confirms. No order, order item, commission, wallet
 *   entry, product, listing, cart, purchase or API response a buyer, seller or
 *   admin can get holds a base price or a commission base (a recursive scan
 *   for the keys and the planted values); only the two private collections do;
 * - `GET /api/admin/products/[id]/base-prices` answers the superadmin only.
 */

const PROJECT = 'demo-v070-privacy';

vi.mock('@/lib/firebase-admin', async () =>
  (await import('./helpers/emulator-admin')).emulatorAdmin('demo-v070-privacy', {
    super_token: 'super1',
    admin_token: 'admin1',
    seller_token: 'seller1',
    buyer_token: 'buyer1',
    suspended_super_token: 'super_suspended',
  })
);

import { db as mockedDb } from '@/lib/firebase-admin';
import { reseed } from './helpers/emulator-admin';
import { POST as createProduct } from '../app/api/admin/products/route';
import { PATCH as updateProduct } from '../app/api/admin/products/[id]/route';
import { GET as basePrices } from '../app/api/admin/products/[id]/base-prices/route';
import { PUT as putListing } from '../app/api/me/listings/[productId]/route';
import { POST as checkoutInit } from '../app/api/checkout/init/route';
import { POST as verify } from '../app/api/checkout/verify/route';
import { POST as updateDelivery } from '../app/api/orders/update-delivery/route';
import { GET as adminOrders } from '../app/api/admin/orders/route';

const db = mockedDb as unknown as Firestore;
let testEnv: RulesTestEnvironment;

/** The planted base price, and its line base at 18% GST (123457 × 0.82 = 101234.74, floored). */
const BASE = 123457;
const LINE_BASE = 101234;
const PLANTED_NUMBERS = [BASE, LINE_BASE];
// Whole numbers only: a planted value inside a longer run of digits (an id, Date.now()) is chance, not a leak.
const PLANTED_TEXT = [/(?<![\d.,])(123457|101234)(?![\d.,])/, /(?<![\d,])1,?234\.57(?!\d)/, /(?<![\d,])1,?012\.34(?!\d)/];
const FORBIDDEN_KEYS = new Set(['basePricePaise', 'basePricePaiseSnapshot', 'commissionBasePaise', 'lineBasePaise', 'productCosts', 'orderCommissionBases']);

/** Every path in `value` that names a base field or holds a planted value. */
function leaks(value: unknown, path = '$'): string[] {
  if (value === null || value === undefined) return [];
  if (typeof value === 'number') return PLANTED_NUMBERS.includes(value) ? [path] : [];
  if (typeof value === 'string') return PLANTED_TEXT.some((t) => t.test(value)) ? [path] : [];
  if (Array.isArray(value)) return value.flatMap((v, i) => leaks(v, `${path}[${i}]`));
  if (value instanceof Timestamp) return [];
  if (typeof value === 'object') {
    return Object.entries(value as Record<string, unknown>).flatMap(([k, v]) => [
      ...(FORBIDDEN_KEYS.has(k) ? [`${path}.${k}`] : []),
      ...leaks(v, `${path}.${k}`),
    ]);
  }
  return [];
}

beforeAll(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT,
    firestore: { rules: readFileSync(resolve(__dirname, '../firestore.rules'), 'utf8'), host: '127.0.0.1', port: 8080 },
  });
}, 30000);

afterAll(async () => {
  await testEnv.cleanup();
});

afterEach(() => {
  vi.restoreAllMocks();
});

const COLLECTIONS = [
  'users', 'settings', 'products', 'productListings', 'carts', 'purchases', 'orders', 'commissions', 'wallets', 'walletTransactions',
  'productCosts', 'orderCommissionBases', 'deliveryStats', 'memberActivity', 'sellerTotals', 'sellerYearTotals', 'chainSalesInputs',
];
const CREATED = Timestamp.fromMillis(Date.UTC(2026, 9, 1));

beforeEach(async () => {
  process.env.NEXT_PUBLIC_ENABLE_MOCK_PAYMENT = 'true';
  await reseed(db, COLLECTIONS, [
    ['users', 'super1', { uid: 'super1', roles: ['superadmin'], status: 'active', name: 'Boss', sponsorId: null }],
    ['users', 'super_suspended', { uid: 'super_suspended', roles: ['superadmin'], status: 'suspended', name: 'Sus', sponsorId: null }],
    ['users', 'admin1', { uid: 'admin1', roles: ['admin', 'client'], status: 'active', name: 'Ada', sponsorId: null }],
    ['users', 'seller1', { uid: 'seller1', roles: ['client'], status: 'active', name: 'Sam', sponsorId: 'admin1' }],
    ['users', 'buyer1', { uid: 'buyer1', roles: ['client'], status: 'active', name: 'Bea', sponsorId: null }],
    ['users/buyer1/addresses', 'addr1', {
      name: 'Bea', street: '1 Test Road', city: 'Pune', state: 'MH', postalCode: '411001', country: 'India',
      phone: '9999999999', isDefault: true, createdAt: CREATED, updatedAt: CREATED,
    }],
    ['settings', 'commission', {
      overallPercentage: 20,
      distributions: { length1: [100], length2: [60, 40], length3: [50, 30, 20], length4: [40, 30, 20, 10], length5: [40, 25, 15, 12, 8] },
    }],
  ]);
}, 30000);

const call = async (
  handler: (req: Request, ctx: { params: Promise<Record<string, string>> }) => Promise<Response>,
  method: string,
  token: string | null,
  body?: unknown,
  params: Record<string, string> = {},
  url = 'http://localhost/api'
) => {
  const res = await handler(
    new Request(url, {
      method,
      headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), 'Content-Type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
    { params: Promise.resolve(params) }
  );
  return { status: res.status, headers: res.headers, body: (await res.json()) as Record<string, unknown> };
};

type AnyHandler = (req: Request, ctx: { params: Promise<Record<string, string>> }) => Promise<Response>;
const h = (fn: unknown) => fn as AnyHandler;

describe('the scanner finds a plant (a positive control)', () => {
  it('flags the keys and the planted values, wherever they sit', () => {
    expect(leaks({ a: [{ b: { basePricePaise: 1 } }] })).toEqual(['$.a[0].b.basePricePaise']);
    expect(leaks({ items: [{ commissionBasePaise: 5 }] })).toEqual(['$.items[0].commissionBasePaise']);
    expect(leaks({ x: [7, BASE] })).toEqual(['$.x[1]']);
    expect(leaks({ label: 'Base ₹1,234.57' })).toEqual(['$.label']);
    expect(leaks({ a: 'base 123457', b: '1012.34', c: 'id_1793171234570' })).toEqual(['$.a', '$.b']);
    expect(leaks({ fine: 1, also: 'ok', at: CREATED })).toEqual([]);
  });
});

describe('the planted base price never reaches a buyer, a seller or an admin', () => {
  it('through the whole flow, only productCosts and orderCommissionBases hold it', async () => {
    const responses: Array<[string, Record<string, unknown>]> = [];
    const keep = (label: string, r: { status: number; body: Record<string, unknown> }) => {
      responses.push([label, r.body]);
      return r;
    };

    // The superadmin creates the product with its base price.
    const created = keep('product POST', await call(h(createProduct), 'POST', 'super_token', {
      name: 'Neem oil', category: 'Oils', imageUrl: '', active: true, gstBp: 1800,
      sizes: [{ amount: 100, unit: 'ml', pricePaise: 200000, basePricePaise: BASE }],
    }));
    expect(created.status).toBe(200);
    const productId = created.body.id as string;
    const sizeId = ((await db.collection('products').doc(productId).get()).data()!.sizes as Array<{ id: string }>)[0].id;

    // An admin edits it (the base is kept, never sent or returned).
    expect(keep('product PATCH (admin)', await call(h(updateProduct), 'PATCH', 'admin_token', { name: 'Neem oil (new)' }, { id: productId })).status).toBe(200);
    expect(keep('base-prices (admin)', await call(h(basePrices), 'GET', 'admin_token', undefined, { id: productId })).status).toBe(403);
    expect(keep('base-prices (seller)', await call(h(basePrices), 'GET', 'seller_token', undefined, { id: productId })).status).toBe(403);

    // The seller offers the size; the buyer's cart holds it.
    expect(keep('listing PUT', await call(h(putListing), 'PUT', 'seller_token', { offers: [{ sizeId, packSize: 1, availablePacks: 10, active: true }] }, { productId })).status).toBe(200);
    await db.collection('carts').doc('buyer1').set({
      buyerId: 'buyer1', updatedAt: CREATED,
      items: [{ productId, sellerId: 'seller1', sellerName: 'Sam', sponsorId: 'admin1', sizeId, sizeLabel: '100 ml', packSize: 1, qty: 1, pricePaiseSnapshot: 200000 }],
    });

    // Checkout, payment, shipping and confirmation.
    const init = keep('checkout init', await call(h(checkoutInit), 'POST', 'buyer_token', {
      addressId: 'addr1', items: [{ productId, sellerId: 'seller1', sizeId, packSize: 1, qty: 1 }],
    }));
    expect(init.status).toBe(200);
    expect(keep('checkout verify', await call(h(verify), 'POST', 'buyer_token', {
      purchaseId: init.body.purchaseId, razorpayOrderId: init.body.razorpayOrderId, razorpayPaymentId: 'pay_1', razorpaySignature: 'mock_signature',
    })).status).toBe(200);
    const orderId = (await db.collection('orders').get()).docs[0].id;
    expect(keep('ship (seller)', await call(h(updateDelivery), 'POST', 'seller_token', { orderId, deliveryStatus: 'shipped' })).status).toBe(200);
    expect(keep('confirm (buyer)', await call(h(updateDelivery), 'POST', 'buyer_token', { orderId, deliveryStatus: 'delivered' })).status).toBe(200);

    // The admin's order screens.
    expect(keep('admin orders (one)', await call(h(adminOrders), 'GET', 'admin_token', undefined, {}, `http://localhost/api/admin/orders?orderId=${orderId}`)).status).toBe(200);
    expect(keep('admin orders (list)', await call(h(adminOrders), 'GET', 'admin_token', undefined, {}, 'http://localhost/api/admin/orders')).status).toBe(200);

    // The commission was paid on the planted base: 101234 × 20% = 20246, split 60/40.
    const commissions = (await db.collection('commissions').get()).docs.map((d) => d.data());
    expect(commissions.reduce((n, c) => n + (c.amountPaise as number), 0)).toBe(20246);
    expect(commissions.every((c) => c.status === 'available')).toBe(true);

    // Every document a buyer, seller or admin can read, and every response.
    const readable: Array<[string, unknown]> = [];
    for (const name of ['products', 'productListings', 'carts', 'purchases', 'orders', 'commissions', 'wallets', 'walletTransactions', 'settings']) {
      for (const d of (await db.collection(name).get()).docs) readable.push([`${name}/${d.id}`, d.data()]);
    }
    expect(readable.length).toBeGreaterThan(8);
    const found = [...readable, ...responses].flatMap(([label, data]) => leaks(data).map((p) => `${label} ${p}`));
    expect(found).toEqual([]);

    // The private collections hold it (the plant reached them).
    expect((await db.collection('productCosts').doc(productId).get()).data()?.sizes).toEqual({ [sizeId]: BASE });
    const record = (await db.collection('orderCommissionBases').doc(orderId).get()).data();
    expect(record?.commissionBasePaise).toBe(LINE_BASE);
    expect(record?.lines[0].basePricePaiseSnapshot).toBe(BASE);
  }, 60000);
});

describe('GET /api/admin/products/[id]/base-prices', () => {
  beforeEach(async () => {
    await reseed(db, ['products', 'productCosts'], [
      ['products', 'p1', { name: 'Neem', active: true, gstBp: 0, sizes: [{ id: 'sz_a', amount: 1, unit: 'l', label: '1 l', pricePaise: 200000, ready: true }] }],
      ['productCosts', 'p1', { sizes: { sz_a: BASE, sz_removed: 5 } }],
    ]);
  }, 30000);

  it('the superadmin gets the current sizes\' base prices, never cached', async () => {
    const r = await call(h(basePrices), 'GET', 'super_token', undefined, { id: 'p1' });
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ sizes: { sz_a: BASE } });
    expect(r.headers.get('Cache-Control')).toBe('private, no-store');
  }, 30000);

  it('an admin 403, a client 403, a suspended superadmin 403, no token 401; nothing leaks in the refusals', async () => {
    const admin = await call(h(basePrices), 'GET', 'admin_token', undefined, { id: 'p1' });
    const client = await call(h(basePrices), 'GET', 'buyer_token', undefined, { id: 'p1' });
    const suspended = await call(h(basePrices), 'GET', 'suspended_super_token', undefined, { id: 'p1' });
    const none = await call(h(basePrices), 'GET', null, undefined, { id: 'p1' });
    expect([admin.status, client.status, suspended.status, none.status]).toEqual([403, 403, 403, 401]);
    expect(suspended.body.code).toBe('ACCOUNT_SUSPENDED');
    for (const r of [admin, client, suspended, none]) {
      expect(leaks(r.body)).toEqual([]);
      expect(r.headers.get('Cache-Control')).toBe('private, no-store');
    }
  }, 30000);

  it('an unknown product 404; a bad id 400', async () => {
    expect((await call(h(basePrices), 'GET', 'super_token', undefined, { id: 'nope' })).status).toBe(404);
    expect((await call(h(basePrices), 'GET', 'super_token', undefined, { id: 'a/b' })).status).toBe(400);
  }, 30000);
});

describe('firestore.rules: productCosts and orderCommissionBases are server-only (catch-all deny, no rules change)', () => {
  beforeEach(async () => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      const f = context.firestore();
      await setDoc(doc(f, 'users', 'super1'), { uid: 'super1', roles: ['superadmin'], status: 'active' });
      await setDoc(doc(f, 'users', 'admin1'), { uid: 'admin1', roles: ['admin', 'client'], status: 'active' });
      await setDoc(doc(f, 'users', 'buyer1'), { uid: 'buyer1', roles: ['client'], status: 'active' });
      await setDoc(doc(f, 'users', 'seller1'), { uid: 'seller1', roles: ['client'], status: 'active' });
      await setDoc(doc(f, 'productCosts', 'p1'), { sizes: { sz_a: BASE } });
      await setDoc(doc(f, 'orderCommissionBases', 'o1'), { orderId: 'o1', purchaseId: 'pur1', commissionBasePaise: LINE_BASE, lines: [] });
    });
  });

  it.each(['super1', 'admin1', 'buyer1', 'seller1'])('%s can\'t get, list, create or update either', async (uid) => {
    const f = testEnv.authenticatedContext(uid).firestore();
    await assertFails(getDoc(doc(f, 'productCosts', 'p1')));
    await assertFails(getDocs(collection(f, 'productCosts')));
    await assertFails(getDoc(doc(f, 'orderCommissionBases', 'o1')));
    await assertFails(getDocs(collection(f, 'orderCommissionBases')));
    await assertFails(getDocs(query(collection(f, 'orderCommissionBases'), where('orderId', '==', 'o1'))));
    await assertFails(setDoc(doc(f, 'productCosts', 'p2'), { sizes: { sz_a: 1 } }));
    await assertFails(updateDoc(doc(f, 'productCosts', 'p1'), { sizes: { sz_a: 1 } }));
    await assertFails(setDoc(doc(f, 'orderCommissionBases', 'o2'), { orderId: 'o2', commissionBasePaise: 1 }));
  });

  it('a signed-out reader can\'t either', async () => {
    const f = testEnv.unauthenticatedContext().firestore();
    await assertFails(getDoc(doc(f, 'productCosts', 'p1')));
    await assertFails(getDoc(doc(f, 'orderCommissionBases', 'o1')));
  });
});

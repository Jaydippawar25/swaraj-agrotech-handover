import { describe, it, expect, beforeAll, beforeEach, afterAll, afterEach, vi } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, getDoc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { Timestamp, type Firestore } from 'firebase-admin/firestore';

/**
 * M6.4 E3a — a seller's offers (plan §2.3, SI-30; X7), on the emulator
 * (project `demo-m64-listings`), with the real `PUT` and `PATCH
 * /api/me/listings/[productId]`:
 * - offers only for the product's sizes, one per size, a pack of 1–100, stock
 *   in packs; a price is never accepted; the whole listing is written with the
 *   seller's name and sponsor from their profile;
 * - pause and resume; an inactive product can't be listed or resumed;
 * - the caller is re-read first in the transaction (SI-7), then the product,
 *   then the listing; no token 401, an admin without client 403, a suspended
 *   client 403, a malformed body 400 before any read;
 * - `firestore.rules`: no client-SDK listing write; reads unchanged.
 */

const PROJECT = 'demo-m64-listings';

vi.mock('@/lib/firebase-admin', async () =>
  (await import('./helpers/emulator-admin')).emulatorAdmin('demo-m64-listings', {
    seller_token: 'seller1',
    suspended_token: 'sus1',
    super_token: 'super1',
  })
);

import { db as mockedDb } from '@/lib/firebase-admin';
import { reseed } from './helpers/emulator-admin';
import { PATCH, PUT } from '../app/api/me/listings/[productId]/route';

const db = mockedDb as unknown as Firestore;
const CREATED = Timestamp.fromMillis(Date.UTC(2026, 8, 1));
let testEnv: RulesTestEnvironment;

const SIZES = [
  { id: 'sz_ml100aa', amount: 100, unit: 'ml', label: '100 ml', pricePaise: 4500 },
  { id: 'sz_l1aaaaa', amount: 1, unit: 'l', label: '1 l', pricePaise: 39900 },
];

beforeAll(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT,
    firestore: { rules: readFileSync(resolve(__dirname, '../firestore.rules'), 'utf8'), host: '127.0.0.1', port: 8080 },
  });
}, 30000);

beforeEach(async () => {
  await reseed(db, ['users', 'products', 'productListings'], [
    ['users', 'seller1', { uid: 'seller1', roles: ['client'], status: 'active', name: 'Sam Seller', sponsorId: 'up1' }],
    ['users', 'sus1', { uid: 'sus1', roles: ['client'], status: 'suspended', name: 'Sus', sponsorId: null }],
    ['users', 'super1', { uid: 'super1', roles: ['superadmin'], status: 'active', name: 'Boss' }],
    ['products', 'neem', { name: 'Neem oil', active: true, gstBp: 1800, sizes: SIZES, fromPricePaise: 4500 }],
    ['products', 'old', { name: 'Old', active: false, gstBp: 0, sizes: SIZES, fromPricePaise: 4500 }],
  ]);
}, 30000);

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  await testEnv.cleanup();
});

const call = (method: 'PUT' | 'PATCH', body: unknown, token: string | null = 'seller_token', productId = 'neem') => {
  const req = new Request(`http://localhost/api/me/listings/${productId}`, {
    method,
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), 'Content-Type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
  return (method === 'PUT' ? PUT : PATCH)(req, { params: Promise.resolve({ productId }) });
};

const offer = (sizeId: string, packSize: number, availablePacks: number, active = true) => ({ sizeId, packSize, availablePacks, active });
const listing = async (id = 'neem_seller1') => (await db.collection('productListings').doc(id).get()).data();

describe('PUT: the seller\'s offers', () => {
  it('writes the whole listing: one offer per size, the seller\'s name and sponsor, active', async () => {
    const res = await call('PUT', { offers: [offer('sz_ml100aa', 6, 10), offer('sz_l1aaaaa', 1, 4, false)] });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ id: 'neem_seller1' });
    expect(await listing()).toEqual({
      productId: 'neem',
      sellerId: 'seller1',
      sellerName: 'Sam Seller',
      sponsorId: 'up1',
      active: true,
      offers: {
        sz_ml100aa: { packSize: 6, availablePacks: 10, active: true },
        sz_l1aaaaa: { packSize: 1, availablePacks: 4, active: false },
      },
      createdAt: expect.any(Timestamp),
      updatedAt: expect.any(Timestamp),
    });
  }, 30000);

  it('a second PUT replaces the offers, keeps createdAt and the listing\'s paused state, and drops a legacy availableQty', async () => {
    await db.collection('productListings').doc('neem_seller1').set({
      productId: 'neem', sellerId: 'seller1', sellerName: 'Old name', sponsorId: null, active: false, availableQty: 7,
      createdAt: CREATED, updatedAt: CREATED,
    });
    expect((await call('PUT', { offers: [offer('sz_ml100aa', 12, 3)] })).status).toBe(200);
    const l = await listing();
    expect(l).not.toHaveProperty('availableQty');
    expect(l?.active).toBe(false);
    expect(l?.offers).toEqual({ sz_ml100aa: { packSize: 12, availablePacks: 3, active: true } });
    expect((l?.createdAt as Timestamp).toMillis()).toBe(CREATED.toMillis());
    expect(l?.sellerName).toBe('Sam Seller');
  }, 30000);

  it.each([
    ['a price', { offers: [{ ...offer('sz_ml100aa', 6, 10), pricePaise: 1 }] }],
    ['a pack of 0', { offers: [offer('sz_ml100aa', 0, 10)] }],
    ['a pack of 101', { offers: [offer('sz_ml100aa', 101, 10)] }],
    ['two offers for one size', { offers: [offer('sz_ml100aa', 6, 10), offer('sz_ml100aa', 12, 1)] }],
    ['no offers', { offers: [] }],
    ['an extra top-level key', { offers: [offer('sz_ml100aa', 6, 10)], sellerName: 'Me' }],
  ])('%s → 400 before any read, nothing written', async (_label, body) => {
    const collection = vi.spyOn(db, 'collection');
    const res = await call('PUT', body);
    expect(res.status).toBe(400);
    expect(collection).not.toHaveBeenCalled();
    collection.mockRestore();
    expect(await listing()).toBeUndefined();
  }, 30000);

  it('a size the product doesn\'t have → 400 UNKNOWN_SIZE, nothing written', async () => {
    const res = await call('PUT', { offers: [offer('sz_ml100aa', 6, 10), offer('standard', 1, 5)] });
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe('UNKNOWN_SIZE');
    expect(await listing()).toBeUndefined();
  }, 30000);

  it('an inactive product → 400 PRODUCT_INACTIVE; an unknown one → 404', async () => {
    const inactive = await call('PUT', { offers: [offer('sz_ml100aa', 6, 10)] }, 'seller_token', 'old');
    expect(inactive.status).toBe(400);
    expect((await inactive.json()).code).toBe('PRODUCT_INACTIVE');
    expect((await call('PUT', { offers: [offer('sz_ml100aa', 6, 10)] }, 'seller_token', 'nope')).status).toBe(404);
    expect(await listing('old_seller1')).toBeUndefined();
  }, 30000);

  it('no token 401; a superadmin (no client role) 403; a suspended client 403', async () => {
    const body = { offers: [offer('sz_ml100aa', 6, 10)] };
    expect((await call('PUT', body, null)).status).toBe(401);
    expect((await call('PUT', body, 'super_token')).status).toBe(403);
    const sus = await call('PUT', body, 'suspended_token');
    expect(sus.status).toBe(403);
    expect((await sus.json()).code).toBe('ACCOUNT_SUSPENDED');
    expect((await db.collection('productListings').get()).size).toBe(0);
  }, 30000);

  it('SI-7 and plan §2.6: caller, product, listing, then the one write', async () => {
    const original = db.runTransaction.bind(db);
    const calls: string[] = [];
    vi.spyOn(db, 'runTransaction').mockImplementation((async (fn: (t: FirebaseFirestore.Transaction) => Promise<unknown>) =>
      original(async (t) =>
        fn({
          get: (ref: FirebaseFirestore.DocumentReference) => {
            calls.push(`get:${ref.path}`);
            return t.get(ref);
          },
          set: (ref: FirebaseFirestore.DocumentReference, data: FirebaseFirestore.DocumentData) => {
            calls.push(`set:${ref.path}`);
            return t.set(ref, data);
          },
          update: (ref: FirebaseFirestore.DocumentReference, data: FirebaseFirestore.UpdateData<FirebaseFirestore.DocumentData>) => {
            calls.push(`update:${ref.path}`);
            return t.update(ref, data);
          },
        } as unknown as FirebaseFirestore.Transaction)
      )) as unknown as typeof db.runTransaction);
    expect((await call('PUT', { offers: [offer('sz_ml100aa', 6, 10)] })).status).toBe(200);
    expect(calls).toEqual(['get:users/seller1', 'get:products/neem', 'get:productListings/neem_seller1', 'set:productListings/neem_seller1']);
    calls.length = 0;
    expect((await call('PATCH', { active: false })).status).toBe(200);
    expect(calls).toEqual(['get:users/seller1', 'get:products/neem', 'get:productListings/neem_seller1', 'update:productListings/neem_seller1']);
  }, 30000);
});

describe('PATCH: pause and resume', () => {
  beforeEach(async () => {
    await call('PUT', { offers: [offer('sz_ml100aa', 6, 10)] });
  }, 30000);

  it('pauses and resumes, changing nothing else', async () => {
    const before = await listing();
    expect((await call('PATCH', { active: false })).status).toBe(200);
    expect(await listing()).toEqual({ ...before, active: false, updatedAt: expect.any(Timestamp) });
    expect((await call('PATCH', { active: true })).status).toBe(200);
    expect((await listing())?.active).toBe(true);
  }, 30000);

  it('a body other than { active: boolean } → 400; no listing → 404', async () => {
    expect((await call('PATCH', { active: 'no' })).status).toBe(400);
    expect((await call('PATCH', { active: false, offers: [] })).status).toBe(400);
    await db.collection('products').doc('other').set({ name: 'Other', active: true, gstBp: 0, sizes: SIZES });
    const missing = await call('PATCH', { active: false }, 'seller_token', 'other');
    expect(missing.status).toBe(404);
    expect((await missing.json()).code).toBe('LISTING_NOT_FOUND');
  }, 30000);

  it('a paused listing of a product that was deactivated can\'t be resumed; it can still be paused', async () => {
    await db.collection('products').doc('neem').update({ active: false });
    expect((await call('PATCH', { active: false })).status).toBe(200);
    const resume = await call('PATCH', { active: true });
    expect(resume.status).toBe(400);
    expect((await resume.json()).code).toBe('PRODUCT_INACTIVE');
    expect((await listing())?.active).toBe(false);
  }, 30000);
});

describe('firestore.rules: no client-SDK listing write (X7); reads unchanged', () => {
  beforeEach(async () => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      const f = context.firestore();
      await setDoc(doc(f, 'users', 'seller1'), { uid: 'seller1', roles: ['client'], status: 'active', name: 'Sam Seller', sponsorId: 'up1' });
      await setDoc(doc(f, 'products', 'neem'), { name: 'Neem oil', active: true });
      await setDoc(doc(f, 'productListings', 'neem_seller1'), {
        productId: 'neem', sellerId: 'seller1', sellerName: 'Sam Seller', sponsorId: 'up1', active: true,
        offers: { sz_ml100aa: { packSize: 6, availablePacks: 10, active: true } },
      });
    });
  });

  it('the seller can read their listing but not create, update or re-price it', async () => {
    const f = testEnv.authenticatedContext('seller1').firestore();
    await assertSucceeds(getDoc(doc(f, 'productListings', 'neem_seller1')));
    await assertFails(updateDoc(doc(f, 'productListings', 'neem_seller1'), { active: false, updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(f, 'productListings', 'neem_seller1'), { 'offers.sz_ml100aa.availablePacks': 999, updatedAt: serverTimestamp() }));
    await assertFails(setDoc(doc(f, 'productListings', 'neem2_seller1'), {
      productId: 'neem2', sellerId: 'seller1', sellerName: 'Sam Seller', sponsorId: 'up1', active: true, availableQty: 5,
      createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
    }));
  });
});

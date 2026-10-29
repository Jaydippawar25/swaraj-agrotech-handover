import { describe, it, expect, beforeAll, beforeEach, afterAll, afterEach, vi } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, getDoc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { Timestamp, type Firestore } from 'firebase-admin/firestore';

/**
 * M6.4 E2 — products are written by the server only (plan §2.2; X3).
 *
 * On the emulator (project `demo-m64-products`), with the real routes
 * `POST /api/admin/products` and `PATCH /api/admin/products/[id]`:
 * - every field is validated (SI-13, SI-29) and a malformed body is 400
 *   before any read; `createdBy`/`createdAt` are set once and never change;
 * - the caller is re-read inside the transaction as its first read (SI-7):
 *   a suspension landing between the pre-check and the write stops it;
 * - no token 401, a client 403, a suspended admin 403, an unknown product 404;
 * - `firestore.rules`: no client, admin or superadmin can write a product with
 *   the client SDK; reads are unchanged.
 */

const PROJECT = 'demo-m64-products';

vi.mock('@/lib/firebase-admin', async () =>
  (await import('./helpers/emulator-admin')).emulatorAdmin('demo-m64-products', {
    super_token: 'super1',
    admin_token: 'admin1',
    client_token: 'cli',
    suspended_token: 'admin_suspended',
  })
);

import { db as mockedDb } from '@/lib/firebase-admin';
import { reseed } from './helpers/emulator-admin';
import { POST } from '../app/api/admin/products/route';
import { PATCH } from '../app/api/admin/products/[id]/route';

const db = mockedDb as unknown as Firestore;
const CREATED_AT = Timestamp.fromMillis(Date.UTC(2026, 8, 1));
let testEnv: RulesTestEnvironment;

// M6.4 E3a: a product has sizes (no pricePaise); the server gives each its id.
const VALID = { name: 'Neem oil', category: 'Oils', imageUrl: '', active: true, gstBp: 1800, sizes: [{ amount: 1, unit: 'l', pricePaise: 100000 }] };
// v0.7.0 (pre-approved change 2): a stored size has `ready`; without a base price, false.
const STORED_SIZE = { id: expect.stringMatching(/^sz_[0-9a-z]{8}$/), amount: 1, unit: 'l', label: '1 l', pricePaise: 100000, ready: false };

beforeAll(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT,
    firestore: { rules: readFileSync(resolve(__dirname, '../firestore.rules'), 'utf8'), host: '127.0.0.1', port: 8080 },
  });
}, 30000);

beforeEach(async () => {
  await reseed(db, ['users', 'products'], [
    ['users', 'super1', { uid: 'super1', roles: ['superadmin'], status: 'active', name: 'Boss' }],
    ['users', 'admin1', { uid: 'admin1', roles: ['admin', 'client'], status: 'active', name: 'Ada' }],
    ['users', 'admin_suspended', { uid: 'admin_suspended', roles: ['admin', 'client'], status: 'suspended', name: 'Sus' }],
    ['users', 'cli', { uid: 'cli', roles: ['client'], status: 'active', name: 'Cleo' }],
    ['products', 'p1', {
      name: 'Seed', category: 'Seeds', imageUrl: '', active: true, pricePaise: 1010, gstBp: 0,
      sizes: [{ id: 'standard', amount: null, unit: null, label: 'Standard', pricePaise: 1010 }], fromPricePaise: 1010,
      createdBy: 'super1', createdAt: CREATED_AT, updatedAt: CREATED_AT,
    }],
  ]);
}, 30000);

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  await testEnv.cleanup();
});

const send = (handler: 'POST' | 'PATCH', body: unknown, token: string | null = 'super_token', id = 'p1') => {
  const req = new Request('http://localhost/api/admin/products', {
    method: handler,
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), 'Content-Type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
  return handler === 'POST' ? POST(req) : PATCH(req, { params: Promise.resolve({ id }) });
};

const product = async (id: string) => (await db.collection('products').doc(id).get()).data();
const allProducts = async () => Object.fromEntries((await db.collection('products').get()).docs.map((d) => [d.id, d.data()]));

describe('POST /api/admin/products', () => {
  it('creates the product with the server\'s createdBy, createdAt, updatedAt and updatedBy', async () => {
    const res = await send('POST', { ...VALID, name: '  Neem oil  ' });
    expect(res.status).toBe(200);
    const { id } = await res.json();
    const stored = await product(id);
    expect(stored).toEqual({
      ...VALID,
      sizes: [STORED_SIZE],
      fromPricePaise: 100000,
      createdBy: 'super1',
      updatedBy: 'super1',
      createdAt: expect.any(Timestamp),
      updatedAt: expect.any(Timestamp),
    });
  }, 30000);

  it('an Admin + client can create too', async () => {
    const res = await send('POST', VALID, 'admin_token');
    expect(res.status).toBe(200);
    expect((await product((await res.json()).id))?.createdBy).toBe('admin1');
  }, 30000);

  it.each([
    ['a float GST rate', { ...VALID, gstBp: 12.5 }, 'gstBp'],
    ['a GST rate above 100%', { ...VALID, gstBp: 10001 }, 'gstBp'],
    ['no GST rate', { name: 'A', category: 'B', imageUrl: '', active: true, sizes: VALID.sizes }, 'gstBp'],
    ['a float size price', { ...VALID, sizes: [{ amount: 1, unit: 'l', pricePaise: 10.5 }] }, 'sizes'],
    ['a pricePaise (no longer accepted)', { ...VALID, pricePaise: 100000 }, null],
    ['a size id chosen by the client', { ...VALID, sizes: [{ id: 'sz_mine0000', amount: 1, unit: 'l', pricePaise: 100 }] }, 'sizes'],
    ['an empty name', { ...VALID, name: ' ' }, 'name'],
    ['createdBy from the body', { ...VALID, createdBy: 'someone' }, null],
    ['createdAt from the body', { ...VALID, createdAt: 1 }, null],
  ])('%s → 400 INVALID_PRODUCT, before any read, nothing written', async (_label, body, field) => {
    const before = await allProducts();
    const collection = vi.spyOn(db, 'collection');
    const res = await send('POST', body);
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ code: 'INVALID_PRODUCT', field });
    expect(collection).not.toHaveBeenCalled();
    collection.mockRestore();
    expect(await allProducts()).toEqual(before);
  }, 30000);

  it('malformed JSON or a non-object body → 400 "Invalid request", before any read', async () => {
    const collection = vi.spyOn(db, 'collection');
    for (const body of ['{not json', '[]', 'null', '"x"']) {
      const res = await send('POST', body);
      expect(res.status).toBe(400);
      expect((await res.json()).error).toBe('Invalid request');
    }
    expect(collection).not.toHaveBeenCalled();
  }, 30000);

  it('no token 401, a client 403, a suspended admin 403; nothing written', async () => {
    const before = await allProducts();
    expect((await send('POST', VALID, null)).status).toBe(401);
    expect((await send('POST', VALID, 'bad_token')).status).toBe(401);
    expect((await send('POST', VALID, 'client_token')).status).toBe(403);
    const suspended = await send('POST', VALID, 'suspended_token');
    expect(suspended.status).toBe(403);
    expect((await suspended.json()).code).toBe('ACCOUNT_SUSPENDED');
    expect(await allProducts()).toEqual(before);
  }, 30000);
});

describe('PATCH /api/admin/products/[id]', () => {
  it('updates the fields sent; createdBy and createdAt stay as they were', async () => {
    const res = await send('PATCH', { gstBp: 1800, name: 'Seed (new)' }, 'admin_token');
    expect(res.status).toBe(200);
    const stored = await product('p1');
    expect(stored).toMatchObject({ gstBp: 1800, name: 'Seed (new)', pricePaise: 1010, fromPricePaise: 1010, createdBy: 'super1', updatedBy: 'admin1' });
    expect((stored?.createdAt as Timestamp).toMillis()).toBe(CREATED_AT.toMillis());
    expect((stored?.updatedAt as Timestamp).toMillis()).toBeGreaterThan(CREATED_AT.toMillis());
  }, 30000);

  it('sizes: a kept id stays, a new size gets an id, fromPricePaise is derived and the legacy pricePaise removed', async () => {
    const res = await send('PATCH', { sizes: [{ id: 'standard', amount: null, unit: null, pricePaise: 1200 }, { amount: 100, unit: 'ml', pricePaise: 450 }] });
    expect(res.status).toBe(200);
    const stored = await product('p1');
    // v0.7.0 (pre-approved change 2): each stored size has `ready` (no base price here, so false).
    expect(stored?.sizes).toEqual([
      { id: 'standard', amount: null, unit: null, label: 'Standard', pricePaise: 1200, ready: false },
      { id: expect.stringMatching(/^sz_[0-9a-z]{8}$/), amount: 100, unit: 'ml', label: '100 ml', pricePaise: 450, ready: false },
    ]);
    expect(stored?.fromPricePaise).toBe(450);
    expect(stored).not.toHaveProperty('pricePaise');
  }, 30000);

  it('sizes: an id that isn\'t one of the product\'s → 400 on the sizes field, nothing changed', async () => {
    const before = await product('p1');
    const res = await send('PATCH', { sizes: [{ id: 'sz_invented', amount: 1, unit: 'l', pricePaise: 100 }] });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ code: 'INVALID_PRODUCT', field: 'sizes' });
    expect(await product('p1')).toEqual(before);
  }, 30000);

  it('pausing a product sends only active', async () => {
    expect((await send('PATCH', { active: false })).status).toBe(200);
    expect((await product('p1'))?.active).toBe(false);
  }, 30000);

  it.each([
    ['createdBy', { createdBy: 'me' }],
    ['createdAt', { createdAt: 0 }],
    ['an invalid GST rate', { gstBp: -5 }],
    ['an empty body', {}],
  ])('%s → 400, nothing changed', async (_label, body) => {
    const before = await product('p1');
    const res = await send('PATCH', body);
    expect(res.status).toBe(400);
    expect(await product('p1')).toEqual(before);
  }, 30000);

  it('an unknown product → 404, nothing written', async () => {
    const res = await send('PATCH', { active: false }, 'super_token', 'nope');
    expect(res.status).toBe(404);
    expect((await db.collection('products').doc('nope').get()).exists).toBe(false);
  }, 30000);

  it('an id with a "/" → 400', async () => {
    expect((await send('PATCH', { active: false }, 'super_token', 'a/b')).status).toBe(400);
  }, 30000);

  it('SI-7: the caller is the first read in the transaction, then the product, then the one write', async () => {
    const original = db.runTransaction.bind(db);
    const calls: string[] = [];
    vi.spyOn(db, 'runTransaction').mockImplementation((async (fn: (t: FirebaseFirestore.Transaction) => Promise<unknown>) =>
      original(async (t) => {
        const proxy = {
          get: (ref: FirebaseFirestore.DocumentReference) => {
            calls.push(`get:${ref.path}`);
            return t.get(ref);
          },
          update: (ref: FirebaseFirestore.DocumentReference, data: FirebaseFirestore.UpdateData<FirebaseFirestore.DocumentData>) => {
            calls.push(`update:${ref.path}`);
            return t.update(ref, data);
          },
          set: (ref: FirebaseFirestore.DocumentReference, data: FirebaseFirestore.DocumentData) => {
            calls.push(`set:${ref.path}`);
            return t.set(ref, data);
          },
        } as unknown as FirebaseFirestore.Transaction;
        return fn(proxy);
      })) as unknown as typeof db.runTransaction);

    expect((await send('PATCH', { active: false }, 'admin_token')).status).toBe(200);
    expect(calls).toEqual(['get:users/admin1', 'get:products/p1', 'update:products/p1']);

    calls.length = 0;
    const res = await send('POST', VALID, 'admin_token');
    expect(res.status).toBe(200);
    expect(calls).toEqual(['get:users/admin1', `set:products/${(await res.json()).id}`]);
  }, 30000);

  it('SI-7: a suspension landing after the pre-check stops the write', async () => {
    const original = db.runTransaction.bind(db);
    vi.spyOn(db, 'runTransaction').mockImplementation((async (fn: (t: FirebaseFirestore.Transaction) => Promise<unknown>) => {
      await db.collection('users').doc('admin1').update({ status: 'suspended' });
      return original(fn);
    }) as unknown as typeof db.runTransaction);
    const before = await product('p1');
    const res = await send('PATCH', { gstBp: 500 }, 'admin_token');
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe('ACCOUNT_SUSPENDED');
    expect(await product('p1')).toEqual(before);
  }, 30000);
});

describe('firestore.rules: no client-SDK product write (X3); reads unchanged', () => {
  beforeEach(async () => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      const f = context.firestore();
      await setDoc(doc(f, 'users', 'super1'), { uid: 'super1', roles: ['superadmin'], status: 'active' });
      await setDoc(doc(f, 'users', 'admin1'), { uid: 'admin1', roles: ['admin', 'client'], status: 'active' });
      await setDoc(doc(f, 'users', 'cli'), { uid: 'cli', roles: ['client'], status: 'active' });
      await setDoc(doc(f, 'products', 'p1'), { name: 'Seed', category: 'Seeds', imageUrl: '', active: true, pricePaise: 1010, gstBp: 0, createdBy: 'super1' });
    });
  });

  it.each(['super1', 'admin1', 'cli'])('%s can read a product but not create or update one', async (uid) => {
    const f = testEnv.authenticatedContext(uid).firestore();
    await assertSucceeds(getDoc(doc(f, 'products', 'p1')));
    await assertFails(setDoc(doc(f, 'products', 'p2'), {
      ...VALID, createdBy: uid, createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
    }));
    await assertFails(updateDoc(doc(f, 'products', 'p1'), { gstBp: 1800, updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(f, 'products', 'p1'), { active: false, updatedAt: serverTimestamp() }));
  });

  it('a signed-out reader is refused (unchanged)', async () => {
    await assertFails(getDoc(doc(testEnv.unauthenticatedContext().firestore(), 'products', 'p1')));
  });
});

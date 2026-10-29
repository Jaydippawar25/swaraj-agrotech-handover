import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { Timestamp, type Firestore } from 'firebase-admin/firestore';

/**
 * v0.7.0 — base prices through the product routes (owner approval
 * 2026-10-28; SI-35), on the emulator (project `demo-v070-products`), with the
 * real `POST /api/admin/products` and `PATCH /api/admin/products/[id]`:
 * - the superadmin sets and changes base prices; they go only into
 *   `productCosts/{id}`, written in the same transaction, and each size's
 *   `ready` follows;
 * - an admin sending a base price is refused (403 "Only the superadmin can set
 *   base prices."), also when a superadmin is demoted after the pre-check
 *   (SI-7); nothing is written;
 * - a base above the selling price, or outside ₹0.01–₹1,00,000, is 400;
 * - an admin may still edit sizes: a kept size keeps its base, a removed size
 *   loses it, and a selling price below the base is 400 "This price is below
 *   the size's base price. Ask the superadmin.";
 * - the reads: the caller, the product, then productCosts, before any write.
 */

vi.mock('@/lib/firebase-admin', async () =>
  (await import('./helpers/emulator-admin')).emulatorAdmin('demo-v070-products', {
    super_token: 'super1',
    admin_token: 'admin1',
    client_token: 'cli',
    suspended_super_token: 'super_suspended',
  })
);

import { db as mockedDb } from '@/lib/firebase-admin';
import { reseed } from './helpers/emulator-admin';
import { POST } from '../app/api/admin/products/route';
import { PATCH } from '../app/api/admin/products/[id]/route';

const db = mockedDb as unknown as Firestore;
const CREATED_AT = Timestamp.fromMillis(Date.UTC(2026, 8, 1));

const SZ_A = { id: 'sz_aaaaaaaa', amount: 100, unit: 'ml', label: '100 ml', pricePaise: 236000, ready: true };
const SZ_B = { id: 'sz_bbbbbbbb', amount: 1, unit: 'l', label: '1 l', pricePaise: 50000, ready: false };

beforeEach(async () => {
  await reseed(db, ['users', 'products', 'productCosts'], [
    ['users', 'super1', { uid: 'super1', roles: ['superadmin'], status: 'active', name: 'Boss' }],
    ['users', 'super_suspended', { uid: 'super_suspended', roles: ['superadmin'], status: 'suspended', name: 'Sus' }],
    ['users', 'admin1', { uid: 'admin1', roles: ['admin', 'client'], status: 'active', name: 'Ada' }],
    ['users', 'cli', { uid: 'cli', roles: ['client'], status: 'active', name: 'Cleo' }],
    ['products', 'p1', {
      name: 'Neem oil', category: 'Oils', imageUrl: '', active: true, gstBp: 1800,
      sizes: [SZ_A, SZ_B], fromPricePaise: 50000, createdBy: 'super1', createdAt: CREATED_AT, updatedAt: CREATED_AT,
    }],
    ['productCosts', 'p1', { sizes: { sz_aaaaaaaa: 120000 }, updatedAt: CREATED_AT, updatedBy: 'super1' }],
  ]);
}, 30000);

afterEach(() => {
  vi.restoreAllMocks();
});

const send = async (method: 'POST' | 'PATCH', body: unknown, token: string | null = 'super_token', id = 'p1') => {
  const req = new Request('http://localhost/api/admin/products', {
    method,
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const res = method === 'POST' ? await POST(req) : await PATCH(req, { params: Promise.resolve({ id }) });
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
};

const product = async (id = 'p1') => (await db.collection('products').doc(id).get()).data();
const costs = async (id = 'p1') => (await db.collection('productCosts').doc(id).get()).data();
const ready = async (id = 'p1') => ((await product(id))?.sizes as Array<{ id: string; ready: boolean }>).map((s) => [s.id, s.ready]);
/** Every number or key in a product, apart from its timestamps, as text (a timestamp's digits could match by chance). */
const publicText = (p: FirebaseFirestore.DocumentData | undefined) =>
  JSON.stringify({ ...p, createdAt: null, updatedAt: null });
const snapshot = async () => ({
  products: Object.fromEntries((await db.collection('products').get()).docs.map((d) => [d.id, d.data()])),
  productCosts: Object.fromEntries((await db.collection('productCosts').get()).docs.map((d) => [d.id, d.data()])),
});

/** The existing sizes, as the form sends them back (ids, no `ready`), with `over` merged by index. */
const sent = (over: Array<Record<string, unknown>> = [{}, {}]) =>
  [SZ_A, SZ_B].map(({ id, amount, unit, pricePaise }, i) => ({ id, amount, unit, pricePaise, ...over[i] }));

const NEW = { name: 'Seed', category: 'Seeds', imageUrl: '', active: true, gstBp: 1200 };

describe('the superadmin sets and changes base prices', () => {
  it('POST: the base goes to productCosts only; the size is ready', async () => {
    const r = await send('POST', { ...NEW, sizes: [{ amount: 1, unit: 'kg', pricePaise: 236000, basePricePaise: 120000 }, { amount: 5, unit: 'kg', pricePaise: 900000 }] });
    expect(r.status).toBe(200);
    const id = r.body.id as string;
    const stored = await product(id);
    expect(stored?.sizes).toEqual([
      { id: expect.stringMatching(/^sz_[0-9a-z]{8}$/), amount: 1, unit: 'kg', label: '1 kg', pricePaise: 236000, ready: true },
      { id: expect.stringMatching(/^sz_[0-9a-z]{8}$/), amount: 5, unit: 'kg', label: '5 kg', pricePaise: 900000, ready: false },
    ]);
    expect(publicText(stored)).not.toMatch(/(?<!\d)120000(?!\d)|basePrice/);
    const sizeId = (stored?.sizes as Array<{ id: string }>)[0].id;
    expect(await costs(id)).toEqual({ sizes: { [sizeId]: 120000 }, updatedAt: expect.any(Timestamp), updatedBy: 'super1' });
  }, 30000);

  it('POST without any base: no productCosts, every size waiting', async () => {
    const r = await send('POST', { ...NEW, sizes: [{ amount: 1, unit: 'kg', pricePaise: 100 }] });
    expect(r.status).toBe(200);
    expect(await costs(r.body.id as string)).toBeUndefined();
    expect(await ready(r.body.id as string)).toEqual([[expect.any(String), false]]);
  }, 30000);

  it('PATCH: sets a size\'s first base and changes another\'s; ready follows', async () => {
    const r = await send('PATCH', { sizes: sent([{ basePricePaise: 110000 }, { basePricePaise: 30000 }]) });
    expect(r.status).toBe(200);
    expect((await costs())?.sizes).toEqual({ sz_aaaaaaaa: 110000, sz_bbbbbbbb: 30000 });
    expect((await costs())?.updatedBy).toBe('super1');
    expect(await ready()).toEqual([['sz_aaaaaaaa', true], ['sz_bbbbbbbb', true]]);
    expect(publicText(await product())).not.toMatch(/(?<!\d)(110000|30000)(?!\d)|basePrice/);
  }, 30000);

  it('a base equal to the selling price is allowed', async () => {
    expect((await send('PATCH', { sizes: sent([{ basePricePaise: 236000 }, {}]) })).status).toBe(200);
    expect((await costs())?.sizes).toEqual({ sz_aaaaaaaa: 236000 });
  }, 30000);

  it('removing a size removes its base; the other keeps its own', async () => {
    await db.collection('productCosts').doc('p1').set({ sizes: { sz_aaaaaaaa: 120000, sz_bbbbbbbb: 30000 } });
    expect((await send('PATCH', { sizes: [sent()[1]] })).status).toBe(200);
    expect((await costs())?.sizes).toEqual({ sz_bbbbbbbb: 30000 });
    expect(await ready()).toEqual([['sz_bbbbbbbb', true]]);
  }, 30000);

  it.each([
    ['above the selling price', 236001, "Base price can't be more than the selling price."],
    ['0', 0, 'Enter a base price from ₹0.01 to ₹1,00,000.'],
    ['above ₹1,00,000', 10_000_001, 'Enter a base price from ₹0.01 to ₹1,00,000.'],
    ['fractional', 1200.5, 'Enter a base price from ₹0.01 to ₹1,00,000.'],
    ['text', '120000', 'Enter a base price from ₹0.01 to ₹1,00,000.'],
  ])('a base %s → 400, nothing changed', async (_label, base, error) => {
    const was = await snapshot();
    const r = await send('PATCH', { sizes: sent([{ basePricePaise: base }, {}]) });
    expect(r.status).toBe(400);
    expect(r.body).toMatchObject({ error, code: 'INVALID_PRODUCT', field: 'sizes' });
    expect(await snapshot()).toEqual(was);
    expect((await send('POST', { ...NEW, sizes: [{ amount: 1, unit: 'kg', pricePaise: 236000, basePricePaise: base }] })).status).toBe(400);
    expect(await snapshot()).toEqual(was);
  }, 30000);
});

describe('an admin can\'t set base prices', () => {
  it('POST or PATCH with a base → 403 "Only the superadmin can set base prices.", nothing written', async () => {
    const was = await snapshot();
    const post = await send('POST', { ...NEW, sizes: [{ amount: 1, unit: 'kg', pricePaise: 236000, basePricePaise: 120000 }] }, 'admin_token');
    const patch = await send('PATCH', { sizes: sent([{ basePricePaise: 1 }, {}]) }, 'admin_token');
    for (const r of [post, patch]) {
      expect(r.status).toBe(403);
      expect(r.body).toEqual({ error: 'Only the superadmin can set base prices.', code: 'SUPERADMIN_ONLY' });
    }
    expect(await snapshot()).toEqual(was);
  }, 30000);

  it('a client 403, a suspended superadmin 403, no token 401', async () => {
    const body = { sizes: sent([{ basePricePaise: 1 }, {}]) };
    expect((await send('PATCH', body, 'client_token')).status).toBe(403);
    const suspended = await send('PATCH', body, 'suspended_super_token');
    expect(suspended.status).toBe(403);
    expect(suspended.body.code).toBe('ACCOUNT_SUSPENDED');
    expect((await send('PATCH', body, null)).status).toBe(401);
  }, 30000);

  it('SI-7: a superadmin demoted after the pre-check is refused in the transaction', async () => {
    const original = db.runTransaction.bind(db);
    vi.spyOn(db, 'runTransaction').mockImplementation((async (fn: (t: FirebaseFirestore.Transaction) => Promise<unknown>) => {
      await db.collection('users').doc('super1').update({ roles: ['admin', 'client'] });
      return original(fn);
    }) as unknown as typeof db.runTransaction);
    const was = await snapshot();
    const r = await send('PATCH', { sizes: sent([{ basePricePaise: 1 }, {}]) });
    expect(r.status).toBe(403);
    expect(r.body.code).toBe('SUPERADMIN_ONLY');
    expect(await snapshot()).toEqual(was);
  }, 30000);

  it('an admin editing sizes keeps the stored bases; a new size waits for one', async () => {
    const r = await send('PATCH', { sizes: [...sent([{ pricePaise: 240000 }, {}]), { amount: 5, unit: 'l', pricePaise: 90000 }] }, 'admin_token');
    expect(r.status).toBe(200);
    expect((await costs())?.sizes).toEqual({ sz_aaaaaaaa: 120000 });
    expect((await costs())?.updatedBy).toBe('super1');
    expect((await ready()).map(([, isReady]) => isReady)).toEqual([true, false, false]);
  }, 30000);

  it('an admin lowering a selling price below the base → 400, nothing changed', async () => {
    const was = await snapshot();
    const r = await send('PATCH', { sizes: sent([{ pricePaise: 119999 }, {}]) }, 'admin_token');
    expect(r.status).toBe(400);
    expect(r.body).toEqual({ error: "This price is below the size's base price. Ask the superadmin.", code: 'BELOW_BASE_PRICE', field: 'sizes' });
    expect(await snapshot()).toEqual(was);
    expect((await send('PATCH', { sizes: sent([{ pricePaise: 120000 }, {}]) }, 'admin_token')).status).toBe(200);
  }, 30000);

  it('an admin removing a size removes its base', async () => {
    expect((await send('PATCH', { sizes: [sent()[1]] }, 'admin_token')).status).toBe(200);
    expect((await costs())?.sizes).toEqual({});
  }, 30000);

  it('a `ready` sent by a client is refused (400): only the routes write it', async () => {
    const r = await send('PATCH', { sizes: sent([{ ready: true }, {}]) }, 'admin_token');
    expect(r.status).toBe(400);
  }, 30000);
});

describe('the reads, in order, before any write', () => {
  it('PATCH with sizes: the caller, the product, productCosts, then the product and productCosts writes', async () => {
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

    expect((await send('PATCH', { sizes: sent([{ basePricePaise: 100 }, {}]) })).status).toBe(200);
    expect(calls).toEqual(['get:users/super1', 'get:products/p1', 'get:productCosts/p1', 'update:products/p1', 'set:productCosts/p1']);

    // Unchanged base prices aren't rewritten.
    calls.length = 0;
    expect((await send('PATCH', { sizes: sent() }, 'admin_token')).status).toBe(200);
    expect(calls).toEqual(['get:users/admin1', 'get:products/p1', 'get:productCosts/p1', 'update:products/p1']);
  }, 30000);
});

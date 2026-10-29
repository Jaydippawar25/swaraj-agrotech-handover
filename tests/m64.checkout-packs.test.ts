import { describe, it, expect, beforeEach, vi } from 'vitest';
import { Timestamp, type Firestore } from 'firebase-admin/firestore';

/**
 * M6.4 E3a — `POST /api/checkout/init` prices packs from the catalogue
 * (plan §2.3, SI-30; X4), on the emulator (project `demo-m64-checkout-packs`).
 *
 * - The price is the size price × the pack, from the catalogue; a price in the
 *   body is ignored. Items snapshot the size, its label and price, the pack,
 *   the pack price, packs, and (E2) the GST rate and the base per line.
 * - The pack the buyer chose must be the seller's current pack: otherwise 400
 *   "The pack for {product} changed. Check your cart." and nothing written.
 * - Stock is in packs. A size the product no longer has, or an offer that is
 *   gone or paused, is refused. An item without `sizeId` is malformed at init
 *   (there is no legacy fallback at checkout; that is for verify and refund).
 */

vi.mock('@/lib/firebase-admin', async () =>
  (await import('./helpers/emulator-admin')).emulatorAdmin('demo-m64-checkout-packs', { client_token: 'client1' })
);

import { db as mockedDb } from '@/lib/firebase-admin';
import { reseed } from './helpers/emulator-admin';
import { POST as checkoutInit } from '../app/api/checkout/init/route';

const db = mockedDb as unknown as Firestore;
const CREATED = Timestamp.fromMillis(Date.UTC(2026, 9, 1));

const SIZES = [
  { id: 'sz_ml100aa', amount: 100, unit: 'ml', label: '100 ml', pricePaise: 4500 },
  { id: 'sz_l1aaaaa', amount: 1, unit: 'l', label: '1 l', pricePaise: 39900 },
];

beforeEach(async () => {
  await reseed(db, ['users', 'products', 'productListings', 'purchases', 'orders', 'productCosts', 'orderCommissionBases'], [
    ['users', 'client1', { uid: 'client1', roles: ['client'], status: 'active', name: 'Cleo', sponsorId: null }],
    ['users/client1/addresses', 'addr1', {
      name: 'Cleo', street: '1 Test Road', city: 'Pune', state: 'MH', postalCode: '411001', country: 'India',
      phone: '9999999999', isDefault: true, createdAt: CREATED, updatedAt: CREATED,
    }],
    ['users', 'seller1', { uid: 'seller1', roles: ['client'], status: 'active', name: 'Sam', sponsorId: null }],
    ['products', 'neem', { name: 'Neem oil', active: true, category: 'Oils', imageUrl: '', gstBp: 1800, sizes: SIZES, fromPricePaise: 4500 }],
    ['productListings', 'neem_seller1', {
      productId: 'neem', sellerId: 'seller1', active: true,
      offers: {
        sz_ml100aa: { packSize: 6, availablePacks: 10, active: true },
        sz_l1aaaaa: { packSize: 1, availablePacks: 2, active: false },
      },
    }],
    // v0.7.0 (pre-approved change 2): each size's base price, equal to its selling price.
    ['productCosts', 'neem', { sizes: { sz_ml100aa: 4500, sz_l1aaaaa: 39900 } }],
  ]);
}, 30000);

const checkout = (items: unknown[]) =>
  checkoutInit(
    new Request('http://localhost/api/checkout/init', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer client_token' },
      body: JSON.stringify({ addressId: 'addr1', items }),
    })
  );

const line = (extra: Record<string, unknown> = {}) => ({ productId: 'neem', sellerId: 'seller1', sizeId: 'sz_ml100aa', packSize: 6, qty: 2, ...extra });
const written = async () => ({
  purchases: (await db.collection('purchases').get()).size,
  orders: (await db.collection('orders').get()).size,
});
const order = async () => (await db.collection('orders').get()).docs[0]?.data();

describe('price = size price × pack, from the catalogue', () => {
  it('"100 ml · Pack of 6", 2 packs: pack ₹270, line ₹540; GST base per line (18% → 44280)', async () => {
    const res = await checkout([line()]);
    expect(res.status).toBe(200);
    expect((await res.json()).amountPaise).toBe(54000);
    const o = await order();
    expect(o?.amountPaise).toBe(54000);
    // v0.7.0 (pre-approved change 1): the base is in the private record, not on the order or its items.
    expect(o).not.toHaveProperty('commissionBasePaise');
    expect((await db.collection('orderCommissionBases').get()).docs[0]?.data().commissionBasePaise).toBe(44280);
    expect(o?.items).toEqual([{
      productId: 'neem', nameSnapshot: 'Neem oil',
      sizeId: 'sz_ml100aa', sizeLabelSnapshot: '100 ml', unitPricePaiseSnapshot: 4500, packSize: 6,
      pricePaiseSnapshot: 27000, qty: 2,
      gstBp: 1800, lineTotalPaise: 54000,
    }]);
  }, 30000);

  it('a price in the request is ignored', async () => {
    const res = await checkout([line({ pricePaise: 1, pricePaiseSnapshot: 1, packPricePaise: 1, unitPricePaise: 1 })]);
    expect(res.status).toBe(200);
    expect((await res.json()).amountPaise).toBe(54000);
    expect((await order())?.items[0].pricePaiseSnapshot).toBe(27000);
  }, 30000);

  it('a later catalogue price change doesn\'t alter the placed order', async () => {
    await checkout([line()]);
    await db.collection('products').doc('neem').update({ sizes: [{ ...SIZES[0], pricePaise: 9999 }, SIZES[1]] });
    expect((await order())?.items[0].unitPricePaiseSnapshot).toBe(4500);
  }, 30000);
});

describe('refusals, each with nothing written', () => {
  it('the seller changed the pack: 400 "The pack for Neem oil changed. Check your cart."', async () => {
    const res = await checkout([line({ packSize: 12 })]);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'The pack for Neem oil changed. Check your cart.' });
    expect(await written()).toEqual({ purchases: 0, orders: 0 });
  }, 30000);

  it('stock is in packs: 11 packs of 6 when 10 are in stock', async () => {
    const res = await checkout([line({ qty: 11 })]);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'Insufficient stock for Neem oil. Available: 10, Requested: 11' });
    expect(await written()).toEqual({ purchases: 0, orders: 0 });
    expect((await checkout([line({ qty: 10 })])).status).toBe(200);
  }, 30000);

  it.each([
    ['a size the product no longer has', { sizeId: 'sz_goneaaaa', packSize: 1 }],
    ['a paused offer', { sizeId: 'sz_l1aaaaa', packSize: 1, qty: 1 }],
  ])('%s: 400 "This size of Neem oil is no longer sold."', async (_label, extra) => {
    const res = await checkout([line(extra)]);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'This size of Neem oil is no longer sold.' });
    expect(await written()).toEqual({ purchases: 0, orders: 0 });
  }, 30000);

  it('a size the seller doesn\'t offer: the same refusal', async () => {
    await db.collection('products').doc('neem').update({ sizes: [...SIZES, { id: 'sz_kg1aaaa', amount: 1, unit: 'kg', label: '1 kg', pricePaise: 100 }] });
    const res = await checkout([line({ sizeId: 'sz_kg1aaaa', packSize: 1 })]);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'This size of Neem oil is no longer sold.' });
  }, 30000);

  it.each([
    ['no sizeId', { sizeId: undefined }],
    ['no packSize', { packSize: undefined }],
    ['a pack of 0', { packSize: 0 }],
    ['a pack of 101', { packSize: 101 }],
    ['a pack of 1.5', { packSize: 1.5 }],
    ['a sizeId with a dot', { sizeId: 'sz.a' }],
  ])('%s → 400 "Invalid request" before any read', async (_label, extra) => {
    const run = vi.spyOn(db, 'runTransaction');
    const res = await checkout([line(extra)]);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'Invalid request' });
    expect(run).not.toHaveBeenCalled();
    run.mockRestore();
  }, 30000);
});

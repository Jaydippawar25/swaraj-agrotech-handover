import { describe, it, expect, beforeEach } from 'vitest';
import { vi } from 'vitest';
import { Timestamp, type Firestore } from 'firebase-admin/firestore';

/**
 * M6.4 E2 — `POST /api/checkout/init` snapshots GST and the commission base
 * (plan §2.2, SI-29; X4), on the emulator (project `demo-m64-checkout-gst`).
 *
 * - Each item keeps `gstBp`, `lineTotalPaise` and `commissionBasePaise`
 *   (floor of the line × (10000 − gstBp) / 10000); each order keeps the sum
 *   of its items' bases as `commissionBasePaise`; `amountPaise` stays the price
 *   the buyer pays, GST included.
 * - A product without a valid `gstBp` is refused: 400 "Product {name} has no
 *   valid GST rate", and nothing is written.
 *
 * v0.7.0 (pre-approved changes 1 and 2): each size's base price equals its
 * selling price here, so every figure is unchanged; the bases moved from the
 * order and its items to the private `orderCommissionBases/{orderId}`.
 */

vi.mock('@/lib/firebase-admin', async () =>
  (await import('./helpers/emulator-admin')).emulatorAdmin('demo-m64-checkout-gst', { client_token: 'client1' })
);

import { db as mockedDb } from '@/lib/firebase-admin';
import { reseed } from './helpers/emulator-admin';
import { POST as checkoutInit } from '../app/api/checkout/init/route';

const db = mockedDb as unknown as Firestore;
const CREATED = Timestamp.fromMillis(Date.UTC(2026, 9, 1));
const ADDRESS = {
  name: 'Cleo Client', street: '1 Test Road', city: 'Pune', state: 'MH',
  postalCode: '411001', country: 'India', phone: '9999999999', isDefault: true, createdAt: CREATED, updatedAt: CREATED,
};

// M6.4 E3a: the price is the product's Standard size; listings hold the Standard offer, pack 1.
const productDoc = (name: string, pricePaise: number, gst: Record<string, unknown>) => ({
  name, active: true, category: 'Farm', imageUrl: '', sizes: [{ id: 'standard', amount: null, unit: null, label: 'Standard', pricePaise: pricePaise }], ...gst,
});

// v0.7.0 (pre-approved change 2): each Standard size has a base price, here equal to its selling price.
const costs = (basePricePaise: number) => ({ sizes: { standard: basePricePaise } });

beforeEach(async () => {
  await reseed(db, ['users', 'products', 'productListings', 'purchases', 'orders', 'productCosts', 'orderCommissionBases'], [
    ['users', 'client1', { uid: 'client1', roles: ['client'], status: 'active', name: 'Cleo', sponsorId: null }],
    ['users/client1/addresses', 'addr1', ADDRESS],
    ['users', 'sellerA', { uid: 'sellerA', roles: ['client'], status: 'active', name: 'Sam', sponsorId: null }],
    ['users', 'sellerB', { uid: 'sellerB', roles: ['client'], status: 'active', name: 'Sue', sponsorId: null }],
    ['products', 'neem', productDoc('Neem oil', 100000, { gstBp: 1800 })],
    ['products', 'seed', productDoc('Seed', 1010, { gstBp: 1250 })],
    ['products', 'hoe', productDoc('Hoe', 25000, { gstBp: 0 })],
    ['products', 'nogst', productDoc('No GST', 5000, {})],
    ['products', 'floatgst', productDoc('Float GST', 5000, { gstBp: 18.5 })],
    ['products', 'bigst', productDoc('Too much GST', 5000, { gstBp: 10001 })],
    ['products', 'strgst', productDoc('Text GST', 5000, { gstBp: '1800' })],
    ...['neem', 'seed', 'hoe', 'nogst', 'floatgst', 'bigst', 'strgst'].map(
      (p) => ['productListings', `${p}_sellerA`, { productId: p, sellerId: 'sellerA', active: true, offers: { standard: { packSize: 1, availablePacks: 10, active: true } } }] as [string, string, Record<string, unknown>]
    ),
    ['productListings', 'neem_sellerB', { productId: 'neem', sellerId: 'sellerB', active: true, offers: { standard: { packSize: 1, availablePacks: 10, active: true } } }],
    ['productCosts', 'neem', costs(100000)],
    ['productCosts', 'seed', costs(1010)],
    ['productCosts', 'hoe', costs(25000)],
    ...['nogst', 'floatgst', 'bigst', 'strgst'].map((p) => ['productCosts', p, costs(5000)] as [string, string, Record<string, unknown>]),
  ]);
}, 30000);

const checkout = (items: Array<{ productId: string; sellerId: string; qty: number }>) =>
  checkoutInit(
    new Request('http://localhost/api/checkout/init', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer client_token' },
      body: JSON.stringify({ addressId: 'addr1', items: items.map((i) => ({ ...i, sizeId: 'standard', packSize: 1 })) }),
    })
  );

const orders = async () =>
  Object.fromEntries((await db.collection('orders').get()).docs.map((d) => [d.data().sellerId, d.data()]));
// v0.7.0: each order's private commission record, by its seller.
const bases = async () => {
  const sellerOf = Object.fromEntries((await db.collection('orders').get()).docs.map((d) => [d.id, d.data().sellerId]));
  return Object.fromEntries((await db.collection('orderCommissionBases').get()).docs.map((d) => [sellerOf[d.id], d.data()]));
};
const written = async () => ({
  purchases: (await db.collection('purchases').get()).size,
  orders: (await db.collection('orders').get()).size,
});

describe('item and order snapshots', () => {
  it('₹1,000 at 18%: the item keeps gstBp 1800, line 100000 and base 82000; the buyer pays ₹1,000', async () => {
    const res = await checkout([{ productId: 'neem', sellerId: 'sellerA', qty: 1 }]);
    expect(res.status).toBe(200);
    expect((await res.json()).amountPaise).toBe(100000);
    const o = (await orders()).sellerA;
    expect(o.amountPaise).toBe(100000);
    // v0.7.0 (pre-approved change 1): the base is in the private record, not on the order or its items.
    expect(o).not.toHaveProperty('commissionBasePaise');
    expect((await bases()).sellerA.commissionBasePaise).toBe(82000);
    expect(o.items).toEqual([
      {
        productId: 'neem', nameSnapshot: 'Neem oil', sizeId: 'standard', sizeLabelSnapshot: 'Standard', unitPricePaiseSnapshot: 100000, packSize: 1,
        pricePaiseSnapshot: 100000, qty: 1, gstBp: 1800, lineTotalPaise: 100000,
      },
    ]);
    const purchase = (await db.collection('purchases').get()).docs[0].data();
    expect(purchase.amountPaise).toBe(100000);
    expect(purchase).not.toHaveProperty('commissionBasePaise');
  }, 30000);

  it('each line is floored on its own and the order base is their sum; one order per seller', async () => {
    const res = await checkout([
      { productId: 'neem', sellerId: 'sellerA', qty: 2 }, // 200000 → 164000
      { productId: 'seed', sellerId: 'sellerA', qty: 3 }, // 3030 at 12.5% → 2651.25 → 2651
      { productId: 'hoe', sellerId: 'sellerA', qty: 1 }, // 25000 at 0% → 25000
      { productId: 'neem', sellerId: 'sellerB', qty: 1 }, // 100000 → 82000
    ]);
    expect(res.status).toBe(200);
    expect((await res.json()).amountPaise).toBe(200000 + 3030 + 25000 + 100000);
    const bySeller = await orders();
    expect(bySeller.sellerA.amountPaise).toBe(228030);
    // v0.7.0 (pre-approved change 1): the bases are in the private record.
    const byBase = await bases();
    expect(byBase.sellerA.commissionBasePaise).toBe(164000 + 2651 + 25000);
    expect(bySeller.sellerA.items.map((i: Record<string, unknown>) => [i.productId, i.gstBp, i.lineTotalPaise])).toEqual([
      ['neem', 1800, 200000],
      ['seed', 1250, 3030],
      ['hoe', 0, 25000],
    ]);
    expect(byBase.sellerA.lines.map((l: Record<string, unknown>) => [l.productId, l.gstBp, l.lineBasePaise])).toEqual([
      ['neem', 1800, 164000],
      ['seed', 1250, 2651],
      ['hoe', 0, 25000],
    ]);
    expect(byBase.sellerB.commissionBasePaise).toBe(82000);
  }, 30000);

  it('a later rate change leaves the placed order as it was', async () => {
    await checkout([{ productId: 'neem', sellerId: 'sellerA', qty: 1 }]);
    await db.collection('products').doc('neem').update({ gstBp: 500 });
    const o = (await orders()).sellerA;
    // v0.7.0 (pre-approved change 1): the base is in the private record.
    expect((await bases()).sellerA.commissionBasePaise).toBe(82000);
    expect(o.items[0].gstBp).toBe(1800);
  }, 30000);
});

describe('a product without a valid GST rate is not sellable', () => {
  it.each([
    ['nogst', 'No GST'],
    ['floatgst', 'Float GST'],
    ['bigst', 'Too much GST'],
    ['strgst', 'Text GST'],
  ])('%s → 400 "Product %s has no valid GST rate", nothing written', async (productId, name) => {
    const res = await checkout([
      { productId: 'neem', sellerId: 'sellerA', qty: 1 },
      { productId, sellerId: 'sellerA', qty: 1 },
    ]);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: `Product ${name} has no valid GST rate` });
    expect(await written()).toEqual({ purchases: 0, orders: 0 });
  }, 30000);
});

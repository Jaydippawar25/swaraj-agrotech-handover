import { describe, it, expect, vi } from 'vitest';
import type { Firestore } from 'firebase-admin/firestore';

/**
 * M6.4 E3a — `POST /api/admin/orders/refund` restores packs to the same offer
 * (plan §2.3, SI-30; X9), on the emulator (project `demo-m64-refund-packs`).
 *
 * - Packs go back to `offers.{sizeId}.availablePacks` of the same listing,
 *   summed per offer; the record lists `{listingId}:{sizeId}` entries.
 * - A missing listing, a missing offer, or an offer whose pack size is no
 *   longer the item's is skipped and recorded, never refused.
 * - An order from before M6.4 (no sizeId) is refunded on "standard", pack 1.
 */

vi.mock('@/lib/firebase-admin', async () =>
  (await import('./helpers/emulator-admin')).emulatorAdmin('demo-m64-refund-packs', { super_token: 'super1' })
);

import { db as mockedDb } from '@/lib/firebase-admin';
import { reseed } from './helpers/emulator-admin';
import { POST as refund } from '../app/api/admin/orders/refund/route';

const db = mockedDb as unknown as Firestore;

const item = (productId: string, sizeId: string | null, packSize: number, qty: number) => ({
  productId, nameSnapshot: productId, pricePaiseSnapshot: 1000, qty,
  ...(sizeId === null ? {} : { sizeId, sizeLabelSnapshot: sizeId, unitPricePaiseSnapshot: 1000 / packSize, packSize }),
});

const paidOrder = (items: unknown[]) => ({
  purchaseId: 'pur1', buyerId: 'buyer1', sellerId: 'seller1', status: 'paid', deliveryStatus: 'pending', amountPaise: 9000, items,
});

async function seed(items: unknown[]) {
  await reseed(db, ['users', 'orders', 'purchases', 'commissions', 'productListings', 'refunds'], [
    ['users', 'super1', { uid: 'super1', roles: ['superadmin'], status: 'active' }],
    ['orders', 'o1', paidOrder(items)],
    ['purchases', 'pur1', { buyerId: 'buyer1', amountPaise: 9000, status: 'paid' }],
    ['productListings', 'neem_seller1', {
      productId: 'neem', sellerId: 'seller1', active: true,
      offers: {
        sz_ml100aa: { packSize: 6, availablePacks: 1, active: true },
        sz_l1aaaaa: { packSize: 1, availablePacks: 0, active: false },
        standard: { packSize: 1, availablePacks: 2, active: true },
      },
    }],
  ]);
}

const post = () =>
  refund(
    new Request('http://localhost/api/admin/orders/refund', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer super_token' },
      body: JSON.stringify({ orderId: 'o1', reason: 'Buyer cancelled before dispatch' }),
    })
  );

const offers = async () => (await db.collection('productListings').doc('neem_seller1').get()).data()?.offers;

describe('refund restores packs to the same offer', () => {
  it('summed per offer, other offers untouched; the record lists listing:size', async () => {
    await seed([item('neem', 'sz_ml100aa', 6, 2), item('neem', 'sz_ml100aa', 6, 3), item('neem', 'sz_l1aaaaa', 1, 1)]);
    const res = await post();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.refund.stockRestored).toEqual(['neem_seller1:sz_ml100aa', 'neem_seller1:sz_l1aaaaa']);
    expect(body.refund.stockSkipped).toEqual([]);
    expect(await offers()).toEqual({
      sz_ml100aa: { packSize: 6, availablePacks: 6, active: true },
      sz_l1aaaaa: { packSize: 1, availablePacks: 1, active: false },
      standard: { packSize: 1, availablePacks: 2, active: true },
    });
    expect((await db.collection('orders').doc('o1').get()).data()?.status).toBe('refunded');
  }, 30000);

  it('a missing offer, a changed pack and a missing listing are skipped and recorded, not refused', async () => {
    await seed([
      item('neem', 'sz_goneaaaa', 1, 2),
      item('neem', 'sz_ml100aa', 12, 1), // the seller now sells packs of 6
      item('hoe', 'sz_x0000000', 1, 1), // no listing
      item('neem', 'sz_l1aaaaa', 1, 4),
    ]);
    const res = await post();
    expect(res.status).toBe(200);
    const { refund: record } = await res.json();
    expect(record.stockRestored).toEqual(['neem_seller1:sz_l1aaaaa']);
    expect(record.stockSkipped).toEqual(['neem_seller1:sz_goneaaaa', 'neem_seller1:sz_ml100aa', 'hoe_seller1:sz_x0000000']);
    const o = await offers();
    expect(o.sz_ml100aa.availablePacks).toBe(1);
    expect(o.sz_l1aaaaa.availablePacks).toBe(4);
    expect(o).not.toHaveProperty('sz_goneaaaa');
    expect((await db.collection('productListings').doc('hoe_seller1').get()).exists).toBe(false);
  }, 30000);

  it('an order from before M6.4 (no sizeId) is refunded on "standard", pack 1', async () => {
    await seed([item('neem', null, 1, 3)]);
    const res = await post();
    expect(res.status).toBe(200);
    expect((await res.json()).refund.stockRestored).toEqual(['neem_seller1:standard']);
    expect((await offers()).standard.availablePacks).toBe(5);
  }, 30000);

  it('a retry is the idempotent 200 and restores nothing twice', async () => {
    await seed([item('neem', 'sz_ml100aa', 6, 2)]);
    expect((await post()).status).toBe(200);
    const again = await post();
    expect(again.status).toBe(200);
    expect((await again.json()).alreadyRefunded).toBe(true);
    expect((await offers()).sz_ml100aa.availablePacks).toBe(3);
  }, 30000);
});

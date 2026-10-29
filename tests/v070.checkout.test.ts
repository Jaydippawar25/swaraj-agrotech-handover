import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { Timestamp, type Firestore } from 'firebase-admin/firestore';

/**
 * v0.7.0 — checkout and commission on the base price minus GST (owner
 * approval 2026-10-28; SI-29 amended, SI-35), on the emulator (project
 * `demo-v070-checkout`), through the real `checkout/init` and
 * `checkout/verify`:
 * - ₹1,200 base, ₹2,360 selling, 18% GST, overall 20% → ₹196.80 split along
 *   the 5-level chain by the existing distributions;
 * - the selling price has no effect; packs; the private record's shape;
 * - orders placed before v0.7.0 (with a base on the order, M6.4–v0.6.0, or
 *   none, before M6.4) pay exactly as before;
 * - a size without a valid base price is refused at checkout, and a private
 *   record that exists but is invalid is verify's generic refusal; nothing is
 *   written either way;
 * - the reads: productCosts right after the product (init), the private
 *   records right after the orders (verify), every read before any write.
 */

vi.mock('@/lib/firebase-admin', async () =>
  (await import('./helpers/emulator-admin')).emulatorAdmin('demo-v070-checkout', { buyer_token: 'buyer1' })
);

import { db as mockedDb } from '@/lib/firebase-admin';
import { reseed } from './helpers/emulator-admin';
import { POST as checkoutInit } from '../app/api/checkout/init/route';
import { POST as verify } from '../app/api/checkout/verify/route';
import { generatePendingCommissionsForOrders } from '../lib/commission-server';
import { calculateCommissionDistribution, calculateCommissionPool } from '../lib/commission-engine';
import type { CommissionConfig } from '../lib/types';

const db = mockedDb as unknown as Firestore;
const COLLECTIONS = ['users', 'settings', 'products', 'productListings', 'purchases', 'orders', 'commissions', 'productCosts', 'orderCommissionBases'];
const CREATED = Timestamp.fromMillis(Date.UTC(2026, 9, 1));
const CONFIG = {
  overallPercentage: 20,
  distributions: { length1: [100], length2: [60, 40], length3: [50, 30, 20], length4: [40, 30, 20, 10], length5: [40, 25, 15, 12, 8] },
};
const CHAIN = ['seller1', 'up1', 'up2', 'up3', 'up4'];
const size = (pricePaise: number) => ({ id: 'sz_ml100aa', amount: 100, unit: 'ml', label: '100 ml', pricePaise, ready: true });
const product = (name: string, pricePaise: number) => ({ name, active: true, category: 'Oils', imageUrl: '', gstBp: 1800, sizes: [size(pricePaise)], fromPricePaise: pricePaise });
const listing = (productId: string, packSize = 1) => ({
  productId, sellerId: 'seller1', sellerName: 'Sam', sponsorId: 'up1', active: true,
  offers: { sz_ml100aa: { packSize, availablePacks: 50, active: true }, standard: { packSize: 1, availablePacks: 50, active: true } },
});

beforeEach(async () => {
  process.env.NEXT_PUBLIC_ENABLE_MOCK_PAYMENT = 'true';
  await reseed(db, COLLECTIONS, [
    ['users', 'buyer1', { uid: 'buyer1', roles: ['client'], status: 'active', name: 'Bea', sponsorId: null }],
    ['users/buyer1/addresses', 'addr1', {
      name: 'Bea', street: '1 Test Road', city: 'Pune', state: 'MH', postalCode: '411001', country: 'India',
      phone: '9999999999', isDefault: true, createdAt: CREATED, updatedAt: CREATED,
    }],
    ...CHAIN.map((uid, i) => ['users', uid, { uid, roles: ['client'], status: 'active', name: uid, sponsorId: CHAIN[i + 1] ?? null }] as [string, string, Record<string, unknown>]),
    ['settings', 'commission', CONFIG],
    // ₹2,360 selling, ₹1,200 base; the same base selling at ₹1,500; ₹60 selling, ₹45 base, sold in packs of 6.
    ['products', 'neem', product('Neem oil', 236000)],
    ['products', 'twin', product('Neem oil (twin)', 150000)],
    ['products', 'packs', product('Neem oil (packs)', 6000)],
    ['productCosts', 'neem', { sizes: { sz_ml100aa: 120000 } }],
    ['productCosts', 'twin', { sizes: { sz_ml100aa: 120000 } }],
    ['productCosts', 'packs', { sizes: { sz_ml100aa: 4500 } }],
    ['productListings', 'neem_seller1', listing('neem')],
    ['productListings', 'twin_seller1', listing('twin')],
    ['productListings', 'packs_seller1', listing('packs', 6)],
  ]);
}, 30000);

afterEach(() => {
  vi.restoreAllMocks();
});

const post = (handler: (r: Request) => Promise<Response>, body: unknown) =>
  handler(
    new Request('http://localhost/api', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer buyer_token' },
      body: JSON.stringify(body),
    })
  );

const item = (productId: string, extra: Record<string, unknown> = {}) => ({ productId, sellerId: 'seller1', sizeId: 'sz_ml100aa', packSize: 1, qty: 1, ...extra });

async function placeOrder(items: unknown[]) {
  const res = await post(checkoutInit, { addressId: 'addr1', items });
  expect(res.status).toBe(200);
  const body = await res.json();
  return { purchaseId: body.purchaseId, razorpayOrderId: body.razorpayOrderId, razorpayPaymentId: 'pay_1', razorpaySignature: 'mock_signature' };
}

/** Each recipient's commission on the purchase's orders, by uid. */
const commissionsByRecipient = async () =>
  Object.fromEntries((await db.collection('commissions').get()).docs.map((d) => [d.data().recipientId, d.data()]));

const amounts = async () => {
  const c = await commissionsByRecipient();
  return CHAIN.map((uid) => c[uid]?.amountPaise ?? 0);
};

async function dump() {
  const out: Record<string, unknown> = {};
  for (const name of COLLECTIONS) {
    for (const d of (await db.collection(name).get()).docs) out[`${name}/${d.id}`] = JSON.parse(JSON.stringify(d.data()));
  }
  return out;
}

const written = async () => ({
  purchases: (await db.collection('purchases').get()).size,
  orders: (await db.collection('orders').get()).size,
  orderCommissionBases: (await db.collection('orderCommissionBases').get()).size,
});

/** What the engine pays on a base: the pool, then the 5-level split (unchanged since before M6.4). */
const engine = (basePaise: number) => {
  const pool = calculateCommissionPool(basePaise, CONFIG.overallPercentage);
  return { pool, shares: calculateCommissionDistribution(pool, CHAIN, CONFIG.distributions.length5).map((d) => d.amountPaise) };
};

describe('₹1,200 base at 18%, overall 20%: ₹196.80 across the chain', () => {
  it('the buyer pays the selling price; the chain earns 19680 paise, split 40/25/15/12/8', async () => {
    const pay = await placeOrder([item('neem')]);
    const purchase = (await db.collection('purchases').doc(pay.purchaseId).get()).data();
    expect(purchase?.amountPaise).toBe(236000);
    expect((await post(verify, pay)).status).toBe(200);

    expect(await amounts()).toEqual([7873, 4920, 2952, 2361, 1574]);
    expect((await amounts()).reduce((a, b) => a + b, 0)).toBe(19680);
    for (const c of Object.values(await commissionsByRecipient())) {
      expect(c).toMatchObject({ orderTotalPaise: 236000, commissionPoolPaise: 19680, status: 'pending' });
      expect(c).not.toHaveProperty('commissionBasePaise');
    }
  }, 30000);

  it('the private record holds the base; the order and its items don\'t', async () => {
    const pay = await placeOrder([item('neem')]);
    const [orderDoc] = (await db.collection('orders').get()).docs;
    const order = orderDoc.data();
    expect(order).not.toHaveProperty('commissionBasePaise');
    expect(order.items[0]).not.toHaveProperty('commissionBasePaise');
    expect(order.items[0]).toMatchObject({ gstBp: 1800, lineTotalPaise: 236000, pricePaiseSnapshot: 236000 });

    const record = (await db.collection('orderCommissionBases').doc(orderDoc.id).get()).data();
    expect(record).toEqual({
      orderId: orderDoc.id,
      purchaseId: pay.purchaseId,
      commissionBasePaise: 98400,
      lines: [{ productId: 'neem', sizeId: 'sz_ml100aa', basePricePaiseSnapshot: 120000, packSize: 1, qty: 1, gstBp: 1800, lineBasePaise: 98400 }],
      createdAt: expect.any(Timestamp),
    });
  }, 30000);

  it('the selling price has no effect: the same base selling at ₹1,500 pays exactly the same', async () => {
    await post(verify, await placeOrder([item('neem')]));
    const first = await amounts();
    await reseed(db, ['purchases', 'orders', 'commissions', 'orderCommissionBases'], []);
    await post(verify, await placeOrder([item('twin')]));
    expect(await amounts()).toEqual(first);
    expect((await db.collection('purchases').get()).docs[0].data().amountPaise).toBe(150000);
  }, 30000);

  it('a pack of 6 × 2 packs: ₹45 base × 12 = ₹540, ₹442.80 after GST, a pool of ₹88.56', async () => {
    await post(verify, await placeOrder([item('packs', { packSize: 6, qty: 2 })]));
    const record = (await db.collection('orderCommissionBases').get()).docs[0].data();
    expect(record.commissionBasePaise).toBe(44280);
    expect(record.lines[0]).toMatchObject({ basePricePaiseSnapshot: 4500, packSize: 6, qty: 2, lineBasePaise: 44280 });
    expect(await amounts()).toEqual(engine(44280).shares);
    expect(engine(44280).pool).toBe(8856);
  }, 30000);

  it('a later base-price change leaves a placed order\'s commission as it was', async () => {
    const pay = await placeOrder([item('neem')]);
    await db.collection('productCosts').doc('neem').set({ sizes: { sz_ml100aa: 1000 } });
    expect((await post(verify, pay)).status).toBe(200);
    expect((await amounts()).reduce((a, b) => a + b, 0)).toBe(19680);
  }, 30000);
});

describe('a size without a valid base price can\'t be sold', () => {
  it.each([
    ['no productCosts document', null],
    ['no entry for the size', { sizes: { sz_other0: 120000 } }],
    ['a base of 0', { sizes: { sz_ml100aa: 0 } }],
    ['a text base', { sizes: { sz_ml100aa: '120000' } }],
    ['a fractional base', { sizes: { sz_ml100aa: 1200.5 } }],
    ['a base above ₹1,00,000', { sizes: { sz_ml100aa: 10_000_001 } }],
    ['a base above the selling price', { sizes: { sz_ml100aa: 236001 } }],
    ['no sizes map', { other: 1 }],
  ])('%s → 400 "Neem oil isn\'t on sale yet.", nothing written', async (_label, costs) => {
    if (costs === null) await db.collection('productCosts').doc('neem').delete();
    else await db.collection('productCosts').doc('neem').set(costs);
    const res = await post(checkoutInit, { addressId: 'addr1', items: [item('twin'), item('neem')] });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Neem oil isn't on sale yet." });
    expect(await written()).toEqual({ purchases: 0, orders: 0, orderCommissionBases: 0 });
  }, 30000);
});

describe('orders placed before v0.7.0 keep their commission', () => {
  const seedOrder = (order: Record<string, unknown>) =>
    reseed(db, ['purchases', 'orders'], [
      ['purchases', 'pur1', { buyerId: 'buyer1', amountPaise: order.amountPaise, currency: 'INR', status: 'pending', razorpayOrderId: 'ro1' }],
      ['orders', 'o1', {
        purchaseId: 'pur1', buyerId: 'buyer1', sellerId: 'seller1', sponsorId: 'up1',
        currency: 'INR', status: 'pending', deliveryStatus: 'pending', paymentMethod: 'razorpay', ...order,
      }],
    ]);
  const PAY = { purchaseId: 'pur1', razorpayOrderId: 'ro1', razorpayPaymentId: 'pay_1', razorpaySignature: 'mock_signature' };

  it('a v0.6.0 order (its base on the order: the selling price minus GST) pays exactly as before', async () => {
    await seedOrder({
      amountPaise: 236000,
      commissionBasePaise: 193520,
      items: [{
        productId: 'neem', nameSnapshot: 'Neem oil', sizeId: 'sz_ml100aa', sizeLabelSnapshot: '100 ml', unitPricePaiseSnapshot: 236000,
        packSize: 1, pricePaiseSnapshot: 236000, qty: 1, gstBp: 1800, lineTotalPaise: 236000, commissionBasePaise: 193520,
      }],
    });
    expect((await post(verify, PAY)).status).toBe(200);
    // Not the ₹1,200 base now stored for the size: the order's own base.
    expect(engine(193520).pool).toBe(38704);
    expect(await amounts()).toEqual(engine(193520).shares);
  }, 30000);

  it('an order from before M6.4 (no base anywhere) pays on its amount, exactly as before', async () => {
    await seedOrder({ amountPaise: 100000, items: [{ productId: 'neem', nameSnapshot: 'Neem oil', pricePaiseSnapshot: 100000, qty: 1 }] });
    expect((await post(verify, PAY)).status).toBe(200);
    expect(engine(100000).pool).toBe(20000);
    expect(await amounts()).toEqual(engine(100000).shares);
  }, 30000);
});

describe('a private record that exists but is invalid: verify\'s generic refusal, nothing written', () => {
  it.each([
    ['a base above the order total', { commissionBasePaise: 236001 }],
    ['a negative base', { commissionBasePaise: -1 }],
    ['a text base', { commissionBasePaise: '98400' }],
    ['a fractional base', { commissionBasePaise: 98400.5 }],
    ['no base', { commissionBasePaise: null }],
    ['another order\'s record', { orderId: 'someone_else' }],
    ['another purchase\'s record', { purchaseId: 'someone_else' }],
  ])('%s', async (_label, patch) => {
    const pay = await placeOrder([item('neem')]);
    const orderId = (await db.collection('orders').get()).docs[0].id;
    await db.collection('orderCommissionBases').doc(orderId).update(patch);
    const was = await dump();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await post(verify, pay);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'Payment could not be verified.' });
    expect(await dump()).toEqual(was);
    expect((await db.collection('commissions').get()).size).toBe(0);
  }, 30000);
});

describe('the commission helper: the base, in order', () => {
  const ORDER = { id: 'o1', purchaseId: 'pur1', sellerId: 'seller1', buyerId: 'buyer1', amountPaise: 236000 };
  const plan = (order: Record<string, unknown>, privateBases?: Map<string, unknown>) =>
    db.runTransaction((t) => generatePendingCommissionsForOrders(t, [order], CONFIG as unknown as CommissionConfig, privateBases));
  const total = (writes: Awaited<ReturnType<typeof plan>>) => writes.reduce((n, w) => n + (w.data.amountPaise as number), 0);

  it('1. the private record\'s base, even when the order carries one', async () => {
    expect(total(await plan({ ...ORDER, commissionBasePaise: 193520 }, new Map([['o1', 98400]])))).toBe(19680);
  }, 30000);

  it('2. else the order\'s own base; 3. else its amount', async () => {
    expect(total(await plan({ ...ORDER, commissionBasePaise: 193520 }, new Map([['other', 1]])))).toBe(38704);
    expect(total(await plan({ ...ORDER }))).toBe(47200);
  }, 30000);

  it('a private base that is present but invalid throws', async () => {
    for (const bad of [undefined, null, -1, 236001, 1.5, '98400']) {
      await expect(plan({ ...ORDER }, new Map([['o1', bad]]))).rejects.toThrow('invalid commission base');
    }
  }, 30000);
});

describe('the reads, in order, before any write', () => {
  /** Records the transaction's reads and writes while running the real one. */
  const record = () => {
    const calls: string[] = [];
    const original = db.runTransaction.bind(db);
    vi.spyOn(db, 'runTransaction').mockImplementation((async (fn: (t: FirebaseFirestore.Transaction) => Promise<unknown>) =>
      original(async (t) => {
        const label = (ref: { path?: string }) => ref.path ?? 'query';
        const proxy = {
          get: (ref: FirebaseFirestore.DocumentReference) => {
            calls.push(`get:${label(ref)}`);
            return t.get(ref);
          },
          set: (ref: FirebaseFirestore.DocumentReference, data: FirebaseFirestore.DocumentData) => {
            calls.push(`set:${ref.path.split('/')[0]}`);
            return t.set(ref, data);
          },
          update: (ref: FirebaseFirestore.DocumentReference, data: FirebaseFirestore.UpdateData<FirebaseFirestore.DocumentData>) => {
            calls.push(`update:${ref.path.split('/')[0]}`);
            return t.update(ref, data);
          },
        } as unknown as FirebaseFirestore.Transaction;
        return fn(proxy);
      })) as unknown as typeof db.runTransaction);
    return calls;
  };
  const firstWrite = (calls: string[]) => calls.findIndex((c) => !c.startsWith('get:'));

  it('init: productCosts right after the product; the private record after its order; every read first', async () => {
    const calls = record();
    await placeOrder([item('neem'), item('twin')]);
    expect(calls.slice(0, 2)).toEqual(['get:users/buyer1', 'get:users/buyer1/addresses/addr1']);
    expect(calls[calls.indexOf('get:products/neem') + 1]).toBe('get:productCosts/neem');
    expect(calls[calls.indexOf('get:products/twin') + 1]).toBe('get:productCosts/twin');
    expect(calls.slice(firstWrite(calls))).toEqual(['set:purchases', 'set:orders', 'set:orderCommissionBases']);
  }, 30000);

  it('verify: the private records right after the orders, before the listings and any write', async () => {
    const pay = await placeOrder([item('neem')]);
    const orderId = (await db.collection('orders').get()).docs[0].id;
    const calls = record();
    expect((await post(verify, pay)).status).toBe(200);
    const query = calls.indexOf('get:query');
    expect(calls[query + 1]).toBe(`get:orderCommissionBases/${orderId}`);
    expect(calls[query + 2]).toBe('get:productListings/neem_seller1');
    expect(calls.slice(firstWrite(calls)).some((c) => c.startsWith('get:'))).toBe(false);
  }, 30000);
});

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fake, db, FakeRef, FakeTxn, FieldValue as FakeFieldValue, type Data } from './helpers/fake-firestore';

vi.mock('@/lib/firebase-admin', async () => await import('./helpers/fake-firestore'));

import { POST } from '../app/api/orders/update-delivery/route';
import { deliverOrderInTxn } from '../lib/delivery-server';
import { recordDeliveryStats } from '../lib/delivery-stats-server';
import { creditCommissionToWallet } from '../lib/wallet-server';
import { classifyDeliveredOrder, deliveryStatsDocs, fyOfMillis, markerId } from '../lib/delivery-stats-rules.mjs';
import type { CommissionRecord, Order } from '../lib/types';

/**
 * M6.3 D2 — the delivery statistics hook (plan A2, Rev 4; SI-21).
 *
 * `deliverOrderInTxn` now ends with `recordDeliveryStats`: a per-order marker,
 * the buyer's first delivery, and the seller's delivered-sales totals. These
 * tests run the real delivery path on the in-memory fake.
 */

const USERS: Record<string, Data> = {
  buyer1: { roles: ['client'], status: 'active' },
  seller1: { roles: ['client'], status: 'active' },
  admin1: { roles: ['admin'], status: 'active' },
};

const order = (over: Data = {}): Data => ({
  buyerId: 'buyer1',
  sellerId: 'seller1',
  status: 'paid',
  deliveryStatus: 'shipped',
  items: [{ productId: 'p1', nameSnapshot: 'Seed', pricePaiseSnapshot: 1000, qty: 3 }],
  amountPaise: 3000,
  ...over,
});

function seed() {
  fake.reset();
  fake.tokens = { buyer_token: 'buyer1', admin_token: 'admin1' };
  for (const [uid, data] of Object.entries(USERS)) fake.seed(`users/${uid}`, data);
  fake.seed('orders/o1', order());
  fake.seed('orders/o2', order({ amountPaise: 4500 }));
  fake.seed('commissions/comm_o1_seller1', { orderId: 'o1', recipientId: 'seller1', amountPaise: 180, status: 'pending' });
  fake.seed('commissions/comm_o1_sponsor1', { orderId: 'o1', recipientId: 'sponsor1', amountPaise: 120, status: 'pending' });
}

const confirm = (orderId: string, token = 'buyer_token') =>
  POST(
    new Request('http://localhost/api/orders/update-delivery', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ orderId, deliveryStatus: 'delivered' }),
    })
  );

/** The real FieldValue sentinels the hook writes, read back as plain numbers where possible. */
const incrementOf = (v: unknown): number | null => {
  const o = v as { operand?: number; __increment?: number } | null;
  return o && typeof o === 'object' ? (o.operand ?? o.__increment ?? null) : null;
};

const committedTo = (path: string) => fake.committed.filter((w) => w.path === path);

beforeEach(seed);

describe('the first delivery', () => {
  it('writes the marker, the buyer\'s first delivery and the seller\'s totals', async () => {
    expect((await confirm('o1')).status).toBe(200);

    const marker = committedTo('deliveryStats/order_o1');
    expect(marker).toHaveLength(1);
    expect(marker[0].op).toBe('set');
    expect({ ...marker[0].data, createdAt: 'TS' }).toEqual({
      orderId: 'o1',
      buyerId: 'buyer1',
      sellerId: 'seller1',
      amountPaise: 3000,
      // M6.4 E4 (pre-approved, plan §6.2): the marker records the delivery's financial year.
      fy: fyOfMillis(Date.now()),
      createdAt: 'TS',
    });

    const activity = committedTo('memberActivity/buyer1');
    expect(activity).toHaveLength(1);
    expect(activity[0].data.firstOrderId).toBe('o1');
    expect(activity[0].data.firstDeliveredAt).toBeDefined();

    const totals = committedTo('sellerTotals/seller1');
    expect(totals).toHaveLength(1);
    expect(totals[0].merge).toBe(true);
    expect(incrementOf(totals[0].data.deliveredSalesPaise)).toBe(3000);
    expect(incrementOf(totals[0].data.deliveredOrders)).toBe(1);
    expect(totals[0].data.updatedAt).toBeDefined();
  });

  it('reads the marker, then the buyer\'s activity, after every existing read and before any write', async () => {
    await confirm('o1');
    const log = fake.txnLog();
    const markerRead = log.indexOf('txn-get:deliveryStats/order_o1');
    const activityRead = log.indexOf('txn-get:memberActivity/buyer1');
    const firstWrite = log.findIndex((l) => !l.startsWith('txn-'));
    expect(markerRead).toBeGreaterThan(log.indexOf('txn-get:walletTransactions/wallet_txn_comm_comm_o1_sponsor1'));
    expect(activityRead).toBe(markerRead + 1);
    expect(firstWrite).toBe(activityRead + 1);
  });
});

describe('a buyer\'s second delivered order', () => {
  it('does not change their memberActivity, and adds to the seller\'s totals', async () => {
    await confirm('o1');
    const firstActivity = fake.docs.get('memberActivity/buyer1');
    fake.committed.length = 0;

    expect((await confirm('o2')).status).toBe(200);
    expect(committedTo('memberActivity/buyer1')).toEqual([]);
    expect(fake.docs.get('memberActivity/buyer1')).toEqual(firstActivity);
    expect(committedTo('deliveryStats/order_o2')).toHaveLength(1);
    expect(incrementOf(committedTo('sellerTotals/seller1')[0].data.deliveredSalesPaise)).toBe(4500);
  });
});

describe('idempotent per order', () => {
  it('a repeated call for the same order writes nothing', async () => {
    fake.seed('deliveryStats/order_o1', { orderId: 'o1' });
    const before = fake.committed.length;
    const write = await db.runTransaction(async (t: FakeTxn) =>
      recordDeliveryStats(
        t as unknown as FirebaseFirestore.Transaction,
        db as unknown as FirebaseFirestore.Firestore,
        { id: 'o1', ...order(), deliveryStatus: 'delivered' } as unknown as Order
      )
    );
    expect(write).toBeNull();
    expect(fake.committed.length).toBe(before);
    // Only the marker was read: nothing else is needed to decide.
    expect(fake.txnLog()).toEqual(['txn-get:deliveryStats/order_o1']);
  });
});

describe('an incomplete order (plan Rev 4)', () => {
  it.each([
    ['no buyerId', { buyerId: undefined }, 'missing-buyerId'],
    ['no sellerId', { sellerId: '' }, 'missing-sellerId'],
    ['a fractional amountPaise', { amountPaise: 10.5 }, 'invalid-amountPaise'],
    ['a negative amountPaise', { amountPaise: -1 }, 'invalid-amountPaise'],
    ['no amountPaise', { amountPaise: undefined }, 'invalid-amountPaise'],
  ])('%s: only the skipped marker is written, and delivery still succeeds', async (_name, over, reason) => {
    fake.seed('orders/o_bad', order(over as Data));
    fake.seed('commissions/comm_o_bad_seller1', { orderId: 'o_bad', recipientId: 'seller1', amountPaise: 50, status: 'pending' });
    // The buyer confirms, or (with no buyer on the order) an admin does.
    const token = 'buyerId' in (over as Data) ? 'admin_token' : 'buyer_token';
    expect((await confirm('o_bad', token)).status).toBe(200);

    expect(fake.docs.get('orders/o_bad')?.deliveryStatus).toBe('delivered');
    expect(fake.docs.get('commissions/comm_o_bad_seller1')?.status).toBe('available');
    const marker = committedTo('deliveryStats/order_o_bad');
    expect(marker).toHaveLength(1);
    expect({ ...marker[0].data, createdAt: 'TS' }).toEqual({ skipped: true, reason, createdAt: 'TS' });
    expect(fake.committed.some((w) => /^(memberActivity|sellerTotals|sellerYearTotals)\//.test(w.path))).toBe(false);
    expect(fake.txnLog().some((l) => l.startsWith('txn-get:memberActivity/'))).toBe(false);
  });

  it('a zero amount is a valid order: counted with 0 paise', () => {
    expect(classifyDeliveredOrder({ buyerId: 'b', sellerId: 's', amountPaise: 0 })).toEqual({
      counted: true,
      buyerId: 'b',
      sellerId: 's',
      amountPaise: 0,
    });
  });

  it('a slash in an id is not a usable id', () => {
    expect(classifyDeliveredOrder({ buyerId: 'a/b', sellerId: 's', amountPaise: 1 })).toEqual({
      counted: false,
      reason: 'missing-buyerId',
    });
  });
});

describe('the shared rules (lib/delivery-stats-rules.mjs)', () => {
  it('the marker id and the document shapes', () => {
    expect(markerId('o9')).toBe('order_o9');
    const inc = (n: number) => `+${n}`;
    expect(
      deliveryStatsDocs('o9', classifyDeliveredOrder({ buyerId: 'b', sellerId: 's', amountPaise: 700 }), {
        now: 'NOW',
        firstDeliveredAt: 'FIRST',
        increment: inc,
        fy: 'FY2025-26',
      })
    ).toEqual({
      // M6.4 E4 (pre-approved, plan §6.2): the marker's fy and the year totals.
      marker: { orderId: 'o9', buyerId: 'b', sellerId: 's', amountPaise: 700, fy: 'FY2025-26', createdAt: 'NOW' },
      activity: { firstDeliveredAt: 'FIRST', firstOrderId: 'o9' },
      totals: { deliveredSalesPaise: inc(700), deliveredOrders: inc(1), updatedAt: 'NOW' },
      yearTotals: { fy: 'FY2025-26', sellerId: 's', deliveredSalesPaise: inc(700), deliveredOrders: inc(1), updatedAt: 'NOW' },
    });
  });
});

/**
 * `deliverOrderInTxn` as it stood before D2 (the v0.4.2 body, without the new
 * hook): the reference the commission and wallet writes must still match.
 */
async function beforeD2(
  t: FirebaseFirestore.Transaction,
  orderId: string,
  orderRef: FirebaseFirestore.DocumentReference,
  txnOrderDoc: FirebaseFirestore.DocumentSnapshot,
  txnOrderData: FirebaseFirestore.DocumentData
) {
  const commissionsSnap = await t.get(
    db.collection('commissions').where('orderId', '==', orderId).where('status', '==', 'pending') as unknown as FirebaseFirestore.Query
  );
  const writes: (() => void)[] = [];
  writes.push(() => {
    t.update(orderRef, {
      deliveryStatus: 'delivered',
      updatedAt: FakeFieldValue.serverTimestamp(),
      deliveredAt: FakeFieldValue.serverTimestamp(),
      deliveredBy: 'buyer',
      deliveredByUid: 'buyer1',
    });
  });
  for (const doc of commissionsSnap.docs) {
    const commData = doc.data() as FirebaseFirestore.DocumentData;
    commData.id = doc.id;
    commData.status = 'available';
    writes.push(() => {
      t.update(doc.ref, { status: 'available', availableAt: FakeFieldValue.serverTimestamp() });
    });
    const commWrite = await creditCommissionToWallet(t, db as unknown as FirebaseFirestore.Firestore, commData as CommissionRecord);
    if (commWrite) writes.push(commWrite);
  }
  void txnOrderDoc;
  void txnOrderData;
  for (const w of writes) w();
}

describe('commissions and wallet credits are unchanged', () => {
  async function runWith(
    impl: (t: FirebaseFirestore.Transaction, ref: FirebaseFirestore.DocumentReference, snap: FirebaseFirestore.DocumentSnapshot, data: FirebaseFirestore.DocumentData) => Promise<void>
  ) {
    seed();
    await db.runTransaction(async (t: FakeTxn) => {
      const ref = new FakeRef('orders', 'o1');
      const snap = await t.get(ref);
      await impl(
        t as unknown as FirebaseFirestore.Transaction,
        ref as unknown as FirebaseFirestore.DocumentReference,
        snap as unknown as FirebaseFirestore.DocumentSnapshot,
        snap.data() as FirebaseFirestore.DocumentData
      );
    });
    return fake.committed.map((w) => ({ ...w }));
  }

  it('every write that isn\'t delivery statistics is identical to before, in the same order', async () => {
    const before = await runWith((t, ref, snap, data) => beforeD2(t, 'o1', ref, snap, data));
    const after = await runWith((t, ref, snap, data) =>
      deliverOrderInTxn(t, { orderId: 'o1', orderRef: ref, txnOrderDoc: snap, txnOrderData: data }, { deliveredBy: 'buyer', deliveredByUid: 'buyer1' })
    );
    // M6.4 E4 (pre-approved, plan §6.2): sellerYearTotals is the fourth statistics write.
    const withoutStats = after.filter((w) => !/^(deliveryStats|memberActivity|sellerTotals|sellerYearTotals)\//.test(w.path));
    expect(withoutStats).toEqual(before);
    expect(after.slice(-4).map((w) => w.path)).toEqual([
      'deliveryStats/order_o1',
      'memberActivity/buyer1',
      'sellerTotals/seller1',
      `sellerYearTotals/${fyOfMillis(Date.now())}_seller1`,
    ]);
    // The wallet credits themselves.
    expect(withoutStats.filter((w) => w.path.startsWith('walletTransactions/')).map((w) => w.path)).toEqual([
      'walletTransactions/wallet_txn_comm_comm_o1_seller1',
      'walletTransactions/wallet_txn_comm_comm_o1_sponsor1',
    ]);
  });
});

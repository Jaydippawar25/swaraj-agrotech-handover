import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { fake, db, FakeRef, FakeTxn, FieldValue, type Data } from './helpers/fake-firestore';

vi.mock('@/lib/firebase-admin', async () => await import('./helpers/fake-firestore'));

import { POST } from '../app/api/orders/update-delivery/route';
import { deliverOrderInTxn } from '../lib/delivery-server';
import { creditCommissionToWallet } from '../lib/wallet-server';
import type { CommissionRecord, Order } from '../lib/types';

/**
 * M5.2 B4 — `POST /api/orders/update-delivery` under P4 (plan §4.1, SI-11).
 *
 * - The actor is derived on the server; the seller can mark shipped but never
 *   delivered, even when the seller also holds an admin role.
 * - The delivered path now lives in `lib/delivery-server.ts`. The last block
 *   runs a verbatim copy of the v0.3.4 branch and the extracted function on the
 *   same data, and requires the same reads and writes in the same order.
 */

const USERS: Record<string, Data> = {
  buyer1: { roles: ['client'], status: 'active' },
  seller1: { roles: ['client'], status: 'active' },
  selleradmin: { roles: ['admin', 'client'], status: 'active' },
  admin1: { roles: ['admin'], status: 'active' },
  stranger: { roles: ['client'], status: 'active' },
};

const TOKENS: Record<string, string> = {
  buyer_token: 'buyer1',
  seller_token: 'seller1',
  selleradmin_token: 'selleradmin',
  admin_token: 'admin1',
  stranger_token: 'stranger',
};

const order = (sellerId: string, deliveryStatus: string): Data => ({
  buyerId: 'buyer1',
  sellerId,
  status: 'paid',
  deliveryStatus,
  items: [{ productId: 'p1', nameSnapshot: 'Seed', pricePaiseSnapshot: 1000, qty: 3 }],
  amountPaise: 3000,
});

function seed() {
  fake.reset();
  fake.tokens = { ...TOKENS };
  for (const [uid, data] of Object.entries(USERS)) fake.seed(`users/${uid}`, data);
  fake.seed('orders/o_pending', order('seller1', 'pending'));
  fake.seed('orders/o_shipped', order('seller1', 'shipped'));
  fake.seed('orders/o_self', order('selleradmin', 'shipped'));
  fake.seed('orders/o_self_pending', order('selleradmin', 'pending'));
  fake.seed('commissions/comm_o_shipped_seller1', {
    orderId: 'o_shipped', recipientId: 'seller1', amountPaise: 180, status: 'pending',
  });
  fake.seed('commissions/comm_o_shipped_sponsor1', {
    orderId: 'o_shipped', recipientId: 'sponsor1', amountPaise: 120, status: 'pending',
  });
}

const call = (token: string, body: Data) =>
  POST(
    new Request('http://localhost/api/orders/update-delivery', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    })
  );

beforeEach(seed);

describe('update-delivery — who may deliver (SI-11)', () => {
  it('the seller marking their own shipped order delivered → 403, no writes', async () => {
    const res = await call('seller_token', { orderId: 'o_shipped', deliveryStatus: 'delivered' });
    expect(res.status).toBe(403);
    expect((await res.json()).error).toMatch(/seller cannot mark their own order delivered/);
    expect(fake.committed).toEqual([]);
  });

  it('a seller who also holds an admin role is still the seller → 403, no writes', async () => {
    const res = await call('selleradmin_token', { orderId: 'o_self', deliveryStatus: 'delivered' });
    expect(res.status).toBe(403);
    expect(fake.committed).toEqual([]);
  });

  it('the buyer cannot mark an order shipped → 403, no writes', async () => {
    const res = await call('buyer_token', { orderId: 'o_pending', deliveryStatus: 'shipped' });
    expect(res.status).toBe(403);
    expect(fake.committed).toEqual([]);
  });

  it('a caller with no relation to the order → 403, no writes', async () => {
    const res = await call('stranger_token', { orderId: 'o_shipped', deliveryStatus: 'delivered' });
    expect(res.status).toBe(403);
    expect(fake.committed).toEqual([]);
  });

  it('a bad sequence is 400 even for a permitted actor (buyer, pending → delivered)', async () => {
    const res = await call('buyer_token', { orderId: 'o_pending', deliveryStatus: 'delivered' });
    expect(res.status).toBe(400);
    expect(fake.committed).toEqual([]);
  });

  it('nothing in the body chooses the actor: a seller claiming to be the buyer is still refused', async () => {
    const res = await call('seller_token', {
      orderId: 'o_shipped', deliveryStatus: 'delivered', actor: 'buyer', deliveredBy: 'buyer',
    });
    expect(res.status).toBe(403);
    expect(fake.committed).toEqual([]);
  });
});

describe('update-delivery — shipping', () => {
  it('the seller marks shipped: deliveryStatus, updatedAt and shippedAt, nothing else', async () => {
    const res = await call('seller_token', { orderId: 'o_pending', deliveryStatus: 'shipped' });
    expect(res.status).toBe(200);
    expect(fake.committed).toEqual([
      {
        op: 'update',
        path: 'orders/o_pending',
        data: { deliveryStatus: 'shipped', updatedAt: 'TIMESTAMP', shippedAt: 'TIMESTAMP' },
      },
    ]);
  });

  it('a seller who is an admin may still ship their own order', async () => {
    const res = await call('selleradmin_token', { orderId: 'o_self_pending', deliveryStatus: 'shipped' });
    expect(res.status).toBe(200);
  });

  it('an admin may mark shipped', async () => {
    const res = await call('admin_token', { orderId: 'o_pending', deliveryStatus: 'shipped' });
    expect(res.status).toBe(200);
  });
});

// M6.4 E4 (pre-approved, plan §6.2): the delivery's financial year comes from
// the server clock, so these blocks fix it (25 Oct 2026 → FY2026-27).
const fixClock = () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-10-25T06:00:00Z'));
  });
  afterEach(() => {
    vi.useRealTimers();
  });
};

describe('update-delivery — confirming delivery', () => {
  fixClock();
  const EXPECTED_SEQUENCE = [
    'txn-get:users/buyer1',
    'txn-get:orders/o_shipped',
    'txn-query:commissions?orderId==o_shipped&status==pending',
    'txn-get:walletTransactions/wallet_txn_comm_comm_o_shipped_seller1',
    'txn-get:walletTransactions/wallet_txn_comm_comm_o_shipped_sponsor1',
    // M6.3 D5 (pre-approved): the four units-sold reward reads removed.
    // M6.3 D2 (pre-approved, plan §6.2 Rev 4): the delivery statistics hook.
    'txn-get:deliveryStats/order_o_shipped',
    'txn-get:memberActivity/buyer1',
    'update:orders/o_shipped',
    'update:commissions/comm_o_shipped_seller1',
    'set:walletTransactions/wallet_txn_comm_comm_o_shipped_seller1',
    'set:wallets/seller1',
    'update:commissions/comm_o_shipped_sponsor1',
    'set:walletTransactions/wallet_txn_comm_comm_o_shipped_sponsor1',
    'set:wallets/sponsor1',
    // M6.3 D5 (pre-approved): the three units-sold reward writes removed.
    // M6.3 D2 (pre-approved): the hook's writes, after every existing write.
    'set:deliveryStats/order_o_shipped',
    'set:memberActivity/buyer1',
    'set:sellerTotals/seller1',
    // M6.4 E4 (pre-approved, plan §6.2): the year totals, after sellerTotals.
    'set:sellerYearTotals/FY2026-27_seller1',
  ];

  it('the buyer confirms: the caller read first, every read before any write, the full credit path', async () => {
    const res = await call('buyer_token', { orderId: 'o_shipped', deliveryStatus: 'delivered' });
    expect(res.status).toBe(200);
    expect(fake.txnLog()).toEqual(EXPECTED_SEQUENCE);

    const orderUpdate = fake.committed.find((w) => w.path === 'orders/o_shipped');
    expect(orderUpdate?.data).toEqual({
      deliveryStatus: 'delivered',
      updatedAt: 'TIMESTAMP',
      deliveredAt: 'TIMESTAMP',
      deliveredBy: 'buyer',
      deliveredByUid: 'buyer1',
    });
    expect(fake.docs.get('commissions/comm_o_shipped_seller1')?.status).toBe('available');
    expect(fake.docs.get('commissions/comm_o_shipped_sponsor1')?.status).toBe('available');
  });

  it('an admin confirms on the buyer’s behalf: the same writes, deliveredBy "admin"', async () => {
    const res = await call('admin_token', { orderId: 'o_shipped', deliveryStatus: 'delivered' });
    expect(res.status).toBe(200);
    // v0.5.1 fix 4 (pre-approved): an admin's confirm also reads the order's
    // commissions (any status), after the order and before the delivery path.
    const adminSequence = EXPECTED_SEQUENCE.map((l) => l.replace('users/buyer1', 'users/admin1'));
    adminSequence.splice(2, 0, 'txn-query:commissions?orderId==o_shipped');
    expect(fake.txnLog()).toEqual(adminSequence);
    const orderUpdate = fake.committed.find((w) => w.path === 'orders/o_shipped');
    expect(orderUpdate?.data).toMatchObject({ deliveredBy: 'admin', deliveredByUid: 'admin1' });
  });

  it('a second confirm is refused (400) and writes nothing more', async () => {
    await call('buyer_token', { orderId: 'o_shipped', deliveryStatus: 'delivered' });
    const before = fake.committed.length;
    const res = await call('buyer_token', { orderId: 'o_shipped', deliveryStatus: 'delivered' });
    expect(res.status).toBe(400);
    expect(fake.committed.length).toBe(before);
  });
});

/**
 * The v0.3.4 `delivered` branch of update-delivery, copied verbatim (only
 * re-indented and wrapped in a function). It is the reference the extracted
 * `deliverOrderInTxn` must match read for read and write for write.
 */
async function v034DeliveredBranch(
  t: FirebaseFirestore.Transaction,
  orderId: string,
  orderRef: FirebaseFirestore.DocumentReference,
  txnOrderDoc: FirebaseFirestore.DocumentSnapshot,
  txnOrderData: FirebaseFirestore.DocumentData
) {
  // Process delivery, commissions, wallet, and rewards atomically
  const commissionsQuery = db.collection("commissions")
    .where("orderId", "==", orderId)
    .where("status", "==", "pending") as unknown as FirebaseFirestore.Query;
  const commissionsSnap = await t.get(commissionsQuery);

  const writes: (() => void)[] = [];

  writes.push(() => {
    t.update(orderRef, {
      deliveryStatus: "delivered",
      updatedAt: FieldValue.serverTimestamp()
    });
  });

  for (const doc of commissionsSnap.docs) {
    const commData = doc.data() as FirebaseFirestore.DocumentData;
    commData.id = doc.id;
    commData.status = "available"; // for the helper logic

    writes.push(() => {
      t.update(doc.ref, {
        status: "available",
        availableAt: FieldValue.serverTimestamp()
      });
    });

    const commWrite = await creditCommissionToWallet(t, db as unknown as FirebaseFirestore.Firestore, commData as CommissionRecord);
    if (commWrite) writes.push(commWrite);
  }

  const orderWithId = { id: txnOrderDoc.id, ...txnOrderData, deliveryStatus: "delivered" } as unknown as Order;
  // M6.3 D5: the units-sold reward credit is removed from
  // the reference as from the delivery path itself.
  void orderWithId;

  for (const w of writes) {
    w();
  }
}

describe('lib/delivery-server — the extracted path equals the v0.3.4 branch', () => {
  fixClock();
  async function runWith(
    impl: (
      t: FirebaseFirestore.Transaction,
      orderRef: FirebaseFirestore.DocumentReference,
      snap: FirebaseFirestore.DocumentSnapshot,
      data: FirebaseFirestore.DocumentData
    ) => Promise<void>
  ) {
    seed();
    await db.runTransaction(async (t: FakeTxn) => {
      const orderRef = new FakeRef('orders', 'o_shipped');
      const snap = await t.get(orderRef);
      await impl(
        t as unknown as FirebaseFirestore.Transaction,
        orderRef as unknown as FirebaseFirestore.DocumentReference,
        snap as unknown as FirebaseFirestore.DocumentSnapshot,
        snap.data() as FirebaseFirestore.DocumentData
      );
    });
    return { log: [...fake.txnLog()], committed: fake.committed.map((w) => ({ ...w })) };
  }

  it('same reads, same order, same writes; the order update only gains the three delivery fields', async () => {
    const legacy = await runWith((t, ref, snap, data) => v034DeliveredBranch(t, 'o_shipped', ref, snap, data));
    const extracted = await runWith((t, ref, snap, data) =>
      deliverOrderInTxn(
        t,
        { orderId: 'o_shipped', orderRef: ref, txnOrderDoc: snap, txnOrderData: data },
        { deliveredBy: 'buyer', deliveredByUid: 'buyer1' }
      )
    );

    // M6.3 D2 (pre-approved, plan §6.2 Rev 4): the comparison leaves the new
    // delivery-statistics entries out; every existing entry keeps its content
    // and order. The hook's reads come after every legacy read, and its writes
    // after every legacy write.
    // M6.4 E4 (pre-approved, plan §6.2): sellerYearTotals is a statistics write too.
    const isStats = (path: string) => /^(deliveryStats|memberActivity|sellerTotals|sellerYearTotals)\//.test(path);
    const isStatsLine = (line: string) => isStats(line.slice(line.indexOf(':') + 1));
    const lastRead = (log: string[]) => log.reduce((at, l, i) => (l.startsWith('txn-') ? i : at), -1);
    const firstWrite = (log: string[]) => log.findIndex((l) => !l.startsWith('txn-'));
    const statsLines = extracted.log.filter(isStatsLine);
    expect(statsLines).toEqual([
      'txn-get:deliveryStats/order_o_shipped',
      'txn-get:memberActivity/buyer1',
      'set:deliveryStats/order_o_shipped',
      'set:memberActivity/buyer1',
      'set:sellerTotals/seller1',
      'set:sellerYearTotals/FY2026-27_seller1',
    ]);
    const legacyOnly = extracted.log.filter((l) => !isStatsLine(l));
    expect(extracted.log.slice(0, lastRead(extracted.log) + 1).filter((l) => !isStatsLine(l))).toEqual(
      legacy.log.slice(0, lastRead(legacy.log) + 1)
    );
    expect(firstWrite(extracted.log)).toBe(lastRead(extracted.log) + 1);
    expect(extracted.log.slice(-4).every(isStatsLine)).toBe(true);
    extracted.committed = extracted.committed.filter((w) => !isStats(w.path));
    extracted.log = legacyOnly;

    expect(extracted.log).toEqual(legacy.log);
    expect(extracted.committed.length).toBe(legacy.committed.length);

    extracted.committed.forEach((w, i) => {
      const old = legacy.committed[i];
      expect([w.op, w.path, w.merge]).toEqual([old.op, old.path, old.merge]);
      if (w.path === 'orders/o_shipped') {
        expect(w.data).toEqual({
          ...old.data,
          deliveredAt: 'TIMESTAMP',
          deliveredBy: 'buyer',
          deliveredByUid: 'buyer1',
        });
      } else {
        expect(w.data).toEqual(old.data);
      }
    });
  });
});

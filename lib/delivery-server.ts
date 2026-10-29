import { db, FieldValue } from "@/lib/firebase-admin";
import type { CommissionRecord, Order } from "@/lib/types";
import { creditCommissionToWallet } from "@/lib/wallet-server";
import { recordDeliveryStats } from "@/lib/delivery-stats-server";

/**
 * M5.2 P4 — the one delivery path, shared by `POST /api/orders/update-delivery`
 * and `POST /api/admin/orders/release-due`.
 *
 * This is the `delivered` branch of update-delivery as it stood at v0.3.4,
 * moved here: the same reads in the same order (the pending commissions query,
 * then per commission `creditCommissionToWallet`, then `recordDeliveryStats`
 * for the M6.3 delivery statistics), and the writes applied together at the
 * end. The M5 units-sold reward credit was removed in M6.3 D5.
 * The only addition is three fields on the order update: `deliveredAt`,
 * `deliveredBy` and `deliveredByUid`.
 *
 * The caller must already have read the caller (SI-7, first) and the order in
 * this transaction, and validated both the sequence and the actor.
 */

export type DeliveredBy = "buyer" | "admin" | "system";

export async function deliverOrderInTxn(
  t: FirebaseFirestore.Transaction,
  order: {
    orderId: string;
    orderRef: FirebaseFirestore.DocumentReference;
    txnOrderDoc: FirebaseFirestore.DocumentSnapshot;
    txnOrderData: FirebaseFirestore.DocumentData;
  },
  delivery: { deliveredBy: DeliveredBy; deliveredByUid: string }
): Promise<void> {
  const { orderId, orderRef, txnOrderDoc, txnOrderData } = order;

  // Process delivery, commissions, wallet, and rewards atomically
  const commissionsQuery = db.collection("commissions")
    .where("orderId", "==", orderId)
    .where("status", "==", "pending");
  const commissionsSnap = await t.get(commissionsQuery);

  const writes: (() => void)[] = [];

  writes.push(() => {
    t.update(orderRef, {
      deliveryStatus: "delivered",
      updatedAt: FieldValue.serverTimestamp(),
      deliveredAt: FieldValue.serverTimestamp(),
      deliveredBy: delivery.deliveredBy,
      deliveredByUid: delivery.deliveredByUid,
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

    const commWrite = await creditCommissionToWallet(t, db, commData as CommissionRecord);
    if (commWrite) writes.push(commWrite);
  }

  const orderWithId = { id: txnOrderDoc.id, ...txnOrderData, deliveryStatus: "delivered" } as unknown as Order;
  const statsWrite = await recordDeliveryStats(t, db, orderWithId);
  if (statsWrite) writes.push(statsWrite);

  for (const w of writes) {
    w();
  }
}

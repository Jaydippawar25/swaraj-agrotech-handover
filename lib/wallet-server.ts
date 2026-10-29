import { FieldValue } from "firebase-admin/firestore";
import type { CommissionRecord } from "./types";

/**
 * Atomically credits an available commission to a user's wallet.
 * Must be called within a Firestore transaction.
 * Returns a function containing the writes to be executed after all reads.
 */
export async function creditCommissionToWallet(
  t: FirebaseFirestore.Transaction,
  db: FirebaseFirestore.Firestore,
  commission: CommissionRecord
): Promise<(() => void) | null> {
  if (commission.status !== "available") {
    throw new Error(`Cannot credit wallet for commission status: ${commission.status}`);
  }
  if (commission.amountPaise <= 0) {
    return null; // Nothing to credit
  }

  const walletTxnId = `wallet_txn_comm_${commission.id}`;
  const walletTxnRef = db.collection("walletTransactions").doc(walletTxnId);
  const walletTxnDoc = await t.get(walletTxnRef);

  if (walletTxnDoc.exists) {
    // Idempotent: already credited
    return null;
  }

  return () => {
    // Create WalletTransaction
    t.set(walletTxnRef, {
      id: walletTxnId,
      userId: commission.recipientId,
      type: "commission",
      amountPaise: commission.amountPaise,
      referenceId: commission.id,
      createdAt: FieldValue.serverTimestamp(),
    });

    // Credit Wallet
    const walletRef = db.collection("wallets").doc(commission.recipientId);
    t.set(
      walletRef,
      {
        id: commission.recipientId,
        balancePaise: FieldValue.increment(commission.amountPaise),
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
  };
}

/**
 * M6.3 B5 — the one helper for every other wallet credit: rank rewards
 * (`rank_reward`) and Special admin pool shares (`admin_pool`).
 * Must be called within a Firestore transaction, after the caller's own reads.
 * Returns a function containing the writes to be executed after all reads, or
 * null when the entry already exists.
 *
 * Read-before-write on `walletTransactions/{id}` with a deterministic id chosen
 * by the caller (`wallet_txn_rank_{uid}_{stepId}`,
 * `wallet_txn_adminpool_{yyyy-mm}_{uid}`), so a credit happens exactly once
 * (SI-23). The writes are exactly `creditCommissionToWallet`'s: the
 * transaction document, then `wallets/{userId}.balancePaise` incremented.
 * `label` is an optional display snapshot (the rank name, the pool month).
 */
export async function creditWalletEntry(
  t: FirebaseFirestore.Transaction,
  db: FirebaseFirestore.Firestore,
  entry: {
    id: string;
    userId: string;
    type: "rank_reward" | "admin_pool";
    amountPaise: number;
    referenceId: string;
    label?: string;
  }
): Promise<(() => void) | null> {
  if (entry.type !== "rank_reward" && entry.type !== "admin_pool") {
    throw new Error(`Cannot credit a wallet entry of type: ${String(entry.type)}`);
  }
  if (!Number.isSafeInteger(entry.amountPaise) || entry.amountPaise <= 0) {
    throw new Error(`A wallet entry needs a whole number of paise above 0, got: ${entry.amountPaise}`);
  }
  for (const [field, value] of [["id", entry.id], ["userId", entry.userId], ["referenceId", entry.referenceId]] as const) {
    if (typeof value !== "string" || value.length === 0 || value.includes("/")) {
      throw new Error(`A wallet entry needs a valid ${field}.`);
    }
  }

  const walletTxnRef = db.collection("walletTransactions").doc(entry.id);
  const walletTxnDoc = await t.get(walletTxnRef);

  if (walletTxnDoc.exists) {
    // Idempotent: already credited
    return null;
  }

  return () => {
    // Create WalletTransaction
    t.set(walletTxnRef, {
      id: entry.id,
      userId: entry.userId,
      type: entry.type,
      amountPaise: entry.amountPaise,
      referenceId: entry.referenceId,
      ...(entry.label !== undefined ? { label: entry.label } : {}),
      createdAt: FieldValue.serverTimestamp(),
    });

    // Credit Wallet
    const walletRef = db.collection("wallets").doc(entry.userId);
    t.set(
      walletRef,
      {
        id: entry.userId,
        balancePaise: FieldValue.increment(entry.amountPaise),
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
  };
}

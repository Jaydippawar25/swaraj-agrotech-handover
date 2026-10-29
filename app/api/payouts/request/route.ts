import { NextResponse } from "next/server";
import { db, FieldValue } from "@/lib/firebase-admin";
import {
  callerErrorResponse,
  loadCaller,
  requireActiveCallerInTxn,
} from "@/lib/server-guards";

export async function POST(request: Request) {
  try {
    // Fast-fail pre-check. The authoritative check is inside the transaction (SI-7).
    const caller = await loadCaller(request);
    if (!caller.ok) return caller.response;
    const uid = caller.uid;

    // v0.5.3 fix 6: the body's shape, before anything else. Its two fields
    // keep their own worded checks below: `amountPaise` a whole number of paise
    // above 0 ("Invalid amount"), `idempotencyKey` absent or a short safe
    // string (INVALID_IDEMPOTENCY_KEY).
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    }
    if (typeof body !== "object" || body === null || Array.isArray(body)) {
      return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    }
    const { amountPaise, idempotencyKey } = body as { amountPaise?: unknown; idempotencyKey?: unknown };

    if (!amountPaise || typeof amountPaise !== 'number' || amountPaise <= 0 || !Number.isInteger(amountPaise)) {
      return NextResponse.json({ error: "Invalid amount" }, { status: 400 });
    }

    // P2 (M5.1c §4.12, closes I-10). The key becomes part of a document ID
    // (`req_{key}`), so it has to be constrained before it is used: a `/` would
    // change the document path, and an unbounded string would make an unbounded
    // ID. Validated here, so a bad key never opens a transaction. An absent key
    // keeps today's behaviour — a generated ID and no idempotency.
    if (idempotencyKey !== undefined && idempotencyKey !== null) {
      if (typeof idempotencyKey !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(idempotencyKey)) {
        return NextResponse.json(
          {
            error: "idempotencyKey must be 1-128 characters of letters, digits, hyphen or underscore.",
            code: "INVALID_IDEMPOTENCY_KEY",
          },
          { status: 400 }
        );
      }
    }

    const result = await db.runTransaction(async (t) => {
      // SI-7: first read in the transaction, before any write and before the
      // idempotency probe — so a caller suspended mid-flight does not get an
      // idempotent "success" either.
      await requireActiveCallerInTxn(t, uid);

      // 1. Idempotency Check
      const targetPayoutId = idempotencyKey ? `req_${idempotencyKey}` : db.collection("payouts").doc().id;
      const payoutRef = db.collection("payouts").doc(targetPayoutId);

      const existingPayoutDoc = await t.get(payoutRef);
      if (existingPayoutDoc.exists) {
        // P2: the key is caller-supplied and the ID derives from it, so another
        // user's key would otherwise return *their* payout to this caller —
        // leaking its existence and amount, and reporting someone else's
        // withdrawal as this one's success. Refuse instead, with no writes.
        if (existingPayoutDoc.data()?.userId !== uid) {
          throw new Error("IDEMPOTENCY_KEY_CONFLICT");
        }
        // Idempotent return - already processed
        return { payoutId: payoutRef.id, existing: true };
      }

      // 2. Bank details (M5.1b §7.4, decision Q4a). A withdrawal has to have
      // somewhere to go, so a payout cannot be requested before the account is
      // on file. Read after the idempotency probe so a retry of an already
      // recorded payout still returns that payout, even if the bank details
      // were removed since.
      const bankSnap = await t.get(db.collection("bankAccounts").doc(uid));
      if (!bankSnap.exists) {
        throw new Error("BANK_DETAILS_REQUIRED");
      }
      const bank = bankSnap.data() ?? {};

      // Q4b / Q5: the payout records a **masked** destination, taken at request
      // time so a later bank change cannot rewrite the history of a payout
      // already in flight. `accountNumber` is deliberately not read here: the
      // full number never enters a payout document.
      const bankSnapshot = {
        holderName: typeof bank.holderName === "string" ? bank.holderName : null,
        ifsc: typeof bank.ifsc === "string" ? bank.ifsc : null,
        last4: typeof bank.last4 === "string" ? bank.last4 : null,
      };

      const walletRef = db.collection("wallets").doc(uid);
      const walletDoc = await t.get(walletRef);

      if (!walletDoc.exists) {
        throw new Error("Wallet not found");
      }

      const balancePaise = walletDoc.data()!.balancePaise || 0;
      if (balancePaise < amountPaise) {
        throw new Error("Insufficient balance");
      }

      const walletTxnRef = db.collection("walletTransactions").doc(`wallet_txn_payout_${payoutRef.id}`);

      t.update(walletRef, {
        balancePaise: FieldValue.increment(-amountPaise),
        updatedAt: FieldValue.serverTimestamp()
      });

      t.set(payoutRef, {
        id: payoutRef.id,
        userId: uid,
        amountPaise,
        status: "completed",
        bankSnapshot,
        completedAt: FieldValue.serverTimestamp(),
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp()
      });

      t.set(walletTxnRef, {
        id: walletTxnRef.id,
        userId: uid,
        type: "withdrawal",
        amountPaise: -amountPaise,
        referenceId: payoutRef.id,
        createdAt: FieldValue.serverTimestamp()
      });

      return { payoutId: payoutRef.id, existing: false };
    });

    if (result.existing) {
      return NextResponse.json({ success: true, payoutId: result.payoutId, message: "Payout already requested" });
    }

    return NextResponse.json({ success: true, payoutId: result.payoutId, message: "Payout requested" });
  } catch (error: unknown) {
    const mapped = callerErrorResponse(error);
    if (mapped) return mapped;
    console.error("Payout request error:", error);
    const message = error instanceof Error ? error.message : "Unknown error";
    if (message === "Insufficient balance") {
      return NextResponse.json({ error: message }, { status: 400 });
    }
    if (message === "BANK_DETAILS_REQUIRED") {
      return NextResponse.json(
        {
          error: "Add your bank details before requesting a withdrawal.",
          code: "BANK_DETAILS_REQUIRED",
        },
        { status: 409 }
      );
    }
    if (message === "IDEMPOTENCY_KEY_CONFLICT") {
      return NextResponse.json(
        {
          error: "That request key belongs to another account. Try again.",
          code: "IDEMPOTENCY_KEY_CONFLICT",
        },
        { status: 409 }
      );
    }
    if (message === "Wallet not found") {
      return NextResponse.json({ error: message }, { status: 500 });
    }
    // v0.5.3 fix 6: an unknown error is logged above and never sent to the client.
    return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 });
  }
}

import { NextResponse } from "next/server";
import { db, FieldValue } from "@/lib/firebase-admin";
import {
  callerErrorResponse,
  loadCaller,
  requireActiveCallerInTxn,
} from "@/lib/server-guards";

export async function POST(request: Request) {
  try {
    // Fast-fail pre-check. The authoritative check is inside the transaction (SI-7),
    // so a concurrent suspension or demotion cannot slip a payout through.
    const caller = await loadCaller(request);
    if (!caller.ok) return caller.response;

    // D1 / SI-8: only a Superadmin may approve, reject or complete a payout.
    // Admins can still view the queue via GET /api/admin/payouts.
    if (!caller.profile.roles.includes("superadmin")) {
      return NextResponse.json({ error: "Unauthorized. Superadmin only." }, { status: 403 });
    }

    const body = await request.json();
    const { payoutId, status, bankRef } = body;

    if (!payoutId || !status || !["approved", "rejected", "completed"].includes(status)) {
      return NextResponse.json({ error: "Invalid data" }, { status: 400 });
    }

    await db.runTransaction(async (t) => {
      // SI-7: first read in the transaction, before any write.
      await requireActiveCallerInTxn(t, caller.uid, { roles: ["superadmin"] });

      const payoutRef = db.collection("payouts").doc(payoutId);
      const payoutDoc = await t.get(payoutRef);

      if (!payoutDoc.exists) {
        throw new Error("Payout not found");
      }

      const payoutData = payoutDoc.data()!;

      if (status === "approved" || status === "rejected") {
        if (payoutData.status !== "requested") {
          throw new Error(`Cannot transition from ${payoutData.status} to ${status}`);
        }
      } else if (status === "completed") {
        if (payoutData.status !== "approved") {
          throw new Error(`Cannot transition from ${payoutData.status} to ${status}`);
        }
      } else {
        throw new Error("Invalid status");
      }

      const updateData: Record<string, unknown> = {
        status,
        updatedAt: FieldValue.serverTimestamp()
      };
      if (bankRef) updateData.bankRef = bankRef;

      t.update(payoutRef, updateData);

      if (status === "rejected") {
        // Refund the wallet
        const walletRef = db.collection("wallets").doc(payoutData.userId);
        t.update(walletRef, {
          balancePaise: FieldValue.increment(payoutData.amountPaise),
          updatedAt: FieldValue.serverTimestamp()
        });

        // Record reversal
        const walletTxnRef = db.collection("walletTransactions").doc(`wallet_txn_refund_${payoutId}`);
        t.set(walletTxnRef, {
          id: walletTxnRef.id,
          userId: payoutData.userId,
          type: "reversal",
          amountPaise: payoutData.amountPaise,
          referenceId: payoutId,
          createdAt: FieldValue.serverTimestamp()
        });
      }
    });

    return NextResponse.json({ success: true, message: `Payout marked as ${status}` });
  } catch (error: unknown) {
    const mapped = callerErrorResponse(error);
    if (mapped) return mapped;
    console.error("Process payout error:", error);
    const message = error instanceof Error ? error.message : "Unknown error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

import { NextResponse } from "next/server";
import { db, FieldValue } from "@/lib/firebase-admin";
import { resolveRazorpayXConfig, sendRazorpayXPayout } from "@/lib/razorpay-server";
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
    const { payoutId, status, bankRef, autoTransfer } = body as {
      payoutId?: string;
      status?: string;
      bankRef?: string;
      autoTransfer?: boolean;
    };

    if (!payoutId || !status || !["approved", "rejected", "completed"].includes(status)) {
      return NextResponse.json({ error: "Invalid data" }, { status: 400 });
    }

    if (status === "completed" && autoTransfer === true) {
      const rxConfig = await resolveRazorpayXConfig();
      if (!rxConfig) {
        return NextResponse.json(
          {
            error:
              "RazorpayX is not configured. Save your RazorpayX Account Number in Admin -> Payment Settings first, or pay manually and enter UTR.",
            code: "RAZORPAYX_NOT_CONFIGURED",
          },
          { status: 400 }
        );
      }

      const preflight = await db.runTransaction(async (t) => {
        await requireActiveCallerInTxn(t, caller.uid, { roles: ["superadmin"] });

        const payoutRef = db.collection("payouts").doc(payoutId);
        const payoutDoc = await t.get(payoutRef);
        if (!payoutDoc.exists) {
          throw new Error("Payout not found");
        }

        const payoutData = payoutDoc.data()!;
        if (payoutData.status !== "approved") {
          throw new Error(`Cannot transfer payout in status ${payoutData.status}; approve it first.`);
        }
        if (payoutData.razorpayPayoutId) {
          throw new Error("RazorpayX payout has already been initiated for this request.");
        }
        if (payoutData.transferLock) {
          throw new Error("A bank transfer is already in progress for this payout.");
        }

        const userId = String(payoutData.userId || "");
        const bankRefDoc = db.collection("bankAccounts").doc(userId);
        const userRefDoc = db.collection("users").doc(userId);
        const [bankSnap, userSnap] = await Promise.all([t.get(bankRefDoc), t.get(userRefDoc)]);

        t.update(payoutRef, {
          transferLock: caller.uid,
          updatedAt: FieldValue.serverTimestamp(),
        });

        const bankData = bankSnap.exists ? bankSnap.data() : undefined;
        const userData = userSnap.exists ? userSnap.data() : undefined;

        return {
          userId,
          amountPaise: Number(payoutData.amountPaise || 0),
          holderName: String(bankData?.holderName || ""),
          accountNumber: String(bankData?.accountNumber || ""),
          ifsc: String(bankData?.ifsc || ""),
          contactEmail: typeof userData?.email === "string" ? userData.email : undefined,
          contactPhone: typeof userData?.phone === "string" ? userData.phone : undefined,
        };
      });

      const releaseLock = async () => {
        try {
          await db.collection("payouts").doc(payoutId).update({
            transferLock: FieldValue.delete(),
            updatedAt: FieldValue.serverTimestamp(),
          });
        } catch {
          // Best-effort lock cleanup
        }
      };

      if (!preflight.holderName || !preflight.accountNumber || !preflight.ifsc || preflight.amountPaise <= 0) {
        await releaseLock();
        return NextResponse.json(
          {
            error: "Client bank account details are incomplete. Ask the client to update bank details first.",
            code: "BANK_DETAILS_REQUIRED",
          },
          { status: 409 }
        );
      }

      let rxResult: { payoutId: string; status: string; utr: string | null };
      try {
        rxResult = await sendRazorpayXPayout({
          config: rxConfig,
          payoutId,
          userId: preflight.userId,
          amountPaise: preflight.amountPaise,
          holderName: preflight.holderName,
          accountNumber: preflight.accountNumber,
          ifsc: preflight.ifsc,
          contactEmail: preflight.contactEmail,
          contactPhone: preflight.contactPhone,
        });
      } catch (err: unknown) {
        await releaseLock();
        const message = err instanceof Error ? err.message : "RazorpayX bank transfer failed.";
        return NextResponse.json({ error: message }, { status: 502 });
      }

      const finalRef = rxResult.utr || rxResult.payoutId;
      await db.runTransaction(async (t) => {
        await requireActiveCallerInTxn(t, caller.uid, { roles: ["superadmin"] });
        const payoutRef = db.collection("payouts").doc(payoutId);
        t.update(payoutRef, {
          status: "completed",
          bankRef: finalRef,
          razorpayPayoutId: rxResult.payoutId,
          razorpayPayoutStatus: rxResult.status,
          transferMode: "razorpayx",
          completedAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
          transferLock: FieldValue.delete(),
        });
      });

      return NextResponse.json({
        success: true,
        message: "Commission credited to client bank via RazorpayX",
        bankRef: finalRef,
        razorpayPayoutId: rxResult.payoutId,
      });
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
      if (status === "completed") {
        updateData.transferMode = "manual";
        updateData.completedAt = FieldValue.serverTimestamp();
      }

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

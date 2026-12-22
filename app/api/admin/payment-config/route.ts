import { NextResponse } from "next/server";
import { db, FieldValue } from "@/lib/firebase-admin";
import {
  callerErrorResponse,
  loadCaller,
  requireActiveCallerInTxn,
} from "@/lib/server-guards";
import {
  isMockPaymentEnabled,
  maskAccountLast4,
  PAYMENT_GATEWAY_COLLECTION,
  PAYMENT_GATEWAY_DOC,
  readStoredPaymentGateway,
  resolveRazorpayConfig,
  resolveRazorpayXConfig,
  sanitizeBankSummary,
  type SettlementBankInfo,
  type StoredPaymentGatewayDoc,
} from "@/lib/razorpay-server";

const ACCOUNT_MIN = 9;
const ACCOUNT_MAX = 18;
const IFSC_PATTERN = /^[A-Z]{4}0[A-Z0-9]{6}$/;

async function computePaidTotals(): Promise<{ paidOrderCount: number; collectedPaise: number }> {
  try {
    const snap = await db
      .collection("orders")
      .where("status", "==", "paid")
      .select("amountPaise")
      .get();
    let collectedPaise = 0;
    snap.docs.forEach((doc) => {
      const amt = doc.data()?.amountPaise;
      if (typeof amt === "number" && Number.isFinite(amt)) collectedPaise += amt;
    });
    return { paidOrderCount: snap.size, collectedPaise };
  } catch {
    return { paidOrderCount: 0, collectedPaise: 0 };
  }
}

export async function GET(request: Request) {
  try {
    const caller = await loadCaller(request);
    if (!caller.ok) return caller.response;
    if (!caller.profile.roles.includes("superadmin")) {
      return NextResponse.json({ error: "Forbidden. Superadmin role required." }, { status: 403 });
    }

    const [resolved, resolvedX, stored, stats] = await Promise.all([
      resolveRazorpayConfig(),
      resolveRazorpayXConfig(),
      readStoredPaymentGateway(),
      computePaidTotals(),
    ]);

    return NextResponse.json({
      gateway: {
        configured: Boolean(resolved),
        mode: resolved ? resolved.mode : "unconfigured",
        source: resolved ? resolved.source : "none",
        mockEnabled: isMockPaymentEnabled(),
        keyId: resolved?.keyId ?? stored?.keyId ?? "",
        hasKeySecret: Boolean(resolved?.keySecret || stored?.keySecret),
        hasWebhookSecret: Boolean(resolved?.webhookSecret || stored?.webhookSecret),
      },
      razorpayX: {
        configured: Boolean(resolvedX),
        accountLast4: resolvedX
          ? maskAccountLast4(resolvedX.accountNumber)
          : stored?.razorpayXAccountNumber
            ? maskAccountLast4(stored.razorpayXAccountNumber)
            : "",
        mode: resolvedX ? resolvedX.mode : resolved?.mode ?? "unconfigured",
        source: resolvedX ? resolvedX.source : "none",
      },
      settlementBank: sanitizeBankSummary(stored?.settlementBank),
      stats,
    });
  } catch (error: unknown) {
    console.error("GET /api/admin/payment-config error:", error);
    return NextResponse.json({ error: "Couldn't load payment gateway settings." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    }
    if (typeof body !== "object" || body === null || Array.isArray(body)) {
      return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    }

    const obj = body as Record<string, unknown>;
    const errors: Record<string, string> = {};

    const keyId = typeof obj.keyId === "string" ? obj.keyId.trim() : "";
    const keySecret = typeof obj.keySecret === "string" ? obj.keySecret.trim() : "";
    const webhookSecret = typeof obj.webhookSecret === "string" ? obj.webhookSecret.trim() : "";
    const razorpayXAccountNumber =
      typeof obj.razorpayXAccountNumber === "string" ? obj.razorpayXAccountNumber.replace(/\s+/g, "") : "";

    if (keyId && !/^rzp_(test|live)_[A-Za-z0-9]+$/.test(keyId)) {
      errors.keyId = "Razorpay Key ID must start with rzp_test_ or rzp_live_.";
    }
    if (razorpayXAccountNumber && !/^[A-Za-z0-9]{8,22}$/.test(razorpayXAccountNumber)) {
      errors.razorpayXAccountNumber = "Enter a valid RazorpayX Account Number (8–22 letters/digits).";
    }

    const bankInput =
      typeof obj.settlementBank === "object" && obj.settlementBank !== null && !Array.isArray(obj.settlementBank)
        ? (obj.settlementBank as Record<string, unknown>)
        : null;

    let validatedBank: SettlementBankInfo | null = null;
    if (bankInput) {
      const holderName = typeof bankInput.holderName === "string" ? bankInput.holderName.trim() : "";
      const bankName = typeof bankInput.bankName === "string" ? bankInput.bankName.trim() : "";
      const rawAccount = typeof bankInput.accountNumber === "string" ? bankInput.accountNumber.replace(/\s+/g, "") : "";
      const ifsc = typeof bankInput.ifsc === "string" ? bankInput.ifsc.trim().toUpperCase() : "";
      const upiId = typeof bankInput.upiId === "string" ? bankInput.upiId.trim() : "";

      const anyBankField = Boolean(holderName || bankName || rawAccount || ifsc || upiId);
      if (anyBankField) {
        if (holderName.length < 2 || holderName.length > 100) {
          errors.holderName = "Enter the account holder name (2–100 characters).";
        }
        if (bankName.length < 2 || bankName.length > 100) {
          errors.bankName = "Enter the bank name (2–100 characters).";
        }
        if (!IFSC_PATTERN.test(ifsc)) {
          errors.ifsc = "Enter a valid 11-character IFSC code (e.g. HDFC0001234).";
        }
        if (rawAccount) {
          if (!/^\d+$/.test(rawAccount) || rawAccount.length < ACCOUNT_MIN || rawAccount.length > ACCOUNT_MAX) {
            errors.accountNumber = `Account number must be ${ACCOUNT_MIN}–${ACCOUNT_MAX} digits.`;
          }
        }
        if (upiId && !/^[a-zA-Z0-9._-]+@[a-zA-Z0-9.-]+$/.test(upiId)) {
          errors.upiId = "Enter a valid UPI ID (e.g. swaraj@hdfcbank).";
        }
        if (Object.keys(errors).length === 0) {
          validatedBank = {
            holderName,
            bankName,
            ...(rawAccount ? { accountNumber: rawAccount } : {}),
            accountLast4: rawAccount ? maskAccountLast4(rawAccount) : "",
            ifsc,
            ...(upiId ? { upiId } : {}),
          };
        }
      }
    }

    if (Object.keys(errors).length > 0) {
      return NextResponse.json({ error: "Please check the highlighted fields.", errors }, { status: 400 });
    }

    const caller = await loadCaller(request);
    if (!caller.ok) return caller.response;
    if (!caller.profile.roles.includes("superadmin")) {
      return NextResponse.json({ error: "Forbidden. Superadmin role required." }, { status: 403 });
    }

    const ref = db.collection(PAYMENT_GATEWAY_COLLECTION).doc(PAYMENT_GATEWAY_DOC);
    await db.runTransaction(async (t) => {
      await requireActiveCallerInTxn(t, caller.uid, { roles: ["superadmin"] });
      const snap = await t.get(ref);
      const existing = (snap.exists ? snap.data() : {}) as StoredPaymentGatewayDoc;

      const nextDoc: Record<string, unknown> = {
        keyId: keyId || existing.keyId || "",
        keySecret: keySecret || existing.keySecret || "",
        webhookSecret: webhookSecret || existing.webhookSecret || "",
        ...(razorpayXAccountNumber || existing.razorpayXAccountNumber
          ? { razorpayXAccountNumber: razorpayXAccountNumber || existing.razorpayXAccountNumber }
          : {}),
        updatedAt: FieldValue.serverTimestamp(),
        updatedBy: caller.uid,
      };

      if (validatedBank) {
        const accountNumber = validatedBank.accountNumber || existing.settlementBank?.accountNumber || "";
        const accountLast4 =
          validatedBank.accountLast4 ||
          existing.settlementBank?.accountLast4 ||
          (accountNumber ? maskAccountLast4(accountNumber) : "");
        if (!accountLast4) {
          throw new Error("ACCOUNT_REQUIRED");
        }
        nextDoc.settlementBank = {
          holderName: validatedBank.holderName,
          bankName: validatedBank.bankName,
          ...(accountNumber ? { accountNumber } : {}),
          accountLast4,
          ifsc: validatedBank.ifsc,
          ...(validatedBank.upiId ? { upiId: validatedBank.upiId } : {}),
        };
      } else if (existing.settlementBank) {
        nextDoc.settlementBank = existing.settlementBank;
      }

      t.set(ref, nextDoc);
    });

    const [resolved, resolvedX, stored] = await Promise.all([
      resolveRazorpayConfig(),
      resolveRazorpayXConfig(),
      readStoredPaymentGateway(),
    ]);

    return NextResponse.json({
      ok: true,
      gateway: {
        configured: Boolean(resolved),
        mode: resolved ? resolved.mode : "unconfigured",
        source: resolved ? resolved.source : "none",
        mockEnabled: isMockPaymentEnabled(),
        keyId: resolved?.keyId ?? stored?.keyId ?? "",
        hasKeySecret: Boolean(resolved?.keySecret || stored?.keySecret),
        hasWebhookSecret: Boolean(resolved?.webhookSecret || stored?.webhookSecret),
      },
      razorpayX: {
        configured: Boolean(resolvedX),
        accountLast4: resolvedX
          ? maskAccountLast4(resolvedX.accountNumber)
          : stored?.razorpayXAccountNumber
            ? maskAccountLast4(stored.razorpayXAccountNumber)
            : "",
        mode: resolvedX ? resolvedX.mode : resolved?.mode ?? "unconfigured",
        source: resolvedX ? resolvedX.source : "none",
      },
      settlementBank: sanitizeBankSummary(stored?.settlementBank),
    });
  } catch (error: unknown) {
    if (error instanceof Error && error.message === "ACCOUNT_REQUIRED") {
      return NextResponse.json(
        { error: "Enter the Super Admin bank account number.", errors: { accountNumber: "Enter the bank account number (9–18 digits)." } },
        { status: 400 }
      );
    }
    const guardResp = callerErrorResponse(error);
    if (guardResp) return guardResp;
    console.error("POST /api/admin/payment-config error:", error);
    return NextResponse.json({ error: "Couldn't save payment gateway settings." }, { status: 500 });
  }
}

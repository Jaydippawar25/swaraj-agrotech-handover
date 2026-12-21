import crypto from "node:crypto";
import Razorpay from "razorpay";
import { db } from "@/lib/firebase-admin";

export const PAYMENT_GATEWAY_COLLECTION = "moneySettings";
export const PAYMENT_GATEWAY_DOC = "paymentGateway";

export interface SettlementBankInfo {
  holderName: string;
  bankName: string;
  accountNumber?: string;
  accountLast4: string;
  ifsc: string;
  upiId?: string;
}

export interface StoredPaymentGatewayDoc {
  keyId?: string;
  keySecret?: string;
  webhookSecret?: string;
  settlementBank?: SettlementBankInfo;
}

export interface ResolvedRazorpayConfig {
  keyId: string;
  keySecret: string;
  webhookSecret?: string;
  mode: "live" | "test";
  source: "env" | "settings";
  settlementBank: Omit<SettlementBankInfo, "accountNumber"> | null;
}

export function isMockPaymentEnabled(): boolean {
  return (
    process.env.NODE_ENV !== "production" &&
    process.env.NEXT_PUBLIC_ENABLE_MOCK_PAYMENT === "true"
  );
}

export function maskAccountLast4(accountNumber: string): string {
  const digits = accountNumber.replace(/\s+/g, "");
  return digits.slice(-4);
}

export function sanitizeBankSummary(
  bank?: SettlementBankInfo | null
): Omit<SettlementBankInfo, "accountNumber"> | null {
  if (!bank || !bank.holderName || !bank.ifsc) return null;
  const last4 = bank.accountLast4 || (bank.accountNumber ? maskAccountLast4(bank.accountNumber) : "");
  return {
    holderName: bank.holderName,
    bankName: bank.bankName || "",
    accountLast4: last4,
    ifsc: bank.ifsc,
    ...(bank.upiId ? { upiId: bank.upiId } : {}),
  };
}

export async function readStoredPaymentGateway(): Promise<StoredPaymentGatewayDoc | null> {
  try {
    const snap = await db.collection(PAYMENT_GATEWAY_COLLECTION).doc(PAYMENT_GATEWAY_DOC).get();
    if (!snap.exists) return null;
    return snap.data() as StoredPaymentGatewayDoc;
  } catch {
    return null;
  }
}

/**
 * Resolves Razorpay credentials (prefers environment variables, then falls back to
 * Superadmin server-only `moneySettings/paymentGateway`) alongside the Super Admin's
 * settlement bank summary.
 */
export async function resolveRazorpayConfig(): Promise<ResolvedRazorpayConfig | null> {
  const stored = await readStoredPaymentGateway();
  const settlementBank = sanitizeBankSummary(stored?.settlementBank);

  const envKeyId = (process.env.RAZORPAY_KEY_ID || process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID || "").trim();
  const envKeySecret = (process.env.RAZORPAY_KEY_SECRET || "").trim();
  const envWebhookSecret = (process.env.RAZORPAY_WEBHOOK_SECRET || "").trim();

  if (envKeyId && envKeySecret) {
    return {
      keyId: envKeyId,
      keySecret: envKeySecret,
      ...(envWebhookSecret ? { webhookSecret: envWebhookSecret } : {}),
      mode: envKeyId.startsWith("rzp_live_") ? "live" : "test",
      source: "env",
      settlementBank,
    };
  }

  const storedKeyId = (stored?.keyId || "").trim();
  const storedKeySecret = (stored?.keySecret || "").trim();
  const storedWebhookSecret = (stored?.webhookSecret || "").trim();

  if (storedKeyId && storedKeySecret) {
    return {
      keyId: storedKeyId,
      keySecret: storedKeySecret,
      ...(storedWebhookSecret ? { webhookSecret: storedWebhookSecret } : {}),
      mode: storedKeyId.startsWith("rzp_live_") ? "live" : "test",
      source: "settings",
      settlementBank,
    };
  }

  return null;
}

export async function createRazorpayOrder(params: {
  keyId: string;
  keySecret: string;
  amountPaise: number;
  receipt: string;
  notes?: Record<string, string>;
}): Promise<{ id: string; amount: number; currency: string }> {
  const client = new Razorpay({
    key_id: params.keyId,
    key_secret: params.keySecret,
  });
  const order = await client.orders.create({
    amount: params.amountPaise,
    currency: "INR",
    receipt: params.receipt,
    ...(params.notes ? { notes: params.notes } : {}),
  });
  return {
    id: order.id,
    amount: Number(order.amount),
    currency: order.currency,
  };
}

export function verifyRazorpaySignature(params: {
  orderId: string;
  paymentId: string;
  signature: string;
  secret: string;
}): boolean {
  if (!params.orderId || !params.paymentId || !params.signature || !params.secret) {
    return false;
  }
  const expected = crypto
    .createHmac("sha256", params.secret)
    .update(`${params.orderId}|${params.paymentId}`)
    .digest("hex");
  const expectedBuf = Buffer.from(expected, "utf8");
  const receivedBuf = Buffer.from(params.signature, "utf8");
  if (expectedBuf.length !== receivedBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, receivedBuf);
}

export function verifyWebhookSignature(params: {
  rawBody: string;
  signature: string;
  secret: string;
}): boolean {
  if (!params.rawBody || !params.signature || !params.secret) {
    return false;
  }
  const expected = crypto
    .createHmac("sha256", params.secret)
    .update(params.rawBody)
    .digest("hex");
  const expectedBuf = Buffer.from(expected, "utf8");
  const receivedBuf = Buffer.from(params.signature, "utf8");
  if (expectedBuf.length !== receivedBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, receivedBuf);
}

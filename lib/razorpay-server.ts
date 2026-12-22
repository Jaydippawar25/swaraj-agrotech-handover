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
  razorpayXAccountNumber?: string;
  settlementBank?: SettlementBankInfo;
}

export interface ResolvedRazorpayXConfig {
  keyId: string;
  keySecret: string;
  accountNumber: string;
  mode: "live" | "test";
  source: "env" | "settings";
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

/**
 * Resolves RazorpayX Payouts credentials (optional virtual/current account
 * number for automated bank transfers to client bank accounts).
 */
export async function resolveRazorpayXConfig(): Promise<ResolvedRazorpayXConfig | null> {
  const [stored, baseGateway] = await Promise.all([
    readStoredPaymentGateway(),
    resolveRazorpayConfig(),
  ]);

  const envAccount = (process.env.RAZORPAYX_ACCOUNT_NUMBER || "").trim();
  const storedAccount = (stored?.razorpayXAccountNumber || "").trim();
  const accountNumber = envAccount || storedAccount;
  if (!accountNumber) return null;

  const envXKeyId = (process.env.RAZORPAYX_KEY_ID || "").trim();
  const envXSecret = (process.env.RAZORPAYX_KEY_SECRET || "").trim();
  const keyId = envXKeyId || baseGateway?.keyId || "";
  const keySecret = envXSecret || baseGateway?.keySecret || "";
  if (!keyId || !keySecret) return null;

  return {
    keyId,
    keySecret,
    accountNumber,
    mode: keyId.startsWith("rzp_live_") ? "live" : "test",
    source: envAccount ? "env" : "settings",
  };
}

async function razorpayXPost<T>(
  authHeader: string,
  path: string,
  payload: Record<string, unknown>,
  extraHeaders?: Record<string, string>
): Promise<T> {
  const res = await fetch(`https://api.razorpay.com/v1/${path}`, {
    method: "POST",
    headers: {
      Authorization: authHeader,
      "Content-Type": "application/json",
      ...(extraHeaders ?? {}),
    },
    body: JSON.stringify(payload),
  });

  const data = (await res.json().catch(() => ({}))) as Record<string, unknown> & {
    error?: { description?: string; reason?: string; code?: string };
  };
  if (!res.ok) {
    const desc =
      data?.error?.description ||
      data?.error?.reason ||
      `RazorpayX request to ${path} failed (${res.status})`;
    throw new Error(desc);
  }
  return data as T;
}

/**
 * Initiates an IMPS bank transfer to a client's verified bank account via
 * RazorpayX Payouts (`contacts` -> `fund_accounts` -> `payouts`), keyed by
 * `X-Payout-Idempotency: payoutId` so retries never double-credit.
 */
export async function sendRazorpayXPayout(params: {
  config: ResolvedRazorpayXConfig;
  payoutId: string;
  userId: string;
  amountPaise: number;
  holderName: string;
  accountNumber: string;
  ifsc: string;
  contactEmail?: string;
  contactPhone?: string;
}): Promise<{ payoutId: string; status: string; utr: string | null }> {
  const authHeader = `Basic ${Buffer.from(`${params.config.keyId}:${params.config.keySecret}`).toString("base64")}`;

  const contact = await razorpayXPost<{ id: string }>(authHeader, "contacts", {
    name: params.holderName,
    ...(params.contactEmail ? { email: params.contactEmail } : {}),
    ...(params.contactPhone ? { contact: params.contactPhone } : {}),
    type: "vendor",
    reference_id: params.userId,
  });

  const fundAccount = await razorpayXPost<{ id: string }>(authHeader, "fund_accounts", {
    contact_id: contact.id,
    account_type: "bank_account",
    bank_account: {
      name: params.holderName,
      ifsc: params.ifsc,
      account_number: params.accountNumber,
    },
  });

  const payout = await razorpayXPost<{ id: string; status: string; utr?: string | null }>(
    authHeader,
    "payouts",
    {
      account_number: params.config.accountNumber,
      fund_account_id: fundAccount.id,
      amount: params.amountPaise,
      currency: "INR",
      mode: "IMPS",
      purpose: "payout",
      queue_if_low_balance: true,
      reference_id: params.payoutId,
      narration: "Swaraj Agrotech Commission",
    },
    { "X-Payout-Idempotency": params.payoutId }
  );

  return {
    payoutId: payout.id,
    status: payout.status || "processing",
    utr: payout.utr ?? null,
  };
}

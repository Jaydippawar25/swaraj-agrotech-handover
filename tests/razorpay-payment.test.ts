import crypto from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  maskAccountLast4,
  sanitizeBankSummary,
  verifyRazorpaySignature,
  verifyWebhookSignature,
} from "@/lib/razorpay-server";

describe("Razorpay cryptographic verification", () => {
  const secret = "rzp_test_secret_value";

  it("accepts a valid checkout payment signature and rejects tampered ones", () => {
    const orderId = "order_P9abc123";
    const paymentId = "pay_P9def456";
    const validSig = crypto
      .createHmac("sha256", secret)
      .update(`${orderId}|${paymentId}`)
      .digest("hex");

    expect(verifyRazorpaySignature({ orderId, paymentId, signature: validSig, secret })).toBe(true);
    expect(verifyRazorpaySignature({ orderId, paymentId, signature: "tampered_sig", secret })).toBe(false);
    expect(verifyRazorpaySignature({ orderId, paymentId: "pay_other", signature: validSig, secret })).toBe(false);
  });

  it("accepts a valid webhook signature and rejects mismatched payloads", () => {
    const rawBody = JSON.stringify({ event: "payment.captured", payload: { payment: { entity: { id: "pay_1" } } } });
    const sig = crypto.createHmac("sha256", secret).update(rawBody).digest("hex");

    expect(verifyWebhookSignature({ rawBody, signature: sig, secret })).toBe(true);
    expect(verifyWebhookSignature({ rawBody: `${rawBody} `, signature: sig, secret })).toBe(false);
    expect(verifyWebhookSignature({ rawBody, signature: "", secret })).toBe(false);
  });

  it("masks bank account numbers to last 4 digits cleanly", () => {
    expect(maskAccountLast4("1234 5678 9012")).toBe("9012");
    expect(
      sanitizeBankSummary({
        holderName: "Swaraj Agrotech",
        bankName: "HDFC Bank",
        accountNumber: "123456789012",
        accountLast4: "",
        ifsc: "HDFC0001234",
      })
    ).toEqual({
      holderName: "Swaraj Agrotech",
      bankName: "HDFC Bank",
      accountLast4: "9012",
      ifsc: "HDFC0001234",
    });
  });
});

describe("checkout/verify fails closed without Razorpay keys when mock mode is off", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.unstubAllEnvs();
  });

  it("returns 503 when mock mode is disabled and no Razorpay credentials exist", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("RAZORPAY_KEY_ID", "");
    vi.stubEnv("NEXT_PUBLIC_RAZORPAY_KEY_ID", "");
    vi.stubEnv("RAZORPAY_KEY_SECRET", "");

    vi.doMock("@/lib/firebase-admin", () => ({
      db: {
        collection: () => ({
          doc: () => ({ get: async () => ({ exists: false }) }),
        }),
      },
      FieldValue: { serverTimestamp: () => "TS" },
    }));
    vi.doMock("@/lib/server-guards", () => ({
      loadCaller: async () => ({ ok: true, uid: "buyer1", profile: { roles: ["client"], status: "active" } }),
      requireActiveCallerInTxn: async () => {},
      callerErrorResponse: () => null,
    }));

    const { POST } = await import("@/app/api/checkout/verify/route");
    const res = await POST(
      new Request("http://localhost/api/checkout/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer tok" },
        body: JSON.stringify({
          purchaseId: "pur1",
          razorpayOrderId: "order_123",
          razorpayPaymentId: "pay_123",
          razorpaySignature: "bad_sig",
        }),
      })
    );
    expect(res.status).toBe(503);
  });

  it("returns 400 when Razorpay secret is present but signature is invalid", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("RAZORPAY_KEY_ID", "rzp_test_12345");
    vi.stubEnv("RAZORPAY_KEY_SECRET", "my_test_secret");

    vi.doMock("@/lib/firebase-admin", () => ({
      db: {
        collection: () => ({
          doc: () => ({ get: async () => ({ exists: false }) }),
        }),
      },
      FieldValue: { serverTimestamp: () => "TS" },
    }));
    vi.doMock("@/lib/server-guards", () => ({
      loadCaller: async () => ({ ok: true, uid: "buyer1", profile: { roles: ["client"], status: "active" } }),
      requireActiveCallerInTxn: async () => {},
      callerErrorResponse: () => null,
    }));

    const { POST } = await import("@/app/api/checkout/verify/route");
    const res = await POST(
      new Request("http://localhost/api/checkout/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer tok" },
        body: JSON.stringify({
          purchaseId: "pur1",
          razorpayOrderId: "order_123",
          razorpayPaymentId: "pay_123",
          razorpaySignature: "wrong_signature",
        }),
      })
    );
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Invalid payment signature." });
  });
});

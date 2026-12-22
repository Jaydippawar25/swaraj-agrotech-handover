"use client";

import React, { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { useAuth } from "@/components/AuthProvider";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ErrorState } from "@/components/ui/ErrorState";
import { Input } from "@/components/ui/Input";
import { Skeleton } from "@/components/ui/Skeleton";
import { Toast } from "@/components/ui/Toast";
import { AdminHeroBanner } from "@/components/layout/AdminHeroBanner";
import { formatPaise } from "@/lib/money";

interface PaymentConfigResponse {
  gateway: {
    configured: boolean;
    mode: "live" | "test" | "unconfigured";
    source: "env" | "settings" | "none";
    mockEnabled: boolean;
    keyId: string;
    hasKeySecret: boolean;
    hasWebhookSecret: boolean;
  };
  razorpayX?: {
    configured: boolean;
    accountLast4: string;
    mode: string;
    source: string;
  };
  settlementBank: {
    holderName: string;
    bankName: string;
    accountLast4: string;
    ifsc: string;
    upiId?: string;
  } | null;
  stats: {
    paidOrderCount: number;
    collectedPaise: number;
  };
}

export default function AdminPaymentSettingsPage() {
  const { user } = useAuth();
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [data, setData] = useState<PaymentConfigResponse | null>(null);

  // Super Admin settlement bank form
  const [holderName, setHolderName] = useState("");
  const [bankName, setBankName] = useState("");
  const [accountNumber, setAccountNumber] = useState("");
  const [ifsc, setIfsc] = useState("");
  const [upiId, setUpiId] = useState("");

  // Razorpay keys form
  const [keyId, setKeyId] = useState("");
  const [keySecret, setKeySecret] = useState("");
  const [webhookSecret, setWebhookSecret] = useState("");
  const [razorpayXAccountNumber, setRazorpayXAccountNumber] = useState("");

  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [toast, setToast] = useState<string | null>(null);
  const origin = useSyncExternalStore(
    () => () => {},
    () => window.location.origin,
    () => ""
  );

  const fetchConfig = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setLoadError("");
    try {
      const token = await user.getIdToken();
      const res = await fetch("/api/admin/payment-config", {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      });
      const body = (await res.json().catch(() => ({}))) as PaymentConfigResponse & { error?: string };
      if (!res.ok) throw new Error(body.error || "Couldn't load payment gateway settings.");
      setData(body);
      setKeyId(body.gateway.keyId || "");
      if (body.settlementBank) {
        setHolderName(body.settlementBank.holderName);
        setBankName(body.settlementBank.bankName);
        setIfsc(body.settlementBank.ifsc);
        setUpiId(body.settlementBank.upiId || "");
      }
    } catch (err: unknown) {
      setLoadError(err instanceof Error ? err.message : "Couldn't load payment gateway settings.");
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      await Promise.resolve();
      if (!cancelled) await fetchConfig();
    })();
    return () => {
      cancelled = true;
    };
  }, [fetchConfig]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || saving) return;
    setSaving(true);
    setSaveError("");
    setFieldErrors({});
    try {
      const token = await user.getIdToken();
      const res = await fetch("/api/admin/payment-config", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          keyId: keyId.trim(),
          keySecret: keySecret.trim(),
          webhookSecret: webhookSecret.trim(),
          ...(razorpayXAccountNumber.trim()
            ? { razorpayXAccountNumber: razorpayXAccountNumber.trim() }
            : {}),
          settlementBank: {
            holderName: holderName.trim(),
            bankName: bankName.trim(),
            accountNumber: accountNumber.trim(),
            ifsc: ifsc.trim().toUpperCase(),
            upiId: upiId.trim(),
          },
        }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        error?: string;
        errors?: Record<string, string>;
        gateway?: PaymentConfigResponse["gateway"];
        settlementBank?: PaymentConfigResponse["settlementBank"];
      };
      if (!res.ok) {
        if (body.errors) setFieldErrors(body.errors);
        throw new Error(body.error || "Couldn't save payment settings.");
      }
      setKeySecret("");
      setWebhookSecret("");
      setRazorpayXAccountNumber("");
      setAccountNumber("");
      setToast("Payment gateway & Super Admin bank settings saved.");
      await fetchConfig();
    } catch (err: unknown) {
      setSaveError(err instanceof Error ? err.message : "Couldn't save payment settings.");
    } finally {
      setSaving(false);
    }
  };

  const webhookUrl = origin ? `${origin}/api/webhooks/razorpay` : "/api/webhooks/razorpay";

  return (
    <div className="flex flex-col gap-5 pb-12 animate-[sw-fade-in_220ms_ease-out]">
      <AdminHeroBanner
        bgImage="/images/heroes/hero-payment.jpg"
        bgPosition="object-[right_45%]"
        bgFrameClass="w-[68%] sm:w-[58%] lg:w-[56%]"
        eyebrow="Gateway & Settlements"
        title="Payment"
        accentWord="Settings"
        description="Configure Razorpay to accept real client product payments and settle funds directly into the Super Admin's bank account."
      />

      {toast && <Toast isOpen title={toast} onClose={() => setToast(null)} />}

      {loading && (
        <div className="flex flex-col gap-4 mt-4" aria-busy="true">
          <Skeleton className="h-28 rounded-2xl" />
          <Skeleton className="h-64 rounded-2xl" />
        </div>
      )}

      {!loading && loadError && (
        <div className="mt-4">
          <ErrorState title="Couldn't load payment settings" message={loadError} onRetry={fetchConfig} />
        </div>
      )}

      {!loading && !loadError && data && (
        <div className="flex flex-col gap-6 mt-4">
          {/* Status & Collected Revenue Summary */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <Card className="p-4 flex flex-col gap-2">
              <span className="text-xs font-semibold text-text-secondary">Gateway Status</span>
              <div className="flex items-center gap-2 flex-wrap">
                {data.gateway.mode === "live" ? (
                  <Badge variant="success">Live Mode Active</Badge>
                ) : data.gateway.mode === "test" ? (
                  <Badge variant="gold">Test Mode Active</Badge>
                ) : (
                  <Badge variant="danger">Keys Not Configured</Badge>
                )}
                {data.gateway.source === "env" && (
                  <span className="text-meta text-text-muted">via Environment Vars</span>
                )}
              </div>
              <p className="m-0 text-meta text-text-secondary">
                {data.gateway.configured
                  ? "Clients see real Razorpay Checkout (UPI, Cards, NetBanking) when buying products."
                  : "Add your Razorpay Key ID & Key Secret below (or in Vercel env vars) to accept payments."}
              </p>
            </Card>

            <Card className="p-4 flex flex-col gap-2">
              <span className="text-xs font-semibold text-text-secondary">Product Payments Collected</span>
              <span className="text-2xl font-black text-primary tabular-nums">
                {formatPaise(data.stats.collectedPaise)}
              </span>
              <span className="text-meta text-text-secondary">
                Across {data.stats.paidOrderCount.toLocaleString("en-IN")} paid order(s)
              </span>
            </Card>

            <Card className="p-4 flex flex-col gap-2">
              <span className="text-xs font-semibold text-text-secondary">Super Admin Settlement Bank</span>
              {data.settlementBank ? (
                <>
                  <span className="text-sm font-bold text-text truncate">{data.settlementBank.holderName}</span>
                  <span className="text-xs text-text-secondary">
                    {data.settlementBank.bankName} · •••• {data.settlementBank.accountLast4} · {data.settlementBank.ifsc}
                  </span>
                </>
              ) : (
                <span className="text-xs text-text-muted">
                  Not recorded yet. Enter the Super Admin bank account below.
                </span>
              )}
            </Card>
          </div>

          <form onSubmit={handleSave} className="flex flex-col gap-6">
            {/* Super Admin Bank Account Card */}
            <Card className="p-5 sm:p-6 flex flex-col gap-4">
              <div>
                <h2 className="m-0 text-lg font-bold text-text">Super Admin Settlement Bank Account</h2>
                <p className="m-0 mt-1 text-xs text-text-secondary leading-relaxed">
                  All client product payments collected via Razorpay settle directly into the bank account linked to your Super Admin Razorpay merchant account. Save that bank account reference here so your team and records stay aligned.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Input
                  label="Account holder / company name"
                  placeholder="e.g. Swaraj Agrotech Pvt Ltd"
                  value={holderName}
                  onChange={(e) => setHolderName(e.target.value)}
                  error={Boolean(fieldErrors.holderName)}
                  helperText={fieldErrors.holderName}
                />
                <Input
                  label="Bank name"
                  placeholder="e.g. HDFC Bank / State Bank of India"
                  value={bankName}
                  onChange={(e) => setBankName(e.target.value)}
                  error={Boolean(fieldErrors.bankName)}
                  helperText={fieldErrors.bankName}
                />
                <Input
                  label={
                    data.settlementBank?.accountLast4
                      ? `Account number (saved: •••• ${data.settlementBank.accountLast4})`
                      : "Account number"
                  }
                  placeholder={data.settlementBank?.accountLast4 ? "Leave blank to keep saved account" : "Enter 9–18 digit account number"}
                  value={accountNumber}
                  onChange={(e) => setAccountNumber(e.target.value)}
                  error={Boolean(fieldErrors.accountNumber)}
                  helperText={fieldErrors.accountNumber}
                  autoComplete="off"
                />
                <Input
                  label="IFSC code"
                  placeholder="e.g. HDFC0001234"
                  value={ifsc}
                  onChange={(e) => setIfsc(e.target.value.toUpperCase())}
                  error={Boolean(fieldErrors.ifsc)}
                  helperText={fieldErrors.ifsc}
                />
                <Input
                  label="Business UPI ID (optional)"
                  placeholder="e.g. swarajagrotech@hdfcbank"
                  value={upiId}
                  onChange={(e) => setUpiId(e.target.value)}
                  error={Boolean(fieldErrors.upiId)}
                  helperText={fieldErrors.upiId}
                />
              </div>
            </Card>

            {/* Razorpay Merchant Credentials Card */}
            <Card className="p-5 sm:p-6 flex flex-col gap-4">
              <div>
                <h2 className="m-0 text-lg font-bold text-text">Razorpay Merchant Credentials</h2>
                <p className="m-0 mt-1 text-xs text-text-secondary leading-relaxed">
                  Paste your Razorpay Key ID and Key Secret from Razorpay Dashboard → Account &amp; Settings → API Keys (or set <code>RAZORPAY_KEY_ID</code> and <code>RAZORPAY_KEY_SECRET</code> in Vercel environment variables). Secrets are stored server-side only and never sent back to browsers.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Input
                  label="Razorpay Key ID"
                  placeholder="rzp_test_... or rzp_live_..."
                  value={keyId}
                  onChange={(e) => setKeyId(e.target.value)}
                  error={Boolean(fieldErrors.keyId)}
                  helperText={fieldErrors.keyId}
                />
                <Input
                  type="password"
                  label={data.gateway.hasKeySecret ? "Razorpay Key Secret (saved)" : "Razorpay Key Secret"}
                  placeholder={data.gateway.hasKeySecret ? "Leave blank to keep existing secret" : "Paste Key Secret"}
                  value={keySecret}
                  onChange={(e) => setKeySecret(e.target.value)}
                  autoComplete="new-password"
                />
                <Input
                  type="password"
                  label={data.gateway.hasWebhookSecret ? "Webhook Secret (saved, optional)" : "Webhook Secret (optional)"}
                  placeholder={data.gateway.hasWebhookSecret ? "Leave blank to keep existing webhook secret" : "Paste Webhook Secret"}
                  value={webhookSecret}
                  onChange={(e) => setWebhookSecret(e.target.value)}
                  autoComplete="new-password"
                />
                <div className="flex flex-col gap-1.5">
                  <span className="text-label font-medium text-text">Razorpay Webhook URL</span>
                  <div className="h-10 px-3 rounded-md border border-border bg-surface-muted flex items-center justify-between gap-2">
                    <code className="text-xs text-text truncate">{webhookUrl}</code>
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard.writeText(webhookUrl);
                        setToast("Webhook URL copied.");
                      }}
                      className="text-xs font-bold text-primary hover:underline cursor-pointer shrink-0"
                    >
                      Copy
                    </button>
                  </div>
                  <span className="text-meta text-text-muted">Subscribe to <code>payment.captured</code> &amp; <code>order.paid</code> in Razorpay Dashboard.</span>
                </div>
                <Input
                  label={
                    data.razorpayX?.accountLast4
                      ? `RazorpayX Account Number (saved: •••• ${data.razorpayX.accountLast4})`
                      : "RazorpayX Account Number (optional — for auto commission payouts)"
                  }
                  placeholder={
                    data.razorpayX?.accountLast4
                      ? "Leave blank to keep saved RazorpayX account"
                      : "e.g. 2323230088123456"
                  }
                  value={razorpayXAccountNumber}
                  onChange={(e) => setRazorpayXAccountNumber(e.target.value)}
                  error={Boolean(fieldErrors.razorpayXAccountNumber)}
                  helperText={
                    fieldErrors.razorpayXAccountNumber ||
                    "Enables one-click IMPS commission payout directly to the client's bank from Admin -> Payouts."
                  }
                  autoComplete="off"
                />
              </div>

              {saveError && (
                <div role="alert" className="p-3 rounded-md bg-danger/10 border border-danger/20 text-danger text-xs">
                  {saveError}
                </div>
              )}

              <div className="flex justify-end pt-2">
                <Button type="submit" variant="primary" loading={saving}>
                  {saving ? "Saving..." : "Save payment settings"}
                </Button>
              </div>
            </Card>
          </form>
        </div>
      )}
    </div>
  );
}

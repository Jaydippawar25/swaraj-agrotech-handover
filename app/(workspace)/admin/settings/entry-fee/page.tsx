"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/components/AuthProvider";
import { useLanguage } from "@/components/LanguageProvider";
import { PageHeader } from "@/components/layout/PageHeader";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Textarea } from "@/components/ui/Textarea";
import { Toast } from "@/components/ui/Toast";
import { Skeleton } from "@/components/ui/Skeleton";
import { ErrorState } from "@/components/ui/ErrorState";
import { DEFAULT_ENTRY_FEE_CONFIG, DEFAULT_ENTRY_FEE_PERKS, formatIndianRupees } from "@/lib/entry-fee/config";

interface EntryFeeFormState {
  clientAmountRupees: number;
  adminAmountRupees: number;
  enabled: boolean;
  welcomeNote: string;
  perks: string[];
}

export default function EntryFeeSettingsPage() {
  const { user } = useAuth();
  const { t } = useLanguage();

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const [form, setForm] = useState<EntryFeeFormState>({
    clientAmountRupees: 500,
    adminAmountRupees: 1000,
    enabled: true,
    welcomeNote: DEFAULT_ENTRY_FEE_CONFIG.welcomeNote ?? "",
    perks: DEFAULT_ENTRY_FEE_PERKS,
  });

  const [previewRole, setPreviewRole] = useState<"client" | "admin">("client");
  const [newPerk, setNewPerk] = useState("");

  const fetchConfig = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setError("");
    try {
      const token = await user.getIdToken();
      const res = await fetch("/api/admin/entry-fee-config", {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to load entry fee configuration.");

      setForm({
        clientAmountRupees: data.clientAmountRupees ?? 500,
        adminAmountRupees: data.adminAmountRupees ?? 1000,
        enabled: data.config?.enabled !== false,
        welcomeNote: data.config?.welcomeNote || (DEFAULT_ENTRY_FEE_CONFIG.welcomeNote ?? ""),
        perks: Array.isArray(data.config?.perks) && data.config.perks.length > 0 ? data.config.perks : DEFAULT_ENTRY_FEE_PERKS,
      });
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to load entry fee configuration.");
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    fetchConfig();
  }, [fetchConfig]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setSaving(true);
    try {
      const token = await user.getIdToken();
      const res = await fetch("/api/admin/entry-fee-config", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(form),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || (data.errors ? Object.values(data.errors).join("; ") : "Failed to save configuration."));
      }

      setToastMessage("Entry fee settings updated successfully.");
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : "Failed to save configuration.");
    } finally {
      setSaving(false);
    }
  };

  const addPerk = () => {
    if (!newPerk.trim()) return;
    setForm((prev) => ({
      ...prev,
      perks: [...prev.perks, newPerk.trim()],
    }));
    setNewPerk("");
  };

  const removePerk = (index: number) => {
    setForm((prev) => ({
      ...prev,
      perks: prev.perks.filter((_, i) => i !== index),
    }));
  };

  if (loading) {
    return (
      <div className="w-full">
        <PageHeader
          title={t("Entry Fee & Amounts")}
          description={t("Set the organization entry fee for Client invite links and Admin + Client invite links.")}
        />
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 mt-6">
          <Skeleton className="h-96 rounded-xl" />
          <Skeleton className="h-96 rounded-xl" />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="w-full">
        <PageHeader
          title={t("Entry Fee & Amounts")}
          description={t("Set the organization entry fee for Client invite links and Admin + Client invite links.")}
        />
        <ErrorState title={t("Couldn't load entry fee settings")} message={error} onRetry={fetchConfig} />
      </div>
    );
  }

  const currentPreviewAmount = previewRole === "client" ? form.clientAmountRupees : form.adminAmountRupees;

  return (
    <div className="w-full pb-16">
      <PageHeader
        title={t("Entry Fee & Amounts")}
        description={t("Configure the organization entry amount members must pay when joining via invite links.")}
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start mt-6">
        {/* Left Column: Form Settings */}
        <form onSubmit={handleSave} className="lg:col-span-7 flex flex-col gap-6">
          <Card className="gap-6 p-6">
            <div>
              <h2 className="text-title font-semibold text-text m-0">{t("Invite Entry Amounts")}</h2>
              <p className="text-meta text-text-secondary mt-1">
                {t("Only Superadmin can set these amounts. Client invites and Admin + Client invites have separate entry fees.")}
              </p>
            </div>

            {/* Client Entry Amount */}
            <div className="flex flex-col gap-1.5 border-b border-border pb-6">
              <label htmlFor="clientAmount" className="text-label font-medium text-text">
                {t("Client Invite Entry Amount (₹)")}
              </label>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-text-secondary font-medium">₹</span>
                <Input
                  id="clientAmount"
                  type="number"
                  min="0"
                  step="1"
                  value={form.clientAmountRupees}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      clientAmountRupees: Math.max(0, parseInt(e.target.value, 10) || 0),
                    }))
                  }
                  className="pl-8"
                  required
                />
              </div>
              <p className="text-meta text-text-muted m-0">
                {t("Required payment when joining as a Client member via standard referral links.")}
              </p>
            </div>

            {/* Admin + Client Entry Amount */}
            <div className="flex flex-col gap-1.5 border-b border-border pb-6">
              <label htmlFor="adminAmount" className="text-label font-medium text-text">
                {t("Admin + Client Invite Entry Amount (₹)")}
              </label>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-text-secondary font-medium">₹</span>
                <Input
                  id="adminAmount"
                  type="number"
                  min="0"
                  step="1"
                  value={form.adminAmountRupees}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      adminAmountRupees: Math.max(0, parseInt(e.target.value, 10) || 0),
                    }))
                  }
                  className="pl-8"
                  required
                />
              </div>
              <p className="text-meta text-text-muted m-0">
                {t("Required payment when joining as Admin + Client via Superadmin-generated admin invite links.")}
              </p>
            </div>

            {/* Requirement Toggle */}
            <div className="flex items-start gap-3 border-b border-border pb-6">
              <input
                id="feeEnabled"
                type="checkbox"
                checked={form.enabled}
                onChange={(e) => setForm((prev) => ({ ...prev, enabled: e.target.checked }))}
                className="mt-1 h-4 w-4 rounded border-border text-primary focus:ring-primary cursor-pointer"
              />
              <div className="flex flex-col">
                <label htmlFor="feeEnabled" className="text-body font-medium text-text cursor-pointer">
                  {t("Enforce Entry Fee Requirement")}
                </label>
                <span className="text-meta text-text-secondary">
                  {t("When enabled, invitees must complete payment on the entry amount page to activate their membership.")}
                </span>
              </div>
            </div>

            {/* Welcome Note */}
            <div className="flex flex-col gap-1.5">
              <label htmlFor="welcomeNote" className="text-label font-medium text-text">
                {t("Entry Page Welcome Note")}
              </label>
              <Textarea
                id="welcomeNote"
                rows={2}
                value={form.welcomeNote}
                onChange={(e) => setForm((prev) => ({ ...prev, welcomeNote: e.target.value }))}
                placeholder={t("Brief description shown on the entry amount page...")}
              />
            </div>
          </Card>

          {/* Perks Card */}
          <Card className="gap-4 p-6">
            <div>
              <h3 className="text-label font-semibold text-text m-0">{t("Organization Membership Perks")}</h3>
              <p className="text-meta text-text-secondary mt-1">
                {t("Benefits listed on the Entry Amount Page explaining what the member receives.")}
              </p>
            </div>

            <ul className="m-0 p-0 list-none flex flex-col gap-2">
              {form.perks.map((perk, idx) => (
                <li
                  key={idx}
                  className="flex items-center justify-between gap-3 p-2.5 rounded-lg bg-surface-muted border border-border"
                >
                  <span className="text-body text-text flex items-center gap-2">
                    <span className="text-primary font-bold">✓</span> {perk}
                  </span>
                  <button
                    type="button"
                    onClick={() => removePerk(idx)}
                    className="text-text-muted hover:text-danger border-none bg-transparent cursor-pointer p-1"
                    title={t("Remove perk")}
                  >
                    ✕
                  </button>
                </li>
              ))}
            </ul>

            <div className="flex gap-2 pt-2">
              <Input
                placeholder={t("Add a new perk (e.g. 5-level team commissions)...")}
                value={newPerk}
                onChange={(e) => setNewPerk(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addPerk();
                  }
                }}
              />
              <Button type="button" variant="outline" onClick={addPerk}>
                {t("Add")}
              </Button>
            </div>
          </Card>

          <div className="flex justify-end gap-3 pt-2">
            <Button type="submit" variant="primary" disabled={saving} className="px-6 h-11 text-base font-semibold">
              {saving ? t("Saving changes...") : t("Save Entry Fee Settings")}
            </Button>
          </div>
        </form>

        {/* Right Column: Live Entry Page Preview */}
        <div className="lg:col-span-5 flex flex-col gap-4 sticky top-6">
          <div className="flex items-center justify-between">
            <span className="text-label font-semibold text-text">{t("Entry Page Live Preview")}</span>
            <div className="flex items-center gap-1 bg-surface-muted p-1 rounded-lg border border-border text-meta">
              <button
                type="button"
                onClick={() => setPreviewRole("client")}
                className={`px-2.5 py-1 rounded-md border-none cursor-pointer text-xs font-semibold transition-colors ${
                  previewRole === "client" ? "bg-surface text-text shadow-xs" : "bg-transparent text-text-muted"
                }`}
              >
                {t("Client Invite")}
              </button>
              <button
                type="button"
                onClick={() => setPreviewRole("admin")}
                className={`px-2.5 py-1 rounded-md border-none cursor-pointer text-xs font-semibold transition-colors ${
                  previewRole === "admin" ? "bg-surface text-text shadow-xs" : "bg-transparent text-text-muted"
                }`}
              >
                {t("Admin + Client")}
              </button>
            </div>
          </div>

          {/* Interactive Card Mockup */}
          <div className="glass border border-border rounded-2xl p-6 shadow-md flex flex-col gap-5">
            <div className="flex items-center justify-between pb-3 border-b border-border">
              <div className="flex items-center gap-2">
                <span className="w-7 h-7 rounded-lg bg-primary text-primary-fg font-bold text-xs flex items-center justify-center">
                  S
                </span>
                <span className="font-display font-semibold text-text">Swaraj Agrotech</span>
              </div>
              <span className="text-meta px-2.5 py-0.5 rounded-full bg-primary-soft text-primary font-semibold">
                {previewRole === "client" ? "Client Membership" : "Admin + Client"}
              </span>
            </div>

            <div className="text-center py-2">
              <span className="text-meta text-text-secondary uppercase tracking-wider font-semibold">
                {t("Required Entry Amount")}
              </span>
              <div className="font-display text-4xl font-bold text-text mt-1">
                {form.enabled ? formatIndianRupees(currentPreviewAmount) : t("Free / Waived")}
              </div>
              <p className="text-meta text-text-muted mt-1 m-0">
                {form.welcomeNote || t("One-time entry fee to join Swaraj Agrotech organization")}
              </p>
            </div>

            <div className="bg-surface rounded-xl border border-border p-4 flex flex-col gap-2.5">
              <span className="text-meta font-semibold text-text">{t("Membership Unlocks:")}</span>
              <ul className="m-0 p-0 list-none flex flex-col gap-1.5">
                {form.perks.map((p, i) => (
                  <li key={i} className="text-meta text-text-secondary flex items-start gap-2">
                    <span className="text-primary font-bold mt-0.5">✓</span>
                    <span>{p}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="p-3 bg-surface-muted rounded-xl border border-border flex items-center justify-between text-meta">
              <span className="text-text-secondary">{t("Payment Methods:")}</span>
              <span className="font-medium text-text">UPI · Cards · Net Banking</span>
            </div>

            <button
              type="button"
              disabled
              className="w-full py-3 px-4 rounded-lg bg-primary text-primary-fg font-semibold text-sm shadow-xs opacity-90 cursor-default"
            >
              {t("Pay")} {form.enabled ? formatIndianRupees(currentPreviewAmount) : "₹0"} & {t("Join Organization")}
            </button>
          </div>
        </div>
      </div>

      {toastMessage && <Toast isOpen title={toastMessage} onClose={() => setToastMessage(null)} />}
    </div>
  );
}

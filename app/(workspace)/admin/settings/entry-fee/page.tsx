"use client";

import React, { useCallback, useEffect, useId, useMemo, useState } from "react";
import { useAuth } from "@/components/AuthProvider";
import { useLanguage } from "@/components/LanguageProvider";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Textarea } from "@/components/ui/Textarea";
import { Toast } from "@/components/ui/Toast";
import { Skeleton } from "@/components/ui/Skeleton";
import { ErrorState } from "@/components/ui/ErrorState";
import {
  DEFAULT_ENTRY_FEE_CONFIG,
  DEFAULT_ENTRY_FEE_PERKS,
  formatIndianRupees,
} from "@/lib/entry-fee/config";

interface EntryFeeDraft {
  clientAmountText: string;
  adminAmountText: string;
  enabled: boolean;
  welcomeNote: string;
  perks: string[];
}

const MAX_PERKS = 8;
const MAX_WELCOME_NOTE = 300;
const MAX_RUPEES = 1000000;

function parseRupeeDraft(raw: string): { ok: true; value: number } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: false, error: "Enter an amount (0 or more)." };
  }
  if (!/^\d+$/.test(trimmed)) {
    return { ok: false, error: "Enter a whole number of rupees." };
  }
  const value = Number(trimmed);
  if (!Number.isSafeInteger(value) || value < 0) {
    return { ok: false, error: "Enter a whole number of rupees (0 or more)." };
  }
  if (value > MAX_RUPEES) {
    return { ok: false, error: "Amount cannot exceed ₹10,00,000." };
  }
  return { ok: true, value };
}

function serializeDraft(draft: EntryFeeDraft): string {
  return JSON.stringify({
    clientAmountText: draft.clientAmountText.trim(),
    adminAmountText: draft.adminAmountText.trim(),
    enabled: draft.enabled,
    welcomeNote: draft.welcomeNote,
    perks: draft.perks,
  });
}

interface AmountFieldProps {
  id: string;
  label: string;
  badge: string;
  value: string;
  helperText: string;
  error?: string;
  onChange: (nextValue: string) => void;
}

/** Shared currency input field for Client and Admin + Client entry fee tiers. */
function AmountField({
  id,
  label,
  badge,
  value,
  helperText,
  error,
  onChange,
}: AmountFieldProps) {
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-border bg-bg/50 p-4">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={id} className="text-label font-semibold text-text">
          {label}
        </label>
        <span className="shrink-0 rounded-full bg-primary-soft px-2.5 py-0.5 text-[11px] font-semibold text-primary">
          {badge}
        </span>
      </div>

      <div
        className={`flex items-stretch overflow-hidden rounded-lg border bg-surface transition-all duration-fast ${
          error
            ? "border-danger focus-within:shadow-[0_0_0_3px_color-mix(in_oklab,var(--danger)_14%,transparent)]"
            : "border-border focus-within:border-primary focus-within:shadow-focus-soft"
        }`}
      >
        <span
          aria-hidden="true"
          className="flex items-center border-r border-border bg-primary-soft/45 px-3.5 text-base font-bold text-text-secondary select-none"
        >
          ₹
        </span>
        <input
          id={id}
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          value={value}
          onChange={(e) => {
            const digitsOnly = e.target.value.replace(/[^\d]/g, "");
            onChange(digitsOnly);
          }}
          aria-invalid={error ? "true" : undefined}
          className="h-11 w-full min-w-0 border-none bg-transparent px-3.5 font-display text-xl font-bold text-text tabular-nums outline-none placeholder:text-text-muted"
          placeholder="0"
        />
      </div>

      {error ? (
        <p className="m-0 text-meta font-medium text-danger">{error}</p>
      ) : (
        <p className="m-0 text-meta text-text-secondary leading-relaxed">{helperText}</p>
      )}
    </div>
  );
}

const DEFAULT_DRAFT: EntryFeeDraft = {
  clientAmountText: "500",
  adminAmountText: "1000",
  enabled: true,
  welcomeNote: DEFAULT_ENTRY_FEE_CONFIG.welcomeNote ?? "",
  perks: DEFAULT_ENTRY_FEE_PERKS,
};

export default function EntryFeeSettingsPage() {
  const { user, loading: authLoading } = useAuth();
  const { t } = useLanguage();
  const formId = useId();

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [saveError, setSaveError] = useState("");
  const [saving, setSaving] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const [draft, setDraft] = useState<EntryFeeDraft>(DEFAULT_DRAFT);
  const [savedSnapshot, setSavedSnapshot] = useState<string>(() => serializeDraft(DEFAULT_DRAFT));
  const [savedDraft, setSavedDraft] = useState<EntryFeeDraft>(DEFAULT_DRAFT);

  const [previewRole, setPreviewRole] = useState<"client" | "admin">("client");
  const [newPerk, setNewPerk] = useState("");

  const fetchConfig = useCallback(async () => {
    if (authLoading) return;
    if (!user) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError("");
    try {
      const token = await user.getIdToken();
      const res = await fetch("/api/admin/entry-fee-config", {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to load entry fee configuration.");

      const loaded: EntryFeeDraft = {
        clientAmountText: String(data.clientAmountRupees ?? 500),
        adminAmountText: String(data.adminAmountRupees ?? 1000),
        enabled: data.config?.enabled !== false,
        welcomeNote: data.config?.welcomeNote || (DEFAULT_ENTRY_FEE_CONFIG.welcomeNote ?? ""),
        perks:
          Array.isArray(data.config?.perks) && data.config.perks.length > 0
            ? data.config.perks
            : DEFAULT_ENTRY_FEE_PERKS,
      };
      setDraft(loaded);
      setSavedDraft(loaded);
      setSavedSnapshot(serializeDraft(loaded));
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to load entry fee configuration.");
    } finally {
      setLoading(false);
    }
  }, [user, authLoading]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      await Promise.resolve();
      if (!cancelled) {
        await fetchConfig();
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [fetchConfig]);

  const clientParsed = useMemo(() => parseRupeeDraft(draft.clientAmountText), [draft.clientAmountText]);
  const adminParsed = useMemo(() => parseRupeeDraft(draft.adminAmountText), [draft.adminAmountText]);
  const hasValidationErrors = !clientParsed.ok || !adminParsed.ok;
  const dirty = serializeDraft(draft) !== savedSnapshot;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaveError("");

    if (!clientParsed.ok || !adminParsed.ok) {
      setSaveError(t("Please fix the highlighted entry amount fields before saving."));
      return;
    }

    if (!user) {
      setSaveError(t("You must be signed in as Superadmin to save changes."));
      return;
    }

    setSaving(true);
    try {
      const token = await user.getIdToken();
      const payload = {
        clientAmountRupees: clientParsed.value,
        adminAmountRupees: adminParsed.value,
        enabled: draft.enabled,
        welcomeNote: draft.welcomeNote,
        perks: draft.perks,
      };

      const res = await fetch("/api/admin/entry-fee-config", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(
          data.error ||
            (data.errors ? Object.values(data.errors).join("; ") : "Failed to save configuration.")
        );
      }

      const normalized: EntryFeeDraft = {
        ...draft,
        clientAmountText: String(clientParsed.value),
        adminAmountText: String(adminParsed.value),
        welcomeNote: draft.welcomeNote.trim().slice(0, MAX_WELCOME_NOTE),
      };
      setDraft(normalized);
      setSavedDraft(normalized);
      setSavedSnapshot(serializeDraft(normalized));
      setToastMessage(t("Entry fee settings updated successfully."));
    } catch (err: unknown) {
      setSaveError(err instanceof Error ? err.message : t("Failed to save configuration."));
    } finally {
      setSaving(false);
    }
  };

  const handleDiscard = () => {
    setDraft(savedDraft);
    setSaveError("");
    setNewPerk("");
  };

  const addPerk = () => {
    const cleaned = newPerk.trim();
    if (!cleaned || draft.perks.length >= MAX_PERKS) return;
    setDraft((prev) => ({
      ...prev,
      perks: [...prev.perks, cleaned],
    }));
    setNewPerk("");
  };

  const removePerk = (index: number) => {
    setDraft((prev) => ({
      ...prev,
      perks: prev.perks.filter((_, i) => i !== index),
    }));
  };

  const previewAmountRupees =
    previewRole === "client"
      ? clientParsed.ok
        ? clientParsed.value
        : 0
      : adminParsed.ok
        ? adminParsed.value
        : 0;

  if (loading) {
    return (
      <div className="w-full max-w-[1400px] mx-auto px-4 pt-4 pb-16 sm:px-8 sm:pt-6">
        <Skeleton className="h-24 rounded-2xl mb-6" />
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <Skeleton className="lg:col-span-7 h-[520px] rounded-2xl" />
          <Skeleton className="lg:col-span-5 h-[520px] rounded-2xl" />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="w-full max-w-[1400px] mx-auto px-4 pt-4 pb-16 sm:px-8 sm:pt-6">
        <div className="rounded-2xl border border-border bg-primary-soft/55 px-5 py-4 sm:px-7 sm:py-5 mb-6">
          <h1 className="m-0 font-display text-2xl sm:text-[1.875rem] font-extrabold text-text">
            {t("Entry Fee & Amounts")}
          </h1>
          <p className="m-0 mt-1 text-sm text-text-secondary">
            {t("Configure the organization entry amount members must pay when joining via invite links.")}
          </p>
        </div>
        <ErrorState title={t("Couldn't load entry fee settings")} message={error} onRetry={fetchConfig} />
      </div>
    );
  }

  return (
    <div className="w-full max-w-[1400px] mx-auto px-4 pt-4 pb-16 sm:px-8 sm:pt-6">
      {/* Top Swaraj Admin Header Banner */}
      <header className="rounded-2xl border border-border bg-primary-soft/55 px-5 py-4 sm:px-7 sm:py-5 mb-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between shadow-2xs">
        <div className="flex items-start sm:items-center gap-3.5 min-w-0">
          <div className="w-11 h-11 rounded-xl bg-primary/14 text-primary flex items-center justify-center shrink-0">
            <svg
              width="22"
              height="22"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <rect x="2" y="5" width="20" height="14" rx="2" />
              <path d="M2 10h20" />
              <path d="M6 15h4" />
            </svg>
          </div>
          <div className="min-w-0">
            <h1 className="m-0 font-display text-2xl sm:text-[1.875rem] font-extrabold text-text tracking-[-0.01em] leading-tight">
              {t("Entry Fee & Amounts")}
            </h1>
            <p className="m-0 mt-1 text-sm text-text-secondary">
              {t("Configure the organization entry amount members must pay when joining via invite links.")}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <span
            className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-semibold ${
              draft.enabled
                ? "border-primary/25 bg-surface text-primary"
                : "border-border bg-surface text-text-secondary"
            }`}
          >
            <span
              aria-hidden="true"
              className={`h-2 w-2 rounded-full ${draft.enabled ? "bg-primary" : "bg-text-muted"}`}
            />
            {draft.enabled ? t("Fee Enforced") : t("Fee Waived")}
          </span>

          {dirty && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-gold-soft border border-gold/30 px-3 py-1.5 text-xs font-semibold text-text">
              <span aria-hidden="true" className="h-2 w-2 rounded-full bg-gold" />
              {t("Unsaved changes")}
            </span>
          )}

          <Button
            type="submit"
            form={formId}
            variant="primary"
            loading={saving}
            disabled={saving || hasValidationErrors}
            className="rounded-xl px-5 font-semibold"
          >
            {saving ? t("Saving...") : t("Save settings")}
          </Button>
        </div>
      </header>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: Configuration Form */}
        <form id={formId} onSubmit={handleSave} className="lg:col-span-7 flex flex-col gap-6">
          {saveError && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl border border-danger/30 bg-[color-mix(in_oklab,var(--danger)_8%,var(--surface))] px-4 py-3 text-sm text-danger"
            >
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                className="mt-0.5 shrink-0"
                aria-hidden="true"
              >
                <circle cx="12" cy="12" r="10" />
                <path d="M12 8v4M12 16h.01" />
              </svg>
              <span className="font-medium">{saveError}</span>
            </div>
          )}

          {/* Card 1: Invite Entry Amounts & Enforcement */}
          <section className="rounded-2xl border border-border border-l-4 border-l-primary bg-surface shadow-xs overflow-hidden">
            <div className="bg-primary-soft/35 border-b border-border px-6 py-4">
              <h2 className="m-0 font-display text-lg font-bold text-text">
                {t("Invite Entry Amounts")}
              </h2>
              <p className="m-0 mt-1 text-meta text-text-secondary">
                {t("Only Superadmin can set these amounts. Client invites and Admin + Client invites have separate entry fees.")}
              </p>
            </div>

            <div className="p-6 flex flex-col gap-5">
              {/* Two Fee Tiers Side-by-Side */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <AmountField
                  id="clientAmount"
                  label={t("Client Invite Entry Amount")}
                  badge={t("Standard Referral")}
                  value={draft.clientAmountText}
                  error={!clientParsed.ok ? clientParsed.error : undefined}
                  helperText={t("Required payment when joining as a Client member via standard referral links.")}
                  onChange={(val) => {
                    setSaveError("");
                    setDraft((prev) => ({ ...prev, clientAmountText: val }));
                  }}
                />

                <AmountField
                  id="adminAmount"
                  label={t("Admin + Client Entry Amount")}
                  badge={t("Admin Invite")}
                  value={draft.adminAmountText}
                  error={!adminParsed.ok ? adminParsed.error : undefined}
                  helperText={t("Required payment when joining as Admin + Client via Superadmin-generated admin invite links.")}
                  onChange={(val) => {
                    setSaveError("");
                    setDraft((prev) => ({ ...prev, adminAmountText: val }));
                  }}
                />
              </div>

              {/* Enforcement Toggle Switch */}
              <div className="rounded-xl border border-border bg-bg/50 px-4 py-3.5 flex items-center justify-between gap-4">
                <div className="flex flex-col gap-0.5 min-w-0">
                  <span id="feeEnabledLabel" className="text-body font-semibold text-text">
                    {t("Enforce Entry Fee Requirement")}
                  </span>
                  <span className="text-meta text-text-secondary leading-relaxed">
                    {t("When enabled, invitees must complete payment on the entry amount page to activate their membership.")}
                  </span>
                </div>

                <div className="flex items-center gap-2.5 shrink-0">
                  <button
                    id="feeEnabled"
                    type="button"
                    role="switch"
                    aria-checked={draft.enabled}
                    aria-labelledby="feeEnabledLabel"
                    onClick={() => setDraft((prev) => ({ ...prev, enabled: !prev.enabled }))}
                    className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full border-none p-0.5 transition-colors duration-200 ${
                      draft.enabled ? "bg-primary" : "bg-text-muted/40"
                    }`}
                  >
                    <span
                      className={`inline-block h-6 w-6 transform rounded-full bg-white shadow-xs transition-transform duration-200 ${
                        draft.enabled ? "translate-x-5" : "translate-x-0"
                      }`}
                    />
                  </button>
                  <span
                    className={`text-xs font-semibold w-9 ${
                      draft.enabled ? "text-primary" : "text-text-muted"
                    }`}
                  >
                    {draft.enabled ? t("On") : t("Off")}
                  </span>
                </div>
              </div>

              {/* Welcome Note */}
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="welcomeNote" className="text-label font-semibold text-text">
                    {t("Entry Page Welcome Note")}
                  </label>
                  <span className="text-meta text-text-muted tabular-nums">
                    {draft.welcomeNote.length}/{MAX_WELCOME_NOTE}
                  </span>
                </div>
                <Textarea
                  id="welcomeNote"
                  rows={2}
                  maxLength={MAX_WELCOME_NOTE}
                  value={draft.welcomeNote}
                  onChange={(e) => setDraft((prev) => ({ ...prev, welcomeNote: e.target.value }))}
                  placeholder={t("Brief description shown on the entry amount page...")}
                />
              </div>
            </div>
          </section>

          {/* Card 2: Organization Membership Perks */}
          <section className="rounded-2xl border border-border border-l-4 border-l-primary bg-surface shadow-xs overflow-hidden">
            <div className="bg-primary-soft/35 border-b border-border px-6 py-4 flex items-center justify-between gap-3">
              <div>
                <h2 className="m-0 font-display text-lg font-bold text-text">
                  {t("Organization Membership Perks")}
                </h2>
                <p className="m-0 mt-1 text-meta text-text-secondary">
                  {t("Benefits listed on the Entry Amount Page explaining what the member receives.")}
                </p>
              </div>
              <span className="shrink-0 rounded-full border border-border bg-surface px-2.5 py-1 text-xs font-semibold text-text-secondary tabular-nums">
                {draft.perks.length}/{MAX_PERKS}
              </span>
            </div>

            <div className="p-6 flex flex-col gap-4">
              {draft.perks.length === 0 ? (
                <div className="rounded-xl border border-dashed border-border bg-bg/40 px-4 py-5 text-center text-meta text-text-muted">
                  {t("No perks added yet. Add up to 8 membership benefits below.")}
                </div>
              ) : (
                <ul className="m-0 p-0 list-none flex flex-col gap-2">
                  {draft.perks.map((perk, idx) => (
                    <li
                      key={`${idx}-${perk}`}
                      className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-bg/55 border border-border"
                    >
                      <span className="text-body text-text flex items-center gap-2.5 min-w-0">
                        <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary-soft text-xs font-bold text-primary">
                          ✓
                        </span>
                        <span className="truncate sm:whitespace-normal">{perk}</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => removePerk(idx)}
                        className="shrink-0 rounded-md border-none bg-transparent p-1.5 text-text-muted hover:bg-danger/10 hover:text-danger cursor-pointer transition-colors"
                        aria-label={t("Remove perk")}
                        title={t("Remove perk")}
                      >
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                          <path d="M18 6 6 18M6 6l12 12" />
                        </svg>
                      </button>
                    </li>
                  ))}
                </ul>
              )}

              <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
                <div className="flex-1">
                  <Input
                    placeholder={
                      draft.perks.length >= MAX_PERKS
                        ? t("Maximum 8 perks reached")
                        : t("Add a new perk (e.g. 5-level team commissions)...")
                    }
                    value={newPerk}
                    disabled={draft.perks.length >= MAX_PERKS}
                    onChange={(e) => setNewPerk(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        addPerk();
                      }
                    }}
                  />
                </div>
                <Button
                  type="button"
                  variant="outline"
                  onClick={addPerk}
                  disabled={!newPerk.trim() || draft.perks.length >= MAX_PERKS}
                  className="sm:w-auto w-full"
                >
                  {t("Add")}
                </Button>
              </div>
            </div>
          </section>

          {/* Bottom Save Footer */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-surface px-5 py-4 shadow-xs">
            <span className="text-meta text-text-secondary">
              {dirty
                ? t("You have unsaved changes ready to publish.")
                : t("All entry fee settings are up to date.")}
            </span>
            <div className="flex items-center gap-2.5 ml-auto">
              {dirty && (
                <Button type="button" variant="ghost" onClick={handleDiscard} disabled={saving}>
                  {t("Discard")}
                </Button>
              )}
              <Button
                type="submit"
                variant="primary"
                loading={saving}
                disabled={saving || hasValidationErrors}
                className="px-6 font-semibold"
              >
                {saving ? t("Saving changes...") : t("Save Entry Fee Settings")}
              </Button>
            </div>
          </div>
        </form>

        {/* Right Column: Sticky Live Entry Page Preview */}
        <aside className="lg:col-span-5 flex flex-col gap-3 lg:sticky lg:top-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="h-2 w-2 rounded-full bg-primary" aria-hidden="true" />
              <span className="text-label font-semibold text-text">
                {t("Entry Page Live Preview")}
              </span>
            </div>

            <div className="inline-flex items-center gap-1 rounded-xl border border-border bg-surface p-1 shadow-2xs">
              <button
                type="button"
                onClick={() => setPreviewRole("client")}
                className={`px-3 py-1.5 rounded-lg border-none cursor-pointer text-xs font-semibold transition-colors ${
                  previewRole === "client"
                    ? "bg-primary text-primary-fg shadow-2xs"
                    : "bg-transparent text-text-secondary hover:text-text"
                }`}
              >
                {t("Client Invite")}
              </button>
              <button
                type="button"
                onClick={() => setPreviewRole("admin")}
                className={`px-3 py-1.5 rounded-lg border-none cursor-pointer text-xs font-semibold transition-colors ${
                  previewRole === "admin"
                    ? "bg-primary text-primary-fg shadow-2xs"
                    : "bg-transparent text-text-secondary hover:text-text"
                }`}
              >
                {t("Admin + Client")}
              </button>
            </div>
          </div>

          {/* Interactive Entry Page Card Mockup */}
          <div className="rounded-2xl border border-border bg-surface shadow-md overflow-hidden">
            <div className="h-1.5 w-full bg-primary" />

            <div className="p-5 flex flex-col gap-4">
              {/* Brand Row */}
              <div className="flex items-center justify-between gap-2 pb-3 border-b border-border">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="w-7 h-7 rounded-lg bg-primary text-primary-fg font-bold text-xs flex items-center justify-center shrink-0">
                    S
                  </span>
                  <span className="font-display font-bold text-text truncate">Swaraj Agrotech</span>
                </div>
                <span className="shrink-0 text-xs px-2.5 py-0.5 rounded-full bg-primary-soft text-primary font-semibold">
                  {previewRole === "client" ? t("Client Membership") : t("Admin + Client")}
                </span>
              </div>

              {/* Hero Entry Amount */}
              <div className="rounded-xl border border-border/80 bg-bg/65 px-4 py-4 text-center">
                <span className="text-[11px] text-text-secondary uppercase tracking-wider font-semibold">
                  {t("Required Entry Amount")}
                </span>
                <div className="font-display text-3xl sm:text-4xl font-extrabold text-text tabular-nums mt-1">
                  {draft.enabled ? formatIndianRupees(previewAmountRupees) : t("Free / Waived")}
                </div>
                <p className="text-meta text-text-secondary mt-1.5 mb-0 leading-relaxed max-w-sm mx-auto">
                  {draft.welcomeNote.trim() ||
                    t("One-time entry fee to join Swaraj Agrotech organization")}
                </p>
              </div>

              {/* Perks Box */}
              <div className="rounded-xl border border-border bg-bg/40 p-3.5 flex flex-col gap-2">
                <span className="text-meta font-semibold text-text">{t("Membership Unlocks:")}</span>
                {draft.perks.length === 0 ? (
                  <p className="m-0 text-meta text-text-muted italic">
                    {t("No membership perks configured.")}
                  </p>
                ) : (
                  <ul className="m-0 p-0 list-none flex flex-col gap-1.5">
                    {draft.perks.map((p, i) => (
                      <li key={i} className="text-meta text-text-secondary flex items-start gap-2">
                        <span className="text-primary font-bold mt-px shrink-0">✓</span>
                        <span>{p}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {/* Payment Methods */}
              <div className="px-3.5 py-2.5 bg-primary-soft/45 rounded-xl border border-border flex items-center justify-between gap-2 text-xs">
                <span className="text-text-secondary font-medium">{t("Payment Methods:")}</span>
                <span className="font-semibold text-text">UPI · Cards · Net Banking</span>
              </div>

              {/* Simulated Primary CTA */}
              <button
                type="button"
                disabled
                className="w-full py-2.5 px-4 rounded-xl bg-primary text-primary-fg font-semibold text-sm border-none shadow-xs opacity-95 cursor-default"
              >
                {draft.enabled
                  ? `${t("Pay")} ${formatIndianRupees(previewAmountRupees)} & ${t("Join Organization")}`
                  : t("Continue & Join Organization (No Fee)")}
              </button>
            </div>
          </div>
        </aside>
      </div>

      {toastMessage && <Toast isOpen title={toastMessage} onClose={() => setToastMessage(null)} />}
    </div>
  );
}

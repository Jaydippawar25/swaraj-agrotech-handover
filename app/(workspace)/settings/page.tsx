"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/components/AuthProvider";
import { useTheme } from "@/components/ThemeProvider";
import { useWorkspace } from "@/components/workspace/WorkspaceProvider";
import { WorkspaceSwitch } from "@/components/workspace/WorkspaceSwitch";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { Skeleton } from "@/components/ui/Skeleton";
import { Toast } from "@/components/ui/Toast";
import { WORKSPACE_LABEL } from "@/lib/workspaces";
import type { BankDetailsView } from "@/lib/types";
import { useLanguage } from "@/components/LanguageProvider";
import { LanguageSwitch } from "@/components/LanguageSwitch";

type LoadState = "loading" | "ready" | "error";

const IFSC_PATTERN = /^[A-Z]{4}0[A-Z0-9]{6}$/;
const ACCOUNT_MIN = 9;
const ACCOUNT_MAX = 18;
const HOLDER_MIN = 2;
const HOLDER_MAX = 100;
const NAME_MAX = 80;

export default function SettingsPage() {
  const { profile, signOut } = useAuth();
  const router = useRouter();
  const { active, canSwitch } = useWorkspace();
  const { theme, setTheme } = useTheme();
  const { t } = useLanguage();

  const isClientCapable = Array.isArray(profile?.roles) && profile.roles.includes("client");
  const [toast, setToast] = useState<string | null>(null);
  const [activeSection, setActiveSection] = useState("profile");

  const sections = useMemo(
    () => [
      { id: "profile", label: t("Profile"), icon: "user" },
      ...(isClientCapable ? [{ id: "bank", label: t("Bank details"), icon: "bank" }] : []),
      { id: "language", label: t("Language"), icon: "globe" },
      { id: "appearance", label: t("Appearance"), icon: "palette" },
      { id: "account", label: t("Account"), icon: "shield" },
    ],
    [isClientCapable, t]
  );

  const onProfileSaved = useCallback((name: string) => setToast(`Name updated to ${name}.`), []);
  const onBankSaved = useCallback(() => setToast("Bank details saved."), []);

  const scrollTo = (id: string) => {
    setActiveSection(id);
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: "smooth" });
    }
  };

  return (
    <div className="sw-settings-container">
      {/* Top Header */}
      <div className="sw-settings-header">
        <h1 className="sw-settings-title">{t("Settings")}</h1>
        <p className="sw-settings-subtitle">{t("Your profile, payouts and how the app looks.")}</p>
      </div>

      {toast && <Toast isOpen title={toast} onClose={() => setToast(null)} />}

      <div className="sw-settings-layout">
        {/* Left Navigation Card */}
        <aside aria-label="Settings navigation">
          <nav className="sw-settings-nav-card">
            {sections.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => scrollTo(s.id)}
                className={`sw-settings-nav-item ${activeSection === s.id ? "active" : ""}`}
              >
                {s.icon === "user" && (
                  <svg className="sw-settings-nav-icon" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
                  </svg>
                )}
                {s.icon === "palette" && (
                  <svg className="sw-settings-nav-icon" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M7 21a4 4 0 01-4-4 4 4 0 014-4 4 4 0 014 4 4 4 0 01-4 4zm0 0h12a2 2 0 002-2v-4a2 2 0 00-2-2h-2.343M11 7.343l1.657-1.657a2 2 0 012.828 0l2.829 2.829a2 2 0 010 2.828l-8.486 8.485M7 17h.01" />
                  </svg>
                )}
                {s.icon === "shield" && (
                  <svg className="sw-settings-nav-icon" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
                  </svg>
                )}
                {s.icon === "bank" && (
                  <svg className="sw-settings-nav-icon" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M8 14v3m4-3v3m4-3v3M3 21h18M3 10h18M3 7l9-4 9 4M4 10h16v11H4V10z" />
                  </svg>
                )}
                {s.icon === "globe" && (
                  <svg className="sw-settings-nav-icon" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <circle cx="12" cy="12" r="9" />
                    <path strokeLinecap="round" strokeLinejoin="round" d="M3.6 9h16.8M3.6 15h16.8M12 3a14 14 0 010 18M12 3a14 14 0 000 18" />
                  </svg>
                )}
                <span>{s.label}</span>
              </button>
            ))}
          </nav>
        </aside>

        {/* Right Content Area */}
        <div className="sw-settings-content">
          {/* Profile Section */}
          <section id="profile" className="scroll-mt-24">
            <div className="sw-settings-section-header">
              <div>
                <h2 className="sw-settings-section-title">Profile</h2>
                <p className="sw-settings-section-desc">How you appear across the app.</p>
              </div>
              <div className="sw-settings-badge-model">
                Model : crop-v1
              </div>
            </div>

            <ProfileSection onSaved={onProfileSaved} />
          </section>

          {/* Optional Bank Section */}
          {isClientCapable && (
            <section id="bank" className="scroll-mt-24">
              <BankSection onSaved={onBankSaved} />
            </section>
          )}

          {/* Language Section */}
          <section id="language" className="scroll-mt-24">
            <div className="sw-settings-card">
              <div className="sw-settings-appearance-header">
                <svg className="w-5 h-5 text-primary" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <circle cx="12" cy="12" r="9" />
                  <path strokeLinecap="round" strokeLinejoin="round" d="M3.6 9h16.8M3.6 15h16.8M12 3a14 14 0 010 18M12 3a14 14 0 000 18" />
                </svg>
                <h2 className="sw-settings-section-title">{t("Language")}</h2>
              </div>
              <p className="sw-settings-section-desc">{t("Choose your preferred language.")}</p>
              <div className="mt-4">
                <LanguageSwitch variant="buttons" />
              </div>
            </div>
          </section>

          {/* Appearance Section */}
          <section id="appearance" className="scroll-mt-24">
            <div className="sw-settings-card">
              <div className="sw-settings-appearance-header">
                <svg className="w-5 h-5 text-primary" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M7 21a4 4 0 01-4-4 4 4 0 014-4 4 4 0 014 4 4 4 0 01-4 4zm0 0h12a2 2 0 002-2v-4a2 2 0 00-2-2h-2.343M11 7.343l1.657-1.657a2 2 0 012.828 0l2.829 2.829a2 2 0 010 2.828l-8.486 8.485M7 17h.01" />
                </svg>
                <h2 className="sw-settings-section-title">{t("Appearance")}</h2>
              </div>
              <p className="sw-settings-section-desc">{t("Applies to this browser.")}</p>

              <div role="radiogroup" aria-label="Theme" className="sw-settings-theme-group">
                {(["light", "system", "dark"] as const).map((option) => (
                  <button
                    key={option}
                    type="button"
                    role="radio"
                    aria-checked={theme === option}
                    onClick={() => setTheme(option)}
                    className={`sw-settings-theme-btn ${theme === option ? "active" : ""}`}
                  >
                    {t(option === "light" ? "Light" : option === "dark" ? "Dark" : "System")}
                  </button>
                ))}
              </div>
            </div>
          </section>

          {/* Account Section */}
          <section id="account" className="scroll-mt-24">
            <div className="sw-settings-card">
              <div className="sw-settings-appearance-header">
                <svg className="w-5 h-5 text-primary" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
                </svg>
                <h2 className="sw-settings-section-title">{t("Account")}</h2>
              </div>
              <p className="sw-settings-section-desc">{t("Where you are working, and how to leave.")}</p>

              <div className="mt-4">
                <p className="sw-settings-help m-0">{t("Current workspace")}</p>
                <p className="sw-settings-value-text m-0 mt-1">{t(WORKSPACE_LABEL[active] || "Admin")}</p>
              </div>

              {canSwitch && (
                <div className="mt-4">
                  <p className="sw-settings-help m-0 mb-2">{t("Switch workspace")}</p>
                  <WorkspaceSwitch idPrefix="sw-settings" className="max-w-xs" />
                </div>
              )}

              <div className="mt-6">
                <button
                  type="button"
                  onClick={async () => {
                    await signOut();
                    router.replace("/login");
                  }}
                  className="sw-settings-btn-signout"
                >
                  {t("Sign out")}
                </button>
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}

function ProfileSection({ onSaved }: { onSaved: (name: string) => void }) {
  const { user, profile } = useAuth();

  const [savedOverride, setSavedOverride] = useState<string | null>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const [savedPhoneOverride, setSavedPhoneOverride] = useState<string | null>(null);
  const [phoneDraft, setPhoneDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [phoneError, setPhoneError] = useState("");

  const savedName = savedOverride ?? profile?.name ?? "Super Admin";
  const name = draft ?? savedName;

  const savedPhone = savedPhoneOverride ?? profile?.phone ?? "";
  const phone = phoneDraft ?? savedPhone;

  const trimmed = name.trim();
  const tooLong = trimmed.length > NAME_MAX;

  const cleanedPhone = phone.replace(/\D/g, "");
  const phoneValid = cleanedPhone.length === 0 || cleanedPhone.length === 10;

  const save = async () => {
    if (!user) return;
    setError("");
    setPhoneError("");

    if (trimmed.length < 1) {
      setError("Please enter your name.");
      return;
    }
    if (tooLong) {
      setError(`Use ${NAME_MAX} characters or fewer for name.`);
      return;
    }
    if (!phoneValid) {
      setPhoneError("Please enter a valid 10-digit mobile number.");
      return;
    }

    setSaving(true);
    try {
      const token = await user.getIdToken();
      const res = await fetch("/api/me/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          name: trimmed,
          phone: cleanedPhone,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Couldn't save your profile.");
        return;
      }
      setSavedOverride(data.name);
      setDraft(null);
      if (data.phone !== undefined) {
        setSavedPhoneOverride(data.phone);
        setPhoneDraft(null);
      }
      onSaved(data.name);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Couldn't save your profile.");
    } finally {
      setSaving(false);
    }
  };

  const userRole = useMemo(() => {
    if (Array.isArray(profile?.roles) && profile.roles.length > 0) {
      if (profile.roles.includes("superadmin")) return "Superadmin";
      if (profile.roles.includes("admin")) return "Admin";
      if (profile.roles.includes("client")) return "Client";
      return profile.roles[0];
    }
    return "Superadmin";
  }, [profile?.roles]);

  return (
    <div className="sw-settings-card">
      {/* Top User Info Row */}
      <div className="sw-settings-user-row">
        <div className="sw-settings-avatar">
          {initialsOf(savedName || profile?.email || "SA")}
        </div>
        <div>
          <h3 className="sw-settings-user-name">{savedName}</h3>
          <span className="sw-settings-user-badge">{userRole}</span>
        </div>
      </div>

      {/* Fields (2 Cols Grid) */}
      <div className="sw-settings-grid">
        {/* Name */}
        <div className="sw-settings-field-group">
          <label className="sw-settings-label">Name</label>
          <input
            type="text"
            value={name}
            onChange={(e) => {
              setDraft(e.target.value);
              if (error) setError("");
            }}
            className="sw-settings-input"
            autoComplete="name"
          />
          <p className="sw-settings-help">Shown to buyers and on your invites.</p>
        </div>

        {/* Email */}
        <div className="sw-settings-field-group">
          <label className="sw-settings-label">Email</label>
          <input
            type="text"
            value={profile?.email || "swarajagro07@gmail.com"}
            readOnly
            disabled
            className="sw-settings-input-readonly"
          />
          <p className="sw-settings-help">Used to sign in. Contact support to change.</p>
        </div>

        {/* Phone */}
        <div className="sw-settings-field-group">
          <label className="sw-settings-label">Phone</label>
          <input
            type="tel"
            value={phone}
            placeholder="Enter 10-digit mobile number"
            maxLength={14}
            onChange={(e) => {
              const val = e.target.value.replace(/[^\d+ -]/g, "");
              setPhoneDraft(val);
              if (phoneError) setPhoneError("");
            }}
            className={`sw-settings-input ${phoneError ? "sw-settings-input-error" : ""}`}
            autoComplete="tel"
          />
          {phoneError ? (
            <p className="sw-settings-help-error">{phoneError}</p>
          ) : (
            <p className="sw-settings-help">Used for account notifications and communication.</p>
          )}
        </div>

        {/* Member since */}
        <div className="sw-settings-field-group">
          <label className="sw-settings-label">Member since</label>
          <p className="sw-settings-value-text m-0">
            {formatDate(profile?.createdAt) || "7 Sept 2026"}
          </p>
        </div>
      </div>

      {error && (
        <p role="alert" className="m-0 mt-4 text-meta text-danger">
          {error}
        </p>
      )}

      {/* Save Button: Always Active and Vibrant */}
      <div>
        <button
          type="button"
          onClick={save}
          disabled={saving}
          className="sw-settings-btn-save"
        >
          {saving ? "Saving..." : "Save name"}
        </button>
      </div>
    </div>
  );
}

function BankSection({ onSaved }: { onSaved: () => void }) {
  const { user, profile } = useAuth();

  const [state, setState] = useState<LoadState>("loading");
  const [details, setDetails] = useState<BankDetailsView | null>(null);
  const [loadError, setLoadError] = useState("");

  const [editing, setEditing] = useState(false);
  const [holderName, setHolderName] = useState("");
  const [accountNumber, setAccountNumber] = useState("");
  const [confirmAccountNumber, setConfirmAccountNumber] = useState("");
  const [ifsc, setIfsc] = useState("");
  const [bankName, setBankName] = useState("");
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");

  const load = useCallback(async () => {
    if (!user) return;
    setState("loading");
    setLoadError("");
    try {
      const token = await user.getIdToken();
      const res = await fetch("/api/me/bank-details", {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Couldn't load your bank details.");
      setDetails((data.bankDetails ?? null) as BankDetailsView | null);
      setState("ready");
    } catch (err: unknown) {
      setLoadError(err instanceof Error ? err.message : "Couldn't load your bank details.");
      setState("error");
    }
  }, [user]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      await Promise.resolve();
      if (!cancelled) await load();
    })();
    return () => {
      cancelled = true;
    };
  }, [load]);

  const openForm = () => {
    setHolderName(details?.holderName || profile?.name || "");
    setAccountNumber("");
    setConfirmAccountNumber("");
    setIfsc(details?.ifsc ?? "");
    setBankName(details?.bankName ?? "");
    setFormError("");
    setEditing(true);
  };

  const holderTrimmed = holderName.trim();
  const holderValid = holderTrimmed.length >= HOLDER_MIN && holderTrimmed.length <= HOLDER_MAX;
  const accountValid =
    /^\d+$/.test(accountNumber) &&
    accountNumber.length >= ACCOUNT_MIN &&
    accountNumber.length <= ACCOUNT_MAX;
  const confirmValid = confirmAccountNumber === accountNumber;
  const ifscValid = IFSC_PATTERN.test(ifsc);
  const canSubmit = holderValid && accountValid && confirmValid && ifscValid;

  const submit = async () => {
    if (!user || !canSubmit) return;
    setSaving(true);
    setFormError("");
    try {
      const token = await user.getIdToken();
      const res = await fetch("/api/me/bank-details", {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          holderName: holderTrimmed,
          accountNumber,
          confirmAccountNumber,
          ifsc,
          bankName: bankName.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFormError(bankMessageForCode(data.code, data.error));
        return;
      }
      setAccountNumber("");
      setConfirmAccountNumber("");
      setEditing(false);
      await load();
      onSaved();
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : "Couldn't save your bank details.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="sw-settings-card">
      <div className="sw-settings-appearance-header">
        <svg className="w-5 h-5 text-primary" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M8 14v3m4-3v3m4-3v3M3 21h18M3 10h18M3 7l9-4 9 4M4 10h16v11H4V10z" />
        </svg>
        <h2 className="sw-settings-section-title">Bank details</h2>
      </div>
      <p className="sw-settings-section-desc">
        Where your withdrawals are paid. Only the last four digits are ever shown back to you.
      </p>

      {state === "loading" && (
        <div aria-busy="true" className="mt-4">
          <Skeleton className="h-28 rounded-xl" />
        </div>
      )}

      {state === "error" && (
        <div className="mt-4">
          <ErrorState title="Couldn't load bank details" message={loadError} onRetry={load} />
        </div>
      )}

      {state === "ready" && !editing && !details && (
        <div className="mt-4">
          <EmptyState
            title="Add a bank account to receive payouts."
            description="Withdrawals need an account on file. Changes apply to new withdrawal requests only."
            action={
              <Button variant="primary" onClick={openForm}>
                Add bank account
              </Button>
            }
          />
        </div>
      )}

      {state === "ready" && !editing && details && (
        <div className="mt-4">
          <div className="sw-settings-grid">
            <div>
              <p className="sw-settings-help m-0">Account holder</p>
              <p className="sw-settings-value-text m-0 mt-1">{details.holderName || "—"}</p>
            </div>
            <div>
              <p className="sw-settings-help m-0">Bank</p>
              <p className="sw-settings-value-text m-0 mt-1">{details.bankName || "—"}</p>
            </div>
            <div>
              <p className="sw-settings-help m-0">IFSC</p>
              <p className="sw-settings-value-text m-0 mt-1">{details.ifsc || "—"}</p>
            </div>
            <div>
              <p className="sw-settings-help m-0">Account number</p>
              <p className="sw-settings-value-text m-0 mt-1 tabular-nums">•• {details.last4 || "????"}</p>
            </div>
            <div>
              <p className="sw-settings-help m-0">Last updated</p>
              <p className="sw-settings-value-text m-0 mt-1">{formatDate(details.updatedAt)}</p>
            </div>
          </div>
          <div className="mt-6">
            <button type="button" onClick={openForm} className="sw-settings-btn-signout">
              Change
            </button>
          </div>
        </div>
      )}

      {state === "ready" && editing && (
        <div className="mt-4">
          <div className="sw-settings-grid">
            <div className="sw-settings-field-group">
              <label className="sw-settings-label">Account holder name</label>
              <input
                type="text"
                value={holderName}
                onChange={(e) => setHolderName(e.target.value)}
                className="sw-settings-input"
              />
            </div>
            <div className="sw-settings-field-group">
              <label className="sw-settings-label">Bank name (optional)</label>
              <input
                type="text"
                value={bankName}
                onChange={(e) => setBankName(e.target.value)}
                className="sw-settings-input"
              />
            </div>
            <div className="sw-settings-field-group">
              <label className="sw-settings-label">Account number</label>
              <input
                type="text"
                value={accountNumber}
                onChange={(e) => setAccountNumber(digitsOnly(e.target.value))}
                className="sw-settings-input"
              />
            </div>
            <div className="sw-settings-field-group">
              <label className="sw-settings-label">Confirm account number</label>
              <input
                type="text"
                value={confirmAccountNumber}
                onChange={(e) => setConfirmAccountNumber(digitsOnly(e.target.value))}
                className="sw-settings-input"
              />
            </div>
            <div className="sw-settings-field-group">
              <label className="sw-settings-label">IFSC</label>
              <input
                type="text"
                value={ifsc}
                onChange={(e) => setIfsc(stripWhitespace(e.target.value).toUpperCase())}
                className="sw-settings-input"
              />
            </div>
          </div>

          {formError && (
            <p role="alert" className="m-0 mt-4 text-meta text-danger">
              {formError}
            </p>
          )}

          <div className="mt-6 flex gap-3">
            <button
              type="button"
              onClick={submit}
              disabled={!canSubmit || saving}
              className="sw-settings-btn-save mt-0"
            >
              {saving ? "Saving..." : "Save bank details"}
            </button>
            <button
              type="button"
              onClick={() => setEditing(false)}
              disabled={saving}
              className="sw-settings-btn-signout mt-0"
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function bankMessageForCode(code: string | undefined, fallback?: string): string {
  switch (code) {
    case "ACCOUNT_NUMBER_MISMATCH":
      return "Account numbers do not match.";
    case "INVALID_ACCOUNT_NUMBER":
      return `Account number must be ${ACCOUNT_MIN} to ${ACCOUNT_MAX} digits.`;
    case "INVALID_IFSC":
      return "Enter a valid IFSC, for example HDFC0001234.";
    case "INVALID_BANK_NAME":
      return "Bank name must be 80 characters or fewer.";
    case "INVALID_BANK_DETAILS":
      return fallback || "Check the details and try again.";
    case "ACCOUNT_SUSPENDED":
      return "Your account is suspended, so bank details can't be changed.";
    case "FORBIDDEN":
      return "Bank details are only available to client accounts.";
    default:
      return fallback || "Couldn't save your bank details.";
  }
}

function stripWhitespace(value: string): string {
  return value.replace(/\s+/g, "");
}

function digitsOnly(value: string): string {
  return stripWhitespace(value).replace(/\D/g, "");
}

function initialsOf(source: string): string {
  const parts = source.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "SA";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

function formatDate(value: unknown): string {
  if (value === null || value === undefined) return "7 Sept 2026";
  let date: Date | null = null;

  const ts = value as { toDate?: () => Date; seconds?: number };
  if (typeof ts.toDate === "function") date = ts.toDate();
  else if (typeof ts.seconds === "number") date = new Date(ts.seconds * 1000);
  else if (typeof value === "number") date = new Date(value);
  else if (typeof value === "string") date = new Date(value);

  if (!date || Number.isNaN(date.getTime())) return "7 Sept 2026";
  return date.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

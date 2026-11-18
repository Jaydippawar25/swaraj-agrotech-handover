"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/components/AuthProvider";
import { useTheme } from "@/components/ThemeProvider";
import { useWorkspace } from "@/components/workspace/WorkspaceProvider";
import { WorkspaceSwitch } from "@/components/workspace/WorkspaceSwitch";
import { PageHeader } from "@/components/layout/PageHeader";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { Input } from "@/components/ui/Input";
import { Skeleton } from "@/components/ui/Skeleton";
import { Toast } from "@/components/ui/Toast";
import { WORKSPACE_LABEL } from "@/lib/workspaces";
import type { BankDetailsView } from "@/lib/types";
import { SpecialAdminLine } from "@/components/ranks/SpecialAdminLine";
import { roleSetBadges } from "@/lib/users/users-view";
import { useLanguage } from "@/components/LanguageProvider";
import { LanguageSwitch } from "@/components/LanguageSwitch";

/**
 * Account settings (M5.1b, plan §7.2 — closes I-17 and I-18, decision D5).
 *
 * Four sections, reachable by anchor from the top-bar menu: Profile (#profile),
 * Bank details (#bank), Appearance (#appearance) and Account (#account).
 *
 * Two things worth knowing before changing this file:
 *
 *   1. **The bank form never receives the account number.** The saved view shows
 *      only `•• 4417`; "Change" re-opens the form empty, because there is
 *      nothing to pre-fill it with — the number is stored server-side and no API
 *      returns it (decision Q5). The confirmation field is checked as the user
 *      types *and* on the server; the server check is the one that counts.
 *   2. **Name is the only editable profile field** (Q6). The email is the
 *      Firebase Auth sign-in identity (under the Authentication Freeze); the
 *      phone is the number given at sign-up, not a sign-in method.
 */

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

  const sections = useMemo(
    () => [
      { id: "profile", label: t("Profile") },
      ...(isClientCapable ? [{ id: "bank", label: t("Bank details") }] : []),
      { id: "language", label: t("Language") },
      { id: "appearance", label: t("Appearance") },
      { id: "account", label: t("Account") },
    ],
    [isClientCapable, t]
  );

  const onProfileSaved = useCallback((name: string) => setToast(`Name updated to ${name}.`), []);
  const onBankSaved = useCallback(() => setToast("Bank details saved."), []);

  return (
    <div className="w-full">
      <PageHeader title={t("Settings")} description={t("Your profile, payouts and how the app looks.")} />

      {toast && <Toast isOpen title={toast} onClose={() => setToast(null)} />}

      <div className="lg:grid lg:grid-cols-[180px_minmax(0,1fr)] lg:gap-10">
        <nav aria-label="Settings sections" className="hidden lg:block">
          <ul className="sticky top-24 m-0 p-0 list-none flex flex-col gap-1">
            {sections.map((s) => (
              <li key={s.id}>
                <a
                  href={`#${s.id}`}
                  className="flex items-center h-9 px-3 rounded-sm no-underline text-label text-text-secondary transition-colors duration-fast hover:bg-surface-muted hover:text-text focus-visible:outline-none focus-visible:shadow-focus-ring"
                >
                  {s.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        <div className="flex flex-col gap-10">
          <ProfileSection onSaved={onProfileSaved} />

          {isClientCapable && <BankSection onSaved={onBankSaved} />}

          <section id="language" className="scroll-mt-24">
            <SectionHeading title={t("Language")} description={t("Choose your preferred language.")} />
            <Card>
              <LanguageSwitch variant="buttons" />
            </Card>
          </section>

          <section id="appearance" className="scroll-mt-24">
            <SectionHeading title={t("Appearance")} description={t("Applies to this browser.")} />
            <Card>
              <div role="radiogroup" aria-label="Theme" className="flex flex-wrap gap-2">
                {(["light", "system", "dark"] as const).map((option) => (
                  <button
                    key={option}
                    type="button"
                    role="radio"
                    aria-checked={theme === option}
                    onClick={() => setTheme(option)}
                    className={`
                      inline-flex items-center justify-center h-11 min-h-11 px-4 rounded-md border capitalize
                      text-label cursor-pointer transition-colors duration-fast
                      focus-visible:outline-none focus-visible:shadow-focus-ring
                      ${
                        theme === option
                          ? "border-primary bg-primary-soft text-primary font-semibold"
                          : "border-border bg-surface text-text-secondary hover:text-text hover:bg-surface-muted"
                      }
                    `}
                  >
                    {t(option === "light" ? "Light" : option === "dark" ? "Dark" : "System")}
                  </button>
                ))}
              </div>
            </Card>
          </section>

          <section id="account" className="scroll-mt-24">
            <SectionHeading title={t("Account")} description={t("Where you are working, and how to leave.")} />
            <Card>
              <div className="flex flex-col gap-6">
                <div>
                  <p className="m-0 text-meta text-text-muted">{t("Current workspace")}</p>
                  <p className="m-0 mt-1 text-title text-text">{t(WORKSPACE_LABEL[active])}</p>
                </div>

                {canSwitch && (
                  <div>
                    <p className="m-0 mb-2 text-meta text-text-muted">{t("Switch workspace")}</p>
                    <WorkspaceSwitch idPrefix="sw-settings" className="max-w-55" />
                  </div>
                )}

                <div className="pt-6 border-t border-border">
                  <Button
                    variant="outline"
                    onClick={async () => {
                      await signOut();
                      router.replace("/login");
                    }}
                  >
                    {t("Sign out")}
                  </Button>
                </div>
              </div>
            </Card>
          </section>
        </div>
      </div>
    </div>
  );
}

/**
 * Profile. Name is editable; the sign-in identity is not (Q6).
 *
 * There is no effect syncing the field to the profile: the displayed value is
 * `draft ?? savedName`, so the field follows the profile until the user types
 * and never overwrites what they have typed.
 */
function ProfileSection({ onSaved }: { onSaved: (name: string) => void }) {
  const { user, profile } = useAuth();

  const [savedOverride, setSavedOverride] = useState<string | null>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const savedName = savedOverride ?? profile?.name ?? "";
  const name = draft ?? savedName;

  const trimmed = name.trim();
  const tooLong = trimmed.length > NAME_MAX;
  const valid = trimmed.length >= 1 && !tooLong;
  const dirty = trimmed !== savedName.trim();

  const save = async () => {
    if (!user || !valid || !dirty) return;
    setSaving(true);
    setError("");
    try {
      const token = await user.getIdToken();
      const res = await fetch("/api/me/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ name: trimmed }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Couldn't save your name.");
        return;
      }
      setSavedOverride(data.name);
      setDraft(null);
      onSaved(data.name);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Couldn't save your name.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <section id="profile" className="scroll-mt-24">
      <SectionHeading title="Profile" description="How you appear across the app." />
      <Card>
        <div className="flex items-center gap-4 mb-6">
          <span
            aria-hidden="true"
            className="inline-flex items-center justify-center w-12 h-12 rounded-full bg-primary-soft text-primary text-title shrink-0"
          >
            {initialsOf(savedName || profile?.email || "")}
          </span>
          <div className="min-w-0">
            <p className="m-0 text-title text-text truncate">{savedName || "—"}</p>
            {/* M6.4 E1 (UX §2.1): one badge for the role set. */}
            <span className="flex gap-1 flex-wrap mt-1">
              {roleSetBadges(profile?.roles).map((b, i) => (
                <Badge key={`${b.label}-${i}`} variant={b.variant}>
                  {b.label}
                </Badge>
              ))}
            </span>
            {/* M6.3 D6 (UX §2.7): for an admin + client who qualifies now. */}
            <SpecialAdminLine />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Input
            label="Name"
            value={name}
            onChange={(e) => setDraft(e.target.value)}
            error={tooLong}
            helperText={
              tooLong ? `Use ${NAME_MAX} characters or fewer.` : "Shown to buyers and on your invites."
            }
            autoComplete="name"
          />
          <Input
            label="Email"
            value={profile?.email ?? ""}
            readOnly
            disabled
            helperText="Used to sign in. Contact support to change."
          />
          <Input
            label="Phone"
            value={profile?.phone ?? ""}
            readOnly
            disabled
            helperText="Used to sign in. Contact support to change."
          />
          <div className="flex flex-col gap-1.5">
            <span className="text-label font-medium text-text-muted">Member since</span>
            <span className="flex items-center h-10 text-body text-text-secondary">
              {formatDate(profile?.createdAt)}
            </span>
          </div>
        </div>

        {error && (
          <p role="alert" className="m-0 mt-4 text-body text-danger">
            {error}
          </p>
        )}

        <p className="m-0 mt-4 text-meta text-text-muted">
          The navigation shows your new name from the next page load.
        </p>

        <div className="mt-6">
          <Button variant="primary" onClick={save} disabled={!dirty || !valid} loading={saving}>
            Save name
          </Button>
        </div>
      </Card>
    </section>
  );
}

/**
 * Bank details. Client-capable users only — payouts are a client action, and
 * `GET`/`PUT /api/me/bank-details` refuse anyone else regardless of what this
 * component renders.
 */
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
  const [touched, setTouched] = useState({ holder: false, account: false, confirm: false, ifsc: false });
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

  // Deferred to a microtask so the first state update is not synchronous inside
  // the effect, and cancelled on unmount so a late response can't set state on
  // a gone component.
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
    // The number fields open empty on purpose: the full account number is never
    // sent to the client, so there is nothing to pre-fill them with.
    setHolderName(details?.holderName || profile?.name || "");
    setAccountNumber("");
    setConfirmAccountNumber("");
    setIfsc(details?.ifsc ?? "");
    setBankName(details?.bankName ?? "");
    setTouched({ holder: false, account: false, confirm: false, ifsc: false });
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
      // Drop the entered number from component state straight away, then
      // re-read the masked view, which is the only thing this page displays.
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
    <section id="bank" className="scroll-mt-24">
      <SectionHeading
        title="Bank details"
        description="Where your withdrawals are paid. Only the last four digits are ever shown back to you."
      />

      {state === "loading" && (
        <div aria-busy="true">
          <span className="sr-only">Loading bank details</span>
          <Skeleton className="h-28" />
        </div>
      )}

      {state === "error" && (
        <ErrorState title="Couldn't load bank details" message={loadError} onRetry={load} />
      )}

      {state === "ready" && !editing && !details && (
        <EmptyState
          title="Add a bank account to receive payouts."
          description="Withdrawals need an account on file. Changes apply to new withdrawal requests only."
          action={
            <Button variant="primary" onClick={openForm}>
              Add bank account
            </Button>
          }
        />
      )}

      {state === "ready" && !editing && details && (
        <Card>
          <dl className="m-0 grid grid-cols-1 sm:grid-cols-2 gap-6">
            <Field term="Account holder" value={details.holderName || "—"} />
            <Field term="Bank" value={details.bankName || "—"} />
            <Field term="IFSC" value={details.ifsc || "—"} />
            <Field term="Account number" value={`•• ${details.last4 || "????"}`} tabular />
            <Field term="Last updated" value={formatDate(details.updatedAt)} />
          </dl>
          <div className="mt-6">
            <Button variant="outline" onClick={openForm}>
              Change
            </Button>
          </div>
        </Card>
      )}

      {state === "ready" && editing && (
        <Card>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              label="Account holder name"
              value={holderName}
              onChange={(e) => setHolderName(e.target.value)}
              onBlur={() => setTouched((t) => ({ ...t, holder: true }))}
              error={touched.holder && !holderValid}
              autoComplete="off"
              helperText={
                touched.holder && !holderValid
                  ? `Use ${HOLDER_MIN} to ${HOLDER_MAX} characters.`
                  : "Exactly as it appears on the bank account."
              }
            />
            <Input
              label="Bank name (optional)"
              value={bankName}
              onChange={(e) => setBankName(e.target.value)}
              autoComplete="off"
              maxLength={80}
              helperText="For example State Bank of India."
            />
            <Input
              label="Account number"
              value={accountNumber}
              inputMode="numeric"
              autoComplete="off"
              onChange={(e) => setAccountNumber(digitsOnly(e.target.value))}
              onBlur={() => setTouched((t) => ({ ...t, account: true }))}
              error={touched.account && !accountValid}
              helperText={
                touched.account && !accountValid
                  ? `Enter ${ACCOUNT_MIN} to ${ACCOUNT_MAX} digits.`
                  : "Digits only."
              }
            />
            <Input
              label="Confirm account number"
              value={confirmAccountNumber}
              inputMode="numeric"
              autoComplete="off"
              onChange={(e) => setConfirmAccountNumber(digitsOnly(e.target.value))}
              onBlur={() => setTouched((t) => ({ ...t, confirm: true }))}
              error={touched.confirm && !confirmValid}
              helperText={
                touched.confirm && !confirmValid
                  ? "Account numbers do not match."
                  : "Type it again to catch a typo."
              }
            />
            <Input
              label="IFSC"
              value={ifsc}
              autoComplete="off"
              onChange={(e) => setIfsc(stripWhitespace(e.target.value).toUpperCase())}
              onBlur={() => setTouched((t) => ({ ...t, ifsc: true }))}
              error={touched.ifsc && !ifscValid}
              helperText={
                touched.ifsc && !ifscValid ? ifscProblem(ifsc) : "11 characters, e.g. HDFC0001234."
              }
            />
          </div>

          <p className="m-0 mt-4 text-meta text-text-muted">
            Payouts go to this account. Changes apply to new withdrawal requests only.
          </p>

          {formError && (
            <p role="alert" className="m-0 mt-4 text-body text-danger">
              {formError}
            </p>
          )}

          <div className="mt-6 flex flex-wrap gap-3">
            <Button variant="primary" onClick={submit} disabled={!canSubmit} loading={saving}>
              Save bank details
            </Button>
            <Button variant="ghost" onClick={() => setEditing(false)} disabled={saving}>
              Cancel
            </Button>
          </div>
        </Card>
      )}
    </section>
  );
}

function SectionHeading({ title, description }: { title: string; description?: string }) {
  return (
    <div className="mb-4">
      <h2 className="m-0 text-title text-text">{title}</h2>
      {description && <p className="m-0 mt-1 text-body text-text-secondary">{description}</p>}
    </div>
  );
}

function Field({ term, value, tabular = false }: { term: string; value: string; tabular?: boolean }) {
  return (
    <div>
      <dt className="m-0 text-meta text-text-muted">{term}</dt>
      <dd className={`m-0 mt-1 text-body text-text ${tabular ? "tabular-nums" : ""}`}>{value}</dd>
    </div>
  );
}

/** Plain-language messages for the bank API's error codes. */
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

/**
 * Whitespace is stripped from every bank field **as the user types**, not on
 * submit (owner-reported bug, B4).
 *
 * Pasting an IFSC out of a bank statement or an email usually brings a trailing
 * space with it. The server trims before validating, so the value was
 * acceptable — but the form's own pattern test saw the space, called the field
 * invalid, and disabled Save with no error shown against it, because the field
 * had not been blurred. The fix is to make the field hold exactly what will be
 * sent, so what the user sees and what the server judges cannot disagree.
 */
function stripWhitespace(value: string): string {
  return value.replace(/\s+/g, "");
}

/** Digits only — which also removes any pasted whitespace or separators. */
function digitsOnly(value: string): string {
  return stripWhitespace(value).replace(/\D/g, "");
}

/**
 * The specific reason an IFSC is rejected.
 *
 * The 5th character is a zero, and "HDFCO001234" is indistinguishable from
 * "HDFC0001234" in most UI fonts, so that case gets its own sentence instead of
 * a generic example.
 */
function ifscProblem(value: string): string {
  const v = value.trim().toUpperCase();
  if (v.length === 0) return "Enter the 11-character IFSC, e.g. HDFC0001234.";
  if (v.length !== 11) return `An IFSC is 11 characters. This one has ${v.length}.`;
  if (v[4] === "O") return "The 5th character must be the digit 0 (zero), not the letter O.";
  if (v[4] !== "0") return "The 5th character must be the digit 0 (zero).";
  if (!/^[A-Z]{4}/.test(v)) return "The first four characters are the bank code, letters only.";
  return "For example HDFC0001234.";
}

function initialsOf(source: string): string {
  const parts = source.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

/** Formats the several shapes a stored date arrives in (Timestamp, millis, ISO). */
function formatDate(value: unknown): string {
  if (value === null || value === undefined) return "—";
  let date: Date | null = null;

  const ts = value as { toDate?: () => Date; seconds?: number };
  if (typeof ts.toDate === "function") date = ts.toDate();
  else if (typeof ts.seconds === "number") date = new Date(ts.seconds * 1000);
  else if (typeof value === "number") date = new Date(value);
  else if (typeof value === "string") date = new Date(value);

  if (!date || Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

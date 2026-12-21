"use client";

import React, { useState } from "react";
import { auth } from "@/lib/firebase";
import { useLanguage } from "@/components/LanguageProvider";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import {
  ACCOUNT_MAX,
  ACCOUNT_MIN,
  bankMessageForCode,
  digitsOnly,
  stripWhitespace,
  validateBankFields,
} from "@/lib/bank/validation";
import type { BankDetailsView } from "@/lib/types";

interface BankDetailsFormProps {
  initialHolderName?: string;
  submitLabel?: string;
  onSaved: (saved: BankDetailsView) => void;
}

/**
 * Shared client bank details form used both right after registration
 * and by BankDetailsGate for existing clients missing bank details.
 */
export function BankDetailsForm({
  initialHolderName = "",
  submitLabel,
  onSaved,
}: BankDetailsFormProps) {
  const { t } = useLanguage();

  const [holderName, setHolderName] = useState(initialHolderName);
  const [bankName, setBankName] = useState("");
  const [accountNumber, setAccountNumber] = useState("");
  const [confirmAccountNumber, setConfirmAccountNumber] = useState("");
  const [ifsc, setIfsc] = useState("");
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");

  const checks = validateBankFields({
    holderName,
    bankName,
    accountNumber,
    confirmAccountNumber,
    ifsc,
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!checks.valid || saving) return;

    const currentUser = auth?.currentUser;
    if (!currentUser) {
      setFormError("You are not signed in. Please refresh and log in.");
      return;
    }

    setSaving(true);
    setFormError("");
    try {
      const token = await currentUser.getIdToken();
      const res = await fetch("/api/me/bank-details", {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          holderName: holderName.trim(),
          bankName: bankName.trim(),
          accountNumber,
          confirmAccountNumber,
          ifsc: ifsc.trim().toUpperCase(),
        }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        code?: string;
        error?: string;
        bankDetails?: BankDetailsView;
      };
      if (!res.ok) {
        setFormError(bankMessageForCode(body.code, body.error));
        return;
      }
      if (body.bankDetails) {
        onSaved(body.bankDetails);
      } else {
        onSaved({
          holderName: holderName.trim(),
          bankName: bankName.trim(),
          last4: accountNumber.slice(-4),
          ifsc: ifsc.trim().toUpperCase(),
          updatedAt: null,
        });
      }
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : "Couldn't save your bank details.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Input
          label={t("Account holder name")}
          placeholder="e.g. Ramesh Patil"
          value={holderName}
          onChange={(e) => {
            setHolderName(e.target.value);
            if (formError) setFormError("");
          }}
          required
          disabled={saving}
        />

        <Input
          label={t("Bank name")}
          placeholder="e.g. State Bank of India"
          value={bankName}
          onChange={(e) => {
            setBankName(e.target.value);
            if (formError) setFormError("");
          }}
          required
          disabled={saving}
        />

        <Input
          label={t("Account number")}
          placeholder={`${ACCOUNT_MIN}–${ACCOUNT_MAX} digits`}
          value={accountNumber}
          onChange={(e) => {
            setAccountNumber(digitsOnly(e.target.value));
            if (formError) setFormError("");
          }}
          inputMode="numeric"
          maxLength={ACCOUNT_MAX}
          required
          disabled={saving}
          error={accountNumber.length > 0 && !checks.accountValid}
          helperText={
            accountNumber.length > 0 && !checks.accountValid
              ? `Enter ${ACCOUNT_MIN} to ${ACCOUNT_MAX} digits.`
              : undefined
          }
        />

        <Input
          label={t("Confirm account number")}
          placeholder="Re-enter account number"
          value={confirmAccountNumber}
          onChange={(e) => {
            setConfirmAccountNumber(digitsOnly(e.target.value));
            if (formError) setFormError("");
          }}
          inputMode="numeric"
          maxLength={ACCOUNT_MAX}
          required
          disabled={saving}
          error={confirmAccountNumber.length > 0 && confirmAccountNumber !== accountNumber}
          helperText={
            confirmAccountNumber.length > 0 && confirmAccountNumber !== accountNumber
              ? "Account numbers do not match."
              : undefined
          }
        />

        <div className="sm:col-span-2">
          <Input
            label={t("IFSC code")}
            placeholder="e.g. HDFC0001234"
            value={ifsc}
            onChange={(e) => {
              setIfsc(stripWhitespace(e.target.value).toUpperCase());
              if (formError) setFormError("");
            }}
            maxLength={11}
            required
            disabled={saving}
            error={ifsc.length > 0 && !checks.ifscValid}
            helperText={
              ifsc.length > 0 && !checks.ifscValid
                ? "Enter a valid 11-character IFSC, e.g. HDFC0001234."
                : "Used for sending your commissions & payouts."
            }
          />
        </div>
      </div>

      {formError && (
        <div
          role="alert"
          className="p-3 rounded-md bg-[color-mix(in_oklab,var(--danger)_10%,transparent)] text-meta text-danger"
        >
          {formError}
        </div>
      )}

      <Button
        type="submit"
        variant="primary"
        loading={saving}
        disabled={!checks.valid || saving}
        className="w-full h-11 text-base font-semibold mt-1"
      >
        {saving ? t("Saving bank details...") : submitLabel || t("Save bank details & Continue")}
      </Button>
    </form>
  );
}

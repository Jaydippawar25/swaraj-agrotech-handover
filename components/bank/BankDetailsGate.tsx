"use client";

import React, { useEffect, useState } from "react";
import { useAuth } from "@/components/AuthProvider";
import { useWorkspace } from "@/components/workspace/WorkspaceProvider";
import { Modal } from "@/components/ui/Modal";
import { Toast } from "@/components/ui/Toast";
import { BankDetailsForm } from "@/components/bank/BankDetailsForm";
import type { BankDetailsView } from "@/lib/types";

/**
 * Checks whether an existing signed-in client already has bank details on file.
 * If not (`bankDetails === null`), presents a required bank details modal first
 * before they proceed in the client workspace.
 */
export function BankDetailsGate() {
  const { user, profile, loading: authLoading } = useAuth();
  const { active, isSuperadmin } = useWorkspace();

  const [needsBank, setNeedsBank] = useState(false);
  const [checkedUid, setCheckedUid] = useState<string | null>(null);
  const [savedToast, setSavedToast] = useState(false);

  const shouldCheck =
    !authLoading &&
    Boolean(user) &&
    Boolean(profile) &&
    profile?.status === "active" &&
    !isSuperadmin &&
    active === "client" &&
    Array.isArray(profile?.roles) &&
    profile.roles.includes("client");

  useEffect(() => {
    if (!shouldCheck || !user) return;
    if (checkedUid === user.uid) return;

    let cancelled = false;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);

    void (async () => {
      try {
        const token = await user.getIdToken();
        const res = await fetch("/api/me/bank-details", {
          headers: { Authorization: `Bearer ${token}` },
          signal: controller.signal,
          cache: "no-store",
        });
        if (!res.ok) return;
        const body = (await res.json()) as { bankDetails?: BankDetailsView | null };
        if (cancelled) return;
        setCheckedUid(user.uid);
        setNeedsBank(body.bankDetails === null);
      } catch {
        // Do not trap user if offline/transiently unreachable.
      } finally {
        clearTimeout(timer);
      }
    })();

    return () => {
      cancelled = true;
      clearTimeout(timer);
      controller.abort();
    };
  }, [shouldCheck, user, checkedUid]);

  const handleSaved = () => {
    setNeedsBank(false);
    setSavedToast(true);
  };

  return (
    <>
      {savedToast && (
        <Toast
          isOpen
          title="Bank details saved. You're all set!"
          onClose={() => setSavedToast(false)}
        />
      )}

      {shouldCheck && needsBank && (
        <Modal
          isOpen
          onClose={() => {}}
          dismissible={false}
          showCloseButton={false}
          size="lg"
          title="Complete your bank details first"
          description="Please fill in all your bank details before continuing so your commissions and payouts can be transferred smoothly."
        >
          <div className="mt-2">
            <BankDetailsForm
              initialHolderName={profile?.name || ""}
              submitLabel="Save bank details & Continue"
              onSaved={handleSaved}
            />
          </div>
        </Modal>
      )}
    </>
  );
}

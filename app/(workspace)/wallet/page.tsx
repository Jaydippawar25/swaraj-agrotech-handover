"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { collection, doc, getDoc, getDocs, orderBy, query, where } from "firebase/firestore";
import { useAuth } from "@/components/AuthProvider";
import { Badge, type BadgeVariant } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { Skeleton } from "@/components/ui/Skeleton";
import { Table, Tbody, Td, Th, Thead, Tr } from "@/components/ui/Table";
import { Toast } from "@/components/ui/Toast";
import { db } from "@/lib/firebase";
import { formatPaise } from "@/lib/money";
import type { BankDetailsView } from "@/lib/types";
import { useLanguage } from "@/components/LanguageProvider";

/**
 * Wallet (M5.1b, plan §7.3 — closes I-19, I-20 and I-29).
 *
 * Three rules govern this page:
 *   1. No optimistic arithmetic (I-29): re-fetch after submit.
 *   2. A withdrawal needs a bank account (§7.4, Q4a).
 *   3. Every query is wrapped in ErrorState with retry (I-30).
 */

type PayoutStatus = "requested" | "approved" | "completed" | "rejected";

interface LedgerRow {
  id: string;
  type: string;
  amountPaise: number;
  referenceId?: string;
  label?: string;
  createdAt: number | null;
}

interface PayoutRow {
  id: string;
  amountPaise: number;
  status: PayoutStatus;
  createdAt: number | null;
  bankSnapshot?: { holderName?: string | null; ifsc?: string | null; last4?: string | null };
}

type LoadState = "loading" | "ready" | "error";

const STATUS_VARIANT: Record<PayoutStatus, BadgeVariant> = {
  requested: "warning",
  approved: "success",
  completed: "success",
  rejected: "danger",
};

const AMOUNT_PATTERN = /^\d+(\.\d{1,2})?$/;

export default function WalletPage() {
  const { user } = useAuth();
  const { t } = useLanguage();

  const [balancePaise, setBalancePaise] = useState(0);
  const [ledger, setLedger] = useState<LedgerRow[]>([]);
  const [payouts, setPayouts] = useState<PayoutRow[]>([]);
  const [bank, setBank] = useState<BankDetailsView | null>(null);

  const [state, setState] = useState<LoadState>("loading");
  const [error, setError] = useState("");

  const [amount, setAmount] = useState("");
  const [amountTouched, setAmountTouched] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [pendingKey, setPendingKey] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const [needsBank, setNeedsBank] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!user || !db) return;
    setState("loading");
    setError("");

    try {
      const uid = user.uid;
      const database = db;
      const token = await user.getIdToken();

      const [walletSnap, txnsSnap, payoutsSnap, bankRes] = await Promise.all([
        getDoc(doc(database, "wallets", uid)),
        getDocs(
          query(
            collection(database, "walletTransactions"),
            where("userId", "==", uid),
            orderBy("createdAt", "desc")
          )
        ),
        getDocs(
          query(collection(database, "payouts"), where("userId", "==", uid), orderBy("createdAt", "desc"))
        ),
        fetch("/api/me/bank-details", { headers: { Authorization: `Bearer ${token}` } }),
      ]);

      if (!bankRes.ok) throw new Error("Couldn't check your bank details.");
      const bankBody = await bankRes.json();

      setBalancePaise(walletSnap.exists() ? ((walletSnap.data().balancePaise as number) ?? 0) : 0);

      setLedger(
        txnsSnap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            type: (data.type as string) ?? "unknown",
            amountPaise: (data.amountPaise as number) ?? 0,
            referenceId: data.referenceId as string | undefined,
            label: typeof data.label === "string" && data.label.length > 0 ? data.label : undefined,
            createdAt: toMillis(data.createdAt),
          };
        })
      );

      setPayouts(
        payoutsSnap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            amountPaise: (data.amountPaise as number) ?? 0,
            status: (data.status as PayoutStatus) ?? "requested",
            createdAt: toMillis(data.createdAt),
            bankSnapshot: data.bankSnapshot as PayoutRow["bankSnapshot"],
          };
        })
      );

      setBank((bankBody.bankDetails ?? null) as BankDetailsView | null);
      setNeedsBank(false);
      setState("ready");
    } catch (err: unknown) {
      console.error("Wallet error:", err);
      setError(err instanceof Error ? err.message : "Couldn't load your wallet.");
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

  const trimmedAmount = amount.trim();
  const wellFormed = AMOUNT_PATTERN.test(trimmedAmount);
  const amountPaise = wellFormed ? Math.round(Number(trimmedAmount) * 100) : 0;
  const overBalance = wellFormed && amountPaise > balancePaise;
  const amountValid = wellFormed && amountPaise > 0 && !overBalance;

  const amountProblem = (): string => {
    if (trimmedAmount.length === 0) return "";
    if (!wellFormed) return "Enter an amount in rupees, with at most two decimals.";
    if (amountPaise <= 0) return "Enter an amount greater than zero.";
    if (overBalance) return `That's more than your balance of ${formatPaise(balancePaise)}.`;
    return "";
  };

  const openConfirm = () => {
    if (!user) return;
    setSubmitError("");
    setPendingKey(newIdempotencyKey(user.uid));
    setConfirming(true);
  };

  const closeConfirm = () => {
    if (submitting) return;
    setConfirming(false);
    setPendingKey(null);
    setSubmitError("");
  };

  const submitWithdrawal = async () => {
    if (!user || !amountValid || !pendingKey) return;
    setSubmitting(true);
    setSubmitError("");

    try {
      const token = await user.getIdToken();

      const res = await fetch("/api/payouts/request", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ amountPaise, idempotencyKey: pendingKey }),
      });
      const body = await res.json();

      if (!res.ok) {
        if (body.code === "BANK_DETAILS_REQUIRED") {
          setNeedsBank(true);
          setBank(null);
          setConfirming(false);
          setPendingKey(null);
          setSubmitError("");
          return;
        }
        setSubmitError(body.error || "Couldn't request that withdrawal.");
        return;
      }

      setConfirming(false);
      setPendingKey(null);
      setAmount("");
      setAmountTouched(false);
      setToast(`Withdrawal request of ${formatPaise(amountPaise)} submitted for Superadmin approval.`);

      await load();
    } catch (err: unknown) {
      setSubmitError(err instanceof Error ? err.message : "Couldn't request that withdrawal.");
    } finally {
      setSubmitting(false);
    }
  };

  const hasBank = bank !== null && !needsBank;

  return (
    <div className="sw-wallet-page animate-[sw-fade-in_220ms_ease-out]">
      {/* Sunlit farm panorama backdrop behind Wallet heading */}
      <div className="sw-wallet-hero-bg" aria-hidden="true">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/images/client-home-hero.jpg" alt="" className="sw-home-hero-img" />
        <div className="sw-home-hero-fade" />
      </div>

      <div className="relative z-10 w-full max-w-290 mx-auto px-4 md:px-[clamp(16px,3vw,32px)] pt-6 md:pt-7 pb-12">
        {/* Hero Title Row */}
        <header className="flex items-center gap-4 mb-6">
          <div className="sw-wallet-hero-icon" aria-hidden="true">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
              <path d="M19 7V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />
              <path d="M3 7h16a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2h-4a2 2 0 0 1-2-2v-2a2 2 0 0 1 2-2h6" />
              <circle cx="16.5" cy="13" r="1" fill="currentColor" />
            </svg>
          </div>
          <div className="min-w-0">
            <h1 className="sw-home-welcome-title font-sans">{t("Wallet")}</h1>
            <p className="sw-home-welcome-sub">
              {t("Your balance, withdrawals and commission history.")}
            </p>
          </div>
        </header>

        {toast && <Toast isOpen title={toast} onClose={() => setToast(null)} />}

        {state === "loading" && (
          <div className="flex flex-col gap-6" aria-busy="true">
            <span className="sr-only">Loading your wallet</span>
            <Skeleton className="h-52 rounded-2xl" />
            <Skeleton className="h-44 rounded-2xl" />
          </div>
        )}

        {state === "error" && (
          <ErrorState
            title="Couldn't load your wallet"
            message={`${error} No balance is shown until this loads.`}
            onRetry={load}
          />
        )}

        {state === "ready" && (
          <div className="flex flex-col gap-8">
            {/* Two-Column Hero Balance & Highlights Card */}
            <div className="sw-wallet-balance-card">
              <div className="grid grid-cols-1 lg:grid-cols-[1fr_auto_1fr] items-center gap-6 lg:gap-8">
                {/* Left Column: Balance + Action */}
                <div className="min-w-0">
                  <p className="m-0 text-label font-medium text-text-secondary">
                    {t("Available Balance")}
                  </p>
                  <p className="sw-home-balance-value tabular-nums">
                    {formatPaise(balancePaise)}
                  </p>

                  {!hasBank ? (
                    <div className="mt-5">
                      <Link href="/settings#bank" className="sw-wallet-cta-pill w-full sm:w-auto">
                        <svg
                          width="17"
                          height="17"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.9"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          aria-hidden="true"
                        >
                          <path d="M3 10h18" />
                          <path d="M5 10v8M9 10v8M15 10v8M19 10v8" />
                          <path d="M3 20h18" />
                          <path d="M12 3 3 8h18z" />
                        </svg>
                        <span>Add bank details to withdraw</span>
                        <span aria-hidden="true">→</span>
                      </Link>
                      {needsBank && (
                        <p className="m-0 mt-2.5 text-meta text-danger">
                          Your bank account is no longer on file, so the withdrawal was not created.
                        </p>
                      )}
                    </div>
                  ) : (
                    <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-start">
                      <div className="w-full sm:max-w-56">
                        <Input
                          label="Amount to withdraw"
                          inputMode="decimal"
                          autoComplete="off"
                          placeholder="0.00"
                          value={amount}
                          onChange={(e) => setAmount(e.target.value)}
                          onBlur={() => setAmountTouched(true)}
                          error={amountTouched && trimmedAmount.length > 0 && !amountValid}
                          helperText={
                            amountTouched && amountProblem()
                              ? amountProblem()
                              : `In rupees. Up to ${formatPaise(balancePaise)}.`
                          }
                        />
                      </div>
                      <button
                        type="button"
                        className="sw-wallet-cta-pill w-full sm:w-auto sm:mt-7"
                        disabled={!amountValid || balancePaise <= 0}
                        onClick={openConfirm}
                      >
                        <span>Withdraw</span>
                        <span aria-hidden="true">→</span>
                      </button>
                    </div>
                  )}
                </div>

                {/* Vertical Divider */}
                <div className="hidden lg:block w-px h-40 bg-border shrink-0" aria-hidden="true" />

                {/* Right Column: 3 Highlights */}
                <div className="flex flex-col gap-4 min-w-0">
                  <div className="flex items-start gap-3.5">
                    <span className="sw-wallet-feat-icon sw-wallet-feat-gold" aria-hidden="true">
                      <svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor">
                        <path d="M13 2 4 14h6l-1 8 9-12h-6l1-8z" />
                      </svg>
                    </span>
                    <div className="min-w-0">
                      <div className="font-sans font-bold text-label text-text">
                        Instant Withdrawals
                      </div>
                      <div className="text-meta text-text-secondary mt-0.5">
                        Get your earnings directly to your bank.
                      </div>
                    </div>
                  </div>

                  <div className="flex items-start gap-3.5">
                    <span className="sw-wallet-feat-icon sw-wallet-feat-mint" aria-hidden="true">
                      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M12 3 4 7v6c0 4.5 3.4 7.7 8 9 4.6-1.3 8-4.5 8-9V7l-8-4Z" />
                        <path d="m9 12 2 2 4-4" />
                      </svg>
                    </span>
                    <div className="min-w-0">
                      <div className="font-sans font-bold text-label text-text">
                        Secure &amp; Safe
                      </div>
                      <div className="text-meta text-text-secondary mt-0.5">
                        Your funds are always protected.
                      </div>
                    </div>
                  </div>

                  <div className="flex items-start gap-3.5">
                    <span className="sw-wallet-feat-icon sw-wallet-feat-green" aria-hidden="true">
                      <svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor">
                        <rect x="4" y="13" width="4" height="8" rx="1" />
                        <rect x="10" y="9" width="4" height="12" rx="1" />
                        <rect x="16" y="4" width="4" height="17" rx="1" />
                      </svg>
                    </span>
                    <div className="min-w-0">
                      <div className="font-sans font-bold text-label text-text">
                        Track Earnings
                      </div>
                      <div className="text-meta text-text-secondary mt-0.5">
                        View balance, withdrawals and commission history.
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Withdrawals Section */}
            <section>
              <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                <div className="flex items-center gap-2.5">
                  <span className="sw-wallet-section-icon" aria-hidden="true">
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M12 4v11m0 0-4-4m4 4 4-4" />
                      <path d="M5 19h14" />
                    </svg>
                  </span>
                  <h2 className="m-0 font-sans font-bold text-title text-text">Withdrawals</h2>
                </div>

                <a href="#wallet-activity" className="sw-wallet-history-btn">
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
                    <path d="M3 3v5h5" />
                    <path d="M12 7v5l3 2" />
                  </svg>
                  <span>Withdrawal History</span>
                </a>
              </div>

              {payouts.length === 0 ? (
                <div className="sw-wallet-empty-dashed">
                  <div className="mx-auto w-14 h-12 flex items-center justify-center mb-3" aria-hidden="true">
                    <svg width="54" height="46" viewBox="0 0 56 48" fill="none">
                      <path d="M14 14 L38 5 L42 15 L14 15 Z" fill="#F2CE63" stroke="#9B751C" strokeWidth="1.4" />
                      <path d="M18 14 L44 9 L46 18 L18 18 Z" fill="#F6DC87" stroke="#9B751C" strokeWidth="1.4" />
                      <rect x="8" y="15" width="38" height="27" rx="4" fill="#F4FAF1" stroke="#1E5D22" strokeWidth="2" />
                      <rect x="34" y="24" width="14" height="9" rx="3" fill="#E3F2DD" stroke="#1E5D22" strokeWidth="1.8" />
                      <circle cx="40" cy="28.5" r="1.6" fill="#1E5D22" />
                    </svg>
                  </div>
                  <h3 className="m-0 font-sans font-bold text-heading text-text">
                    No withdrawals yet
                  </h3>
                  <p className="m-0 mt-1.5 text-meta text-text-secondary">
                    Withdrawals you make will appear here with their status.
                  </p>
                </div>
              ) : (
                <Table className="sw-store-table">
                  <Thead>
                    <Tr>
                      <Th>Requested</Th>
                      <Th align="right">Amount</Th>
                      <Th>Destination</Th>
                      <Th>Status</Th>
                    </Tr>
                  </Thead>
                  <Tbody>
                    {payouts.map((p) => (
                      <Tr key={p.id}>
                        <Td label="Requested">
                          <span className="text-text-secondary">{formatDate(p.createdAt)}</span>
                        </Td>
                        <Td label="Amount" align="right">
                          <span className="font-sans font-bold tabular-nums text-text">
                            {formatPaise(p.amountPaise)}
                          </span>
                        </Td>
                        <Td label="Destination">
                          {p.bankSnapshot?.last4 ? (
                            <span className="text-text tabular-nums">•• {p.bankSnapshot.last4}</span>
                          ) : (
                            <span className="text-text-muted">—</span>
                          )}
                        </Td>
                        <Td label="Status">
                          <Badge variant={STATUS_VARIANT[p.status]}>{p.status}</Badge>
                        </Td>
                      </Tr>
                    ))}
                  </Tbody>
                </Table>
              )}
            </section>

            {/* Activity Ledger Section */}
            <section id="wallet-activity">
              <h2 className="m-0 mb-4 font-sans font-bold text-title text-text">Activity</h2>
              {ledger.length === 0 ? (
                <EmptyState
                  title="No activity yet"
                  description="Commission you earn and withdrawals you make will be listed here."
                />
              ) : (
                <Table className="sw-store-table">
                  <Thead>
                    <Tr>
                      <Th>Date</Th>
                      <Th>Description</Th>
                      <Th align="right">Amount</Th>
                    </Tr>
                  </Thead>
                  <Tbody>
                    {ledger.map((row) => (
                      <Tr key={row.id}>
                        <Td label="Date">
                          <span className="text-text-secondary">{formatDate(row.createdAt)}</span>
                        </Td>
                        <Td label="Description">
                          <span className="text-text">{describe(row)}</span>
                        </Td>
                        <Td label="Amount" align="right">
                          <span
                            className={`font-sans font-bold tabular-nums ${
                              row.amountPaise > 0 ? "text-primary" : "text-text"
                            }`}
                          >
                            {row.amountPaise > 0 ? "+" : "−"}
                            {formatPaise(Math.abs(row.amountPaise))}
                          </span>
                        </Td>
                      </Tr>
                    ))}
                  </Tbody>
                </Table>
              )}
            </section>
          </div>
        )}
      </div>

      {/* Confirmation Modal */}
      <Modal
        isOpen={confirming}
        onClose={closeConfirm}
        dismissible={!submitting}
        title={`Withdraw ${formatPaise(amountPaise)}?`}
        description={
          bank?.last4
            ? `Your request will be reviewed by the Superadmin and credited to your bank account ending ${bank.last4} once approved. Your balance is held straight away.`
            : "Your request will be reviewed by the Superadmin before bank credit. Your balance is held straight away."
        }
        actions={
          <>
            <Button variant="ghost" onClick={closeConfirm} disabled={submitting}>
              Cancel
            </Button>
            <Button variant="primary" onClick={submitWithdrawal} loading={submitting}>
              Withdraw
            </Button>
          </>
        }
      >
        {submitError && (
          <p role="alert" className="m-0 mt-3 text-body text-danger">
            {submitError}
          </p>
        )}
      </Modal>
    </div>
  );
}

function newIdempotencyKey(uid: string): string {
  return `${uid}_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`;
}

function toMillis(value: unknown): number | null {
  const ts = value as { toMillis?: () => number } | undefined;
  return typeof ts?.toMillis === "function" ? ts.toMillis() : null;
}

function formatDate(millis: number | null): string {
  if (!millis) return "—";
  return new Date(millis).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function describe(row: LedgerRow): string {
  const ref = row.referenceId ? ` ${shortRef(row.referenceId)}` : "";
  switch (row.type) {
    case "commission":
      return `Commission for order${ref}`;
    case "withdrawal":
      return "Withdrawal request";
    case "purchase":
      return `Purchase${ref}`;
    case "reversal":
      return `Refund: withdrawal rejected${ref}`;
    case "rank_reward":
      return row.label ? `Rank reward: ${row.label}` : "Rank reward";
    case "admin_pool":
      return row.label ? `Special admin pool, ${row.label}` : "Special admin pool";
    default:
      return row.type;
  }
}

function shortRef(ref: string): string {
  return `#${ref.length > 12 ? `${ref.slice(0, 12)}…` : ref}`;
}

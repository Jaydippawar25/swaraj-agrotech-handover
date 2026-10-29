"use client";

import React, { useCallback, useEffect, useState } from "react";
import { collection, doc, getDoc, getDocs, orderBy, query, where } from "firebase/firestore";
import { useAuth } from "@/components/AuthProvider";
import { PageHeader } from "@/components/layout/PageHeader";
import { Badge, type BadgeVariant } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { Input } from "@/components/ui/Input";
import { LinkButton } from "@/components/ui/LinkButton";
import { Modal } from "@/components/ui/Modal";
import { Skeleton } from "@/components/ui/Skeleton";
import { Table, Tbody, Td, Th, Thead, Tr } from "@/components/ui/Table";
import { Toast } from "@/components/ui/Toast";
import { db } from "@/lib/firebase";
import { formatPaise } from "@/lib/money";
import type { BankDetailsView } from "@/lib/types";

/**
 * Wallet (M5.1b, plan §7.3 — closes I-19, I-20 and I-29).
 *
 * Three rules govern this page:
 *
 *   1. **No optimistic arithmetic (I-29).** The old version subtracted the
 *      withdrawal from the balance in the browser and pushed a fabricated payout
 *      row into the list. If the server had done something different — rounded,
 *      refused, deduplicated an idempotent retry — the screen would have lied
 *      until a reload. After a successful request everything is re-fetched.
 *   2. **A withdrawal needs a bank account** (§7.4, Q4a). With none on file the
 *      Withdraw control is replaced by a link to `/settings#bank`; the server's
 *      409 is still handled, because the details can be removed between the page
 *      loading and the request being sent.
 *   3. **Every query is wrapped**: a failure shows an `ErrorState` with a retry,
 *      never an empty ledger that looks like an account with no history (I-30).
 */

type PayoutStatus = "requested" | "approved" | "completed" | "rejected";

interface LedgerRow {
  id: string;
  type: string;
  amountPaise: number;
  referenceId?: string;
  /** M6.3: the display snapshot on rank-reward and pool credits. */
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

/** Rupees, with at most two decimals. Anything else is rejected before submit. */
const AMOUNT_PATTERN = /^\d+(\.\d{1,2})?$/;

export default function WalletPage() {
  const { user } = useAuth();

  const [balancePaise, setBalancePaise] = useState(0);
  const [ledger, setLedger] = useState<LedgerRow[]>([]);
  const [payouts, setPayouts] = useState<PayoutRow[]>([]);
  const [bank, setBank] = useState<BankDetailsView | null>(null);

  const [state, setState] = useState<LoadState>("loading");
  const [error, setError] = useState("");

  const [amount, setAmount] = useState("");
  const [amountTouched, setAmountTouched] = useState(false);
  const [confirming, setConfirming] = useState(false);
  /**
   * The idempotency key for the withdrawal currently being confirmed.
   *
   * It is minted **once, when the modal opens**, and reused for every submit
   * attempt from that modal — including a retry after an error or a dropped
   * connection. Generating it per click was a money bug: a request that reached
   * the server but whose response was lost would be retried under a new key,
   * and the server, seeing a key it had never stored, would create a **second**
   * payout and debit the wallet twice. One key per intent means the retry lands
   * on the existing payout and returns it.
   *
   * Cleared on success, and on cancel or close — at which point the next
   * withdrawal is a genuinely new intent and deserves a new key.
   */
  const [pendingKey, setPendingKey] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const [needsBank, setNeedsBank] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  /** Wallet, ledger, payouts and the masked bank view, in one pass. */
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

  /** Cancel or close: this intent is abandoned, so its key goes with it. */
  const closeConfirm = () => {
    // Never abandon an intent while its request is in flight (M5.1c §4.2, R9).
    // Dropping `pendingKey` mid-submit is what allowed a lost response to be
    // retried under a new key, creating a second payout. The dialog is also
    // non-dismissible while submitting, so this is the belt to that braces.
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
        // The same key on every attempt for this intent. A retry after a lost
        // response returns the payout already created, instead of making another.
        body: JSON.stringify({ amountPaise, idempotencyKey: pendingKey }),
      });
      const body = await res.json();

      if (!res.ok) {
        if (body.code === "BANK_DETAILS_REQUIRED") {
          // The account was removed between this page loading and the request.
          // No payout was created, and the user has to go and add bank details
          // before trying again, so this intent is over: drop the key.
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
      setToast(`Withdrawal of ${formatPaise(amountPaise)} requested.`);

      // I-29: re-read the wallet, ledger and payouts. No local arithmetic, and
      // no fabricated payout row — the server is the only source of these.
      await load();
    } catch (err: unknown) {
      setSubmitError(err instanceof Error ? err.message : "Couldn't request that withdrawal.");
    } finally {
      setSubmitting(false);
    }
  };

  const hasBank = bank !== null && !needsBank;

  return (
    <div className="w-full">
      <PageHeader title="Wallet" description="Your balance, withdrawals and commission history." />

      {toast && <Toast isOpen title={toast} onClose={() => setToast(null)} />}

      {state === "loading" && (
        <div className="flex flex-col gap-8" aria-busy="true">
          <span className="sr-only">Loading your wallet</span>
          <Skeleton className="h-44 rounded-xl" />
          <Skeleton className="h-40 rounded-xl" />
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
        <div className="flex flex-col gap-10">
          {/* Balance. Withdraw is the only filled button on the page. */}
          <Card>
            <p className="m-0 text-meta text-text-muted">Available balance</p>
            <p className="m-0 mt-2 font-display text-money tabular-nums text-text">
              {formatPaise(balancePaise)}
            </p>

            {!hasBank ? (
              <div className="mt-6">
                <LinkButton href="/settings#bank" variant="outline">
                  Add bank details to withdraw
                </LinkButton>
                <p className="m-0 mt-3 text-meta text-text-muted">
                  {needsBank
                    ? "Your bank account is no longer on file, so the withdrawal was not created."
                    : "Withdrawals go to a bank account. Add one to get started."}
                </p>
              </div>
            ) : (
              <div className="mt-6 flex flex-col gap-4 sm:flex-row sm:items-start">
                <div className="w-full sm:max-w-60">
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
                <Button
                  variant="primary"
                  className="w-full sm:w-auto sm:mt-8"
                  disabled={!amountValid || balancePaise <= 0}
                  onClick={openConfirm}
                >
                  Withdraw
                </Button>
              </div>
            )}
          </Card>

          {/* Withdrawal requests */}
          <section>
            <h2 className="m-0 mb-4 text-title text-text">Withdrawal requests</h2>
            {payouts.length === 0 ? (
              <EmptyState
                title="No withdrawals yet"
                description="Requests you make will appear here with their status."
              />
            ) : (
              <Table>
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
                        <span className="font-display tabular-nums text-text">
                          {formatPaise(p.amountPaise)}
                        </span>
                      </Td>
                      <Td label="Destination">
                        {/* Q5: only ever the masked snapshot. Payouts requested
                            before M5.1b carry no snapshot at all. */}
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

          {/* Ledger */}
          <section>
            <h2 className="m-0 mb-4 text-title text-text">Activity</h2>
            {ledger.length === 0 ? (
              <EmptyState
                title="No activity yet"
                description="Commission you earn and withdrawals you make will be listed here."
              />
            ) : (
              <Table>
                <Thead>
                  <Tr>
                    <Th>Date</Th>
                    <Th>Description</Th>
                    <Th align="right">Amount</Th>
                  </Tr>
                </Thead>
                <Tbody>
                  {ledger.map((t) => (
                    <Tr key={t.id}>
                      <Td label="Date">
                        <span className="text-text-secondary">{formatDate(t.createdAt)}</span>
                      </Td>
                      <Td label="Description">
                        <span className="text-text">{describe(t)}</span>
                      </Td>
                      <Td label="Amount" align="right">
                        {/* A withdrawal is not an error, so it is neutral, not red. */}
                        <span
                          className={`font-display tabular-nums ${
                            t.amountPaise > 0 ? "text-primary" : "text-text"
                          }`}
                        >
                          {t.amountPaise > 0 ? "+" : "−"}
                          {formatPaise(Math.abs(t.amountPaise))}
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

      {/* Confirmation. Names the amount and the destination in plain language. */}
      <Modal
        isOpen={confirming}
        onClose={closeConfirm}
        dismissible={!submitting}
        title={`Withdraw ${formatPaise(amountPaise)}?`}
        description={
          bank?.last4
            ? `The amount goes to your account ending ${bank.last4}. Your balance is reduced straight away, and returns if the request is rejected.`
            : "Your balance is reduced straight away, and returns if the request is rejected."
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

/**
 * A client-generated idempotency key, so a double submit or a retried request
 * cannot produce two payouts for one intent.
 *
 * Module scope on purpose: `Date.now` and `Math.random` are impure, and React's
 * purity lint rule rightly refuses them anywhere inside a component body, even
 * in an event handler where they are in fact safe.
 */
function newIdempotencyKey(uid: string): string {
  return `${uid}_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`;
}

/** Millis from a Firestore timestamp, or null when it is missing. */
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

/** Plain language for a ledger row, rather than the stored type string. */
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
      // Only one code path writes this: admin/payouts/process, when a payout is
      // rejected and the amount is returned to the wallet. `referenceId` is the
      // payout ID, not an order ID.
      return `Refund: withdrawal rejected${ref}`;
    // M6.3 (UX §2.8): the label is the snapshot written with the credit.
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

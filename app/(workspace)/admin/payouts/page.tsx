"use client";

import React, { useCallback, useMemo, useState } from "react";
import { useAuth } from "@/components/AuthProvider";
import { useLanguage } from "@/components/LanguageProvider";
import { Badge, type BadgeVariant } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { Skeleton } from "@/components/ui/Skeleton";
import { Toast } from "@/components/ui/Toast";
import { LoadMore } from "@/components/lists/LoadMore";
import { useCursorList, type Page } from "@/components/lists/useCursorList";
import { formatPaise } from "@/lib/money";

type PayoutStatus = "requested" | "approved" | "completed" | "rejected";
type TabKey = "all" | PayoutStatus;

interface BankSnapshot {
  holderName: string | null;
  ifsc: string | null;
  last4: string | null;
}

interface PayoutRow {
  id: string;
  userId: string;
  userName?: string | null;
  amountPaise: number;
  status: PayoutStatus;
  bankSnapshot?: BankSnapshot;
  bankRef?: string;
  createdAt: number;
  updatedAt: number;
}

type Counts = {
  all: number;
  requested: number;
  approved: number;
  completed: number;
  rejected: number;
};

type DialogState =
  | { kind: "approve"; payout: PayoutRow }
  | { kind: "complete"; payout: PayoutRow }
  | { kind: "reject"; payout: PayoutRow };

const TABS: Array<{ key: TabKey; label: string; emptyTitle: string; emptyDesc: string }> = [
  {
    key: "all",
    label: "All",
    emptyTitle: "No payout requests yet",
    emptyDesc: "Withdrawal requests submitted by members will appear here.",
  },
  {
    key: "requested",
    label: "Requested",
    emptyTitle: "No pending payout requests",
    emptyDesc: "All withdrawal requests have been reviewed.",
  },
  {
    key: "approved",
    label: "Approved",
    emptyTitle: "No approved payouts awaiting transfer",
    emptyDesc: "Approved requests ready for bank settlement will appear here.",
  },
  {
    key: "completed",
    label: "Completed",
    emptyTitle: "No completed payouts yet",
    emptyDesc: "Settled payouts with bank references appear here.",
  },
  {
    key: "rejected",
    label: "Rejected",
    emptyTitle: "No rejected payouts",
    emptyDesc: "Rejected withdrawal requests (refunded to wallet) appear here.",
  },
];

const STATUS_META: Record<PayoutStatus, { label: string; variant: BadgeVariant }> = {
  requested: { label: "Requested", variant: "warning" },
  approved: { label: "Approved", variant: "gold" },
  completed: { label: "Completed", variant: "success" },
  rejected: { label: "Rejected", variant: "danger" },
};

function formatIstTimestamp(ms: number): string {
  try {
    return new Date(ms).toLocaleString("en-IN", {
      timeZone: "Asia/Kolkata",
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
    });
  } catch {
    return "—";
  }
}

function displayMember(p: PayoutRow): string {
  return p.userName?.trim() || p.userId;
}

function formatBankSummary(snap?: BankSnapshot): string {
  if (!snap || (!snap.holderName && !snap.last4 && !snap.ifsc)) {
    return "No bank snapshot";
  }
  const masked = snap.last4 ? `•••• ${snap.last4}` : "Account on file";
  const parts = [snap.holderName, masked, snap.ifsc].filter(Boolean);
  return parts.join(" · ");
}

export default function AdminPayoutsPage() {
  const { user, loading: authLoading } = useAuth();
  const { t } = useLanguage();

  const [tab, setTab] = useState<TabKey>("all");
  const [search, setSearch] = useState("");
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const [bankRef, setBankRef] = useState("");
  const [busy, setBusy] = useState(false);
  const [dialogError, setDialogError] = useState("");
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const listKey = user ? `payouts:${tab}` : null;

  const fetchPage = useCallback(
    async (cursor: string | null): Promise<Page<PayoutRow, Counts>> => {
      if (!user) throw new Error("Sign in to view payouts.");
      const token = await user.getIdToken();
      const params = new URLSearchParams({ limit: "25" });
      if (tab !== "all") params.set("status", tab);
      if (cursor) params.set("cursor", cursor);

      const res = await fetch(`/api/admin/payouts?${params.toString()}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const body = await res.json();
      if (!res.ok) {
        throw new Error(body.error || "Couldn't load payout requests.");
      }

      return {
        items: (body.payouts ?? []) as PayoutRow[],
        nextCursor: (body.nextCursor ?? null) as string | null,
        extra: body.counts as Counts,
      };
    },
    [user, tab]
  );

  const list = useCursorList<PayoutRow, Counts>(listKey, fetchPage);
  const counts: Counts = list.extra ?? {
    all: 0,
    requested: 0,
    approved: 0,
    completed: 0,
    rejected: 0,
  };

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return list.items;
    return list.items.filter((p) => {
      const hay = [
        p.id,
        p.userId,
        p.userName ?? "",
        p.bankRef ?? "",
        p.bankSnapshot?.holderName ?? "",
        p.bankSnapshot?.ifsc ?? "",
        p.bankSnapshot?.last4 ?? "",
      ]
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [list.items, search]);

  const openDialog = (next: DialogState) => {
    setDialog(next);
    setBankRef("");
    setDialogError("");
  };

  const closeDialog = () => {
    if (busy) return;
    setDialog(null);
    setBankRef("");
    setDialogError("");
  };

  const submitProcess = async () => {
    if (!dialog || !user) return;
    setBusy(true);
    setDialogError("");

    const nextStatus: PayoutStatus =
      dialog.kind === "approve"
        ? "approved"
        : dialog.kind === "complete"
          ? "completed"
          : "rejected";

    try {
      const token = await user.getIdToken();
      const res = await fetch("/api/admin/payouts/process", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          payoutId: dialog.payout.id,
          status: nextStatus,
          ...(dialog.kind === "complete" && bankRef.trim() ? { bankRef: bankRef.trim() } : {}),
        }),
      });
      const body = await res.json();
      if (!res.ok) {
        throw new Error(body.error || "Couldn't process payout.");
      }

      const who = displayMember(dialog.payout);
      const amt = formatPaise(dialog.payout.amountPaise);
      if (nextStatus === "approved") {
        setToastMessage(`Approved ${amt} payout for ${who}.`);
      } else if (nextStatus === "completed") {
        setToastMessage(`Marked ${amt} payout for ${who} as completed.`);
      } else {
        setToastMessage(`Rejected payout for ${who} and refunded ${amt} to wallet.`);
      }

      setDialog(null);
      setBankRef("");
      list.reload();
    } catch (err: unknown) {
      setDialogError(err instanceof Error ? err.message : "Failed to update payout status.");
    } finally {
      setBusy(false);
    }
  };

  const renderActions = (payout: PayoutRow) => {
    if (payout.status === "requested") {
      return (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="primary"
            onClick={() => openDialog({ kind: "approve", payout })}
          >
            {t("Approve")}
          </Button>
          <Button
            size="sm"
            variant="danger"
            onClick={() => openDialog({ kind: "reject", payout })}
          >
            {t("Reject")}
          </Button>
        </div>
      );
    }
    if (payout.status === "approved") {
      return (
        <Button
          size="sm"
          variant="primary"
          onClick={() => openDialog({ kind: "complete", payout })}
        >
          {t("Mark Completed")}
        </Button>
      );
    }
    return (
      <span className="text-meta text-text-muted">
        {payout.bankRef ? `Ref: ${payout.bankRef}` : formatIstTimestamp(payout.updatedAt)}
      </span>
    );
  };

  const tabMeta = TABS.find((item) => item.key === tab) ?? TABS[0];

  return (
    <div className="w-full max-w-[1400px] mx-auto px-4 pt-4 pb-16 sm:px-8 sm:pt-6">
      {/* Header Banner */}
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
              <rect x="2" y="6" width="20" height="12" rx="2" />
              <circle cx="12" cy="12" r="2.5" />
              <path d="M6 12h.01M18 12h.01" />
            </svg>
          </div>
          <div className="min-w-0">
            <h1 className="m-0 font-display text-2xl sm:text-[1.875rem] font-extrabold text-text tracking-[-0.01em] leading-tight">
              {t("Payouts")}
            </h1>
            <p className="m-0 mt-1 text-sm text-text-secondary">
              {t("Review member withdrawal requests, approve bank transfers, and record UTR references.")}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <span className="inline-flex items-center gap-2 rounded-full border border-border bg-surface px-3 py-1.5 text-xs font-semibold text-text">
            <span
              aria-hidden="true"
              className={`h-2 w-2 rounded-full ${counts.requested > 0 ? "bg-warning" : "bg-primary"}`}
            />
            {counts.requested.toLocaleString("en-IN")} {t("Requested")}
          </span>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => list.reload()}
            disabled={!user || list.status === "loading"}
            className="rounded-xl"
          >
            {t("Refresh")}
          </Button>
        </div>
      </header>

      {/* Summary KPI Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        {[
          { label: "Pending Review", value: counts.requested, tone: "text-warning", hint: "Awaiting approval" },
          { label: "Approved", value: counts.approved, tone: "text-gold", hint: "Ready for bank payout" },
          { label: "Completed", value: counts.completed, tone: "text-primary", hint: "Settled transfers" },
          { label: "Rejected", value: counts.rejected, tone: "text-danger", hint: "Refunded to wallet" },
        ].map((stat) => (
          <div
            key={stat.label}
            className="rounded-2xl border border-border border-l-4 border-l-primary bg-surface px-5 py-4 shadow-xs"
          >
            <div className="text-meta font-medium text-text-secondary">{t(stat.label)}</div>
            <div className={`font-display text-2xl font-extrabold tabular-nums mt-1 ${stat.tone}`}>
              {user ? stat.value.toLocaleString("en-IN") : "0"}
            </div>
            <div className="text-meta text-text-muted mt-0.5">{t(stat.hint)}</div>
          </div>
        ))}
      </section>

      {/* Filter Tabs + Search Bar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-5">
        <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label={t("Payout status")}>
          {TABS.map((item) => {
            const active = item.key === tab;
            const count = counts[item.key];
            return (
              <button
                key={item.key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setTab(item.key)}
                className={`inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs font-semibold border cursor-pointer transition-colors ${
                  active
                    ? "bg-primary text-primary-fg border-primary shadow-2xs"
                    : "bg-surface text-text-secondary border-border hover:text-text hover:bg-primary-soft/35"
                }`}
              >
                <span>{t(item.label)}</span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] font-bold tabular-nums ${
                    active ? "bg-white/20 text-white" : "bg-surface-muted text-text"
                  }`}
                >
                  {user ? count.toLocaleString("en-IN") : "0"}
                </span>
              </button>
            );
          })}
        </div>

        <div className="w-full md:w-72">
          <Input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t("Search loaded payouts (name, IFSC, ID)...")}
            aria-label={t("Search loaded payouts")}
          />
        </div>
      </div>

      {/* Main Content */}
      {!authLoading && !user ? (
        <EmptyState
          title={t("Sign in as Superadmin to manage payouts")}
          description={t("Payout requests and bank snapshots are loaded securely from your admin session.")}
        />
      ) : list.status === "loading" ? (
        <div className="flex flex-col gap-3" aria-busy="true">
          <Skeleton className="h-16 rounded-2xl" />
          <Skeleton className="h-16 rounded-2xl" />
          <Skeleton className="h-16 rounded-2xl" />
        </div>
      ) : list.status === "error" ? (
        <ErrorState
          title={t("Couldn't load payouts")}
          message={list.error}
          onRetry={list.reload}
        />
      ) : filteredItems.length === 0 ? (
        <EmptyState
          title={search.trim() ? t("No matching payouts on this page") : t(tabMeta.emptyTitle)}
          description={
            search.trim()
              ? t("Try clearing your search filter or loading more rows.")
              : t(tabMeta.emptyDesc)
          }
          action={
            search.trim() ? (
              <Button variant="outline" size="sm" onClick={() => setSearch("")}>
                {t("Clear search")}
              </Button>
            ) : undefined
          }
        />
      ) : (
        <>
          {/* Desktop Table */}
          <div className="hidden md:block rounded-2xl border border-border bg-surface shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="border-b border-border bg-primary-soft/35 text-meta font-semibold text-text-secondary">
                    <th className="py-3.5 px-5">{t("Member")}</th>
                    <th className="py-3.5 px-4">{t("Amount")}</th>
                    <th className="py-3.5 px-4">{t("Bank Destination")}</th>
                    <th className="py-3.5 px-4">{t("Status")}</th>
                    <th className="py-3.5 px-4">{t("Requested")}</th>
                    <th className="py-3.5 px-5 text-right">{t("Actions")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {filteredItems.map((payout) => {
                    const meta = STATUS_META[payout.status] ?? {
                      label: payout.status,
                      variant: "silver" as BadgeVariant,
                    };
                    return (
                      <tr key={payout.id} className="hover:bg-bg/45 transition-colors">
                        <td className="py-3.5 px-5 align-middle">
                          <div className="font-semibold text-body text-text">
                            {displayMember(payout)}
                          </div>
                          <div className="text-meta text-text-muted font-mono">
                            {payout.id}
                          </div>
                        </td>
                        <td className="py-3.5 px-4 align-middle">
                          <span className="font-display text-base font-bold text-text tabular-nums">
                            {formatPaise(payout.amountPaise)}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 align-middle">
                          <div className="text-body text-text">
                            {payout.bankSnapshot?.holderName || "—"}
                          </div>
                          <div className="text-meta text-text-secondary font-mono">
                            {payout.bankSnapshot?.last4 ? `•••• ${payout.bankSnapshot.last4}` : "No account"}
                            {payout.bankSnapshot?.ifsc ? ` · ${payout.bankSnapshot.ifsc}` : ""}
                          </div>
                        </td>
                        <td className="py-3.5 px-4 align-middle">
                          <div className="flex flex-col items-start gap-1">
                            <Badge variant={meta.variant} size="sm">
                              {meta.label}
                            </Badge>
                            {payout.bankRef && (
                              <span className="text-meta text-text-muted font-mono">
                                UTR: {payout.bankRef}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-3.5 px-4 align-middle text-meta text-text-secondary whitespace-nowrap">
                          {formatIstTimestamp(payout.createdAt)}
                        </td>
                        <td className="py-3.5 px-5 align-middle text-right">
                          <div className="inline-flex justify-end">{renderActions(payout)}</div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Mobile Cards */}
          <div className="md:hidden flex flex-col gap-3">
            {filteredItems.map((payout) => {
              const meta = STATUS_META[payout.status] ?? {
                label: payout.status,
                variant: "silver" as BadgeVariant,
              };
              return (
                <div
                  key={payout.id}
                  className="rounded-2xl border border-border border-l-4 border-l-primary bg-surface p-4 shadow-xs flex flex-col gap-3"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="font-semibold text-body text-text truncate">
                        {displayMember(payout)}
                      </div>
                      <div className="text-meta text-text-muted font-mono truncate">{payout.id}</div>
                    </div>
                    <Badge variant={meta.variant} size="sm">
                      {meta.label}
                    </Badge>
                  </div>

                  <div className="flex items-baseline justify-between gap-2 border-y border-border/70 py-2.5">
                    <span className="font-display text-xl font-extrabold text-text tabular-nums">
                      {formatPaise(payout.amountPaise)}
                    </span>
                    <span className="text-meta text-text-secondary">
                      {formatIstTimestamp(payout.createdAt)}
                    </span>
                  </div>

                  <div className="text-meta text-text-secondary">
                    {formatBankSummary(payout.bankSnapshot)}
                  </div>

                  <div className="pt-1 flex justify-end">{renderActions(payout)}</div>
                </div>
              );
            })}
          </div>

          <LoadMore
            hasMore={Boolean(list.nextCursor)}
            loading={list.loadingMore}
            error={list.moreError}
            announcement={list.announcement}
            onLoadMore={list.loadMore}
            showEndMessage={list.items.length > 0}
          />
        </>
      )}

      {/* Confirmation Modal */}
      <Modal
        isOpen={Boolean(dialog)}
        onClose={closeDialog}
        dismissible={!busy}
        title={
          dialog?.kind === "approve"
            ? t("Approve payout request")
            : dialog?.kind === "complete"
              ? t("Mark payout completed")
              : t("Reject payout request")
        }
        description={
          dialog
            ? `${displayMember(dialog.payout)} · ${formatPaise(dialog.payout.amountPaise)}`
            : undefined
        }
        actions={
          dialog && (
            <>
              <Button variant="ghost" onClick={closeDialog} disabled={busy}>
                {t("Cancel")}
              </Button>
              <Button
                variant={dialog.kind === "reject" ? "danger" : "primary"}
                loading={busy}
                onClick={submitProcess}
              >
                {dialog.kind === "approve"
                  ? t("Confirm Approval")
                  : dialog.kind === "complete"
                    ? t("Confirm Completed")
                    : t("Confirm Reject & Refund")}
              </Button>
            </>
          )
        }
      >
        {dialog && (
          <div className="flex flex-col gap-4">
            <div className="rounded-xl border border-border bg-bg/60 p-3.5 text-meta flex flex-col gap-1.5">
              <div className="flex justify-between gap-2">
                <span className="text-text-secondary">{t("Member")}:</span>
                <span className="font-semibold text-text">{displayMember(dialog.payout)}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-text-secondary">{t("Amount")}:</span>
                <span className="font-display font-bold text-text tabular-nums">
                  {formatPaise(dialog.payout.amountPaise)}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-text-secondary">{t("Destination")}:</span>
                <span className="font-medium text-text text-right">
                  {formatBankSummary(dialog.payout.bankSnapshot)}
                </span>
              </div>
            </div>

            {dialog.kind === "approve" && (
              <p className="m-0 text-body text-text-secondary leading-relaxed">
                {t("Approving moves this withdrawal to the Approved queue so your team can complete the bank transfer.")}
              </p>
            )}

            {dialog.kind === "complete" && (
              <Input
                label={t("Bank / UTR Reference (optional)")}
                value={bankRef}
                onChange={(e) => setBankRef(e.target.value)}
                placeholder="e.g. UTR42910388492"
                helperText={t("Saved on the payout record for audit and member reference.")}
              />
            )}

            {dialog.kind === "reject" && (
              <p className="m-0 text-body text-danger leading-relaxed">
                {t("Rejecting this payout will immediately refund the full amount back to the member's wallet and record a reversal transaction.")}
              </p>
            )}

            {dialogError && (
              <p role="alert" className="m-0 text-meta font-semibold text-danger">
                {dialogError}
              </p>
            )}
          </div>
        )}
      </Modal>

      {toastMessage && (
        <Toast isOpen title={toastMessage} onClose={() => setToastMessage(null)} />
      )}
    </div>
  );
}

"use client";

import React, { useCallback, useState } from "react";
import { useAuth } from "@/components/AuthProvider";
import { useWorkspace } from "@/components/workspace/WorkspaceProvider";
import { PageHeader } from "@/components/layout/PageHeader";
import { Table, Thead, Tbody, Tr, Th, Td } from "@/components/ui/Table";
import { Badge, type BadgeVariant } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { Toast } from "@/components/ui/Toast";
import { Skeleton } from "@/components/ui/Skeleton";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { formatPaise } from "@/lib/money";
import { LoadMore } from "@/components/lists/LoadMore";
import { useCursorList, type Page } from "@/components/lists/useCursorList";

/**
 * Payout queue (M5.1b §7.5, closes the I-19 styling and D1 UI gap).
 *
 * D1: only a Superadmin can approve, reject or complete a payout. Admins see the
 * same queue read-only with a note — the API enforces this independently
 * (SI-8), the UI just doesn't offer buttons that would 403.
 *
 * Q5: the destination is only ever the masked snapshot. The API never returns a
 * full account number.
 */

type PayoutStatus = "requested" | "approved" | "completed" | "rejected";

interface PayoutRow {
  id: string;
  userId: string;
  userName: string | null;
  amountPaise: number;
  status: PayoutStatus;
  createdAt: number;
  bankRef?: string;
  bankSnapshot?: { holderName: string | null; ifsc: string | null; last4: string | null };
}

type LoadState = "loading" | "ready" | "error";

/** Per-tab totals from `GET /api/admin/payouts` (`count()` on the server). */
type PayoutCounts = { all: number } & Record<PayoutStatus, number>;

const FILTERS: Array<{ key: PayoutStatus | "all"; label: string }> = [
  { key: "requested", label: "Requested" },
  { key: "approved", label: "Approved" },
  { key: "completed", label: "Completed" },
  { key: "rejected", label: "Rejected" },
  { key: "all", label: "All" },
];

const STATUS_VARIANT: Record<PayoutStatus, BadgeVariant> = {
  requested: "warning",
  approved: "success",
  completed: "success",
  rejected: "danger",
};

type PendingAction =
  | { kind: "approved"; row: PayoutRow }
  | { kind: "rejected"; row: PayoutRow }
  | { kind: "completed"; row: PayoutRow };

export default function AdminPayoutsPage() {
  const { user } = useAuth();
  const { isSuperadmin } = useWorkspace();

  const [filter, setFilter] = useState<PayoutStatus | "all">("requested");

  const [pending, setPending] = useState<PendingAction | null>(null);
  const [bankRef, setBankRef] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [actionError, setActionError] = useState("");
  const [toast, setToast] = useState<string | null>(null);

  // M6.1 B6 (I-42, plan R6 Rev 3): the status tabs filter on the server, so the
  // "Requested" queue always holds every request however old. The tab is the
  // list key: switching loads page 1 of that status. Each tab's total comes
  // from the server's count(). Processing a payout reloads page 1 of the tab.
  const fetchPage = useCallback(
    async (cursor: string | null): Promise<Page<PayoutRow, PayoutCounts>> => {
      if (!user) throw new Error("You are not signed in.");
      const token = await user.getIdToken();
      const params = new URLSearchParams();
      if (filter !== "all") params.set("status", filter);
      if (cursor) params.set("cursor", cursor);
      const suffix = params.toString() ? `?${params.toString()}` : "";
      const res = await fetch(`/api/admin/payouts${suffix}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || "Couldn't load payouts.");
      return { items: (body.payouts ?? []) as PayoutRow[], nextCursor: body.nextCursor ?? null, extra: body.counts as PayoutCounts };
    },
    [user, filter]
  );
  const list = useCursorList<PayoutRow, PayoutCounts>(user ? `payouts|${filter}` : null, fetchPage);
  const visible = list.items;
  const counts = list.extra;
  const loadState: LoadState = list.status;
  const error = list.error;
  const fetchPayouts = list.reload;

  const closeModal = () => {
    if (submitting) return; // approve/reject/complete moves money (M5.1c §4.2)
    setPending(null);
    setBankRef("");
    setActionError("");
  };

  const submitAction = async () => {
    if (!user || !pending) return;
    setSubmitting(true);
    setActionError("");
    try {
      const token = await user.getIdToken();
      const res = await fetch("/api/admin/payouts/process", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          payoutId: pending.row.id,
          status: pending.kind,
          ...(pending.kind === "completed" && bankRef.trim() ? { bankRef: bankRef.trim() } : {}),
        }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || "Couldn't update the payout.");

      setToast(`Payout ${pending.kind}.`);
      closeModal();
      // Re-fetch rather than patching locally: the wallet may have been refunded.
      await fetchPayouts();
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : "Couldn't update the payout.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="w-full">
      <PageHeader
        title="Payouts"
        description={
          isSuperadmin
            ? "Approve, reject or complete withdrawal requests."
            : "Withdrawal requests. Approval requires a Superadmin."
        }
      />

      {toast && <Toast isOpen title={toast} onClose={() => setToast(null)} />}

      {/* Filter chips */}
      <div className="flex flex-wrap gap-2 mb-6" role="group" aria-label="Filter by status">
        {FILTERS.map((f) => {
          const selected = filter === f.key;
          return (
            <button
              key={f.key}
              type="button"
              aria-pressed={selected}
              onClick={() => setFilter(f.key)}
              className={`h-8 min-h-8 px-3 rounded-sm text-label font-medium cursor-pointer border transition-colors duration-fast focus-visible:outline-none focus-visible:shadow-focus-ring ${
                selected
                  ? "border-primary bg-primary-soft text-primary"
                  : "border-border bg-surface text-text-secondary hover:bg-surface-muted hover:text-text"
              }`}
            >
              {f.label}
              {counts ? ` (${counts[f.key].toLocaleString("en-IN")})` : ""}
            </button>
          );
        })}
      </div>

      {loadState === "loading" && (
        <div className="flex flex-col gap-2" aria-busy="true">
          <span className="sr-only">Loading payouts</span>
          {[1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-14" />
          ))}
        </div>
      )}

      {loadState === "error" && (
        <ErrorState title="Couldn't load payouts" message={error} onRetry={fetchPayouts} />
      )}

      {loadState === "ready" && visible.length === 0 && (
        <EmptyState
          title={filter === "all" ? "No payout requests yet" : `No ${filter} payouts`}
          description={
            filter === "all"
              ? "Withdrawal requests from clients will appear here."
              : "Try a different filter."
          }
        />
      )}

      {loadState === "ready" && visible.length > 0 && (
        <Table>
          <Thead>
            <Tr>
              <Th>Requested</Th>
              <Th>Client</Th>
              <Th align="right">Amount</Th>
              <Th>Destination</Th>
              <Th>Status</Th>
              <Th align="right">Actions</Th>
            </Tr>
          </Thead>
          <Tbody>
            {visible.map((p) => (
              <Tr key={p.id}>
                <Td label="Requested">
                  <span className="text-text-secondary">
                    {p.createdAt ? new Date(p.createdAt).toLocaleDateString("en-IN") : "—"}
                  </span>
                </Td>
                <Td label="Client">
                  <span className="flex flex-col @sm:items-start items-end">
                    <span className="text-text">{p.userName ?? "Unknown"}</span>
                    <span className="text-meta text-text-muted font-mono">{p.userId.slice(0, 8)}</span>
                  </span>
                </Td>
                <Td label="Amount" align="right">
                  <span className="font-display tabular-nums text-text">{formatPaise(p.amountPaise)}</span>
                </Td>
                <Td label="Destination">
                  {p.bankSnapshot?.last4 ? (
                    <span className="flex flex-col @sm:items-start items-end">
                      <span className="text-text">•• {p.bankSnapshot.last4}</span>
                      {p.bankSnapshot.ifsc && (
                        <span className="text-meta text-text-muted font-mono">{p.bankSnapshot.ifsc}</span>
                      )}
                    </span>
                  ) : (
                    <span className="text-text-muted">—</span>
                  )}
                </Td>
                <Td label="Status">
                  <Badge variant={STATUS_VARIANT[p.status]}>{p.status}</Badge>
                </Td>
                <Td label="Actions" align="right">
                  {!isSuperadmin ? (
                    p.status === "requested" || p.status === "approved" ? (
                      <span className="text-meta text-text-muted">Superadmin approval required</span>
                    ) : (
                      <span className="text-text-muted">—</span>
                    )
                  ) : (
                    <span className="flex gap-2 justify-end flex-wrap">
                      {p.status === "requested" && (
                        <>
                          <Button size="sm" variant="primary" onClick={() => setPending({ kind: "approved", row: p })}>
                            Approve
                          </Button>
                          <Button size="sm" variant="outline" onClick={() => setPending({ kind: "rejected", row: p })}>
                            Reject
                          </Button>
                        </>
                      )}
                      {p.status === "approved" && (
                        <Button size="sm" variant="primary" onClick={() => setPending({ kind: "completed", row: p })}>
                          Mark completed
                        </Button>
                      )}
                      {(p.status === "completed" || p.status === "rejected") && (
                        <span className="text-text-muted">—</span>
                      )}
                    </span>
                  )}
                </Td>
              </Tr>
            ))}
          </Tbody>
        </Table>
      )}

      {loadState === "ready" && visible.length > 0 && (
        <LoadMore
          hasMore={list.nextCursor !== null}
          loading={list.loadingMore}
          error={list.moreError}
          announcement={list.announcement}
          onLoadMore={list.loadMore}
          label="Load more payouts"
        />
      )}

      {/* Confirmations. Reject states plainly that the wallet is refunded. */}
      <Modal
        isOpen={pending !== null}
        onClose={closeModal}
        dismissible={!submitting}
        title={pending ? MODAL_TITLE[pending.kind] : ""}
        description={pending ? modalDescription(pending) : undefined}
        actions={
          <>
            <Button variant="ghost" onClick={closeModal} disabled={submitting}>
              Cancel
            </Button>
            <Button
              variant={pending?.kind === "rejected" ? "danger" : "primary"}
              onClick={submitAction}
              loading={submitting}
            >
              {pending ? MODAL_CONFIRM[pending.kind] : ""}
            </Button>
          </>
        }
      >
        {pending?.kind === "completed" && (
          <div className="mt-2">
            <Input
              label="Bank reference / UTR"
              helperText="Optional. Stored with the payout for reconciliation."
              value={bankRef}
              onChange={(e) => setBankRef(e.target.value)}
              autoComplete="off"
            />
          </div>
        )}
        {actionError && (
          <p role="alert" className="m-0 mt-3 text-body text-danger">
            {actionError}
          </p>
        )}
      </Modal>
    </div>
  );
}

const MODAL_TITLE: Record<PendingAction["kind"], string> = {
  approved: "Approve this payout?",
  rejected: "Reject this payout?",
  completed: "Mark this payout completed?",
};

const MODAL_CONFIRM: Record<PendingAction["kind"], string> = {
  approved: "Approve",
  rejected: "Reject and refund",
  completed: "Mark completed",
};

function modalDescription(pending: PendingAction): string {
  const who = pending.row.userName ?? pending.row.userId.slice(0, 8);
  const amount = formatPaise(pending.row.amountPaise);
  const dest = pending.row.bankSnapshot?.last4 ? ` to the account ending ${pending.row.bankSnapshot.last4}` : "";

  if (pending.kind === "approved") {
    return `${amount} for ${who}${dest} will be marked approved, ready to pay out.`;
  }
  if (pending.kind === "rejected") {
    return `${amount} will be returned to ${who}'s wallet balance. This cannot be undone.`;
  }
  return `${amount} for ${who}${dest} will be marked as paid.`;
}

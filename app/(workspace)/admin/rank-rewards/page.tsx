"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useAuth } from "@/components/AuthProvider";
import { PageHeader } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { Modal } from "@/components/ui/Modal";
import { Select } from "@/components/ui/Select";
import { Skeleton } from "@/components/ui/Skeleton";
import { Table, Tbody, Td, Th, Thead, Tr } from "@/components/ui/Table";
import { Textarea } from "@/components/ui/Textarea";
import { LoadMore } from "@/components/lists/LoadMore";
import { useCursorList, type Page } from "@/components/lists/useCursorList";
import { RankBadge, RewardStatusPill, SuspendedPill } from "@/components/ranks/RankBits";
import { transitionFast } from "@/lib/motion";
import type { RankReward } from "@/lib/ranks/config";
import { bulkBarText, bulkReason, bulkSummary, formatIstDate, rewardShort, rupees } from "@/lib/ranks/view";

/**
 * `/admin/rank-rewards` — the rank reward queue (M6.3 D4, UX §2.4). Superadmin.
 *
 * - Status tabs with counts (Waiting by default) and, on a status tab, a type
 *   filter (D3 DV11: not on "All"). Server-side filters, I-42 paging.
 * - Approve (money), Mark handed over (gift, optional note) and Reject (a
 *   required reason the member sees), each confirmed in a dialog that restates
 *   the member and the reward.
 * - Bulk selection of loaded, actionable rows with a bar that totals the money,
 *   a confirmation listing every recipient, and a per-item result panel.
 * - A suspended member's row is flagged; only Reject is allowed for it.
 */

interface Reward {
  id: string;
  uid: string;
  stepId: string;
  snapshot: { name: string; minMembers: number; reward: RankReward };
  status: "pending" | "credited" | "handed_over" | "rejected";
  unlockedAt: string | null;
  decidedAt: string | null;
  decidedByName: string | null;
  reason?: string;
  note?: string;
  member: { name: string | null; email: string | null; status: string | null };
}
type Counts = { all: number; pending: number; credited: number; handed_over: number; rejected: number };
type Tab = "pending" | "credited" | "handed_over" | "rejected" | "all";
type TypeFilter = "all" | "wallet" | "gift";

const TABS: Array<{ key: Tab; label: string; empty: string }> = [
  { key: "pending", label: "Waiting", empty: "Nothing waiting" },
  { key: "credited", label: "Credited", empty: "No credited rewards yet." },
  { key: "handed_over", label: "Handed over", empty: "No handed over rewards yet." },
  { key: "rejected", label: "Not approved", empty: "No not approved rewards yet." },
  { key: "all", label: "All", empty: "No rank rewards yet." },
];

type Dialog =
  | { kind: "approve"; reward: Reward }
  | { kind: "handover"; reward: Reward }
  | { kind: "reject"; reward: Reward }
  | { kind: "bulk-approve"; rewards: Reward[] }
  | { kind: "bulk-handover"; rewards: Reward[] };

type BulkResult = { title: string; failures: Array<{ name: string; reason: string }> };

const memberName = (r: Reward) => r.member.name ?? r.member.email ?? r.uid;
const actionable = (r: Reward) => r.status === "pending" && r.member.status === "active";

export default function RankRewardsPage() {
  const { user } = useAuth();
  const [tab, setTab] = useState<Tab>("pending");
  const [type, setType] = useState<TypeFilter>("all");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [dialogError, setDialogError] = useState("");
  const [notice, setNotice] = useState("");
  const [result, setResult] = useState<BulkResult | null>(null);
  const resultHeading = useRef<HTMLHeadingElement>(null);
  const selectAllRef = useRef<HTMLInputElement>(null);

  const effectiveType: TypeFilter = tab === "all" ? "all" : type;
  const key = user ? `${tab}|${effectiveType}` : null;

  const authed = useCallback(
    async (url: string, init: RequestInit = {}) => {
      if (!user) throw new Error("You are not signed in.");
      const token = await user.getIdToken();
      const res = await fetch(url, {
        ...init,
        headers: { ...(init.headers ?? {}), Authorization: `Bearer ${token}`, ...(init.body ? { "Content-Type": "application/json" } : {}) },
      });
      const body = await res.json().catch(() => ({}));
      return { res, body };
    },
    [user]
  );

  const fetchPage = useCallback(
    async (cursor: string | null): Promise<Page<Reward, Counts>> => {
      const params = new URLSearchParams();
      if (tab !== "all") params.set("status", tab);
      if (effectiveType !== "all") params.set("type", effectiveType);
      if (cursor) params.set("cursor", cursor);
      const { res, body } = await authed(`/api/admin/rank-rewards?${params.toString()}`);
      if (!res.ok) throw new Error(body.error || "Couldn't load rank rewards.");
      return { items: body.rewards as Reward[], nextCursor: body.nextCursor ?? null, extra: body.counts as Counts };
    },
    [authed, tab, effectiveType]
  );
  const list = useCursorList<Reward, Counts>(key, fetchPage);
  const counts = list.extra;

  // A new tab or type clears the selection (UX §2.4.3).
  const changeTab = (t: Tab) => {
    setTab(t);
    setSelected(new Set());
  };
  const changeType = (t: TypeFilter) => {
    setType(t);
    setSelected(new Set());
  };

  const selectable = useMemo(() => list.items.filter(actionable), [list.items]);
  const summary = bulkSummary(list.items, selected);
  const allSelected = selectable.length > 0 && selectable.every((r) => selected.has(r.id));
  const someSelected = selectable.some((r) => selected.has(r.id));
  useEffect(() => {
    if (selectAllRef.current) selectAllRef.current.indeterminate = someSelected && !allSelected;
  }, [someSelected, allSelected]);

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const toggleAll = () => setSelected(allSelected ? new Set() : new Set(selectable.map((r) => r.id)));

  const open = (d: Dialog) => {
    setDialog(d);
    setText("");
    setDialogError("");
  };
  const close = () => {
    if (busy) return;
    setDialog(null);
  };

  const afterAction = (message: string) => {
    setDialog(null);
    setSelected(new Set());
    setNotice(message);
    list.reload();
  };

  const runSingle = async () => {
    if (!dialog || !("reward" in dialog)) return;
    const { reward } = dialog;
    setBusy(true);
    setDialogError("");
    try {
      const action = dialog.kind;
      const payload = action === "reject" ? { action, reason: text } : action === "handover" ? { action, note: text } : { action };
      const { res, body } = await authed(`/api/admin/rank-rewards/${encodeURIComponent(reward.id)}`, { method: "POST", body: JSON.stringify(payload) });
      if (res.status === 409 && body.code === "NOT_PENDING") {
        afterAction("This reward was already handled. The list has been updated.");
        return;
      }
      if (!res.ok) {
        setDialogError(body.code === "MEMBER_SUSPENDED" ? "The member is suspended. Reactivate the member to approve." : body.error || "Couldn't save that. Try again.");
        return;
      }
      afterAction(
        action === "approve"
          ? `${rupees(reward.snapshot.reward.type === "wallet" ? reward.snapshot.reward.amountPaise : 0)} credited to ${memberName(reward)}.`
          : action === "handover"
          ? `Gift marked handed over for ${memberName(reward)}.`
          : `Reward not approved for ${memberName(reward)}.`
      );
    } catch {
      setDialogError("Couldn't save that. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };

  const runBulk = async () => {
    if (!dialog || !("rewards" in dialog)) return;
    const action = dialog.kind === "bulk-approve" ? "approve" : "handover";
    setBusy(true);
    setDialogError("");
    try {
      const { res, body } = await authed("/api/admin/rank-rewards/bulk", {
        method: "POST",
        body: JSON.stringify({ action, ids: dialog.rewards.map((r) => r.id), ...(action === "handover" && text.trim() ? { note: text } : {}) }),
      });
      if (!res.ok) {
        setDialogError(body.error || "Couldn't save that. Try again.");
        return;
      }
      const byId = new Map(dialog.rewards.map((r) => [r.id, r]));
      const results = body.results as Array<{ id: string; ok: boolean; code?: string }>;
      const okRewards = results.filter((r) => r.ok).map((r) => byId.get(r.id)!);
      const failures = results
        .filter((r) => !r.ok)
        .map((r) => ({ name: byId.get(r.id) ? memberName(byId.get(r.id)!) : r.id, reason: bulkReason(r.code ?? "") }));
      const paid = okRewards.reduce((n, r) => n + (r.snapshot.reward.type === "wallet" ? r.snapshot.reward.amountPaise : 0), 0);
      setResult({
        title:
          action === "approve"
            ? `${okRewards.length} approved · ${rupees(paid)} credited.`
            : `${okRewards.length} marked handed over.`,
        failures,
      });
      setDialog(null);
      setSelected(new Set());
      setNotice("");
      list.reload();
    } catch {
      setDialogError("Couldn't save that. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (result) resultHeading.current?.focus();
  }, [result]);

  const selectedRewards = list.items.filter((r) => selected.has(r.id));
  const tabMeta = TABS.find((t) => t.key === tab)!;

  return (
    <div className="w-full">
      <PageHeader title="Rank rewards" description="Approve money rewards and record gifts handed over." />

      <div className="flex flex-col gap-3 mb-4">
        <div role="group" aria-label="Status" className="flex gap-2 overflow-x-auto sw-scroll pb-1">
          {TABS.map((t) => {
            const active = t.key === tab;
            const n = counts ? (t.key === "all" ? counts.all : counts[t.key]) : null;
            return (
              <button
                key={t.key}
                type="button"
                aria-pressed={active}
                onClick={() => changeTab(t.key)}
                className={`shrink-0 inline-flex items-center gap-1.5 min-h-11 px-4 rounded-full border text-label transition-colors duration-fast focus-visible:outline-none focus-visible:shadow-focus-ring ${
                  active ? "bg-primary-soft border-primary text-text" : "bg-surface border-border text-text-secondary hover:bg-surface-muted"
                }`}
              >
                {active && <span aria-hidden="true">✓</span>}
                {t.label}
                <span className="tabular-nums">{n === null ? "…" : n.toLocaleString("en-IN")}</span>
              </button>
            );
          })}
        </div>
        {tab !== "all" && (
          <div className="max-w-xs">
            <Select label="Type" value={type} onChange={(e) => changeType(e.target.value as TypeFilter)}>
              <option value="all">All types</option>
              <option value="wallet">Money</option>
              <option value="gift">Gift</option>
            </Select>
          </div>
        )}
      </div>

      <p role="status" className="m-0 mb-3 text-body text-text-secondary">
        {notice}
      </p>

      <AnimatePresence>
        {result && (
          <motion.section
            key="result"
            role="status"
            aria-labelledby="bulk-result-heading"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={transitionFast}
            className="mb-4 rounded-md border border-border bg-surface px-4 py-3 flex flex-col gap-2"
          >
            <h2 id="bulk-result-heading" ref={resultHeading} tabIndex={-1} className="m-0 text-body font-semibold text-text focus:outline-none">
              {result.title}
              {result.failures.length > 0 ? ` ${result.failures.length} not done:` : ""}
            </h2>
            {result.failures.length > 0 && (
              <ul className="m-0 pl-5 text-body text-text">
                {result.failures.map((f, i) => (
                  <li key={i}>
                    {f.name} — {f.reason}
                  </li>
                ))}
              </ul>
            )}
            <Button variant="ghost" size="sm" onClick={() => setResult(null)} className="self-start min-h-11 md:min-h-0">
              Dismiss
            </Button>
          </motion.section>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {summary.count > 0 && (
          <motion.div
            key="bulk"
            role="region"
            aria-label="Bulk actions"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={transitionFast}
            className="sticky bottom-20 md:bottom-4 z-10 mb-4 rounded-md border border-border glass px-4 py-3 flex flex-wrap items-center gap-3"
          >
            <span className="text-body text-text tabular-nums">{bulkBarText(summary)}</span>
            <span className="ml-auto flex flex-wrap gap-2">
              {summary.moneyCount > 0 && (
                <Button
                  onClick={() => open({ kind: "bulk-approve", rewards: selectedRewards.filter((r) => r.snapshot.reward.type === "wallet") })}
                  className="min-h-11 md:min-h-10"
                >
                  Approve {summary.moneyCount} ({rupees(summary.moneyPaise)})
                </Button>
              )}
              {summary.giftCount > 0 && (
                <Button
                  variant="outline"
                  onClick={() => open({ kind: "bulk-handover", rewards: selectedRewards.filter((r) => r.snapshot.reward.type === "gift") })}
                  className="min-h-11 md:min-h-10"
                >
                  Mark {summary.giftCount} handed over
                </Button>
              )}
              <Button variant="ghost" onClick={() => setSelected(new Set())} className="min-h-11 md:min-h-10">
                Clear
              </Button>
            </span>
          </motion.div>
        )}
      </AnimatePresence>
      <p className="sr-only" aria-live="polite">
        {summary.count > 0 ? `${summary.count} selected, ${rupees(summary.moneyPaise)}` : ""}
      </p>

      {list.status === "loading" && list.items.length === 0 && (
        <div className="flex flex-col gap-2" aria-busy="true">
          <span className="sr-only">Loading rank rewards</span>
          {[1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-14" />
          ))}
        </div>
      )}

      {list.status === "error" && <ErrorState title="Couldn't load rank rewards" message={list.error} onRetry={list.reload} />}

      {list.status === "ready" && list.items.length === 0 &&
        (effectiveType !== "all" ? (
          <EmptyState
            title={`No ${effectiveType === "wallet" ? "money" : "gift"} rewards here.`}
            action={
              <Button variant="ghost" onClick={() => changeType("all")} className="min-h-11 md:min-h-10">
                Show all types
              </Button>
            }
          />
        ) : (
          <EmptyState title={tabMeta.empty} description={tab === "pending" ? "New rewards appear here when members reach a rank." : undefined} />
        ))}

      {list.status !== "error" && list.items.length > 0 && (
        <div aria-busy={list.status === "loading" || undefined}>
          <Table>
            <Thead>
              <Tr>
                <Th className="w-12">
                  {selectable.length > 0 && (
                    <label className="inline-flex items-center justify-center min-h-11 min-w-11 cursor-pointer">
                      <input
                        ref={selectAllRef}
                        type="checkbox"
                        checked={allSelected}
                        onChange={toggleAll}
                        aria-label="Select all actionable rewards on this page"
                        className="w-4 h-4 accent-primary"
                      />
                    </label>
                  )}
                </Th>
                <Th>Member</Th>
                <Th>Rank</Th>
                <Th>Reward</Th>
                <Th>Reached</Th>
                <Th align="right">Actions</Th>
              </Tr>
            </Thead>
            <Tbody>
              {list.items.map((r) => {
                const suspended = r.member.status !== "active";
                const canAct = actionable(r);
                const reasonId = `suspended-${r.id}`;
                const isMoney = r.snapshot.reward.type === "wallet";
                return (
                  <Tr key={r.id}>
                    <Td label="Select">
                      {r.status === "pending" && (
                        <label className="inline-flex items-center justify-center min-h-11 min-w-11 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={selected.has(r.id)}
                            disabled={!canAct}
                            onChange={() => toggle(r.id)}
                            aria-label={`Select ${memberName(r)}, ${r.snapshot.name}, ${rewardShort(r.snapshot.reward)}`}
                            aria-describedby={suspended ? reasonId : undefined}
                            className="w-4 h-4 accent-primary"
                          />
                        </label>
                      )}
                    </Td>
                    <Td label="Member">
                      <span className="flex flex-col gap-1 items-end @sm:items-start">
                        <span className="flex flex-wrap items-center gap-2">
                          <span className="text-text">{memberName(r)}</span>
                          {suspended && r.status === "pending" && <SuspendedPill />}
                        </span>
                        {r.member.email && <span className="text-meta text-text-secondary break-all">{r.member.email}</span>}
                        {suspended && r.status === "pending" && (
                          <span id={reasonId} className="text-meta text-text-secondary">
                            Reactivate the member to approve.
                          </span>
                        )}
                      </span>
                    </Td>
                    <Td label="Rank">
                      <span className="flex flex-col gap-1 items-end @sm:items-start">
                        <RankBadge name={r.snapshot.name} />
                        <span className="text-meta text-text-secondary tabular-nums">{r.snapshot.minMembers.toLocaleString("en-IN")} members</span>
                      </span>
                    </Td>
                    <Td label="Reward">
                      <span className="flex flex-col gap-1 items-end @sm:items-start">
                        <span className="text-text tabular-nums">{rewardShort(r.snapshot.reward)}</span>
                        <span className="text-meta text-text-secondary">{isMoney ? "Money" : "Gift"}</span>
                      </span>
                    </Td>
                    <Td label="Reached">
                      <span className="text-text-secondary">{formatIstDate(r.unlockedAt)}</span>
                    </Td>
                    <Td label="Actions" align="right">
                      {r.status === "pending" ? (
                        <span className="flex gap-2 justify-end flex-wrap">
                          <Button
                            size="sm"
                            disabled={!canAct}
                            aria-describedby={suspended ? reasonId : undefined}
                            onClick={() => open({ kind: isMoney ? "approve" : "handover", reward: r })}
                            className="min-h-11 md:min-h-8"
                          >
                            {isMoney ? "Approve" : "Mark handed over"}
                          </Button>
                          <Button size="sm" variant="outline" onClick={() => open({ kind: "reject", reward: r })} className="min-h-11 md:min-h-8">
                            Reject
                          </Button>
                        </span>
                      ) : (
                        <span className="flex flex-col gap-1 items-end text-meta text-text-secondary">
                          <RewardStatusPill status={r.status} />
                          <span>
                            {r.status === "credited" ? "Credited" : r.status === "handed_over" ? "Handed over" : "Not approved"}{" "}
                            {formatIstDate(r.decidedAt)}
                            {r.decidedByName ? ` by ${r.decidedByName}` : ""}
                          </span>
                          {r.note && <span>{r.note}</span>}
                          {r.reason && <span>{r.reason}</span>}
                        </span>
                      )}
                    </Td>
                  </Tr>
                );
              })}
            </Tbody>
          </Table>
          <LoadMore
            hasMore={list.nextCursor !== null}
            loading={list.loadingMore}
            error={list.moreError}
            announcement={list.announcement}
            onLoadMore={list.loadMore}
            label="Load more rewards"
          />
        </div>
      )}

      {/* Single-row dialogs: each restates the member and the reward (UX principle 1). */}
      {dialog && "reward" in dialog && (
        <Modal
          isOpen
          onClose={close}
          dismissible={!busy}
          title={
            dialog.kind === "approve" ? "Approve this reward?" : dialog.kind === "handover" ? "Mark the gift as handed over?" : "Don't approve this reward?"
          }
          description={
            dialog.kind === "approve"
              ? `${rewardShort(dialog.reward.snapshot.reward)} will be credited to ${memberName(dialog.reward)}'s wallet for reaching ${dialog.reward.snapshot.name} (${dialog.reward.snapshot.minMembers.toLocaleString("en-IN")} members). This can't be undone.`
              : dialog.kind === "handover"
              ? `${memberName(dialog.reward)} · ${dialog.reward.snapshot.name} · Gift: ${rewardShort(dialog.reward.snapshot.reward)}`
              : `${memberName(dialog.reward)} · ${dialog.reward.snapshot.name} · ${rewardShort(dialog.reward.snapshot.reward)}`
          }
          actions={
            <>
              <Button variant="ghost" onClick={close} disabled={busy} className="min-h-11 md:min-h-10">
                Cancel
              </Button>
              {dialog.kind === "approve" && (
                <Button onClick={runSingle} loading={busy} className="min-h-11 md:min-h-10">
                  {busy ? "Approving…" : `Approve ${rewardShort(dialog.reward.snapshot.reward)}`}
                </Button>
              )}
              {dialog.kind === "handover" && (
                <Button onClick={runSingle} loading={busy} disabled={text.trim().length > 200} className="min-h-11 md:min-h-10">
                  {busy ? "Saving…" : "Mark handed over"}
                </Button>
              )}
              {dialog.kind === "reject" && (
                <Button variant="danger" onClick={runSingle} loading={busy} disabled={text.trim().length === 0 || text.trim().length > 200} className="min-h-11 md:min-h-10">
                  {busy ? "Saving…" : "Don't approve"}
                </Button>
              )}
            </>
          }
        >
          {dialog.kind === "handover" && (
            <Textarea
              label="Note (optional)"
              value={text}
              onChange={(e) => setText(e.target.value)}
              disabled={busy}
              helperText={<span className="text-text-secondary">For example, who handed it over and where.</span>}
            />
          )}
          {dialog.kind === "reject" && (
            <>
              {dialog.reward.snapshot.reward.type === "wallet" && (
                <p className="m-0 text-body text-text-secondary">No money will be paid for this rank. This can&apos;t be undone.</p>
              )}
              <Textarea
                label="Reason"
                value={text}
                onChange={(e) => setText(e.target.value)}
                disabled={busy}
                aria-required="true"
                helperText={<span className="text-text-secondary">The member sees this reason. Say whom to contact if they have questions.</span>}
              />
            </>
          )}
          {dialogError && (
            <p role="alert" className="m-0 text-body text-danger">
              {dialogError}
            </p>
          )}
        </Modal>
      )}

      {/* Bulk dialogs: every recipient is listed before anything is paid. */}
      {dialog && "rewards" in dialog && (
        <Modal
          isOpen
          onClose={close}
          dismissible={!busy}
          title={
            dialog.kind === "bulk-approve"
              ? `Approve ${dialog.rewards.length} rewards, ${rupees(dialog.rewards.reduce((n, r) => n + (r.snapshot.reward.type === "wallet" ? r.snapshot.reward.amountPaise : 0), 0))} in all?`
              : `Mark ${dialog.rewards.length} gifts as handed over?`
          }
          description="Each reward is credited on its own. Any that can't be (for example, a member suspended since you loaded this page) are listed afterwards."
          actions={
            <>
              <Button variant="ghost" onClick={close} disabled={busy} className="min-h-11 md:min-h-10">
                Cancel
              </Button>
              <Button onClick={runBulk} loading={busy} disabled={dialog.kind === "bulk-handover" && text.trim().length > 200} className="min-h-11 md:min-h-10">
                {busy
                  ? "Saving…"
                  : dialog.kind === "bulk-approve"
                  ? `Approve and pay ${rupees(dialog.rewards.reduce((n, r) => n + (r.snapshot.reward.type === "wallet" ? r.snapshot.reward.amountPaise : 0), 0))}`
                  : `Mark ${dialog.rewards.length} handed over`}
              </Button>
            </>
          }
        >
          <ul
            tabIndex={0}
            aria-label="Recipients"
            className="m-0 p-0 list-none max-h-[50vh] overflow-y-auto sw-scroll border border-border rounded-md divide-y divide-border focus-visible:outline-none focus-visible:shadow-focus-ring"
          >
            {dialog.rewards.map((r) => (
              <li key={r.id} className="px-3 py-2 text-body text-text flex justify-between gap-3">
                <span>
                  {memberName(r)} · {r.snapshot.name}
                </span>
                <span className="tabular-nums">{rewardShort(r.snapshot.reward)}</span>
              </li>
            ))}
          </ul>
          {dialog.kind === "bulk-handover" && (
            <Textarea
              label="Note (optional)"
              value={text}
              onChange={(e) => setText(e.target.value)}
              disabled={busy}
              helperText={<span className="text-text-secondary">For example, who handed it over and where.</span>}
            />
          )}
          {dialogError && (
            <p role="alert" className="m-0 text-body text-danger">
              {dialogError}
            </p>
          )}
        </Modal>
      )}
    </div>
  );
}

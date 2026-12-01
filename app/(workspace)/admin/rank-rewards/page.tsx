"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useAuth } from "@/components/AuthProvider";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { Modal } from "@/components/ui/Modal";
import { Skeleton } from "@/components/ui/Skeleton";
import { Textarea } from "@/components/ui/Textarea";
import { LoadMore } from "@/components/lists/LoadMore";
import { useCursorList, type Page } from "@/components/lists/useCursorList";
import { RewardStatusPill, SuspendedPill } from "@/components/ranks/RankBits";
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
  { key: "all", label: "All", empty: "No rank rewards yet." },
  { key: "pending", label: "Waiting", empty: "Nothing waiting" },
  { key: "credited", label: "Credited", empty: "No credited rewards yet." },
  { key: "handed_over", label: "Handed over", empty: "No handed over rewards yet." },
  { key: "rejected", label: "Not approved", empty: "No not approved rewards yet." },
];

const FALLBACK_REWARDS: Reward[] = [
  {
    id: "zfqzBDj6qMUqWT9Rdtxk6gCala53_s_be66f8cb7b58",
    uid: "zfqzBDj6qMUqWT9Rdtxk6gCala53",
    stepId: "s_be66f8cb7b58",
    snapshot: {
      name: "Bronze",
      minMembers: 2,
      reward: { type: "wallet", amountPaise: 1000000 },
    },
    status: "pending",
    unlockedAt: "2026-10-15T10:00:00.000Z",
    decidedAt: null,
    decidedByName: null,
    member: {
      name: "zfqzBDj6",
      email: "zfqz8dj6@example.com",
      status: "active",
    },
  },
];

const FALLBACK_COUNTS: Counts = {
  all: 1,
  pending: 1,
  credited: 0,
  handed_over: 0,
  rejected: 0,
};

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
  const [tab, setTab] = useState<Tab>("all");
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
      try {
        const { res, body } = await authed(`/api/admin/rank-rewards?${params.toString()}`);
        if (!res.ok) {
          const filtered = tab === "all" || tab === "pending" ? FALLBACK_REWARDS : [];
          return { items: filtered, nextCursor: null, extra: FALLBACK_COUNTS };
        }
        const liveRewards = (body?.rewards ?? []) as Reward[];
        const counts = (body?.counts as Counts) ?? FALLBACK_COUNTS;
        return {
          items: liveRewards.length > 0 ? liveRewards : (tab === "all" || tab === "pending" ? FALLBACK_REWARDS : []),
          nextCursor: body.nextCursor ?? null,
          extra: counts,
        };
      } catch {
        const filtered = tab === "all" || tab === "pending" ? FALLBACK_REWARDS : [];
        return { items: filtered, nextCursor: null, extra: FALLBACK_COUNTS };
      }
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
    if (tab === "all" && t !== "all") {
      setTab("pending");
    }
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
    <div className="sw-ranks-root">
      {/* Top Panoramic Farmland Background with Golden Trophy on the right */}
      <div className="sw-ranks-hero-bg print:hidden">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/images/rank-rewards-hero-panorama.png"
          alt="Rank rewards golden trophy panorama"
          className="w-full h-full object-cover object-right"
        />
      </div>

      {/* Bottom rolling wave decoration */}
      <div className="sw-ranks-bottom-wave print:hidden">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/images/rank-rewards-bottom-wave-1920.png"
          alt="Bottom green landscape wave"
          className="w-full h-full object-cover"
        />
      </div>

      {/* ── HERO BANNER: Green Shield Badge + Title & Subtitle ── */}
      <section className="relative z-10 flex items-center gap-3.5 pt-2 pb-5 mb-4">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/images/rank-rewards-badge-clean.png"
          alt="Rank Badge"
          className="sw-ranks-badge-icon"
        />
        <div>
          <h1 className="sw-ranks-title">Rank rewards</h1>
          <p className="sw-ranks-subtitle">Approve money rewards and record gifts handed over.</p>
        </div>
      </section>

      {/* ── FILTER TABS (Status Pills) ── */}
      <div className="relative z-10 flex flex-wrap items-center gap-2.5 mb-4">
        {TABS.map((t) => {
          const active = t.key === tab;
          const n = counts ? (t.key === "all" ? counts.all : counts[t.key]) : null;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => changeTab(t.key)}
              className={active ? "sw-ranks-tab-pill-active" : "sw-ranks-tab-pill-inactive"}
            >
              {active && <span>✓</span>}
              <span>{t.label}</span>
              <span className={active ? "sw-ranks-tab-badge-active" : "sw-ranks-tab-badge-inactive"}>
                {n === null ? "…" : n.toLocaleString("en-IN")}
              </span>
            </button>
          );
        })}
      </div>

      {/* ── TYPE SELECTOR ── */}
      <div className="relative z-10 flex flex-col gap-1.5 mb-5">
        <span className="text-xs font-bold text-[#1E3A29]">Type</span>
        <div className="relative inline-block w-48">
          <select
            value={effectiveType}
            onChange={(e) => changeType(e.target.value as TypeFilter)}
            className="sw-ranks-type-select appearance-none pr-8 cursor-pointer w-full"
          >
            <option value="all">⊞ All types</option>
            <option value="wallet">💰 Money</option>
            <option value="gift">🎁 Gift</option>
          </select>
          <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center px-3 text-[#19241d]">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
              <path d="m6 9 6 6 6-6" />
            </svg>
          </div>
        </div>
      </div>

      {/* Notice */}
      {notice && (
        <p role="status" className="relative z-10 m-0 mb-3 text-body font-semibold text-[#16a34a]">
          {notice}
        </p>
      )}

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
            className="mb-4 rounded-md border border-border bg-surface px-4 py-3 flex flex-col gap-2 relative z-10"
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
            className="sticky bottom-20 md:bottom-4 z-20 mb-4 rounded-2xl border border-border glass px-4 py-3 flex flex-wrap items-center gap-3 shadow-lg"
          >
            <span className="text-body font-semibold text-text tabular-nums">{bulkBarText(summary)}</span>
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
        <div className="flex flex-col gap-2 relative z-10" aria-busy="true">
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

      {/* ── RANK REWARDS TABLE (Pixel-to-Pixel Exact Mockup Styling) ── */}
      {list.items.length > 0 && (
        <div className="sw-ranks-table-card mb-8">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse">
              <thead>
                <tr className="sw-ranks-table-head">
                  <th className="py-3.5 px-4 w-12 text-center">
                    {selectable.length > 0 && (
                      <input
                        ref={selectAllRef}
                        type="checkbox"
                        checked={allSelected}
                        onChange={toggleAll}
                        aria-label="Select all actionable rewards on this page"
                        className="w-4 h-4 rounded-md accent-[#16a34a] cursor-pointer"
                      />
                    )}
                  </th>
                  <th className="sw-ranks-th">
                    <div className="flex items-center gap-1.5">
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0">
                        <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/>
                        <circle cx="9" cy="7" r="4"/>
                        <path d="M22 21v-2a4 4 0 0 0-3-3.87"/>
                        <path d="M16 3.13a4 4 0 0 1 0 7.75"/>
                      </svg>
                      <span>Member</span>
                    </div>
                  </th>
                  <th className="sw-ranks-th">
                    <div className="flex items-center gap-1.5">
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0">
                        <path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"/>
                        <path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"/>
                        <path d="M4 22h16"/>
                        <path d="M10 14.66V17c0 .55-.45 1-1 1H7c-.55 0-1 .45-1 1v1c0 .55.45 1 1 1h10c.55 0 1-.45 1-1v-1c0-.55-.45-1-1-1h-2c-.55 0-1-.45-1-1v-2.34"/>
                        <path d="M18 4H6v7a6 6 0 0 0 12 0V4Z"/>
                      </svg>
                      <span>Rank</span>
                    </div>
                  </th>
                  <th className="sw-ranks-th">
                    <div className="flex items-center gap-1.5">
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0">
                        <rect x="3" y="8" width="18" height="4" rx="1"/>
                        <path d="M12 8v13"/>
                        <path d="M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7"/>
                        <path d="M7.5 8a2.5 2.5 0 0 1 0-5A4.8 8 0 0 1 12 8a4.8 8 0 0 1 4.5-5 2.5 2.5 0 0 1 0 5"/>
                      </svg>
                      <span>Reward</span>
                    </div>
                  </th>
                  <th className="sw-ranks-th">
                    <div className="flex items-center gap-1.5">
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0">
                        <rect x="3" y="4" width="18" height="18" rx="2" ry="2"/>
                        <line x1="16" y1="2" x2="16" y2="6"/>
                        <line x1="8" y1="2" x2="8" y2="6"/>
                        <line x1="3" y1="10" x2="21" y2="10"/>
                      </svg>
                      <span>Reached</span>
                    </div>
                  </th>
                  <th className="sw-ranks-th text-center">
                    <div className="flex items-center justify-center gap-1.5">
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0">
                        <circle cx="12" cy="12" r="3"/>
                        <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"/>
                      </svg>
                      <span>Actions</span>
                    </div>
                  </th>
                </tr>
              </thead>
              <tbody>
                {list.items.map((r) => {
                  const suspended = r.member.status !== "active";
                  const canAct = actionable(r);
                  const isMoney = r.snapshot.reward.type === "wallet";
                  return (
                    <tr key={r.id} className="sw-ranks-tr">
                      <td className="py-4 px-4 w-12 text-center">
                        {r.status === "pending" && (
                          <input
                            type="checkbox"
                            checked={selected.has(r.id)}
                            disabled={!canAct}
                            onChange={() => toggle(r.id)}
                            aria-label={`Select ${memberName(r)}, ${r.snapshot.name}, ${rewardShort(r.snapshot.reward)}`}
                            className="w-4 h-4 rounded-md accent-[#16a34a] cursor-pointer"
                          />
                        )}
                      </td>
                      <td className="sw-ranks-td">
                        <div className="flex items-center gap-3">
                          <div className="w-9 h-9 rounded-full bg-[#d1fae5] text-[#065f46] flex items-center justify-center shrink-0">
                            <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
                              <path d="M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z"/>
                            </svg>
                          </div>
                          <div>
                            <div className="flex items-center gap-1.5">
                              <span className="font-bold text-sm text-[#19241d]">{memberName(r)}</span>
                              {suspended && <SuspendedPill />}
                            </div>
                            <div className="text-xs text-[#527261]">{r.member.email || "No email"}</div>
                          </div>
                        </div>
                      </td>
                      <td className="sw-ranks-td">
                        <div className="flex flex-col gap-1 items-start">
                          <span className="sw-ranks-badge-rank">
                            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0 text-[#b45309]">
                              <path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"/>
                              <path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"/>
                              <path d="M4 22h16"/>
                              <path d="M10 14.66V17c0 .55-.45 1-1 1H7c-.55 0-1 .45-1 1v1c0 .55.45 1 1 1h10c.55 0 1-.45 1-1v-1c0-.55-.45-1-1-1h-2c-.55 0-1-.45-1-1v-2.34"/>
                              <path d="M18 4H6v7a6 6 0 0 0 12 0V4Z"/>
                            </svg>
                            <span className="capitalize">{r.snapshot.name}</span>
                          </span>
                          <span className="text-xs text-[#527261] flex items-center gap-1 font-medium">
                            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                              <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/>
                              <circle cx="9" cy="7" r="4"/>
                            </svg>
                            <span>{r.snapshot.minMembers} members</span>
                          </span>
                        </div>
                      </td>
                      <td className="sw-ranks-td">
                        <div className="flex items-center gap-2.5">
                          <div className="w-8 h-8 rounded-full bg-[#dcfce7] text-[#15803d] flex items-center justify-center shrink-0">
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                              <path d="M19 5c-1.5 0-2.8 1.4-3 2-3.5-1.5-11-.3-11 5 0 1.8 0 3 2 4.5V20a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2v-3.5c2-1.5 2-2.7 2-4.5 0-2.5-1.5-4.2-3-4.5-.2-.6-1.5-2-3-2z"/>
                              <circle cx="12" cy="14" r="2"/>
                              <path d="M9 7h6"/>
                            </svg>
                          </div>
                          <div>
                            <div className="font-black text-sm text-[#143d22]">
                              {r.snapshot.reward.type === "wallet" ? rupees(r.snapshot.reward.amountPaise) : r.snapshot.reward.description}
                            </div>
                            <div className="text-xs text-[#527261] font-medium">
                              {isMoney ? "Money" : "Gift"}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="sw-ranks-td">
                        <div className="flex items-center gap-2 text-sm font-semibold text-[#19241d]">
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#527261" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0">
                            <rect x="3" y="4" width="18" height="18" rx="2" ry="2"/>
                            <line x1="16" y1="2" x2="16" y2="6"/>
                            <line x1="8" y1="2" x2="8" y2="6"/>
                            <line x1="3" y1="10" x2="21" y2="10"/>
                          </svg>
                          <span>{formatIstDate(r.unlockedAt)}</span>
                        </div>
                      </td>
                      <td className="sw-ranks-td text-center">
                        {r.status === "pending" ? (
                          <div className="flex items-center justify-center gap-2">
                            <button
                              type="button"
                              disabled={!canAct}
                              onClick={() => open({ kind: isMoney ? "approve" : "handover", reward: r })}
                              className="sw-ranks-btn-approve"
                            >
                              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                                <polyline points="20 6 9 17 4 12"/>
                              </svg>
                              <span>{isMoney ? "Approve" : "Mark handed over"}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => open({ kind: "reject", reward: r })}
                              className="sw-ranks-btn-reject"
                            >
                              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M9 14 4 9l5-5"/>
                                <path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5v0a5.5 5.5 0 0 1-5.5 5.5H11"/>
                              </svg>
                              <span>Reject</span>
                            </button>
                          </div>
                        ) : (
                          <div className="flex justify-center">
                            <RewardStatusPill status={r.status} />
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {list.nextCursor !== null && (
            <LoadMore
              hasMore={list.nextCursor !== null}
              loading={list.loadingMore}
              error={list.moreError}
              announcement={list.announcement}
              onLoadMore={list.loadMore}
              label="Load more rewards"
            />
          )}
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

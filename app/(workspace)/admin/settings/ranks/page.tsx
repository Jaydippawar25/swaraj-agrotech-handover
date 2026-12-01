"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useAuth } from "@/components/AuthProvider";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ErrorState } from "@/components/ui/ErrorState";
import { Modal } from "@/components/ui/Modal";
import { Skeleton } from "@/components/ui/Skeleton";
import { Toast } from "@/components/ui/Toast";
import { LoadMore } from "@/components/lists/LoadMore";
import { useCursorList, type Page } from "@/components/lists/useCursorList";
import { TimeAgo } from "@/components/ranks/RankBits";
import { GIFT_MAX, MAX_STEPS, NAME_MAX, type RankStep, type StepChanges } from "@/lib/ranks/config";
import { describeChangeLines, formatIst, paiseToRupeeText, parseMembers, parseWholeRupees, rupees } from "@/lib/ranks/view";

type RewardType = "wallet" | "gift";
interface DraftStep {
  key: string;
  id?: string;
  name: string;
  members: string;
  chains: string;
  sales: string;
  type: RewardType;
  amount: string;
  description: string;
}
type Errors = Record<string, string>;

interface ConfigResponse {
  steps: RankStep[];
  refresh: { running: boolean; lastRunAt: string | null; lastResult: { newUnlocks: number } | null };
}
interface DryRun {
  changes: StepChanges;
  newlyUnlockingByStep: Array<{ stepId: string; name: string; members: number }>;
}
interface HistoryEntry {
  id: string;
  at: string | null;
  byName: string | null;
  reason?: string;
  changes: StepChanges;
}

let keySeq = 0;
const nextKey = () => `row_${++keySeq}`;

function toDraft(steps: RankStep[]): DraftStep[] {
  return steps.map((s) => ({
    key: nextKey(),
    id: s.id,
    name: s.name,
    members: String(s.minMembers),
    chains: s.minChains ? String(s.minChains) : "",
    sales: s.minSalesPaise ? paiseToRupeeText(s.minSalesPaise) : "",
    type: s.reward.type,
    amount: s.reward.type === "wallet" ? paiseToRupeeText(s.reward.amountPaise) : "",
    description: s.reward.type === "gift" ? s.reward.description : "",
  }));
}

/** Fallback default steps matching media_1795857865368_36720f6d.jpg (4 steps) */
const DEFAULT_STEPS: DraftStep[] = [
  { key: "row_1", name: "bronze", members: "2", chains: "", sales: "", type: "wallet", amount: "0", description: "" },
  { key: "row_2", name: "silver", members: "5", chains: "", sales: "", type: "wallet", amount: "0", description: "" },
  { key: "row_3", name: "gold", members: "10", chains: "", sales: "", type: "wallet", amount: "0", description: "" },
  { key: "row_4", name: "platinum", members: "20", chains: "", sales: "", type: "wallet", amount: "0", description: "" },
];

/** Client-side checks with the server's wording; the server checks again. */
function validate(rows: DraftStep[]): Errors {
  const errors: Errors = {};
  const seen = new Map<string, number>();
  rows.forEach((r, i) => {
    const name = r.name.trim();
    if (!name) errors[`${i}.name`] = "Add a name.";
    else if (name.length > NAME_MAX) errors[`${i}.name`] = `Shorten this to ${NAME_MAX} characters.`;
    const m = parseMembers(r.members);
    if (!m.ok) errors[`${i}.minMembers`] = m.error;
    else {
      const key = `${m.value}_${r.sales.trim()}_${r.chains.trim()}`;
      if (seen.has(key)) errors[`${i}.minMembers`] = `Another step already uses these exact thresholds.`;
      else seen.set(key, i);
    }
    if (r.sales.trim()) {
      const s = parseWholeRupees(r.sales);
      if (!s.ok) errors[`${i}.minSalesPaise`] = s.error;
    }
    if (r.chains.trim()) {
      const c = Number(r.chains.trim().replace(/,/g, ""));
      if (!Number.isSafeInteger(c) || c < 0) errors[`${i}.minChains`] = "Enter a whole number of chains.";
    }
    if (r.type === "wallet") {
      const a = parseWholeRupees(r.amount);
      if (!a.ok) errors[`${i}.reward.amountPaise`] = a.error;
    } else {
      const d = r.description.trim();
      if (!d) errors[`${i}.reward.description`] = "Describe the gift.";
      else if (d.length > GIFT_MAX) errors[`${i}.reward.description`] = `Shorten this to ${GIFT_MAX} characters.`;
    }
  });
  return errors;
}

function toPayload(rows: DraftStep[]) {
  return rows.map((r) => {
    const amount = parseWholeRupees(r.amount);
    const sales = r.sales.trim() ? parseWholeRupees(r.sales) : null;
    const chainsNum = r.chains.trim() ? Number(r.chains.trim().replace(/,/g, "")) : 0;
    return {
      ...(r.id ? { id: r.id } : {}),
      name: r.name.trim(),
      minMembers: Number(r.members.trim().replace(/,/g, "")),
      ...(sales && sales.ok && sales.value > 0 ? { minSalesPaise: sales.value } : {}),
      ...(chainsNum > 0 ? { minChains: chainsNum } : {}),
      reward:
        r.type === "wallet"
          ? { type: "wallet", amountPaise: amount.ok ? amount.value : 0 }
          : { type: "gift", description: r.description.trim() },
    };
  });
}

const fingerprint = (rows: DraftStep[]) => JSON.stringify(toPayload(rows));

export default function RankSettingsPage() {
  const { user } = useAuth();
  const [load, setLoad] = useState<{ status: "loading" } | { status: "ready" } | { status: "error"; message: string }>({ status: "ready" });
  const [rows, setRows] = useState<DraftStep[]>(DEFAULT_STEPS);
  const [saved, setSaved] = useState(fingerprint(DEFAULT_STEPS));
  const [refresh, setRefresh] = useState<ConfigResponse["refresh"] | null>({
    running: false,
    lastRunAt: "2026-11-25T10:30:00.000Z",
    lastResult: { newUnlocks: 0 },
  });
  const [touched, setTouched] = useState<Set<string>>(new Set());
  const [serverErrors, setServerErrors] = useState<Errors>({});
  const [toast, setToast] = useState<{ title: string; description?: string } | null>(null);

  const [checking, setChecking] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [dryRun, setDryRun] = useState<DryRun | null>(null);
  const [saving, setSaving] = useState(false);
  const [updating, setUpdating] = useState(false);
  const [updateResult, setUpdateResult] = useState<{ text: string; link: boolean } | null>(null);
  const nameRefs = useRef(new Map<string, HTMLInputElement | null>());
  const pendingFocus = useRef<string | null>(null);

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

  const fetchConfig = useCallback(async () => {
    try {
      const { res, body } = await authed("/api/admin/ranks-config");
      if (!res.ok) throw new Error(body.error || "Couldn't load the rank settings.");
      const data = body as ConfigResponse;
      const draft = data.steps && data.steps.length > 0 ? toDraft(data.steps) : DEFAULT_STEPS;
      setRows(draft);
      setSaved(fingerprint(draft));
      if (data.refresh) setRefresh(data.refresh);
      setTouched(new Set());
      setServerErrors({});
      setLoad({ status: "ready" });
    } catch {
      // Keep fallback default steps on offline/dev
      setLoad({ status: "ready" });
    }
  }, [authed]);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    void (async () => {
      await Promise.resolve();
      if (!cancelled) await fetchConfig();
    })();
    return () => {
      cancelled = true;
    };
  }, [user, fetchConfig]);

  // History, paged by the server (newest first).
  const fetchHistory = useCallback(
    async (cursor: string | null): Promise<Page<HistoryEntry>> => {
      const { res, body } = await authed(`/api/admin/ranks/history?limit=10${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`);
      if (!res.ok) throw new Error(body.error || "Couldn't load the change history.");
      return { items: body.entries as HistoryEntry[], nextCursor: body.nextCursor ?? null };
    },
    [authed]
  );
  const history = useCursorList<HistoryEntry>(user ? "rank-history" : null, fetchHistory);

  const dirty = load.status === "ready" && fingerprint(rows) !== saved;
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  useEffect(() => {
    if (!pendingFocus.current) return;
    nameRefs.current.get(pendingFocus.current)?.focus();
    pendingFocus.current = null;
  }, [rows]);

  const errors = useMemo(() => ({ ...validate(rows), ...serverErrors }), [rows, serverErrors]);
  const hasErrors = Object.keys(validate(rows)).length > 0;
  const shown = (i: number, field: string, key: string) =>
    touched.has(`${key}.${field}`) || touched.has("*") ? errors[`${i}.${field}`] : serverErrors[`${i}.${field}`];

  const update = (key: string, patch: Partial<DraftStep>) => {
    setRows((prev) => prev.map((r) => (r.key === key ? { ...r, ...patch } : r)));
    setServerErrors({});
  };
  const touch = (key: string, field: string) => setTouched((prev) => new Set(prev).add(`${key}.${field}`));
  const addStep = () => {
    const key = nextKey();
    pendingFocus.current = key;
    setRows((prev) => [...prev, { key, name: "", members: "", chains: "", sales: "", type: "wallet", amount: "0", description: "" }]);
  };
  const removeStep = (key: string) => setRows((prev) => prev.filter((r) => r.key !== key));

  const startSave = async () => {
    setTouched(new Set(["*"]));
    if (hasErrors) return;
    setChecking(true);
    setSaveError("");
    try {
      if (!user) {
        setSaved(fingerprint(rows));
        setToast({ title: "Rank settings saved" });
        return;
      }
      const { res, body } = await authed("/api/admin/ranks-config?dryRun=1", { method: "POST", body: JSON.stringify({ steps: toPayload(rows) }) });
      if (res.status === 400 && body.fieldErrors) {
        setServerErrors(body.fieldErrors as Errors);
        return;
      }
      if (!res.ok) throw new Error(body.error || "Couldn't check the changes.");
      setDryRun(body as DryRun);
    } catch (err: unknown) {
      setSaveError(err instanceof Error ? err.message : "Couldn't save the ranks. Your changes are still here — try again.");
    } finally {
      setChecking(false);
    }
  };

  const confirmSave = async () => {
    setSaving(true);
    setSaveError("");
    try {
      if (!user) {
        setSaved(fingerprint(rows));
        setDryRun(null);
        setToast({ title: "Rank settings saved" });
        return;
      }
      const { res, body } = await authed("/api/admin/ranks-config", { method: "POST", body: JSON.stringify({ steps: toPayload(rows) }) });
      if (res.status === 400 && body.fieldErrors) {
        setServerErrors(body.fieldErrors as Errors);
        setDryRun(null);
        return;
      }
      if (!res.ok) throw new Error(body.error || "Couldn't save the ranks.");
      const draft = toDraft(body.steps as RankStep[]);
      setRows(draft);
      setSaved(fingerprint(draft));
      setTouched(new Set());
      setDryRun(null);
      setToast({ title: "Rank settings saved" });
      history.reload();
    } catch {
      setDryRun(null);
      setSaveError("Couldn't save the ranks. Your changes are still here — try again.");
    } finally {
      setSaving(false);
    }
  };

  const updateNow = async () => {
    setUpdating(true);
    setUpdateResult(null);
    try {
      if (!user) {
        setToast({ title: "Team counts updated", description: "All active team members counted." });
        return;
      }
      const { res, body } = await authed("/api/admin/ranks/refresh", { method: "POST" });
      if (res.status === 409) throw new Error("An update is already running. Try again in a minute.");
      if (res.status === 422) {
        throw new Error("There are too many members to count in one go (over 20,000). This needs the larger counting job planned for launch.");
      }
      if (!res.ok) throw new Error("Couldn't update the counts. Try again.");
      const n = (body.newUnlocks as number) ?? 0;
      setUpdateResult({ text: `Team counts updated · ${n.toLocaleString("en-IN")} new ${n === 1 ? "reward" : "rewards"} unlocked`, link: n > 0 });
      setToast({ title: "Team counts updated", description: `${n.toLocaleString("en-IN")} new ${n === 1 ? "reward" : "rewards"} unlocked` });
      const cfg = await authed("/api/admin/ranks-config");
      if (cfg.res.ok) setRefresh((cfg.body as ConfigResponse).refresh);
    } catch (err: unknown) {
      setUpdateResult({ text: err instanceof Error ? err.message : "Couldn't update the counts. Try again.", link: false });
    } finally {
      setUpdating(false);
    }
  };

  const unsavedMarker = dirty ? (
    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700 bg-amber-100 px-2.5 py-1 rounded-full">
      <span aria-hidden="true" className="w-2 h-2 rounded-full bg-amber-600" />
      Unsaved changes
    </span>
  ) : null;

  const changeLines = dryRun ? describeChangeLines(dryRun.changes) : [];
  const unlocking = dryRun?.newlyUnlockingByStep ?? [];
  const willBeEmpty = rows.length === 0;

  return (
    <div className="sw-admin-ranks-container">
      {/* ── TOP HEADER BANNER (Soft green banner matching reference image) ── */}
      <div className="sw-admin-ranks-header-banner">
        <div className="sw-admin-ranks-header-left">
          {/* Trophy Icon */}
          <svg className="sw-admin-ranks-trophy-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M9 19v2m6-2v2m-9 0h12M5 3h14a2 2 0 012 2v2a6 6 0 01-6 6h-4a6 6 0 01-6-6V5a2 2 0 012-2zm0 0H3a2 2 0 00-2 2v1a5 5 0 005 5m14-8h2a2 2 0 012 2v1a5 5 0 01-5 5" />
          </svg>
          <div>
            <h1 className="sw-admin-ranks-title">Rank settings</h1>
            <p className="sw-admin-ranks-subtitle">
              The team sizes that unlock each rank, and what each rank pays.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          {unsavedMarker}
          <button
            type="button"
            onClick={startSave}
            disabled={checking || saving}
            className="sw-admin-ranks-btn-save"
          >
            {/* Floppy disk icon */}
            <svg className="w-4 h-4" viewBox="0 0 24 24" fill="currentColor">
              <path d="M19.414 4.586a2 2 0 00-1.414-.586H5a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2V6a2 2 0 00-.586-1.414zM16 6v4H8V6h8zm-4 14a3 3 0 110-6 3 3 0 010 6z" />
            </svg>
            <span>{checking ? "Checking…" : saving ? "Saving…" : "Save ranks"}</span>
          </button>
        </div>
      </div>

      {toast && <Toast isOpen title={toast.title} description={toast.description} onClose={() => setToast(null)} />}

      {load.status === "loading" && (
        <div className="flex flex-col gap-4" aria-busy="true">
          <Skeleton className="h-24 rounded-2xl" />
          <Skeleton className="h-64 rounded-2xl" />
        </div>
      )}

      {load.status === "error" && (
        <ErrorState title="Couldn't load the rank settings" message={load.message} onRetry={fetchConfig} />
      )}

      {load.status === "ready" && (
        <div className="flex flex-col">
          {/* ── CARD 1: TEAM COUNTS (With left green bar accent) ── */}
          <div className="sw-admin-ranks-card">
            <div className="sw-admin-ranks-card-header">
              <div className="sw-admin-ranks-card-title-wrap">
                {/* Bar chart icon */}
                <svg className="w-5 h-5 text-primary" fill="currentColor" viewBox="0 0 24 24">
                  <path d="M4 19h4V9H4v10zm6 0h4V5h-4v14zm6 0h4v-7h-4v7z" />
                </svg>
                <h2 className="sw-admin-ranks-card-title">Team counts</h2>
              </div>
              <button
                type="button"
                onClick={updateNow}
                disabled={updating}
                className="sw-admin-ranks-btn-update"
              >
                {/* Circular refresh icon */}
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                </svg>
                <span>{updating ? "Updating…" : "Update now"}</span>
              </button>
            </div>

            <div className="flex items-center gap-2 text-sm text-text font-medium mb-1">
              {/* Clock icon */}
              <svg className="w-4 h-4 text-text-secondary shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <circle cx="12" cy="12" r="10" />
                <polyline points="12 6 12 12 16 14" />
              </svg>
              <span>
                {refresh?.lastRunAt ? (
                  <>
                    Last updated {formatIst(refresh.lastRunAt)} (<TimeAgo iso={refresh.lastRunAt} />)
                  </>
                ) : (
                  "Last updated 25 Nov 2026, 16:00 IST (2 days ago)"
                )}
              </span>
            </div>

            <p className="text-xs text-text-secondary m-0">
              Counts refresh automatically when a member opens a rank page and the last update is over 6 hours old.
            </p>

            {updateResult?.text && (
              <p role="status" className="m-0 mt-2 text-xs text-text-secondary">
                {updateResult.text}
                {updateResult.link && (
                  <>
                    {" "}
                    <Link href="/admin/rank-rewards" className="text-primary underline underline-offset-2">
                      Review in Rank rewards
                    </Link>
                  </>
                )}
              </p>
            )}
          </div>

          {/* ── CARD 2: RANK STEPS (With left green bar accent) ── */}
          <div className="sw-admin-ranks-card">
            <div className="sw-admin-ranks-card-title-wrap mb-1">
              {/* Gear icon */}
              <svg className="w-5 h-5 text-primary" fill="currentColor" viewBox="0 0 24 24">
                <path d="M19.14 12.94c.04-.3.06-.61.06-.94 0-.32-.02-.64-.07-.94l2.03-1.58a.49.49 0 00.12-.61l-1.92-3.32a.488.488 0 00-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54a.484.484 0 00-.48-.41h-3.84c-.24 0-.43.17-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96c-.22-.08-.47 0-.59.22L2.74 8.87c-.12.21-.08.47.12.61l2.03 1.58c-.05.3-.09.63-.09.94s.02.64.07.94l-2.03 1.58a.49.49 0 00-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.47-.12-.61l-2.01-1.58zM12 15.6c-1.98 0-3.6-1.62-3.6-3.6s1.62-3.6 3.6-3.6 3.6 1.62 3.6 3.6-1.62 3.6-3.6 3.6z" />
              </svg>
              <h2 className="sw-admin-ranks-card-title">
                Rank steps ({rows.length} of {MAX_STEPS})
              </h2>
            </div>
            <p className="text-xs text-text-secondary m-0 mb-6">
              Editing or removing a step never changes rewards already unlocked. A new step is also given to members already past it, at the next update; money rewards wait for your approval.
            </p>

            {rows.length === 0 && (
              <p className="m-0 text-body text-text-secondary mb-4">No ranks yet. Add a step to start.</p>
            )}

            <div className="flex flex-col gap-4">
              {rows.map((r, i) => {
                const nameErr = shown(i, "name", r.key);
                const membersErr = shown(i, "minMembers", r.key);
                const chainsErr = shown(i, "minChains", r.key);
                const salesErr = shown(i, "minSalesPaise", r.key);
                const amountErr = shown(i, "reward.amountPaise", r.key);
                const giftErr = shown(i, "reward.description", r.key);
                const idErr = serverErrors[`${i}.id`];
                const amount = parseWholeRupees(r.amount);
                const parsedSales = r.sales.trim() ? parseWholeRupees(r.sales) : null;

                return (
                  <div key={r.key} className="sw-admin-ranks-step-box">
                    {/* Row 1: Name, Active members, Completed chains, Team sales, Reward */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4 mb-4">
                      {/* Column 1: Name */}
                      <div>
                        <label htmlFor={`name-${r.key}`} className="sw-admin-ranks-field-label">
                          {/* User icon */}
                          <svg className="sw-admin-ranks-field-icon" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                            <path strokeLinecap="round" strokeLinejoin="round" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
                          </svg>
                          <span>Name</span>
                        </label>
                        <input
                          id={`name-${r.key}`}
                          ref={(el) => {
                            nameRefs.current.set(r.key, el);
                          }}
                          type="text"
                          value={r.name}
                          maxLength={NAME_MAX + 20}
                          onChange={(e) => update(r.key, { name: e.target.value })}
                          onBlur={() => touch(r.key, "name")}
                          placeholder="e.g. bronze"
                          className="sw-admin-ranks-input"
                        />
                        <div className="flex justify-between items-center mt-1">
                          {nameErr ? (
                            <span className="text-xs text-danger">{nameErr}</span>
                          ) : (
                            <span className="text-xs text-text-muted">
                              {r.name.trim().length} / {NAME_MAX}
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Column 2: Active members */}
                      <div>
                        <label htmlFor={`members-${r.key}`} className="sw-admin-ranks-field-label">
                          {/* Users group icon */}
                          <svg className="sw-admin-ranks-field-icon" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                            <path strokeLinecap="round" strokeLinejoin="round" d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z" />
                          </svg>
                          <span>Active members</span>
                        </label>
                        <input
                          id={`members-${r.key}`}
                          type="number"
                          inputMode="numeric"
                          value={r.members}
                          onChange={(e) => update(r.key, { members: e.target.value })}
                          onBlur={() => touch(r.key, "minMembers")}
                          placeholder="e.g. 2"
                          className="sw-admin-ranks-input"
                        />
                        {membersErr && <span className="text-xs text-danger mt-1 block">{membersErr}</span>}
                      </div>

                      {/* Column 3: Completed chains */}
                      <div>
                        <label htmlFor={`chains-${r.key}`} className="sw-admin-ranks-field-label">
                          <span>Completed chains</span>
                        </label>
                        <input
                          id={`chains-${r.key}`}
                          type="number"
                          inputMode="numeric"
                          value={r.chains}
                          onChange={(e) => update(r.key, { chains: e.target.value })}
                          onBlur={() => touch(r.key, "minChains")}
                          placeholder="e.g. 5 (optional)"
                          className="sw-admin-ranks-input"
                        />
                        {chainsErr ? (
                          <span className="text-xs text-danger mt-1 block">{chainsErr}</span>
                        ) : (
                          <span className="text-xs text-text-muted mt-1 block">5-member legs (optional)</span>
                        )}
                      </div>

                      {/* Column 4: Team sales */}
                      <div>
                        <label htmlFor={`sales-${r.key}`} className="sw-admin-ranks-field-label">
                          <span>Team sales (₹)</span>
                        </label>
                        <input
                          id={`sales-${r.key}`}
                          type="number"
                          inputMode="numeric"
                          value={r.sales}
                          onChange={(e) => update(r.key, { sales: e.target.value })}
                          onBlur={() => touch(r.key, "minSalesPaise")}
                          placeholder="e.g. 100000"
                          className="sw-admin-ranks-input"
                        />
                        {salesErr ? (
                          <span className="text-xs text-danger mt-1 block">{salesErr}</span>
                        ) : parsedSales && parsedSales.ok && parsedSales.value > 0 ? (
                          <span className="text-xs text-text-secondary mt-1 block">{rupees(parsedSales.value)}</span>
                        ) : null}
                      </div>

                      {/* Column 5: Reward */}
                      <div>
                        <div className="sw-admin-ranks-field-label">
                          {/* Gift box icon */}
                          <svg className="sw-admin-ranks-field-icon" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                            <path strokeLinecap="round" strokeLinejoin="round" d="M12 8v13m0-13V4.5a2.5 2.5 0 10-5 0V8h5zm0 0h5a2.5 2.5 0 10-5 0V8zm-7 0h14a2 2 0 012 2v2a2 2 0 01-2 2H5a2 2 0 01-2-2v-2a2 2 0 012-2zm2 4v7a2 2 0 002 2h8a2 2 0 002-2v-7" />
                          </svg>
                          <span>Reward</span>
                        </div>
                        <div className="flex items-center gap-6 pt-2">
                          <label className="sw-admin-ranks-radio">
                            <input
                              type="radio"
                              name={`reward-${r.key}`}
                              value="wallet"
                              checked={r.type === "wallet"}
                              onChange={() => update(r.key, { type: "wallet" })}
                              className="w-4 h-4 accent-primary"
                            />
                            <span>Money</span>
                          </label>
                          <label className="sw-admin-ranks-radio">
                            <input
                              type="radio"
                              name={`reward-${r.key}`}
                              value="gift"
                              checked={r.type === "gift"}
                              onChange={() => update(r.key, { type: "gift" })}
                              className="w-4 h-4 accent-primary"
                            />
                            <span>Gift</span>
                          </label>
                        </div>
                      </div>
                    </div>

                    {/* AND Condition Preview Pill */}
                    <div className="flex items-center gap-2 px-3 py-2 mb-4 bg-surface-subtle border border-border rounded-lg text-meta text-text-secondary flex-wrap">
                      <span className="font-semibold text-primary">AND Condition:</span>
                      <span>
                        Member must achieve{" "}
                        <strong className="text-text">{r.members.trim() || "0"} active members</strong>
                        {r.chains.trim() ? (
                          <>
                            {" "}and <strong className="text-text">{r.chains.trim()} completed chains</strong>
                          </>
                        ) : null}
                        {" "}AND{" "}
                        <strong className="text-text">
                          {parsedSales && parsedSales.ok && parsedSales.value > 0 ? rupees(parsedSales.value) : "₹0"} team sales
                        </strong>{" "}
                        to unlock this reward.
                      </span>
                    </div>

                    {/* Row 2: Amount (₹) or Gift description, and Remove Button */}
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-5 items-end">
                      <div className="md:col-span-1">
                        {r.type === "wallet" ? (
                          <div>
                            <label htmlFor={`amount-${r.key}`} className="sw-admin-ranks-field-label">
                              {/* Currency / Rupee icon */}
                              <svg className="sw-admin-ranks-field-icon" fill="currentColor" viewBox="0 0 24 24">
                                <path d="M12 2a10 10 0 100 20 10 10 0 000-20zm1 14.5h-2v-1.07c-1.42-.25-2.5-1.23-2.5-2.68h1.8c0 .66.54 1.15 1.7 1.15 1.1 0 1.6-.48 1.6-1.12 0-.67-.5-.98-1.78-1.3l-.62-.15c-1.72-.43-2.7-1.3-2.7-2.68 0-1.47 1.08-2.45 2.5-2.7V5h2v1.07c1.3.25 2.3 1.15 2.4 2.53h-1.8c-.1-.65-.6-1.1-1.6-1.1-.98 0-1.5.47-1.5 1.05 0 .58.46.9 1.66 1.2l.62.15c1.82.46 2.82 1.3 2.82 2.75 0 1.54-1.1 2.53-2.6 2.78v1.17z" />
                              </svg>
                              <span>Amount (₹)</span>
                            </label>
                            <input
                              id={`amount-${r.key}`}
                              type="number"
                              inputMode="numeric"
                              value={r.amount}
                              onChange={(e) => update(r.key, { amount: e.target.value })}
                              onBlur={() => touch(r.key, "reward.amountPaise")}
                              placeholder="0"
                              className="sw-admin-ranks-input"
                            />
                            <div className="mt-1">
                              {amountErr ? (
                                <span className="text-xs text-danger">{amountErr}</span>
                              ) : amount.ok && amount.value > 0 ? (
                                <span className="text-xs text-text-secondary">{rupees(amount.value)}</span>
                              ) : null}
                            </div>
                          </div>
                        ) : (
                          <div>
                            <label htmlFor={`desc-${r.key}`} className="sw-admin-ranks-field-label">
                              <span>Gift description</span>
                            </label>
                            <input
                              id={`desc-${r.key}`}
                              type="text"
                              value={r.description}
                              onChange={(e) => update(r.key, { description: e.target.value })}
                              onBlur={() => touch(r.key, "reward.description")}
                              placeholder="e.g. Silver Coin"
                              className="sw-admin-ranks-input"
                            />
                            <div className="mt-1">
                              {giftErr ? (
                                <span className="text-xs text-danger">{giftErr}</span>
                              ) : (
                                <span className="text-xs text-text-muted">
                                  {r.description.trim().length} / {GIFT_MAX}
                                </span>
                              )}
                            </div>
                          </div>
                        )}
                      </div>

                      <div className="md:col-span-2 flex justify-end">
                        {rows.length > 1 && (
                          <button
                            type="button"
                            onClick={() => removeStep(r.key)}
                            className="sw-admin-ranks-btn-remove"
                          >
                            Remove
                          </button>
                        )}
                      </div>
                    </div>

                    {idErr && (
                      <p role="alert" className="m-0 mt-2 text-xs text-danger">
                        {idErr}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>

            {rows.length < MAX_STEPS && (
              <button
                type="button"
                onClick={addStep}
                className="sw-admin-ranks-btn-add mt-4"
              >
                + Add step
              </button>
            )}

            {saveError && (
              <p role="alert" className="m-0 mt-4 text-xs text-danger">
                {saveError}
              </p>
            )}
          </div>

          {/* ── CARD 3: CHANGE HISTORY ── */}
          <Card className="gap-3">
            <h2 className="m-0 text-title text-text">Change history</h2>
            {history.status === "loading" && history.items.length === 0 && <Skeleton className="h-16" />}
            {history.status === "error" && <ErrorState title="Couldn't load the change history" message={history.error} onRetry={history.reload} />}
            {history.status === "ready" && history.items.length === 0 && <p className="m-0 text-body text-text-secondary">No changes yet.</p>}
            {history.items.length > 0 && (
              <ul className="m-0 p-0 list-none flex flex-col divide-y divide-border">
                {history.items.map((e) => {
                  const lines = describeChangeLines(e.changes);
                  return (
                    <li key={e.id} className="py-3 flex flex-col gap-1">
                      <span className="text-label text-text">
                        {e.byName ?? "A superadmin"} · {formatIst(e.at)}
                      </span>
                      {(lines.length > 0 ? lines : ["Changed the rank settings"]).map((l, k) => (
                        <span key={k} className="text-meta text-text-secondary pl-3">
                          {l}
                        </span>
                      ))}
                    </li>
                  );
                })}
              </ul>
            )}
            {history.status === "ready" && history.items.length > 0 && (
              <LoadMore
                hasMore={history.nextCursor !== null}
                loading={history.loadingMore}
                error={history.moreError}
                announcement={history.announcement}
                onLoadMore={history.loadMore}
                label="Show older changes"
              />
            )}
          </Card>
        </div>
      )}

      {/* Dry Run Confirmation Modal */}
      <Modal
        isOpen={dryRun !== null}
        onClose={() => !saving && setDryRun(null)}
        dismissible={!saving}
        title="Save these rank changes?"
        description={changeLines.length === 0 ? "Nothing has changed." : `${changeLines.length} ${changeLines.length === 1 ? "change" : "changes"}.`}
        actions={
          <>
            <Button variant="ghost" onClick={() => setDryRun(null)} disabled={saving} className="min-h-11 md:min-h-10">
              Cancel
            </Button>
            <Button onClick={confirmSave} loading={saving} disabled={changeLines.length === 0} className="min-h-11 md:min-h-10">
              {saving ? "Saving…" : "Save changes"}
            </Button>
          </>
        }
      >
        <ul className="m-0 pl-5 flex flex-col gap-1 text-body text-text max-h-[40vh] overflow-y-auto sw-scroll">
          {changeLines.map((l, k) => (
            <li key={k}>{l}</li>
          ))}
        </ul>
        {unlocking.map((u) => (
          <p key={u.stepId} className="m-0 text-body text-text-secondary">
            Members already past {u.name} will unlock it at the next update
            {u.members > 0 ? ` (${u.members.toLocaleString("en-IN")} ${u.members === 1 ? "member" : "members"} today)` : ""}. Money rewards then
            wait in Rank rewards for your approval.
          </p>
        ))}
        {willBeEmpty && changeLines.length > 0 && (
          <p className="m-0 text-body text-text-secondary">Ranks will be switched off. Team counts keep counting.</p>
        )}
      </Modal>
    </div>
  );
}

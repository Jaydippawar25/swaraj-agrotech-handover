"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useAuth } from "@/components/AuthProvider";
import { PageHeader } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ErrorState } from "@/components/ui/ErrorState";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { Skeleton } from "@/components/ui/Skeleton";
import { Toast } from "@/components/ui/Toast";
import { LoadMore } from "@/components/lists/LoadMore";
import { useCursorList, type Page } from "@/components/lists/useCursorList";
import { TimeAgo } from "@/components/ranks/RankBits";
import { GIFT_MAX, MAX_STEPS, NAME_MAX, type RankStep, type StepChanges } from "@/lib/ranks/config";
import { describeChangeLines, formatIst, paiseToRupeeText, parseMembers, parseWholeRupees, rupees } from "@/lib/ranks/view";

/**
 * `/admin/settings/ranks` — rank settings (M6.3 D4, UX §2.3; replaces the
 * units-sold reward settings page removed in D5). Superadmin only (layout `RoleGate`; the APIs
 * check again).
 *
 * - The steps editor: name, active members, Money or Gift with the amount or
 *   gift text; add, edit, remove; at most 20; thresholds unique. Rows keep the
 *   order they were typed in; the saved list comes back sorted.
 * - **Save** first asks the server for a dry run (`?dryRun=1`) and shows the
 *   change list, with "will unlock for N members" for each new or lowered
 *   step (UX decision 1), then saves on confirmation.
 * - **Update now** runs the rank refresh; the change history lists every save.
 * - A failed load disables Save (I-12); unsaved edits show a marker and a
 *   `beforeunload` prompt.
 */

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

/** Helper text in `--text-secondary` (UX §6: `Input`'s own helper colour is 3.04:1 in the light theme). */
const hint = (text: string) => <span className="text-text-secondary">{text}</span>;

export default function RankSettingsPage() {
  const { user } = useAuth();
  const [load, setLoad] = useState<{ status: "loading" } | { status: "ready" } | { status: "error"; message: string }>({ status: "loading" });
  const [rows, setRows] = useState<DraftStep[]>([]);
  const [saved, setSaved] = useState("[]");
  const [refresh, setRefresh] = useState<ConfigResponse["refresh"] | null>(null);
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
  // The step whose Name field gets focus once it renders (after "+ Add step").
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
    setLoad({ status: "loading" });
    try {
      const { res, body } = await authed("/api/admin/ranks-config");
      if (!res.ok) throw new Error(body.error || "Couldn't load the rank settings.");
      const data = body as ConfigResponse;
      const draft = toDraft(data.steps);
      setRows(draft);
      setSaved(fingerprint(draft));
      setRefresh(data.refresh);
      setTouched(new Set());
      setServerErrors({});
      setLoad({ status: "ready" });
    } catch (err: unknown) {
      setLoad({ status: "error", message: err instanceof Error ? err.message : "Couldn't load the rank settings." });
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
    setRows((prev) => [...prev, { key, name: "", members: "", chains: "", sales: "", type: "wallet", amount: "", description: "" }]);
  };
  const removeStep = (key: string) => setRows((prev) => prev.filter((r) => r.key !== key));

  const startSave = async () => {
    setTouched(new Set(["*"]));
    if (hasErrors) return;
    setChecking(true);
    setSaveError("");
    try {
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
    <span className="inline-flex items-center gap-1.5 text-meta text-text-secondary">
      <span aria-hidden="true" className="w-2 h-2 rounded-full bg-warning" />
      Unsaved changes
    </span>
  ) : null;
  const ready = load.status === "ready";
  const saveButton = (
    <Button onClick={startSave} loading={checking} disabled={!ready || !dirty || saving} className="min-h-11 md:min-h-10">
      {checking ? "Checking…" : "Save ranks"}
    </Button>
  );

  const changeLines = dryRun ? describeChangeLines(dryRun.changes) : [];
  const unlocking = dryRun?.newlyUnlockingByStep ?? [];
  const willBeEmpty = rows.length === 0;

  return (
    <div className="w-full">
      <PageHeader
        title="Rank settings"
        description="The team sizes that unlock each rank, and what each rank pays."
        action={
          <div className="flex flex-wrap items-center gap-3">
            {unsavedMarker}
            {saveButton}
          </div>
        }
      />

      {toast && <Toast isOpen title={toast.title} description={toast.description} onClose={() => setToast(null)} />}

      {load.status === "loading" && (
        <div className="flex flex-col gap-4" aria-busy="true">
          <span className="sr-only">Loading the rank settings</span>
          <Skeleton className="h-24 rounded-xl" />
          <Skeleton className="h-64 rounded-xl" />
        </div>
      )}

      {load.status === "error" && <ErrorState title="Couldn't load the rank settings" message={load.message} onRetry={fetchConfig} />}

      {ready && (
        <div className="flex flex-col gap-6">
          <Card className="gap-3">
            <h2 className="m-0 text-title text-text">Team counts</h2>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="m-0 text-body text-text">
                {refresh?.lastRunAt ? (
                  <>
                    Last updated {formatIst(refresh.lastRunAt)} (<TimeAgo iso={refresh.lastRunAt} />)
                  </>
                ) : (
                  "Not updated yet."
                )}
              </p>
              <Button variant="outline" onClick={updateNow} loading={updating} className="min-h-11 md:min-h-10">
                {updating ? "Updating…" : "Update now"}
              </Button>
            </div>
            <p className="m-0 text-meta text-text-secondary">
              Counts refresh automatically when a member opens a rank page and the last update is over 6 hours old.
            </p>
            <p role="status" className="m-0 text-body text-text-secondary">
              {updateResult?.text}
              {updateResult?.link && (
                <>
                  {" "}
                  <Link href="/admin/rank-rewards" className="text-primary underline underline-offset-2">
                    Review in Rank rewards
                  </Link>
                </>
              )}
            </p>
          </Card>

          <Card className="gap-4">
            <h2 className="m-0 text-title text-text">
              Rank steps ({rows.length} of {MAX_STEPS})
            </h2>
            <p className="m-0 text-meta text-text-secondary">
              Editing or removing a step never changes rewards already unlocked. A new step is also given to members already past it, at
              the next update; money rewards wait for your approval.
            </p>

            {rows.length === 0 && <p className="m-0 text-body text-text-secondary">No ranks yet. Add a step to start.</p>}

            <ol className="m-0 p-0 list-none flex flex-col gap-3">
              {rows.map((r, i) => {
                const label = r.name.trim() || `step ${i + 1}`;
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
                  <li key={r.key} className="border border-border rounded-md p-4 bg-surface flex flex-col gap-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
                      <Input
                        ref={(el) => {
                          nameRefs.current.set(r.key, el);
                        }}
                        label="Name"
                        value={r.name}
                        maxLength={NAME_MAX + 20}
                        onChange={(e) => update(r.key, { name: e.target.value })}
                        onBlur={() => touch(r.key, "name")}
                        error={Boolean(nameErr)}
                        helperText={nameErr ?? hint(`${r.name.trim().length} / ${NAME_MAX}`)}
                      />
                      <Input
                        label="Active members"
                        inputMode="numeric"
                        value={r.members}
                        onChange={(e) => update(r.key, { members: e.target.value })}
                        onBlur={() => touch(r.key, "minMembers")}
                        error={Boolean(membersErr)}
                        helperText={membersErr ?? hint("e.g. 5 members")}
                      />
                      <Input
                        label="Completed chains"
                        inputMode="numeric"
                        placeholder="e.g. 5"
                        value={r.chains}
                        onChange={(e) => update(r.key, { chains: e.target.value })}
                        onBlur={() => touch(r.key, "minChains")}
                        error={Boolean(chainsErr)}
                        helperText={chainsErr ?? hint("5-member legs (optional)")}
                      />
                      <Input
                        label="Team sales (₹)"
                        inputMode="numeric"
                        placeholder="e.g. 100000"
                        value={r.sales}
                        onChange={(e) => update(r.key, { sales: e.target.value })}
                        onBlur={() => touch(r.key, "minSalesPaise")}
                        error={Boolean(salesErr)}
                        helperText={
                          salesErr ?? (parsedSales && parsedSales.ok && parsedSales.value > 0 ? hint(rupees(parsedSales.value)) : hint("e.g. 1,00,000 for 1 Lakh"))
                        }
                      />
                    </div>

                    <div className="flex items-center gap-2 px-3 py-2 bg-surface-subtle border border-border rounded text-meta text-text-secondary flex-wrap">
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

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-end">
                      <div className="sm:col-span-2">
                        <fieldset className="m-0 p-0 border-0 flex flex-col gap-1.5 mb-3">
                          <legend className="text-label font-medium text-text mb-1.5">Reward</legend>
                          <div className="flex gap-4">
                            {(["wallet", "gift"] as const).map((t) => (
                              <label key={t} className="inline-flex items-center gap-2 min-h-11 text-body text-text cursor-pointer">
                                <input
                                  type="radio"
                                  name={`reward-${r.key}`}
                                  value={t}
                                  checked={r.type === t}
                                  onChange={() => update(r.key, { type: t })}
                                  className="w-4 h-4 accent-primary"
                                />
                                {t === "wallet" ? "Money" : "Gift"}
                              </label>
                            ))}
                          </div>
                        </fieldset>

                        {r.type === "wallet" ? (
                          <Input
                            label="Amount (₹)"
                            inputMode="numeric"
                            value={r.amount}
                            onChange={(e) => update(r.key, { amount: e.target.value })}
                            onBlur={() => touch(r.key, "reward.amountPaise")}
                            error={Boolean(amountErr)}
                            helperText={amountErr ?? (amount.ok ? hint(rupees(amount.value)) : undefined)}
                          />
                        ) : (
                          <Input
                            label="Gift description"
                            value={r.description}
                            onChange={(e) => update(r.key, { description: e.target.value })}
                            onBlur={() => touch(r.key, "reward.description")}
                            error={Boolean(giftErr)}
                            helperText={giftErr ?? hint(`${r.description.trim().length} / ${GIFT_MAX}`)}
                          />
                        )}
                      </div>
                      <Button variant="outline" onClick={() => removeStep(r.key)} aria-label={`Remove ${label}`} className="min-h-11 md:min-h-10 justify-self-start sm:justify-self-end">
                        Remove
                      </Button>
                    </div>
                    {idErr && (
                      <p role="alert" className="m-0 text-body text-danger">
                        {idErr}
                      </p>
                    )}
                  </li>
                );
              })}
            </ol>

            {rows.length < MAX_STEPS ? (
              <Button variant="outline" onClick={addStep} className="w-full min-h-11 md:min-h-10">
                + Add step
              </Button>
            ) : (
              <p className="m-0 text-meta text-text-secondary">At most {MAX_STEPS} steps.</p>
            )}

            {saveError && (
              <p role="alert" className="m-0 text-body text-danger">
                {saveError}
              </p>
            )}
            <div className="flex flex-wrap items-center justify-end gap-3">
              {unsavedMarker}
              {saveButton}
            </div>
          </Card>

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

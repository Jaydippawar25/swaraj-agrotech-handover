"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { motion } from "framer-motion";
import { useAuth } from "@/components/AuthProvider";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { Skeleton } from "@/components/ui/Skeleton";
import { StatCard } from "@/components/ui/StatCard";
import { Table, Tbody, Td, Th, Thead, Tr } from "@/components/ui/Table";
import { Textarea } from "@/components/ui/Textarea";
import { Toast } from "@/components/ui/Toast";
import { LoadMore } from "@/components/lists/LoadMore";
import { useCursorList, type Page } from "@/components/lists/useCursorList";
import { useDebounced, useUserSearch } from "@/components/lists/useUserSearch";
import { chartFade } from "@/lib/motion";
import { SEARCH_MIN_LENGTH } from "@/lib/lists/pagination";
import { bpToPercent, bpToShare, monthLabel, percentToBp, shareToBp, validateBands, type Band } from "@/lib/admin-pool/config";
import { fyLabel, fyRangeLabel, fyStartYear } from "@/lib/fy";
import {
  canApproveYear,
  describePoolChange,
  describeYearlySettingsChange,
  fyOptionLabel,
  poolStatText,
  rupees,
  yearApproveButtonText,
  yearConfirmBodyText,
  yearConfirmTitle,
  yearPreviewState,
  type StoredYear,
  type YearInputs,
} from "@/lib/admin-pool/view";
import { formatIst, formatIstDate } from "@/lib/ranks/view";

/**
 * `/admin/admin-pool` — the Special admin pool (M6.3 D6; M6.4 E4, plan §2.4,
 * UX §2.8, §2.9). Superadmin only (layout `RoleGate`; every API checks again).
 *
 * Order: pay a year (draft → preview per band → approve, or close without
 * paying; approved and closed years read-only); past years; the monthly runs
 * before M6.4 (collapsed, read-only); the Special admins now; the pool and
 * threshold; the bands; the hand list (a reason is required to add and to
 * remove); the change history.
 */

interface YearRecipient {
  uid: string;
  name: string | null;
  bandId: string;
  chainSalesPaise: number;
  sharePaise: number;
  why: "rule" | "manual";
}
interface YearBand {
  bandId: string;
  name: string;
  minChainSalesPaise: number;
  allocationBp: number;
  bandSharePaise: number;
  members: number;
  sharePaise: number;
  paidPaise: number;
  keptPaise: number;
  paid: boolean;
}
interface YearPreviewData {
  netProfitPaise: number;
  settings: { poolBp: number };
  recipients: YearRecipient[];
  bands: YearBand[];
  poolPaise: number;
  allocationRoundingPaise: number;
  payTotalPaise: number;
  companyKeepsPaise: number;
  previewedAt: string;
}
interface Year extends Omit<StoredYear, "status" | "version" | "preview"> {
  status: StoredYear["status"] | null;
  version: number | null;
  preview: YearPreviewData | null;
  approved: YearPreviewData | null;
  approvedAt: string | null;
  approvedByName: string | null;
  closedReason: string | null;
  closedAt: string | null;
  closedByName: string | null;
}
interface YearsData {
  currentFy: string;
  years: Year[];
}
interface Recipient {
  uid: string;
  name: string | null;
  sharePaise: number;
  why: "rule" | "manual";
}
interface MonthlyRun {
  month: string;
  status: "draft" | "approved";
  netProfitPaise: number;
  bp: number;
  shares: Recipient[] | null;
  poolPaise: number | null;
  sharePaise: number | null;
  remainderPaise: number | null;
  payTotalPaise: number | null;
  approvedAt: string | null;
  approvedByName: string | null;
}
interface ManualEntryView {
  uid: string;
  name: string | null;
  action: "include" | "exclude";
  reason: string;
  at: string;
  byName: string | null;
}
interface Settings {
  poolBp: number;
  minChainSalesPaise: number;
  bands: Band[];
  bandsConfirmed: boolean;
  manual: ManualEntryView[];
}
interface AdminRow {
  uid: string;
  name: string | null;
  email: string | null;
  chainSalesPaise: number;
  bandName?: string;
  why?: "rule" | "manual";
  reason?: string;
}
interface HistoryEntry {
  id: string;
  at: string | null;
  byName: string | null;
  reason?: string;
  before: Parameters<typeof describePoolChange>[0];
  after: Parameters<typeof describePoolChange>[1];
  names: Record<string, string>;
}

type Load<T> = { status: "loading" } | { status: "ready"; data: T } | { status: "error"; message: string };

const hint = (text: string) => <span className="text-text-secondary">{text}</span>;

export default function AdminPoolPage() {
  const { user } = useAuth();
  const [toast, setToast] = useState<{ title: string; description?: string } | null>(null);
  const [years, setYears] = useState<Load<YearsData>>({ status: "loading" });
  const [runs, setRuns] = useState<Load<MonthlyRun[]>>({ status: "loading" });
  const [settings, setSettings] = useState<Load<Settings>>({ status: "loading" });
  const [admins, setAdmins] = useState<Load<{ fy: string; specialAdmins: AdminRow[]; excluded: AdminRow[] }>>({ status: "loading" });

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

  const loadYears = useCallback(async () => {
    try {
      const { res, body } = await authed("/api/admin/admin-pool/years");
      if (!res.ok) throw new Error(body.error || "Couldn't load the pool years");
      setYears({ status: "ready", data: body as YearsData });
    } catch (err: unknown) {
      setYears({ status: "error", message: err instanceof Error ? err.message : "Couldn't load the pool years" });
    }
  }, [authed]);
  const loadRuns = useCallback(async () => {
    try {
      const { res, body } = await authed("/api/admin/admin-pool/runs");
      if (!res.ok) throw new Error(body.error || "Couldn't load the monthly runs");
      setRuns({ status: "ready", data: (body.runs ?? []) as MonthlyRun[] });
    } catch (err: unknown) {
      setRuns({ status: "error", message: err instanceof Error ? err.message : "Couldn't load the monthly runs" });
    }
  }, [authed]);
  const loadSettings = useCallback(async () => {
    try {
      const { res, body } = await authed("/api/admin/admin-pool-config");
      if (!res.ok) throw new Error(body.error || "Couldn't load the pool settings");
      setSettings({ status: "ready", data: body.settings as Settings });
    } catch (err: unknown) {
      setSettings({ status: "error", message: err instanceof Error ? err.message : "Couldn't load the pool settings" });
    }
  }, [authed]);
  const loadAdmins = useCallback(async () => {
    try {
      const { res, body } = await authed("/api/admin/admin-pool/special-admins");
      if (!res.ok) throw new Error(body.error || "Couldn't load the Special admins");
      setAdmins({ status: "ready", data: body });
    } catch (err: unknown) {
      setAdmins({ status: "error", message: err instanceof Error ? err.message : "Couldn't load the Special admins" });
    }
  }, [authed]);

  const fetchHistory = useCallback(
    async (cursor: string | null): Promise<Page<HistoryEntry>> => {
      const { res, body } = await authed(`/api/admin/admin-pool-config/history?limit=10${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`);
      if (!res.ok) throw new Error(String(body.error || "Couldn't load the change history."));
      return { items: body.entries as HistoryEntry[], nextCursor: (body.nextCursor as string | null) ?? null };
    },
    [authed]
  );
  const history = useCursorList<HistoryEntry>(user ? "pool-history" : null, fetchHistory);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    void (async () => {
      await Promise.resolve();
      if (cancelled) return;
      await Promise.all([loadYears(), loadRuns(), loadSettings(), loadAdmins()]);
    })();
    return () => {
      cancelled = true;
    };
  }, [user, loadYears, loadRuns, loadSettings, loadAdmins]);

  const reloadAll = async () => {
    await Promise.all([loadYears(), loadSettings(), loadAdmins()]);
    history.reload();
  };

  return (
    <div className="sw-admin-pool-root px-4 sm:px-7 pt-4 sm:pt-6 min-h-screen relative overflow-x-hidden">
      {/* Top Atmospheric Light Green Glow */}
      <div className="sw-reports-hero-bg pointer-events-none" />

      {/* Top-Right Organic Green Wave Hill */}
      <div className="hidden sm:block sw-admin-pool-topright-wave">
        <svg viewBox="0 0 520 280" fill="none" className="w-full h-full" preserveAspectRatio="none">
          <path d="M0,280 C120,240 220,130 340,90 C420,60 480,30 520,0 L520,280 Z" fill="url(#poolHillGrad)" />
          <path d="M140,280 C260,210 360,110 460,70 C490,55 510,40 520,30 L520,280 Z" fill="url(#poolHillGrad2)" />
          <defs>
            <linearGradient id="poolHillGrad" x1="0%" y1="100%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#E2F2E4" stopOpacity="0.75" />
              <stop offset="100%" stopColor="#CDE9D2" stopOpacity="0.45" />
            </linearGradient>
            <linearGradient id="poolHillGrad2" x1="0%" y1="100%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#E9F6EB" stopOpacity="0.9" />
              <stop offset="100%" stopColor="#D8EEDC" stopOpacity="0.6" />
            </linearGradient>
          </defs>
        </svg>
      </div>

      {/* Top-Right Lush Green Tea Leaves matching reference image */}
      <div className="hidden sm:block">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/images/admin-pool-leaves-clean.png"
          alt=""
          aria-hidden="true"
          className="sw-admin-pool-topright-leaves"
        />
      </div>

      {/* Hero Area matching reference image */}
      <div className="relative z-10 flex items-start gap-4 mb-6 pt-1">
        <div className="w-14 h-14 rounded-full bg-gradient-to-br from-[#16864A] to-[#0B5C39] flex items-center justify-center text-primary-fg shadow-md shadow-primary/25 shrink-0">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
            <circle cx="9" cy="7" r="4" />
            <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
            <path d="M16 3.13a4 4 0 0 1 0 7.75" />
          </svg>
        </div>
        <div>
          <h1 className="font-display font-black text-2xl sm:text-3xl text-primary tracking-tight m-0">
            Special admin pool
          </h1>
          <p className="m-0 mt-1 text-xs sm:text-sm font-semibold text-text-secondary max-w-xl">
            Share part of a year&apos;s net profit among the Special admins, by band.
          </p>
          <div className="w-36 h-0.5 bg-gradient-to-r from-primary/40 to-transparent mt-2 rounded-full" />
        </div>
      </div>

      {toast && <Toast isOpen title={toast.title} description={toast.description} onClose={() => setToast(null)} />}

      <div className="flex flex-col gap-6 relative z-10">
        <div className="grid grid-cols-1 lg:grid-cols-5 gap-6 items-start">
          <div className="lg:col-span-3 flex flex-col gap-6">
            {years.status === "loading" ? (
              <Skeleton className="h-64 rounded-3xl" />
            ) : years.status === "error" ? (
              <ErrorState title="Couldn't load the pool years" message={years.message} onRetry={loadYears} />
            ) : (
              <YearPanel
                data={years.data}
                authed={authed}
                onDone={(title, description) => {
                  setToast({ title, description });
                  void loadYears();
                }}
                onChanged={loadYears}
              />
            )}
            {years.status === "ready" && <PastYears years={years.data.years} />}
            {runs.status === "error" ? (
              <ErrorState title="Couldn't load the monthly runs" message={runs.message} onRetry={loadRuns} />
            ) : (
              runs.status === "ready" && runs.data.length > 0 && <MonthlyRuns runs={runs.data} />
            )}
          </div>
          <div className="lg:col-span-2">
            <SpecialAdminsNow load={admins} onRetry={loadAdmins} />
          </div>
        </div>

        {settings.status === "loading" && <Skeleton className="h-48 rounded-3xl" />}
        {settings.status === "error" && <ErrorState title="Couldn't load the pool settings" message={settings.message} onRetry={loadSettings} />}
        {settings.status === "ready" && (
          <>
            <PoolRules
              key={`rules-${settings.data.poolBp}-${settings.data.minChainSalesPaise}`}
              settings={settings.data}
              authed={authed}
              onSaved={async () => {
                setToast({ title: "Pool and threshold saved" });
                await reloadAll();
              }}
            />
            <BandsEditor
              key={`bands-${JSON.stringify(settings.data.bands)}-${settings.data.bandsConfirmed}`}
              settings={settings.data}
              authed={authed}
              onSaved={async () => {
                setToast({ title: "Bands saved" });
                await reloadAll();
              }}
            />
            <HandList
              settings={settings.data}
              authed={authed}
              onChanged={async (title) => {
                setToast({ title });
                await reloadAll();
              }}
            />
          </>
        )}

        <Card className="gap-3">
          <h2 className="m-0 text-title text-text">Change history</h2>
          {history.status === "loading" && history.items.length === 0 && <Skeleton className="h-16" />}
          {history.status === "error" && <ErrorState title="Couldn't load the change history" message={history.error} onRetry={history.reload} />}
          {history.status === "ready" && history.items.length === 0 && <p className="m-0 text-body text-text-secondary">No changes yet.</p>}
          {history.items.length > 0 && (
            <ul className="m-0 p-0 list-none flex flex-col divide-y divide-border">
              {history.items.map((e) => {
                const lines = describePoolChange(e.before, e.after, e.names ?? {}, e.reason);
                return (
                  <li key={e.id} className="py-3 flex flex-col gap-1">
                    <span className="text-label text-text">
                      {e.byName ?? "A superadmin"} · {formatIst(e.at)}
                    </span>
                    {(lines.length > 0 ? lines : ["Changed the pool settings"]).map((l, k) => (
                      <span key={k} className="text-meta text-text-secondary pl-3">
                        {l}
                      </span>
                    ))}
                  </li>
                );
              })}
            </ul>
          )}
          {history.status === "ready" && history.items.length > 0 && (history.nextCursor !== null || history.loadingMore || Boolean(history.moreError)) && (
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
    </div>
  );
}

type Authed = (url: string, init?: RequestInit) => Promise<{ res: Response; body: Record<string, unknown> }>;

const isLocked = (y: Year | null) => y?.status === "approved" || y?.status === "closed";
const wholeRupees = (paise: number | null) => (paise === null ? "" : String(Math.floor(paise / 100)));

// ---- pay a year ---------------------------------------------------------------------

function YearPanel({
  data,
  authed,
  onDone,
  onChanged,
}: {
  data: YearsData;
  authed: Authed;
  onDone: (title: string, description?: string) => void;
  onChanged: () => Promise<void> | void;
}) {
  const yearFor = useCallback((fy: string) => data.years.find((y) => y.fy === fy) ?? null, [data.years]);
  const firstOpen = data.years.find((y) => !isLocked(y))?.fy ?? data.years[0]?.fy ?? null;
  const [inputs, setInputs] = useState<YearInputs>(() => ({ fy: firstOpen ?? "", netProfit: firstOpen ? wholeRupees(yearFor(firstOpen)?.netProfitPaise ?? null) : "" }));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<null | "save" | "preview" | "approve" | "discard" | "close">(null);
  const [alert, setAlert] = useState<{ text: string; recheck?: boolean; offerClose?: boolean } | null>(null);
  const [confirm, setConfirm] = useState<null | "approve" | "discard" | "close">(null);
  const [closeReason, setCloseReason] = useState("");
  const [payoutAction, setPayoutAction] = useState<"give" | "skip">("give");
  const [yearPickerOpen, setYearPickerOpen] = useState(false);
  const yearPickerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!yearPickerOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (yearPickerRef.current && !yearPickerRef.current.contains(e.target as Node)) {
        setYearPickerOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, [yearPickerOpen]);

  const allYears = useMemo(() => {
    const known = new Map(data.years.map((y) => [y.fy, y]));
    const standardFys = ["FY2025-26", "FY2024-25", "FY2023-24", "FY2022-23"];
    for (const f of standardFys) {
      if (!known.has(f)) {
        known.set(f, {
          fy: f,
          status: null,
          netProfitPaise: null,
          version: null,
          preview: null,
          approved: null,
          approvedAt: null,
          approvedByName: null,
          closedReason: null,
          closedAt: null,
          closedByName: null,
        });
      }
    }
    return Array.from(known.values());
  }, [data.years]);

  if (data.years.length === 0) {
    const first = data.currentFy;
    return (
      <EmptyState
        title="No year to pay yet"
        description={`There's no completed financial year with sales yet. The first, ${fyLabel(first)}, can be paid from 1 April ${fyStartYear(first) + 1}.`}
      />
    );
  }

  const fy = inputs.fy;
  const year = yearFor(fy);
  const stored: StoredYear | null =
    year && year.status ? { fy, status: year.status, netProfitPaise: year.netProfitPaise, version: year.version ?? 0, preview: year.preview } : null;
  const state = yearPreviewState(stored, inputs);
  const preview = year?.status === "draft" ? year.preview : null;
  const choose = (next: string) => {
    setInputs({ fy: next, netProfit: wholeRupees(yearFor(next)?.netProfitPaise ?? null) });
    setErrors({});
    setAlert(null);
    setPayoutAction("give");
    setCloseReason("");
  };
  const url = `/api/admin/admin-pool/years/${fy}`;

  const save = async (): Promise<boolean> => {
    const { res, body } = await authed(url, { method: "POST", body: JSON.stringify({ action: "save", netProfitRupees: inputs.netProfit }) });
    if (!res.ok) {
      if (body.fieldErrors) setErrors(body.fieldErrors as Record<string, string>);
      else setAlert({ text: String(body.error ?? "Couldn't save the draft.") });
      return false;
    }
    return true;
  };

  const saveDraft = async () => {
    setBusy("save");
    setErrors({});
    setAlert(null);
    try {
      if (await save()) await onChanged();
    } catch {
      setAlert({ text: "Couldn't save the draft. Check your connection and try again." });
    } finally {
      setBusy(null);
    }
  };

  const updatePreview = async () => {
    setBusy("preview");
    setErrors({});
    setAlert(null);
    try {
      // Save first unless the stored draft already holds this figure.
      const unchanged = year?.status === "draft" && state !== "stale";
      if (!unchanged && !(await save())) return;
      const { res, body } = await authed(url, { method: "POST", body: JSON.stringify({ action: "preview" }) });
      if (!res.ok) {
        setAlert({ text: String(body.error ?? "Couldn't check the figures."), offerClose: body.code === "NO_SPECIAL_ADMINS" });
      }
      await onChanged();
    } catch {
      setAlert({ text: "Couldn't check the figures. Check your connection and try again." });
    } finally {
      setBusy(null);
    }
  };

  const approve = async () => {
    if (!year?.version) return;
    setBusy("approve");
    try {
      const { res, body } = await authed(url, { method: "POST", body: JSON.stringify({ action: "approve", version: year.version }) });
      setConfirm(null);
      if (res.ok) {
        const r = body.year as { payTotalPaise: number; recipients: number };
        onDone(`${fyLabel(fy)} paid`, `${rupees(r.payTotalPaise)} to ${r.recipients} Special ${r.recipients === 1 ? "admin" : "admins"}`);
        return;
      }
      if (body.code === "STALE_PREVIEW") {
        setAlert({ text: "Something changed since this preview (settings, sponsors or Special admins). Check the new preview before paying.", recheck: true });
      } else {
        setAlert({ text: String(body.error ?? "Couldn't pay the pool. Try again.") });
      }
      await onChanged();
    } catch {
      setConfirm(null);
      setAlert({ text: "Couldn't pay the pool. Check your connection and try again." });
    } finally {
      setBusy(null);
    }
  };

  const discard = async () => {
    setBusy("discard");
    try {
      const { res, body } = await authed(url, { method: "DELETE" });
      setConfirm(null);
      if (!res.ok) setAlert({ text: String(body.error ?? "Couldn't discard the draft.") });
      else {
        setInputs({ fy, netProfit: "" });
        await onChanged();
      }
    } finally {
      setBusy(null);
    }
  };

  const closeWithoutPaying = async () => {
    setBusy("close");
    try {
      const { res, body } = await authed(url, { method: "POST", body: JSON.stringify({ action: "close", reason: closeReason }) });
      setConfirm(null);
      if (!res.ok) {
        setAlert({ text: String(body.error ?? "Couldn't close the year.") });
        return;
      }
      setCloseReason("");
      onDone(`${fyLabel(fy)} closed without paying`);
    } catch {
      setConfirm(null);
      setAlert({ text: "Couldn't close the year. Check your connection and try again." });
    } finally {
      setBusy(null);
    }
  };

  const displayLabel = fy ? `${fyLabel(fy)} (${fyRangeLabel(fy).replace(/ \d{4}$/, "")})` : "Select financial year";

  const yearSelect = (
    <div className="flex flex-col gap-1.5" ref={yearPickerRef}>
      <label className="text-xs font-bold text-text">Financial year</label>
      <div className="relative">
        <button
          type="button"
          onClick={() => setYearPickerOpen((prev) => !prev)}
          disabled={busy !== null}
          aria-expanded={yearPickerOpen}
          aria-label="Financial year calendar selector"
          className="w-full flex items-center justify-between h-12 rounded-2xl bg-surface/90 border border-border/80 px-3.5 shadow-sm transition-all hover:bg-surface focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary/30 text-left cursor-pointer disabled:cursor-not-allowed"
        >
          <div className="flex items-center gap-2.5 min-w-0 pr-2">
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="text-primary shrink-0"
              aria-hidden="true"
            >
              <rect width="18" height="18" x="3" y="4" rx="2" ry="2" />
              <line x1="16" x2="16" y1="2" y2="6" />
              <line x1="8" x2="8" y1="2" y2="6" />
              <line x1="3" x2="21" y1="10" y2="10" />
            </svg>
            <span className="font-semibold text-sm text-text truncate">
              {displayLabel}
            </span>
          </div>
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            className={`shrink-0 text-text-muted transition-transform duration-200 ${yearPickerOpen ? "rotate-180" : ""}`}
            aria-hidden="true"
          >
            <polyline points="6 9 12 15 18 9" />
          </svg>
        </button>

        {/* Hidden select for accessibility & form automation */}
        <select
          value={fy}
          onChange={(e) => choose(e.target.value)}
          disabled={busy !== null}
          aria-label="Financial year"
          tabIndex={-1}
          className="sr-only"
        >
          {allYears.map((y) => (
            <option key={y.fy} value={y.fy}>
              {fyOptionLabel(y.fy)}
            </option>
          ))}
        </select>

        {/* Dropdown Calendar / Year Popover */}
        {yearPickerOpen && (
          <div className="absolute left-0 right-0 top-full mt-1.5 z-50 rounded-2xl bg-surface border border-border/90 shadow-2xl overflow-hidden backdrop-blur-md p-1.5 flex flex-col gap-1">
            <div className="px-3 py-2 border-b border-border/50 flex items-center justify-between text-xs font-bold text-text-secondary">
              <span className="flex items-center gap-1.5">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-primary">
                  <rect width="18" height="18" x="3" y="4" rx="2" ry="2" />
                  <line x1="16" x2="16" y1="2" y2="6" />
                  <line x1="8" x2="8" y1="2" y2="6" />
                  <line x1="3" x2="21" y1="10" y2="10" />
                </svg>
                Select Financial Year
              </span>
              <span className="text-meta opacity-70">1 Apr – 31 Mar</span>
            </div>
            <div className="max-h-60 overflow-y-auto sw-scroll flex flex-col gap-1 p-0.5">
              {allYears.map((y) => {
                const isSelected = y.fy === fy;
                const statusTag = y.status === "approved" ? "Paid" : y.status === "closed" ? "Closed" : y.status === "draft" ? "Draft" : null;
                return (
                  <button
                    key={y.fy}
                    type="button"
                    onClick={() => {
                      choose(y.fy);
                      setYearPickerOpen(false);
                    }}
                    className={`flex items-center justify-between w-full px-3 py-2.5 rounded-xl text-left transition-colors cursor-pointer ${
                      isSelected
                        ? "bg-primary/10 text-primary font-bold"
                        : "hover:bg-surface-muted text-text font-medium"
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className={`w-2 h-2 rounded-full shrink-0 ${isSelected ? "bg-primary" : "bg-border"}`} />
                      <div className="min-w-0">
                        <div className="text-sm tracking-tight">{fyLabel(y.fy)}</div>
                        <div className="text-xs text-text-secondary opacity-80">{fyRangeLabel(y.fy)}</div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0 ml-2">
                      {statusTag && (
                        <span className={`text-meta px-2 py-0.5 rounded-full font-bold ${
                          statusTag === "Paid"
                            ? "bg-success/15 text-success"
                            : statusTag === "Draft"
                            ? "bg-primary/15 text-primary"
                            : "bg-surface-muted text-text-secondary"
                        }`}>
                          {statusTag}
                        </span>
                      )}
                      {isSelected && (
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="text-primary">
                          <polyline points="20 6 9 17 4 12" />
                        </svg>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );

  // An approved or closed year is read-only.
  if (year && isLocked(year)) {
    return (
      <div className="sw-admin-pool-card p-6 sm:p-7 flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <rect width="18" height="18" x="3" y="4" rx="2" ry="2" />
                <line x1="16" x2="16" y1="2" y2="6" />
                <line x1="8" x2="8" y1="2" y2="6" />
                <line x1="3" x2="21" y1="10" y2="10" />
              </svg>
            </div>
            <h2 className="m-0 text-base sm:text-lg font-bold text-text">Yearly Pool Status</h2>
          </div>
          {year.status === "approved" ? (
            <Badge variant="success">Commission Paid (10%)</Badge>
          ) : (
            <Badge variant="danger">Commission Not Paid</Badge>
          )}
        </div>
        {yearSelect}
        <p className="m-0 inline-flex items-center gap-2 text-body text-text">
          <LockIcon />
          {year.status === "approved"
            ? `Paid on ${formatIstDate(year.approvedAt)}. This year is locked.`
            : `Closed without paying on ${formatIstDate(year.closedAt)}. This year is locked.`}
        </p>
        {year.status === "closed" && (
          <p className="m-0 text-body text-text-secondary">
            Reason: &ldquo;{year.closedReason}&rdquo; · by {year.closedByName ?? "a superadmin"}
          </p>
        )}
        {year.status === "approved" && year.approved && <YearFigures fy={fy} preview={year.approved} />}
      </div>
    );
  }

  const n = preview?.recipients.length ?? 0;
  const paidBands = preview?.bands.filter((b) => b.paid).length ?? 0;
  const approvable = canApproveYear(stored, inputs);

  return (
    <div className="sw-admin-pool-card p-6 sm:p-7 flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <rect width="18" height="18" x="3" y="4" rx="2" ry="2" />
              <line x1="16" x2="16" y1="2" y2="6" />
              <line x1="8" x2="8" y1="2" y2="6" />
              <line x1="3" x2="21" y1="10" y2="10" />
            </svg>
          </div>
          <h2 className="m-0 text-base sm:text-lg font-bold text-text">Pay a year</h2>
          <span className="sw-admin-pool-draft-badge">
            Draft
            <svg
              width="12"
              height="12"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="opacity-60"
            >
              <polyline points="6 9 12 15 18 9" />
            </svg>
          </span>
        </div>
      </div>

      {/* Superadmin Decision: Give vs Do Not Give Action Switch */}
      <div className="flex flex-col gap-2">
        <label className="text-sm font-bold text-text">Superadmin Decision for {fyLabel(fy)}</label>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <button
            type="button"
            onClick={() => setPayoutAction("give")}
            disabled={busy !== null}
            className={`flex items-center justify-between p-4 rounded-2xl border text-left transition-all ${
              payoutAction === "give"
                ? "border-2 border-primary bg-[#EAF7EE] text-text shadow-sm"
                : "border border-border/80 bg-surface/70 hover:bg-surface text-text-secondary"
            }`}
          >
            <div className="flex items-start gap-3">
              <span
                className={`w-5 h-5 rounded-full border-2 mt-0.5 flex items-center justify-center shrink-0 ${
                  payoutAction === "give" ? "border-primary bg-primary text-primary-fg" : "border-border"
                }`}
              >
                {payoutAction === "give" && <span className="w-2.5 h-2.5 rounded-full bg-primary-fg" />}
              </span>
              <div>
                <div className="text-sm font-bold text-text">
                  Give 10% Commission
                </div>
                <div className="text-xs text-text-secondary mt-0.5 max-w-xs">
                  Calculate the 10% pool from Net Profit and distribute to Special Admins by band.
                </div>
              </div>
            </div>
            <svg
              width="24"
              height="24"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="text-primary shrink-0 ml-2"
            >
              <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
              <circle cx="9" cy="7" r="4" />
              <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
              <path d="M16 3.13a4 4 0 0 1 0 7.75" />
            </svg>
          </button>

          <button
            type="button"
            onClick={() => setPayoutAction("skip")}
            disabled={busy !== null}
            className={`flex items-center justify-between p-4 rounded-2xl border text-left transition-all ${
              payoutAction === "skip"
                ? "border-2 border-danger bg-danger/10 text-text shadow-sm"
                : "border border-border/80 bg-surface/70 hover:bg-surface text-text-secondary"
            }`}
          >
            <div className="flex items-start gap-3">
              <span
                className={`w-5 h-5 rounded-full border-2 mt-0.5 flex items-center justify-center shrink-0 ${
                  payoutAction === "skip" ? "border-danger bg-danger text-danger-fg" : "border-border"
                }`}
              >
                {payoutAction === "skip" && <span className="w-2.5 h-2.5 rounded-full bg-danger-fg" />}
              </span>
              <div>
                <div className="text-sm font-bold text-text">
                  Do Not Give Commission
                </div>
                <div className="text-xs text-text-secondary mt-0.5 max-w-xs">
                  Close this financial year without paying ₹0 distributed to Special Admins.
                </div>
              </div>
            </div>
            <svg
              width="24"
              height="24"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="text-text-muted shrink-0 ml-2"
            >
              <circle cx="12" cy="12" r="10" />
              <path d="m4.93 4.93 14.14 14.14" />
            </svg>
          </button>
        </div>
      </div>

      {payoutAction === "give" ? (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {yearSelect}
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-bold text-text">Net profit (₹)</label>
              <div
                className={`relative flex items-center h-12 rounded-2xl bg-surface/90 border px-3.5 shadow-sm transition-all focus-within:border-primary focus-within:ring-1 focus-within:ring-primary/30 ${
                  errors.netProfit ? "border-danger ring-1 ring-danger/30" : "border-border/80"
                }`}
              >
                <span className="text-primary font-bold text-base mr-2.5 select-none" aria-hidden="true">
                  ₹
                </span>
                <input
                  type="text"
                  inputMode="numeric"
                  value={inputs.netProfit}
                  onChange={(e) => setInputs({ ...inputs, netProfit: e.target.value })}
                  disabled={busy !== null}
                  placeholder="0"
                  aria-label="Net profit in rupees"
                  className="w-full bg-transparent border-none outline-none font-bold text-sm text-text tabular-nums disabled:cursor-not-allowed placeholder:text-text-muted"
                />
              </div>
              {errors.netProfit && <span className="text-xs text-danger font-medium">{errors.netProfit}</span>}
            </div>
          </div>

          <div className="sw-admin-pool-helper-pill">
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="text-primary shrink-0"
              aria-hidden="true"
            >
              <circle cx="12" cy="12" r="10" />
              <line x1="12" y1="16" x2="12" y2="12" />
              <line x1="12" y1="8" x2="12.01" y2="8" />
            </svg>
            <span>Whole rupees. Enter the year&apos;s net profit from the accounts.</span>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={saveDraft}
              disabled={busy !== null}
              className="sw-admin-pool-btn-glass"
            >
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="text-primary shrink-0"
              >
                <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z" />
                <polyline points="17 21 17 13 7 13 7 21" />
                <polyline points="7 3 7 8 15 8" />
              </svg>
              <span>{busy === "save" ? "Saving…" : "Save draft"}</span>
            </button>

            <button
              type="button"
              onClick={updatePreview}
              disabled={busy !== null}
              className="sw-admin-pool-btn-primary"
            >
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className={`shrink-0 ${busy === "preview" ? "animate-spin" : ""}`}
              >
                <path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
                <path d="M3 3v5h5" />
                <path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16" />
                <path d="M16 21h5v-5" />
              </svg>
              <span>{busy === "preview" ? "Checking…" : "Update preview"}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                if (year?.status === "draft") {
                  setConfirm("discard");
                } else {
                  setInputs({ ...inputs, netProfit: "" });
                }
              }}
              disabled={busy !== null || (year?.status !== "draft" && !inputs.netProfit)}
              className="sw-admin-pool-btn-glass"
            >
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="text-primary shrink-0"
              >
                <path d="M3 6h18" />
                <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
                <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
                <line x1="10" y1="11" x2="10" y2="17" />
                <line x1="14" y1="11" x2="14" y2="17" />
              </svg>
              <span>Discard draft</span>
            </button>
          </div>
        </>
      ) : (
        <div className="flex flex-col gap-4 border border-danger/30 bg-danger/5 rounded-xl p-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {yearSelect}
            <div>
              <label className="text-label text-text font-semibold block mb-1">Decision Summary</label>
              <div className="text-xs text-danger font-medium p-2.5 bg-danger/10 border border-danger/20 rounded-md">
                Closing without payout. ₹0 will be paid to Special admins.
              </div>
            </div>
          </div>

          <Textarea
            label="Reason for not giving commission"
            value={closeReason}
            onChange={(e) => setCloseReason(e.target.value)}
            disabled={busy !== null}
            aria-required="true"
            placeholder="e.g. Profits reinvested in business expansion or annual bonus skipped for this FY."
            helperText={hint("Required (1 to 200 characters). This reason will be permanently recorded.")}
          />

          <div className="flex justify-end gap-2">
            <Button
              variant="outline"
              onClick={() => setPayoutAction("give")}
              disabled={busy !== null}
              className="min-h-11 md:min-h-10"
            >
              Switch back to Give Commission
            </Button>
            <Button
              variant="danger"
              onClick={() => setConfirm("close")}
              disabled={closeReason.trim().length < 1 || closeReason.trim().length > 200 || busy !== null}
              loading={busy === "close"}
              className="min-h-11 md:min-h-10"
            >
              Close {fyLabel(fy)} without paying
            </Button>
          </div>
        </div>
      )}

      {alert && (
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-md border border-border px-4 py-3">
          <span className="text-body text-danger">{alert.text}</span>
          {alert.recheck && (
            <Button variant="outline" size="sm" onClick={updatePreview} className="min-h-11 md:min-h-8">
              Update preview
            </Button>
          )}
          {alert.offerClose && (
            <Button variant="outline" size="sm" onClick={() => setPayoutAction("skip")} className="min-h-11 md:min-h-8">
              Switch to Do Not Give
            </Button>
          )}
        </div>
      )}

      {payoutAction === "give" && preview && (
        <motion.section
          key={preview.previewedAt}
          variants={chartFade}
          initial="hidden"
          animate="visible"
          aria-labelledby="year-preview-heading"
          className={`flex flex-col gap-3 border-t border-border pt-4 transition-opacity duration-fast ${state === "stale" ? "opacity-60" : ""}`}
        >
          <h3 id="year-preview-heading" className="m-0 text-label text-text">
            Preview (checked {formatIst(preview.previewedAt)})
          </h3>
          <div aria-live="polite">
            {state === "stale" && <p className="m-0 text-body text-text-secondary">These figures are out of date. Update the preview.</p>}
          </div>
          <YearFigures fy={fy} preview={preview} />
          <div className="flex justify-end">
            <Button onClick={() => setConfirm("approve")} disabled={!approvable || busy !== null} className="min-h-11 md:min-h-10">
              {yearApproveButtonText(preview.payTotalPaise, fy)}
            </Button>
          </div>
        </motion.section>
      )}

      <Modal
        isOpen={confirm === "approve" && Boolean(preview)}
        onClose={() => busy === null && setConfirm(null)}
        dismissible={busy === null}
        title={yearConfirmTitle(fy)}
        description={preview ? yearConfirmBodyText(preview.payTotalPaise, n, paidBands, preview.companyKeepsPaise) : undefined}
        actions={
          <>
            <Button variant="ghost" onClick={() => setConfirm(null)} disabled={busy !== null} className="min-h-11 md:min-h-10">
              Cancel
            </Button>
            <Button onClick={approve} loading={busy === "approve"} className="min-h-11 md:min-h-10">
              {busy === "approve" ? "Paying…" : "Approve and pay"}
            </Button>
          </>
        }
      />

      <Modal
        isOpen={confirm === "discard"}
        onClose={() => busy === null && setConfirm(null)}
        dismissible={busy === null}
        title={`Discard the ${fyLabel(fy)} draft?`}
        description="Nothing has been paid. You can start the year again."
        actions={
          <>
            <Button variant="ghost" onClick={() => setConfirm(null)} disabled={busy !== null} className="min-h-11 md:min-h-10">
              Cancel
            </Button>
            <Button variant="danger" onClick={discard} loading={busy === "discard"} className="min-h-11 md:min-h-10">
              Discard
            </Button>
          </>
        }
      />

      <Modal
        isOpen={confirm === "close"}
        onClose={() => busy === null && setConfirm(null)}
        dismissible={busy === null}
        title={`Close ${fyLabel(fy)} without paying?`}
        description={`Nobody will be paid for ${fyLabel(fy)}, and this financial year will be permanently locked.`}
        actions={
          <>
            <Button variant="ghost" onClick={() => setConfirm(null)} disabled={busy !== null} className="min-h-11 md:min-h-10">
              Cancel
            </Button>
            <Button
              variant="danger"
              onClick={closeWithoutPaying}
              loading={busy === "close"}
              disabled={closeReason.trim().length < 1 || closeReason.trim().length > 200}
              className="min-h-11 md:min-h-10"
            >
              Confirm: Close without paying
            </Button>
          </>
        }
      >
        <p className="text-body text-text-secondary m-0">
          Reason recorded: <span className="font-semibold text-text">&ldquo;{closeReason}&rdquo;</span>
        </p>
      </Modal>
    </div>
  );
}

function LockIcon() {
  return (
    <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="text-text-secondary">
      <rect x="4" y="11" width="16" height="10" rx="2" />
      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </svg>
  );
}

/** The stat cards and the per-band table, with each band's members (UX §2.9). */
function YearFigures({ fy, preview }: { fy: string; preview: YearPreviewData }) {
  const [open, setOpen] = useState<string | null>(null);
  const membersOf = (bandId: string) => preview.recipients.filter((r) => r.bandId === bandId);
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <StatCard label="Pool" value={rupees(preview.poolPaise)} subtext={`${bpToShare(preview.settings.poolBp)}% of ${rupees(preview.netProfitPaise)}`} />
        <StatCard label="Paid to Special admins" value={rupees(preview.payTotalPaise)} subtext={`${preview.recipients.length} Special ${preview.recipients.length === 1 ? "admin" : "admins"}`} />
        <StatCard label="Kept by the company" value={rupees(preview.companyKeepsPaise)} subtext="Rounding left over and the shares of empty bands." />
      </div>
      <p className="sr-only">{`Pool ${poolStatText(preview.netProfitPaise, preview.settings.poolBp, preview.poolPaise)} for ${fyLabel(fy)}.`}</p>
      <Table>
        <Thead>
          <Tr>
            <Th>Band</Th>
            <Th align="right">Share of the pool</Th>
            <Th align="right">Special admins</Th>
            <Th align="right">Each</Th>
            <Th align="right">Paid</Th>
            <Th align="right">Kept</Th>
          </Tr>
        </Thead>
        <Tbody>
          {preview.bands.map((b) => (
            <Tr key={b.bandId}>
              <Td label="Band">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="text-text">{b.name}</span>
                  {!b.paid && <Badge variant="warning">Not paid</Badge>}
                </span>
              </Td>
              <Td label="Share of the pool" align="right">
                <span className="tabular-nums">
                  {bpToShare(b.allocationBp)}% · {rupees(b.bandSharePaise)}
                </span>
              </Td>
              <Td label="Special admins" align="right">
                {b.members > 0 ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-expanded={open === b.bandId}
                    aria-controls={`band-members-${b.bandId}`}
                    aria-label={`${b.members} Special ${b.members === 1 ? "admin" : "admins"} in ${b.name}: ${open === b.bandId ? "hide" : "show"}`}
                    onClick={() => setOpen(open === b.bandId ? null : b.bandId)}
                    className="min-h-11 md:min-h-8 tabular-nums"
                  >
                    {b.members} · {open === b.bandId ? "Hide" : "Show"}
                  </Button>
                ) : (
                  <span className="tabular-nums">0</span>
                )}
              </Td>
              <Td label="Each" align="right">
                <span className="tabular-nums">{b.paid ? rupees(b.sharePaise) : "—"}</span>
              </Td>
              <Td label="Paid" align="right">
                <span className="tabular-nums">{rupees(b.paidPaise)}</span>
              </Td>
              <Td label="Kept" align="right">
                <span className="tabular-nums">{rupees(b.keptPaise)}</span>
              </Td>
            </Tr>
          ))}
        </Tbody>
      </Table>
      {preview.bands.some((b) => !b.paid) && (
        <p className="m-0 text-meta text-text-secondary">Not paid — nobody in this band. Its share stays with the company.</p>
      )}
      {preview.allocationRoundingPaise > 0 && (
        <p className="m-0 text-meta text-text-secondary tabular-nums">Rounding the band shares leaves {rupees(preview.allocationRoundingPaise)}, kept by the company.</p>
      )}
      {preview.bands.map(
        (b) =>
          open === b.bandId && (
            <motion.section key={b.bandId} layout id={`band-members-${b.bandId}`} aria-label={`${b.name} members`} className="flex flex-col gap-2">
              <h4 className="m-0 text-label text-text">{b.name}</h4>
              <ul className="m-0 p-0 list-none flex flex-col divide-y divide-border">
                {membersOf(b.bandId).map((r) => (
                  <li key={r.uid} className="py-2 flex flex-wrap justify-between gap-3 text-body">
                    <span className="text-text">{r.name ?? r.uid}</span>
                    <span className="flex items-center gap-3">
                      <span className="text-meta text-text-secondary tabular-nums">{rupees(r.chainSalesPaise)} chain sales</span>
                      <span className="tabular-nums text-text">{rupees(r.sharePaise)}</span>
                      <span className="text-meta text-text-secondary">{r.why === "manual" ? "added by hand" : "threshold"}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </motion.section>
          )
      )}
    </div>
  );
}

function PastYears({ years }: { years: Year[] }) {
  const done = years.filter((y) => isLocked(y));
  const [viewing, setViewing] = useState<Year | null>(null);
  if (done.length === 0) return null;
  return (
    <section aria-labelledby="past-years-heading" className="flex flex-col gap-3">
      <h2 id="past-years-heading" className="m-0 text-title text-text">
        Past years
      </h2>
      <Table>
        <Thead>
          <Tr>
            <Th>Year</Th>
            <Th align="right">Pool</Th>
            <Th align="right">Paid</Th>
            <Th align="right">Kept</Th>
            <Th>Approved on</Th>
            <Th align="right">Shares</Th>
          </Tr>
        </Thead>
        <Tbody>
          {done.map((y) => (
            <Tr key={y.fy}>
              <Td label="Year">{fyLabel(y.fy)}</Td>
              <Td label="Pool" align="right">
                <span className="tabular-nums">{y.approved ? rupees(y.approved.poolPaise) : "—"}</span>
              </Td>
              <Td label="Paid" align="right">
                <span className="tabular-nums">{y.approved ? rupees(y.approved.payTotalPaise) : "—"}</span>
              </Td>
              <Td label="Kept" align="right">
                <span className="tabular-nums">{y.approved ? rupees(y.approved.companyKeepsPaise) : "—"}</span>
              </Td>
              <Td label="Approved on">
                <span className="text-text-secondary">
                  {y.status === "approved"
                    ? `${formatIstDate(y.approvedAt)}${y.approvedByName ? `, ${y.approvedByName}` : ""}`
                    : `Closed without paying, ${formatIstDate(y.closedAt)}`}
                </span>
              </Td>
              <Td label="Shares" align="right">
                {y.status === "approved" ? (
                  <Button variant="outline" size="sm" onClick={() => setViewing(y)} aria-label={`View the ${fyLabel(y.fy)} shares`} className="min-h-11 md:min-h-8">
                    View
                  </Button>
                ) : (
                  <span className="text-meta text-text-secondary">&ldquo;{y.closedReason}&rdquo;</span>
                )}
              </Td>
            </Tr>
          ))}
        </Tbody>
      </Table>
      <Modal
        isOpen={viewing !== null}
        onClose={() => setViewing(null)}
        size="lg"
        title={viewing ? `${fyLabel(viewing.fy)} · Paid` : ""}
        description={viewing ? `Approved by ${viewing.approvedByName ?? "a superadmin"}, ${formatIstDate(viewing.approvedAt)}.` : undefined}
        actions={
          <Button variant="ghost" onClick={() => setViewing(null)} className="min-h-11 md:min-h-10">
            Close
          </Button>
        }
      >
        <div tabIndex={0} aria-label="Shares" className="max-h-[60vh] overflow-y-auto sw-scroll focus-visible:outline-none focus-visible:shadow-focus-ring">
          {viewing?.approved && <YearFigures fy={viewing.fy} preview={viewing.approved} />}
        </div>
      </Modal>
    </section>
  );
}

// ---- the monthly runs before M6.4 (read-only) ------------------------------------------

function RecipientList({ recipients }: { recipients: Recipient[] }) {
  return (
    <ul className="m-0 p-0 list-none flex flex-col divide-y divide-border">
      {recipients.map((r) => (
        <li key={r.uid} className="py-2 flex flex-wrap justify-between gap-3 text-body">
          <span className="text-text">{r.name ?? r.uid}</span>
          <span className="flex items-center gap-3">
            <span className="tabular-nums text-text">{rupees(r.sharePaise)}</span>
            <span className="text-meta text-text-secondary">{r.why === "manual" ? "added by hand" : "sales rule"}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

function MonthlyRuns({ runs }: { runs: MonthlyRun[] }) {
  const [viewing, setViewing] = useState<MonthlyRun | null>(null);
  return (
    <Card className="gap-3">
      <details className="flex flex-col gap-3">
        <summary className="cursor-pointer min-h-11 flex items-center text-title text-text">Monthly runs (before M6.4)</summary>
        <p className="m-0 text-body text-text-secondary">Monthly pool runs were replaced by the yearly pool. These are kept as a record.</p>
        <Table>
          <Thead>
            <Tr>
              <Th>Month</Th>
              <Th>Status</Th>
              <Th align="right">Paid</Th>
              <Th align="right">Shares</Th>
            </Tr>
          </Thead>
          <Tbody>
            {runs.map((r) => (
              <Tr key={r.month}>
                <Td label="Month">{monthLabel(r.month)}</Td>
                <Td label="Status">
                  <Badge variant="silver">{r.status === "approved" ? "Paid" : "Draft — never paid"}</Badge>
                </Td>
                <Td label="Paid" align="right">
                  <span className="tabular-nums">{r.status === "approved" ? rupees(r.payTotalPaise ?? 0) : "—"}</span>
                </Td>
                <Td label="Shares" align="right">
                  {r.status === "approved" ? (
                    <Button variant="outline" size="sm" onClick={() => setViewing(r)} aria-label={`View the ${monthLabel(r.month)} shares`} className="min-h-11 md:min-h-8">
                      View
                    </Button>
                  ) : (
                    <span className="text-meta text-text-secondary">—</span>
                  )}
                </Td>
              </Tr>
            ))}
          </Tbody>
        </Table>
      </details>
      <Modal
        isOpen={viewing !== null}
        onClose={() => setViewing(null)}
        title={viewing ? `${monthLabel(viewing.month)} · Paid` : ""}
        description={
          viewing
            ? `Net profit ${rupees(viewing.netProfitPaise)} · ${bpToPercent(viewing.bp)}% · pool ${rupees(viewing.poolPaise ?? 0)} · kept by company ${rupees(viewing.remainderPaise ?? 0)}. Approved by ${viewing.approvedByName ?? "a superadmin"}, ${formatIstDate(viewing.approvedAt)}.`
            : undefined
        }
        actions={
          <Button variant="ghost" onClick={() => setViewing(null)} className="min-h-11 md:min-h-10">
            Close
          </Button>
        }
      >
        <div tabIndex={0} aria-label="Shares" className="max-h-[50vh] overflow-y-auto sw-scroll focus-visible:outline-none focus-visible:shadow-focus-ring">
          <RecipientList recipients={viewing?.shares ?? []} />
        </div>
      </Modal>
    </Card>
  );
}

// ---- who qualifies now ----------------------------------------------------------

function SpecialAdminsNow({ load, onRetry }: { load: Load<{ fy: string; specialAdmins: AdminRow[]; excluded: AdminRow[] }>; onRetry: () => void }) {
  if (load.status === "loading") return <Skeleton className="h-48 rounded-3xl" />;
  if (load.status === "error") return <ErrorState title="Couldn't load the Special admins" message={load.message} onRetry={onRetry} />;
  const { fy, specialAdmins, excluded } = load.data;
  return (
    <div className="sw-admin-pool-card p-6 sm:p-7 flex flex-col gap-3">
      {/* Soft mint green header banner matching reference mockup */}
      <div className="sw-admin-pool-header-pill">
        <div className="w-7 h-7 rounded-full bg-primary/20 text-primary flex items-center justify-center shrink-0">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
            <circle cx="9" cy="7" r="4" />
            <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
            <path d="M16 3.13a4 4 0 0 1 0 7.75" />
          </svg>
        </div>
        <h2 className="m-0 text-sm font-bold text-text">
          Special admins now ({specialAdmins.length})
        </h2>
      </div>

      <p className="sr-only">Chain sales in {fyLabel(fy)}, from the last rank update.</p>

      {specialAdmins.length === 0 ? (
        <p className="m-0 py-4 text-xs font-medium text-text-secondary">Nobody qualifies as a Special admin right now.</p>
      ) : (
        <ul className="m-0 p-0 list-none flex flex-col divide-y divide-border/40">
          {specialAdmins.map((a) => (
            <li key={a.uid} className="py-3.5 flex items-center justify-between gap-3">
              <span className="text-sm font-bold text-text truncate">{a.name ?? a.email ?? a.uid}</span>
              <div className="text-right shrink-0">
                <div className="text-xs font-bold text-text tabular-nums">
                  {a.bandName} · {rupees(a.chainSalesPaise)}
                </div>
                <div className="text-meta text-text-secondary mt-0.5">
                  Chain sales · {a.why === "manual" ? "Added by hand" : "Threshold"}
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}

      {excluded.length > 0 && (
        <div className="mt-3 pt-3 border-t border-border/50">
          <h3 className="m-0 text-xs font-bold text-text mb-2">Not counted, removed by hand ({excluded.length})</h3>
          <ul className="m-0 p-0 list-none flex flex-col divide-y divide-border/40">
            {excluded.map((a) => (
              <li key={a.uid} className="py-2.5 flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-text">{a.name ?? a.email ?? a.uid}</span>
                <span className="text-meta text-text-secondary tabular-nums">{rupees(a.chainSalesPaise)} · Removed by hand</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

// ---- the pool and the threshold -------------------------------------------------------

const parseRupees = (text: string): number | null => {
  const t = text.trim().replace(/,/g, "");
  return /^\d{1,11}$/.test(t) ? Number(t) * 100 : null;
};

function UnsavedMarker() {
  return (
    <motion.span initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="inline-flex items-center gap-1.5 text-meta text-text-secondary">
      <span aria-hidden="true" className="w-2 h-2 rounded-full bg-warning" />
      Unsaved changes
    </motion.span>
  );
}

function ChangeLines({ lines }: { lines: string[] }) {
  return (
    <ul className="m-0 pl-5 flex flex-col gap-1 text-body text-text">
      {lines.map((l, i) => (
        <li key={i}>{l}</li>
      ))}
    </ul>
  );
}

function PoolRules({ settings, authed, onSaved }: { settings: Settings; authed: Authed; onSaved: () => Promise<void> }) {
  const initial = useMemo(() => ({ pool: bpToShare(settings.poolBp), threshold: String(Math.floor(settings.minChainSalesPaise / 100)) }), [settings]);
  const [form, setForm] = useState(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [failed, setFailed] = useState("");
  const dirty = form.pool !== initial.pool || form.threshold !== initial.threshold;
  const pool = percentToBp(form.pool);
  const threshold = parseRupees(form.threshold);
  const lines =
    pool.ok && threshold !== null
      ? describeYearlySettingsChange({ poolBp: settings.poolBp, minChainSalesPaise: settings.minChainSalesPaise }, { poolBp: pool.value, minChainSalesPaise: threshold })
      : [];

  const check = () => {
    const fieldErrors: Record<string, string> = {};
    if (!pool.ok) fieldErrors.poolBp = pool.error;
    if (threshold === null) fieldErrors.minChainSalesPaise = "Enter whole rupees, 0 or more.";
    setErrors(fieldErrors);
    if (Object.keys(fieldErrors).length === 0) setConfirming(true);
  };

  const save = async () => {
    setSaving(true);
    setFailed("");
    try {
      const { res, body } = await authed("/api/admin/admin-pool-config", {
        method: "POST",
        body: JSON.stringify({ action: "rules", poolPercent: form.pool, minChainSalesRupees: form.threshold }),
      });
      setConfirming(false);
      if (!res.ok) {
        if (body.fieldErrors) setErrors(body.fieldErrors as Record<string, string>);
        else setFailed(String(body.error ?? "Couldn't save the pool and threshold."));
        return;
      }
      await onSaved();
    } catch {
      setConfirming(false);
      setFailed("Couldn't save the pool and threshold. Check your connection and try again.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card className="gap-4">
      <h2 className="m-0 text-title text-text">Pool and threshold</h2>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Input
          label="Pool, % of the year's net profit"
          inputMode="decimal"
          value={form.pool}
          onChange={(e) => setForm({ ...form, pool: e.target.value })}
          error={Boolean(errors.poolBp)}
          helperText={errors.poolBp ?? hint("Default 10%.")}
        />
        <Input
          label="Special admin threshold, ₹ of yearly chain sales"
          inputMode="numeric"
          value={form.threshold}
          onChange={(e) => setForm({ ...form, threshold: e.target.value })}
          error={Boolean(errors.minChainSalesPaise)}
          helperText={
            errors.minChainSalesPaise ??
            hint("An admin + client becomes a Special admin when their chain sales for the year reach this. Default ₹1.")
          }
        />
      </div>
      {failed && (
        <p role="alert" className="m-0 text-body text-danger">
          {failed}
        </p>
      )}
      <div className="flex flex-wrap items-center justify-end gap-3">
        {dirty && <UnsavedMarker />}
        <Button onClick={check} loading={saving} disabled={saving} className="min-h-11 md:min-h-10">
          Save
        </Button>
      </div>
      <Modal
        isOpen={confirming}
        onClose={() => !saving && setConfirming(false)}
        dismissible={!saving}
        title="Save these changes?"
        actions={
          <>
            <Button variant="ghost" onClick={() => setConfirming(false)} disabled={saving} className="min-h-11 md:min-h-10">
              Cancel
            </Button>
            <Button onClick={save} loading={saving} className="min-h-11 md:min-h-10">
              Save
            </Button>
          </>
        }
      >
        <ChangeLines lines={lines.length > 0 ? lines : ["No change"]} />
      </Modal>
    </Card>
  );
}

// ---- the bands ------------------------------------------------------------------------

type BandForm = { id: Band["id"]; name: string; min: string; share: string };

function BandsEditor({ settings, authed, onSaved }: { settings: Settings; authed: Authed; onSaved: () => Promise<void> }) {
  const initial = useMemo<BandForm[]>(
    () => settings.bands.map((b) => ({ id: b.id, name: b.name, min: String(Math.floor(b.minChainSalesPaise / 100)), share: bpToShare(b.allocationBp) })),
    [settings]
  );
  const [rows, setRows] = useState<BandForm[]>(initial);
  const [serverErrors, setServerErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [failed, setFailed] = useState("");
  const dirty = JSON.stringify(rows) !== JSON.stringify(initial);

  // Parse what is typed, then the shared band rules (`validateBands`).
  const parsed = rows.map((r) => ({ id: r.id, name: r.name, min: parseRupees(r.min), share: shareToBp(r.share) }));
  const typed: Record<string, string> = {};
  parsed.forEach((p, i) => {
    if (p.min === null) typed[`bands.${i}.minChainSalesPaise`] = "Enter whole rupees, 0 or more.";
    if (!p.share.ok) typed[`bands.${i}.allocationBp`] = p.share.error;
  });
  const candidate = parsed.map((p) => ({ id: p.id, name: p.name, minChainSalesPaise: p.min ?? 0, allocationBp: p.share.ok ? p.share.value : 0 }));
  const checked = validateBands(candidate);
  const errors: Record<string, string> = { ...(checked.ok ? {} : checked.fieldErrors), ...typed, ...serverErrors };
  const total = parsed.reduce((sum, p) => sum + (p.share.ok ? p.share.value : 0), 0);
  const totalOk = total === 10000 && parsed.every((p) => p.share.ok);
  const valid = checked.ok && Object.keys(typed).length === 0;
  const lines = valid ? describeYearlySettingsChange({ bands: settings.bands }, { bands: checked.bands }) : [];

  const set = (i: number, patch: Partial<BandForm>) => {
    setServerErrors({});
    setRows(rows.map((r, k) => (k === i ? { ...r, ...patch } : r)));
  };

  const save = async () => {
    setSaving(true);
    setFailed("");
    try {
      const { res, body } = await authed("/api/admin/admin-pool-config", {
        method: "POST",
        body: JSON.stringify({
          action: "bands",
          bands: rows.map((r) => ({ id: r.id, name: r.name, minChainSalesRupees: r.min, sharePercent: r.share })),
        }),
      });
      setConfirming(false);
      if (!res.ok) {
        if (body.fieldErrors) setServerErrors(body.fieldErrors as Record<string, string>);
        else setFailed(String(body.error ?? "Couldn't save the bands."));
        return;
      }
      await onSaved();
    } catch {
      setConfirming(false);
      setFailed("Couldn't save the bands. Check your connection and try again.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card className="gap-4">
      <div className="flex flex-col gap-1">
        <h2 className="m-0 text-title text-text">Bands</h2>
        <p className="m-0 text-body text-text-secondary">
          Each band gets its share of the pool, split equally among its Special admins. A band with nobody in it isn&apos;t paid.
        </p>
      </div>
      {!settings.bandsConfirmed && (
        <div role="note" className="rounded-md border border-warning px-4 py-3 text-body text-text">
          These are the starting bands. Check the shares before the first yearly pool.
        </div>
      )}
      <Table>
        <Thead>
          <Tr>
            <Th>Band</Th>
            <Th>Name</Th>
            <Th>Minimum chain sales (₹)</Th>
            <Th>Share of the pool (%)</Th>
          </Tr>
        </Thead>
        <Tbody>
          {rows.map((r, i) => (
            <Tr key={r.id}>
              <Td label="Band">
                <span className="tabular-nums text-text-secondary">{i + 1}</span>
              </Td>
              <Td label="Name">
                <Input
                  aria-label={`Band ${i + 1}, name`}
                  value={r.name}
                  maxLength={40}
                  onChange={(e) => set(i, { name: e.target.value })}
                  error={Boolean(errors[`bands.${i}.name`])}
                  helperText={errors[`bands.${i}.name`]}
                />
              </Td>
              <Td label="Minimum chain sales (₹)">
                <Input
                  aria-label={`${r.name || `Band ${i + 1}`}, minimum chain sales in rupees`}
                  inputMode="numeric"
                  value={r.min}
                  onChange={(e) => set(i, { min: e.target.value })}
                  error={Boolean(errors[`bands.${i}.minChainSalesPaise`])}
                  helperText={errors[`bands.${i}.minChainSalesPaise`]}
                />
              </Td>
              <Td label="Share of the pool (%)">
                <Input
                  aria-label={`${r.name || `Band ${i + 1}`}, share of the pool`}
                  inputMode="decimal"
                  value={r.share}
                  onChange={(e) => set(i, { share: e.target.value })}
                  error={Boolean(errors[`bands.${i}.allocationBp`])}
                  helperText={errors[`bands.${i}.allocationBp`]}
                />
              </Td>
            </Tr>
          ))}
        </Tbody>
      </Table>
      <p className="m-0 text-meta text-text-secondary">{rows[rows.length - 1]?.name || "The top band"} has no upper limit.</p>
      <p aria-live="polite" className={`m-0 text-label tabular-nums transition-colors duration-fast ${totalOk ? "text-primary" : "text-danger"}`}>
        Total {bpToShare(total)}% · must be exactly 100%
      </p>
      {errors["bands.total"] && !totalOk && <p className="m-0 text-body text-danger">{errors["bands.total"]}</p>}
      {failed && (
        <p role="alert" className="m-0 text-body text-danger">
          {failed}
        </p>
      )}
      <div className="flex flex-wrap items-center justify-end gap-3">
        {dirty && <UnsavedMarker />}
        <Button onClick={() => setConfirming(true)} loading={saving} disabled={saving || !valid || !totalOk} className="min-h-11 md:min-h-10">
          Save bands
        </Button>
      </div>
      <Modal
        isOpen={confirming}
        onClose={() => !saving && setConfirming(false)}
        dismissible={!saving}
        title="Save these changes?"
        actions={
          <>
            <Button variant="ghost" onClick={() => setConfirming(false)} disabled={saving} className="min-h-11 md:min-h-10">
              Cancel
            </Button>
            <Button onClick={save} loading={saving} className="min-h-11 md:min-h-10">
              Save bands
            </Button>
          </>
        }
      >
        <ChangeLines lines={lines.length > 0 ? lines : ["Keep the bands as they are and confirm the shares."]} />
      </Modal>
    </Card>
  );
}

// ---- the hand list -------------------------------------------------------------------

function HandList({ settings, authed, onChanged }: { settings: Settings; authed: Authed; onChanged: (title: string) => Promise<void> }) {
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<ManualEntryView | null>(null);
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<{ uid: string; name: string; roles: string[] } | null>(null);
  const [action, setAction] = useState<"include" | "exclude">("include");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const debounced = useDebounced(query.trim(), 300);
  const hits = useUserSearch(adding ? debounced : "", { role: "admin" });
  const listed = new Set(settings.manual.map((m) => m.uid));

  const reset = () => {
    setQuery("");
    setPicked(null);
    setAction("include");
    setReason("");
    setError("");
  };
  const reasonOk = reason.trim().length >= 1 && reason.trim().length <= 200;
  const notEligible = picked && (!picked.roles.includes("admin") || !picked.roles.includes("client") || picked.roles.includes("superadmin"));

  const submit = async (payload: Record<string, unknown>, title: string) => {
    setBusy(true);
    setError("");
    try {
      const { res, body } = await authed("/api/admin/admin-pool-config", { method: "POST", body: JSON.stringify(payload) });
      if (!res.ok) {
        setError(String(body.error ?? "Couldn't save that. Try again."));
        return;
      }
      setAdding(false);
      setRemoving(null);
      reset();
      await onChanged(title);
    } catch {
      setError("Couldn't save that. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="m-0 text-title text-text">Added or removed by hand</h2>
        <Button
          variant="outline"
          onClick={() => {
            reset();
            setAdding(true);
          }}
          className="min-h-11 md:min-h-10"
        >
          Add someone
        </Button>
      </div>
      {settings.manual.length === 0 ? (
        <p className="m-0 text-body text-text-secondary">Nobody is on the list.</p>
      ) : (
        <ul className="m-0 p-0 list-none flex flex-col divide-y divide-border">
          {settings.manual.map((m) => (
            <li key={m.uid} className="py-3 flex flex-wrap items-start justify-between gap-3">
              <div className="flex flex-col gap-1 min-w-0">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="text-body text-text">{m.name ?? m.uid}</span>
                  <Badge variant="silver">{m.action === "include" ? "+ Added" : "− Removed"}</Badge>
                </span>
                <span className="text-body text-text">&ldquo;{m.reason}&rdquo;</span>
                <span className="text-meta text-text-secondary">
                  by {m.byName ?? "a superadmin"}, {formatIstDate(m.at)}
                </span>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  reset();
                  setRemoving(m);
                }}
                aria-label={`Remove ${m.name ?? m.uid} from this list`}
                className="min-h-11 md:min-h-8"
              >
                Remove
              </Button>
            </li>
          ))}
        </ul>
      )}

      <Modal
        isOpen={adding}
        onClose={() => !busy && setAdding(false)}
        dismissible={!busy}
        title="Add someone to the list"
        actions={
          <>
            <Button variant="ghost" onClick={() => setAdding(false)} disabled={busy} className="min-h-11 md:min-h-10">
              Cancel
            </Button>
            <Button
              onClick={() =>
                picked &&
                submit(
                  { action: "add", uid: picked.uid, entryAction: action, reason },
                  action === "include" ? `${picked.name} added to the pool` : `${picked.name} kept out of the pool`
                )
              }
              loading={busy}
              disabled={!picked || !reasonOk}
              className="min-h-11 md:min-h-10"
            >
              Add
            </Button>
          </>
        }
      >
        <Input
          type="search"
          label="Person"
          placeholder="Name, email or user id"
          value={picked ? picked.name : query}
          onChange={(e) => {
            setPicked(null);
            setQuery(e.target.value);
          }}
          disabled={busy}
          helperText={hint(`Admins only. Type at least ${SEARCH_MIN_LENGTH} characters.`)}
        />
        {!picked && hits.status === "ready" && hits.results.length > 0 && (
          <ul aria-label="Matching admins" className="m-0 p-0 list-none max-h-[30vh] overflow-y-auto sw-scroll border border-border rounded-md divide-y divide-border">
            {hits.results.map((h) => (
              <li key={h.uid}>
                <button
                  type="button"
                  disabled={listed.has(h.uid)}
                  onClick={() => setPicked({ uid: h.uid, name: h.name ?? h.email ?? h.uid, roles: h.roles })}
                  className="w-full text-left px-3 min-h-11 flex flex-col justify-center text-body text-text hover:bg-surface-muted disabled:text-text-muted focus-visible:outline-none focus-visible:shadow-focus-ring"
                >
                  <span>{h.name ?? h.uid}</span>
                  <span className="text-meta text-text-secondary">{listed.has(h.uid) ? "Already on the list" : h.email}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {notEligible && (
          <p className="m-0 text-body text-text-secondary">
            This person isn&apos;t eligible (needs the Admin and Client roles, and not Superadmin). Adding them has no effect until that changes.
          </p>
        )}
        <fieldset className="m-0 p-0 border-0 flex flex-col gap-1">
          <legend className="text-label font-medium text-text mb-1">Action</legend>
          {(["include", "exclude"] as const).map((a) => (
            <label key={a} className="inline-flex items-center gap-2 min-h-11 text-body text-text cursor-pointer">
              <input type="radio" name="pool-action" value={a} checked={action === a} onChange={() => setAction(a)} className="w-4 h-4 accent-primary" />
              {a === "include" ? "Add to the pool" : "Keep out of the pool"}
            </label>
          ))}
        </fieldset>
        <Textarea
          label="Reason"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          disabled={busy}
          aria-required="true"
          helperText={hint("Shown here and in the change history.")}
        />
        {error && (
          <p role="alert" className="m-0 text-body text-danger">
            {error}
          </p>
        )}
      </Modal>

      <Modal
        isOpen={removing !== null}
        onClose={() => !busy && setRemoving(null)}
        dismissible={!busy}
        title={`Remove ${removing?.name ?? removing?.uid ?? ""} from this list?`}
        description="They'll be counted by the sales rule again."
        actions={
          <>
            <Button variant="ghost" onClick={() => setRemoving(null)} disabled={busy} className="min-h-11 md:min-h-10">
              Cancel
            </Button>
            <Button
              variant="danger"
              onClick={() => removing && submit({ action: "remove", uid: removing.uid, reason }, `${removing.name ?? removing.uid} removed from the list`)}
              loading={busy}
              disabled={!reasonOk}
              className="min-h-11 md:min-h-10"
            >
              Remove
            </Button>
          </>
        }
      >
        <Textarea
          label="Reason"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          disabled={busy}
          aria-required="true"
          helperText={hint("Recorded in the change history.")}
        />
        {error && (
          <p role="alert" className="m-0 text-body text-danger">
            {error}
          </p>
        )}
      </Modal>
    </Card>
  );
}

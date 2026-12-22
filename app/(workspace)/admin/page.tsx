"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useAuth } from "@/components/AuthProvider";
import { useWorkspace } from "@/components/workspace/WorkspaceProvider";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { Toast } from "@/components/ui/Toast";
import { fyLabel } from "@/lib/fy";
import { useLanguage } from "@/components/LanguageProvider";
import { AdminHeroBanner } from "@/components/layout/AdminHeroBanner";

interface Overview {
  ordersAwaitingDispatch: number;
  ordersInTransit: number;
  payoutsRequested: { count: number; amountPaise: number };
  payoutsApproved: { count: number; amountPaise: number };
  activeClients: number;
  suspendedUsers: number;
  pendingInvites: number;
  products: { total: number; active: number };
  config?: { commissionValid: boolean; rankSteps: number; poolNotRunYear: string | null };
}

type LoadState = "loading" | "ready" | "error";

interface DueDeliveries {
  due: number;
  dueViaFallback: number;
  autoConfirmDays: number;
}

interface ReleaseResult {
  released: number;
  skipped: number;
  errors: Array<{ orderId: string; error: string }>;
  remaining: number;
}

export default function AdminOverviewPage() {
  const { user } = useAuth();
  const { isSuperadmin } = useWorkspace();
  const { t } = useLanguage();

  const [data, setData] = useState<Overview | null>(null);
  const [loadState, setLoadState] = useState<LoadState>("loading");
  const [error, setError] = useState("");
  const [dismissError, setDismissError] = useState(false);

  const userFriendlyError = React.useMemo(() => {
    if (!error) return "";
    if (/unauthenticated/i.test(error) || /oauth/i.test(error) || /jwt/i.test(error)) {
      return "Windows system clock is out of sync with Google Cloud servers. Please synchronize your Windows clock in Date & Time settings.";
    }
    if (/index/i.test(error)) {
      return "Firestore database index needed for live queries.";
    }
    return error;
  }, [error]);

  const [dueDeliveries, setDueDeliveries] = useState<DueDeliveries | null>(null);
  const [releaseOpen, setReleaseOpen] = useState(false);
  const [releasing, setReleasing] = useState(false);
  const [releaseError, setReleaseError] = useState("");
  const [toast, setToast] = useState<string | null>(null);

  const fetchDueDeliveries = useCallback(async () => {
    if (!user) return;
    try {
      const token = await user.getIdToken();
      const res = await fetch("/api/admin/orders/release-due", {
        headers: { Authorization: `Bearer ${token}` },
      });
      const text = await res.text();
      let body: Record<string, unknown> | null = null;
      try {
        body = text ? (JSON.parse(text) as Record<string, unknown>) : null;
      } catch {
        // Not JSON
      }
      if (!res.ok) throw new Error((body?.error as string) || "Couldn't count due deliveries.");
      if (body) setDueDeliveries(body as unknown as DueDeliveries);
    } catch (err: unknown) {
      console.error("Due deliveries error:", err);
      setDueDeliveries(null);
    }
  }, [user]);

  const fetchOverview = useCallback(async () => {
    if (!user) {
      setLoadState("loading");
      return;
    }
    setLoadState("loading");
    setError("");
    try {
      const token = await user.getIdToken();
      const res = await fetch("/api/admin/overview", {
        headers: { Authorization: `Bearer ${token}` },
      });
      const text = await res.text();
      let body: Record<string, unknown> | null = null;
      try {
        body = text ? (JSON.parse(text) as Record<string, unknown>) : null;
      } catch {
        // Not valid JSON
      }
      if (!res.ok) throw new Error((body?.error as string) || `Couldn't load overview (status ${res.status}).`);
      if (body) {
        setData(body as unknown as Overview);
      }
      setLoadState("ready");
    } catch (err: unknown) {
      console.warn("Overview error:", err);
      setData(null);
      setError(err instanceof Error ? err.message : "Couldn't load live overview metrics.");
      setLoadState("error");
    }
  }, [user]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      await Promise.resolve();
      if (!cancelled) await fetchOverview();
    })();
    return () => {
      cancelled = true;
    };
  }, [fetchOverview]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      await Promise.resolve();
      if (!cancelled) await fetchDueDeliveries();
    })();
    return () => {
      cancelled = true;
    };
  }, [fetchDueDeliveries]);

  const closeRelease = () => {
    if (releasing) return;
    setReleaseOpen(false);
    setReleaseError("");
  };

  const submitRelease = async () => {
    if (!user) return;
    setReleasing(true);
    setReleaseError("");
    try {
      const token = await user.getIdToken();
      const res = await fetch("/api/admin/orders/release-due", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || "Couldn't release due deliveries.");
      const result = body as ReleaseResult;
      setReleaseOpen(false);
      setToast(
        [
          `Released ${result.released}`,
          result.skipped ? `skipped ${result.skipped}` : null,
          result.errors.length ? `${result.errors.length} failed` : null,
          result.remaining ? `${result.remaining} still due — run again` : null,
        ]
          .filter(Boolean)
          .join(" · ")
      );
      await Promise.all([fetchDueDeliveries(), fetchOverview()]);
    } catch (err: unknown) {
      setReleaseError(err instanceof Error ? err.message : "Couldn't release due deliveries.");
    } finally {
      setReleasing(false);
    }
  };

  const dueCount = dueDeliveries?.due ?? 0;

  const [pendingRankRewards, setPendingRankRewards] = useState<number | null>(null);
  useEffect(() => {
    if (!user || !isSuperadmin) return;
    let cancelled = false;
    void (async () => {
      try {
        const token = await user.getIdToken();
        const res = await fetch("/api/admin/rank-rewards?status=pending&limit=1", {
          headers: { Authorization: `Bearer ${token}` },
        });
        const body = await res.json();
        if (!cancelled && res.ok && typeof body.counts?.pending === "number") {
          setPendingRankRewards(body.counts.pending);
        }
      } catch {
        // Ignored
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [user, isSuperadmin]);

  const displayDispatch = data ? data.ordersAwaitingDispatch.toLocaleString("en-IN") : loadState === "error" ? "—" : "…";
  const displayInTransit = data ? data.ordersInTransit.toLocaleString("en-IN") : loadState === "error" ? "—" : "…";
  const displayClients = data ? data.activeClients.toLocaleString("en-IN") : loadState === "error" ? "—" : "…";
  const displayProducts = data ? data.products.total.toLocaleString("en-IN") : loadState === "error" ? "—" : "…";
  const pendingRewardsCount = pendingRankRewards;
  const poolNotRunYear = data?.config?.poolNotRunYear ?? null;
  const pendingInvitesCount = data ? data.pendingInvites : null;
  const suspendedUsersCount = data ? data.suspendedUsers : null;
  const attentionCount =
    (pendingRewardsCount ?? 0) +
    (poolNotRunYear ? 1 : 0) +
    (pendingInvitesCount ?? 0) +
    (suspendedUsersCount ?? 0);

  const healthChecks = [
    { label: "Database Connected", ok: Boolean(data) && !error },
    { label: "Commission Rules Valid", ok: Boolean(data?.config?.commissionValid) },
    { label: `Rank Tiers (${data?.config?.rankSteps ?? 0})`, ok: (data?.config?.rankSteps ?? 0) > 0 },
    { label: "Admin Pool Current", ok: Boolean(data) && !poolNotRunYear },
  ];
  const healthPct = data ? Math.round((healthChecks.filter((c) => c.ok).length / healthChecks.length) * 100) : 0;

  return (
    <div className="flex flex-col gap-6">
      {/* Branded Hero Header echoing the Swaraj homepage */}
      <AdminHeroBanner
        showLogoMark
        showBubbles={false}
        bgImage="/hero-bg.jpg"
        bgPosition="object-[72%_20%]"
        bgFrameClass="w-[62%] sm:w-[50%] md:w-[46%] lg:w-[44%]"
        eyebrow="Innovative Agri Solutions"
        title="Smart Dashboard for"
        accentWord="Swaraj"
        description={t("Manage orders, clients, products, reports, and payouts from one bright workspace.")}
        actions={
          <>
            {attentionCount > 0 && (
              <span className="inline-flex items-center gap-2 h-10 px-4 rounded-full bg-amber-50 border border-amber-300 text-amber-800 text-xs font-bold shadow-sm">
                <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse" />
                {attentionCount} {attentionCount === 1 ? "item" : "items"} pending
              </span>
            )}
            <Link
              href="/admin/products"
              className="inline-flex items-center justify-center gap-2 h-11 px-6 rounded-full bg-[#12682c] text-white text-sm font-bold shadow-lg shadow-emerald-950/20 hover:bg-[#0d5022] hover:-translate-y-0.5 transition-all no-underline"
            >
              <span>{t("Manage Products")}</span>
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M5 12h14" />
                <path d="m12 5 7 7-7 7" />
              </svg>
            </Link>
          </>
        }
      />

      {/* Offline / error notice */}
      {error && !dismissError && (
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-xl bg-gold-soft border border-warning/30 text-text text-xs">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <span className="w-2 h-2 rounded-full bg-warning shrink-0" />
            <span className="font-medium">{userFriendlyError}</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => fetchOverview()}
              className="h-7 px-3 rounded-md bg-surface border border-border text-text font-medium hover:bg-surface-muted transition-colors cursor-pointer text-xs"
            >
              Retry
            </button>
            <button
              type="button"
              onClick={() => setDismissError(true)}
              aria-label="Dismiss banner"
              className="p-1 rounded-md text-text-secondary hover:text-text hover:bg-surface cursor-pointer transition-colors"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <line x1="18" y1="6" x2="6" y2="19" />
                <line x1="6" y1="6" x2="18" y2="19" />
              </svg>
            </button>
          </div>
        </div>
      )}

      {/* Due deliveries banner */}
      {dueDeliveries && dueCount > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-xl bg-gold-soft border border-warning/30 text-xs text-text">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-warning shrink-0" />
            <span className="font-semibold">
              {dueCount} {dueCount === 1 ? "delivery" : "deliveries"} due for auto-confirm
            </span>
            <span className="text-text-secondary hidden sm:inline">
              · shipped {dueDeliveries.autoConfirmDays}+ days ago without buyer confirmation
            </span>
          </div>
          <Button size="sm" variant="primary" onClick={() => setReleaseOpen(true)}>
            Release now
          </Button>
        </div>
      )}

      {/* Row 1: 4 Clean Horizontal Stat Cards (Approved Products Standard) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Link
          href="/admin/orders?status=paid&deliveryStatus=pending"
          className="flex items-center gap-3.5 rounded-2xl border border-border bg-surface px-5 py-4 shadow-[0_4px_18px_-10px_rgba(18,104,44,0.12)] no-underline transition-all hover:border-primary/35 hover:shadow-[0_8px_22px_-12px_rgba(18,104,44,0.18)] group"
        >
          <span className="w-11 h-11 rounded-full bg-primary-soft text-primary flex items-center justify-center shrink-0">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
              <circle cx="9" cy="7" r="4" />
              <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
              <path d="M16 3.13a4 4 0 0 1 0 7.75" />
            </svg>
          </span>
          <div className="min-w-0 flex-1">
            <div className="text-2xl font-extrabold font-display text-text tabular-nums leading-tight">{displayDispatch}</div>
            <div className="text-xs font-medium text-text-secondary mt-0.5 truncate">Awaiting Dispatch</div>
          </div>
          <span className="text-primary/60 text-sm font-bold group-hover:text-primary group-hover:translate-x-0.5 transition-all">→</span>
        </Link>

        <Link
          href="/admin/orders?status=paid&deliveryStatus=shipped"
          className="flex items-center gap-3.5 rounded-2xl border border-border bg-surface px-5 py-4 shadow-[0_4px_18px_-10px_rgba(18,104,44,0.12)] no-underline transition-all hover:border-sky-300/60 hover:shadow-[0_8px_22px_-12px_rgba(2,132,199,0.18)] group"
        >
          <span className="w-11 h-11 rounded-full bg-sky-50 dark:bg-sky-900/40 text-sky-700 dark:text-sky-300 flex items-center justify-center shrink-0">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <rect x="1" y="3" width="15" height="13" rx="2" />
              <polygon points="16 8 20 8 23 11 23 16 16 16 8" />
              <circle cx="5.5" cy="18.5" r="2.5" />
              <circle cx="18.5" cy="18.5" r="2.5" />
            </svg>
          </span>
          <div className="min-w-0 flex-1">
            <div className="text-2xl font-extrabold font-display text-text tabular-nums leading-tight">{displayInTransit}</div>
            <div className="text-xs font-medium text-text-secondary mt-0.5 truncate">In Transit</div>
          </div>
          <span className="text-sky-600/60 text-sm font-bold group-hover:text-sky-600 group-hover:translate-x-0.5 transition-all">→</span>
        </Link>

        <Link
          href="/admin/users"
          className="flex items-center gap-3.5 rounded-2xl border border-border bg-surface px-5 py-4 shadow-[0_4px_18px_-10px_rgba(18,104,44,0.12)] no-underline transition-all hover:border-primary/35 hover:shadow-[0_8px_22px_-12px_rgba(18,104,44,0.18)] group"
        >
          <span className="w-11 h-11 rounded-full bg-primary-soft text-primary flex items-center justify-center shrink-0">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
              <circle cx="9" cy="7" r="4" />
              <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
              <path d="M16 3.13a4 4 0 0 1 0 7.75" />
            </svg>
          </span>
          <div className="min-w-0 flex-1">
            <div className="text-2xl font-extrabold font-display text-text tabular-nums leading-tight">{displayClients}</div>
            <div className="text-xs font-medium text-text-secondary mt-0.5 truncate">Active Clients</div>
          </div>
          <span className="text-primary/60 text-sm font-bold group-hover:text-primary group-hover:translate-x-0.5 transition-all">→</span>
        </Link>

        <Link
          href="/admin/products"
          className="flex items-center gap-3.5 rounded-2xl border border-border bg-surface px-5 py-4 shadow-[0_4px_18px_-10px_rgba(18,104,44,0.12)] no-underline transition-all hover:border-amber-300/60 hover:shadow-[0_8px_22px_-12px_rgba(217,119,6,0.18)] group"
        >
          <span className="w-11 h-11 rounded-full bg-gold-soft text-gold flex items-center justify-center shrink-0">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z" />
              <path d="m3.3 7 8.7 5 8.7-5" />
              <path d="M12 22V12" />
            </svg>
          </span>
          <div className="min-w-0 flex-1">
            <div className="text-2xl font-extrabold font-display text-text tabular-nums leading-tight">{displayProducts}</div>
            <div className="text-xs font-medium text-text-secondary mt-0.5 truncate">Products</div>
          </div>
          <span className="text-gold/60 text-sm font-bold group-hover:text-gold group-hover:translate-x-0.5 transition-all">→</span>
        </Link>
      </div>

      {/* Row 2: Needs Attention (with high-res sprout photo card) + Configuration Health */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* Needs Attention Card */}
        <section className="lg:col-span-7 sw-brand-card flex flex-col overflow-hidden">
          <div className="flex items-center justify-between px-5 py-4 border-b border-border bg-gradient-to-r from-[#eef8ff] via-[#f6fcf8] to-[#e6f6ea] dark:from-surface-muted dark:via-surface-muted dark:to-surface-muted">
            <div className="flex items-center gap-2.5">
              <span className="w-8 h-8 rounded-full bg-[#12682c] text-white flex items-center justify-center shrink-0 shadow-xs">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
                  <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
                </svg>
              </span>
              <h2 className="m-0 text-sm font-extrabold text-text">{t("Needs Attention")}</h2>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-surface border border-emerald-200 dark:border-emerald-500/30 text-[#146c2e] dark:text-emerald-400 text-[11px] font-bold">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                Live
              </span>
            </div>
            <Link href="/admin/orders" className="text-xs font-bold text-[#146c2e] dark:text-emerald-400 hover:underline no-underline">
              View orders →
            </Link>
          </div>

          <div className="flex flex-col sm:flex-row flex-1">
            {/* Framed high-res Swaraj photography side panel — bright sunlit look */}
            <div className="hidden sm:block relative w-44 shrink-0 overflow-hidden border-r border-border">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/pillar-sprout.jpg"
                alt=""
                aria-hidden="true"
                className="h-full w-full object-cover object-right scale-105"
              />
              <div
                aria-hidden="true"
                className="absolute inset-0 bg-gradient-to-t from-white/95 via-white/30 to-transparent dark:from-surface/95 dark:via-surface/45 dark:to-transparent flex flex-col justify-end p-4"
              >
                <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#146c2e] dark:text-emerald-400">Daily Pulse</span>
                <span className="text-3xl font-black text-text tabular-nums leading-tight mt-0.5">{attentionCount}</span>
                <span className="text-xs text-text-secondary font-semibold">Open tasks</span>
              </div>
            </div>

            <div className="divide-y divide-border flex-1">
            <Link
              href="/admin/rank-rewards"
              className="flex items-center justify-between gap-3 px-5 py-3.5 hover:bg-surface-muted/60 transition-colors no-underline"
            >
              <div className="flex items-center gap-3 min-w-0">
                <span className="w-8 h-8 rounded-lg bg-gold-soft text-gold flex items-center justify-center shrink-0">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
                  </svg>
                </span>
                <span className="text-sm font-medium text-text truncate">
                  {pendingRewardsCount === null
                    ? "Checking rank rewards…"
                    : `${pendingRewardsCount} rank ${pendingRewardsCount === 1 ? "reward" : "rewards"} waiting for approval`}
                </span>
              </div>
              <span className={`shrink-0 px-2.5 py-0.5 rounded-md text-xs font-medium whitespace-nowrap ${pendingRewardsCount && pendingRewardsCount > 0 ? "bg-gold-soft text-gold" : "bg-surface-muted text-text-secondary"}`}>
                {pendingRewardsCount && pendingRewardsCount > 0 ? "Pending" : pendingRewardsCount === 0 ? "Clear" : "…"}
              </span>
            </Link>

            <Link
              href="/admin/admin-pool"
              className="flex items-center justify-between gap-3 px-5 py-3.5 hover:bg-surface-muted/60 transition-colors no-underline"
            >
              <div className="flex items-center gap-3 min-w-0">
                <span className="w-8 h-8 rounded-lg bg-primary-soft text-primary flex items-center justify-center shrink-0">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <rect x="3" y="4" width="18" height="18" rx="2" ry="2" />
                    <line x1="16" y1="2" x2="16" y2="6" />
                    <line x1="8" y1="2" x2="8" y2="6" />
                    <line x1="3" y1="10" x2="21" y2="10" />
                  </svg>
                </span>
                <span className="text-sm font-medium text-text truncate">
                  {poolNotRunYear ? `${fyLabel(poolNotRunYear)} Admin pool not yet run` : data ? "Admin pool up to date" : "Checking admin pool…"}
                </span>
              </div>
              <span className={`shrink-0 px-2.5 py-0.5 rounded-md text-xs font-medium whitespace-nowrap ${poolNotRunYear ? "bg-gold-soft text-gold" : "bg-primary-soft text-primary"}`}>
                {poolNotRunYear ? "Action required" : data ? "Clear" : "…"}
              </span>
            </Link>

            <Link
              href="/admin/invites"
              className="flex items-center justify-between gap-3 px-5 py-3.5 hover:bg-surface-muted/60 transition-colors no-underline"
            >
              <div className="flex items-center gap-3 min-w-0">
                <span className="w-8 h-8 rounded-lg bg-surface-muted text-text flex items-center justify-center shrink-0">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <rect x="2" y="4" width="20" height="16" rx="2" />
                    <path d="m2 7 10 6 10-6" />
                  </svg>
                </span>
                <span className="text-sm font-medium text-text truncate">
                  {pendingInvitesCount === null
                    ? "Checking pending invites…"
                    : `${pendingInvitesCount} pending ${pendingInvitesCount === 1 ? "invite" : "invites"}`}
                </span>
              </div>
              <span className={`shrink-0 px-2.5 py-0.5 rounded-md text-xs font-medium whitespace-nowrap ${pendingInvitesCount && pendingInvitesCount > 0 ? "bg-surface-muted text-text" : "bg-primary-soft text-primary"}`}>
                {pendingInvitesCount && pendingInvitesCount > 0 ? "Pending" : pendingInvitesCount === 0 ? "Clear" : "…"}
              </span>
            </Link>

            <Link
              href="/admin/users"
              className="flex items-center justify-between gap-3 px-5 py-3.5 hover:bg-surface-muted/60 transition-colors no-underline"
            >
              <div className="flex items-center gap-3 min-w-0">
                <span className="w-8 h-8 rounded-lg bg-[color-mix(in_oklab,var(--danger)_10%,transparent)] text-danger flex items-center justify-center shrink-0">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2" />
                    <circle cx="12" cy="7" r="4" />
                  </svg>
                </span>
                <span className="text-sm font-medium text-text truncate">
                  {suspendedUsersCount === null
                    ? "Checking suspended accounts…"
                    : `${suspendedUsersCount} suspended ${suspendedUsersCount === 1 ? "account" : "accounts"}`}
                </span>
              </div>
              <span className={`shrink-0 px-2.5 py-0.5 rounded-md text-xs font-medium whitespace-nowrap ${suspendedUsersCount && suspendedUsersCount > 0 ? "bg-[color-mix(in_oklab,var(--danger)_12%,transparent)] text-danger" : "bg-primary-soft text-primary"}`}>
                {suspendedUsersCount && suspendedUsersCount > 0 ? "Review" : suspendedUsersCount === 0 ? "Clear" : "…"}
              </span>
            </Link>
            </div>
          </div>
        </section>

        {/* Configuration Health Card */}
        <section className="lg:col-span-5 sw-brand-card flex flex-col overflow-hidden">
          <div className="flex items-center justify-between px-5 py-4 border-b border-border bg-gradient-to-r from-[#eef8ff] via-[#f6fcf8] to-[#e6f6ea] dark:from-surface-muted dark:via-surface-muted dark:to-surface-muted">
            <h2 className="m-0 text-sm font-extrabold text-text">Configuration Health</h2>
            <span className={`px-3 py-0.5 rounded-full text-[11px] font-bold border ${healthPct === 100 ? "bg-surface border-emerald-200 dark:border-emerald-500/30 text-[#146c2e] dark:text-emerald-400" : "bg-amber-50 dark:bg-amber-500/15 border-amber-200 dark:border-amber-500/30 text-amber-700 dark:text-amber-300"}`}>
              {healthPct === 100 ? "Healthy" : data ? "Review" : loadState === "error" ? "Unavailable" : "Checking…"}
            </span>
          </div>

          <div className="p-5 flex-1 flex flex-col sm:flex-row items-center gap-6">
            <div className="relative w-32 h-32 shrink-0 flex items-center justify-center">
              <svg className="w-full h-full -rotate-90" viewBox="0 0 100 100">
                <defs>
                  <linearGradient id="sw-health-ring" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor="#16a34a" />
                    <stop offset="100%" stopColor="#84cc16" />
                  </linearGradient>
                </defs>
                <circle cx="50" cy="50" r="40" fill="none" stroke="var(--surface-muted)" strokeWidth="9" />
                <circle
                  cx="50"
                  cy="50"
                  r="40"
                  fill="none"
                  stroke="url(#sw-health-ring)"
                  strokeWidth="9"
                  strokeDasharray={2 * Math.PI * 40}
                  strokeDashoffset={2 * Math.PI * 40 * (1 - healthPct / 100)}
                  strokeLinecap="round"
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                <span className="text-2xl font-extrabold text-text tabular-nums leading-none">
                  {data ? `${healthPct}%` : "—"}
                </span>
                <span className="text-[10px] font-bold text-primary uppercase tracking-wider mt-1">
                  Health
                </span>
              </div>
            </div>

            <div className="flex-1 w-full flex flex-col gap-2">
              {healthChecks.map((item) => (
                <div
                  key={item.label}
                  className={`flex items-center justify-between gap-2.5 px-3 py-2 rounded-xl border ${
                    item.ok
                      ? "bg-primary-soft/45 border-emerald-200/70 dark:border-border"
                      : "bg-gold-soft/60 border-amber-200/80 dark:border-border"
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className={`inline-flex items-center justify-center w-5 h-5 rounded-full shrink-0 ${item.ok ? "bg-[#12682c] text-white" : "bg-amber-500 text-white"}`}>
                      {item.ok ? (
                        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round">
                          <polyline points="20 6 9 17 4 12" />
                        </svg>
                      ) : (
                        <span className="text-[10px] font-bold leading-none">!</span>
                      )}
                    </span>
                    <span className="text-xs font-bold text-text truncate">{item.label}</span>
                  </div>
                  <span className={`text-[10px] font-bold uppercase tracking-wider shrink-0 ${item.ok ? "text-primary" : "text-amber-700 dark:text-amber-400"}`}>
                    {item.ok ? "OK" : "Check"}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </section>
      </div>

      {/* Row 3: Quick Actions */}
      <section className="sw-brand-card overflow-hidden">
        <div className="px-5 py-3.5 border-b border-border bg-gradient-to-r from-[#eef8ff] via-[#f6fcf8] to-[#e6f6ea] dark:from-surface-muted dark:via-surface-muted dark:to-surface-muted flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="w-7 h-7 rounded-full bg-[#12682c] text-white flex items-center justify-center shadow-xs">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z" />
              </svg>
            </span>
            <h2 className="m-0 text-sm font-extrabold text-text">Quick Actions</h2>
          </div>
          <span className="text-xs text-slate-600 dark:text-text-secondary font-semibold">Common admin workflows</span>
        </div>
        <div className="p-4 grid grid-cols-2 lg:grid-cols-4 gap-3.5">
          {[
            {
              href: "/admin/products",
              title: "Add Product",
              desc: "Manage catalogue & pricing",
              iconBg: "bg-primary-soft text-primary",
              icon: (
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z" />
                  <path d="m3.3 7 8.7 5 8.7-5" />
                  <path d="M12 22V12" />
                </svg>
              ),
            },
            {
              href: "/admin/orders",
              title: "Manage Orders",
              desc: "Dispatch, track & refund",
              iconBg: "bg-sky-50 dark:bg-sky-900/40 text-sky-700 dark:text-sky-300",
              icon: (
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="9" cy="21" r="1" />
                  <circle cx="20" cy="21" r="1" />
                  <path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6" />
                </svg>
              ),
            },
            {
              href: "/admin/reports",
              title: "View Reports",
              desc: "Sales & network analytics",
              iconBg: "bg-surface-muted text-text-secondary",
              icon: (
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="18" y1="20" x2="18" y2="10" />
                  <line x1="12" y1="20" x2="12" y2="4" />
                  <line x1="6" y1="20" x2="6" y2="14" />
                </svg>
              ),
            },
            {
              href: "/admin/commission",
              title: "Admin Settings",
              desc: "Commissions & rules",
              iconBg: "bg-gold-soft text-gold",
              icon: (
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="3" />
                  <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z" />
                </svg>
              ),
            },
          ].map((action) => (
            <Link
              key={action.href}
              href={action.href}
              className="flex items-center gap-3.5 p-4 rounded-2xl border border-border bg-surface hover:border-primary/35 hover:shadow-[0_6px_18px_-10px_rgba(18,104,44,0.16)] transition-all no-underline group"
            >
              <span className={`w-11 h-11 rounded-full flex items-center justify-center shrink-0 transition-transform group-hover:scale-105 ${action.iconBg}`}>
                {action.icon}
              </span>
              <div className="min-w-0">
                <div className="text-sm font-bold text-text">{action.title}</div>
                <div className="text-xs text-text-secondary mt-0.5 truncate">{action.desc}</div>
              </div>
            </Link>
          ))}
        </div>
      </section>

      {/* Auto-Confirm Deliveries Modal Dialog */}
      <Modal
        isOpen={releaseOpen}
        onClose={closeRelease}
        dismissible={!releasing}
        title="Release due deliveries?"
        description={
          dueDeliveries
            ? `${dueCount} shipped ${dueCount === 1 ? "order has" : "orders have"} waited ${dueDeliveries.autoConfirmDays}+ ${dueDeliveries.autoConfirmDays === 1 ? "day" : "days"} without the buyer confirming. Releasing marks ${dueCount === 1 ? "it" : "them"} delivered, which releases the commission for each seller's sponsor chain and counts each buyer as an active member of their team. This cannot be undone.${dueDeliveries.dueViaFallback ? ` ${dueDeliveries.dueViaFallback} shipped before M5.2 and ${dueDeliveries.dueViaFallback === 1 ? "is" : "are"} dated by ${dueDeliveries.dueViaFallback === 1 ? "its" : "their"} last update.` : ""}`
            : undefined
        }
        actions={
          <>
            <Button variant="ghost" onClick={closeRelease} disabled={releasing}>
              Cancel
            </Button>
            <Button variant="primary" onClick={submitRelease} loading={releasing}>
              Release now
            </Button>
          </>
        }
      >
        {releaseError && (
          <p role="alert" className="m-0 mt-3 text-body text-danger">
            {releaseError}
          </p>
        )}
      </Modal>

      {toast && <Toast isOpen title={toast} onClose={() => setToast(null)} />}
    </div>
  );
}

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
import { AdminUserMenu } from "@/components/layout/AdminUserMenu";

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
  const [searchQuery, setSearchQuery] = useState("");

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
    <div className="relative w-full min-h-screen bg-[#F8F7E9] pb-10 overflow-hidden select-none font-sans text-[#19241d]">
      <style jsx global>{`
        @keyframes floatLeaf {
          0%, 100% { transform: translateY(0px) rotate(0deg); }
          50% { transform: translateY(-7px) rotate(5deg); }
        }
        @keyframes floatLeafSlow {
          0%, 100% { transform: translateY(0px) rotate(0deg); }
          50% { transform: translateY(-4px) rotate(-6deg); }
        }
        @keyframes pulseGlow {
          0%, 100% { transform: scale(1); opacity: 1; }
          50% { transform: scale(1.2); opacity: 0.6; }
        }
      `}</style>

      {/* Top Photographic Hero Panorama Background (Matching Image 1 & 2) */}
      <div className="sw-overview-hero-bg">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/images/overview-hero-clean-bg.jpg"
          alt="Agriculture farmland panorama"
          className="w-full h-full object-cover object-right"
        />
        {/* Natural soft gradient blend at the bottom */}
        <div className="sw-overview-hero-fade" />
      </div>

      <div className="relative z-10 px-4 sm:px-8 pt-2.5 pb-6 flex-1 flex flex-col gap-4 sm:gap-6">
        {/* ── TOP HEADER (Search, Cart, Bell, Super Admin) ── */}
        <header className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-2.5 sm:gap-4 py-1 relative z-40">
          {/* Search pill */}
          <div className="sw-overview-search-pill order-2 sm:order-1 max-w-full sm:max-w-sm">
            <svg
              width="15"
              height="15"
              viewBox="0 0 24 24"
              fill="none"
              stroke="#2e593e"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="shrink-0"
              aria-hidden="true"
            >
              <circle cx="11" cy="11" r="8" />
              <path d="m21 21-4.35-4.35" />
            </svg>
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t("Search category, orders...")}
              className="w-full bg-transparent border-none outline-none text-xs text-[#19241d] font-medium placeholder:text-[#586b60]/75"
            />
          </div>

          {/* Right Controls: Cart (2), Notification Bell (2), Super Admin Profile (Matching Image 1) */}
          <div className="flex items-center gap-2 sm:gap-3 ml-auto order-1 sm:order-2">
            {/* Cart Icon Button with Red Badge 2 */}
            <Link
              href="/admin/orders"
              aria-label="Orders cart"
              className="relative sw-overview-icon-btn no-underline"
            >
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <circle cx="9" cy="21" r="1" />
                <circle cx="20" cy="21" r="1" />
                <path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6" />
              </svg>
              {data && data.ordersAwaitingDispatch > 0 && (
                <span className="sw-badge-red">{data.ordersAwaitingDispatch}</span>
              )}
            </Link>

            {/* Notification Bell Button */}
            <div
              title="Notifications"
              className="relative sw-overview-icon-btn cursor-pointer sw-animate-bell"
            >
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
                <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
              </svg>
              {attentionCount > 0 && <span className="sw-badge-red">{attentionCount}</span>}
            </div>

            {/* Super Admin Profile Pill */}
            <AdminUserMenu variant="overview" />
          </div>
        </header>

        {/* Offline / Preview notice with retry and dismiss */}
        {error && !dismissError && (
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 mb-4 rounded-2xl bg-amber-500/10 border border-amber-500/25 text-amber-950 text-xs backdrop-blur-sm">
            <div className="flex items-center gap-2 min-w-0 flex-1">
              <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0" />
              <span className="font-medium">{userFriendlyError}</span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => fetchOverview()}
                className="px-3 py-1 rounded-full bg-amber-600/15 hover:bg-amber-600/25 text-amber-950 font-bold transition-colors cursor-pointer text-xs"
              >
                Retry Live
              </button>
              <button
                type="button"
                onClick={() => setDismissError(true)}
                aria-label="Dismiss banner"
                className="p-1 rounded-full text-amber-800 hover:text-amber-950 hover:bg-amber-500/20 cursor-pointer transition-colors"
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="18" y1="6" x2="6" y2="19" />
                  <line x1="6" y1="6" x2="18" y2="19" />
                </svg>
              </button>
            </div>
          </div>
        )}

        {/* ── HERO BANNER: Overview Title + Manage Products Button ── */}
        <div className="flex flex-wrap items-center justify-between gap-3 sm:gap-4 min-h-20 mt-1 mb-4 sm:mb-8">
          {/* Overview Heading */}
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 shrink-0 filter drop-shadow-sm hover:scale-105 transition-transform">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/images/overview-sprout-3d.png"
                alt="Overview sprout"
                className="w-full h-full object-contain"
              />
            </div>
            <div>
              <h1 className="m-0 text-3xl font-black text-[#0f3d20] tracking-tight leading-none font-display">
                {t("Overview")}
              </h1>
              <p className="m-0 mt-1 text-xs md:text-sm font-medium text-[#466952]">
                {t("What needs attention today.")}
              </p>
            </div>
          </div>

          {/* Animated floating leaves in center sky */}
          <div className="hidden lg:flex items-center gap-6 pointer-events-none select-none opacity-80 pl-16">
            <span
              className="inline-block text-xl filter drop-shadow-sm sw-animate-leaf1"
            >
              🍃
            </span>
            <span
              className="inline-block text-base filter drop-shadow-sm -mt-3 sw-animate-leaf2"
            >
              🌱
            </span>
          </div>

          {/* Manage Products Button */}
          <Link
            href="/admin/products"
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-gradient-to-r from-[#38b000] to-[#1a7431] text-primary-fg text-xs font-bold shadow-md shadow-emerald-950/25 hover:brightness-110 hover:shadow-lg active:scale-95 transition-all no-underline"
          >
            <svg
              width="15"
              height="15"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <circle cx="12" cy="12" r="3" />
              <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z" />
            </svg>
            <span>{t("Manage Products")}</span>
          </Link>
        </div>

        {/* Due deliveries auto-confirm banner if any */}
        {dueDeliveries && dueCount > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 mb-2 rounded-2xl bg-amber-50/90 border border-amber-200/80 shadow-xs text-xs text-amber-900">
            <div className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-amber-500 animate-ping" />
              <span className="font-semibold">
                {dueCount} {dueCount === 1 ? "delivery" : "deliveries"} due for auto-confirm
              </span>
              <span className="text-amber-700/80 hidden sm:inline">
                · shipped {dueDeliveries.autoConfirmDays}+ days ago without buyer confirmation
              </span>
            </div>
            <Button
              size="sm"
              variant="primary"
              className="h-7 text-xs bg-amber-600 hover:bg-amber-700 text-primary-fg"
              onClick={() => setReleaseOpen(true)}
            >
              Release now
            </Button>
          </div>
        )}

        {/* ── ROW 1: "Needs Attention" Card + 4 KPI Cards Grid ── */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-center">
          {/* Needs Attention Card (Span 5 on xl) */}
          <div className="lg:col-span-6 sw-overview-card p-3 sm:p-3.5 flex flex-col justify-between relative overflow-hidden">
            {/* Header */}
            <div className="flex items-center justify-between pb-2 border-b border-emerald-950/5">
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-[#dcfce7] text-[#16a34a]">
                  <svg
                    width="13"
                    height="13"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
                    <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
                  </svg>
                </span>
                <span className="font-bold text-[#143d22] text-xs sm:text-sm">{t("Needs Attention")}</span>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#dcfce7] text-[#15803d] text-meta font-bold">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#16a34a] sw-animate-live-dot" />
                  Live
                </span>
              </div>
              <Link
                href="/admin/orders"
                className="text-micro font-bold text-[#16a34a] hover:text-[#0f6029] flex items-center gap-1 no-underline transition-colors"
              >
                View All →
              </Link>
            </div>

            {/* Content: Seedling Dome on Left + 4 Notification Rows on Right */}
            <div className="flex flex-col sm:flex-row items-center gap-3 pt-2">
              {/* Exact Seedling Dome from Mockup (Transparent Circular Alpha) */}
              <div className="shrink-0 w-14 h-14 sm:w-16 sm:h-16 relative flex items-center justify-center sw-animate-seedling cursor-pointer hover:scale-105 transition-transform">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="/images/seedling-dome-transparent.png"
                  alt="Sprout seedling terrarium"
                  className="w-full h-full object-contain drop-shadow-md"
                />
              </div>

              {/* 4 List Items */}
              <div className="flex-1 min-w-0 flex flex-col justify-between gap-1 w-full">
                {/* Item 1: Rank reward waiting for approval */}
                <Link
                  href="/admin/rank-rewards"
                  className="flex items-center justify-between gap-2 py-1 px-1.5 rounded-lg hover:bg-emerald-50/50 transition-colors no-underline group"
                >
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-[#ffedd5] text-[#ea580c] shrink-0">
                      <svg width="10" height="10" viewBox="0 0 24 24" fill="currentColor">
                        <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
                      </svg>
                    </span>
                    <span className="block truncate min-w-0 text-micro sm:text-xs font-semibold text-[#1e2922] group-hover:text-emerald-800">
                      {pendingRewardsCount === null
                        ? "Checking rank rewards…"
                        : `${pendingRewardsCount} rank ${pendingRewardsCount === 1 ? "reward" : "rewards"} waiting for approval`}
                    </span>
                  </div>
                  <span className="shrink-0 px-2 py-0.5 rounded-full bg-[#ffedd5] text-[#c2410c] text-micro font-bold whitespace-nowrap ml-2">
                    {pendingRewardsCount && pendingRewardsCount > 0 ? "Pending" : pendingRewardsCount === 0 ? "Clear" : "…"}
                  </span>
                </Link>

                {/* Item 2: Special admin pool */}
                <Link
                  href="/admin/admin-pool"
                  className="flex items-center justify-between gap-2 py-1 px-1.5 rounded-lg hover:bg-emerald-50/50 transition-colors no-underline group"
                >
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    <span className="inline-flex items-center justify-center w-5 h-5 rounded-lg bg-[#dcfce7] text-[#16a34a] shrink-0">
                      <svg
                        width="10"
                        height="10"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <rect x="3" y="4" width="18" height="18" rx="2" ry="2" />
                        <line x1="16" y1="2" x2="16" y2="6" />
                        <line x1="8" y1="2" x2="8" y2="6" />
                        <line x1="3" y1="10" x2="21" y2="10" />
                      </svg>
                    </span>
                    <span className="block truncate min-w-0 text-micro sm:text-xs font-semibold text-[#1e2922] group-hover:text-emerald-800">
                      {poolNotRunYear ? `${fyLabel(poolNotRunYear)} Admin pool` : data ? "Admin pool up to date" : "Checking admin pool…"}
                    </span>
                  </div>
                  <span className="shrink-0 px-2 py-0.5 rounded-full bg-[#fed7aa] text-[#9a3412] text-micro font-bold whitespace-nowrap ml-2">
                    {poolNotRunYear ? "Action Required" : data ? "Clear" : "…"}
                  </span>
                </Link>

                {/* Item 3: Pending invites */}
                <Link
                  href="/admin/invites"
                  className="flex items-center justify-between gap-2 py-1 px-1.5 rounded-lg hover:bg-emerald-50/50 transition-colors no-underline group"
                >
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-[#dbeafe] text-[#2563eb] shrink-0">
                      <svg
                        width="10"
                        height="10"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <rect x="2" y="4" width="20" height="16" rx="2" />
                        <path d="m2 7 10 6 10-6" />
                      </svg>
                    </span>
                    <span className="block truncate min-w-0 text-micro sm:text-xs font-semibold text-[#1e2922] group-hover:text-emerald-800">
                      {pendingInvitesCount === null
                        ? "Checking pending invites…"
                        : `${pendingInvitesCount} pending ${pendingInvitesCount === 1 ? "invite" : "invites"}`}
                    </span>
                  </div>
                  <span className="shrink-0 px-2 py-0.5 rounded-full bg-[#dbeafe] text-[#1d4ed8] text-micro font-bold whitespace-nowrap ml-2">
                    {pendingInvitesCount && pendingInvitesCount > 0 ? "Pending" : pendingInvitesCount === 0 ? "Clear" : "…"}
                  </span>
                </Link>

                {/* Item 4: Suspended account */}
                <Link
                  href="/admin/users"
                  className="flex items-center justify-between gap-2 py-1 px-1.5 rounded-lg hover:bg-emerald-50/50 transition-colors no-underline group"
                >
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-[#ffe4e6] text-[#e11d48] shrink-0">
                      <svg
                        width="10"
                        height="10"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2" />
                        <circle cx="12" cy="7" r="4" />
                      </svg>
                    </span>
                    <span className="block truncate min-w-0 text-micro sm:text-xs font-semibold text-[#1e2922] group-hover:text-emerald-800">
                      {suspendedUsersCount === null
                        ? "Checking suspended accounts…"
                        : `${suspendedUsersCount} suspended ${suspendedUsersCount === 1 ? "account" : "accounts"}`}
                    </span>
                  </div>
                  <span className="shrink-0 px-2 py-0.5 rounded-full bg-[#ffe4e6] text-[#be123c] text-micro font-bold whitespace-nowrap ml-2">
                    {suspendedUsersCount && suspendedUsersCount > 0 ? "Review" : suspendedUsersCount === 0 ? "Clear" : "…"}
                  </span>
                </Link>
              </div>
            </div>
          </div>

          {/* 4 Metric / KPI Cards (Span 7 cols) */}
          <div className="lg:col-span-6 grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3 self-center">
            {/* KPI Card 1: Awaiting Dispatch (Mint Theme) */}
            <Link
              href="/admin/orders?status=paid&deliveryStatus=pending"
              className="sw-overview-kpi sw-overview-kpi-green p-2 sm:p-2.5 flex flex-col justify-between items-center text-center no-underline group h-full"
            >
              <div className="w-full flex items-center justify-between">
                <span className="sw-overview-kpi-icon text-[#16a34a]">
                  <svg
                    width="13"
                    height="13"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
                    <circle cx="9" cy="7" r="4" />
                    <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
                    <path d="M16 3.13a4 4 0 0 1 0 7.75" />
                  </svg>
                </span>
                <span className="text-[#16a34a] text-micro font-bold opacity-70 group-hover:opacity-100 group-hover:translate-x-0.5 transition-all">
                  →
                </span>
              </div>
              <div className="flex-1 flex flex-col items-center justify-center my-0.5 w-full">
                <span className="block text-xl sm:text-2xl font-black text-[#143d22] leading-none">
                  {displayDispatch}
                </span>
                <span className="block text-micro font-bold text-[#2a5037] mt-1 tracking-tight min-h-[2rem] flex items-center justify-center text-center leading-tight">
                  Awaiting Dispatch
                </span>
              </div>
              <span className="sw-overview-kpi-badge text-[#16a34a] text-micro self-center z-10">
                {data ? "Paid · Ready" : "…"}
              </span>
              <div className="absolute bottom-0 left-0 w-7 h-6 pointer-events-none select-none opacity-85">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="/images/kpi1-leaves.png"
                  alt=""
                  className="w-full h-full object-contain object-bottom-left"
                />
              </div>
            </Link>

            {/* KPI Card 2: In Transit (Sky Blue Theme) */}
            <Link
              href="/admin/orders?status=paid&deliveryStatus=shipped"
              className="sw-overview-kpi sw-overview-kpi-blue p-2 sm:p-2.5 flex flex-col justify-between items-center text-center no-underline group h-full"
            >
              <div className="w-full flex items-center justify-between">
                <span className="sw-overview-kpi-icon text-[#0284c7]">
                  <svg
                    width="13"
                    height="13"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <rect x="1" y="3" width="15" height="13" rx="2" />
                    <polygon points="16 8 20 8 23 11 23 16 16 16 8" />
                    <circle cx="5.5" cy="18.5" r="2.5" />
                    <circle cx="18.5" cy="18.5" r="2.5" />
                  </svg>
                </span>
                <span className="text-[#0284c7] text-micro font-bold opacity-70 group-hover:opacity-100 group-hover:translate-x-0.5 transition-all">
                  →
                </span>
              </div>
              <div className="flex-1 flex flex-col items-center justify-center my-0.5 w-full">
                <span className="block text-xl sm:text-2xl font-black text-[#153e66] leading-none">
                  {displayInTransit}
                </span>
                <span className="block text-micro font-bold text-[#204972] mt-1 tracking-tight min-h-[2rem] flex items-center justify-center text-center leading-tight">
                  In Transit
                </span>
              </div>
              <span className="sw-overview-kpi-badge text-[#0284c7] text-micro self-center z-10">
                {data ? "Dispatched" : "…"}
              </span>
              <div className="absolute bottom-0 left-0 right-0 h-3.5 pointer-events-none select-none opacity-85">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="/images/kpi2-road.png"
                  alt=""
                  className="w-full h-full object-cover object-bottom"
                />
              </div>
            </Link>

            {/* KPI Card 3: Active Clients (Purple Theme) */}
            <Link
              href="/admin/users"
              className="sw-overview-kpi sw-overview-kpi-purple p-2 sm:p-2.5 flex flex-col justify-between items-center text-center no-underline group h-full"
            >
              <div className="w-full flex items-center justify-between">
                <span className="sw-overview-kpi-icon text-[#9333ea]">
                  <svg
                    width="13"
                    height="13"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M3 18v-6a9 9 0 0 1 18 0v6" />
                    <path d="M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3zM3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3z" />
                  </svg>
                </span>
                <span className="text-[#9333ea] text-micro font-bold opacity-70 group-hover:opacity-100 group-hover:translate-x-0.5 transition-all">
                  →
                </span>
              </div>
              <div className="flex-1 flex flex-col items-center justify-center my-0.5 w-full">
                <span className="block text-xl sm:text-2xl font-black text-[#491f73] leading-none">
                  {displayClients}
                </span>
                <span className="block text-micro font-bold text-[#5c2a8f] mt-1 tracking-tight min-h-[2rem] flex items-center justify-center text-center leading-tight">
                  Active Clients
                </span>
              </div>
              <span className="sw-overview-kpi-badge text-[#9333ea] text-micro self-center z-10">
                {data ? `${data.suspendedUsers} suspended` : "…"}
              </span>
              <div className="absolute bottom-0 left-0 right-0 h-3.5 pointer-events-none select-none opacity-80">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="/images/kpi3-people.png"
                  alt=""
                  className="w-full h-full object-cover object-bottom"
                />
              </div>
            </Link>

            {/* KPI Card 4: Products (Amber Theme) */}
            <Link
              href="/admin/products"
              className="sw-overview-kpi sw-overview-kpi-amber p-2 sm:p-2.5 flex flex-col justify-between items-center text-center no-underline group h-full"
            >
              <div className="w-full flex items-center justify-between">
                <span className="sw-overview-kpi-icon text-[#d97706]">
                  <svg
                    width="13"
                    height="13"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z" />
                    <path d="m3.3 7 8.7 5 8.7-5" />
                    <path d="M12 22V12" />
                  </svg>
                </span>
                <span className="text-[#d97706] text-micro font-bold opacity-70 group-hover:opacity-100 group-hover:translate-x-0.5 transition-all">
                  →
                </span>
              </div>
              <div className="flex-1 flex flex-col items-center justify-center my-0.5 w-full">
                <span className="block text-xl sm:text-2xl font-black text-[#783d09] leading-none">
                  {displayProducts}
                </span>
                <span className="block text-micro font-bold text-[#924d10] mt-1 tracking-tight min-h-[2rem] flex items-center justify-center text-center leading-tight">
                  Products
                </span>
              </div>
              <span className="sw-overview-kpi-badge text-[#d97706] text-micro self-center z-10">
                {data ? `${data.products.active} active` : "…"}
              </span>
              <div className="absolute bottom-0 right-0 w-7 h-8 pointer-events-none select-none opacity-90">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="/images/kpi4-wheat.png"
                  alt=""
                  className="w-full h-full object-contain object-bottom-right"
                />
              </div>
            </Link>
          </div>
        </div>

        {/* ── ROW 2: "Configuration Health" Card + "Quick Actions" Card ── */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
          {/* Configuration Health Card (Span 7 cols) */}
          <div className="lg:col-span-7 sw-overview-card p-5 flex flex-col justify-between relative overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-emerald-950/5">
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center justify-center w-7 h-7 rounded-full bg-[#dcfce7] text-[#16a34a]">
                  <svg
                    width="15"
                    height="15"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <circle cx="12" cy="12" r="3" />
                    <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z" />
                  </svg>
                </span>
                <span className="font-bold text-sm text-[#064B2E] border-b-2 border-[#16A34A] pb-0.5">Configuration Health</span>
              </div>
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#dcfce7] text-[#15803d] text-xs font-bold">
                <svg
                  width="13"
                  height="13"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <polyline points="20 6 9 17 4 12" />
                </svg>
                {healthPct === 100
                  ? "All Systems Running Smoothly"
                  : data
                    ? "Attention Recommended"
                    : loadState === "error"
                      ? "Checks Unavailable"
                      : "Checking Systems…"}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-5 items-center pt-3 relative z-10">
              {/* Circular Progress Gauge */}
              <div className="sm:col-span-5 flex flex-col items-center justify-center">
                <div className="relative w-28 h-28 flex items-center justify-center">
                  <svg className="w-full h-full -rotate-90" viewBox="0 0 100 100">
                    <circle
                      cx="50"
                      cy="50"
                      r="40"
                      fill="none"
                      stroke="#e5f5eb"
                      strokeWidth="8"
                    />
                    <circle
                      cx="50"
                      cy="50"
                      r="40"
                      fill="none"
                      stroke="#22c55e"
                      strokeWidth="8"
                      strokeDasharray={2 * Math.PI * 40}
                      strokeDashoffset={2 * Math.PI * 40 * (1 - healthPct / 100)}
                      strokeLinecap="round"
                      className="sw-drop-shadow-glow"
                    />
                  </svg>
                  <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
                      <path d="M12 21V10" stroke="#16a34a" strokeWidth="2" strokeLinecap="round" />
                      <path d="M12 11C12 7 16 6 20 6C20 10 17 12 12 12Z" fill="#22c55e" />
                      <path d="M12 15C12 12 9 11 5 11C5 15 8 16 12 16Z" fill="#16a34a" />
                    </svg>
                    <span className="text-xl font-black text-[#143d22] leading-none mt-0.5">{data ? `${healthPct}%` : "—"}</span>
                    <span className="text-micro font-bold text-[#456b54] tracking-tight uppercase mt-0.5">
                      System Health
                    </span>
                  </div>
                </div>
              </div>

              {/* Checklist */}
              <div className="sm:col-span-7 flex flex-col gap-2">
                {healthChecks.map((item) => (
                  <div key={item.label} className="flex items-center gap-2">
                    <span
                      className={`inline-flex items-center justify-center w-4.5 h-4.5 rounded-full text-primary-fg shrink-0 shadow-xs ${
                        item.ok ? "bg-[#16a34a]" : "bg-amber-500"
                      }`}
                    >
                      {item.ok ? (
                        <svg
                          width="10"
                          height="10"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="3.2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <polyline points="20 6 9 17 4 12" />
                        </svg>
                      ) : (
                        <span className="text-[10px] font-bold leading-none">!</span>
                      )}
                    </span>
                    <span className="text-xs font-semibold text-[#1e2e24]">{item.label}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* Exact Green Landscape Horizon with Small Tractor (Seamless Integration) */}
            <div className="absolute bottom-0 right-0 w-48 sm:w-56 h-20 pointer-events-none select-none opacity-95">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/images/config-tractor-hill-exact.png"
                alt=""
                className="w-full h-full object-contain object-bottom-right"
              />
            </div>
          </div>

          {/* Quick Actions Card (Span 5 cols) */}
          <div className="lg:col-span-5 sw-overview-card overflow-hidden flex flex-col justify-between relative">
            {/* Razor-Sharp Vector Emerald Header Banner with Natural Tea Leaves */}
            <div className="sw-quick-actions-banner">
              {/* Fluid ambient vector wave shapes */}
              <svg className="sw-quick-actions-waves" viewBox="0 0 600 80" preserveAspectRatio="none" aria-hidden="true">
                <path d="M0,0 L600,0 L600,80 Q450,20 300,50 T0,40 Z" className="sw-quick-actions-wave-1" />
                <path d="M120,80 Q250,10 400,60 T600,20 L600,80 Z" className="sw-quick-actions-wave-2" />
                <path d="M220,80 Q350,25 480,70 T600,50 L600,80 Z" className="sw-quick-actions-wave-3" />
              </svg>

              {/* Glossy Pill with Bolt Icon & Title */}
              <div className="sw-quick-actions-pill">
                <svg className="sw-quick-actions-icon" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z" />
                </svg>
                <div className="sw-quick-actions-title-wrap">
                  <span className="sw-quick-actions-title">Quick Actions</span>
                  <div className="sw-quick-actions-line" />
                </div>
              </div>

              {/* Detailed Sharp Vector Tea Leaves */}
              <svg className="sw-quick-actions-leaves" viewBox="0 0 100 70" fill="none" aria-hidden="true">
                {/* Back Leaf */}
                <path d="M45,45 C55,20 80,15 95,20 C90,40 70,55 45,45 Z" fill="url(#qa-leaf-1)" />
                <path d="M48,43 C65,30 85,22 93,21" className="sw-quick-actions-leaf-vein-1" />
                <path d="M60,35 Q68,28 72,26" className="sw-quick-actions-leaf-vein-sub-1" />
                <path d="M70,30 Q78,25 82,23" className="sw-quick-actions-leaf-vein-sub-1" />

                {/* Front Leaf */}
                <path d="M20,50 C30,10 65,5 82,12 C75,38 50,55 20,50 Z" fill="url(#qa-leaf-2)" />
                <path d="M24,48 C42,25 65,15 80,13" className="sw-quick-actions-leaf-vein-2" />
                <path d="M38,36 Q48,25 55,22" className="sw-quick-actions-leaf-vein-sub-2" />
                <path d="M52,28 Q62,20 68,18" className="sw-quick-actions-leaf-vein-sub-2" />
                <path d="M64,22 Q72,16 76,14" className="sw-quick-actions-leaf-vein-sub-2" />

                <defs>
                  <linearGradient id="qa-leaf-1" x1="45" y1="45" x2="95" y2="20" gradientUnits="userSpaceOnUse">
                    <stop stopColor="#15803D" />
                    <stop offset="0.6" stopColor="#22C55E" />
                    <stop offset="1" stopColor="#86EFAC" />
                  </linearGradient>
                  <linearGradient id="qa-leaf-2" x1="20" y1="50" x2="82" y2="12" gradientUnits="userSpaceOnUse">
                    <stop stopColor="#166534" />
                    <stop offset="0.5" stopColor="#16A34A" />
                    <stop offset="0.85" stopColor="#4ADE80" />
                    <stop offset="1" stopColor="#A3E635" />
                  </linearGradient>
                </defs>
              </svg>
            </div>

            <div className="p-4 sm:p-5 flex-1 grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3 items-stretch">
              {/* Action 1: Add Product */}
              <Link
                href="/admin/products"
                className="sw-overview-action-card sw-overview-action-green no-underline group"
              >
                <div className="sw-overview-action-iconbox text-[#16a34a] group-hover:scale-110">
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
                    <path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z" />
                    <path d="m3.3 7 8.7 5 8.7-5" />
                    <path d="M12 22V12" />
                  </svg>
                </div>
                <span className="text-meta font-bold text-[#143d22] mt-1.5 leading-tight">
                  Add<br />Product
                </span>
              </Link>

              {/* Action 2: Manage Orders */}
              <Link
                href="/admin/orders"
                className="sw-overview-action-card sw-overview-action-blue no-underline group"
              >
                <div className="sw-overview-action-iconbox text-[#0284c7] group-hover:scale-110">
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
                    <circle cx="9" cy="21" r="1" />
                    <circle cx="20" cy="21" r="1" />
                    <path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6" />
                  </svg>
                </div>
                <span className="text-meta font-bold text-[#153e66] mt-1.5 leading-tight">
                  Manage<br />Orders
                </span>
              </Link>

              {/* Action 3: View Reports */}
              <Link
                href="/admin/reports"
                className="sw-overview-action-card sw-overview-action-purple no-underline group"
              >
                <div className="sw-overview-action-iconbox text-[#9333ea] group-hover:scale-110">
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
                    <line x1="18" y1="20" x2="18" y2="10" />
                    <line x1="12" y1="20" x2="12" y2="4" />
                    <line x1="6" y1="20" x2="6" y2="14" />
                  </svg>
                </div>
                <span className="text-meta font-bold text-[#491f73] mt-1.5 leading-tight">
                  View<br />Reports
                </span>
              </Link>

              {/* Action 4: Admin Settings */}
              <Link
                href="/admin/commission"
                className="sw-overview-action-card sw-overview-action-amber no-underline group"
              >
                <div className="sw-overview-action-iconbox text-[#d97706] group-hover:scale-110">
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
                    <circle cx="12" cy="12" r="3" />
                    <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z" />
                  </svg>
                </div>
                <span className="text-meta font-bold text-[#783d09] mt-1.5 leading-tight">
                  Admin<br />Settings
                </span>
              </Link>
            </div>
          </div>
        </div>
      </div>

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

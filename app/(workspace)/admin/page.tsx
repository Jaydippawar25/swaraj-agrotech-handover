"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import { useAuth } from "@/components/AuthProvider";
import { useWorkspace } from "@/components/workspace/WorkspaceProvider";
import { PageHeader } from "@/components/layout/PageHeader";
import { StatCard } from "@/components/ui/StatCard";
import { Skeleton } from "@/components/ui/Skeleton";
import { ErrorState } from "@/components/ui/ErrorState";
import { LinkButton } from "@/components/ui/LinkButton";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { Toast } from "@/components/ui/Toast";
import { SpecialAdminBadge } from "@/components/ranks/RankBits";
import { staggerContainer, staggerItem } from "@/lib/motion";
import { fyLabel } from "@/lib/fy";
import { useLanguage } from "@/components/LanguageProvider";

/**
 * Admin / Superadmin overview (M5.1b §7.1 — closes I-05 and I-06).
 *
 * All numbers come from `GET /api/admin/overview`, which aggregates server-side.
 * The previous version read collections with the client SDK, was denied by rules
 * for `orders`, and rendered an error banner instead of a dashboard; one tile
 * also read a non-existent collection and silently showed 0.
 *
 * So this page has exactly two states besides success: loading, and a visible
 * error with a retry. It never renders zeros it isn't sure about.
 *
 * M5.2 P4: "N deliveries due for auto-confirm" comes from
 * `GET /api/admin/orders/release-due`, which writes nothing; "Release now" runs
 * the POST. It is loaded separately so a failure there never hides the overview.
 */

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

interface AttentionItem {
  key: string;
  label: string;
  href: string;
  tone: "warning" | "danger" | "neutral";
  /** Shown instead of a link when this role cannot act on it. */
  note?: string;
}

export default function AdminOverviewPage() {
  const { user } = useAuth();
  const { isSuperadmin } = useWorkspace();
  const { t } = useLanguage();

  const [data, setData] = useState<Overview | null>(null);
  const [loadState, setLoadState] = useState<LoadState>("loading");
  const [error, setError] = useState("");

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
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || "Couldn't count due deliveries.");
      setDueDeliveries(body as DueDeliveries);
    } catch (err: unknown) {
      console.error("Due deliveries error:", err);
      setDueDeliveries(null);
    }
  }, [user]);

  const fetchOverview = useCallback(async () => {
    if (!user) return;
    setLoadState("loading");
    setError("");
    try {
      const token = await user.getIdToken();
      const res = await fetch("/api/admin/overview", {
        headers: { Authorization: `Bearer ${token}` },
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || "Couldn't load the overview.");
      setData(body as Overview);
      setLoadState("ready");
    } catch (err: unknown) {
      console.error("Overview error:", err);
      setError(err instanceof Error ? err.message : "Couldn't load the overview.");
      setData(null);
      setLoadState("error");
    }
  }, [user]);

  // Deferred to a microtask so the first state update is not synchronous inside
  // the effect (which React flags as a cascading render), and cancelled on
  // unmount so a late response can't set state on a gone component.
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
    if (releasing) return; // releases commission; never abandon it mid-flight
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

  // M6.3 D4 (UX §2.9): the rank reward queue's waiting count, from the queue's
  // own counts (superadmin only), loaded on its own so a failure there never
  // hides the overview — the item is simply not shown.
  const [pendingRankRewards, setPendingRankRewards] = useState<number | null>(null);
  useEffect(() => {
    if (!user || !isSuperadmin) return;
    let cancelled = false;
    void (async () => {
      try {
        const token = await user.getIdToken();
        const res = await fetch("/api/admin/rank-rewards?status=pending&limit=1", { headers: { Authorization: `Bearer ${token}` } });
        const body = await res.json();
        if (!cancelled && res.ok && typeof body.counts?.pending === "number") setPendingRankRewards(body.counts.pending);
      } catch {
        // Not shown on failure; the queue page itself reports errors.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [user, isSuperadmin]);

  const attention: AttentionItem[] = [];
  if (data) {
    if (data.ordersAwaitingDispatch > 0) {
      const phrase = data.ordersAwaitingDispatch === 1 ? t("order awaiting dispatch") : t("orders awaiting dispatch");
      attention.push({
        key: "dispatch",
        label: `${data.ordersAwaitingDispatch} ${phrase}`,
        // Both params (Q8): the count is paid AND deliveryStatus==pending, so the
        // link must filter on both. With status alone the list also showed shipped
        // orders, so the figure and the page disagreed.
        href: "/admin/orders?status=paid&deliveryStatus=pending",
        tone: "warning",
      });
    }
    if (isSuperadmin && pendingRankRewards !== null && pendingRankRewards > 0) {
      const phrase = pendingRankRewards === 1 ? t("rank reward waiting for approval") : t("rank rewards waiting for approval");
      attention.push({
        key: "rank-rewards",
        label: `${pendingRankRewards} ${phrase}`,
        href: "/admin/rank-rewards",
        tone: "warning",
        note: t("money and gifts"),
      });
    }
    if (isSuperadmin && data.config?.poolNotRunYear) {
      attention.push({
        key: "admin-pool",
        label: `${fyLabel(data.config.poolNotRunYear)} ${t("Special admin pool not run yet")}`,
        href: "/admin/admin-pool",
        tone: "neutral",
      });
    }
    if (data.pendingInvites > 0) {
      const phrase = data.pendingInvites === 1 ? t("pending invite") : t("pending invites");
      attention.push({
        key: "invites",
        label: `${data.pendingInvites} ${phrase}`,
        href: "/admin/invites",
        tone: "neutral",
      });
    }
    if (data.suspendedUsers > 0) {
      const phrase = data.suspendedUsers === 1 ? t("suspended account") : t("suspended accounts");
      attention.push({
        key: "suspended",
        label: `${data.suspendedUsers} ${phrase}`,
        href: "/admin/users",
        tone: "danger",
      });
    }
  }

  return (
    <div className="w-full">
      <PageHeader
        title={
          <span className="inline-flex items-center gap-2.5">
            {t("Overview")}
            {!isSuperadmin && <SpecialAdminBadge />}
          </span>
        }
        description={
          !isSuperadmin
            ? t("What needs attention in your Special Admin network today.")
            : t("What needs attention today.")
        }
        action={
          isSuperadmin ? (
            <LinkButton href="/admin/products" variant="primary">{t("Manage products")}</LinkButton>
          ) : undefined
        }
      />

      {loadState === "loading" && (
        <div className="flex flex-col gap-8" aria-busy="true">
          <span className="sr-only">Loading overview</span>
          <div className="flex flex-col gap-2">
            <Skeleton className="h-5 w-40" />
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {[1, 2, 3, 4].map((i) => (
              <Skeleton key={i} className="h-25 rounded-xl" />
            ))}
          </div>
        </div>
      )}

      {loadState === "error" && (
        <ErrorState
          title="Couldn't load the overview"
          message={error}
          onRetry={fetchOverview}
        />
      )}

      {loadState === "ready" && data && (
        <div className="flex flex-col gap-12">
          {/* Needs attention */}
          <section aria-labelledby="sw-attention-heading">
            <h2 id="sw-attention-heading" className="m-0 mb-4 text-title text-text">
              {t("Needs attention")}
            </h2>

            {dueDeliveries && dueCount > 0 && (
              <div className="flex flex-wrap items-center gap-3 min-h-11 px-4 py-3 mb-2 rounded-md border border-border bg-surface text-body text-text">
                <span aria-hidden="true" className="w-2 h-2 rounded-full shrink-0 bg-warning" />
                <span className="min-w-0">
                  {dueCount} {dueCount === 1 ? t("delivery due for auto-confirm") : t("deliveries due for auto-confirm")}
                  <span className="text-meta text-text-muted">
                    {" "}· shipped {dueDeliveries.autoConfirmDays}+ {dueDeliveries.autoConfirmDays === 1 ? "day" : "days"} ago, not yet confirmed by the buyer
                  </span>
                </span>
                <Button size="sm" variant="primary" className="ml-auto" onClick={() => setReleaseOpen(true)}>
                  {t("Release now")}
                </Button>
              </div>
            )}

            {attention.length === 0 && dueCount === 0 ? (
              <p className="m-0 text-body text-text-secondary">{t("Nothing needs you right now.")}</p>
            ) : attention.length > 0 && (
              <motion.ul
                variants={staggerContainer}
                initial="hidden"
                animate="visible"
                className="list-none m-0 p-0 flex flex-col gap-2"
              >
                {attention.map((item) => (
                  <motion.li key={item.key} variants={staggerItem}>
                    <Link
                      href={item.href}
                      className="flex items-center gap-3 min-h-11 px-4 py-3 rounded-md border border-border bg-surface no-underline text-body text-text transition-colors duration-fast hover:bg-surface-muted focus-visible:outline-none focus-visible:shadow-focus-ring"
                    >
                      <span aria-hidden="true" className={`w-2 h-2 rounded-full shrink-0 ${toneDot(item.tone)}`} />
                      <span className="min-w-0">{item.label}</span>
                      {item.note && (
                        <span className="ml-auto text-meta text-text-muted shrink-0">{item.note}</span>
                      )}
                    </Link>
                  </motion.li>
                ))}
              </motion.ul>
            )}
          </section>

          {/* Counts */}
          <section aria-labelledby="sw-counts-heading">
            <h2 id="sw-counts-heading" className="m-0 mb-4 text-title text-text">
              {t("At a glance")}
            </h2>
            <motion.div
              variants={staggerContainer}
              initial="hidden"
              animate="visible"
              className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5"
            >
              {[
                { label: "Awaiting dispatch", value: data.ordersAwaitingDispatch },
                { label: "In transit", value: data.ordersInTransit },
                { label: "Active clients", value: data.activeClients },
                {
                  label: "Products",
                  value: data.products.active,
                  subtext: `${data.products.total} total`,
                },
              ].map((tile) => (
                <motion.div key={tile.label} variants={staggerItem}>
                  <StatCard label={tile.label} value={tile.value} subtext={tile.subtext} />
                </motion.div>
              ))}
            </motion.div>
          </section>

          {/* Superadmin-only configuration health */}
          {isSuperadmin && data.config && (
            <section aria-labelledby="sw-config-heading">
              <h2 id="sw-config-heading" className="m-0 mb-4 text-title text-text">
                {t("Configuration health")}
              </h2>
              <div className="flex flex-col gap-2">
                {data.config.commissionValid ? (
                  <ConfigRow
                    tone="ok"
                    label={t("Commission is configured")}
                    href="/admin/commission"
                    action={t("Review")}
                  />
                ) : (
                  <ConfigRow
                    tone="danger"
                    label={t("Checkout is disabled until commission is configured")}
                    href="/admin/commission"
                    action={t("Configure")}
                  />
                )}
                <ConfigRow
                  tone={data.config.rankSteps > 0 ? "ok" : "warning"}
                  label={
                    data.config.rankSteps > 0
                      ? `${data.config.rankSteps} ${data.config.rankSteps === 1 ? t("rank step configured") : t("rank steps configured")}`
                      : t("No ranks configured")
                  }
                  href="/admin/settings/ranks"
                  action={data.config.rankSteps > 0 ? t("Review") : t("Configure")}
                />
              </div>
            </section>
          )}
        </div>
      )}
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

function ConfigRow({
  tone,
  label,
  href,
  action,
}: {
  tone: "ok" | "warning" | "danger";
  label: string;
  href: string;
  action: string;
}) {
  const border =
    tone === "danger"
      ? "border-[color-mix(in_oklab,var(--danger)_28%,transparent)] bg-[color-mix(in_oklab,var(--danger)_8%,transparent)]"
      : tone === "warning"
        ? "border-[color-mix(in_oklab,var(--warning)_28%,transparent)] bg-[color-mix(in_oklab,var(--warning)_8%,transparent)]"
        : "border-border bg-surface";

  return (
    <div className={`flex flex-wrap items-center gap-3 px-4 py-3 rounded-md border ${border}`}>
      <span aria-hidden="true" className={`w-2 h-2 rounded-full shrink-0 ${toneDot(tone === "ok" ? "neutral" : tone)}`} />
      <span className={`text-body ${tone === "danger" ? "text-danger" : "text-text"}`}>{label}</span>
      <LinkButton href={href} variant="outline" size="sm" className="ml-auto">
        {action}
      </LinkButton>
    </div>
  );
}

function toneDot(tone: "warning" | "danger" | "neutral"): string {
  if (tone === "danger") return "bg-danger";
  if (tone === "warning") return "bg-warning";
  return "bg-primary";
}

function plural(n: number, word: string): string {
  return n === 1 ? word : `${word}s`;
}

"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { collection, doc, getDoc, getDocs, query, where } from "firebase/firestore";
import { useAuth } from "@/components/AuthProvider";
import { useWorkspace } from "@/components/workspace/WorkspaceProvider";
import { ErrorState } from "@/components/ui/ErrorState";
import { Skeleton } from "@/components/ui/Skeleton";
import { HomeCardWave } from "@/components/home/HomeCardWave";
import { HomeRankCard } from "@/components/ranks/HomeRankCard";
import { db } from "@/lib/firebase";
import { formatPaise } from "@/lib/money";
import { useLanguage } from "@/components/LanguageProvider";

/**
 * Role landing and client home (M5.1b, plan §6.3 and §7.6).
 *
 * "/" is the shared landing route. When the active workspace is Admin we
 * forward to /admin; otherwise we render the client home. Because the workspace
 * is resolved from the stored preference (not from the path), an Admin+Client
 * user who switches to Client stays here instead of being bounced back — see
 * the "/" landing tests in tests/m51b.workspaces.test.ts.
 *
 * **Money first, and never a silent zero.** Everything on this page is fetched
 * in one `try`: if any query fails the whole page shows an `ErrorState` with a
 * retry. A balance of ₹0.00 must only ever mean the wallet really is empty —
 * rendering zeros over a failed read is the I-30 bug this page used to have.
 */

interface HomeData {
  balancePaise: number;
  pendingCommissionPaise: number;
  orderCount: number;
  hasBankDetails: boolean;
}

type LoadState = "loading" | "ready" | "error";

export default function HomePage() {
  const { user, profile } = useAuth();
  const { active } = useWorkspace();
  const router = useRouter();
  const { t } = useLanguage();

  const goingToAdmin = active === "admin";

  useEffect(() => {
    if (goingToAdmin) router.replace("/admin");
  }, [goingToAdmin, router]);

  const [data, setData] = useState<HomeData | null>(null);
  const [state, setState] = useState<LoadState>("loading");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    if (!user || !db) return;
    setState("loading");
    setError("");

    try {
      const uid = user.uid;
      const database = db;

      // M6.3 D4: the units-sold reads are gone; the rank card loads its own data.
      const [walletSnap, commissionsSnap, ordersSnap, bankRes] = await Promise.all([
        getDoc(doc(database, "wallets", uid)),
        getDocs(
          query(
            collection(database, "commissions"),
            where("recipientId", "==", uid),
            where("status", "==", "pending")
          )
        ),
        getDocs(query(collection(database, "orders"), where("buyerId", "==", uid))),
        fetchBankDetails(user),
      ]);

      let pendingCommissionPaise = 0;
      commissionsSnap.forEach((d) => {
        pendingCommissionPaise += (d.data().amountPaise as number) || 0;
      });

      setData({
        balancePaise: walletSnap.exists() ? ((walletSnap.data().balancePaise as number) ?? 0) : 0,
        pendingCommissionPaise,
        orderCount: ordersSnap.size,
        hasBankDetails: bankRes,
      });
      setState("ready");
    } catch (err: unknown) {
      console.error("Home error:", err);
      setError(err instanceof Error ? err.message : "Couldn't load your dashboard.");
      setData(null);
      setState("error");
    }
  }, [user]);

  // Deferred to a microtask so the first state update is not synchronous inside
  // the effect, and cancelled on unmount so a late response can't set state on
  // a gone component.
  useEffect(() => {
    if (goingToAdmin) return;
    let cancelled = false;
    void (async () => {
      await Promise.resolve();
      if (!cancelled) await load();
    })();
    return () => {
      cancelled = true;
    };
  }, [load, goingToAdmin]);

  if (goingToAdmin) {
    return (
      <div className="w-full max-w-290 mx-auto px-4 md:px-[clamp(16px,3vw,32px)] py-8 flex flex-col gap-4" aria-busy="true">
        <span className="sr-only">Opening the admin workspace</span>
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-4 w-64" />
      </div>
    );
  }

  const firstName = (profile?.name ?? "").trim().split(/\s+/)[0];

  return (
    <div className="sw-home-page">
      {/* Lush sunlit farm panorama hero fading softly behind Welcome + Balance */}
      <div className="sw-home-hero-bg" aria-hidden="true">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/images/client-home-hero.jpg"
          alt=""
          className="sw-home-hero-img"
        />
        <div className="sw-home-hero-fade" />
      </div>

      <div className="relative z-10 w-full max-w-290 mx-auto px-4 md:px-[clamp(16px,3vw,32px)] pt-7 md:pt-10 pb-8">
        {/* Hero Welcome Title */}
        <div className="mb-7">
          <h1 className="sw-home-welcome-title">
            {firstName ? `${t("Welcome")}, ${firstName}` : t("Home")}
            <span className="inline-block ml-2 align-baseline" aria-hidden="true">
              👋
            </span>
          </h1>
          <p className="sw-home-welcome-sub">
            {t("Your money, orders and rank at a glance.")}
          </p>
        </div>

        {state === "loading" && (
          <div className="flex flex-col gap-7" aria-busy="true">
            <span className="sr-only">Loading your dashboard</span>
            <Skeleton className="h-40 rounded-2xl" />
            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              {[1, 2, 3].map((i) => (
                <Skeleton key={i} className="h-44 rounded-2xl" />
              ))}
            </div>
          </div>
        )}

        {state === "error" && (
          <ErrorState
            title="Couldn't load your dashboard"
            message={`${error} Nothing here is a real figure until this loads.`}
            onRetry={load}
          />
        )}

        {state === "ready" && data && (
          <div className="flex flex-col gap-7">
            {/* Available Balance Hero Card */}
            <div className="sw-home-card">
              <HomeCardWave />

              <div className="relative z-10 flex flex-col gap-5 md:flex-row md:items-center md:justify-between">
                <div className="flex items-start sm:items-center gap-4 sm:gap-5 min-w-0">
                  <div className="sw-home-icon-box" aria-hidden="true">
                    <svg
                      width="28"
                      height="28"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M19 7V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />
                      <path d="M3 7h16a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2h-4a2 2 0 0 1-2-2v-2a2 2 0 0 1 2-2h6" />
                      <circle cx="16.5" cy="13" r="1" fill="currentColor" />
                    </svg>
                  </div>

                  <div className="min-w-0">
                    <p className="m-0 text-label font-medium text-text-secondary">
                      {t("Available balance")}
                    </p>
                    <p className="sw-home-balance-value tabular-nums">
                      {formatPaise(data.balancePaise)}
                    </p>
                    {!data.hasBankDetails && (
                      <p className="m-0 mt-1.5 text-meta text-text-muted">
                        {t("Withdrawals need a bank account on file.")}
                      </p>
                    )}
                  </div>
                </div>

                <div className="hidden md:block sw-home-divider" aria-hidden="true" />

                <div className="shrink-0">
                  {data.hasBankDetails ? (
                    <Link href="/wallet" className="sw-home-cta-btn w-full md:w-auto">
                      <svg
                        width="17"
                        height="17"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <path d="M19 7V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />
                        <path d="M3 7h18v10H3z" />
                      </svg>
                      <span>{t("Withdraw")}</span>
                      <span aria-hidden="true">→</span>
                    </Link>
                  ) : (
                    <Link href="/settings#bank" className="sw-home-cta-btn w-full md:w-auto">
                      <svg
                        width="17"
                        height="17"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.9"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <path d="M3 10h18" />
                        <path d="M5 10v8M9 10v8M15 10v8M19 10v8" />
                        <path d="M3 20h18" />
                        <path d="M12 3 3 8h18z" />
                      </svg>
                      <span>{t("Add bank details to withdraw")}</span>
                      <span aria-hidden="true">→</span>
                    </Link>
                  )}
                </div>
              </div>
            </div>

            {/* Earnings Section Heading Row */}
            <div className="flex items-center justify-between gap-3 pt-1">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="inline-flex items-end gap-0.5 text-primary shrink-0" aria-hidden="true">
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
                    <rect x="3" y="13" width="4" height="8" rx="1" />
                    <rect x="10" y="8" width="4" height="13" rx="1" />
                    <rect x="17" y="4" width="4" height="17" rx="1" />
                  </svg>
                </span>
                <h2 className="m-0 font-display text-title font-bold text-text">
                  {t("Earnings at a glance")}
                </h2>
              </div>

              <Link href="/store/reports" className="sw-home-section-link shrink-0">
                <span>{t("View reports")}</span>
                <span aria-hidden="true">→</span>
              </Link>
            </div>

            {/* 3 Bottom Summary Cards */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-5 items-stretch">
              {/* Card 1: Pending Commission */}
              <div className="sw-home-card flex flex-col justify-between">
                <HomeCardWave />
                <div className="relative z-10 flex items-start gap-4">
                  <div className="sw-home-icon-box-md" aria-hidden="true">
                    <svg
                      width="22"
                      height="22"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.9"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <ellipse cx="9" cy="7" rx="5" ry="2.2" />
                      <path d="M4 7v4c0 1.2 2.2 2.2 5 2.2s5-1 5-2.2V7" />
                      <path d="M4 11v4c0 1.2 2.2 2.2 5 2.2" />
                      <ellipse cx="15" cy="14" rx="5" ry="2.2" />
                      <path d="M10 14v4c0 1.2 2.2 2.2 5 2.2s5-1 5-2.2v-4" />
                    </svg>
                  </div>

                  <div className="min-w-0">
                    <span className="block text-label font-medium text-text-secondary">
                      {t("Pending commission")}
                    </span>
                    <span className="sw-home-stat-value-green tabular-nums">
                      {formatPaise(data.pendingCommissionPaise)}
                    </span>
                    <span className="block text-meta text-text-muted mt-2.5 leading-snug">
                      {t("Released when the order is delivered.")}
                    </span>
                  </div>
                </div>
              </div>

              {/* Card 2: My Orders */}
              <div className="sw-home-card flex flex-col justify-between">
                <HomeCardWave />
                <div className="relative z-10 flex items-start gap-4">
                  <div className="sw-home-icon-box-md" aria-hidden="true">
                    <svg
                      width="22"
                      height="22"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.9"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M6 7h12l1.2 12a2 2 0 0 1-2 2.2H6.8a2 2 0 0 1-2-2.2z" />
                      <path d="M9 7a3 3 0 0 1 6 0" />
                    </svg>
                  </div>

                  <div className="min-w-0">
                    <span className="block text-label font-medium text-text-secondary">
                      {t("My orders")}
                    </span>
                    <span className="sw-home-stat-value tabular-nums">
                      {data.orderCount}
                    </span>
                    <span className="block text-meta text-text-muted mt-2.5 leading-snug">
                      {t("Orders you have placed.")}
                    </span>
                  </div>
                </div>
              </div>

              {/* Card 3: Your Rank */}
              <HomeRankCard />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * Whether a bank account is on file, which decides between Withdraw and the
 * "add bank details" prompt. Only the masked view is ever returned; this just
 * asks whether it exists (plan §7.2, Q5).
 */
async function fetchBankDetails(user: { getIdToken: () => Promise<string> }): Promise<boolean> {
  const token = await user.getIdToken();
  const res = await fetch("/api/me/bank-details", {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw new Error("Couldn't check your bank details.");
  const body = await res.json();
  return body.bankDetails !== null && body.bankDetails !== undefined;
}

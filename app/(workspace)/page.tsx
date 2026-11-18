"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { collection, doc, getDoc, getDocs, query, where } from "firebase/firestore";
import { useAuth } from "@/components/AuthProvider";
import { useWorkspace } from "@/components/workspace/WorkspaceProvider";
import { PageHeader } from "@/components/layout/PageHeader";
import { Card } from "@/components/ui/Card";
import { ErrorState } from "@/components/ui/ErrorState";
import { LinkButton } from "@/components/ui/LinkButton";
import { Skeleton } from "@/components/ui/Skeleton";
import { StatCard } from "@/components/ui/StatCard";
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
      const [walletSnap, commissionsSnap, ordersSnap, bankRes] =
        await Promise.all([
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
      <div className="w-full flex flex-col gap-4" aria-busy="true">
        <span className="sr-only">Opening the admin workspace</span>
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-4 w-64" />
      </div>
    );
  }

  const firstName = (profile?.name ?? "").trim().split(/\s+/)[0];

  return (
    <div className="w-full">
      <PageHeader
        title={firstName ? `${t("Welcome")}, ${firstName}` : t("Home")}
        description={t("Your money, orders and rank at a glance.")}
      />

      {state === "loading" && (
        <div className="flex flex-col gap-8" aria-busy="true">
          <span className="sr-only">Loading your dashboard</span>
          <Skeleton className="h-40 rounded-xl" />
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {[1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-30 rounded-xl" />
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
        <div className="flex flex-col gap-8">
          {/* Money first: the balance, and the one filled button on the page. */}
          <Card>
            <div className="flex flex-col gap-6 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <p className="m-0 text-meta text-text-muted">{t("Available balance")}</p>
                <p className="m-0 mt-2 font-display text-money tabular-nums text-text">
                  {formatPaise(data.balancePaise)}
                </p>
              </div>

              {data.hasBankDetails ? (
                <LinkButton href="/wallet" variant="primary">
                  {t("Withdraw")}
                </LinkButton>
              ) : (
                <LinkButton href="/settings#bank" variant="outline">
                  {t("Add bank details to withdraw")}
                </LinkButton>
              )}
            </div>

            {!data.hasBankDetails && (
              <p className="m-0 mt-4 text-meta text-text-muted">
                Withdrawals need a bank account on file.
              </p>
            )}
          </Card>

          {/* M6.1 B5: the earnings tiles link to the full reports. */}
          <div className="flex items-center justify-between gap-3 -mb-3">
            <h2 className="m-0 text-title text-text">{t("Earnings at a glance")}</h2>
            <LinkButton href="/store/reports" variant="ghost" size="sm" className="min-h-11 md:min-h-0">
              {t("View reports")}
            </LinkButton>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            <StatCard
              label="Pending commission"
              value={formatPaise(data.pendingCommissionPaise)}
              subtext="Released when the order is delivered."
            />
            <StatCard label="My orders" value={data.orderCount} subtext="Orders you have placed." />

            {/* M6.3 D4 (UX §2.9): the rank card, in the units card's slot. */}
            <HomeRankCard />
          </div>

          <div className="flex flex-wrap gap-3">
            <LinkButton href="/products" variant="outline">
              {t("Browse products")}
            </LinkButton>
            <LinkButton href="/store" variant="outline">
              {t("My store")}
            </LinkButton>
            <LinkButton href="/store/rank" variant="outline">
              {t("Rank")}
            </LinkButton>
          </div>
        </div>
      )}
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

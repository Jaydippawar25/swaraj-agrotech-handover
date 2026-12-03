"use client";

import React, { useState, useEffect } from "react";
import { useAuth } from "@/components/AuthProvider";
import { Table, Thead, Tbody, Tr, Th, Td } from "@/components/ui/Table";
import { Skeleton } from "@/components/ui/Skeleton";
import type { CommissionRecord } from "@/lib/types";
import { formatCataloguePaise } from "@/lib/catalogue-price";
import { db } from "@/lib/firebase";
import { collection, query, where, getDocs } from "firebase/firestore";
import { useLanguage } from "@/components/LanguageProvider";

export default function StoreCommissionsPage() {
  const { user, loading: authLoading } = useAuth();
  const { t } = useLanguage();

  const [loading, setLoading] = useState(true);
  const [commissions, setCommissions] = useState<CommissionRecord[]>([]);

  useEffect(() => {
    async function fetchCommissions() {
      if (!user || !db) return;
      try {
        const q = query(
          collection(db, "commissions"),
          where("recipientId", "==", user.uid)
        );
        const snap = await getDocs(q);
        const data: CommissionRecord[] = [];
        snap.forEach((d) => {
          data.push({ id: d.id, ...d.data() } as CommissionRecord);
        });
        const millis = (v: CommissionRecord["createdAt"]): number => {
          const ts = v as { toMillis?: () => number } | undefined;
          if (typeof ts?.toMillis === "function") return ts.toMillis();
          if (typeof v === "number") return v;
          if (typeof v === "string") return new Date(v).getTime();
          return 0;
        };
        data.sort((a, b) => millis(b.createdAt) - millis(a.createdAt));
        setCommissions(data);
      } catch (err) {
        console.error(err);
      } finally {
        setLoading(false);
      }
    }
    if (!authLoading) fetchCommissions();
  }, [authLoading, user]);

  return (
    <div className="sw-wallet-page animate-[sw-fade-in_220ms_ease-out]">
      {/* Sunlit farm panorama backdrop */}
      <div className="sw-wallet-hero-bg" aria-hidden="true">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/images/client-home-hero.jpg" alt="" className="sw-home-hero-img" />
        <div className="sw-home-hero-fade" />
      </div>

      <div className="relative z-10 w-full max-w-290 mx-auto px-4 md:px-[clamp(16px,3vw,32px)] pt-6 md:pt-7 pb-12">
        {/* Hero Header */}
        <header className="flex items-start sm:items-center gap-4 mb-6">
          <div className="sw-wallet-hero-icon" aria-hidden="true">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <line x1="19" y1="5" x2="5" y2="19" />
              <circle cx="7" cy="7" r="2.5" />
              <circle cx="17" cy="17" r="2.5" />
            </svg>
          </div>
          <div className="min-w-0">
            <h1 className="sw-home-welcome-title font-sans">{t("My Commissions")}</h1>
            <p className="sw-home-welcome-sub">
              {t("View your earned commissions from your sales and your network.")}
            </p>
            <div className="sw-products-accent-bar" aria-hidden="true" />
          </div>
        </header>

        {loading ? (
          <div className="flex flex-col gap-3" aria-busy="true">
            <span className="sr-only">Loading your commissions</span>
            <Skeleton className="h-12 w-full rounded-xl" />
            <Skeleton className="h-14 w-full rounded-xl" />
            <Skeleton className="h-14 w-full rounded-xl" />
            <Skeleton className="h-14 w-full rounded-xl" />
          </div>
        ) : commissions.length === 0 ? (
          <div className="sw-order-card p-10 text-center text-text-secondary">
            No commissions found.
          </div>
        ) : (
          <Table className="sw-comm-table">
            <Thead>
              <Tr>
                <Th>
                  <span className="inline-flex items-center gap-1.5">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                      <path d="M14 2v6h6M8 13h8M8 17h5" />
                    </svg>
                    <span>Order ID</span>
                  </span>
                </Th>
                <Th align="center">
                  <span className="inline-flex items-center gap-1.5">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="m12 2 9 4.5-9 4.5-9-4.5L12 2Z" />
                      <path d="m3 12 9 4.5 9-4.5" />
                      <path d="m3 17.5 9 4.5 9-4.5" />
                    </svg>
                    <span>Status</span>
                  </span>
                </Th>
                <Th align="center">
                  <span className="inline-flex items-center gap-1.5">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <circle cx="12" cy="5" r="2" />
                      <circle cx="6" cy="19" r="2" />
                      <circle cx="18" cy="19" r="2" />
                      <path d="M12 7v5M6 17v-3h12v3" />
                    </svg>
                    <span>Position</span>
                  </span>
                </Th>
                <Th align="right">
                  <span className="inline-flex items-center gap-1.5">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <circle cx="9" cy="20" r="1.2" fill="currentColor" />
                      <circle cx="18" cy="20" r="1.2" fill="currentColor" />
                      <path d="M2 3h3l2.2 11.2a2 2 0 0 0 2 1.6h8.8a2 2 0 0 0 1.9-1.5L21 7H6.2" />
                    </svg>
                    <span>Order Total</span>
                  </span>
                </Th>
                <Th align="right">
                  <span className="inline-flex items-center gap-1.5">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <ellipse cx="12" cy="7" rx="6" ry="2.2" />
                      <path d="M6 7v5c0 1.2 2.7 2.2 6 2.2s6-1 6-2.2V7" />
                      <path d="M6 12v5c0 1.2 2.7 2.2 6 2.2s6-1 6-2.2v-5" />
                    </svg>
                    <span>Commission</span>
                  </span>
                </Th>
              </Tr>
            </Thead>
            <Tbody>
              {commissions.map((c) => {
                const posLabel =
                  c.commissionType === "chain_completion"
                    ? "10% Chain Bonus (5-Level)"
                    : c.commissionType === "direct"
                    ? "10% Direct Referral"
                    : c.sponsorPosition === 1
                    ? "Seller"
                    : `Sponsor L${c.sponsorPosition - 1}`;

                return (
                  <Tr key={c.id}>
                    <Td label="Order ID">
                      <span className="inline-flex items-center gap-2 font-mono text-label font-medium text-text">
                        <svg
                          width="15"
                          height="15"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.9"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          className="text-primary shrink-0"
                          aria-hidden="true"
                        >
                          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                          <path d="M14 2v6h6M8 13h8M8 17h5" />
                        </svg>
                        <span>{c.orderId}</span>
                      </span>
                    </Td>

                    <Td label="Status" align="center">
                      {c.status === "available" ? (
                        <span className="sw-comm-pill-available">
                          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <circle cx="12" cy="12" r="9" />
                            <path d="m9 12 2 2 4-4" />
                          </svg>
                          <span>Available</span>
                        </span>
                      ) : c.status === "pending" ? (
                        <span className="sw-comm-pill-pending">
                          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <rect x="2" y="6" width="13" height="10" rx="1" />
                            <path d="M15 9h4l3 3v4h-7z" />
                            <circle cx="7" cy="18" r="2" />
                            <circle cx="18" cy="18" r="2" />
                          </svg>
                          <span>Pending Delivery</span>
                        </span>
                      ) : (
                        <span className="sw-comm-pill-reversed">
                          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" aria-hidden="true">
                            <circle cx="12" cy="12" r="9" />
                            <path d="m15 9-6 6M9 9l6 6" />
                          </svg>
                          <span>Reversed</span>
                        </span>
                      )}
                    </Td>

                    <Td label="Position" align="center">
                      <span className="sw-comm-pos-pill">{posLabel}</span>
                    </Td>

                    <Td label="Order Total" align="right">
                      <span className="font-sans font-bold text-text tabular-nums">
                        {formatCataloguePaise(c.orderTotalPaise)}
                      </span>
                    </Td>

                    <Td label="Commission" align="right">
                      {c.status === "reversed" ? (
                        <span className="text-text-muted line-through tabular-nums font-sans font-semibold">
                          {formatCataloguePaise(c.amountPaise)}
                        </span>
                      ) : (
                        <span className="sw-comm-amount-pill tabular-nums">
                          {formatCataloguePaise(c.amountPaise)}
                        </span>
                      )}
                    </Td>
                  </Tr>
                );
              })}
            </Tbody>
          </Table>
        )}
      </div>
    </div>
  );
}

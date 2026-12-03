"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useAuth } from "@/components/AuthProvider";
import { Button } from "@/components/ui/Button";
import { ProgressBar } from "@/components/ui/ProgressBar";
import { Skeleton } from "@/components/ui/Skeleton";
import { HomeCardWave } from "@/components/home/HomeCardWave";
import { rankProgress } from "@/lib/ranks/view";
import { useLanguage } from "@/components/LanguageProvider";

/**
 * M6.3 D4 — the home page's rank card (UX §2.9), redesigned to match the
 * organic farm dashboard aesthetic: soft mint card wave, frosted badge icon,
 * Special admin cream pill, and glossy 3D star medal illustration.
 */

interface RankSummary {
  activeMembers: number;
  directActiveMembers?: number;
  chainActiveMembers?: number;
  rank: { name: string } | null;
  next: { name: string; minMembers: number } | null;
  steps: unknown[];
  /** M6.3 D6: computed live (plan B2), for the Special admin badge. */
  specialAdmin?: boolean;
}

export function HomeRankCard() {
  const { user } = useAuth();
  const { t } = useLanguage();
  const [state, setState] = useState<
    { status: "loading" } | { status: "ready"; data: RankSummary } | { status: "error" }
  >({ status: "loading" });

  const load = useCallback(async () => {
    if (!user) return;
    setState({ status: "loading" });
    try {
      const token = await user.getIdToken();
      const res = await fetch("/api/me/rank", { headers: { Authorization: `Bearer ${token}` } });
      if (!res.ok) throw new Error();
      setState({ status: "ready", data: (await res.json()) as RankSummary });
    } catch {
      setState({ status: "error" });
    }
  }, [user]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      await Promise.resolve();
      if (!cancelled) await load();
    })();
    return () => {
      cancelled = true;
    };
  }, [load]);

  return (
    <div className="sw-home-card flex flex-col justify-between">
      <HomeCardWave />

      <div className="relative z-10 flex flex-col flex-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-2.5 text-label font-medium text-text-secondary">
            <span className="sw-home-icon-box-sm" aria-hidden="true">
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.9"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <circle cx="12" cy="9" r="5.5" />
                <path d="M9 13.8 7.5 21l4.5-2.2L16.5 21 15 13.8" />
              </svg>
            </span>
            {t("Your rank")}
          </span>

          {state.status === "ready" && state.data.specialAdmin && (
            <span className="sw-home-special-pill">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" className="text-gold shrink-0" aria-hidden="true">
                <path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z" />
              </svg>
              {t("Special admin")}
            </span>
          )}
        </div>

        {state.status === "loading" && (
          <div className="mt-4 flex flex-col gap-2.5" aria-busy="true">
            <span className="sr-only">Loading your rank</span>
            <Skeleton className="h-6 w-24" />
            <Skeleton className="h-9 w-16" />
            <Skeleton className="h-2 w-full" />
          </div>
        )}

        {state.status === "error" && (
          <div role="alert" className="mt-4 flex flex-wrap items-center gap-2">
            <span className="text-body text-danger">Couldn&apos;t load your rank.</span>
            <Button variant="ghost" size="sm" onClick={load} className="min-h-11 md:min-h-0">
              Retry
            </Button>
          </div>
        )}

        {state.status === "ready" && <RankSummaryView data={state.data} />}
      </div>
    </div>
  );
}

function RankSummaryView({ data }: { data: RankSummary }) {
  const { t } = useLanguage();
  const progress = rankProgress(data.activeMembers, data.next);

  return (
    <div className="mt-2.5 flex flex-col flex-1 justify-between">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <Link href="/store/rank" className="sw-home-rank-name no-underline hover:underline">
            {data.steps.length === 0 ? "Ranks aren't set up yet" : data.rank ? data.rank.name : "No rank yet"}
          </Link>

          <span className="sw-home-stat-value tabular-nums">
            {data.activeMembers.toLocaleString("en-IN")}
            <span className="sr-only"> active members</span>
          </span>

          <span className="block text-meta text-text-secondary mt-1">{t("active members")}</span>

          <span className="block text-meta font-medium text-text tabular-nums mt-0.5">
            {(data.directActiveMembers ?? 0).toLocaleString("en-IN")} {t("direct")} ·{" "}
            {(data.chainActiveMembers ?? 0).toLocaleString("en-IN")} {t("further down")}
          </span>
        </div>

        <RankMedal3D />
      </div>

      {progress && data.next && (
        <div className="mt-3.5 flex flex-col gap-1.5">
          <ProgressBar value={progress.value} max={progress.max} label={`Progress to ${data.next.name}`} />
          <div className="flex items-center justify-between gap-2 text-meta text-text-secondary">
            <span>{progress.toGoText}</span>
            <Link href="/store/rank" className="font-semibold text-primary no-underline hover:underline shrink-0">
              {t("View rank")} →
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}

function RankMedal3D() {
  return (
    <svg
      className="sw-home-medal-wrap"
      viewBox="0 0 96 116"
      fill="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="swMedalRibbonLeft" x1="20" y1="68" x2="46" y2="110" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#9A531E" />
          <stop offset="55%" stopColor="#C4742E" />
          <stop offset="100%" stopColor="#7C3F14" />
        </linearGradient>
        <linearGradient id="swMedalRibbonRight" x1="76" y1="68" x2="50" y2="110" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#B96A27" />
          <stop offset="55%" stopColor="#D7893E" />
          <stop offset="100%" stopColor="#8B4817" />
        </linearGradient>
        <radialGradient id="swMedalOuterRim" cx="38%" cy="30%" r="72%">
          <stop offset="0%" stopColor="#FFE19D" />
          <stop offset="40%" stopColor="#E19A4A" />
          <stop offset="78%" stopColor="#B46222" />
          <stop offset="100%" stopColor="#7E3F12" />
        </radialGradient>
        <radialGradient id="swMedalInnerDisc" cx="35%" cy="28%" r="74%">
          <stop offset="0%" stopColor="#FFF0B8" />
          <stop offset="32%" stopColor="#F0B15A" />
          <stop offset="74%" stopColor="#CA7729" />
          <stop offset="100%" stopColor="#964C17" />
        </radialGradient>
        <linearGradient id="swMedalStar" x1="34" y1="22" x2="62" y2="62" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFF7D6" />
          <stop offset="48%" stopColor="#F7C56E" />
          <stop offset="100%" stopColor="#C57227" />
        </linearGradient>
      </defs>

      {/* Folded medal ribbon tails */}
      <path d="M27 65 L19 109 L34 99 L46 111 L47 68 Z" fill="url(#swMedalRibbonLeft)" />
      <path d="M69 65 L77 109 L62 99 L50 111 L49 68 Z" fill="url(#swMedalRibbonRight)" />

      {/* Outer scalloped coin silhouette */}
      <circle cx="48" cy="42" r="34" fill="url(#swMedalOuterRim)" />
      <circle cx="48" cy="42" r="30.5" stroke="#FCE3A6" strokeOpacity="0.55" strokeWidth="1.2" />

      {/* Recessed inner coin face */}
      <circle cx="48" cy="42" r="25.5" fill="url(#swMedalInnerDisc)" stroke="#8F4918" strokeOpacity="0.45" strokeWidth="1.5" />

      {/* Glossy top highlight arc */}
      <path
        d="M27 32 C31 21 44 16 57 19"
        stroke="#FFF8DC"
        strokeOpacity="0.55"
        strokeWidth="2.5"
        strokeLinecap="round"
      />

      {/* Embossed 3D center star */}
      <path
        d="M48 23.5 L53.3 34.2 L65.1 35.9 L56.5 44.2 L58.6 56 L48 50.4 L37.4 56 L39.5 44.2 L30.9 35.9 L42.7 34.2 Z"
        fill="url(#swMedalStar)"
        stroke="#8C4716"
        strokeOpacity="0.35"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
    </svg>
  );
}

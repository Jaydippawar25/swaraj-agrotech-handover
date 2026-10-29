"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/components/AuthProvider";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { LinkButton } from "@/components/ui/LinkButton";
import { ProgressBar } from "@/components/ui/ProgressBar";
import { Skeleton } from "@/components/ui/Skeleton";
import { SpecialAdminBadge, TrophyIcon } from "@/components/ranks/RankBits";
import { rankProgress } from "@/lib/ranks/view";

/**
 * M6.3 D4 — the home page's rank card (UX §2.9), in the slot the units card
 * had. It loads `GET /api/me/rank` on its own, so a failure here shows an inline
 * error in this card only and never zeros (I-30); the rest of home is unaffected.
 * M6.4 E5: one meta line with the split, "{d} direct · {c} further down" (UX §2.6).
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
  const [state, setState] = useState<{ status: "loading" } | { status: "ready"; data: RankSummary } | { status: "error" }>({ status: "loading" });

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
    <Card>
      <span className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-label text-text-secondary inline-flex items-center gap-1.5">
          <TrophyIcon />
          Your rank
        </span>
        {state.status === "ready" && state.data.specialAdmin && <SpecialAdminBadge />}
      </span>

      {state.status === "loading" && (
        <div className="mt-2.5 flex flex-col gap-2" aria-busy="true">
          <span className="sr-only">Loading your rank</span>
          <Skeleton className="h-8 w-24" />
          <Skeleton className="h-2 w-full" />
        </div>
      )}

      {state.status === "error" && (
        <div role="alert" className="mt-2.5 flex flex-wrap items-center gap-2">
          <span className="text-body text-danger">Couldn&apos;t load your rank.</span>
          <Button variant="ghost" size="sm" onClick={load} className="min-h-11 md:min-h-0">
            Retry
          </Button>
        </div>
      )}

      {state.status === "ready" && <RankSummaryView data={state.data} />}

      <LinkButton href="/store/rank" variant="ghost" size="sm" className="mt-4 self-start min-h-11 md:min-h-0">
        View rank
      </LinkButton>
    </Card>
  );
}

function RankSummaryView({ data }: { data: RankSummary }) {
  const progress = rankProgress(data.activeMembers, data.next);
  return (
    <>
      <span className="mt-2.5 text-title text-text">
        {data.steps.length === 0 ? "Ranks aren't set up yet" : data.rank ? data.rank.name : "No rank yet"}
      </span>
      <span className="font-display text-money leading-none font-medium tracking-[-0.02em] tabular-nums text-text mt-2.5">
        {data.activeMembers.toLocaleString("en-IN")}
        <span className="sr-only"> active members</span>
      </span>
      <span className="text-meta text-text-secondary mt-1">active members</span>
      <span className="text-meta text-text-secondary tabular-nums mt-1">
        {(data.directActiveMembers ?? 0).toLocaleString("en-IN")} direct · {(data.chainActiveMembers ?? 0).toLocaleString("en-IN")} further down
      </span>
      {/* Gold is the achievement colour (plan §5.2). */}
      {progress && data.next && (
        <div className="mt-4 flex flex-col gap-2">
          <ProgressBar value={progress.value} max={progress.max} label={`Progress to ${data.next.name}`} />
          <span className="text-meta text-text-secondary">{progress.toGoText}</span>
        </div>
      )}
    </>
  );
}

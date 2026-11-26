"use client";

import React, { useCallback, useEffect, useState } from "react";
import { motion } from "framer-motion";
import { useAuth } from "@/components/AuthProvider";
import { PageHeader } from "@/components/layout/PageHeader";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { LinkButton } from "@/components/ui/LinkButton";
import { ProgressBar } from "@/components/ui/ProgressBar";
import { Skeleton } from "@/components/ui/Skeleton";
import { RankBadge, RewardStatusPill, TimeAgo } from "@/components/ranks/RankBits";
import { SpecialAdminCard, type SpecialAdminBoard, type SpecialAdminStatus } from "@/components/ranks/SpecialAdminCard";
import { SplitStats } from "@/components/ranks/SplitStats";
import { fadeVariants, staggerContainer, staggerItem } from "@/lib/motion";
import { formatIst, formatIstDate, rankProgress, rewardForMember, rewardShort, stepLine } from "@/lib/ranks/view";
import { isStepReached, type RankReward, type RankStep } from "@/lib/ranks/config";

/**
 * `/store/rank` — the member's rank (M6.3 D4, UX §2.2; replaces the units-sold rewards page removed in D5).
 *
 * From `GET /api/me/rank` (the caller's own figures; the API refreshes when
 * the counts are over 6 hours old). The hero answers "how big is my team, what
 * rank am I, how far is the next one"; "Your rewards" shows each unlock as it
 * was unlocked (its snapshot, SI-22) with its status; "All ranks" shows the
 * steps as they are now. M6.4 E4: a Special admin sees their own card above
 * it (UX §2.10). M6.4 E5: the direct / further down / total split under the
 * count and "See the leaderboard" under the progress (UX §2.6).
 */

interface RankData {
  activeMembers: number;
  directActiveMembers?: number;
  chainActiveMembers?: number;
  chainSalesPaise?: number;
  completedChainsCount?: number;
  rank: { id: string; name: string; minMembers: number; minSalesPaise?: number; minChains?: number } | null;
  next: { id: string; name: string; minMembers: number; minSalesPaise?: number; minChains?: number; reward: RankReward; toGo: number } | null;
  steps: RankStep[];
  rewards: Array<{
    id: string;
    stepId: string;
    snapshot: { name: string; minMembers: number; minSalesPaise?: number; minChains?: number; reward: RankReward };
    status: string;
    unlockedAt: string | null;
    decidedAt: string | null;
    reason?: string;
  }>;
  computedAt: string | null;
  specialAdminStatus?: SpecialAdminStatus;
  specialAdminBoard?: SpecialAdminBoard | null;
  refreshFailed?: boolean;
}

type LoadState = { status: "loading" } | { status: "ready"; data: RankData } | { status: "error"; message: string };

export default function RankPage() {
  const { user } = useAuth();
  const [load, setLoad] = useState<LoadState>({ status: "loading" });

  const fetchRank = useCallback(async () => {
    if (!user) return;
    setLoad({ status: "loading" });
    try {
      const token = await user.getIdToken();
      const res = await fetch("/api/me/rank", { headers: { Authorization: `Bearer ${token}` } });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || "Couldn't load your rank.");
      setLoad({ status: "ready", data: body as RankData });
    } catch (err: unknown) {
      setLoad({ status: "error", message: err instanceof Error ? err.message : "Couldn't load your rank." });
    }
  }, [user]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      await Promise.resolve();
      if (!cancelled) await fetchRank();
    })();
    return () => {
      cancelled = true;
    };
  }, [fetchRank]);

  return (
    <div className="w-full">
      <PageHeader title="Rank" description="Your team, your rank, and the rewards you unlock as it grows." />

      {load.status === "loading" && (
        <div className="flex flex-col gap-8" aria-busy="true">
          <span className="sr-only">Loading your rank</span>
          <Skeleton className="h-44 rounded-xl" />
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Skeleton className="h-24 rounded-xl" />
            <Skeleton className="h-24 rounded-xl" />
            <Skeleton className="h-24 rounded-xl" />
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
            <Skeleton className="h-40 rounded-xl lg:col-span-3" />
            <Skeleton className="h-40 rounded-xl lg:col-span-2" />
          </div>
        </div>
      )}

      {load.status === "error" && (
        <ErrorState
          title="Couldn't load your rank"
          message={`${load.message} Your team and rewards are safe — this is a display problem.`}
          onRetry={fetchRank}
        />
      )}

      {load.status === "ready" && <RankView data={load.data} />}
    </div>
  );
}

function RankView({ data }: { data: RankData }) {
  const { activeMembers, rank, next, steps, rewards } = data;
  const direct = data.directActiveMembers ?? 0;
  const chain = data.chainActiveMembers ?? Math.max(0, activeMembers - direct);
  const chainSalesPaise = data.chainSalesPaise ?? 0;
  const completedChainsCount = data.completedChainsCount ?? 0;
  const progress = rankProgress(
    { activeMembers, chainSalesPaise, completedChainsCount },
    next
  );
  const noSteps = steps.length === 0;

  return (
    <div className="flex flex-col gap-8">
      <SpecialAdminCard status={data.specialAdminStatus} board={data.specialAdminBoard} />
      <Card className="gap-6">
        {/* DOM order is the reading order (number, split, progress); from sm the progress sits beside the number. */}
        <motion.div variants={fadeVariants} initial="hidden" animate="visible" className="flex flex-col gap-6 sm:grid sm:grid-cols-2 sm:items-start">
          <div className="flex flex-col gap-3 sm:col-start-1 sm:row-start-1">
            <p className="m-0 text-label text-text-secondary">Active members in your team</p>
            <p
              className="m-0 font-display text-money tabular-nums text-text"
              aria-label={`${activeMembers.toLocaleString("en-IN")} active members in your team`}
            >
              {activeMembers.toLocaleString("en-IN")}
            </p>
            <div className="flex flex-wrap gap-2">
              {rank ? <RankBadge name={rank.name} /> : <span className="text-body text-text-secondary">No rank yet</span>}
            </div>
          </div>

          <div className="sm:col-span-2 sm:row-start-2 flex flex-col gap-4">
            <SplitStats direct={direct} chain={chain} total={activeMembers} />
            {(chainSalesPaise > 0 || completedChainsCount > 0 || steps.some(s => (s.minSalesPaise ?? 0) > 0 || (s.minChains ?? 0) > 0)) && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="flex flex-col gap-1 border border-border rounded-xl bg-surface p-4">
                  <span className="text-label text-text-secondary">Team Sales</span>
                  <span className="font-display text-title tabular-nums text-text">
                    ₹{Math.floor(chainSalesPaise / 100).toLocaleString("en-IN")}
                  </span>
                  <span className="text-meta text-text-muted">Total delivered sales across your team chain</span>
                </div>
                <div className="flex flex-col gap-1 border border-border rounded-xl bg-surface p-4">
                  <span className="text-label text-text-secondary">Completed 5-member Chains</span>
                  <span className="font-display text-title tabular-nums text-text">
                    {completedChainsCount.toLocaleString("en-IN")}
                  </span>
                  <span className="text-meta text-text-muted">5-level deep active member chains</span>
                </div>
              </div>
            )}
          </div>

          <div className="flex flex-col gap-2 sm:col-start-2 sm:row-start-1">
            {noSteps ? (
              <p className="m-0 text-body text-text-secondary">Ranks haven&apos;t been set up yet. Your team keeps counting.</p>
            ) : progress && next ? (
              <>
                <div className="flex items-baseline justify-between gap-4">
                  <span className="text-label text-text">Progress to {next.name}</span>
                  <span className="text-label tabular-nums text-text-secondary">{progress.figures}</span>
                </div>
                <ProgressBar value={progress.value} max={progress.max} label={`Progress to ${next.name}`} />
                <span className="sr-only">{progress.valueText}</span>
                <p className="m-0 text-meta text-text-secondary">
                  {progress.toGoText} · reward: {rewardShort(next.reward)}
                </p>
              </>
            ) : (
              <p className="m-0 text-body text-text-secondary">You&apos;ve reached the top rank.</p>
            )}
            <LinkButton href="/store/rank/leaderboard" variant="outline" size="sm" className="mt-2 self-start min-h-11 md:min-h-0">
              See the leaderboard
            </LinkButton>
          </div>
        </motion.div>

        {activeMembers === 0 && !noSteps && (
          <div className="flex flex-wrap items-center gap-3">
            <p className="m-0 text-body text-text-secondary">Nobody in your team has had a first order delivered yet.</p>
            <LinkButton href="/store/invites" variant="outline" size="sm" className="min-h-11 md:min-h-0">
              Invite members
            </LinkButton>
          </div>
        )}

        <div className="flex flex-col gap-1 border-t border-border pt-4">
          <p className="m-0 text-meta text-text-secondary">
            Counts everyone in your team, at every level, whose first order has been delivered.
          </p>
          <p className="m-0 text-meta text-text-secondary">
            Updated <TimeAgo iso={data.computedAt} />
          </p>
          {data.refreshFailed && (
            <p role="status" className="m-0 text-meta text-text-secondary">
              Couldn&apos;t update just now; these figures are from {formatIst(data.computedAt)}.
            </p>
          )}
        </div>
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6 items-start">
        <section aria-labelledby="rank-rewards-heading" className="lg:col-span-3 flex flex-col gap-3">
          <div className="flex flex-col gap-1">
            <h2 id="rank-rewards-heading" className="m-0 text-title text-text">
              Your rewards
            </h2>
            {rewards.length > 0 && (
              <p className="m-0 text-meta text-text-secondary">Rewards keep the name and amount they were unlocked with.</p>
            )}
          </div>
          {rewards.length === 0 ? (
            <p className="m-0 text-body text-text-secondary">Rewards you unlock appear here.</p>
          ) : (
            <motion.ul variants={staggerContainer} initial="hidden" animate="visible" className="m-0 p-0 list-none flex flex-col gap-3">
              {rewards.map((r) => (
                <motion.li key={r.id} variants={staggerItem}>
                  <Card padding="p-5" className="gap-2">
                    <p className="m-0 text-title text-text">
                      {r.snapshot.name} · {r.snapshot.minMembers.toLocaleString("en-IN")} members
                      {r.snapshot.minChains ? ` + ${r.snapshot.minChains} chains` : ""}
                      {r.snapshot.minSalesPaise ? ` + ₹${Math.floor(r.snapshot.minSalesPaise / 100).toLocaleString("en-IN")} sales` : ""}
                    </p>
                    <p className="m-0 text-body text-text">{rewardForMember(r.snapshot.reward)}</p>
                    <div className="flex flex-wrap items-center gap-2">
                      <RewardStatusPill status={r.status} />
                      <span className="text-meta text-text-secondary">Reached {formatIstDate(r.unlockedAt)}</span>
                    </div>
                    {r.status === "rejected" && r.reason && <p className="m-0 text-body text-text">Reason: {r.reason}</p>}
                  </Card>
                </motion.li>
              ))}
            </motion.ul>
          )}
        </section>

        <section aria-labelledby="rank-steps-heading" className="lg:col-span-2 flex flex-col gap-3">
          <h2 id="rank-steps-heading" className="m-0 text-title text-text">
            All ranks
          </h2>
          {noSteps ? (
            <EmptyState
              title="No ranks yet"
              description="The Swaraj Agrotech team sets the ranks. Your active members keep counting until then."
            />
          ) : (
            <ul className="m-0 p-0 list-none border border-border rounded-xl bg-surface divide-y divide-border">
              {steps.map((s) => {
                const reached = isStepReached(s, { activeMembers, chainSalesPaise, completedChainsCount });
                const unlocked = rewards.some((r) => r.stepId === s.id);
                const needed: string[] = [];
                if (activeMembers < s.minMembers) {
                  needed.push(`${(s.minMembers - activeMembers).toLocaleString("en-IN")} members`);
                }
                if (s.minChains && completedChainsCount < s.minChains) {
                  needed.push(`${(s.minChains - completedChainsCount).toLocaleString("en-IN")} chains`);
                }
                if (s.minSalesPaise && chainSalesPaise < s.minSalesPaise) {
                  needed.push(`₹${Math.ceil((s.minSalesPaise - chainSalesPaise) / 100).toLocaleString("en-IN")} sales`);
                }
                const toGoText = needed.length > 0 ? `${needed.join(" + ")} to go` : "Ready";
                return (
                  <li key={s.id} className="flex items-start justify-between gap-3 px-5 py-4">
                    <div className="flex flex-col gap-1 min-w-0">
                      <span className="text-body font-medium text-text">{s.name}</span>
                      <span className="text-meta text-text-secondary tabular-nums">{stepLine(s)}</span>
                    </div>
                    <span className="shrink-0 text-meta text-text-secondary tabular-nums text-right">
                      {reached ? (
                        unlocked ? (
                          <span className="inline-flex items-center gap-1 text-text">
                            <span aria-hidden="true" className="text-primary">
                              ✓
                            </span>
                            Reached
                          </span>
                        ) : (
                          "Reached · recorded at the next update"
                        )
                      ) : (
                        toGoText
                      )}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}

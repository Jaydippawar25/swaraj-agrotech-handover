"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import { useAuth } from "@/components/AuthProvider";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { LinkButton } from "@/components/ui/LinkButton";
import { Skeleton } from "@/components/ui/Skeleton";
import { RewardStatusPill, TimeAgo } from "@/components/ranks/RankBits";
import { SpecialAdminCard, type SpecialAdminBoard, type SpecialAdminStatus } from "@/components/ranks/SpecialAdminCard";
import { SplitStats } from "@/components/ranks/SplitStats";
import { HomeCardWave } from "@/components/home/HomeCardWave";
import { fadeVariants, staggerContainer, staggerItem } from "@/lib/motion";
import { formatIst, formatIstDate, rankProgress, rewardForMember, rewardShort, stepLine } from "@/lib/ranks/view";
import { isStepReached, type RankReward, type RankStep } from "@/lib/ranks/config";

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
    <div className="w-full animate-[sw-fade-in_220ms_ease-out]">
      <header className="mb-6">
        <h1 className="sw-rank-title">Rank</h1>
        <p className="m-0 mt-1.5 text-body text-text-secondary">
          Your team, your rank, and the rewards you unlock as it grows.
        </p>
      </header>

      {load.status === "loading" && (
        <div className="flex flex-col gap-5" aria-busy="true">
          <span className="sr-only">Loading your rank</span>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <Skeleton className="h-44 rounded-2xl" />
            <Skeleton className="h-44 rounded-2xl" />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Skeleton className="h-32 rounded-2xl" />
            <Skeleton className="h-32 rounded-2xl" />
            <Skeleton className="h-32 rounded-2xl" />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Skeleton className="h-32 rounded-2xl" />
            <Skeleton className="h-32 rounded-2xl" />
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
  const progress = rankProgress({ activeMembers, chainSalesPaise, completedChainsCount }, next);
  const noSteps = steps.length === 0;

  const progressPct =
    progress && progress.max > 0 ? Math.min(100, Math.max(0, (progress.value / progress.max) * 100)) : 0;

  const showTeamMetrics =
    chainSalesPaise > 0 ||
    completedChainsCount > 0 ||
    steps.some((s) => (s.minSalesPaise ?? 0) > 0 || (s.minChains ?? 0) > 0);

  return (
    <div className="flex flex-col gap-5">
      <SpecialAdminCard status={data.specialAdminStatus} board={data.specialAdminBoard} />

      {/* Row 1: Active Members Card + Dark Emerald Next Rank Progress Card */}
      <motion.div
        variants={fadeVariants}
        initial="hidden"
        animate="visible"
        className="grid grid-cols-1 lg:grid-cols-[0.95fr_1.35fr] gap-5 items-stretch"
      >
        {/* Active Members Card */}
        <div className="sw-rank-members-card flex flex-col justify-between">
          <HomeCardWave />

          {/* Subtle green people watermark */}
          <svg
            className="absolute right-4 bottom-2 w-24 h-18 text-primary opacity-15 pointer-events-none z-0"
            viewBox="0 0 64 48"
            fill="currentColor"
            aria-hidden="true"
          >
            <circle cx="32" cy="14" r="7" />
            <path d="M20 38a12 12 0 0 1 24 0z" />
            <circle cx="14" cy="19" r="5" />
            <path d="M5 38a9 9 0 0 1 16 0z" />
            <circle cx="50" cy="19" r="5" />
            <path d="M43 38a9 9 0 0 1 16 0z" />
          </svg>

          <div className="relative z-10 flex items-start gap-4">
            <span className="sw-rank-members-icon" aria-hidden="true">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
                <circle cx="12" cy="8" r="3" />
                <path d="M6.5 19a5.5 5.5 0 0 1 11 0z" />
                <circle cx="5.5" cy="10.5" r="2.2" />
                <path d="M1.5 19a4 4 0 0 1 5-3.8V19z" />
                <circle cx="18.5" cy="10.5" r="2.2" />
                <path d="M22.5 19a4 4 0 0 0-5-3.8V19z" />
              </svg>
            </span>

            <div className="min-w-0 flex flex-col gap-2">
              <p className="m-0 font-sans font-bold text-label text-text">
                Active members in your team
              </p>
              <p
                className="m-0 font-sans font-extrabold text-4xl sm:text-5xl leading-none tracking-tight tabular-nums text-text"
                aria-label={`${activeMembers.toLocaleString("en-IN")} active members in your team`}
              >
                {activeMembers.toLocaleString("en-IN")}
              </p>
              <div className="mt-1">
                {rank ? (
                  <span className="sw-rank-bronze-pill">
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                      <path d="M7 4h10v4a5 5 0 0 1-10 0V4Zm5 9v5m-3.5 2h7M5 6H3a2 2 0 0 0 2 2h2M19 6h2a2 2 0 0 1-2 2h-2" />
                    </svg>
                    <span>{rank.name}</span>
                  </span>
                ) : (
                  <span className="text-meta text-text-secondary">No rank yet</span>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Next Rank Dark Emerald Card */}
        <div className="sw-rank-next-card flex items-center justify-between gap-4">
          <div className="relative z-10 flex-1 min-w-0 flex flex-col gap-3">
            {noSteps ? (
              <p className="m-0 text-body sw-rank-next-sub">
                Ranks haven&apos;t been set up yet. Your team keeps counting.
              </p>
            ) : progress && next ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" className="text-lime-300 shrink-0" aria-hidden="true">
                      <rect x="4" y="13" width="4" height="8" rx="1" />
                      <rect x="10" y="9" width="4" height="12" rx="1" />
                      <rect x="16" y="4" width="4" height="17" rx="1" />
                    </svg>
                    <span className="font-sans font-bold text-heading truncate">
                      Progress to {next.name}
                    </span>
                  </div>
                  <span className="sw-rank-next-figures tabular-nums shrink-0">
                    {progress.figures}
                  </span>
                </div>

                <div
                  role="progressbar"
                  aria-valuenow={progress.value}
                  aria-valuemin={0}
                  aria-valuemax={progress.max}
                  aria-label={`Progress to ${next.name}`}
                  className="sw-rank-next-track"
                >
                  <div className="sw-rank-next-fill" style={{ width: `${progressPct}%` }} />
                </div>
                <span className="sr-only">{progress.valueText}</span>

                <div className="flex flex-wrap items-center justify-between gap-2.5 pt-0.5">
                  <p className="m-0 text-meta sw-rank-next-sub flex flex-wrap items-center gap-2">
                    <span>{progress.toGoText}, reward:</span>
                    <span className="sw-rank-gold-pill tabular-nums">{rewardShort(next.reward)}</span>
                  </p>
                  <Link
                    href="/store/rank/leaderboard"
                    className="text-meta font-semibold sw-rank-next-sub no-underline hover:underline"
                  >
                    See the leaderboard →
                  </Link>
                </div>
              </>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="m-0 font-sans font-bold text-heading">
                  You&apos;ve reached the top rank.
                </p>
                <Link
                  href="/store/rank/leaderboard"
                  className="sw-rank-next-figures no-underline hover:opacity-90"
                >
                  See the leaderboard →
                </Link>
              </div>
            )}
          </div>

          {!noSteps && next && <NextRankCrest name={next.name} />}
        </div>
      </motion.div>

      {/* Row 2: 3 Pastel SplitStats Cards */}
      <SplitStats direct={direct} chain={chain} total={activeMembers} />

      {/* Row 3: Team Sales & Completed 5-member Chains */}
      {showTeamMetrics && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
          {/* Team Sales Card */}
          <div className="sw-rank-metric-green flex items-center justify-between gap-4">
            <div className="flex items-start gap-3.5 min-w-0">
              <span className="sw-home-icon-box-md rounded-full" aria-hidden="true">
                <svg width="19" height="19" viewBox="0 0 24 24" fill="currentColor">
                  <rect x="4" y="13" width="4" height="8" rx="1" />
                  <rect x="10" y="9" width="4" height="12" rx="1" />
                  <rect x="16" y="4" width="4" height="17" rx="1" />
                </svg>
              </span>
              <div className="min-w-0">
                <div className="font-sans font-bold text-label text-text">Team Sales</div>
                <div className="font-sans font-extrabold text-3xl text-text tabular-nums leading-tight mt-0.5">
                  ₹{Math.floor(chainSalesPaise / 100).toLocaleString("en-IN")}
                </div>
                <div className="text-meta text-text-secondary mt-1">
                  Total delivered sales across your team chain.
                </div>
              </div>
            </div>

            <svg
              className="w-16 h-14 shrink-0 text-primary hidden sm:block"
              viewBox="0 0 72 56"
              fill="none"
              aria-hidden="true"
            >
              <rect x="8" y="34" width="10" height="16" rx="2" fill="currentColor" opacity="0.28" />
              <rect x="23" y="26" width="10" height="24" rx="2" fill="currentColor" opacity="0.45" />
              <rect x="38" y="18" width="10" height="32" rx="2" fill="currentColor" opacity="0.68" />
              <rect x="53" y="10" width="10" height="40" rx="2" fill="currentColor" opacity="0.9" />
              <path d="M8 28 C24 26 42 18 58 6" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
              <path d="M51 6h8v8" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </div>

          {/* Completed 5-member Chains Card */}
          <div className="sw-rank-metric-amber flex items-center justify-between gap-4">
            <div className="flex items-start gap-3.5 min-w-0">
              <span className="inline-flex items-center justify-center w-11 h-11 rounded-full sw-rank-split-icon-amber shrink-0" aria-hidden="true">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7" />
                  <path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7" />
                </svg>
              </span>
              <div className="min-w-0">
                <div className="font-sans font-bold text-label text-text">
                  Completed 5-member Chains
                </div>
                <div className="font-sans font-extrabold text-3xl text-text tabular-nums leading-tight mt-0.5">
                  {completedChainsCount.toLocaleString("en-IN")}
                </div>
                <div className="text-meta text-text-secondary mt-1">
                  5-level deep active member chains.
                </div>
              </div>
            </div>

            <svg
              className="w-16 h-14 shrink-0 text-gold hidden sm:block"
              viewBox="0 0 64 56"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <circle cx="32" cy="11" r="6" />
              <path d="M32 17v11M16 28h32M16 28v7M48 28v7" />
              <circle cx="16" cy="42" r="5" />
              <circle cx="48" cy="42" r="5" />
            </svg>
          </div>
        </div>
      )}

      {activeMembers === 0 && !noSteps && (
        <div className="sw-rank-card flex flex-wrap items-center justify-between gap-3 py-4">
          <p className="m-0 text-body text-text-secondary">
            Nobody in your team has had a first order delivered yet.
          </p>
          <LinkButton href="/store/invites" variant="outline" size="sm" className="min-h-11 md:min-h-0">
            Invite members
          </LinkButton>
        </div>
      )}

      {/* Row 4: Bottom Info Strip */}
      <div className="sw-rank-info-bar">
        <HomeCardWave />
        <span className="relative z-10 inline-flex items-center justify-center w-8 h-8 rounded-full bg-surface text-primary border border-border shrink-0" aria-hidden="true">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="12" cy="12" r="9" />
            <path d="M12 16v-4M12 8h.01" />
          </svg>
        </span>
        <div className="relative z-10 min-w-0">
          <p className="m-0 text-label font-medium text-text">
            Counts everyone in your team, at every level, whose first order has been delivered.
          </p>
          <p className="m-0 mt-0.5 text-meta text-text-secondary">
            Updated <TimeAgo iso={data.computedAt} />
          </p>
          {data.refreshFailed && (
            <p role="status" className="m-0 text-meta text-text-secondary">
              Couldn&apos;t update just now; these figures are from {formatIst(data.computedAt)}.
            </p>
          )}
        </div>
      </div>

      {/* Rewards Unlocked & All Ranks Ladder */}
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6 items-start pt-3">
        <section aria-labelledby="rank-rewards-heading" className="lg:col-span-3 flex flex-col gap-4">
          <div className="flex items-start gap-3.5">
            <span className="sw-wallet-hero-icon w-11 h-11 rounded-xl" aria-hidden="true">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 20V11M12 11C12 6.8 8.7 4 4 4.5C4.2 9.1 7.2 12.2 12 11ZM12 13C12 8.8 15.3 6 20 6.5C19.8 11.1 16.8 14.2 12 13Z" />
              </svg>
            </span>
            <div className="min-w-0">
              <h2 id="rank-rewards-heading" className="m-0 font-sans font-extrabold text-heading text-text">
                Your Rewards
              </h2>
              <p className="m-0 mt-0.5 text-meta text-text-secondary">
                Rewards keep the name and amount they were unlocked with.
              </p>
              <div className="sw-products-accent-bar" aria-hidden="true" />
            </div>
          </div>

          {rewards.length === 0 ? (
            <div className="sw-rank-card py-8 text-body text-text-secondary">
              Rewards you unlock appear here.
            </div>
          ) : (
            <motion.ul
              variants={staggerContainer}
              initial="hidden"
              animate="visible"
              className="m-0 p-0 list-none flex flex-col gap-4"
            >
              {rewards.map((r) => (
                <motion.li key={r.id} variants={staggerItem}>
                  <div className="sw-rank-reward-card">
                    {/* Top-right emerald & lime corner ribbon swoosh */}
                    <svg
                      className="sw-rank-reward-corner-tr"
                      viewBox="0 0 130 78"
                      fill="none"
                      aria-hidden="true"
                    >
                      <defs>
                        <linearGradient id="swRewardTrLime" x1="12" y1="0" x2="130" y2="66" gradientUnits="userSpaceOnUse">
                          <stop offset="0%" stopColor="#9CE24E" />
                          <stop offset="100%" stopColor="#56B639" />
                        </linearGradient>
                        <linearGradient id="swRewardTrDark" x1="36" y1="0" x2="130" y2="54" gradientUnits="userSpaceOnUse">
                          <stop offset="0%" stopColor="#43A737" />
                          <stop offset="100%" stopColor="#166E24" />
                        </linearGradient>
                      </defs>
                      <path d="M12 0 H130 V70 C102 32 56 10 12 0 Z" fill="url(#swRewardTrLime)" />
                      <path d="M40 0 H130 V54 C106 24 72 8 40 0 Z" fill="url(#swRewardTrDark)" />
                    </svg>

                    <div className="relative z-10 flex items-center gap-5">
                      <RewardMedalGreenRibbon />

                      <div className="min-w-0 flex-1 flex flex-col gap-2">
                        <p className="m-0 font-sans font-bold text-title text-text">
                          <span className="text-primary">{r.snapshot.name}</span>
                          <span> · {r.snapshot.minMembers.toLocaleString("en-IN")} members</span>
                          {r.snapshot.minChains ? ` + ${r.snapshot.minChains} chains` : ""}
                          {r.snapshot.minSalesPaise
                            ? ` + ₹${Math.floor(r.snapshot.minSalesPaise / 100).toLocaleString("en-IN")} sales`
                            : ""}
                        </p>
                        <p className="m-0 text-body font-medium text-text">
                          {rewardForMember(r.snapshot.reward)}
                        </p>
                        <div className="flex flex-wrap items-center gap-2.5 pt-1">
                          <RewardStatusPill status={r.status} />
                          <span className="sw-rank-date-pill">
                            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                              <rect x="3" y="4" width="18" height="18" rx="2" />
                              <path d="M16 2v4M8 2v4M3 10h18" />
                            </svg>
                            <span>Reached {formatIstDate(r.unlockedAt)}</span>
                          </span>
                        </div>
                        {r.status === "rejected" && r.reason && (
                          <p className="m-0 text-meta text-danger">Reason: {r.reason}</p>
                        )}
                      </div>
                    </div>
                  </div>
                </motion.li>
              ))}
            </motion.ul>
          )}
        </section>

        <section aria-labelledby="rank-steps-heading" className="lg:col-span-2 flex flex-col gap-3">
          <div className="flex items-center gap-2.5">
            <span className="sw-home-icon-box-sm rounded-full" aria-hidden="true">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                <path d="m12 3 9 4.5-9 4.5-9-4.5L12 3Z" />
                <path d="m3 12 9 4.5 9-4.5" />
                <path d="m3 16.5 9 4.5 9-4.5" />
              </svg>
            </span>
            <h2 id="rank-steps-heading" className="m-0 font-sans font-extrabold text-title text-text">
              All ranks
            </h2>
          </div>

          {noSteps ? (
            <EmptyState
              title="No ranks yet"
              description="The Swaraj Agrotech team sets the ranks. Your active members keep counting until then."
            />
          ) : (
            <ul className="m-0 p-0 list-none sw-rank-ladder-card divide-y divide-border">
              {steps.map((s, idx) => {
                const reached = isStepReached(s, {
                  activeMembers,
                  chainSalesPaise,
                  completedChainsCount,
                });
                const unlocked = rewards.some((r) => r.stepId === s.id);
                const needed: string[] = [];
                if (activeMembers < s.minMembers) {
                  needed.push(`${(s.minMembers - activeMembers).toLocaleString("en-IN")} members`);
                }
                if (s.minChains && completedChainsCount < s.minChains) {
                  needed.push(`${(s.minChains - completedChainsCount).toLocaleString("en-IN")} chains`);
                }
                if (s.minSalesPaise && chainSalesPaise < s.minSalesPaise) {
                  needed.push(
                    `₹${Math.ceil((s.minSalesPaise - chainSalesPaise) / 100).toLocaleString("en-IN")} sales`
                  );
                }
                const toGoText = needed.length > 0 ? `${needed.join(" + ")} to go` : "Ready";
                return (
                  <li key={s.id} className="flex items-center justify-between gap-3 px-5 py-3.5">
                    <div className="flex items-center gap-3.5 min-w-0">
                      <TierMedalIcon name={s.name} index={idx} />
                      <div className="flex flex-col min-w-0">
                        <span className="font-sans font-bold text-body text-text truncate">
                          {s.name}
                        </span>
                        <span className="text-meta text-text-secondary tabular-nums">
                          {stepLine(s)}
                        </span>
                      </div>
                    </div>
                    <div className="shrink-0 text-right">
                      {reached ? (
                        unlocked ? (
                          <span className="sw-rank-reached-pill">
                            <span aria-hidden="true">✓</span>
                            <span>Reached</span>
                          </span>
                        ) : (
                          <span className="sw-rank-reached-pill">Reached</span>
                        )
                      ) : (
                        <span className="sw-rank-togo-pill tabular-nums">{toGoText}</span>
                      )}
                    </div>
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

function RewardMedalGreenRibbon() {
  return (
    <svg className="w-15 h-18 shrink-0 hidden sm:block" viewBox="0 0 72 88" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="swRwRibbonL" x1="16" y1="50" x2="34" y2="82" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#1D7927" />
          <stop offset="100%" stopColor="#3DA437" />
        </linearGradient>
        <linearGradient id="swRwRibbonR" x1="56" y1="50" x2="38" y2="82" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#268C2E" />
          <stop offset="100%" stopColor="#5EC148" />
        </linearGradient>
        <radialGradient id="swRwCoinRim" cx="38%" cy="30%" r="72%">
          <stop offset="0%" stopColor="#FFF0BA" />
          <stop offset="45%" stopColor="#E69E45" />
          <stop offset="100%" stopColor="#A6581A" />
        </radialGradient>
        <radialGradient id="swRwCoinFace" cx="35%" cy="28%" r="74%">
          <stop offset="0%" stopColor="#FFF6D2" />
          <stop offset="50%" stopColor="#F0B75C" />
          <stop offset="100%" stopColor="#C16F22" />
        </radialGradient>
      </defs>
      <path d="M22 48 L15 84 L28 76 L36 85 L37 50 Z" fill="url(#swRwRibbonL)" />
      <path d="M50 48 L57 84 L44 76 L36 85 L35 50 Z" fill="url(#swRwRibbonR)" />
      <circle cx="36" cy="34" r="25" fill="url(#swRwCoinRim)" />
      <circle cx="36" cy="34" r="20" fill="url(#swRwCoinFace)" stroke="#A3581B" strokeOpacity="0.35" strokeWidth="1.2" />
      <path
        d="M36 20 L39.9 28 L48.7 29.3 L42.3 35.5 L43.8 44.3 L36 40.1 L28.2 44.3 L29.7 35.5 L23.3 29.3 L32.1 28 Z"
        fill="#FFF8DD"
      />
    </svg>
  );
}

function TierMedalIcon({ name, index }: { name: string; index: number }) {
  const lower = name.toLowerCase();
  const tier =
    lower.includes("platinum") || lower.includes("diamond")
      ? "platinum"
      : lower.includes("gold")
      ? "gold"
      : lower.includes("silver")
      ? "silver"
      : lower.includes("bronze")
      ? "bronze"
      : (["bronze", "silver", "gold", "platinum"] as const)[index % 4];

  if (tier === "platinum") {
    return (
      <svg className="w-9 h-11 shrink-0" viewBox="0 0 40 48" fill="none" aria-hidden="true">
        <path d="M12 28 L8 46 L16 41 L20 46 L21 29 Z" fill="#5D748B" />
        <path d="M28 28 L32 46 L24 41 L20 46 L19 29 Z" fill="#7D96AE" />
        <circle cx="20" cy="19" r="14" fill="#CBD9E6" stroke="#859BB0" strokeWidth="1.6" />
        <polygon points="14,15 20,11 26,15 24,25 16,25" fill="#F2F8FD" stroke="#6B86A0" strokeWidth="1.2" />
      </svg>
    );
  }

  const palette =
    tier === "silver"
      ? { outer: "#AEB8C0", inner: "#EEF3F7", ribbonL: "#1A7024", ribbonR: "#48A83B" }
      : tier === "gold"
      ? { outer: "#E4A322", inner: "#FFE47A", ribbonL: "#9EB227", ribbonR: "#C3D436" }
      : { outer: "#B86B2B", inner: "#E7A561", ribbonL: "#8C4819", ribbonR: "#B8672B" };

  return (
    <svg className="w-9 h-11 shrink-0" viewBox="0 0 40 48" fill="none" aria-hidden="true">
      <path d="M12 28 L8 46 L16 41 L20 46 L21 29 Z" fill={palette.ribbonL} />
      <path d="M28 28 L32 46 L24 41 L20 46 L19 29 Z" fill={palette.ribbonR} />
      <circle cx="20" cy="19" r="14" fill={palette.outer} />
      <circle cx="20" cy="19" r="11" fill={palette.inner} />
      <path
        d="M20 11.5 L22.2 16 L27.2 16.7 L23.6 20.2 L24.5 25.1 L20 22.8 L15.5 25.1 L16.4 20.2 L12.8 16.7 L17.8 16 Z"
        fill="#FFFFFF"
        fillOpacity="0.9"
      />
    </svg>
  );
}

function NextRankCrest({ name }: { name: string }) {
  const display = name.charAt(0).toUpperCase() + name.slice(1);
  return (
    <div className="hidden sm:flex shrink-0 items-center justify-center relative z-10">
      <svg width="112" height="104" viewBox="0 0 120 112" fill="none" aria-hidden="true">
        <defs>
          <radialGradient id="swSilverDisc" cx="38%" cy="32%" r="72%">
            <stop offset="0%" stopColor="#FFFFFF" />
            <stop offset="45%" stopColor="#DDE3E7" />
            <stop offset="82%" stopColor="#9FAAB3" />
            <stop offset="100%" stopColor="#6D7983" />
          </radialGradient>
          <linearGradient id="swSilverStar" x1="42" y1="22" x2="78" y2="66" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FFFFFF" />
            <stop offset="60%" stopColor="#DCE3E8" />
            <stop offset="100%" stopColor="#8E9BA5" />
          </linearGradient>
          <linearGradient id="swLaurelGold" x1="20" y1="20" x2="100" y2="90" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FBE082" />
            <stop offset="55%" stopColor="#D8A132" />
            <stop offset="100%" stopColor="#9C6A15" />
          </linearGradient>
        </defs>

        {/* Golden laurel leaves wrapping left & right */}
        <path
          d="M28 74 C16 60 15 36 28 20 C24 38 26 56 36 72 Z"
          fill="url(#swLaurelGold)"
        />
        <path
          d="M92 74 C104 60 105 36 92 20 C96 38 94 56 84 72 Z"
          fill="url(#swLaurelGold)"
        />

        {/* Metallic silver medal coin */}
        <circle cx="60" cy="46" r="30" fill="url(#swSilverDisc)" stroke="#F6D87A" strokeWidth="2.5" />
        <circle cx="60" cy="46" r="24" stroke="#FFFFFF" strokeOpacity="0.6" strokeWidth="1.2" />

        {/* Center embossed star */}
        <path
          d="M60 27 L65.5 38.2 L77.8 40 L68.9 48.6 L71 60.8 L60 55 L49 60.8 L51.1 48.6 L42.2 40 L54.5 38.2 Z"
          fill="url(#swSilverStar)"
          stroke="#7E8A94"
          strokeOpacity="0.45"
          strokeWidth="1.2"
          strokeLinejoin="round"
        />

        {/* Bottom silver/cream banner ribbon */}
        <path d="M22 72 L34 72 L30 92 L18 88 Z" fill="#C7D0D6" />
        <path d="M98 72 L86 72 L90 92 L102 88 Z" fill="#C7D0D6" />
        <rect x="28" y="68" width="64" height="20" rx="5" fill="#F8FAFB" stroke="#9AA6AF" strokeWidth="1.4" />
        <text
          x="60"
          y="82"
          textAnchor="middle"
          fill="#1B2E22"
          fontSize="12"
          fontWeight="800"
          fontFamily="sans-serif"
        >
          {display}
        </text>
      </svg>
    </div>
  );
}

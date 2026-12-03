import React from "react";
import Link from "next/link";
import { formatCataloguePaise } from "@/lib/catalogue-price";

/**
 * M6.4 E4 — the Special admin's own card on `/store/rank` (UX §2.10): the
 * band, the caller's own yearly chain sales in rupees, rupees still needed
 * for the next band, and green progress bar + pill CTA to the leaderboard.
 */

export interface SpecialAdminStatus {
  specialAdmin: boolean;
  fy: string;
  figuresCurrent: boolean;
  chainSalesPaise: number;
  band: { id: string; name: string } | null;
  next: { id: string; name: string; minChainSalesPaise: number; toGoPaise: number } | null;
  progressPct: number | null;
}

export interface SpecialAdminBoard {
  position: number;
  count: number;
}

export function SpecialAdminCard({
  status,
  board,
}: {
  status: SpecialAdminStatus | null | undefined;
  board?: SpecialAdminBoard | null;
}) {
  if (!status?.specialAdmin || !status.band) return null;
  const { band, next, progressPct, chainSalesPaise } = status;
  const clampedPct = progressPct !== null ? Math.min(100, Math.max(0, progressPct)) : 0;

  return (
    <section aria-labelledby="special-admin-heading">
      <div className="sw-rank-card flex flex-col gap-3.5">
        <div className="flex flex-wrap items-center gap-3">
          <h2
            id="special-admin-heading"
            className="m-0 font-sans font-extrabold text-title text-primary"
          >
            Special admin
          </h2>
          <span className="sw-rank-special-pill">
            <svg
              width="13"
              height="13"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z" />
            </svg>
            <span>Special admin</span>
          </span>
        </div>

        <p className="m-0 font-sans text-body font-medium text-text">{band.name} band</p>

        {!status.figuresCurrent ? (
          <p className="m-0 text-body text-text-secondary">
            Your yearly figures restart on 1 April.
          </p>
        ) : (
          <div className="flex flex-col gap-1">
            <p className="m-0 text-body text-text tabular-nums">
              Your chain sales this year:{" "}
              <strong className="font-sans font-extrabold text-text">
                {formatCataloguePaise(chainSalesPaise)}
              </strong>
            </p>
            {next ? (
              <p className="m-0 text-label text-text-secondary tabular-nums">
                {formatCataloguePaise(next.toGoPaise)} more to {next.name}
              </p>
            ) : (
              <p className="m-0 text-label text-text-secondary">You&apos;re in the top band.</p>
            )}
          </div>
        )}

        {next && progressPct !== null && (
          <div className="flex flex-col gap-2 pt-0.5">
            <div
              role="progressbar"
              aria-valuenow={progressPct}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label={`Progress to ${next.name}`}
              className="sw-rank-progress-track"
            >
              <div className="sw-rank-progress-fill" style={{ width: `${clampedPct}%` }} />
            </div>
            <span className="sr-only">{`${progressPct} percent of the way to ${next.name}`}</span>
            <p className="m-0 text-meta font-medium text-text-secondary tabular-nums">
              {progressPct}% of the way to {next.name}
            </p>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3.5 pt-1">
          {board && (
            <p className="m-0 font-sans font-semibold text-body text-text tabular-nums">
              # {board.position.toLocaleString("en-IN")} of {board.count.toLocaleString("en-IN")} in{" "}
              {band.name}
            </p>
          )}
          <Link href="/store/rank/leaderboard?board=special" className="sw-rank-outline-pill">
            <span>See the band leaderboard</span>
            <span aria-hidden="true">→</span>
          </Link>
        </div>
      </div>
    </section>
  );
}

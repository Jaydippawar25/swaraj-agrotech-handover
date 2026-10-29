import React from "react";
import { Card } from "@/components/ui/Card";
import { LinkButton } from "@/components/ui/LinkButton";
import { ProgressBar } from "@/components/ui/ProgressBar";
import { SpecialAdminBadge } from "@/components/ranks/RankBits";
import { formatCataloguePaise } from "@/lib/catalogue-price";

/**
 * M6.4 E4 — the Special admin's own card on `/store/rank` (UX §2.10): the
 * band, the caller's **own** yearly chain sales in rupees and the rupees
 * still needed for the next band (plan §7.3, Q10: on this own view only), and
 * the progress to the next band. From `GET /api/me/rank`'s
 * `specialAdminStatus`; nothing renders for anyone who isn't a Special admin.
 * M6.4 E5: "#{position} of {count} in {band}" and "See the band leaderboard".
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

/** M6.4 E5: the caller's place on their band's leaderboard (`specialAdminBoard`), or null when not on it yet. */
export interface SpecialAdminBoard {
  position: number;
  count: number;
}

export function SpecialAdminCard({ status, board }: { status: SpecialAdminStatus | null | undefined; board?: SpecialAdminBoard | null }) {
  if (!status?.specialAdmin || !status.band) return null;
  const { band, next, progressPct, chainSalesPaise } = status;
  return (
    <section aria-labelledby="special-admin-heading">
      <Card className="gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <h2 id="special-admin-heading" className="m-0 text-title text-text">
            Special admin
          </h2>
          <SpecialAdminBadge />
        </div>
        <p className="m-0 text-body font-medium text-text">{band.name} band</p>
        {!status.figuresCurrent ? (
          <p className="m-0 text-body text-text-secondary">Your yearly figures restart on 1 April.</p>
        ) : (
          <div className="flex flex-col gap-1">
            <p className="m-0 text-body text-text tabular-nums">Your chain sales this year: {formatCataloguePaise(chainSalesPaise)}</p>
            {next ? (
              <p className="m-0 text-body text-text-secondary tabular-nums">
                {formatCataloguePaise(next.toGoPaise)} more to {next.name}
              </p>
            ) : (
              <p className="m-0 text-body text-text-secondary">You&apos;re in the top band.</p>
            )}
          </div>
        )}
        {next && progressPct !== null && (
          <div className="flex flex-col gap-2">
            <ProgressBar value={progressPct} max={100} tone="gold" label={`Progress to ${next.name}`} />
            <span className="sr-only">{`${progressPct} percent of the way to ${next.name}`}</span>
            <p className="m-0 text-meta text-text-secondary tabular-nums">
              {progressPct}% of the way to {next.name}
            </p>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-3">
          {board && (
            <p className="m-0 text-body text-text tabular-nums">
              #{board.position.toLocaleString("en-IN")} of {board.count.toLocaleString("en-IN")} in {band.name}
            </p>
          )}
          <LinkButton href="/store/rank/leaderboard?board=special" variant="outline" size="sm" className="min-h-11 md:min-h-0">
            See the band leaderboard
          </LinkButton>
        </div>
      </Card>
    </section>
  );
}

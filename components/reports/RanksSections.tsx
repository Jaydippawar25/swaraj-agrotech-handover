"use client";

import React from "react";
import { ProgressBar } from "@/components/ui/ProgressBar";
import { ReportSection } from "@/components/reports/ReportSection";
import { ReportTable, type ReportColumn } from "@/components/reports/ReportTable";
import { ExportCsvButton } from "@/components/reports/ExportCsvButton";
import type { SectionState } from "@/components/reports/useReport";
import { RankBadge, RewardStatusPill } from "@/components/ranks/RankBits";
import { formatPaise } from "@/lib/money";
import type { RankReportRow, RanksReport } from "@/lib/reports/ranks-metrics";
import type { ranksSection as clientRanksSection } from "@/lib/reports/client-server";

/**
 * M6.3 — the "Ranks" report sections (UX §2.10, plan A7 Q6a), admin and
 * member. The page makes the one-section request (`useReportSection`, one per
 * section) and passes its state here, like every other section.
 */

type MyRanks = Awaited<ReturnType<typeof clientRanksSection>>;

const count = (n: number) => n.toLocaleString("en-IN");

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-meta text-text-secondary">{label}</span>
      <span className="text-title tabular-nums text-text">{value}</span>
    </div>
  );
}

const RANK_COLUMNS: ReportColumn<RankReportRow>[] = [
  { header: "Rank", value: (r) => r.name },
  { header: "Unlocked", kind: "integer", value: (r) => r.unlocked },
  { header: "Credited", kind: "money", value: (r) => r.creditedPaise },
  { header: "Handed over", kind: "integer", value: (r) => r.handedOver },
  { header: "Not approved", kind: "integer", value: (r) => r.rejected },
  { header: "Waiting", kind: "integer", value: (r) => r.waiting },
];

/** Superadmin: what ranks cost in the period (`/api/admin/reports?section=ranks`). */
export function AdminRanksSection({
  state: ranks,
  span,
  range,
}: {
  state: SectionState<RanksReport>;
  span: string;
  range: { from: string; to: string };
}) {
  return (
    <ReportSection
      id="ranks"
      level={3}
      title="Ranks"
      description="Unlocked, credited and handed over in the period."
      state={ranks}
      isEmpty={(d) => d.unlocked === 0 && d.credited.count === 0 && d.handedOver === 0 && d.rejected === 0 && d.waitingNow.count === 0}
      emptyText="No ranks unlocked in this period."
      body={(d) => (
        <div className="flex flex-col gap-3">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <Figure label="Ranks unlocked" value={count(d.unlocked)} />
            <Figure label="Money rewards credited" value={formatPaise(d.credited.amountPaise)} />
            <Figure label="Gifts handed over" value={count(d.handedOver)} />
            <Figure label="Not approved" value={count(d.rejected)} />
          </div>
          <p className="m-0 text-meta text-text-secondary tabular-nums">
            Waiting now: {count(d.waitingNow.count)} · {formatPaise(d.waitingNow.amountPaise)}
          </p>
        </div>
      )}
      table={(d) => <ReportTable caption={`Unlocks by rank, ${span}`} columns={RANK_COLUMNS} rows={d.byRank} rowKey={(r) => r.stepId} />}
      exportButton={(d, disabled) => (
        <ExportCsvButton report="rank-unlocks" label="rank unlocks" range={range} rows={d?.byRank ?? []} columns={RANK_COLUMNS} disabled={disabled} />
      )}
    />
  );
}

/** Member: their team, their rank, and what they unlocked in the period (`/api/me/reports?section=ranks`). */
export function MyRanksSection({ state: ranks }: { state: SectionState<MyRanks> }) {
  return (
    <ReportSection
      id="ranks"
      title="Ranks"
      description="Your team, your rank and what you unlocked in the period."
      state={ranks}
      isEmpty={() => false}
      emptyText=""
      body={(d) => (
        <div className="flex flex-col gap-4">
          <p className="m-0 text-body text-text tabular-nums">
            <span className="font-medium">{count(d.activeMembers)}</span> active members in your team · Rank:{" "}
            {d.rank ? d.rank.name : "No rank yet"}
          </p>
          {d.unlockedInPeriod.length > 0 ? (
            <ul className="m-0 p-0 list-none flex flex-col gap-2" aria-label="Ranks unlocked in this period">
              {d.unlockedInPeriod.map((u) => (
                <li key={u.id} className="flex flex-wrap items-center gap-2">
                  <RankBadge name={u.name} />
                  <RewardStatusPill status={u.status} />
                </li>
              ))}
            </ul>
          ) : (
            <p className="m-0 text-meta text-text-secondary">No ranks unlocked in this period.</p>
          )}
          {d.next && (
            <div className="flex flex-col gap-2">
              <ProgressBar value={Math.min(d.activeMembers, d.next.minMembers)} max={d.next.minMembers} label={`Progress to ${d.next.name}`} />
              <span className="text-meta text-text-secondary">
                {count(d.activeMembers)} / {count(d.next.minMembers)} to reach {d.next.name} · {count(d.next.toGo)} to go
              </span>
            </div>
          )}
        </div>
      )}
    />
  );
}

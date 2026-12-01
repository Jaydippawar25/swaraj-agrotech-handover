"use client";

import React, { Suspense } from "react";
import { Skeleton } from "@/components/ui/Skeleton";
import { LinkButton } from "@/components/ui/LinkButton";
import { Badge, type BadgeVariant } from "@/components/ui/Badge";
import { LineChart } from "@/components/charts/LineChart";
import { BarChart } from "@/components/charts/BarChart";
import { ReportsLayout } from "@/components/reports/ReportsLayout";
import { ReportRangeBar } from "@/components/reports/ReportRangeBar";
import { ReportSection } from "@/components/reports/ReportSection";
import { ReportTable, type ReportColumn } from "@/components/reports/ReportTable";
import { ExportCsvButton } from "@/components/reports/ExportCsvButton";
import { KpiRow, type KpiTile } from "@/components/reports/KpiRow";
import { SectionChips } from "@/components/reports/SectionChips";
import { MyRanksSection } from "@/components/reports/RanksSections";
import { useReportRange } from "@/components/reports/useReportRange";
import { useReportSection } from "@/components/reports/useReport";
import { formatPaise } from "@/lib/money";
import { formatCompactRupees } from "@/lib/charts/scale";
import { formatDateSpan } from "@/lib/reports/range";
import { hasEarlierData, partialNote, rangeContextLine, sectionQuery, seriesSummary, showSectionChips } from "@/lib/reports/ui-logic";
import type { CsvColumn } from "@/lib/reports/csv";
import type {
  buyingSection,
  earningsSection,
  ranksSection,
  sellingSection,
  summarySection,
  teamSection,
  walletSection,
} from "@/lib/reports/client-server";

/**
 * `/store/reports` — "My reports" (plan §5.1 R5; UX spec §2.4, approved with
 * changes 1, 4 and 5).
 *
 * Every number is the signed-in client's own, computed on the server
 * (`GET /api/me/reports`, SI-14); each section is its own request, in parallel.
 * The team section shows counts and totals per level only, and a level with
 * fewer than 3 members shows its member count but never its sales.
 */

type Summary = Awaited<ReturnType<typeof summarySection>>;
type Earnings = Awaited<ReturnType<typeof earningsSection>>;
type Team = Awaited<ReturnType<typeof teamSection>>;
type Selling = Awaited<ReturnType<typeof sellingSection>>;
type Wallet = Awaited<ReturnType<typeof walletSection>>;
type Buying = Awaited<ReturnType<typeof buyingSection>>;
type Ranks = Awaited<ReturnType<typeof ranksSection>>;

type SeriesRow = { key: string; label: string; from: string; to: string; rangeLabel: string; partial: boolean };

const ENDPOINT = "/api/me/reports";
const HIDDEN_TEXT = "Hidden: fewer than 3 members";
const HIDDEN_REASON = "Sales are not shown for a level with fewer than 3 members, to protect their privacy.";

const SECTIONS = [
  { id: "earnings", label: "Earnings" },
  { id: "team", label: "Team" },
  { id: "selling", label: "Selling" },
  { id: "wallet", label: "Wallet" },
  { id: "buying", label: "Buying" },
  { id: "ranks", label: "Ranks" },
];

const count = (n: number) => n.toLocaleString("en-IN");

function periodColumns<T extends SeriesRow>(): ReportColumn<T>[] {
  return [
    { header: "Period", value: (r) => r.rangeLabel },
    { header: "From", value: (r) => r.from },
    { header: "To", value: (r) => r.to },
    { header: "Partial", value: (r) => (r.partial ? "Yes" : "") },
  ];
}

function Figure({ label, value, badge }: { label: string; value: string; badge?: BadgeVariant }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-meta text-text-secondary">{badge ? <Badge variant={badge}>{label}</Badge> : label}</span>
      <span className="text-title tabular-nums text-text">{value}</span>
    </div>
  );
}

export default function MyReportsPage() {
  return (
    <Suspense
      fallback={
        <div className="flex flex-col gap-4" aria-busy="true">
          <span className="sr-only">Loading your reports</span>
          <Skeleton className="h-10 w-1/3" />
          <Skeleton className="h-24 w-full" />
        </div>
      }
    >
      <MyReports />
    </Suspense>
  );
}

function MyReports() {
  const rq = useReportRange();
  const { range, granularity } = rq;
  const span = formatDateSpan(range.from, range.to);
  const q = (section: string) => sectionQuery(section, range, granularity);
  const unit = granularity === "day" ? "day" : granularity === "week" ? "week" : "month";

  const summary = useReportSection<Summary>(ENDPOINT, q("summary"));
  const earnings = useReportSection<Earnings>(ENDPOINT, q("earnings"));
  const team = useReportSection<Team>(ENDPOINT, q("team"));
  const selling = useReportSection<Selling>(ENDPOINT, q("selling"));
  const wallet = useReportSection<Wallet>(ENDPOINT, q("wallet"));
  const buying = useReportSection<Buying>(ENDPOINT, q("buying"));
  const ranks = useReportSection<Ranks>(ENDPOINT, q("ranks"));

  const all = [summary, earnings, team, selling, wallet, buying, ranks];
  const loading = all.some((s) => s.status === "loading" || s.refreshing);
  const rangeError = all.find((s) => s.status === "rangeError");
  const capped = all.find((s) => s.status === "capped");
  const notice = rangeError
    ? rangeError.error
    : capped
    ? capped.code === "TEAM_TOO_LARGE"
      ? capped.error
      : "Some sections have too many records for one report. Choose a shorter range."
    : null;
  const context = rangeContextLine(range, granularity);

  return (
    <ReportsLayout
      title="My reports"
      description="Your sales, earnings and team for the period you choose."
      periodLine={context}
      printDisabled={loading}
      liveMessage={loading ? `Loading report for ${span}…` : `Report updated: ${context}.`}
      rangeBar={<ReportRangeBar state={rq} now={rq.now} onChange={rq.update} notice={notice} />}
      chips={showSectionChips(SECTIONS.length) ? <SectionChips sections={SECTIONS} /> : undefined}
    >
      <KpiRow
        state={summary}
        tiles={(d) => {
          const tile = (label: string, text: string, key: keyof Summary["change"], note?: React.ReactNode): KpiTile => ({
            label,
            text,
            current: d.current[key],
            previous: d.previous[key],
            ratio: d.change[key].ratio,
            note,
            unit: key === "units" ? "count" : "money",
          });
          const pending = d.current.commissionPendingPaise;
          return {
            previousLabel: formatDateSpan(d.previousRange.from, d.previousRange.to),
            previousTo: d.previousRange.to,
            dataStartDate: d.dataStartDate,
            tiles: [
              tile(
                "Commission earned",
                formatPaise(d.current.commissionEarnedPaise),
                "commissionEarnedPaise",
                d.current.commissionEarnedPaise === 0 ? undefined : pending > 0 ? `incl. ${formatPaise(pending)} pending` : "all available"
              ),
              tile("My net sales", formatPaise(d.current.netSalesPaise), "netSalesPaise"),
              tile("Packs sold", count(d.current.units), "units"),
              tile(
                "Team sales",
                formatPaise(d.current.teamSalesPaise),
                "teamSalesPaise",
                d.hiddenLevels.length > 0 ? "excl. hidden levels" : undefined
              ),
            ],
          };
        }}
        exportButton={(d, disabled) => (
          <ExportCsvButton report="my-summary" label="my summary" range={range} rows={d ? summaryRows(d) : []} columns={SUMMARY_COLUMNS} disabled={disabled} />
        )}
      />

      <ReportSection
        id="earnings"
        title="Earnings"
        description="Commission created in the period, for your own sales and your team's."
        state={earnings}
        isEmpty={(d) => d.byLevel.every((l) => l.count === 0)}
        emptyText="No commission in this period."
        body={(d) => (
          <div className="flex flex-col gap-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              <Figure label="Earned" value={formatPaise(d.earnedPaise)} />
              <Figure label="Pending" badge="warning" value={formatPaise(d.byStatus.pending.amountPaise)} />
              <Figure label="Available" badge="success" value={formatPaise(d.byStatus.available.amountPaise)} />
              <Figure label="Reversed" badge="platinum" value={formatPaise(d.byStatus.reversed.amountPaise)} />
            </div>
            <p className="m-0 text-meta text-text-muted">Pending commission is released when the order is delivered.</p>
          </div>
        )}
        chart={(d) => (
          <div className="flex flex-col gap-6">
            <LineChart
              title={`Commission earned by ${unit}`}
              summary={seriesSummary({ title: `Commission earned by ${unit}`, span, points: d.series.map((r) => ({ rangeLabel: r.rangeLabel, value: r.earnedPaise })), format: formatPaise })}
              series={d.series.map((r) => ({ key: r.key, label: r.label, rangeLabel: r.rangeLabel, value: r.earnedPaise, note: partialNote(r, granularity) }))}
              seriesName="Commission earned"
              formatValue={formatPaise}
              formatAxis={formatCompactRupees}
            />
            <BarChart
              title="Commission by level"
              summary={seriesSummary({ title: "Commission by level", span, points: d.byLevel.map((l) => ({ rangeLabel: l.label, value: l.amountPaise })), format: formatPaise, topPhrase: "led by" })}
              orientation="horizontal"
              data={d.byLevel.map((l) => ({ key: l.label, label: l.label === "You" ? "You (seller)" : l.label, value: l.amountPaise }))}
              seriesName="Commission"
              formatValue={formatPaise}
              formatAxis={formatCompactRupees}
            />
          </div>
        )}
        table={(d) => (
          <div className="flex flex-col gap-4">
            <ReportTable caption={`Commission earned by ${unit}, ${span}`} columns={EARNINGS_COLUMNS} rows={d.series} rowKey={(r) => r.key} />
            <ReportTable caption={`Commission by level, ${span}`} columns={LEVEL_COLUMNS} rows={d.byLevel} rowKey={(r) => r.label} />
          </div>
        )}
        exportButton={(d, disabled) => (
          <>
            <ExportCsvButton report="my-earnings" label="my earnings by period" range={range} rows={d?.series ?? []} columns={EARNINGS_COLUMNS} disabled={disabled} />
            <ExportCsvButton report="my-earnings-by-level" label="my earnings by level" text="Export by level" range={range} rows={d?.byLevel ?? []} columns={LEVEL_COLUMNS} disabled={disabled} />
          </>
        )}
      />

      <ReportSection
        id="team"
        title="Team"
        description="Your downline by level, and their net sales in the period. Counts and totals only — never names."
        state={team}
        isEmpty={(d) => d.totalMembers === 0}
        emptyText="You have no team members yet."
        body={(d) => (
          <div className="flex flex-col gap-2">
            <p className="m-0 text-body text-text tabular-nums">
              {count(d.totalMembers)} members · Team sales{d.hiddenLevels.length > 0 ? " (visible levels)" : ""}{" "}
              <span className="font-medium">{formatPaise(d.visibleTeamSalesPaise)}</span>
            </p>
            <p className="m-0 text-meta text-text-muted">
              Members include everyone in your downline, whatever their account status. A level with fewer than 3 members
              shows its member count only.
            </p>
            {/* M6.3 D4 (UX decision 10): ranks count every level; this report shows four. */}
            <p className="m-0 text-meta text-text-secondary">Your rank counts every level; this report shows the first four.</p>
            {/* M6.1 B6c: grow the team from here (plan R8). */}
            <LinkButton href="/store/invites" variant="outline" size="sm" className="self-start min-h-11 md:min-h-0 print:hidden">
              Invite members
            </LinkButton>
          </div>
        )}
        chart={(d) => {
          const visible = d.levels.filter((l) => l.teamSalesPaise !== null);
          return visible.length === 0 ? (
            <p className="m-0 py-6 text-body text-text-secondary">Every level has fewer than 3 members, so no team sales are shown.</p>
          ) : (
            <BarChart
              title="Team sales by level"
              summary={seriesSummary({ title: "Team sales by level (visible levels)", span, points: visible.map((l) => ({ rangeLabel: l.label, value: l.teamSalesPaise ?? 0 })), format: formatPaise, topPhrase: "led by" })}
              orientation="horizontal"
              data={visible.map((l) => ({ key: l.label, label: `${l.label} · ${count(l.members)} members`, value: l.teamSalesPaise ?? 0 }))}
              seriesName="Team net sales"
              formatValue={formatPaise}
              formatAxis={formatCompactRupees}
            />
          );
        }}
        table={(d) => (
          <ReportTable
            caption={`Team by level, ${span}${d.hiddenLevels.length > 0 ? "; team sales total covers visible levels" : ""}`}
            columns={TEAM_COLUMNS}
            rows={d.levels}
            rowKey={(r) => r.label}
          />
        )}
        exportButton={(d, disabled) => (
          <ExportCsvButton report="my-team" label="my team" range={range} rows={d?.levels ?? []} columns={TEAM_COLUMNS} disabled={disabled} />
        )}
      />

      <ReportSection
        id="selling"
        title="Selling"
        description="Your own sales, by order date."
        state={selling}
        isEmpty={(d) => d.breakdown.orders === 0}
        emptyText="No sales in this period."
        body={(d) => (
          <div className="flex flex-col gap-4">
            <p className="m-0 text-body text-text-secondary tabular-nums">
              Gross {formatPaise(d.breakdown.grossPaise)} − Refunds {formatPaise(d.breakdown.refundsPaise)} = Net{" "}
              <span className="text-text font-medium">{formatPaise(d.breakdown.netPaise)}</span> · {count(d.breakdown.units)} packs
            </p>
            {d.byNetSales.length > 0 && (
              <ReportTable caption={`My top products by net sales, ${span}`} columns={PRODUCT_COLUMNS} rows={ranked(d.byNetSales)} rowKey={(r) => r.productId} />
            )}
          </div>
        )}
        chart={(d) => (
          <LineChart
            title={`My net sales by ${unit}`}
            summary={seriesSummary({ title: `My net sales by ${unit}`, span, points: d.series.map((r) => ({ rangeLabel: r.rangeLabel, value: r.netPaise })), format: formatPaise })}
            series={d.series.map((r) => ({ key: r.key, label: r.label, rangeLabel: r.rangeLabel, value: r.netPaise, note: partialNote(r, granularity) }))}
            seriesName="Net sales"
            formatValue={formatPaise}
            formatAxis={formatCompactRupees}
          />
        )}
        table={(d) => <ReportTable caption={`My net sales by ${unit}, ${span}`} columns={SALES_COLUMNS} rows={d.series} rowKey={(r) => r.key} />}
        exportButton={(d, disabled) => (
          <>
            <ExportCsvButton report="my-sales" label="my sales by period" range={range} rows={d?.series ?? []} columns={SALES_COLUMNS} disabled={disabled} />
            <ExportCsvButton report="my-top-products-net-sales" label="my top products by net sales" text="Export by net sales" range={range} rows={d ? ranked(d.byNetSales) : []} columns={PRODUCT_COLUMNS} disabled={disabled} />
            <ExportCsvButton report="my-top-products-units" label="my top products by packs" text="Export by packs" range={range} rows={d ? ranked(d.byUnits) : []} columns={PRODUCT_COLUMNS} disabled={disabled} />
          </>
        )}
      />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <ReportSection
          id="wallet"
          title="Wallet"
          description="Money in and out of your wallet in the period."
          state={wallet}
          isEmpty={(d) => Object.values(d.byType).every((t) => t.count === 0)}
          emptyText="No wallet activity in this period."
          body={(d) => (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
              <Figure label="In" value={formatPaise(d.creditsPaise)} />
              <Figure label="Out" value={formatPaise(d.debitsPaise)} />
              <Figure label="Net" value={`${d.netPaise > 0 ? "+" : ""}${formatPaise(d.netPaise)}`} />
            </div>
          )}
          table={(d) => <ReportTable caption={`Wallet movement by type, ${span}`} columns={WALLET_COLUMNS} rows={walletRows(d)} rowKey={(r) => r.type} />}
          exportButton={(d, disabled) => (
            <ExportCsvButton report="my-wallet" label="my wallet" range={range} rows={d ? walletRows(d) : []} columns={WALLET_COLUMNS} disabled={disabled} />
          )}
        />

        <ReportSection
          id="buying"
          title="Buying"
          description="Paid orders you placed in the period."
          state={buying}
          isEmpty={(d) => d.orders === 0}
          emptyText="No purchases in this period."
          body={(d) => (
            <div className="grid grid-cols-2 gap-4">
              <Figure label="Orders" value={count(d.orders)} />
              <Figure label="Total" value={formatPaise(d.totalPaise)} />
            </div>
          )}
        />
      </div>

      <MyRanksSection state={ranks} />
    </ReportsLayout>
  );
}

// ---- tables and CSV columns (one definition feeds both) -----------------

function ranked<T>(rows: T[]): Array<T & { rank: number }> {
  return rows.map((r, i) => ({ ...r, rank: i + 1 }));
}

type EarningsRow = Earnings["series"][number];
const EARNINGS_COLUMNS: ReportColumn<EarningsRow>[] = [
  ...periodColumns<EarningsRow>(),
  { header: "Commission earned", kind: "money", value: (r) => r.earnedPaise },
];

type LevelRow = Earnings["byLevel"][number];
const LEVEL_COLUMNS: ReportColumn<LevelRow>[] = [
  { header: "Level", value: (r) => r.label },
  { header: "Pending", kind: "money", value: (r) => r.pendingPaise },
  { header: "Available", kind: "money", value: (r) => r.availablePaise },
  { header: "Reversed", kind: "money", value: (r) => r.reversedPaise },
];

type TeamRow = Team["levels"][number];
const TEAM_COLUMNS: ReportColumn<TeamRow>[] = [
  { header: "Level", value: (r) => r.label },
  { header: "Members", kind: "integer", value: (r) => r.members },
  {
    header: "Team net sales",
    kind: "money",
    // A hidden level has no number at all: the server never sends one.
    value: (r) => r.teamSalesPaise,
    display: (r) =>
      r.teamSalesPaise === null ? (
        <span className="text-text-muted">
          {HIDDEN_TEXT}
          <span className="sr-only"> {HIDDEN_REASON}</span>
        </span>
      ) : (
        formatPaise(r.teamSalesPaise)
      ),
  },
  { header: "Note", value: (r) => (r.teamSalesPaise === null ? HIDDEN_TEXT : "") },
];

type SalesRow = Selling["series"][number];
const SALES_COLUMNS: ReportColumn<SalesRow>[] = [
  ...periodColumns<SalesRow>(),
  { header: "Net sales", kind: "money", value: (r) => r.netPaise },
  { header: "Orders", kind: "integer", value: (r) => r.orders },
];

type ProductRow = Selling["byNetSales"][number] & { rank: number };
const PRODUCT_COLUMNS: ReportColumn<ProductRow>[] = [
  { header: "Rank", kind: "integer", value: (r) => r.rank },
  { header: "Product", value: (r) => r.name },
  { header: "Packs", kind: "integer", value: (r) => r.units },
  { header: "Net sales", kind: "money", value: (r) => r.netPaise },
];

const WALLET_LABEL: Record<string, string> = {
  commission: "Commission credit",
  withdrawal: "Withdrawal",
  reversal: "Payout reversal",
  rank_reward: "Rank reward",
  admin_pool: "Special admin pool",
};
type WalletTableRow = { type: string; count: number; amountPaise: number };
const WALLET_COLUMNS: ReportColumn<WalletTableRow>[] = [
  { header: "Type", value: (r) => WALLET_LABEL[r.type] ?? r.type },
  { header: "Count", kind: "integer", value: (r) => r.count },
  { header: "Amount", kind: "money", value: (r) => r.amountPaise },
];
function walletRows(d: Wallet): WalletTableRow[] {
  return Object.entries(d.byType).map(([type, v]) => ({ type, ...v }));
}

type SummaryRow = { metric: string; money: boolean; current: number; previous: number; ratio: number | null };
const SUMMARY_COLUMNS: CsvColumn<SummaryRow>[] = [
  { header: "Metric", value: (r) => r.metric },
  { header: "This period", kind: "money", value: (r) => (r.money ? r.current : null) },
  { header: "This period (count)", kind: "integer", value: (r) => (r.money ? null : r.current) },
  { header: "Previous period", kind: "money", value: (r) => (r.money ? r.previous : null) },
  { header: "Previous period (count)", kind: "integer", value: (r) => (r.money ? null : r.previous) },
  { header: "Change (%)", kind: "decimal", decimals: 1, value: (r) => (r.ratio === null ? null : r.ratio * 100) },
];
function summaryRows(d: Summary): SummaryRow[] {
  // B5b fix: with no earlier data the change is not a number, so the cell stays empty.
  const comparable = hasEarlierData(d.dataStartDate, d.previousRange.to);
  const row = (metric: string, key: keyof Summary["change"], money: boolean): SummaryRow => ({
    metric,
    money,
    current: d.current[key],
    previous: d.previous[key],
    ratio: comparable ? d.change[key].ratio : null,
  });
  return [
    row("Commission earned", "commissionEarnedPaise", true),
    { metric: "Commission pending (part of earned)", money: true, current: d.current.commissionPendingPaise, previous: d.previous.commissionPendingPaise, ratio: null },
    row("My net sales", "netSalesPaise", true),
    row("Packs sold", "units", false),
    row(d.hiddenLevels.length > 0 ? "Team sales (visible levels)" : "Team sales", "teamSalesPaise", true),
  ];
}


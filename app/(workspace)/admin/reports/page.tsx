"use client";

import React, { Suspense, useMemo, useState } from "react";
import { useWorkspace } from "@/components/workspace/WorkspaceProvider";
import { Skeleton } from "@/components/ui/Skeleton";
import { Badge, type BadgeVariant } from "@/components/ui/Badge";
import { LineChart, type ChartPoint } from "@/components/charts/LineChart";
import { BarChart } from "@/components/charts/BarChart";
import { ReportsLayout } from "@/components/reports/ReportsLayout";
import { ReportRangeBar, Segmented } from "@/components/reports/ReportRangeBar";
import { ReportSection } from "@/components/reports/ReportSection";
import { ReportTable, type ReportColumn } from "@/components/reports/ReportTable";
import { ExportCsvButton } from "@/components/reports/ExportCsvButton";
import { KpiRow, type KpiTile } from "@/components/reports/KpiRow";
import { SectionChips } from "@/components/reports/SectionChips";
import { AdminRanksSection } from "@/components/reports/RanksSections";
import type { RanksReport } from "@/lib/reports/ranks-metrics";
import { useReportRange } from "@/components/reports/useReportRange";
import { useReportSection, type SectionState } from "@/components/reports/useReport";
import { formatPaise } from "@/lib/money";
import { formatCompactCount, formatCompactRupees } from "@/lib/charts/scale";
import { formatDateSpan, type Granularity } from "@/lib/reports/range";
import { hasEarlierData, partialNote, rangeContextLine, sectionQuery, seriesSummary, showSectionChips } from "@/lib/reports/ui-logic";
import type { CsvColumn } from "@/lib/reports/csv";
import type {
  commissionsSection,
  fulfilmentSection,
  networkSection,
  payoutsSection,
  productsSection,
  salesSection,
  sellersSection,
  summarySection,
} from "@/lib/reports/admin-server";

/**
 * `/admin/reports` (plan §5.1 R3; UX spec §2.3, approved 2026-10-01).
 *
 * Each section is its own request, in parallel (approval change 2), and the
 * page shows only what the API allows the caller (SI-14): an admin's page has
 * the five operational sections; a superadmin's adds "Money flows". Every
 * number comes from the server; this page only lays out and formats.
 */

type Summary = Awaited<ReturnType<typeof summarySection>>;
type Sales = Awaited<ReturnType<typeof salesSection>>;
type Fulfilment = Awaited<ReturnType<typeof fulfilmentSection>>;
type Products = Awaited<ReturnType<typeof productsSection>>;
type Sellers = Awaited<ReturnType<typeof sellersSection>>;
type Network = Awaited<ReturnType<typeof networkSection>>;
type Commissions = Awaited<ReturnType<typeof commissionsSection>>;
type Payouts = Awaited<ReturnType<typeof payoutsSection>>;

type SeriesRow = { key: string; label: string; from: string; to: string; rangeLabel: string; partial: boolean };

const ENDPOINT = "/api/admin/reports";

const OPERATIONAL = [
  { id: "sales", label: "Sales" },
  { id: "fulfilment", label: "Fulfilment" },
  { id: "products", label: "Products" },
  { id: "sellers", label: "Sellers" },
  { id: "network", label: "Network" },
];
const MONEY = [
  { id: "commissions", label: "Commissions" },
  { id: "payouts", label: "Payouts" },
  { id: "ranks", label: "Ranks" },
];

const count = (n: number) => n.toLocaleString("en-IN");

/** The period columns every per-bucket table and CSV starts with. */
function periodColumns<T extends SeriesRow>(): ReportColumn<T>[] {
  return [
    { header: "Period", value: (r) => r.rangeLabel },
    { header: "From", value: (r) => r.from },
    { header: "To", value: (r) => r.to },
    { header: "Partial", value: (r) => (r.partial ? "Yes" : "") },
  ];
}

function toPoints<T extends SeriesRow>(rows: T[], value: (r: T) => number, g: Granularity): ChartPoint[] {
  return rows.map((r) => ({ key: r.key, label: r.label, rangeLabel: r.rangeLabel, value: value(r), note: partialNote(r, g) }));
}

function Figure({ label, value, badge }: { label: string; value: string; badge?: BadgeVariant }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-meta text-text-secondary">{badge ? <Badge variant={badge}>{label}</Badge> : label}</span>
      <span className="text-title tabular-nums text-text">{value}</span>
    </div>
  );
}

function Figures({ children }: { children: React.ReactNode }) {
  return <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">{children}</div>;
}

export default function AdminReportsPage() {
  return (
    <Suspense
      fallback={
        <div className="flex flex-col gap-4" aria-busy="true">
          <span className="sr-only">Loading reports</span>
          <Skeleton className="h-10 w-1/3" />
          <Skeleton className="h-24 w-full" />
        </div>
      }
    >
      <AdminReports />
    </Suspense>
  );
}

function AdminReports() {
  const { isSuperadmin } = useWorkspace();
  const rq = useReportRange();
  const { range, granularity } = rq;
  const span = formatDateSpan(range.from, range.to);
  const q = (section: string, allowed = true) => (allowed ? sectionQuery(section, range, granularity) : null);

  const summary = useReportSection<Summary>(ENDPOINT, q("summary"));
  const sales = useReportSection<Sales>(ENDPOINT, q("sales"));
  const fulfilment = useReportSection<Fulfilment>(ENDPOINT, q("fulfilment"));
  const products = useReportSection<Products>(ENDPOINT, q("products"));
  const sellers = useReportSection<Sellers>(ENDPOINT, q("sellers"));
  const network = useReportSection<Network>(ENDPOINT, q("network"));
  const commissions = useReportSection<Commissions>(ENDPOINT, q("commissions", isSuperadmin));
  const payouts = useReportSection<Payouts>(ENDPOINT, q("payouts", isSuperadmin));
  const ranks = useReportSection<RanksReport>(ENDPOINT, q("ranks", isSuperadmin));

  const [productView, setProductView] = useState<"net" | "units">("net");

  const all: SectionState<unknown>[] = [summary, sales, fulfilment, products, sellers, network, commissions, payouts, ranks];
  const active = all.filter((s) => s.status !== "idle" && s.status !== "forbidden");
  const loading = active.some((s) => s.status === "loading" || s.refreshing);
  const rangeError = active.find((s) => s.status === "rangeError");
  const capped = active.some((s) => s.status === "capped");
  const notice = rangeError
    ? rangeError.error
    : capped
    ? "Some sections have too many records for one report. Choose a shorter range."
    : null;

  const moneyVisible = isSuperadmin && [commissions, payouts, ranks].some((s) => s.status !== "forbidden");
  const chipSections = useMemo(() => [...OPERATIONAL, ...(moneyVisible ? MONEY : [])], [moneyVisible]);
  const context = rangeContextLine(range, granularity);
  const unit = granularity === "day" ? "day" : granularity === "week" ? "week" : "month";

  return (
    <ReportsLayout
      title="Reports"
      description="Sales, fulfilment and network activity for the period you choose."
      periodLine={context}
      roleLine={isSuperadmin ? "Superadmin view" : "Admin view"}
      printDisabled={loading}
      liveMessage={loading ? `Loading report for ${span}…` : `Report updated: ${context}.`}
      rangeBar={<ReportRangeBar state={rq} now={rq.now} onChange={rq.update} notice={notice} />}
      chips={showSectionChips(chipSections.length) ? <SectionChips sections={chipSections} /> : undefined}
    >
      <SummaryRow state={summary} range={range} />

      <ReportSection
        id="sales"
        title="Sales"
        description="By order date. Net sales are paid orders; refunded orders count as orders but not as sales."
        state={sales}
        isEmpty={(d) => d.series.every((p) => p.orders === 0)}
        emptyText="No orders in this period."
        body={(d) => (
          <p className="m-0 text-body text-text-secondary tabular-nums">
            Gross {formatPaise(d.breakdown.grossPaise)} − Refunds {formatPaise(d.breakdown.refundsPaise)} = Net{" "}
            <span className="text-text font-medium">{formatPaise(d.breakdown.netPaise)}</span> · Delivered{" "}
            {formatPaise(d.breakdown.deliveredPaise)}
          </p>
        )}
        chart={(d) => {
          const prevName = `Previous period (${formatDateSpan(d.previous.from, d.previous.to)})`;
          const points = toPoints(d.series, (r) => r.netPaise, granularity);
          return (
            <div className="flex flex-col gap-6">
              <LineChart
                title={`Net sales by ${unit}`}
                summary={seriesSummary({ title: `Net sales by ${unit}`, span, points: d.series.map((r) => ({ rangeLabel: r.rangeLabel, value: r.netPaise })), format: formatPaise })}
                series={points}
                previous={d.previous.series.map((r) => ({ key: r.key, label: r.label, rangeLabel: r.rangeLabel, value: r.netPaise }))}
                seriesName="Net sales"
                previousName={prevName}
                formatValue={formatPaise}
                formatAxis={formatCompactRupees}
              />
              <BarChart
                title={`Orders by ${unit}`}
                summary={seriesSummary({ title: `Orders by ${unit}`, span, points: d.series.map((r) => ({ rangeLabel: r.rangeLabel, value: r.orders })), format: count })}
                orientation="vertical"
                data={d.series.map((r) => ({ key: r.key, label: r.label, rangeLabel: r.rangeLabel, value: r.orders, note: partialNote(r, granularity) }))}
                seriesName="Orders"
                formatValue={count}
                formatAxis={formatCompactCount}
              />
            </div>
          );
        }}
        table={(d) => <ReportTable caption={`Net sales and orders by ${unit}, ${span}`} columns={SALES_COLUMNS} rows={d.series} rowKey={(r) => r.key} />}
        exportButton={(d, disabled) => (
          <ExportCsvButton report="sales" label="sales" range={range} rows={d?.series ?? []} columns={SALES_COLUMNS} disabled={disabled} />
        )}
      />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <ReportSection
          id="fulfilment"
          title="Fulfilment"
          description="Paid orders placed in the period, by delivery status."
          state={fulfilment}
          isEmpty={(d) => d.counts.pending + d.counts.shipped + d.counts.delivered === 0}
          emptyText="No paid orders in this period."
          body={(d) => (
            <div className="flex flex-col gap-4">
              <Figures>
                <Figure label="Pending" badge="warning" value={count(d.counts.pending)} />
                <Figure label="Shipped" badge="silver" value={count(d.counts.shipped)} />
                <Figure label="Delivered" badge="success" value={count(d.counts.delivered)} />
              </Figures>
              <dl className="m-0 grid grid-cols-1 sm:grid-cols-2 gap-3 text-body">
                <div>
                  <dt className="text-meta text-text-secondary">Order → shipped (average)</dt>
                  <dd className="m-0 text-text tabular-nums">
                    {d.timings.avgOrderToShippedDays === null ? "No shipped orders yet" : `${d.timings.avgOrderToShippedDays} days`}
                    <span className="text-meta text-text-muted"> · {count(d.timings.orderToShippedSamples)} orders</span>
                  </dd>
                </div>
                <div>
                  <dt className="text-meta text-text-secondary">Shipped → delivered (average)</dt>
                  <dd className="m-0 text-text tabular-nums">
                    {d.timings.avgShippedToDeliveredDays === null ? "No deliveries yet" : `${d.timings.avgShippedToDeliveredDays} days`}
                    <span className="text-meta text-text-muted"> · {count(d.timings.shippedToDeliveredSamples)} orders</span>
                  </dd>
                </div>
              </dl>
              <p className="m-0 text-meta text-text-muted">Measured from the order date: no payment time is recorded.</p>
            </div>
          )}
          exportButton={(d, disabled) => (
            <ExportCsvButton report="fulfilment" label="fulfilment" range={range} rows={d ? fulfilmentRows(d) : []} columns={FULFILMENT_COLUMNS} disabled={disabled} />
          )}
        />

        <ReportSection
          id="network"
          title="Network"
          description="New clients by sign-up date; client totals as of today."
          state={network}
          isEmpty={() => false}
          emptyText=""
          body={(d) => (
            <Figures>
              <Figure label="New clients" value={count(d.newClients)} />
              <Figure label="Active clients" value={count(d.activeClients)} />
              <Figure label="Suspended" value={count(d.suspendedClients)} />
            </Figures>
          )}
          chart={(d) =>
            d.newClients === 0 ? (
              <p className="m-0 py-6 text-body text-text-secondary">No new clients in this period.</p>
            ) : (
              <BarChart
                title={`New clients by ${unit}`}
                summary={seriesSummary({ title: `New clients by ${unit}`, span, points: d.series.map((r) => ({ rangeLabel: r.rangeLabel, value: r.newClients })), format: count })}
                orientation="vertical"
                data={d.series.map((r) => ({ key: r.key, label: r.label, rangeLabel: r.rangeLabel, value: r.newClients, note: partialNote(r, granularity) }))}
                seriesName="New clients"
                formatValue={count}
                formatAxis={formatCompactCount}
              />
            )
          }
          table={(d) => <ReportTable caption={`New clients by ${unit}, ${span}`} columns={NETWORK_COLUMNS} rows={d.series} rowKey={(r) => r.key} />}
          exportButton={(d, disabled) => (
            <ExportCsvButton report="new-clients" label="new clients" range={range} rows={d?.series ?? []} columns={NETWORK_COLUMNS} disabled={disabled} />
          )}
        />
      </div>

      <ReportSection
        id="products"
        title="Products"
        description="Top 10, paid orders only."
        state={products}
        isEmpty={(d) => d.byUnits.length === 0}
        emptyText="No products sold in this period."
        body={() => (
          <Segmented
            label="Rank products by"
            options={[
              { value: "net", label: "By net sales" },
              { value: "units", label: "By packs" },
            ]}
            value={productView}
            onChange={setProductView}
          />
        )}
        chart={(d) => {
          const list = productView === "net" ? d.byNetSales : d.byUnits;
          const fmt = productView === "net" ? formatPaise : count;
          const title = productView === "net" ? "Top products by net sales" : "Top products by packs";
          return (
            <BarChart
              title={title}
              summary={seriesSummary({ title, span, points: list.map((p) => ({ rangeLabel: p.name, value: productView === "net" ? p.netPaise : p.units })), format: fmt, total: false, topPhrase: "led by" })}
              orientation="horizontal"
              data={list.map((p) => ({ key: p.productId, label: p.name, value: productView === "net" ? p.netPaise : p.units }))}
              seriesName={productView === "net" ? "Net sales" : "Packs"}
              formatValue={fmt}
              formatAxis={productView === "net" ? formatCompactRupees : formatCompactCount}
              maxBars={10}
            />
          );
        }}
        table={(d) => (
          <ReportTable
            caption={`Top products ${productView === "net" ? "by net sales" : "by packs"}, ${span}`}
            columns={PRODUCT_COLUMNS}
            rows={ranked(productView === "net" ? d.byNetSales : d.byUnits)}
            rowKey={(r) => r.productId}
          />
        )}
        exportButton={(d, disabled) => (
          <>
            <ExportCsvButton
              report="top-products-net-sales"
              label="top products by net sales"
              text="Export by net sales"
              range={range}
              rows={d ? ranked(d.byNetSales) : []}
              columns={PRODUCT_COLUMNS}
              disabled={disabled}
            />
            <ExportCsvButton
              report="top-products-units"
              label="top products by packs"
              text="Export by packs"
              range={range}
              rows={d ? ranked(d.byUnits) : []}
              columns={PRODUCT_COLUMNS}
              disabled={disabled}
            />
          </>
        )}
      />

      <ReportSection
        id="sellers"
        title="Sellers"
        description="Top 10 by net sales."
        state={sellers}
        isEmpty={(d) => d.top.length === 0}
        emptyText="No sales in this period."
        table={(d) => <ReportTable caption={`Top sellers by net sales, ${span}`} columns={SELLER_COLUMNS} rows={ranked(d.top)} rowKey={(r) => r.sellerId} />}
        exportButton={(d, disabled) => (
          <ExportCsvButton report="top-sellers" label="top sellers" range={range} rows={d ? ranked(d.top) : []} columns={SELLER_COLUMNS} disabled={disabled} />
        )}
      />

      {moneyVisible && (
        <section aria-labelledby="money-flows" className="flex flex-col gap-6 pt-2">
          <div>
            <h2 id="money-flows" className="m-0 text-title text-text">
              Money flows
            </h2>
            <p className="m-0 mt-1 text-meta text-text-secondary">Superadmin only.</p>
          </div>

          <ReportSection
            id="commissions"
            level={3}
            title="Commissions"
            description="Created in the period, in every status."
            state={commissions}
            isEmpty={(d) => d.totalPaise === 0 && d.byPosition.every((p) => p.count === 0)}
            emptyText="No commission in this period."
            body={(d) => (
              <div className="flex flex-col gap-4">
                <Figures>
                  <Figure label="Total" value={formatPaise(d.totalPaise)} />
                  <Figure label="Pending" badge="warning" value={formatPaise(d.byStatus.pending.amountPaise)} />
                  <Figure label="Available" badge="success" value={formatPaise(d.byStatus.available.amountPaise)} />
                  <Figure label="Reversed" badge="platinum" value={formatPaise(d.byStatus.reversed.amountPaise)} />
                </Figures>
                <div className="flex flex-wrap gap-2 print:hidden">
                  <ExportCsvButton report="commissions-by-level" label="commissions by level" text="Export by level" range={range} rows={d.byPosition} columns={LEVEL_COLUMNS} />
                  <ExportCsvButton report="commissions-by-status" label="commissions by status" text="Export by status" range={range} rows={statusRows(d.byStatus)} columns={STATUS_COLUMNS} />
                </div>
              </div>
            )}
            chart={(d) => (
              <div className="flex flex-col gap-6">
                <LineChart
                  title={`Commission by ${unit}`}
                  summary={seriesSummary({ title: `Commission by ${unit}`, span, points: d.series.map((r) => ({ rangeLabel: r.rangeLabel, value: r.amountPaise })), format: formatPaise })}
                  series={toPoints(d.series, (r) => r.amountPaise, granularity)}
                  seriesName="Commission"
                  formatValue={formatPaise}
                  formatAxis={formatCompactRupees}
                />
                <BarChart
                  title="Commission by level"
                  summary={seriesSummary({ title: "Commission by level", span, points: d.byPosition.map((p) => ({ rangeLabel: p.label, value: p.amountPaise })), format: formatPaise, topPhrase: "led by" })}
                  orientation="horizontal"
                  data={d.byPosition.map((p) => ({ key: p.label, label: p.label, value: p.amountPaise }))}
                  seriesName="Commission"
                  formatValue={formatPaise}
                  formatAxis={formatCompactRupees}
                />
              </div>
            )}
            table={(d) => (
              <div className="flex flex-col gap-4">
                <ReportTable caption={`Commission by ${unit}, ${span}`} columns={AMOUNT_SERIES_COLUMNS("Commission")} rows={d.series} rowKey={(r) => r.key} />
                <ReportTable caption={`Commission by level, ${span}`} columns={LEVEL_COLUMNS} rows={d.byPosition} rowKey={(r) => r.label} />
              </div>
            )}
            exportButton={(d, disabled) => (
              <ExportCsvButton report="commissions" label="commissions by period" range={range} rows={d?.series ?? []} columns={AMOUNT_SERIES_COLUMNS("Commission")} disabled={disabled} />
            )}
          />

          <ReportSection
            id="payouts"
            level={3}
            title="Payouts"
            description="Requested in the period, in every status."
            state={payouts}
            isEmpty={(d) => d.totalPaise === 0 && Object.values(d.byStatus).every((s) => s.count === 0)}
            emptyText="No payout requests in this period."
            body={(d) => (
              <div className="flex flex-col gap-4">
                <Figures>
                  <Figure label="Requested" badge="warning" value={formatPaise(d.byStatus.requested.amountPaise)} />
                  <Figure label="Approved" badge="silver" value={formatPaise(d.byStatus.approved.amountPaise)} />
                  <Figure label="Completed" badge="success" value={formatPaise(d.byStatus.completed.amountPaise)} />
                  <Figure label="Rejected" badge="platinum" value={formatPaise(d.byStatus.rejected.amountPaise)} />
                </Figures>
                <div className="print:hidden">
                  <ExportCsvButton report="payouts-by-status" label="payouts by status" text="Export by status" range={range} rows={statusRows(d.byStatus)} columns={STATUS_COLUMNS} />
                </div>
              </div>
            )}
            chart={(d) => (
              <BarChart
                title={`Payouts requested by ${unit}`}
                summary={seriesSummary({ title: `Payouts requested by ${unit}`, span, points: d.series.map((r) => ({ rangeLabel: r.rangeLabel, value: r.amountPaise })), format: formatPaise })}
                orientation="vertical"
                data={d.series.map((r) => ({ key: r.key, label: r.label, rangeLabel: r.rangeLabel, value: r.amountPaise, note: partialNote(r, granularity) }))}
                seriesName="Requested"
                formatValue={formatPaise}
                formatAxis={formatCompactRupees}
              />
            )}
            table={(d) => <ReportTable caption={`Payouts requested by ${unit}, ${span}`} columns={AMOUNT_SERIES_COLUMNS("Requested")} rows={d.series} rowKey={(r) => r.key} />}
            exportButton={(d, disabled) => (
              <ExportCsvButton report="payouts" label="payouts by period" range={range} rows={d?.series ?? []} columns={AMOUNT_SERIES_COLUMNS("Requested")} disabled={disabled} />
            )}
          />

          <AdminRanksSection state={ranks} span={span} range={range} />
        </section>
      )}
    </ReportsLayout>
  );
}

// ---- KPI row (the `summary` section) ------------------------------------

function SummaryRow({ state, range }: { state: SectionState<Summary>; range: { from: string; to: string } }) {
  return (
    <KpiRow
      state={state}
      tiles={(d) => {
        // B5b fix: the change line handles every case itself ("no earlier data",
        // "up from ₹0 …", "down to ₹0 …"), so no tile replaces it.
        const tile = (label: string, text: string, key: keyof Summary["change"], unit: "money" | "count"): KpiTile => ({
          label,
          text,
          current: d.current[key],
          previous: d.previous[key],
          ratio: d.change[key].ratio,
          unit,
        });
        return {
          previousLabel: formatDateSpan(d.previousRange.from, d.previousRange.to),
          previousTo: d.previousRange.to,
          dataStartDate: d.dataStartDate,
          tiles: [
            tile("Net sales", formatPaise(d.current.netPaise), "netPaise", "money"),
            tile("Orders", count(d.current.orders), "orders", "count"),
            tile("Average order value", d.current.aovPaise === null ? "—" : formatPaise(d.current.aovPaise), "aovPaise", "money"),
            tile("Packs sold", count(d.current.units), "units", "count"),
          ],
        };
      }}
      exportButton={(d, disabled) => (
        <ExportCsvButton report="summary" label="summary" range={range} rows={d ? summaryRows(d) : []} columns={SUMMARY_COLUMNS} disabled={disabled} />
      )}
    />
  );
}

// ---- tables and CSV columns (one definition feeds both) -----------------

type SalesRow = Sales["series"][number];
const SALES_COLUMNS: ReportColumn<SalesRow>[] = [
  ...periodColumns<SalesRow>(),
  { header: "Net sales", kind: "money", value: (r) => r.netPaise },
  { header: "Orders", kind: "integer", value: (r) => r.orders },
];

type NetworkRow = Network["series"][number];
const NETWORK_COLUMNS: ReportColumn<NetworkRow>[] = [
  ...periodColumns<NetworkRow>(),
  { header: "New clients", kind: "integer", value: (r) => r.newClients },
];

type AmountRow = Commissions["series"][number];
const AMOUNT_SERIES_COLUMNS = (header: string): ReportColumn<AmountRow>[] => [
  ...periodColumns<AmountRow>(),
  { header, kind: "money", value: (r) => r.amountPaise },
];

function ranked<T>(rows: T[]): Array<T & { rank: number }> {
  return rows.map((r, i) => ({ ...r, rank: i + 1 }));
}

type ProductRow = Products["byUnits"][number] & { rank: number };
const PRODUCT_COLUMNS: ReportColumn<ProductRow>[] = [
  { header: "Rank", kind: "integer", value: (r) => r.rank },
  { header: "Product", value: (r) => r.name },
  { header: "Packs", kind: "integer", value: (r) => r.units },
  { header: "Net sales", kind: "money", value: (r) => r.netPaise },
];

type SellerRow = Sellers["top"][number] & { rank: number };
const SELLER_COLUMNS: ReportColumn<SellerRow>[] = [
  { header: "Rank", kind: "integer", value: (r) => r.rank },
  { header: "Seller", value: (r) => r.name ?? `Unknown seller (${r.sellerId.slice(0, 8)})` },
  { header: "Orders", kind: "integer", value: (r) => r.orders },
  { header: "Packs", kind: "integer", value: (r) => r.units },
  { header: "Net sales", kind: "money", value: (r) => r.netPaise },
];

type LevelRow = Commissions["byPosition"][number];
const LEVEL_COLUMNS: ReportColumn<LevelRow>[] = [
  { header: "Level", value: (r) => r.label },
  { header: "Count", kind: "integer", value: (r) => r.count },
  { header: "Amount", kind: "money", value: (r) => r.amountPaise },
];

type StatusRow = { status: string; count: number; amountPaise: number };
const STATUS_COLUMNS: CsvColumn<StatusRow>[] = [
  { header: "Status", value: (r) => r.status },
  { header: "Count", kind: "integer", value: (r) => r.count },
  { header: "Amount", kind: "money", value: (r) => r.amountPaise },
];
function statusRows(byStatus: Record<string, { count: number; amountPaise: number }>): StatusRow[] {
  return Object.entries(byStatus).map(([status, v]) => ({ status, ...v }));
}

type FulfilmentRow = { measure: string; orders: number | null; days: string };
const FULFILMENT_COLUMNS: CsvColumn<FulfilmentRow>[] = [
  { header: "Measure", value: (r) => r.measure },
  { header: "Orders", kind: "integer", value: (r) => r.orders },
  { header: "Days", value: (r) => r.days },
];
function fulfilmentRows(d: Fulfilment): FulfilmentRow[] {
  const t = d.timings;
  return [
    { measure: "Pending", orders: d.counts.pending, days: "" },
    { measure: "Shipped", orders: d.counts.shipped, days: "" },
    { measure: "Delivered", orders: d.counts.delivered, days: "" },
    { measure: "Avg order → shipped", orders: t.orderToShippedSamples, days: t.avgOrderToShippedDays === null ? "" : String(t.avgOrderToShippedDays) },
    { measure: "Avg shipped → delivered", orders: t.shippedToDeliveredSamples, days: t.avgShippedToDeliveredDays === null ? "" : String(t.avgShippedToDeliveredDays) },
  ];
}

type SummaryRow = { metric: string; money: boolean; current: number | null; previous: number | null; ratio: number | null };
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
    row("Gross sales", "grossPaise", true),
    row("Refunds", "refundsPaise", true),
    row("Net sales", "netPaise", true),
    row("Delivered sales", "deliveredPaise", true),
    row("Orders", "orders", false),
    row("Average order value", "aovPaise", true),
    row("Packs sold", "units", false),
  ];
}

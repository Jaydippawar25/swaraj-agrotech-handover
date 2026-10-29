/**
 * M6.3 D6, M6.4 E4 — view logic for the Special admin pool page (UX §2.8,
 * §2.9). Pure: no React, no Firebase; tested in
 * `tests/m63.admin-pool-ui-logic.test.ts`.
 *
 * M6.4 E4: the monthly run's preview helpers are gone (monthly runs are
 * read-only); the yearly ones replace them.
 */

import { formatCataloguePaise } from "@/lib/catalogue-price";
import { bpToPercent, bpToShare, rupeesToPaise } from "@/lib/admin-pool/config";
import { fyLabel, fyRangeLabel } from "@/lib/fy";

export const rupees = (paise: number) => formatCataloguePaise(paise);

export interface YearInputs {
  fy: string;
  netProfit: string;
}

export interface StoredYear {
  fy: string;
  status: "draft" | "approved" | "closed";
  netProfitPaise: number | null;
  version: number;
  preview: { payTotalPaise: number; recipients: unknown[] } | null;
}

/**
 * The preview's state against what the form holds now (UX §2.9):
 * - `none`: no preview stored yet (or the year isn't a draft);
 * - `stale`: the form differs from the saved draft (figures out of date;
 *   Approve disabled until "Update preview");
 * - `fresh`: the stored preview matches the form.
 */
export function yearPreviewState(year: StoredYear | null, inputs: YearInputs): "none" | "fresh" | "stale" {
  if (!year || year.status !== "draft") return "none";
  const profit = rupeesToPaise(inputs.netProfit);
  const same = year.fy === inputs.fy && profit.ok && profit.value === year.netProfitPaise;
  if (!same) return "stale";
  return year.preview ? "fresh" : "none";
}

/** Approve is offered only for a fresh preview with someone to pay. */
export function canApproveYear(year: StoredYear | null, inputs: YearInputs): boolean {
  return yearPreviewState(year, inputs) === "fresh" && (year?.preview?.recipients.length ?? 0) > 0 && (year?.preview?.payTotalPaise ?? 0) > 0;
}

/** The year select's option: "FY 2025–26 (1 Apr 2025 – 31 Mar 2026)". */
export function fyOptionLabel(fy: string): string {
  return `${fyLabel(fy)} (${fyRangeLabel(fy)})`;
}

/** The Pool stat: "₹1,23,456.70 (10% of ₹12,34,567)". */
export function poolStatText(netProfitPaise: number, poolBp: number, poolPaise: number): string {
  return `${rupees(poolPaise)} (${bpToShare(poolBp)}% of ${rupees(netProfitPaise)})`;
}

/** "Approve and pay ₹1,04,938.17 for FY 2025–26". */
export function yearApproveButtonText(payTotalPaise: number, fy: string): string {
  return `Approve and pay ${rupees(payTotalPaise)} for ${fyLabel(fy)}`;
}

/** "Pay the FY 2025–26 pool?" */
export function yearConfirmTitle(fy: string): string {
  return `Pay the ${fyLabel(fy)} pool?`;
}

/** UX §2.9's confirm body, with the paid, the people, the bands and what the company keeps. */
export function yearConfirmBodyText(payTotalPaise: number, n: number, bands: number, keptPaise: number): string {
  return `${rupees(payTotalPaise)} will be paid to ${n} Special ${n === 1 ? "admin" : "admins"} in ${bands} ${bands === 1 ? "band" : "bands"}. ${rupees(keptPaise)} stays with the company. Each wallet is credited at once, and this year is then locked: it can't be changed or paid again.`;
}

/** "Range 6.00–8.00%" (the monthly runs' history entries). */
export function rangeText(minBp: number, maxBp: number): string {
  return `${bpToPercent(minBp)}–${bpToPercent(maxBp)}%`;
}

type BandSide = { id: string; name: string; minChainSalesPaise: number; allocationBp: number };

type Side = {
  minBp?: number;
  maxBp?: number;
  minLifetimeSalesPaise?: number;
  poolBp?: number;
  minChainSalesPaise?: number;
  bands?: BandSide[];
  manual?: Array<{ uid: string; action: string; reason: string }>;
} | null;

/**
 * The change lines for the yearly settings (UX §2.8): the confirm dialogs and
 * the history share them. "Pool 10% → 12%", "Threshold ₹1 → ₹100",
 * "Renamed Rank 2 → Silver", "Silver minimum ₹10,001 → ₹12,001",
 * "Rank 3 share 20% → 25%"; and "… set to …" the first time.
 */
export function describeYearlySettingsChange(before: Side, after: Side): string[] {
  const lines: string[] = [];
  const b = before ?? {};
  const a = after ?? {};
  if (a.poolBp !== undefined) {
    if (b.poolBp === undefined) lines.push(`Pool set to ${bpToShare(a.poolBp)}%`);
    else if (b.poolBp !== a.poolBp) lines.push(`Pool ${bpToShare(b.poolBp)}% → ${bpToShare(a.poolBp)}%`);
  }
  if (a.minChainSalesPaise !== undefined) {
    if (b.minChainSalesPaise === undefined) lines.push(`Threshold set to ${rupees(a.minChainSalesPaise)}`);
    else if (b.minChainSalesPaise !== a.minChainSalesPaise) lines.push(`Threshold ${rupees(b.minChainSalesPaise)} → ${rupees(a.minChainSalesPaise)}`);
  }
  if (a.bands) {
    if (!b.bands) {
      lines.push(`Bands set to ${a.bands.map((x) => `${x.name} from ${rupees(x.minChainSalesPaise)} (${bpToShare(x.allocationBp)}%)`).join(", ")}`);
    } else {
      for (const nb of a.bands) {
        const ob = b.bands.find((x) => x.id === nb.id);
        if (!ob) continue;
        if (ob.name !== nb.name) lines.push(`Renamed ${ob.name} → ${nb.name}`);
        if (ob.minChainSalesPaise !== nb.minChainSalesPaise) lines.push(`${nb.name} minimum ${rupees(ob.minChainSalesPaise)} → ${rupees(nb.minChainSalesPaise)}`);
        if (ob.allocationBp !== nb.allocationBp) lines.push(`${nb.name} share ${bpToShare(ob.allocationBp)}% → ${bpToShare(nb.allocationBp)}%`);
      }
    }
  }
  return lines;
}

/**
 * One history entry's lines (UX §2.6.5, §2.8, §7): the monthly range and the
 * sales rule (entries before M6.4), the yearly pool, threshold and bands, and
 * who was added to, kept out of, or removed from the hand list.
 */
export function describePoolChange(before: Side, after: Side, names: Record<string, string>, reason?: string): string[] {
  const lines: string[] = [];
  const b = before ?? {};
  const a = after ?? {};
  const name = (uid: string) => names[uid] ?? uid;
  if (b.minBp !== undefined && a.minBp !== undefined && (b.minBp !== a.minBp || b.maxBp !== a.maxBp)) {
    lines.push(`Range ${rangeText(b.minBp, b.maxBp ?? b.minBp)} → ${rangeText(a.minBp, a.maxBp ?? a.minBp)}`);
  } else if (b.minBp === undefined && a.minBp !== undefined) {
    lines.push(`Range set to ${rangeText(a.minBp, a.maxBp ?? a.minBp)}`);
  }
  if (b.minLifetimeSalesPaise !== undefined && a.minLifetimeSalesPaise !== undefined && b.minLifetimeSalesPaise !== a.minLifetimeSalesPaise) {
    lines.push(`Sales rule ${rupees(b.minLifetimeSalesPaise)} → ${rupees(a.minLifetimeSalesPaise)}`);
  } else if (b.minLifetimeSalesPaise === undefined && a.minLifetimeSalesPaise !== undefined) {
    lines.push(`Sales rule set to ${rupees(a.minLifetimeSalesPaise)}`);
  }
  lines.push(...describeYearlySettingsChange(before, after));
  const bm = b.manual ?? [];
  const am = a.manual ?? [];
  for (const e of am) {
    if (bm.some((x) => x.uid === e.uid)) continue;
    lines.push(e.action === "include" ? `Added ${name(e.uid)} to the pool: "${e.reason}"` : `Kept ${name(e.uid)} out of the pool: "${e.reason}"`);
  }
  for (const e of bm) {
    if (am.some((x) => x.uid === e.uid)) continue;
    lines.push(`Removed ${name(e.uid)} from the list: "${reason ?? ""}"`);
  }
  return lines;
}

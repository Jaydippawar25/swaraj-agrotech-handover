"use client";

import React, { useMemo, useState } from "react";
import { AdminHeroBanner } from "@/components/layout/AdminHeroBanner";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { Toast } from "@/components/ui/Toast";

/**
 * Standalone Sizes & Pricing Reverse Formula Calculator.
 *
 * Intentionally independent of Add Product / catalogue APIs / Firestore:
 * nothing typed here modifies any product or saved configuration.
 *
 * Forward formula:
 *   subtotal     = base * (1 + (profit% + commission% + yearly% + rewards% + transport%) / 100)
 *   gstAmount    = subtotal * (gst% / 100)
 *   sellingPrice = subtotal + gstAmount
 *
 * Reverse formula (Selling Price -> Base Price):
 *   subtotal     = sellingPrice / (1 + gst% / 100)
 *   gstAmount    = sellingPrice - subtotal
 *   base         = subtotal / (1 + totalMarginPct / 100)
 */

interface CalculatorRow {
  key: string;
  quantity: string;
  unit: string;
  sellingPriceText: string;
  profitPercent: string;
  commissionPercent: string;
  yearlyPercent: string;
  rewardsPercent: string;
  transportPercent: string;
  gstPercent: string;
}

const MAX_ROWS = 10;
const GST_PRESETS = ["0", "5", "12", "18", "40"] as const;
const UNIT_OPTIONS = ["g", "kg", "ml", "L", "pack", "unit"] as const;

let rowCounter = 1;

function createRow(sellingPriceText = ""): CalculatorRow {
  rowCounter += 1;
  return {
    key: `calc-row-${rowCounter}`,
    quantity: "",
    unit: "",
    sellingPriceText,
    profitPercent: "50",
    commissionPercent: "20",
    yearlyPercent: "10",
    rewardsPercent: "5",
    transportPercent: "5",
    gstPercent: "0",
  };
}

function parseNonNeg(raw: string): number {
  const n = parseFloat(raw);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function computeReversePricing(row: CalculatorRow) {
  const sellingPrice = parseNonNeg(row.sellingPriceText);
  const pPct = parseNonNeg(row.profitPercent);
  const cPct = parseNonNeg(row.commissionPercent);
  const yPct = parseNonNeg(row.yearlyPercent);
  const rPct = parseNonNeg(row.rewardsPercent);
  const tPct = parseNonNeg(row.transportPercent);
  const gstPct = parseNonNeg(row.gstPercent);

  const totalMarginPct = pPct + cPct + yPct + rPct + tPct;
  const gstFactor = 1 + gstPct / 100;
  const marginFactor = 1 + totalMarginPct / 100;

  const subtotal = sellingPrice / gstFactor;
  const gstAmount = sellingPrice - subtotal;
  const base = subtotal / marginFactor;

  const profit = base * (pPct / 100);
  const commission = base * (cPct / 100);
  const yearly = base * (yPct / 100);
  const rewards = base * (rPct / 100);
  const transport = base * (tPct / 100);
  const totalMargins = profit + commission + yearly + rewards + transport;
  const verifiedTotal = base + totalMargins + gstAmount;

  return {
    sellingPrice,
    pPct,
    cPct,
    yPct,
    rPct,
    tPct,
    gstPct,
    totalMarginPct,
    gstFactor,
    marginFactor,
    subtotal,
    gstAmount,
    base,
    profit,
    commission,
    yearly,
    rewards,
    transport,
    totalMargins,
    verifiedTotal,
  };
}

function formatINR(value: number): string {
  return `₹${value.toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function formatPlain(value: number): string {
  return value > 0 ? (value % 1 === 0 ? String(value) : value.toFixed(2)) : "0.00";
}

export default function PricingCalculatorPage() {
  const [rows, setRows] = useState<CalculatorRow[]>(() => [
    {
      key: "calc-row-1",
      quantity: "",
      unit: "",
      sellingPriceText: "",
      profitPercent: "50",
      commissionPercent: "20",
      yearlyPercent: "10",
      rewardsPercent: "5",
      transportPercent: "5",
      gstPercent: "0",
    },
  ]);
  const [activeKey, setActiveKey] = useState<string>("calc-row-1");
  const [toast, setToast] = useState<string | null>(null);

  const activeIndex = Math.max(
    0,
    rows.findIndex((r) => r.key === activeKey)
  );
  const activeRow = rows[activeIndex] ?? rows[0];
  const activeCalc = useMemo(() => computeReversePricing(activeRow), [activeRow]);

  const updateRow = (key: string, patch: Partial<CalculatorRow>) => {
    setRows((prev) => prev.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  };

  const resetRow = (key: string) => {
    updateRow(key, {
      profitPercent: "50",
      commissionPercent: "20",
      yearlyPercent: "10",
      rewardsPercent: "5",
      transportPercent: "5",
      gstPercent: "0",
    });
    setToast("Formula percentages reset to default.");
  };

  const addRow = () => {
    if (rows.length >= MAX_ROWS) return;
    const next = createRow();
    setRows((prev) => [...prev, next]);
    setActiveKey(next.key);
  };

  const removeRow = (key: string) => {
    if (rows.length <= 1) return;
    setRows((prev) => {
      const filtered = prev.filter((r) => r.key !== key);
      if (activeKey === key && filtered.length > 0) {
        setActiveKey(filtered[0].key);
      }
      return filtered;
    });
  };

  const copyText = async (text: string, message: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setToast(message);
    } catch {
      setToast("Could not copy automatically.");
    }
  };

  const copyBreakdown = (row: CalculatorRow) => {
    const c = computeReversePricing(row);
    const sizeLabel = row.quantity.trim()
      ? `${row.quantity.trim()}${row.unit ? ` ${row.unit}` : ""}`
      : "Size";
    const lines = [
      `Swaraj Agrotech — Reverse Pricing Breakdown (${sizeLabel})`,
      `Target Selling Price: ${formatINR(c.sellingPrice)}`,
      `GST (${c.gstPct}%): ${formatINR(c.gstAmount)}`,
      `Subtotal (excl. GST): ${formatINR(c.subtotal)}`,
      `Base Price: ${formatINR(c.base)}`,
      `Our Profit (${c.pPct}%): ${formatINR(c.profit)}`,
      `Commission (${c.cPct}%): ${formatINR(c.commission)}`,
      `Yearly Pool (${c.yPct}%): ${formatINR(c.yearly)}`,
      `Rewards (${c.rPct}%): ${formatINR(c.rewards)}`,
      `Transport (${c.tPct}%): ${formatINR(c.transport)}`,
    ];
    void copyText(lines.join("\n"), "Breakdown copied to clipboard.");
  };

  const shareOf = (amount: number, total: number) =>
    total > 0 ? `${((amount / total) * 100).toFixed(1)}%` : "0.0%";

  const breakdownItems = [
    { label: "Base Price (Cost)", pctLabel: "100%", amount: activeCalc.base, barClass: "bg-emerald-700" },
    { label: "Our Profit", pctLabel: `${activeCalc.pPct}%`, amount: activeCalc.profit, barClass: "bg-emerald-500" },
    { label: "Commission", pctLabel: `${activeCalc.cPct}%`, amount: activeCalc.commission, barClass: "bg-sky-500" },
    { label: "Yearly Pool", pctLabel: `${activeCalc.yPct}%`, amount: activeCalc.yearly, barClass: "bg-indigo-500" },
    { label: "Rewards", pctLabel: `${activeCalc.rPct}%`, amount: activeCalc.rewards, barClass: "bg-amber-500" },
    { label: "Transport", pctLabel: `${activeCalc.tPct}%`, amount: activeCalc.transport, barClass: "bg-orange-400" },
    { label: "GST", pctLabel: `${activeCalc.gstPct}%`, amount: activeCalc.gstAmount, barClass: "bg-slate-400 dark:bg-slate-500" },
  ];

  return (
    <div className="w-full flex flex-col gap-5 pb-12 animate-[sw-fade-in_220ms_ease-out]">
      {toast && <Toast isOpen title={toast} onClose={() => setToast(null)} />}

      <AdminHeroBanner
        bgImage="/images/overview-hero-clean-bg.jpg"
        bgPosition="object-[72%_68%]"
        bgFrameClass="w-[64%] sm:w-[54%] lg:w-[48%]"
        eyebrow="Standalone Tool"
        title="Sizes & Pricing"
        accentWord="Reverse Formula"
        description="Enter a target selling price to reverse-calculate base price, margins, commissions, yearly pool, rewards, transport, and GST. Completely separate from Add Product."
        actions={
          <>
            <button
              type="button"
              onClick={addRow}
              disabled={rows.length >= MAX_ROWS}
              className="inline-flex items-center justify-center gap-2 h-11 px-5 rounded-full bg-[#12682c] text-white font-bold text-xs shadow-lg shadow-emerald-950/20 hover:bg-[#0d5022] disabled:opacity-50 cursor-pointer transition-all shrink-0"
            >
              + Add size row
            </button>
          </>
        }
      />

      {/* Horizontal KPI Summary Cards — matches Products page */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="flex items-center gap-3.5 rounded-2xl border border-border bg-surface px-5 py-4 shadow-[0_6px_22px_-12px_rgba(18,104,44,0.10)]">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary-soft text-primary">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" />
            </svg>
          </div>
          <div className="min-w-0">
            <div className="text-xl font-extrabold text-text tabular-nums leading-tight truncate">
              {formatINR(activeCalc.sellingPrice)}
            </div>
            <div className="text-xs font-medium text-text-secondary mt-0.5">Target Selling Price</div>
          </div>
        </div>

        <div className="flex items-center gap-3.5 rounded-2xl border border-border bg-surface px-5 py-4 shadow-[0_6px_22px_-12px_rgba(18,104,44,0.10)]">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-400">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z" />
              <polyline points="3.27 6.96 12 12.01 20.73 6.96" />
              <line x1="12" y1="22.08" x2="12" y2="12" />
            </svg>
          </div>
          <div className="min-w-0">
            <div className="text-xl font-extrabold text-text tabular-nums leading-tight truncate">
              {formatINR(activeCalc.base)}
            </div>
            <div className="text-xs font-medium text-text-secondary mt-0.5">Calculated Base Price</div>
          </div>
        </div>

        <div className="flex items-center gap-3.5 rounded-2xl border border-border bg-surface px-5 py-4 shadow-[0_6px_22px_-12px_rgba(18,104,44,0.10)]">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-sky-500/15 text-sky-700 dark:text-sky-400">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <line x1="4" y1="9" x2="20" y2="9" />
              <line x1="4" y1="15" x2="20" y2="15" />
              <line x1="10" y1="3" x2="8" y2="21" />
              <line x1="16" y1="3" x2="14" y2="21" />
            </svg>
          </div>
          <div className="min-w-0">
            <div className="text-xl font-extrabold text-text tabular-nums leading-tight truncate">
              {formatINR(activeCalc.subtotal)}
            </div>
            <div className="text-xs font-medium text-text-secondary mt-0.5">Subtotal (excl. GST)</div>
          </div>
        </div>

        <div className="flex items-center gap-3.5 rounded-2xl border border-border bg-surface px-5 py-4 shadow-[0_6px_22px_-12px_rgba(18,104,44,0.10)]">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-400">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="7.5" cy="7.5" r="2.5" />
              <circle cx="16.5" cy="16.5" r="2.5" />
              <line x1="19" y1="5" x2="5" y2="19" />
            </svg>
          </div>
          <div className="min-w-0">
            <div className="text-xl font-extrabold text-text tabular-nums leading-tight truncate">
              {formatINR(activeCalc.gstAmount)}
            </div>
            <div className="text-xs font-medium text-text-secondary mt-0.5">GST ({activeCalc.gstPct}%)</div>
          </div>
        </div>
      </div>

      {/* Standalone Notice Strip */}
      <div className="rounded-2xl border border-border bg-surface px-5 py-3 flex flex-wrap items-center justify-between gap-2 text-xs shadow-2xs">
        <span className="text-text-secondary">
          <strong className="text-text font-semibold">Independent calculator:</strong> Use this page to reverse-calculate Base Price from any Selling Price. It has no link to Add Product or live catalog prices.
        </span>
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-primary-soft text-primary font-bold">
          Reverse Mode: Selling → Base
        </span>
      </div>

      {/* Calculator Rows */}
      <div className="flex flex-col gap-4">
        {rows.map((row, index) => {
          const calc = computeReversePricing(row);
          const isActive = row.key === activeRow.key;

          return (
            <section
              key={row.key}
              onClick={() => setActiveKey(row.key)}
              className={`rounded-2xl border bg-surface p-5 flex flex-col gap-4 shadow-[0_8px_28px_-14px_rgba(18,104,44,0.12)] transition-colors ${
                isActive ? "border-primary/50" : "border-border"
              }`}
            >
              {/* Top Size & Price Inputs Row */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.35fr)_minmax(0,1.35fr)_auto] gap-3 items-end">
                <Input
                  label="Quantity"
                  placeholder="e.g. 1, 500"
                  inputMode="decimal"
                  autoComplete="off"
                  value={row.quantity}
                  onChange={(e) => updateRow(row.key, { quantity: e.target.value })}
                />

                <Select
                  label="Unit"
                  value={row.unit}
                  onChange={(e) => updateRow(row.key, { unit: e.target.value })}
                >
                  <option value="">Choose</option>
                  {UNIT_OPTIONS.map((u) => (
                    <option key={u} value={u}>
                      {u}
                    </option>
                  ))}
                </Select>

                <Input
                  label="Selling price (₹) — Input"
                  placeholder="e.g. 2242"
                  inputMode="decimal"
                  autoComplete="off"
                  value={row.sellingPriceText}
                  onChange={(e) => updateRow(row.key, { sellingPriceText: e.target.value })}
                  className="tabular-nums font-semibold"
                />

                <div className="flex flex-col gap-1.5 min-w-0">
                  <label className="text-label font-medium text-text">Base price (₹) — Result</label>
                  <div className="flex items-center justify-between gap-2 h-10 px-3 rounded-md border border-primary/35 bg-primary-soft/60 text-primary font-extrabold text-body tabular-nums">
                    <span className="truncate">{formatINR(calc.base)}</span>
                    <button
                      type="button"
                      disabled={calc.base <= 0}
                      onClick={(e) => {
                        e.stopPropagation();
                        void copyText(formatPlain(calc.base), "Base price copied.");
                      }}
                      className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-surface border border-border text-text hover:bg-surface-muted disabled:opacity-40 cursor-pointer shrink-0 transition-colors"
                    >
                      Copy
                    </button>
                  </div>
                </div>

                <div className="flex items-center justify-end gap-1.5">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`Remove row ${index + 1}`}
                    title="Remove row"
                    disabled={rows.length === 1}
                    onClick={(e) => {
                      e.stopPropagation();
                      removeRow(row.key);
                    }}
                    className="h-10 w-10 text-danger"
                  >
                    <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14" />
                    </svg>
                  </Button>
                </div>
              </div>

              {/* Reverse Formula Breakdown Box */}
              <div className="p-4 rounded-xl bg-surface-muted/55 border border-border flex flex-col gap-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-xs text-text">
                      Reverse Pricing Breakdown &amp; Formula
                    </span>
                    <span className="text-xs text-text-secondary">
                      (Row {index + 1} · Total Margins: <strong className="text-text tabular-nums">{calc.totalMarginPct}%</strong> · GST: <strong className="text-text tabular-nums">{calc.gstPct}%</strong>)
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        resetRow(row.key);
                      }}
                      className="text-xs font-semibold px-3 py-1.5 rounded-full border border-border bg-surface text-text-secondary hover:text-text hover:bg-surface-muted cursor-pointer transition-colors"
                    >
                      Reset %
                    </button>
                    <button
                      type="button"
                      disabled={calc.sellingPrice <= 0}
                      onClick={(e) => {
                        e.stopPropagation();
                        copyBreakdown(row);
                      }}
                      className="text-xs font-bold px-3.5 py-1.5 rounded-full border border-primary/30 bg-surface text-primary hover:bg-primary-soft disabled:opacity-45 cursor-pointer transition-colors"
                    >
                      Copy Breakdown
                    </button>
                  </div>
                </div>

                {/* 6 Editable Percentage Inputs */}
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                  <div className="flex flex-col gap-1">
                    <label className="text-meta font-medium text-text">Our Profit (%)</label>
                    <Input
                      type="number"
                      min="0"
                      max="500"
                      step="any"
                      value={row.profitPercent}
                      onChange={(e) => updateRow(row.key, { profitPercent: e.target.value })}
                      className="tabular-nums"
                    />
                    <span className="text-meta text-text-secondary tabular-nums">{formatINR(calc.profit)}</span>
                  </div>

                  <div className="flex flex-col gap-1">
                    <label className="text-meta font-medium text-text">Commission (%)</label>
                    <Input
                      type="number"
                      min="0"
                      max="100"
                      step="any"
                      value={row.commissionPercent}
                      onChange={(e) => updateRow(row.key, { commissionPercent: e.target.value })}
                      className="tabular-nums"
                    />
                    <span className="text-meta text-text-secondary tabular-nums">{formatINR(calc.commission)}</span>
                  </div>

                  <div className="flex flex-col gap-1">
                    <label className="text-meta font-medium text-text">Yearly Pool (%)</label>
                    <Input
                      type="number"
                      min="0"
                      max="100"
                      step="any"
                      value={row.yearlyPercent}
                      onChange={(e) => updateRow(row.key, { yearlyPercent: e.target.value })}
                      className="tabular-nums"
                    />
                    <span className="text-meta text-text-secondary tabular-nums">{formatINR(calc.yearly)}</span>
                  </div>

                  <div className="flex flex-col gap-1">
                    <label className="text-meta font-medium text-text">Rewards (%)</label>
                    <Input
                      type="number"
                      min="0"
                      max="100"
                      step="any"
                      value={row.rewardsPercent}
                      onChange={(e) => updateRow(row.key, { rewardsPercent: e.target.value })}
                      className="tabular-nums"
                    />
                    <span className="text-meta text-text-secondary tabular-nums">{formatINR(calc.rewards)}</span>
                  </div>

                  <div className="flex flex-col gap-1">
                    <label className="text-meta font-medium text-text">Transport (%)</label>
                    <Input
                      type="number"
                      min="0"
                      max="100"
                      step="any"
                      value={row.transportPercent}
                      onChange={(e) => updateRow(row.key, { transportPercent: e.target.value })}
                      className="tabular-nums"
                    />
                    <span className="text-meta text-text-secondary tabular-nums">{formatINR(calc.transport)}</span>
                  </div>

                  <div className="flex flex-col gap-1">
                    <label className="text-meta font-medium text-text">GST Rate (%)</label>
                    <Input
                      type="number"
                      min="0"
                      max="100"
                      step="any"
                      value={row.gstPercent}
                      onChange={(e) => updateRow(row.key, { gstPercent: e.target.value })}
                      className="tabular-nums"
                    />
                    <div className="flex flex-col gap-1">
                      <span className="text-meta text-text-secondary tabular-nums">{formatINR(calc.gstAmount)}</span>
                      <div className="flex gap-1 flex-wrap">
                        {GST_PRESETS.map((r) => (
                          <button
                            key={r}
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              updateRow(row.key, { gstPercent: r });
                            }}
                            className={`text-[10px] px-1.5 py-0.5 rounded border cursor-pointer transition-colors ${
                              row.gstPercent === r
                                ? "bg-primary text-primary-fg border-primary font-bold"
                                : "bg-surface text-text-secondary border-border hover:bg-surface-muted"
                            }`}
                          >
                            {r}%
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Live Summary Footer */}
                <div className="pt-3 border-t border-border flex flex-wrap items-center justify-between gap-3 text-meta">
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
                    <span className="text-text-secondary">
                      Selling Price: <strong className="text-text font-semibold tabular-nums">{formatINR(calc.sellingPrice)}</strong>
                    </span>
                    <span className="text-text-secondary">
                      − GST ({calc.gstPct}%): <strong className="text-text font-semibold tabular-nums">{formatINR(calc.gstAmount)}</strong>
                    </span>
                    <span className="text-text-secondary">
                      = Subtotal: <strong className="text-text font-semibold tabular-nums">{formatINR(calc.subtotal)}</strong>
                    </span>
                    <span className="bg-primary-soft text-primary px-3 py-1 rounded-full font-bold text-xs tabular-nums">
                      Base Price: {formatINR(calc.base)}
                    </span>
                  </div>

                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-success tabular-nums">
                    <span className="h-2 w-2 rounded-full bg-success" aria-hidden="true" />
                    Check: {formatINR(calc.verifiedTotal)}
                  </span>
                </div>
              </div>
            </section>
          );
        })}
      </div>

      {/* Add Row Footer Button */}
      <div className="flex items-center gap-3">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={addRow}
          disabled={rows.length >= MAX_ROWS}
        >
          + Add another size row
        </Button>
        {rows.length >= MAX_ROWS && (
          <span className="text-meta text-text-secondary">Maximum {MAX_ROWS} rows reached.</span>
        )}
      </div>

      {/* Visual Breakdown & Step-by-Step Formula Panel (follows active row) */}
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-5">
        <section className="lg:col-span-3 rounded-2xl border border-border bg-surface overflow-hidden shadow-[0_8px_28px_-14px_rgba(18,104,44,0.12)]">
          <div className="px-5 py-3.5 border-b border-border bg-gradient-to-r from-[#eef8ff] via-[#f6fcf8] to-[#e6f6ea] dark:from-surface-muted dark:via-surface-muted dark:to-surface-muted flex items-center justify-between">
            <h2 className="m-0 text-sm font-extrabold text-text">
              Share Breakdown (Row {activeIndex + 1})
            </h2>
            <span className="text-xs font-semibold text-text-secondary tabular-nums">
              Total: {formatINR(activeCalc.sellingPrice)}
            </span>
          </div>

          <div className="p-5 flex flex-col gap-4">
            {/* Stacked Share Bar */}
            <div className="h-3.5 w-full rounded-full bg-surface-muted overflow-hidden flex">
              {activeCalc.sellingPrice > 0 &&
                breakdownItems.map((item) => {
                  const pct = (item.amount / activeCalc.sellingPrice) * 100;
                  if (pct <= 0) return null;
                  return (
                    <div
                      key={item.label}
                      className={`${item.barClass} h-full transition-all duration-200`}
                      style={{ width: `${pct}%` }}
                      title={`${item.label}: ${formatINR(item.amount)} (${pct.toFixed(1)}%)`}
                    />
                  );
                })}
            </div>

            <div className="divide-y divide-border">
              {breakdownItems.map((item) => (
                <div key={item.label} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className={`h-2.5 w-2.5 rounded-full shrink-0 ${item.barClass}`} aria-hidden="true" />
                    <span className="font-medium text-text truncate">{item.label}</span>
                    <span className="text-xs text-text-muted tabular-nums">({item.pctLabel})</span>
                  </div>
                  <div className="flex items-center gap-4 shrink-0 tabular-nums">
                    <span className="text-xs text-text-secondary w-12 text-right">
                      {shareOf(item.amount, activeCalc.sellingPrice)}
                    </span>
                    <span className="font-bold text-text w-24 text-right">{formatINR(item.amount)}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="lg:col-span-2 rounded-2xl border border-border bg-surface overflow-hidden shadow-[0_8px_28px_-14px_rgba(18,104,44,0.12)] flex flex-col">
          <div className="px-5 py-3.5 border-b border-border bg-gradient-to-r from-[#eef8ff] via-[#f6fcf8] to-[#e6f6ea] dark:from-surface-muted dark:via-surface-muted dark:to-surface-muted">
            <h2 className="m-0 text-sm font-extrabold text-text">Reverse Formula Steps</h2>
          </div>

          <div className="p-5 flex flex-col gap-3.5 text-xs text-text-secondary leading-relaxed">
            <div className="rounded-xl border border-border bg-surface-muted/50 p-3.5">
              <div className="font-bold text-text mb-1">1. Remove GST</div>
              <div className="font-mono text-[11px] text-text">
                Subtotal = Selling ÷ (1 + GST% / 100)
              </div>
              <div className="mt-1 tabular-nums">
                {formatINR(activeCalc.sellingPrice)} ÷ {activeCalc.gstFactor.toFixed(2)} ={" "}
                <strong className="text-text">{formatINR(activeCalc.subtotal)}</strong>
              </div>
            </div>

            <div className="rounded-xl border border-border bg-surface-muted/50 p-3.5">
              <div className="font-bold text-text mb-1">2. Divide by (1 + Total Margins%)</div>
              <div className="font-mono text-[11px] text-text">
                Base = Subtotal ÷ (1 + {activeCalc.totalMarginPct}% / 100)
              </div>
              <div className="mt-1 tabular-nums">
                {formatINR(activeCalc.subtotal)} ÷ {activeCalc.marginFactor.toFixed(2)} ={" "}
                <strong className="text-primary">{formatINR(activeCalc.base)}</strong>
              </div>
            </div>

            <div className="rounded-xl border border-border bg-surface-muted/50 p-3.5">
              <div className="font-bold text-text mb-1">3. Split Margins from Base</div>
              <div className="tabular-nums">
                Each margin = Base × (% ÷ 100). Total margins ={" "}
                <strong className="text-text">{formatINR(activeCalc.totalMargins)}</strong>.
              </div>
              <div className="mt-1.5 text-success font-semibold tabular-nums">
                Base ({formatINR(activeCalc.base)}) + Margins ({formatINR(activeCalc.totalMargins)}) + GST ({formatINR(activeCalc.gstAmount)}) = {formatINR(activeCalc.verifiedTotal)}
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}

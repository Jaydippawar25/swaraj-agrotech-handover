"use client";

import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { staggerItem, transitionBase } from "@/lib/motion";
import { MAX_SIZES, SIZE_UNITS, type SizeUnit } from "@/lib/catalogue/sizes";
import {
  checkSizeRow,
  duplicateErrors,
  isStandardRow,
  moveRow,
  newSizeRow,
  type SizeRow,
} from "@/lib/catalogue/sizes-form";

/**
 * M6.4 E3b — the product form's sizes (UX §2.2): 1–10 rows of amount, unit and
 * price, reordered with ↑/↓ (no drag: keyboard and phone friendly, U2), a
 * saved size removed only after "Remove {label}? Sellers' offers of this size
 * stop selling." The migrated Standard size shows "Standard" in place of the
 * amount and unit, and becomes a real size when a unit is chosen. The rows'
 * logic is `lib/catalogue/sizes-form.ts`; the server checks again.
 *
 * v0.7.0 (SI-35): for the superadmin (`withBase`) each row is Amount · Unit ·
 * Base price · Selling price; an admin's is Amount · Unit · Selling price, with
 * no base price anywhere. On a phone a row stacks: Amount and Unit, then the
 * price field(s).
 */
export interface SizesEditorProps {
  rows: SizeRow[];
  onChange: (rows: SizeRow[]) => void;
  disabled?: boolean;
  /** v0.7.0: the superadmin's form, with a base price per size. */
  withBase?: boolean;
  /** Current GST rate string (e.g. "0", "5", "12", "18", "40") */
  gst?: string;
  onGstChange?: (gst: string) => void;
}

interface RowCalcState {
  profitPercent: string;
  commissionPercent: string;
  yearlyPercent: string;
  rewardsPercent: string;
  transportPercent: string;
  autoApply: boolean;
}

const DEFAULT_CALC: RowCalcState = {
  profitPercent: "50",
  commissionPercent: "20",
  yearlyPercent: "10",
  rewardsPercent: "5",
  transportPercent: "5",
  autoApply: true,
};

export function computePricing(baseText: string, calc: RowCalcState, gstStr?: string) {
  const base = parseFloat(baseText) || 0;
  const pPct = parseFloat(calc.profitPercent) || 0;
  const cPct = parseFloat(calc.commissionPercent) || 0;
  const yPct = parseFloat(calc.yearlyPercent) || 0;
  const rPct = parseFloat(calc.rewardsPercent) || 0;
  const tPct = parseFloat(calc.transportPercent) || 0;
  const gstPct = parseFloat(gstStr || "0") || 0;

  const profit = base * (pPct / 100);
  const commission = base * (cPct / 100);
  const yearly = base * (yPct / 100);
  const rewards = base * (rPct / 100);
  const transport = base * (tPct / 100);

  const subtotal = base + profit + commission + yearly + rewards + transport;
  const gstAmount = subtotal * (gstPct / 100);
  const sellingPrice = subtotal + gstAmount;

  return {
    base,
    profit,
    commission,
    yearly,
    rewards,
    transport,
    subtotal,
    gstPct,
    gstAmount,
    sellingPrice,
  };
}

function ArrowIcon({ up }: { up: boolean }) {
  return (
    <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d={up ? "M12 19V5M5 12l7-7 7 7" : "M12 5v14M19 12l-7 7-7-7"} />
    </svg>
  );
}

function TrashIcon() {
  return (
    <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14" />
    </svg>
  );
}

export function SizesEditor({ rows, onChange, disabled = false, withBase = false, gst = "0", onGstChange }: SizesEditorProps) {
  const [confirmKey, setConfirmKey] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const [calcs, setCalcs] = useState<Record<string, RowCalcState>>({});

  // After a move or a removal, where focus goes once the rows re-render: "{rowKey}:{control}" or "add".
  const focusTarget = useRef<string | null>(null);
  const controls = useRef(new Map<string, HTMLElement | null>());
  const addRef = useRef<HTMLButtonElement>(null);
  const dupes = duplicateErrors(rows);

  useLayoutEffect(() => {
    const target = focusTarget.current;
    if (!target) return;
    focusTarget.current = null;
    (target === "add" ? addRef.current : controls.current.get(target))?.focus();
  }, [rows]);

  const labelOf = (row: SizeRow, index: number) => checkSizeRow(row).label ?? `size ${index + 1}`;
  const setRow = (index: number, next: SizeRow) => onChange(rows.map((r, i) => (i === index ? next : r)));

  const getCalc = (key: string): RowCalcState => calcs[key] ?? DEFAULT_CALC;

  const updateCalcState = (key: string, patch: Partial<RowCalcState>, row: SizeRow, index: number) => {
    const current = getCalc(key);
    const nextCalc = { ...current, ...patch };
    setCalcs((prev) => ({ ...prev, [key]: nextCalc }));

    if (nextCalc.autoApply && row.baseText) {
      const pricing = computePricing(row.baseText, nextCalc, gst);
      if (pricing.base > 0) {
        const priceStr = pricing.sellingPrice % 1 === 0 ? String(pricing.sellingPrice) : pricing.sellingPrice.toFixed(2);
        setRow(index, { ...row, priceText: priceStr });
      }
    }
  };

  const applySellingPrice = (index: number, sellingPrice: number) => {
    const priceStr = sellingPrice % 1 === 0 ? String(sellingPrice) : sellingPrice.toFixed(2);
    setRow(index, { ...rows[index], priceText: priceStr });
  };

  const onBaseChange = (index: number, row: SizeRow, newBaseText: string) => {
    const calc = getCalc(row.key);
    if (calc.autoApply) {
      const pricing = computePricing(newBaseText, calc, gst);
      if (pricing.base > 0) {
        const priceStr = pricing.sellingPrice % 1 === 0 ? String(pricing.sellingPrice) : pricing.sellingPrice.toFixed(2);
        setRow(index, { ...row, baseText: newBaseText, priceText: priceStr });
        return;
      }
    }
    setRow(index, { ...row, baseText: newBaseText });
  };

  useEffect(() => {
    if (!withBase) return;
    let changed = false;
    const nextRows = rows.map((r) => {
      const calc = calcs[r.key] ?? DEFAULT_CALC;
      if (calc.autoApply && r.baseText && parseFloat(r.baseText) > 0) {
        const pricing = computePricing(r.baseText, calc, gst);
        const priceStr = pricing.sellingPrice % 1 === 0 ? String(pricing.sellingPrice) : pricing.sellingPrice.toFixed(2);
        if (priceStr !== r.priceText) {
          changed = true;
          return { ...r, priceText: priceStr };
        }
      }
      return r;
    });
    if (changed) {
      onChange(nextRows);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gst]);

  const move = (index: number, delta: -1 | 1, control: "up" | "down") => {
    const next = moveRow(rows, index, delta);
    onChange(next);
    const row = rows[index];
    const newIndex = index + delta;
    setAnnouncement(`${labelOf(row, index)} moved to position ${newIndex + 1}`);
    // Keep focus on the moved row's same button, or its other one at an end.
    const keep = (control === "up" && newIndex === 0) || (control === "down" && newIndex === next.length - 1);
    focusTarget.current = `${row.key}:${keep ? (control === "up" ? "down" : "up") : control}`;
  };

  const remove = (index: number) => {
    const next = rows.filter((_, i) => i !== index);
    onChange(next);
    setConfirmKey(null);
    setAnnouncement(`${labelOf(rows[index], index)} removed`);
    const after = next[index];
    focusTarget.current = after ? `${after.key}:amount` : "add";
  };

  const register = (key: string) => (el: HTMLElement | null) => {
    controls.current.set(key, el);
  };

  return (
    <fieldset className="m-0 p-0 border-0 flex flex-col gap-3" disabled={disabled}>
      <div className="flex items-center gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-amber-500 to-orange-500 text-white text-xs font-extrabold shadow-sm shadow-amber-900/20">
          03
        </span>
        <div className="flex flex-col">
          <legend className="text-sm font-extrabold text-text leading-tight">Sizes &amp; Pricing</legend>
          <p className="m-0 text-xs text-text-secondary leading-snug">
            Set selling price per size. {withBase ? "Base price (incl. GST) is company cost used for commission." : "Sellers choose pack sizes."}
          </p>
        </div>
      </div>

      <ul className="m-0 p-0 list-none flex flex-col gap-3">
        <AnimatePresence initial={false}>
          {rows.map((row, index) => {
            const check = checkSizeRow(row, withBase);
            const standard = isStandardRow(row);
            const label = labelOf(row, index);
            // A fresh empty row shows no error yet; Save stays disabled until it's filled.
            const touched =
              row.amountText.trim() !== "" || row.unit !== "" || row.priceText.trim() !== "" || (row.baseText ?? "").trim() !== "" || Boolean(row.id);
            const rowError = touched ? (check.amountError ?? check.unitError ?? check.priceError ?? check.baseError ?? dupes[row.key] ?? null) : null;
            const showAmount = row.amountText.trim() !== "" || !standard;
            const rowCalc = getCalc(row.key);
            const pricing = computePricing(row.baseText ?? "", rowCalc, gst);
            return (
              <motion.li
                key={row.key}
                layout
                variants={staggerItem}
                initial="hidden"
                animate="visible"
                exit={{ opacity: 0, transition: transitionBase }}
                transition={transitionBase}
                role="group"
                aria-label={`Size ${index + 1}: ${label}`}
                className="flex flex-col gap-3 p-4 rounded-2xl border border-border bg-surface shadow-[0_6px_18px_-12px_rgba(18,104,44,0.12)]"
              >
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-primary-soft px-2.5 py-0.5 text-[11px] font-bold text-primary">
                    Size {index + 1}{check.label && !standard ? ` · ${check.label}` : ""}
                  </span>
                </div>
                <div className={`grid grid-cols-2 gap-3 items-end ${withBase ? "sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.3fr)_minmax(0,1.3fr)_auto]" : "sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.4fr)_auto]"}`}>
                  {standard && !showAmount ? (
                    <div className="flex flex-col gap-1.5">
                      <span className="text-label font-medium text-text">Quantity</span>
                      <span
                        ref={register(`${row.key}:amount`)}
                        tabIndex={-1}
                        className="h-10 flex items-center px-3 rounded-md bg-surface-muted text-body text-text"
                      >
                        Standard
                      </span>
                    </div>
                  ) : (
                    <div className="flex flex-col gap-1">
                      <Input
                        ref={register(`${row.key}:amount`) as React.Ref<HTMLInputElement>}
                        label="Quantity"
                        placeholder="e.g. 1, 500"
                        inputMode="decimal"
                        autoComplete="off"
                        value={row.amountText}
                        onChange={(e) => setRow(index, { ...row, amountText: e.target.value })}
                        error={touched && Boolean(check.amountError)}
                      />
                      {check.label && !standard && <span className="text-meta text-text-muted sm:hidden">{check.label}</span>}
                    </div>
                  )}
                  <Select
                    label="Unit"
                    value={row.unit}
                    onChange={(e) => setRow(index, { ...row, unit: e.target.value as SizeUnit | "" })}
                    aria-invalid={touched && check.unitError ? "true" : undefined}
                  >
                    <option value="">{standard ? "Standard" : "Choose"}</option>
                    {SIZE_UNITS.map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                  </Select>
                  {withBase && (
                    <Input
                      label="Base price (₹)"
                      inputMode="decimal"
                      autoComplete="off"
                      value={row.baseText ?? ""}
                      onChange={(e) => onBaseChange(index, row, e.target.value)}
                      error={touched && Boolean(check.baseError)}
                      className="tabular-nums"
                    />
                  )}
                  <Input
                    label="Selling price (₹)"
                    inputMode="decimal"
                    autoComplete="off"
                    value={row.priceText}
                    onChange={(e) => setRow(index, { ...row, priceText: e.target.value })}
                    error={touched && Boolean(check.priceError)}
                    className="tabular-nums"
                  />
                  <div className={`flex gap-1 justify-end ${withBase ? "col-span-2 sm:col-span-1" : ""}`}>
                    {index > 0 && (
                      <Button
                        ref={register(`${row.key}:up`) as React.Ref<HTMLButtonElement>}
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={`Move ${label} up`}
                        onClick={() => move(index, -1, "up")}
                        className="h-10 w-10 shrink-0"
                      >
                        <ArrowIcon up />
                      </Button>
                    )}
                    {index < rows.length - 1 && (
                      <Button
                        ref={register(`${row.key}:down`) as React.Ref<HTMLButtonElement>}
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={`Move ${label} down`}
                        onClick={() => move(index, 1, "down")}
                        className="h-10 w-10 shrink-0"
                      >
                        <ArrowIcon up={false} />
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={`Remove ${label}`}
                      onClick={() => (row.id ? setConfirmKey(row.key) : remove(index))}
                      disabled={rows.length === 1}
                      className="h-10 w-10 shrink-0 text-danger"
                    >
                      <TrashIcon />
                    </Button>
                  </div>
                </div>

                {/* Superadmin Pricing Breakdown & Live Formula (Always visible when withBase is true) */}
                {withBase && (() => {
                  const totalMarginPct =
                    (parseFloat(rowCalc.profitPercent) || 0) +
                    (parseFloat(rowCalc.commissionPercent) || 0) +
                    (parseFloat(rowCalc.yearlyPercent) || 0) +
                    (parseFloat(rowCalc.rewardsPercent) || 0) +
                    (parseFloat(rowCalc.transportPercent) || 0);
                  const totalSplit = pricing.sellingPrice > 0 ? pricing.sellingPrice : 0;
                  const segments = [
                    { label: "Base", value: pricing.base, cls: "bg-emerald-700" },
                    { label: "Profit", value: pricing.profit, cls: "bg-emerald-500" },
                    { label: "Comm", value: pricing.commission, cls: "bg-sky-500" },
                    { label: "Pool", value: pricing.yearly, cls: "bg-indigo-500" },
                    { label: "Rewards", value: pricing.rewards, cls: "bg-amber-500" },
                    { label: "Transport", value: pricing.transport, cls: "bg-orange-400" },
                    { label: "GST", value: pricing.gstAmount, cls: "bg-slate-400 dark:bg-slate-500" },
                  ];
                  return (
                  <div className="p-4 rounded-2xl bg-gradient-to-br from-[#effbf3] via-surface to-[#edf6ff] dark:from-surface-muted dark:via-surface-muted dark:to-surface-muted border border-emerald-200/80 dark:border-border flex flex-col gap-3.5 mt-0.5 shadow-inner">
                    <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-border/80 pb-2.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-[#12682c] to-emerald-500 text-white shrink-0 shadow-xs">
                          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <rect x="4" y="2" width="16" height="20" rx="2" />
                            <line x1="8" y1="6" x2="16" y2="6" />
                            <line x1="8" y1="11" x2="8.01" y2="11" />
                            <line x1="12" y1="11" x2="12.01" y2="11" />
                            <line x1="16" y1="11" x2="16.01" y2="11" />
                            <line x1="8" y1="15" x2="12" y2="15" />
                            <line x1="16" y1="15" x2="16.01" y2="15" />
                          </svg>
                        </span>
                        <span className="font-extrabold text-xs text-text">
                          Live Pricing Breakdown &amp; Formula
                        </span>
                        <span className="inline-flex items-center rounded-full bg-surface border border-border px-2.5 py-0.5 text-[11px] font-bold text-text-secondary tabular-nums">
                          Base ₹{pricing.base > 0 ? pricing.base.toFixed(2) : "0.00"} + {totalMarginPct}% Margins + {pricing.gstPct}% GST
                        </span>
                      </div>

                      <label className="inline-flex items-center gap-2 rounded-full bg-surface border border-border px-3 py-1 text-xs font-semibold text-text-secondary cursor-pointer select-none shadow-2xs">
                        <span>Auto-fill Selling Price</span>
                        <span className="relative inline-flex items-center">
                          <input
                            type="checkbox"
                            checked={rowCalc.autoApply}
                            onChange={(e) => updateCalcState(row.key, { autoApply: e.target.checked }, row, index)}
                            className="sr-only peer"
                          />
                          <span className="w-8 h-4.5 rounded-full bg-border peer-checked:bg-[#12682c] transition-colors duration-200 peer-focus-visible:ring-2 peer-focus-visible:ring-primary/30" />
                          <span className="absolute left-0.5 top-0.5 w-3.5 h-3.5 rounded-full bg-white shadow-xs transition-transform duration-200 peer-checked:translate-x-3.5" />
                        </span>
                      </label>
                    </div>

                    {/* 6 Color-Coded Margin Mini-Cards */}
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
                      <div className="flex flex-col gap-1.5 rounded-xl border border-emerald-200/80 dark:border-emerald-500/25 bg-emerald-50/70 dark:bg-emerald-500/10 p-2.5">
                        <label className="text-[11px] font-bold text-emerald-800 dark:text-emerald-300 truncate">Our Profit (%)</label>
                        <Input
                          type="number"
                          min="0"
                          max="500"
                          step="any"
                          value={rowCalc.profitPercent}
                          onChange={(e) => updateCalcState(row.key, { profitPercent: e.target.value }, row, index)}
                          className="tabular-nums h-9! bg-surface!"
                        />
                        <span className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">₹{pricing.profit.toFixed(2)}</span>
                      </div>

                      <div className="flex flex-col gap-1.5 rounded-xl border border-sky-200/80 dark:border-sky-500/25 bg-sky-50/70 dark:bg-sky-500/10 p-2.5">
                        <label className="text-[11px] font-bold text-sky-800 dark:text-sky-300 truncate">Commission (%)</label>
                        <Input
                          type="number"
                          min="0"
                          max="100"
                          step="any"
                          value={rowCalc.commissionPercent}
                          onChange={(e) => updateCalcState(row.key, { commissionPercent: e.target.value }, row, index)}
                          className="tabular-nums h-9! bg-surface!"
                        />
                        <span className="text-[11px] font-bold text-sky-700 dark:text-sky-400 tabular-nums">₹{pricing.commission.toFixed(2)}</span>
                      </div>

                      <div className="flex flex-col gap-1.5 rounded-xl border border-indigo-200/80 dark:border-indigo-500/25 bg-indigo-50/70 dark:bg-indigo-500/10 p-2.5">
                        <label className="text-[11px] font-bold text-indigo-800 dark:text-indigo-300 truncate">Yearly Pool (%)</label>
                        <Input
                          type="number"
                          min="0"
                          max="100"
                          step="any"
                          value={rowCalc.yearlyPercent}
                          onChange={(e) => updateCalcState(row.key, { yearlyPercent: e.target.value }, row, index)}
                          className="tabular-nums h-9! bg-surface!"
                        />
                        <span className="text-[11px] font-bold text-indigo-700 dark:text-indigo-400 tabular-nums">₹{pricing.yearly.toFixed(2)}</span>
                      </div>

                      <div className="flex flex-col gap-1.5 rounded-xl border border-amber-200/80 dark:border-amber-500/25 bg-amber-50/70 dark:bg-amber-500/10 p-2.5">
                        <label className="text-[11px] font-bold text-amber-800 dark:text-amber-300 truncate">Rewards (%)</label>
                        <Input
                          type="number"
                          min="0"
                          max="100"
                          step="any"
                          value={rowCalc.rewardsPercent}
                          onChange={(e) => updateCalcState(row.key, { rewardsPercent: e.target.value }, row, index)}
                          className="tabular-nums h-9! bg-surface!"
                        />
                        <span className="text-[11px] font-bold text-amber-700 dark:text-amber-400 tabular-nums">₹{pricing.rewards.toFixed(2)}</span>
                      </div>

                      <div className="flex flex-col gap-1.5 rounded-xl border border-orange-200/80 dark:border-orange-500/25 bg-orange-50/70 dark:bg-orange-500/10 p-2.5">
                        <label className="text-[11px] font-bold text-orange-800 dark:text-orange-300 truncate">Transport (%)</label>
                        <Input
                          type="number"
                          min="0"
                          max="100"
                          step="any"
                          value={rowCalc.transportPercent}
                          onChange={(e) => updateCalcState(row.key, { transportPercent: e.target.value }, row, index)}
                          className="tabular-nums h-9! bg-surface!"
                        />
                        <span className="text-[11px] font-bold text-orange-700 dark:text-orange-400 tabular-nums">₹{pricing.transport.toFixed(2)}</span>
                      </div>

                      <div className="flex flex-col gap-1.5 rounded-xl border border-teal-200/80 dark:border-teal-500/25 bg-teal-50/70 dark:bg-teal-500/10 p-2.5">
                        <label className="text-[11px] font-bold text-teal-800 dark:text-teal-300 truncate">GST Rate (%)</label>
                        <Input
                          type="number"
                          min="0"
                          max="100"
                          step="any"
                          value={gst}
                          onChange={(e) => onGstChange?.(e.target.value)}
                          className="tabular-nums h-9! bg-surface!"
                        />
                        <span className="text-[11px] font-bold text-teal-700 dark:text-teal-400 tabular-nums">₹{pricing.gstAmount.toFixed(2)}</span>
                      </div>
                    </div>

                    {/* Clean GST Quick-Select Bar */}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[11px] font-bold text-text-secondary mr-1">Quick GST:</span>
                        {["0", "5", "12", "18", "40"].map((r) => (
                          <button
                            key={r}
                            type="button"
                            onClick={() => onGstChange?.(r)}
                            className={`text-[11px] px-2.5 py-1 rounded-full border cursor-pointer transition-all ${
                              gst === r
                                ? "bg-[#12682c] text-white border-[#12682c] font-bold shadow-sm"
                                : "bg-surface text-text-secondary border-border hover:border-primary/40 hover:text-text"
                            }`}
                          >
                            {r}%
                          </button>
                        ))}
                      </div>
                      <span className="text-[11px] font-medium text-text-secondary tabular-nums">
                        Subtotal: <strong className="text-text">₹{pricing.subtotal.toFixed(2)}</strong> · GST ({pricing.gstPct}%): <strong className="text-text">₹{pricing.gstAmount.toFixed(2)}</strong>
                      </span>
                    </div>

                    {/* Live Proportional Cost Breakdown Bar */}
                    <div className="h-2.5 w-full rounded-full bg-border/60 overflow-hidden flex">
                      {totalSplit > 0 &&
                        segments.map((seg) => {
                          const pct = (seg.value / totalSplit) * 100;
                          if (pct <= 0) return null;
                          return (
                            <div
                              key={seg.label}
                              className={`${seg.cls} h-full transition-all duration-200`}
                              style={{ width: `${pct}%` }}
                              title={`${seg.label}: ₹${seg.value.toFixed(2)} (${pct.toFixed(1)}%)`}
                            />
                          );
                        })}
                    </div>

                    {/* Bold Emerald Result Banner */}
                    <div className="rounded-xl bg-gradient-to-r from-[#0e5624] via-[#12682c] to-emerald-600 px-4 py-3 text-white flex flex-wrap items-center justify-between gap-3 shadow-md shadow-emerald-950/20">
                      <div className="flex flex-col">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-200">
                          Calculated Selling Price
                        </span>
                        <span className="text-2xl font-black tabular-nums leading-tight">
                          ₹{pricing.sellingPrice.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </span>
                      </div>

                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => applySellingPrice(index, pricing.sellingPrice)}
                        disabled={pricing.base <= 0}
                        className="rounded-full! px-4! bg-white! text-[#12682c]! border-white! font-extrabold! hover:bg-emerald-50! disabled:opacity-60! shadow-xs"
                      >
                        Apply to Selling Price
                      </Button>
                    </div>
                  </div>
                  );
                })()}

                {rowError && <p className="m-0 text-meta text-danger">{rowError}</p>}

                {confirmKey === row.key && (
                  <div className="flex flex-wrap items-center gap-2 p-2 rounded-sm bg-surface-muted">
                    <span className="text-body text-text flex-1 min-w-0">
                      Remove {label}? Sellers&apos; offers of this size stop selling.
                    </span>
                    <Button type="button" variant="danger" size="sm" onClick={() => remove(index)} className="min-h-11">
                      Remove
                    </Button>
                    <Button type="button" variant="ghost" size="sm" onClick={() => setConfirmKey(null)} className="min-h-11">
                      Keep
                    </Button>
                  </div>
                )}
              </motion.li>
            );
          })}
        </AnimatePresence>
      </ul>

      <div className="flex items-center gap-3">
        <Button
          ref={addRef}
          type="button"
          variant="outline"
          size="sm"
          onClick={() => onChange([...rows, newSizeRow()])}
          disabled={rows.length >= MAX_SIZES}
          className="rounded-full! px-4!"
        >
          + Add size
        </Button>
        {rows.length >= MAX_SIZES && <span className="text-meta text-text-secondary">At most 10 sizes.</span>}
      </div>

      {!withBase && (
        <div className="flex flex-wrap items-center gap-3 p-3 rounded-md bg-surface-subtle border border-border mt-1">
          <span className="text-meta font-medium text-text">GST Rate (%):</span>
          <div className="w-24">
            <Input
              type="number"
              min="0"
              max="100"
              step="any"
              value={gst}
              onChange={(e) => onGstChange?.(e.target.value)}
              className="tabular-nums"
            />
          </div>
          <div className="flex gap-1.5 flex-wrap">
            {["0", "5", "12", "18", "40"].map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => onGstChange?.(r)}
                className={`text-meta px-2 py-1 rounded border transition-colors ${
                  gst === r
                    ? "bg-primary text-white border-primary font-semibold"
                    : "bg-surface text-text-secondary border-border hover:bg-surface-subtle"
                }`}
              >
                {r}%
              </button>
            ))}
          </div>
        </div>
      )}

      <p aria-live="polite" className="sr-only">
        {announcement}
      </p>
    </fieldset>
  );
}

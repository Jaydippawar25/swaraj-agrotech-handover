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
    <fieldset className="m-0 p-0 border-0 flex flex-col gap-2" disabled={disabled}>
      <div className="flex flex-col gap-0.5">
        <legend className="text-label font-medium text-text">Sizes & Pricing</legend>
        <p className="m-0 text-meta text-text-secondary leading-snug">
          Set selling price per size. {withBase ? "Base price (incl. GST) is company cost used for commission." : "Sellers choose pack sizes."}
        </p>
      </div>

      <ul className="m-0 p-0 list-none flex flex-col gap-2">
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
                className="flex flex-col gap-2 p-3 rounded-md border border-border bg-surface"
              >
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
                {withBase && (
                  <div className="p-3.5 rounded-md bg-surface-subtle border border-border flex flex-col gap-3 mt-1">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-2">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-meta text-text flex items-center gap-1.5">
                          <span>🧮</span> Pricing Breakdown & Formula
                        </span>
                        <span className="text-meta text-text-secondary">
                          (Base: <strong className="text-text">₹{pricing.base > 0 ? pricing.base.toFixed(2) : "0.00"}</strong>)
                        </span>
                      </div>

                      <label className="flex items-center gap-1.5 text-meta text-text-secondary cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={rowCalc.autoApply}
                          onChange={(e) => updateCalcState(row.key, { autoApply: e.target.checked }, row, index)}
                          className="w-3.5 h-3.5 rounded border-border text-primary cursor-pointer"
                        />
                        <span>Auto-fill Selling Price</span>
                      </label>
                    </div>

                    {/* 6 Input Boxes: Margins, Commissions + GST Rate Shown Last */}
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
                      <div className="flex flex-col gap-1">
                        <label className="text-meta font-medium text-text">Our Profit (%)</label>
                        <Input
                          type="number"
                          min="0"
                          max="500"
                          step="any"
                          value={rowCalc.profitPercent}
                          onChange={(e) => updateCalcState(row.key, { profitPercent: e.target.value }, row, index)}
                          className="tabular-nums"
                        />
                        <span className="text-meta text-text-secondary">₹{pricing.profit.toFixed(2)}</span>
                      </div>

                      <div className="flex flex-col gap-1">
                        <label className="text-meta font-medium text-text">20% Commission (%)</label>
                        <Input
                          type="number"
                          min="0"
                          max="100"
                          step="any"
                          value={rowCalc.commissionPercent}
                          onChange={(e) => updateCalcState(row.key, { commissionPercent: e.target.value }, row, index)}
                          className="tabular-nums"
                        />
                        <span className="text-meta text-text-secondary">₹{pricing.commission.toFixed(2)}</span>
                      </div>

                      <div className="flex flex-col gap-1">
                        <label className="text-meta font-medium text-text">10% Yearly Pool (%)</label>
                        <Input
                          type="number"
                          min="0"
                          max="100"
                          step="any"
                          value={rowCalc.yearlyPercent}
                          onChange={(e) => updateCalcState(row.key, { yearlyPercent: e.target.value }, row, index)}
                          className="tabular-nums"
                        />
                        <span className="text-meta text-text-secondary">₹{pricing.yearly.toFixed(2)}</span>
                      </div>

                      <div className="flex flex-col gap-1">
                        <label className="text-meta font-medium text-text">5% Rewards (%)</label>
                        <Input
                          type="number"
                          min="0"
                          max="100"
                          step="any"
                          value={rowCalc.rewardsPercent}
                          onChange={(e) => updateCalcState(row.key, { rewardsPercent: e.target.value }, row, index)}
                          className="tabular-nums"
                        />
                        <span className="text-meta text-text-secondary">₹{pricing.rewards.toFixed(2)}</span>
                      </div>

                      <div className="flex flex-col gap-1">
                        <label className="text-meta font-medium text-text">5% Transport (%)</label>
                        <Input
                          type="number"
                          min="0"
                          max="100"
                          step="any"
                          value={rowCalc.transportPercent}
                          onChange={(e) => updateCalcState(row.key, { transportPercent: e.target.value }, row, index)}
                          className="tabular-nums"
                        />
                        <span className="text-meta text-text-secondary">₹{pricing.transport.toFixed(2)}</span>
                      </div>

                      {/* 6. GST Rate (%) - SHOWN LAST! */}
                      <div className="flex flex-col gap-1">
                        <label className="text-meta font-medium text-text">GST Rate (%)</label>
                        <Input
                          type="number"
                          min="0"
                          max="100"
                          step="any"
                          value={gst}
                          onChange={(e) => onGstChange?.(e.target.value)}
                          className="tabular-nums"
                        />
                        <div className="flex items-center justify-between gap-1 flex-wrap">
                          <span className="text-meta text-text-secondary">₹{pricing.gstAmount.toFixed(2)}</span>
                          <div className="flex gap-1 flex-wrap">
                            {["0", "5", "12", "18", "40"].map((r) => (
                              <button
                                key={r}
                                type="button"
                                onClick={() => onGstChange?.(r)}
                                className={`text-[10px] px-1 py-0.5 rounded border transition-colors ${
                                  gst === r
                                    ? "bg-primary text-white border-primary font-bold"
                                    : "bg-surface text-text-secondary border-border hover:bg-surface-subtle"
                                }`}
                              >
                                {r}%
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Calculation Summary Footer */}
                    <div className="pt-2.5 border-t border-border flex flex-wrap items-center justify-between gap-3 text-meta">
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                        <span>
                          Subtotal (Base + Margins): <strong className="text-text font-semibold">₹{pricing.subtotal.toFixed(2)}</strong>
                        </span>
                        <span>
                          + GST ({pricing.gstPct}%): <strong className="text-text font-semibold">₹{pricing.gstAmount.toFixed(2)}</strong>
                        </span>
                        <span className="bg-primary-soft text-primary px-2.5 py-1 rounded-md font-semibold text-body">
                          Selling Price: ₹{pricing.sellingPrice.toFixed(2)}
                        </span>
                      </div>

                      <Button
                        type="button"
                        size="sm"
                        variant="primary"
                        onClick={() => applySellingPrice(index, pricing.sellingPrice)}
                        disabled={pricing.base <= 0}
                      >
                        Apply to Selling Price
                      </Button>
                    </div>
                  </div>
                )}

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
        >
          Add size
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

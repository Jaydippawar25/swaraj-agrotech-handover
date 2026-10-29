"use client";

import React, { useLayoutEffect, useRef, useState } from "react";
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

export function SizesEditor({ rows, onChange, disabled = false, withBase = false }: SizesEditorProps) {
  const [confirmKey, setConfirmKey] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");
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
      <legend className="text-label font-medium text-text">Sizes</legend>
      <p className="m-0 -mt-1 text-meta text-text-secondary">
        Each size has its own selling price. Sellers choose which sizes they sell and in packs of how many.
      </p>
      {withBase && (
        <p className="m-0 -mt-1 text-meta text-text-secondary">
          Base price: what the company pays, including GST. Commission is paid on the base price without GST.
        </p>
      )}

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
                <div className={`grid grid-cols-2 gap-2 items-end ${withBase ? "sm:grid-cols-[1fr_1fr_1fr_1fr_auto]" : "sm:grid-cols-[1fr_1fr_1fr_auto]"}`}>
                  {standard && !showAmount ? (
                    <div className="flex flex-col gap-1.5">
                      <span className="text-label font-medium text-text">Amount</span>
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
                        label="Amount"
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
                      onChange={(e) => setRow(index, { ...row, baseText: e.target.value })}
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
                        className="min-h-11 min-w-11"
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
                        className="min-h-11 min-w-11"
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
                      className="min-h-11 min-w-11 text-danger"
                    >
                      <TrashIcon />
                    </Button>
                  </div>
                </div>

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
          onClick={() => onChange([...rows, newSizeRow()])}
          disabled={rows.length >= MAX_SIZES}
          className="min-h-11"
        >
          Add size
        </Button>
        {rows.length >= MAX_SIZES && <span className="text-meta text-text-secondary">At most 10 sizes.</span>}
      </div>

      <p aria-live="polite" className="sr-only">
        {announcement}
      </p>
    </fieldset>
  );
}

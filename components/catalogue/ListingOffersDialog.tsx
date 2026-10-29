"use client";

import React, { useId, useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { PackStepper } from "@/components/catalogue/PackStepper";
import { formatCataloguePaise } from "@/lib/catalogue-price";
import { transitionBase } from "@/lib/motion";
import {
  checkRow,
  offerRowText,
  offerRows,
  offersToSave,
  packChanged,
  rowPackPricePaise,
  type OfferRow,
} from "@/lib/catalogue/offers-form";
import { MAX_AVAILABLE_PACKS, MAX_PACK_SIZE, type OfferInput } from "@/lib/catalogue/sizes";
import type { ListingOffer, ProductSize } from "@/lib/types";

/**
 * M6.4 E3b — "Sell {product}" (UX §2.3): the seller picks the sizes they sell,
 * the pack of each (1–100) and their stock in packs. Prices are the
 * catalogue's; the pack price is shown, never entered. Replaces
 * `ListingQtyDialog` and `/store`'s Set Qty dialog. `onSubmit` saves through
 * `PUT /api/me/listings/[productId]` and throws with the server's message.
 *
 * v0.7.0: a size without a base price shows, disabled, as "{label} · Not on
 * sale yet" (`offerRowText`).
 */
export interface ListingOffersDialogProps {
  productName: string;
  sizes: readonly ProductSize[];
  /** The saved offers when editing; null when adding. */
  saved: Record<string, ListingOffer> | null;
  onSubmit: (offers: OfferInput[]) => Promise<void>;
  onClose: () => void;
}

function OfferCard({
  row,
  disabled,
  onChange,
}: {
  row: OfferRow;
  disabled: boolean;
  onChange: (next: OfferRow) => void;
}) {
  const regionId = useId();
  const check = checkRow(row);
  const packPrice = rowPackPricePaise(row);
  const open = row.checked && row.ready;
  return (
    <div className={`rounded-md border transition-colors duration-fast ${open ? "border-primary bg-primary-soft" : "border-border"} ${row.ready ? "" : "opacity-60"}`}>
      <label className={`flex items-center gap-3 min-h-11 p-3 ${row.ready ? "cursor-pointer" : "cursor-not-allowed"}`}>
        <input
          type="checkbox"
          checked={row.checked}
          disabled={disabled || !row.ready}
          onChange={(e) => onChange({ ...row, checked: e.target.checked })}
          aria-controls={row.ready ? regionId : undefined}
          aria-expanded={row.ready ? row.checked : undefined}
          className="w-4 h-4 accent-primary"
        />
        <span className="text-body text-text">{offerRowText(row, formatCataloguePaise(row.sizePricePaise))}</span>
      </label>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            id={regionId}
            key="region"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={transitionBase}
            className="overflow-hidden"
          >
            <div className="flex flex-col gap-3 px-3 pb-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <PackStepper
                  label="Pack of"
                  ariaLabel={`Pack of, ${row.label}`}
                  value={row.packText}
                  onChange={(v) => onChange({ ...row, packText: v })}
                  min={1}
                  max={MAX_PACK_SIZE}
                  disabled={disabled}
                  error={check.packError ?? undefined}
                />
                <PackStepper
                  label="Packs in stock"
                  ariaLabel={`Packs in stock, ${row.label}`}
                  value={row.stockText}
                  onChange={(v) => onChange({ ...row, stockText: v })}
                  min={0}
                  max={MAX_AVAILABLE_PACKS}
                  disabled={disabled}
                  error={check.stockError ?? undefined}
                />
              </div>
              <p className="m-0 text-meta text-text-secondary" aria-live="polite">
                {packPrice !== null && `Pack price ${formatCataloguePaise(packPrice)}`}
                {check.stock === 0 && !check.stockError && " · Buyers can't order this yet"}
              </p>
              {packChanged(row) && (
                <p className="m-0 text-meta text-warning">Changing the pack size: check your stock is counted in the new packs.</p>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export function ListingOffersDialog({ productName, sizes, saved, onSubmit, onClose }: ListingOffersDialogProps) {
  const [rows, setRows] = useState<OfferRow[]>(() => offerRows(sizes, saved));
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const result = useMemo(() => offersToSave(rows), [rows]);
  const noneChecked = rows.every((r) => !r.checked);

  const submit = async (event?: React.FormEvent) => {
    event?.preventDefault();
    if (!result.ok || submitting) return;
    setSubmitting(true);
    setError("");
    try {
      await onSubmit(result.offers);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save your offers. Please try again.");
      setSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen
      onClose={onClose}
      dismissible={!submitting}
      size="lg"
      title={`Sell ${productName}`}
      description="Prices are set by Swaraj Agrotech. You choose the sizes, the pack and your stock."
    >
      <form onSubmit={submit} className="flex flex-col gap-4 mt-2">
        <fieldset className="m-0 p-0 border-0 flex flex-col gap-2">
          <legend className="mb-2 text-label font-medium text-text">Sizes you sell</legend>
          {rows.map((row, index) => (
            <OfferCard
              key={row.sizeId}
              row={row}
              disabled={submitting}
              onChange={(next) => {
                setRows((all) => all.map((r, i) => (i === index ? next : r)));
                setError("");
              }}
            />
          ))}
        </fieldset>
        {noneChecked && <p className="m-0 text-meta text-text-secondary">Choose at least one size.</p>}

        {error && (
          <p role="alert" className="m-0 text-body text-danger p-3 rounded-sm bg-[color-mix(in_oklab,var(--danger)_10%,transparent)]">
            {error}
          </p>
        )}

        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose} disabled={submitting} className="min-h-11">
            Cancel
          </Button>
          <Button type="submit" variant="primary" loading={submitting} disabled={!result.ok} className="min-h-11">
            Save offers
          </Button>
        </div>
      </form>
    </Modal>
  );
}

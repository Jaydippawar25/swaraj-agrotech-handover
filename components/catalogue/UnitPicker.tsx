"use client";

import React, { useEffect, useRef } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { formatCataloguePaise } from "@/lib/catalogue-price";
import { fadeVariants, staggerContainer, staggerItem, transitionFast } from "@/lib/motion";
import {
  optionAccessibleName,
  sellerStockText,
  type SellerOptionData,
  type UnitOptionData,
} from "@/lib/catalogue/unit-picker";

/**
 * M6.4 E3b — "Select unit" and "Sold by" on `/products/[id]` (UX §2.4, Option
 * A): native radio groups of cards. On a phone the units are a horizontally
 * scrolling row (the selected one kept in view); on a desktop they wrap three
 * to a row. An option nobody has in stock is last, disabled, "Out of stock".
 * Logic: `lib/catalogue/unit-picker.ts`.
 */

const STAGGER_CAP = 12;

function Check() {
  return (
    <motion.span
      initial={{ scale: 0.9, opacity: 0 }}
      animate={{ scale: 1, opacity: 1 }}
      transition={transitionFast}
      aria-hidden="true"
      className="absolute top-2 right-2 inline-flex items-center justify-center w-5 h-5 rounded-full bg-primary text-primary-fg text-meta"
    >
      ✓
    </motion.span>
  );
}

export function UnitPicker({
  options,
  selectedKey,
  onSelect,
}: {
  options: readonly UnitOptionData[];
  selectedKey: string | null;
  onSelect: (key: string) => void;
}) {
  const selectedRef = useRef<HTMLLabelElement>(null);

  useEffect(() => {
    // Keep the selected option in view in the phone's scroll row.
    selectedRef.current?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [selectedKey]);

  return (
    <fieldset className="m-0 p-0 border-0 min-w-0">
      <legend className="mb-3 text-title font-medium text-text">Select unit</legend>
      <motion.div
        variants={staggerContainer}
        initial="hidden"
        animate="visible"
        className="flex gap-3 overflow-x-auto sw-scroll snap-x snap-mandatory pb-2 md:grid md:grid-cols-3 md:overflow-visible md:pb-0"
      >
        {options.map((option, index) => {
          const selected = option.key === selectedKey;
          const disabled = !option.inStock;
          return (
            <motion.label
              key={option.key}
              ref={selected ? selectedRef : undefined}
              variants={index < STAGGER_CAP ? staggerItem : undefined}
              className={`relative snap-start shrink-0 w-32 md:w-auto flex flex-col gap-0.5 min-h-11 p-3 rounded-md border transition-colors duration-fast ${
                selected ? "border-primary bg-primary-soft" : "border-border bg-surface"
              } ${disabled ? "opacity-60 cursor-not-allowed" : "cursor-pointer hover:bg-surface-muted"}`}
            >
              <input
                type="radio"
                name="sw-unit"
                value={option.key}
                checked={selected}
                disabled={disabled}
                onChange={() => onSelect(option.key)}
                aria-label={optionAccessibleName(option)}
                className="sr-only peer"
              />
              <span aria-hidden="true" className="text-body font-medium text-text pr-5">
                {option.sizeLabel}
              </span>
              {option.packSize > 1 && (
                <span aria-hidden="true" className="text-meta text-text-secondary">
                  Pack of {option.packSize}
                </span>
              )}
              <span aria-hidden="true" className="font-display font-semibold text-text tabular-nums">
                {formatCataloguePaise(option.packPricePaise)}
              </span>
              <span aria-hidden="true" className="text-meta text-text-muted tabular-nums">
                {disabled ? "Out of stock" : option.packSize > 1 ? `${formatCataloguePaise(option.unitPricePaise)} each` : " "}
              </span>
              {selected && <Check />}
              <span className="pointer-events-none absolute inset-0 rounded-md peer-focus-visible:shadow-focus-ring" aria-hidden="true" />
            </motion.label>
          );
        })}
      </motion.div>
    </fieldset>
  );
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  return (parts.length > 1 ? parts[0][0] + parts[parts.length - 1][0] : parts[0].slice(0, 2)).toUpperCase();
}

export function SellerChoice({
  optionKey,
  sellers,
  selectedSellerId,
  onSelect,
}: {
  /** Changes when the unit changes, so the list cross-fades. */
  optionKey: string;
  sellers: readonly SellerOptionData[];
  selectedSellerId: string | null;
  onSelect: (sellerId: string) => void;
}) {
  return (
    <fieldset className="m-0 p-0 border-0 min-w-0">
      <legend className="mb-3 text-title font-medium text-text">Sold by</legend>
      <AnimatePresence mode="wait" initial={false}>
        <motion.div key={optionKey} variants={fadeVariants} initial="hidden" animate="visible" exit="exit" className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {sellers.map((seller) => {
            const selected = seller.sellerId === selectedSellerId;
            return (
              <label
                key={seller.sellerId}
                className={`relative flex items-center gap-3 min-h-11 p-3 rounded-md border cursor-pointer transition-colors duration-fast ${
                  selected ? "border-primary bg-primary-soft" : "border-border bg-surface hover:bg-surface-muted"
                }`}
              >
                <input
                  type="radio"
                  name="sw-seller"
                  value={seller.sellerId}
                  checked={selected}
                  onChange={() => onSelect(seller.sellerId)}
                  aria-label={`${seller.sellerName}, ${sellerStockText(seller.availablePacks)}`}
                  className="sr-only peer"
                />
                <span aria-hidden="true" className="w-10 h-10 shrink-0 rounded-full bg-primary-soft text-primary flex items-center justify-center font-semibold text-body">
                  {initials(seller.sellerName)}
                </span>
                <span aria-hidden="true" className="flex flex-col min-w-0">
                  <span className="text-body font-medium text-text truncate">{seller.sellerName}</span>
                  <span className={`text-meta tabular-nums ${seller.availablePacks <= 5 ? "text-warning" : "text-text-secondary"}`}>
                    {sellerStockText(seller.availablePacks)}
                  </span>
                </span>
                {selected && <Check />}
                <span className="pointer-events-none absolute inset-0 rounded-md peer-focus-visible:shadow-focus-ring" aria-hidden="true" />
              </label>
            );
          })}
        </motion.div>
      </AnimatePresence>
    </fieldset>
  );
}

"use client";

import React, { useId } from "react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";

/**
 * M6.4 E3b — a numeric stepper (UX §2.3): − and + at 44px around a text input
 * (`inputMode="numeric"`), ↑/↓ change it by one, the value stays a string so
 * the field can be cleared while typing. Generalises the stepper of the old
 * `ListingQtyDialog`; used for "Pack of", "Packs in stock" and the buyer's
 * "Packs".
 */
export interface PackStepperProps {
  label: string;
  /** The accessible name of the input when it differs from the label ("Pack of, 100 ml"). */
  ariaLabel?: string;
  value: string;
  onChange: (value: string) => void;
  min: number;
  max: number;
  disabled?: boolean;
  error?: string;
  helperText?: string;
}

/** The whole number the text holds, or null. */
export function stepperNumber(text: string): number | null {
  const trimmed = text.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const n = Number(trimmed);
  return Number.isSafeInteger(n) ? n : null;
}

export function PackStepper({ label, ariaLabel, value, onChange, min, max, disabled = false, error, helperText }: PackStepperProps) {
  const id = useId();
  const helpId = `${id}-help`;
  const current = stepperNumber(value);
  const step = (delta: number) => {
    const base = current ?? min;
    onChange(String(Math.min(max, Math.max(min, base + delta))));
  };
  const name = ariaLabel ?? label;

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-end gap-2">
        <Button
          type="button"
          variant="outline"
          size="icon"
          onClick={() => step(-1)}
          disabled={disabled || (current ?? min) <= min}
          aria-label={`Decrease ${name}`}
          className="min-h-11 min-w-11"
        >
          −
        </Button>
        <div className="flex-1 min-w-0">
          <Input
            id={id}
            label={label}
            aria-label={ariaLabel}
            type="text"
            inputMode="numeric"
            autoComplete="off"
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "ArrowUp") {
                e.preventDefault();
                step(1);
              } else if (e.key === "ArrowDown") {
                e.preventDefault();
                step(-1);
              }
            }}
            disabled={disabled}
            error={Boolean(error)}
            aria-describedby={error || helperText ? helpId : undefined}
            className="text-center tabular-nums"
          />
        </div>
        <Button
          type="button"
          variant="outline"
          size="icon"
          onClick={() => step(1)}
          disabled={disabled || (current ?? min) >= max}
          aria-label={`Increase ${name}`}
          className="min-h-11 min-w-11"
        >
          +
        </Button>
      </div>
      {(error || helperText) && (
        <span id={helpId} className={`text-meta ${error ? "text-danger" : "text-text-muted"}`}>
          {error || helperText}
        </span>
      )}
    </div>
  );
}

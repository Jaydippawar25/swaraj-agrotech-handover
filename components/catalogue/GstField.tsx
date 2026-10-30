"use client";

import React, { useId } from "react";
import { Button } from "@/components/ui/Button";
import { GST_QUICK_PICKS_BP, gstBpToPercent, gstHelperText, percentToGstBp } from "@/lib/gst";

/**
 * M6.4 E2 — the product form's GST rate (UX §2.2): quick picks (0%, 5%, 12%,
 * 18%, 40%; v0.7.0 adds 12%) as toggle buttons, and a typed rate. A pick fills the field and
 * shows pressed; typing a value equal to a pick presses it; any other value
 * presses none. Parsing and errors come from `lib/gst.ts` (0–100, at most 2
 * decimals); the server checks the stored basis points again.
 *
 * v0.7.0: the helper reads "Included in both prices." for the superadmin
 * (`withBase`, who sees the base and selling prices) and "Included in the
 * price." for an admin (`gstHelperText`).
 */
export function GstField({
  value,
  onChange,
  disabled = false,
  withBase = false,
}: {
  /** The rate as typed, e.g. "18" or "12.5". */
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  /** v0.7.0: the superadmin's form, with base prices. */
  withBase?: boolean;
}) {
  const helpId = useId();
  const parsed = percentToGstBp(value);
  const error = value.trim().length > 0 && !parsed.ok ? parsed.error : "";
  const pressedBp = parsed.ok ? parsed.gstBp : null;

  return (
    <fieldset className="m-0 p-0 border-0 flex flex-col gap-1.5" disabled={disabled}>
      <div className="flex items-center justify-between gap-2">
        <legend className="text-label font-medium text-text">GST rate</legend>
        <span id={helpId} className={`text-meta ${error ? "text-danger" : "text-text-muted"}`}>
          {error || gstHelperText(withBase)}
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Quick picks">
          {GST_QUICK_PICKS_BP.map((bp) => (
            <Button
              key={bp}
              type="button"
              variant={pressedBp === bp ? "primary" : "outline"}
              aria-pressed={pressedBp === bp}
              onClick={() => onChange(gstBpToPercent(bp))}
              className="h-9 px-2.5 text-xs tabular-nums"
            >
              {gstBpToPercent(bp)}%
            </Button>
          ))}
        </div>
        <div className="flex items-center gap-1.5 ml-auto">
          <span className="text-meta text-text-secondary whitespace-nowrap">Or rate:</span>
          <div className="relative w-20">
            <input
              type="text"
              inputMode="decimal"
              autoComplete="off"
              value={value}
              onChange={(e) => onChange(e.target.value)}
              placeholder="0"
              aria-describedby={helpId}
              className={`h-9 w-full pl-2.5 pr-6 rounded-md font-sans text-body outline-none bg-surface border transition-colors ${
                error
                  ? "border-danger text-danger"
                  : "border-border text-text focus-visible:border-primary focus-visible:shadow-focus-soft"
              }`}
            />
            <span aria-hidden="true" className="absolute right-2 top-2 text-meta text-text-secondary pointer-events-none">
              %
            </span>
          </div>
        </div>
      </div>
    </fieldset>
  );
}

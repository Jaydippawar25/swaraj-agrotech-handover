"use client";

import React, { useId } from "react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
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
    <fieldset className="m-0 p-0 border-0 flex flex-col gap-2" disabled={disabled}>
      <legend className="mb-2 text-label font-medium text-text">GST rate</legend>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Quick picks">
        {GST_QUICK_PICKS_BP.map((bp) => (
          <Button
            key={bp}
            type="button"
            variant={pressedBp === bp ? "primary" : "outline"}
            aria-pressed={pressedBp === bp}
            onClick={() => onChange(gstBpToPercent(bp))}
            className="min-h-11 min-w-16 tabular-nums"
          >
            {gstBpToPercent(bp)}%
          </Button>
        ))}
      </div>
      <div className="flex items-end gap-2">
        <div className="flex-1 min-w-0">
          <Input
            label="Or type a rate"
            inputMode="decimal"
            autoComplete="off"
            value={value}
            onChange={(e) => onChange(e.target.value)}
            error={Boolean(error)}
            aria-describedby={helpId}
          />
        </div>
        <span aria-hidden="true" className="h-10 flex items-center text-body text-text-secondary">
          %
        </span>
      </div>
      <span id={helpId} className={`text-meta ${error ? "text-danger" : "text-text-muted"}`}>
        {error || gstHelperText(withBase)}
      </span>
    </fieldset>
  );
}

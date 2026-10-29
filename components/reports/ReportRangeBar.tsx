"use client";

import React, { useId, useRef, useState } from "react";
import { Select } from "@/components/ui/Select";
import { Input } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";
import { PRESETS, type Granularity, type PresetId } from "@/lib/reports/range";
import {
  customRangeError,
  granularityOptions,
  rangeContextLine,
  resolveGranularity,
  type ReportQueryState,
} from "@/lib/reports/ui-logic";
import { istDateOf, makeRange, presetRange } from "@/lib/reports/range";

/**
 * The one range bar that scopes the whole page (UX spec §2.1, §5): a preset
 * menu, a custom range applied with a button (nothing refetches while a date
 * is half-typed), and Day / Week / Month. Under it, the context line, the
 * fall-back note, and any page-level notice (a range error or the cap).
 */

/** A radiogroup of options (granularity; the products view), with roving focus and arrow keys. */
export function Segmented<V extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: Array<{ value: V; label: string; disabled?: boolean }>;
  value: V;
  onChange: (value: V) => void;
}) {
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  const enabled = options.map((o, i) => (o.disabled ? -1 : i)).filter((i) => i >= 0);

  const onKeyDown = (e: React.KeyboardEvent, index: number) => {
    const pos = enabled.indexOf(index);
    let next: number | null = null;
    if (e.key === "ArrowRight" || e.key === "ArrowDown") next = enabled[(pos + 1) % enabled.length];
    if (e.key === "ArrowLeft" || e.key === "ArrowUp") next = enabled[(pos - 1 + enabled.length) % enabled.length];
    if (next === null) return;
    e.preventDefault();
    onChange(options[next].value);
    refs.current[next]?.focus();
  };

  return (
    <div role="radiogroup" aria-label={label} className="inline-flex h-11 md:h-10 rounded-md border border-border bg-surface p-0.5 gap-0.5">
      {options.map((o, i) => {
        const checked = o.value === value;
        return (
          <button
            key={o.value}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="radio"
            aria-checked={checked}
            disabled={o.disabled}
            tabIndex={checked ? 0 : -1}
            onClick={() => onChange(o.value)}
            onKeyDown={(e) => onKeyDown(e, i)}
            className={`h-full px-3 rounded-sm text-label transition-colors duration-fast ease-out outline-none focus-visible:shadow-focus-ring ${
              checked
                ? "bg-primary-soft text-primary"
                : o.disabled
                ? "text-text-muted cursor-not-allowed"
                : "text-text-secondary hover:bg-surface-muted"
            }`}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

export function ReportRangeBar({
  state,
  now,
  onChange,
  notice,
}: {
  state: ReportQueryState;
  now: number;
  onChange: (next: Pick<ReportQueryState, "selection" | "range" | "chosenGranularity">) => void;
  notice: string | null;
}) {
  const errorId = useId();
  const [customOpen, setCustomOpen] = useState(state.selection.kind === "custom");
  const [from, setFrom] = useState(state.range.from);
  const [to, setTo] = useState(state.range.to);
  const today = istDateOf(now);

  const selectValue = customOpen || state.selection.kind === "custom" ? "custom" : state.selection.preset;
  const error = customOpen ? customRangeError(from, to, now) : null;
  const unchanged = state.selection.kind === "custom" && from === state.range.from && to === state.range.to;

  const keepGranularity = (days: number): Granularity | null =>
    state.chosenGranularity && resolveGranularity(state.chosenGranularity, days) === state.chosenGranularity
      ? state.chosenGranularity
      : null;

  const onPreset = (value: string) => {
    if (value === "custom") {
      setCustomOpen(true);
      setFrom(state.range.from);
      setTo(state.range.to);
      return;
    }
    setCustomOpen(false);
    const preset = value as PresetId;
    const range = presetRange(preset, now);
    onChange({ selection: { kind: "preset", preset }, range, chosenGranularity: keepGranularity(range.days) });
  };

  const onApply = () => {
    if (error) return;
    const range = makeRange(from, to);
    onChange({ selection: { kind: "custom" }, range, chosenGranularity: keepGranularity(range.days) });
  };

  return (
    <form
      role="search"
      aria-label="Report period"
      className="flex flex-col gap-3 mb-6 print:hidden"
      onSubmit={(e) => {
        e.preventDefault();
        onApply();
      }}
    >
      <div className="flex flex-col gap-3 md:flex-row md:flex-wrap md:items-end">
        <div className="md:w-56">
          <Select label="Period" value={selectValue} onChange={(e) => onPreset(e.target.value)} className="h-11 md:h-10">
            {PRESETS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
            <option value="custom">Custom…</option>
          </Select>
        </div>
        {customOpen && (
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <Input
              label="From"
              type="date"
              value={from}
              max={today}
              onChange={(e) => setFrom(e.target.value)}
              className="h-11 md:h-10"
              error={Boolean(error)}
              aria-describedby={error ? errorId : undefined}
            />
            <Input
              label="To"
              type="date"
              value={to}
              max={today}
              onChange={(e) => setTo(e.target.value)}
              className="h-11 md:h-10"
              error={Boolean(error)}
              aria-describedby={error ? errorId : undefined}
            />
            <Button type="submit" disabled={Boolean(error) || unchanged} className="h-11 md:h-10">
              Apply
            </Button>
          </div>
        )}
        <div className="flex flex-col gap-1.5">
          {/* The same label style and gap as Select's "Period", so both share one baseline. */}
          <span className="text-label font-medium text-text" aria-hidden="true">
            Granularity
          </span>
          <Segmented
            label="Granularity"
            options={granularityOptions(state.range.days)}
            value={state.granularity}
            onChange={(g) => onChange({ selection: state.selection, range: state.range, chosenGranularity: g })}
          />
        </div>
      </div>
      {error && (
        <p id={errorId} className="m-0 text-meta text-danger">
          {error}
        </p>
      )}
      <p className="m-0 text-meta text-text-secondary">{rangeContextLine(state.range, state.granularity)}</p>
      {state.fellBack && (
        <p className="m-0 text-meta text-text-muted">That link&apos;s period wasn&apos;t valid, so the last 30 days are shown.</p>
      )}
      {granularityOptions(state.range.days)[0].disabled && (
        <p className="m-0 text-meta text-text-muted">Day is available for ranges up to 120 days.</p>
      )}
      {notice && (
        <p role="status" className="m-0 text-body text-danger">
          {notice}
        </p>
      )}
    </form>
  );
}

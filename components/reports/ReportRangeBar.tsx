"use client";

import React, { useId, useRef, useState } from "react";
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
    <div role="radiogroup" aria-label={label} className="sw-reports-segmented-box">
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
            className={checked ? "sw-reports-segmented-active" : "sw-reports-segmented-idle"}
          >
            {o.value === "day" && (
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <rect x="3" y="4" width="18" height="18" rx="2" ry="2" />
                <line x1="16" y1="2" x2="16" y2="6" />
                <line x1="8" y1="2" x2="8" y2="6" />
                <line x1="3" y1="10" x2="21" y2="10" />
              </svg>
            )}
            {o.value === "week" && (
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <line x1="18" y1="20" x2="18" y2="10" />
                <line x1="12" y1="20" x2="12" y2="4" />
                <line x1="6" y1="20" x2="6" y2="14" />
              </svg>
            )}
            {o.value === "month" && (
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <rect x="3" y="4" width="18" height="18" rx="2" ry="2" />
                <line x1="16" y1="2" x2="16" y2="6" />
                <line x1="8" y1="2" x2="8" y2="6" />
                <line x1="3" y1="10" x2="21" y2="10" />
              </svg>
            )}
            <span>{o.label}</span>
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
      className="sw-reports-range-card flex flex-col gap-3 print:hidden"
      onSubmit={(e) => {
        e.preventDefault();
        onApply();
      }}
    >
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        {/* Left: Period dropdown */}
        <div className="flex flex-col gap-1.5">
          <label className="sw-reports-section-label">
            <svg
              width="15"
              height="15"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="text-primary"
            >
              <rect x="3" y="4" width="18" height="18" rx="2" ry="2" />
              <line x1="16" y1="2" x2="16" y2="6" />
              <line x1="8" y1="2" x2="8" y2="6" />
              <line x1="3" y1="10" x2="21" y2="10" />
            </svg>
            Period
          </label>
          <div className="relative inline-block">
            <div className="absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none text-primary">
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <rect x="3" y="4" width="18" height="18" rx="2" ry="2" />
                <line x1="16" y1="2" x2="16" y2="6" />
                <line x1="8" y1="2" x2="8" y2="6" />
                <line x1="3" y1="10" x2="21" y2="10" />
              </svg>
            </div>
            <select
              value={selectValue}
              onChange={(e) => onPreset(e.target.value)}
              className="sw-reports-select"
            >
              {PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
              <option value="custom">Custom…</option>
            </select>
            <div className="absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none opacity-60">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="6 9 12 15 18 9" />
              </svg>
            </div>
          </div>
        </div>

        {/* Custom date range if open */}
        {customOpen && (
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <Input
              label="From"
              type="date"
              value={from}
              max={today}
              onChange={(e) => setFrom(e.target.value)}
              className="h-10"
              error={Boolean(error)}
              aria-describedby={error ? errorId : undefined}
            />
            <Input
              label="To"
              type="date"
              value={to}
              max={today}
              onChange={(e) => setTo(e.target.value)}
              className="h-10"
              error={Boolean(error)}
              aria-describedby={error ? errorId : undefined}
            />
            <Button type="submit" disabled={Boolean(error) || unchanged} className="h-10">
              Apply
            </Button>
          </div>
        )}

        {!customOpen && <div className="hidden lg:block w-px h-14 bg-border shrink-0" aria-hidden="true" />}

        {/* Right: Granularity segmented options + Trend Arrow with Leaves */}
        <div className="flex flex-col gap-1.5 sm:items-end">
          <span className="sw-reports-section-label" aria-hidden="true">
            <svg
              width="15"
              height="15"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="text-primary"
            >
              <line x1="18" y1="20" x2="18" y2="10" />
              <line x1="12" y1="20" x2="12" y2="4" />
              <line x1="6" y1="20" x2="6" y2="14" />
            </svg>
            Granularity
          </span>
          <div className="flex items-center gap-4">
            <Segmented
              label="Granularity"
              options={granularityOptions(state.range.days)}
              value={state.granularity}
              onChange={(g) => onChange({ selection: state.selection, range: state.range, chosenGranularity: g })}
            />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/images/reports-trend-arrow-clean.png"
              alt=""
              aria-hidden="true"
              className="hidden md:block h-12 w-auto object-contain select-none"
            />
          </div>
        </div>
      </div>

      {error && (
        <p id={errorId} className="m-0 text-meta text-danger">
          {error}
        </p>
      )}

      {/* Date comparison caption pill */}
      <div className="sw-reports-range-context-strip">
        <svg
          width="13"
          height="13"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="shrink-0 text-primary"
        >
          <circle cx="12" cy="12" r="10" />
          <polyline points="12 6 12 12 16 14" />
        </svg>
        <span>{rangeContextLine(state.range, state.granularity)}</span>
      </div>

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

import React from "react";

/**
 * `tone` and `label` are additive (M6.2 C4, UX spec §3): the default is the gold
 * achievement bar (rank progress since M6.3) every existing caller gets, unchanged. `primary` is for upload
 * progress (fill on a `--primary-soft` track, 3.77:1); `label` names the bar
 * for assistive technology.
 */
const TONE = {
  gold: {
    track: "bg-[color-mix(in_oklab,var(--gold)_18%,transparent)]",
    fill: "bg-gold transition-[width] duration-300 ease-out",
  },
  primary: {
    track: "bg-primary-soft",
    fill: "bg-primary transition-[width] duration-fast ease-out",
  },
} as const;

export function ProgressBar({
  value,
  max = 100,
  tone = "gold",
  label,
}: {
  value: number;
  max?: number;
  tone?: keyof typeof TONE;
  label?: string;
}) {
  const percent = Math.min(100, Math.max(0, (value / max) * 100));
  const classes = TONE[tone];

  return (
    <div
      role="progressbar"
      aria-valuenow={value}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-label={label}
      className={`h-2 rounded-full ${classes.track} overflow-hidden`}
    >
      <div
        className={`h-full rounded-full ${classes.fill}`}
        style={{ width: `${percent}%` }}
      />
    </div>
  );
}

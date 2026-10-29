import React from "react";
import { Badge } from "@/components/ui/Badge";
import { formatIst, relativeTime, rewardStatusPill } from "@/lib/ranks/view";

/**
 * M6.3 D4 — small shared pieces of the rank pages (UX §3 "Status pills").
 *
 * Every pill is the outline `silver` badge with a coloured icon: the word
 * carries the meaning, the icon the colour (the filled gold and green variants
 * fail 4.5:1 for 12px text in the light theme — M6.2 §6).
 */

const stroke = {
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.8,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
};

function Svg({ children, className }: { children: React.ReactNode; className: string }) {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" aria-hidden="true" className={`shrink-0 ${className}`} {...stroke}>
      {children}
    </svg>
  );
}

export function TrophyIcon({ className = "text-gold" }: { className?: string }) {
  return (
    <Svg className={className}>
      <path d="M8 4h8v4a4 4 0 0 1-8 0z" />
      <path d="M12 12v4M9 20h6M16 6h3a3 3 0 0 1-3 3M8 6H5a3 3 0 0 0 3 3" />
    </Svg>
  );
}

const PILL_ICON = {
  clock: (
    <Svg className="text-text-secondary">
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </Svg>
  ),
  check: (
    <Svg className="text-primary">
      <path d="m5 13 4 4L19 7" />
    </Svg>
  ),
  gift: (
    <Svg className="text-primary">
      <rect x="3" y="8" width="18" height="4" rx="1" />
      <path d="M12 8v13M5 12v9h14v-9M12 8a3 3 0 1 0-3-3c0 1.7 3 3 3 3s3-1.3 3-3a3 3 0 1 0-3 3" />
    </Svg>
  ),
  cross: (
    <Svg className="text-danger">
      <path d="M6 6l12 12M18 6L6 18" />
    </Svg>
  ),
} as const;

/** Waiting for approval / Credited / Handed over / Not approved. */
export function RewardStatusPill({ status }: { status: string }) {
  const pill = rewardStatusPill(status);
  return (
    <Badge variant="silver" icon={PILL_ICON[pill.icon]}>
      {pill.label}
    </Badge>
  );
}

/** A rank's name as a pill with the gold trophy. */
export function RankBadge({ name }: { name: string }) {
  return (
    <Badge variant="silver" icon={<TrophyIcon />}>
      {name}
    </Badge>
  );
}

/** The "Special admin" badge (UX §2.7): outline, with a gold star. */
export function SpecialAdminBadge() {
  return (
    <Badge
      variant="silver"
      icon={
        <Svg className="text-gold">
          <path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z" />
        </Svg>
      }
    >
      Special admin
    </Badge>
  );
}

/** The "Suspended" pill (UX §2.4.3). */
export function SuspendedPill() {
  return (
    <Badge
      variant="silver"
      icon={
        <Svg className="text-danger">
          <circle cx="12" cy="12" r="9" />
          <path d="M5.6 5.6l12.8 12.8" />
        </Svg>
      }
    >
      Suspended
    </Badge>
  );
}

/** A relative time with the IST date and time for hover and screen readers. */
export function TimeAgo({ iso, now }: { iso: string | null; now?: number }) {
  if (!iso) return <span>never</span>;
  const full = formatIst(iso);
  return (
    <time dateTime={iso} title={full}>
      {relativeTime(iso, now)}
      <span className="sr-only"> ({full})</span>
    </time>
  );
}

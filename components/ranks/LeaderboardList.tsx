"use client";

import React, { useRef } from "react";
import { motion } from "framer-motion";
import { Badge } from "@/components/ui/Badge";
import { Card } from "@/components/ui/Card";
import { fadeVariants, staggerContainer, staggerItem } from "@/lib/motion";

/**
 * M6.4 E5 — the leaderboard page's pieces (UX §2.7): the board switch, the rank
 * or band chips, the caller's own position card, and the list. Every figure
 * comes from the server as it is; nothing here sees an id (SI-33).
 */

export type BoardKey = "ranks" | "special";

const TAB_LABEL: Record<BoardKey, string> = { ranks: "Client ranks", special: "Special admin bands" };

/** A segmented control: ←/→ move and select, Enter/Space select (`role="tablist"`). */
export function BoardTabs({
  value,
  boards,
  panelId,
  onChange,
}: {
  value: BoardKey;
  boards: readonly BoardKey[];
  panelId: string;
  onChange: (b: BoardKey) => void;
}) {
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});
  const move = (delta: number) => {
    const i = boards.indexOf(value);
    const next = boards[(i + delta + boards.length) % boards.length];
    onChange(next);
    refs.current[next]?.focus();
  };
  return (
    <div
      role="tablist"
      aria-label="Leaderboards"
      className="inline-flex max-w-full gap-1 rounded-xl border border-border bg-surface-muted p-1"
      onKeyDown={(e) => {
        if (e.key === "ArrowRight") {
          e.preventDefault();
          move(1);
        } else if (e.key === "ArrowLeft") {
          e.preventDefault();
          move(-1);
        }
      }}
    >
      {boards.map((b) => {
        const selected = b === value;
        return (
          <button
            key={b}
            ref={(el) => {
              refs.current[b] = el;
            }}
            id={`board-tab-${b}`}
            type="button"
            role="tab"
            aria-selected={selected}
            aria-controls={panelId}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(b)}
            className={`min-h-11 md:min-h-10 px-4 rounded-lg text-label transition-colors duration-fast focus-visible:outline-none focus-visible:shadow-focus-ring ${
              selected ? "bg-surface text-text shadow-sm" : "text-text-secondary hover:text-text"
            }`}
          >
            {TAB_LABEL[b]}
          </button>
        );
      })}
    </div>
  );
}

/** One chip per rank or band, the selected one pressed; scrolls sideways on a phone. */
export function ChipRow({
  label,
  chips,
  selected,
  onSelect,
}: {
  label: string;
  chips: ReadonlyArray<{ id: string; name: string }>;
  selected: string | null;
  onSelect: (id: string) => void;
}) {
  return (
    <div role="group" aria-label={label} className="flex gap-2 overflow-x-auto sw-scroll pb-1">
      {chips.map((c) => {
        const active = c.id === selected;
        return (
          <button
            key={c.id}
            type="button"
            aria-pressed={active}
            onClick={() => onSelect(c.id)}
            className={`shrink-0 inline-flex items-center gap-1.5 min-h-11 px-4 rounded-full border text-label transition-colors duration-fast focus-visible:outline-none focus-visible:shadow-focus-ring ${
              active ? "bg-primary-soft border-primary text-text" : "bg-surface border-border text-text-secondary hover:bg-surface-muted"
            }`}
          >
            {active && <span aria-hidden="true">✓</span>}
            {c.name}
          </button>
        );
      })}
    </div>
  );
}

/** "You're #p in {rank}", "{a} ahead of you", and what is needed next. */
export function YourPositionCard({ lines }: { lines: readonly string[] }) {
  if (lines.length === 0) return null;
  const [first, ...rest] = lines;
  return (
    <Card padding="p-5" className="gap-1 border-primary bg-primary-soft">
      <div aria-live="polite" className="flex flex-col gap-1">
        <p className="m-0 text-title text-text tabular-nums">{first}</p>
        {rest.map((l) => (
          <p key={l} className="m-0 text-body text-text-secondary tabular-nums">
            {l}
          </p>
        ))}
      </div>
    </Card>
  );
}

export interface ListRow {
  position: number;
  name: string;
  figure: string;
  you: boolean;
}

/**
 * The board as an `<ol>`; each row's text carries its position, so ties read
 * right. The first 12 rows stagger in when the board loads; rows added by Load
 * more fade in (`firstPageSize` rows count as the first load).
 */
export function LeaderboardList({ rows, firstPageSize }: { rows: readonly ListRow[]; firstPageSize: number }) {
  return (
    <motion.ol variants={staggerContainer} initial="hidden" animate="visible" className="m-0 p-0 list-none border border-border rounded-xl bg-surface divide-y divide-border">
      {rows.map((r, i) => {
        const motionProps =
          i >= firstPageSize ? { variants: fadeVariants, initial: "hidden", animate: "visible" } : i < 12 ? { variants: staggerItem } : {};
        return (
          <motion.li
            key={`${i}-${r.position}`}
            {...motionProps}
            aria-current={r.you ? "true" : undefined}
            className={`flex items-center gap-3 min-h-14 px-4 sm:px-5 py-2 first:rounded-t-xl last:rounded-b-xl ${r.you ? "bg-primary-soft" : ""}`}
          >
            <span className="w-12 shrink-0 text-label tabular-nums text-text-secondary">#{r.position.toLocaleString("en-IN")}</span>
            <span className="min-w-0 flex-1 flex items-center gap-2">
              <span className="truncate text-body text-text">{r.name}</span>
              {r.you && (
                <Badge variant="silver" size="sm">
                  You
                </Badge>
              )}
            </span>
            <span className="shrink-0 text-right text-body tabular-nums text-text">{r.figure}</span>
          </motion.li>
        );
      })}
    </motion.ol>
  );
}

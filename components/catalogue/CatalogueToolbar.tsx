"use client";

import React, { useId } from "react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { SORT_OPTIONS, type SortKey } from "@/lib/catalogue/view";

/**
 * M6.2 CR-2 — search, category chips, sort and "Not listed yet" (UX spec
 * §2.3.3). A `<form role="search">`; chips are toggle buttons (`aria-pressed`)
 * whose selected state is a primary-soft fill, primary border, `--text` label
 * and a ✓ (never colour alone), all at least 44px tall.
 */

function Chip({ pressed, onClick, children }: { pressed: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={`shrink-0 inline-flex items-center gap-1.5 min-h-11 px-4 rounded-full border text-label whitespace-nowrap transition-colors duration-fast ease-out focus-visible:outline-none focus-visible:shadow-focus-ring ${
        pressed ? "bg-primary-soft border-primary text-text font-semibold" : "bg-surface border-border text-text-secondary hover:bg-surface-muted"
      }`}
    >
      {pressed && <span aria-hidden="true">✓</span>}
      {children}
    </button>
  );
}

export interface CatalogueToolbarProps {
  searchText: string;
  onSearchText: (text: string) => void;
  categories: ReadonlyArray<{ key: string; label: string }>;
  category: string | null;
  onCategory: (key: string | null) => void;
  sort: SortKey;
  onSort: (sort: SortKey) => void;
  statsAvailable: boolean;
  notListedOnly: boolean;
  onNotListedOnly: (on: boolean) => void;
}

export function CatalogueToolbar(props: CatalogueToolbarProps) {
  const searchId = useId();
  return (
    <form role="search" aria-label="Filter the catalogue" onSubmit={(e) => e.preventDefault()} className="flex flex-col gap-3">
      <div className="flex flex-col sm:flex-row sm:items-end gap-3">
        <div className="flex items-end gap-1 flex-1 min-w-0">
          <label htmlFor={searchId} className="sr-only">
            Search products
          </label>
          <div className="flex-1 min-w-0">
            <Input
              id={searchId}
              type="search"
              placeholder="Search products"
              value={props.searchText}
              onChange={(e) => props.onSearchText(e.target.value)}
              className="w-full"
            />
          </div>
          {props.searchText && (
            <Button variant="ghost" size="icon" onClick={() => props.onSearchText("")} aria-label="Clear search" className="min-h-11 min-w-11">
              <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </Button>
          )}
        </div>
        <div className="flex items-end gap-3">
          <div className="flex-1 sm:w-52">
            <Select label="Sort" value={props.sort} onChange={(e) => props.onSort(e.target.value as SortKey)}>
              {SORT_OPTIONS.map((option) => {
                const unavailable = option.needsStats && !props.statsAvailable;
                return (
                  <option key={option.key} value={option.key} disabled={unavailable}>
                    {unavailable ? `${option.label} (unavailable)` : option.label}
                  </option>
                );
              })}
            </Select>
          </div>
          <Chip pressed={props.notListedOnly} onClick={() => props.onNotListedOnly(!props.notListedOnly)}>
            Not listed yet
          </Chip>
        </div>
      </div>
      <div role="group" aria-label="Categories" className="flex gap-2 overflow-x-auto sm:flex-wrap sw-scroll pb-1">
        <Chip pressed={props.category === null} onClick={() => props.onCategory(null)}>
          All
        </Chip>
        {props.categories.map((c) => (
          <Chip key={c.key} pressed={props.category === c.key} onClick={() => props.onCategory(c.key)}>
            {c.label}
          </Chip>
        ))}
      </div>
    </form>
  );
}

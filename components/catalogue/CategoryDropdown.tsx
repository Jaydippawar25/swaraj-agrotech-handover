"use client";

import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import { PRODUCT_CATEGORY_MAX } from "@/lib/catalogue/product-input";
import { normalizeCategoryName } from "@/lib/catalogue/product-categories";

interface CategoryDropdownProps {
  label?: string;
  value: string;
  onChange: (next: string) => void;
  categories: readonly string[];
  onAddCategory: (name: string) => Promise<void>;
  onDeleteCategory: (name: string) => Promise<void>;
  disabled?: boolean;
  required?: boolean;
  placeholder?: string;
}

/**
 * Searchable Product Category combobox with persistent add-on-type and per-item delete.
 */
export function CategoryDropdown({
  label = "Category",
  value,
  onChange,
  categories,
  onAddCategory,
  onDeleteCategory,
  disabled = false,
  required = false,
  placeholder = "Select or type a category...",
}: CategoryDropdownProps) {
  const inputId = useId();
  const listboxId = useId();
  const rootRef = useRef<HTMLDivElement>(null);

  const [open, setOpen] = useState(false);
  const [filtering, setFiltering] = useState(false);
  const [adding, setAdding] = useState(false);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [actionError, setActionError] = useState("");

  useEffect(() => {
    const onPointerDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
        setFiltering(false);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, []);

  const normalizedInput = normalizeCategoryName(value);
  const exactExists = useMemo(
    () => categories.some((c) => c.toLowerCase() === normalizedInput.toLowerCase()),
    [categories, normalizedInput]
  );

  const visibleCategories = useMemo(() => {
    if (!filtering || !normalizedInput) return categories;
    const q = normalizedInput.toLowerCase();
    return categories.filter((c) => c.toLowerCase().includes(q));
  }, [categories, filtering, normalizedInput]);

  const canSaveTyped =
    normalizedInput.length > 0 &&
    normalizedInput.length <= PRODUCT_CATEGORY_MAX &&
    !exactExists;

  const handleSaveTyped = async () => {
    if (!canSaveTyped || adding || disabled) return;
    setAdding(true);
    setActionError("");
    try {
      await onAddCategory(normalizedInput);
      onChange(normalizedInput);
      setFiltering(false);
      setOpen(false);
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : "Couldn't save category.");
    } finally {
      setAdding(false);
    }
  };

  const handleDelete = async (cat: string) => {
    if (deleting || disabled) return;
    setDeleting(cat);
    setActionError("");
    try {
      await onDeleteCategory(cat);
      if (normalizeCategoryName(value).toLowerCase() === cat.toLowerCase()) {
        onChange("");
      }
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : "Couldn't remove category.");
    } finally {
      setDeleting(null);
    }
  };

  return (
    <div ref={rootRef} className="relative flex flex-col gap-1.5 min-w-0">
      {label && (
        <label
          htmlFor={inputId}
          className={`text-label font-medium ${disabled ? "text-text-muted" : "text-text"}`}
        >
          {label}
        </label>
      )}

      <div className="relative flex items-center">
        <input
          id={inputId}
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-controls={listboxId}
          aria-autocomplete="list"
          value={value}
          required={required}
          disabled={disabled}
          maxLength={PRODUCT_CATEGORY_MAX}
          placeholder={placeholder}
          onFocus={() => {
            if (!disabled) {
              setOpen(true);
              setFiltering(false);
            }
          }}
          onClick={() => {
            if (!disabled) {
              setOpen(true);
              setFiltering(false);
            }
          }}
          onChange={(e) => {
            onChange(e.target.value);
            setOpen(true);
            setFiltering(true);
            if (actionError) setActionError("");
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              setOpen(false);
              setFiltering(false);
            } else if (e.key === "Enter" && open && canSaveTyped) {
              e.preventDefault();
              void handleSaveTyped();
            }
          }}
          className={`
            w-full h-10 pl-3 pr-16 rounded-md font-sans text-body outline-none
            transition-[border-color,box-shadow] duration-fast ease-out
            ${
              disabled
                ? "bg-surface-muted border border-border text-text-muted cursor-not-allowed"
                : "bg-surface border border-border text-text focus-visible:border-primary focus-visible:shadow-focus-soft"
            }
          `}
        />

        <div className="absolute right-1.5 flex items-center gap-0.5">
          {value.length > 0 && !disabled && (
            <button
              type="button"
              aria-label="Clear category"
              onClick={() => {
                onChange("");
                setFiltering(false);
                setOpen(true);
              }}
              className="p-1.5 rounded text-text-muted hover:text-text hover:bg-surface-muted cursor-pointer transition-colors"
            >
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
                <line x1="18" y1="6" x2="6" y2="18" />
                <line x1="6" y1="6" x2="18" y2="18" />
              </svg>
            </button>
          )}
          <button
            type="button"
            aria-label={open ? "Close category list" : "Open category list"}
            disabled={disabled}
            onClick={() => {
              if (disabled) return;
              setOpen((prev) => !prev);
              setFiltering(false);
            }}
            className="p-1.5 rounded text-text-muted hover:text-text hover:bg-surface-muted cursor-pointer transition-colors disabled:cursor-not-allowed"
          >
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className={`transition-transform duration-150 ${open ? "rotate-180" : ""}`}
            >
              <path d="m6 9 6 6 6-6" />
            </svg>
          </button>
        </div>
      </div>

      {actionError && (
        <span className="text-meta text-danger">{actionError}</span>
      )}

      {open && !disabled && (
        <div
          id={listboxId}
          role="listbox"
          aria-label="Saved product categories"
          className="absolute left-0 right-0 top-[calc(100%+4px)] z-50 rounded-xl border border-border bg-surface shadow-xl max-h-64 overflow-y-auto sw-scroll py-1.5"
        >
          {canSaveTyped && (
            <div className="px-2 pb-1.5 mb-1 border-b border-border">
              <button
                type="button"
                onClick={() => void handleSaveTyped()}
                disabled={adding}
                className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg bg-[#EAF7EE] hover:bg-[#D8EFE0] text-[#12723E] text-xs font-bold cursor-pointer transition-colors text-left"
              >
                <span className="truncate">
                  {adding ? `Saving "${normalizedInput}"...` : `+ Add & save "${normalizedInput}"`}
                </span>
                <span className="shrink-0 text-[10px] uppercase tracking-wide px-1.5 py-0.5 rounded bg-surface border border-[#16864A]/20">
                  Save
                </span>
              </button>
            </div>
          )}

          {visibleCategories.length === 0 ? (
            <div className="px-3 py-2.5 text-xs text-text-muted">
              {categories.length === 0
                ? "No saved categories yet. Type a name above to add one."
                : "No matching saved categories."}
            </div>
          ) : (
            visibleCategories.map((cat) => {
              const selected = normalizedInput.toLowerCase() === cat.toLowerCase();
              const isDeleting = deleting === cat;
              return (
                <div
                  key={cat}
                  role="option"
                  aria-selected={selected}
                  className={`flex items-center justify-between gap-1 px-2 py-0.5 transition-colors ${
                    selected ? "bg-[#EAF7EE]/80" : "hover:bg-surface-muted/70"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      onChange(cat);
                      setFiltering(false);
                      setOpen(false);
                      setActionError("");
                    }}
                    className="flex-1 min-w-0 flex items-center gap-2 px-1.5 py-1.5 text-left text-xs font-semibold text-text cursor-pointer truncate"
                  >
                    <span className="w-3.5 shrink-0 text-[#16864A] flex items-center justify-center">
                      {selected && (
                        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round">
                          <polyline points="20 6 9 17 4 12" />
                        </svg>
                      )}
                    </span>
                    <span className="truncate" title={cat}>{cat}</span>
                  </button>

                  <button
                    type="button"
                    aria-label={`Delete category ${cat}`}
                    title={`Delete "${cat}" from dropdown`}
                    disabled={isDeleting || Boolean(deleting)}
                    onClick={(e) => {
                      e.stopPropagation();
                      void handleDelete(cat);
                    }}
                    className="shrink-0 p-1.5 rounded-md text-text-muted hover:text-danger hover:bg-[color-mix(in_oklab,var(--danger)_10%,transparent)] cursor-pointer transition-colors disabled:opacity-50"
                  >
                    {isDeleting ? (
                      <span className="block w-3.5 h-3.5 rounded-full border-2 border-border border-t-danger animate-spin" />
                    ) : (
                      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <polyline points="3 6 5 6 21 6" />
                        <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                      </svg>
                    )}
                  </button>
                </div>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}

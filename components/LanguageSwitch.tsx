"use client";

import React, { useState, useRef, useEffect } from "react";
import { useLanguage } from "@/components/LanguageProvider";
import { LANGUAGE_OPTIONS, type Language } from "@/lib/i18n/translations";

export function LanguageSwitch({ variant = "dropdown" }: { variant?: "dropdown" | "pills" | "buttons" }) {
  const { language, setLanguage } = useLanguage();
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    if (open) {
      document.addEventListener("mousedown", onDocClick);
    }
    return () => document.removeEventListener("mousedown", onDocClick);
  }, [open]);

  if (variant === "pills" || variant === "buttons") {
    return (
      <div role="radiogroup" aria-label="Language / भाषा" className="flex flex-wrap gap-2">
        {LANGUAGE_OPTIONS.map((opt) => (
          <button
            key={opt.id}
            type="button"
            role="radio"
            aria-checked={language === opt.id}
            onClick={() => setLanguage(opt.id)}
            className={`
              inline-flex items-center justify-center h-10 min-h-10 px-3.5 rounded-md border text-sm
              cursor-pointer transition-colors duration-fast focus-visible:outline-none focus-visible:shadow-focus-ring
              ${
                language === opt.id
                  ? "border-primary bg-primary-soft text-primary font-semibold"
                  : "border-border bg-surface text-text-secondary hover:text-text hover:bg-surface-muted"
              }
            `}
          >
            <span>{opt.nativeLabel}</span>
            {opt.label !== opt.nativeLabel && (
              <span className="ml-1.5 text-xs text-text-muted">({opt.label})</span>
            )}
          </button>
        ))}
      </div>
    );
  }

  // Dropdown variant (default for TopBar)
  const current = LANGUAGE_OPTIONS.find((o) => o.id === language) ?? LANGUAGE_OPTIONS[0];

  return (
    <div className="relative inline-block" ref={containerRef}>
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Change language / भाषा बदला"
        title="Change language / भाषा बदला"
        className="inline-flex items-center gap-1.5 h-8 px-2.5 border border-border rounded-md bg-surface text-text text-meta font-medium cursor-pointer transition-colors duration-fast hover:bg-surface-muted focus-visible:outline-none focus-visible:shadow-focus-ring"
      >
        <svg
          width="15"
          height="15"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="text-text-secondary shrink-0"
        >
          <circle cx="12" cy="12" r="10" />
          <line x1="2" y1="12" x2="22" y2="12" />
          <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
        </svg>
        <span className="font-semibold text-xs tracking-wide">{current.nativeLabel}</span>
        <svg
          width="11"
          height="11"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="text-text-muted shrink-0"
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>

      {open && (
        <div
          role="menu"
          className="absolute right-0 mt-1 w-40 p-1 rounded-lg border border-border bg-surface shadow-elevated z-50 flex flex-col gap-0.5 animate-[sw-fade-in_140ms_ease-out]"
        >
          {LANGUAGE_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              role="menuitem"
              onClick={() => {
                setLanguage(opt.id);
                setOpen(false);
              }}
              className={`w-full flex items-center justify-between px-3 py-2 rounded-md text-left text-sm cursor-pointer transition-colors ${
                language === opt.id
                  ? "bg-primary-soft text-primary font-semibold"
                  : "text-text hover:bg-surface-muted"
              }`}
            >
              <span>{opt.nativeLabel}</span>
              <span className="text-xs text-text-muted">{opt.label}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

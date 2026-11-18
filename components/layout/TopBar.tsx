"use client";

import React, { useState, useRef, useEffect } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useTheme } from "../ThemeProvider";
import { useAuth } from "@/components/AuthProvider";
import { useCart } from "@/components/CartProvider";
import { useWorkspace } from "@/components/workspace/WorkspaceProvider";
import { WorkspaceSwitch } from "@/components/workspace/WorkspaceSwitch";
import { useLanguage } from "@/components/LanguageProvider";
import { LanguageSwitch } from "@/components/LanguageSwitch";

export function TopBar() {
  const router = useRouter();
  const { theme, setTheme } = useTheme();
  const { profile, signOut } = useAuth();
  const { active, canSwitch } = useWorkspace();
  const { t } = useLanguage();
  const { cart } = useCart();
  const cartCount = active === "client" ? (cart?.items?.length ?? 0) : 0;
  const isClientCapable = Array.isArray(profile?.roles) && profile.roles.includes("client");
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    if (menuOpen) document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, [menuOpen]);

  let initials = "?";
  let firstName = "—";
  let fullName = "—";
  let roleLabel = "—";

  if (profile) {
    const nameStr = profile.name || "";
    fullName = nameStr || "Unknown";
    
    const parts = nameStr.trim().split(/\s+/);
    if (parts.length > 0 && parts[0]) {
      firstName = parts[0];
      if (parts.length >= 2 && parts[1]) {
        initials = (parts[0][0] + parts[1][0]).toUpperCase();
      } else {
        initials = parts[0].substring(0, 2).toUpperCase();
      }
    }

    if (profile.roles?.includes("superadmin")) {
      roleLabel = "Superadmin";
    } else if (profile.roles?.includes("admin")) {
      roleLabel = "Special Admin";
    } else {
      roleLabel = "Client";
    }
  }

  return (
    <header className="flex items-center gap-4 h-15 px-4 md:px-[clamp(16px,3vw,32px)] glass border-x-0 border-t-0">
      <span className="m-0 text-title tracking-[-0.01em] text-text font-display font-semibold">Swaraj Agrotech</span>
      {process.env.NEXT_PUBLIC_APP_VERSION && (
        <span className="inline-flex items-center h-5.5 px-2 rounded-full border border-border text-meta text-text-muted">
          v{process.env.NEXT_PUBLIC_APP_VERSION}
        </span>
      )}

      {/* Theme 2: Search pill */}
      <div className="hidden lg:flex items-center gap-2 h-9 px-3.5 rounded-full bg-surface-muted border border-border text-meta text-text-muted max-w-xs w-full ml-2">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-text-muted shrink-0">
          <circle cx="11" cy="11" r="8" />
          <path d="m21 21-4.35-4.35" />
        </svg>
        <span className="truncate">{t("Search catalog, orders...")}</span>
      </div>

      <div className="ml-auto flex items-center gap-2">
        <div className="mr-2">
           <Link
             href="/cart"
             aria-label={cartCount > 0 ? `Cart, ${cartCount} items` : "Cart"}
             className="relative inline-flex items-center justify-center w-10 h-10 rounded-md text-text-secondary hover:bg-surface-muted hover:text-text transition-colors"
           >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="9" cy="21" r="1" />
                <circle cx="20" cy="21" r="1" />
                <path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6" />
              </svg>
              {cartCount > 0 && (
                <span className="absolute top-1 right-1 min-w-4 h-4 px-1 rounded-full bg-terracotta text-primary-fg text-meta font-bold leading-4 text-center">
                  {cartCount > 9 ? "9+" : cartCount}
                </span>
              )}
           </Link>
        </div>

        <LanguageSwitch />

        <div
          role="group"
          aria-label="Theme"
          className="flex items-center gap-0.5 p-0.75 border border-border rounded-md bg-surface"
        >
          <button
            type="button"
            onClick={() => setTheme("light")}
            aria-pressed={theme === "light"}
            title="Light"
            className={`inline-flex items-center justify-center w-7.5 h-6.5 border-none rounded-sm cursor-pointer transition-colors duration-fast ${
              theme === "light" ? "bg-surface-muted text-text" : "bg-transparent text-text-muted"
            }`}
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
              <circle cx="12" cy="12" r="4" />
              <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" />
            </svg>
          </button>
          <button
            type="button"
            onClick={() => setTheme("system")}
            aria-pressed={theme === "system"}
            title="System"
            className={`inline-flex items-center justify-center w-7.5 h-6.5 border-none rounded-sm cursor-pointer transition-colors duration-fast ${
              theme === "system" ? "bg-surface-muted text-text" : "bg-transparent text-text-muted"
            }`}
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
              <rect x="3" y="4" width="18" height="12" rx="2" />
              <path d="M9 20h6" />
            </svg>
          </button>
          <button
            type="button"
            onClick={() => setTheme("dark")}
            aria-pressed={theme === "dark"}
            title="Dark"
            className={`inline-flex items-center justify-center w-7.5 h-6.5 border-none rounded-sm cursor-pointer transition-colors duration-fast ${
              theme === "dark" ? "bg-surface-muted text-text" : "bg-transparent text-text-muted"
            }`}
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
            </svg>
          </button>
        </div>

        <div className="relative" ref={menuRef}>
          <button
            type="button"
            onClick={() => setMenuOpen(!menuOpen)}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            className="inline-flex items-center gap-2 h-9 py-0.75 pr-2.5 pl-0.75 border border-border rounded-full bg-surface text-text font-sans text-label font-medium cursor-pointer transition-colors duration-fast hover:bg-surface-muted"
          >
            <span className="inline-flex items-center justify-center w-7 h-7 rounded-full bg-primary-soft text-primary text-meta font-semibold">
              {initials}
            </span>
            {firstName}
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="text-text-muted">
              <path d="m6 9 6 6 6-6" />
            </svg>
          </button>
          
          {menuOpen && (
            <div
              role="menu"
              aria-label="Account"
              className="absolute right-0 top-11 w-53 glass rounded-lg p-1.5 animate-[sw-dialog-in_150ms_cubic-bezier(0.2,0.6,0.2,1)]"
            >
              <div className="px-2.5 pt-2 pb-2.5 border-b border-border mb-1.5">
                <div className="text-label font-semibold text-text">{fullName}</div>
                <div className="text-meta text-text-muted">{roleLabel}</div>
              </div>
              {canSwitch && (
                <div className="px-2.5 pb-2.5 mb-1.5 border-b border-border">
                  <p className="text-meta text-text-muted mb-1.5">{t("Workspace")}</p>
                  <WorkspaceSwitch idPrefix="sw-topbar" />
                </div>
              )}
              <Link
                href="/settings#profile"
                role="menuitem"
                onClick={() => setMenuOpen(false)}
                className="flex items-center h-8.5 px-2.5 rounded-sm no-underline text-text text-label transition-colors duration-fast hover:bg-surface-muted focus-visible:outline-none focus-visible:shadow-focus-ring"
              >
                {t("Profile")}
              </Link>
              {isClientCapable && (
                <Link
                  href="/settings#bank"
                  role="menuitem"
                  onClick={() => setMenuOpen(false)}
                  className="flex items-center h-8.5 px-2.5 rounded-sm no-underline text-text text-label transition-colors duration-fast hover:bg-surface-muted focus-visible:outline-none focus-visible:shadow-focus-ring"
                >
                  {t("Bank details")}
                </Link>
              )}
              <div className="h-px bg-border my-1.5 mx-1" />
              <button
                type="button"
                role="menuitem"
                onClick={async () => {
                  await signOut();
                  router.replace("/login");
                }}
                className="flex items-center w-full h-8.5 px-2.5 border-none rounded-sm bg-transparent text-danger font-sans text-label text-left cursor-pointer transition-colors duration-fast hover:bg-[color-mix(in_oklab,var(--danger)_10%,transparent)]"
              >
                {t("Sign out")}
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}

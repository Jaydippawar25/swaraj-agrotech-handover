"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useAuth } from "@/components/AuthProvider";
import { useCart } from "@/components/CartProvider";
import { useWorkspace } from "@/components/workspace/WorkspaceProvider";
import { WorkspaceSwitch } from "@/components/workspace/WorkspaceSwitch";
import { titleForPath } from "@/lib/workspaces";

/**
 * Mobile top bar (M5.1b, plan §5.1).
 *
 * Shows the brand logo, real page title, cart affordance in the Client workspace,
 * and an interactive account dropdown with workspace switch, Settings, and Log out.
 */
export function MobileTopBar() {
  const pathname = usePathname() ?? "/";
  const router = useRouter();
  const { user, profile, signOut } = useAuth();
  const { active, canSwitch } = useWorkspace();
  const { cart } = useCart();

  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleKey);
    };
  }, []);

  const title = titleForPath(pathname);
  const fullName = profile?.name?.trim() || "Super Admin";
  const initials = profile ? initialsFor(profile.name, profile.email) : "SA";
  const cartCount = active === "client" ? (cart?.items?.length ?? 0) : 0;

  let roleLabel = "Superadmin";
  if (profile) {
    if (profile.roles?.includes("superadmin")) roleLabel = "Superadmin";
    else if (profile.roles?.includes("admin")) roleLabel = "Special Admin";
    else roleLabel = "Client";
  }

  return (
    <header className="md:hidden flex items-center gap-2.5 h-14 px-4 border-b border-border bg-surface sticky top-0 z-40">
      <Link
        href={active === "admin" ? "/admin" : "/dashboard"}
        aria-label="Home"
        className="inline-flex items-center justify-center w-8 h-8 rounded-full overflow-hidden border border-border bg-surface shrink-0 p-0.5"
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/images/swaraj-logo-exact.png"
          alt="Swaraj Agrotech"
          className="w-full h-full object-contain"
        />
      </Link>

      <span className="text-title text-text truncate">{title}</span>

      <div className="ml-auto flex items-center gap-1.5 shrink-0">
        <Link
          href="/"
          aria-label="Back to Home"
          className="inline-flex items-center gap-1 px-2.5 h-8 rounded-full border border-border bg-surface-muted/70 hover:bg-surface-muted text-text text-xs font-semibold no-underline transition-colors"
        >
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M19 12H5" />
            <polyline points="12 19 5 12 12 5" />
          </svg>
          <span>Home</span>
        </Link>

        {active === "client" && (
          <Link
            href="/cart"
            aria-label={cartCount > 0 ? `Cart, ${cartCount} items` : "Cart"}
            className="relative inline-flex items-center justify-center w-11 h-11 -mr-1 rounded-md text-text-secondary hover:text-text focus-visible:outline-none focus-visible:shadow-focus-ring"
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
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
        )}

        <div className="relative" ref={menuRef}>
          <button
            type="button"
            onClick={() => setMenuOpen((prev) => !prev)}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            aria-label="Account menu"
            className="inline-flex items-center justify-center w-11 h-11 rounded-full border-none bg-transparent cursor-pointer focus-visible:outline-none focus-visible:shadow-focus-ring"
          >
            <span
              className="inline-flex items-center justify-center w-8 h-8 rounded-full bg-primary-soft text-primary text-meta font-semibold border border-border"
              aria-hidden="true"
            >
              {initials}
            </span>
          </button>

          {menuOpen && (
            <div
              role="menu"
              aria-label="Account"
              className="absolute right-0 top-12 w-56 glass rounded-xl p-1.5 z-50 shadow-lg border border-border animate-[sw-dialog-in_150ms_cubic-bezier(0.2,0.6,0.2,1)]"
            >
              <div className="px-2.5 pt-2 pb-2.5 border-b border-border mb-1.5">
                <div className="text-label font-semibold text-text truncate">{fullName}</div>
                <div className="text-meta text-text-muted truncate">{roleLabel}</div>
                {profile?.email && (
                  <div className="text-meta text-text-muted/80 truncate mt-0.5">{profile.email}</div>
                )}
              </div>

              {canSwitch && (
                <div className="px-2.5 pb-2.5 mb-1.5 border-b border-border">
                  <p className="text-meta text-text-muted mb-1.5">Workspace</p>
                  <WorkspaceSwitch idPrefix="sw-mobile-topbar" />
                </div>
              )}

              <Link
                href="/"
                role="menuitem"
                onClick={() => setMenuOpen(false)}
                className="flex items-center gap-2 h-9 px-2.5 rounded-sm no-underline text-text text-label transition-colors duration-fast hover:bg-surface-muted"
              >
                <span>Back to Home</span>
              </Link>

              <Link
                href="/settings#profile"
                role="menuitem"
                onClick={() => setMenuOpen(false)}
                className="flex items-center gap-2 h-9 px-2.5 rounded-sm no-underline text-text text-label transition-colors duration-fast hover:bg-surface-muted"
              >
                <span>Profile &amp; Settings</span>
              </Link>

              <div className="h-px bg-border my-1.5 mx-1" />

              {user ? (
                <button
                  type="button"
                  role="menuitem"
                  onClick={async () => {
                    setMenuOpen(false);
                    await signOut();
                    router.replace("/login");
                  }}
                  className="flex items-center gap-2 w-full h-9 px-2.5 border-none rounded-sm bg-transparent text-danger font-sans text-label font-medium text-left cursor-pointer transition-colors duration-fast hover:bg-[color-mix(in_oklab,var(--danger)_10%,transparent)]"
                >
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="shrink-0" aria-hidden="true">
                    <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                    <polyline points="16 17 21 12 16 7" />
                    <line x1="21" y1="12" x2="9" y2="12" />
                  </svg>
                  <span>Log out</span>
                </button>
              ) : (
                <Link
                  href="/login"
                  role="menuitem"
                  onClick={() => setMenuOpen(false)}
                  className="flex items-center gap-2 h-9 px-2.5 rounded-sm no-underline text-primary text-label font-medium transition-colors duration-fast hover:bg-surface-muted"
                >
                  <span>Sign in</span>
                </Link>
              )}
            </div>
          )}
        </div>
      </div>
    </header>
  );
}

/** Two-letter initials from a name, falling back to the email, then "U". */
export function initialsFor(name?: string, email?: string): string {
  const source = (name || "").trim();
  if (source) {
    const parts = source.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
    return source.slice(0, 2).toUpperCase();
  }
  if (email) return email.slice(0, 2).toUpperCase();
  return "U";
}

"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAuth } from "@/components/AuthProvider";
import { useCart } from "@/components/CartProvider";
import { useWorkspace } from "@/components/workspace/WorkspaceProvider";
import { titleForPath } from "@/lib/workspaces";

/**
 * Mobile top bar (M5.1b, plan §5.1 — replaces the hard-coded "Home"/"PN", I-21).
 *
 * Shows the real page title, a cart affordance with its count in the Client
 * workspace, and the signed-in user's actual initials.
 */
export function MobileTopBar() {
  const pathname = usePathname() ?? "/";
  const { profile } = useAuth();
  const { active } = useWorkspace();
  const { cart } = useCart();

  const title = titleForPath(pathname);
  const initials = initialsFor(profile?.name, profile?.email);
  const cartCount = active === "client" ? (cart?.items?.length ?? 0) : 0;

  return (
    <header className="md:hidden flex items-center gap-2.5 h-14 px-4 border-b border-border bg-surface sticky top-0 z-20">
      <span
        className="inline-flex items-center justify-center w-7 h-7 rounded-sm border border-border text-primary shrink-0"
        aria-hidden="true"
      >
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none">
          <path d="M12 22V8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          <path d="M12 8C12 4 15 2 19 2C19 6 16 8 12 8Z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
          <path d="M12 14C12 11 9 9 5 9C5 13 8 14 12 14Z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
        </svg>
      </span>

      <span className="text-title text-text truncate">{title}</span>

      <div className="ml-auto flex items-center gap-2 shrink-0">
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
              <span className="absolute top-1 right-1 min-w-4 h-4 px-1 rounded-full bg-primary text-primary-fg text-meta font-semibold leading-4 text-center">
                {cartCount > 9 ? "9+" : cartCount}
              </span>
            )}
          </Link>
        )}

        <Link
          href="/settings#profile"
          aria-label="Account settings"
          className="inline-flex items-center justify-center w-11 h-11 rounded-full focus-visible:outline-none focus-visible:shadow-focus-ring"
        >
          <span
            className="inline-flex items-center justify-center w-7 h-7 rounded-full bg-primary-soft text-primary text-meta font-semibold"
            aria-hidden="true"
          >
            {initials}
          </span>
        </Link>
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

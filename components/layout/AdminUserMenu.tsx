"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "@/components/AuthProvider";
import { useWorkspace } from "@/components/workspace/WorkspaceProvider";
import { WorkspaceSwitch } from "@/components/workspace/WorkspaceSwitch";
import { initialsFor } from "./MobileTopBar";

export function AdminUserMenu({ variant = "reports" }: { variant?: "overview" | "reports" }) {
  const router = useRouter();
  const { user, profile, signOut } = useAuth();
  const { canSwitch } = useWorkspace();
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

  const fullName = profile?.name?.trim() || "Super Admin";
  const initials = profile ? initialsFor(profile.name, profile.email) : "SA";

  let roleLabel = "Superadmin";
  if (profile) {
    if (profile.roles?.includes("superadmin")) {
      roleLabel = "Superadmin";
    } else if (profile.roles?.includes("admin")) {
      roleLabel = "Special Admin";
    } else {
      roleLabel = "Client";
    }
  }

  const isOverview = variant === "overview";

  return (
    <div className="relative" ref={menuRef}>
      <button
        type="button"
        onClick={() => setMenuOpen((prev) => !prev)}
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        aria-label="Account menu"
        className={`${isOverview ? "sw-overview-user-pill" : "sw-reports-user-pill"} cursor-pointer`}
      >
        <span className={isOverview ? "sw-overview-user-avatar" : "sw-reports-user-avatar"}>
          {initials}
        </span>
        <span className={isOverview ? "font-semibold text-xs tracking-tight truncate" : "text-xs font-bold text-text truncate"}>
          {fullName}
        </span>
        <svg
          width="12"
          height="12"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.3"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={`text-text-muted shrink-0 transition-transform duration-150 ${menuOpen ? "rotate-180" : ""}`}
          aria-hidden="true"
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>

      {menuOpen && (
        <div
          role="menu"
          aria-label="Account"
          className="absolute right-0 top-11 w-56 glass rounded-xl p-1.5 z-50 shadow-lg border border-border animate-[sw-dialog-in_150ms_cubic-bezier(0.2,0.6,0.2,1)]"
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
              <WorkspaceSwitch idPrefix="sw-admin-topbar" />
            </div>
          )}

          <Link
            href="/"
            role="menuitem"
            onClick={() => setMenuOpen(false)}
            className="flex items-center gap-2 h-8.5 px-2.5 rounded-sm no-underline text-text text-label transition-colors duration-fast hover:bg-surface-muted focus-visible:outline-none focus-visible:shadow-focus-ring"
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="text-text-muted shrink-0" aria-hidden="true">
              <path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8" />
              <path d="M3 10a2 2 0 0 1 .709-1.528l7-5.999a2 2 0 0 1 2.582 0l7 5.999A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
            </svg>
            <span>Main Website</span>
          </Link>

          <Link
            href="/settings#profile"
            role="menuitem"
            onClick={() => setMenuOpen(false)}
            className="flex items-center gap-2 h-8.5 px-2.5 rounded-sm no-underline text-text text-label transition-colors duration-fast hover:bg-surface-muted focus-visible:outline-none focus-visible:shadow-focus-ring"
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="text-text-muted shrink-0" aria-hidden="true">
              <path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2" />
              <circle cx="12" cy="7" r="4" />
            </svg>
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
              className="flex items-center gap-2 w-full h-8.5 px-2.5 border-none rounded-sm bg-transparent text-danger font-sans text-label font-medium text-left cursor-pointer transition-colors duration-fast hover:bg-[color-mix(in_oklab,var(--danger)_10%,transparent)]"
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
              className="flex items-center gap-2 h-8.5 px-2.5 rounded-sm no-underline text-primary text-label font-medium transition-colors duration-fast hover:bg-surface-muted"
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="shrink-0" aria-hidden="true">
                <path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4" />
                <polyline points="10 17 15 12 10 7" />
                <line x1="15" y1="12" x2="3" y2="12" />
              </svg>
              <span>Sign in</span>
            </Link>
          )}
        </div>
      )}
    </div>
  );
}

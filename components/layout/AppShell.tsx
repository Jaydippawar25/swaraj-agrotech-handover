"use client";

import React, { useState, useEffect } from "react";
import { useRouter, usePathname } from "next/navigation";
import { useAuth } from "@/components/AuthProvider";
import { Button } from "@/components/ui/Button";
import { Sidebar } from "./Sidebar";
import { TopBar } from "./TopBar";
import { MobileTopBar } from "./MobileTopBar";
import { MobileNav } from "./MobileNav";

/**
 * The authenticated application shell (M5.1b).
 *
 * Mounted once by `app/(workspace)/layout.tsx`, so it persists across
 * navigation: no sidebar flicker, and the collapse state survives page changes.
 *
 * Handles, in order: loading → unauthenticated → missing profile → suspended →
 * the app. Role gating happens below this, in the per-segment `RoleGate`
 * layouts.
 */
export function AppShell({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const isAdminDashboard = pathname?.startsWith("/admin") || pathname === "/reports" || pathname === "/overview";
  const isPublicLandingRoute = pathname === "/products";
  const isClientHome =
    pathname === "/dashboard" ||
    pathname === "/products" ||
    pathname === "/cart" ||
    pathname === "/orders" ||
    pathname === "/scanner" ||
    pathname === "/store/orders" ||
    pathname === "/wallet" ||
    pathname === "/store/commissions" ||
    pathname === "/store/reports" ||
    pathname === "/store/invites";
  const { user, profile, loading, signOut } = useAuth();

  const [collapsed, setCollapsed] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);

  useEffect(() => {
    if (!loading) {
      if (!user) {
        if (!isAdminDashboard && !isPublicLandingRoute) router.replace("/login");
      } else if (!profile) {
        if (!isAdminDashboard && !isPublicLandingRoute) {
          signOut();
          router.replace("/login?profile=missing");
        }
      }
    }
  }, [user, profile, loading, router, signOut, isAdminDashboard, isPublicLandingRoute]);

  if (loading && !isAdminDashboard && !isPublicLandingRoute) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-bg">
        <div
          className="w-8 h-8 rounded-full border-2 border-border border-t-primary animate-spin"
          role="status"
          aria-label="Loading"
        />
      </div>
    );
  }

  if (!user || !profile) {
    if (isPublicLandingRoute) {
      return <>{children}</>;
    }
    if (isAdminDashboard) {
      return (
        <div className="flex min-h-screen sw-admin-canvas text-text font-sans">
          <div
            className="hidden md:flex sticky top-0 h-screen shrink-0 z-30 transition-[width] duration-200 ease-out bg-sidebar-bg"
            style={{ width: collapsed ? 68 : 244 }}
          >
            <Sidebar collapsed={collapsed} onToggle={() => setCollapsed(!collapsed)} />
          </div>

          <div className="flex-1 min-w-0 flex flex-col relative">
            <div className="hidden md:block sticky top-0 z-20">
              <TopBar />
            </div>
            <MobileTopBar />
            <main className="flex-1 w-full min-w-0 max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-6 pb-24 md:pb-10">
              {children}
            </main>
            <div className="md:hidden">
              <MobileNav drawerOpen={drawerOpen} onToggleDrawer={() => setDrawerOpen(!drawerOpen)} />
            </div>
          </div>
        </div>
      );
    }
    return null;
  }

  // D3/A4: a suspended account can still sign in, but every mutating and money
  // action is refused server-side. Replace the app with a clear explanation
  // rather than letting them wander into screens whose actions all fail.
  if (profile.status === "suspended") {
    return (
      <main className="min-h-screen bg-bg text-text font-sans flex items-center justify-center px-4">
        <div className="w-full max-w-105 border border-border rounded-xl bg-surface p-8 flex flex-col gap-4 text-center">
          <span className="mx-auto inline-flex items-center justify-center w-12 h-12 rounded-full bg-[color-mix(in_oklab,var(--danger)_12%,transparent)] text-danger">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
              <circle cx="12" cy="12" r="9" />
              <path d="M12 7.5v5" />
              <path d="M12 16.2v.3" />
            </svg>
          </span>
          <h1 className="m-0 font-display text-2xl leading-[1.2] font-semibold tracking-[-0.01em] text-text">
            Account suspended
          </h1>
          <p className="m-0 text-body leading-[1.6] text-text-secondary">
            Your account has been suspended. Contact your administrator.
          </p>
          <Button
            variant="primary"
            onClick={async () => {
              await signOut();
              router.replace("/login");
            }}
          >
            Sign out
          </Button>
        </div>
      </main>
    );
  }

  return (
    <div className={`flex min-h-screen text-text font-sans ${isAdminDashboard ? "sw-admin-canvas" : "bg-bg"}`}>
      <div
        className="hidden md:flex sticky top-0 h-screen shrink-0 z-30 transition-[width] duration-200 ease-out bg-sidebar-bg"
        style={{ width: collapsed ? 68 : 244 }}
      >
        <Sidebar collapsed={collapsed} onToggle={() => setCollapsed(!collapsed)} />
      </div>

      <div className="flex-1 min-w-0 flex flex-col relative">
        <div className="hidden md:block sticky top-0 z-20">
          <TopBar />
        </div>

        <MobileTopBar />

        <main
          className={
            isAdminDashboard
              ? "flex-1 w-full min-w-0 max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-6 pb-24 md:pb-10"
              : isClientHome
              ? "flex-1 w-full min-w-0 pb-24 md:pb-6"
              : "flex-1 w-full min-w-0 max-w-290 mx-auto md:py-10 px-4 md:px-[clamp(16px,3vw,32px)] py-4 pb-24 md:pb-30"
          }
        >
          {children}
        </main>

        <div className="md:hidden">
          <MobileNav drawerOpen={drawerOpen} onToggleDrawer={() => setDrawerOpen(!drawerOpen)} />
        </div>
      </div>
    </div>
  );
}

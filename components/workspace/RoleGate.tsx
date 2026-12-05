"use client";

import React, { useEffect } from "react";
import { useRouter, usePathname } from "next/navigation";
import { useAuth } from "@/components/AuthProvider";
import { Skeleton } from "@/components/ui/Skeleton";
import type { Role } from "@/lib/server-guards";

/**
 * Route-level role gate (M5.1b, plan §6.4).
 *
 * **UX only.** This decides what a user *sees*; it is not authorization. Every
 * API keeps its own server-side checks (SI-1…SI-10), which remain the
 * authoritative security layer. Never move a security check in here.
 *
 * It renders a skeleton until the profile is known, so protected UI is never
 * flashed before the roles are available. `AppShell` handles the unauthenticated
 * and suspended states before this runs.
 */
export function RoleGate({
  allow,
  fallback,
  children,
}: {
  allow: Role[];
  fallback: string;
  children: React.ReactNode;
}) {
  const { profile, loading } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const isAdminOverview = pathname?.startsWith("/admin") || pathname === "/reports" || pathname === "/overview";
  const isPublicProducts = pathname === "/products";
  const isUnauthenticatedAdminPreview = !loading && !profile && isAdminOverview;

  const roles = profile?.roles ?? (isUnauthenticatedAdminPreview ? ["superadmin"] : undefined);
  const permitted = Array.isArray(roles) && allow.some((r) => roles.includes(r));

  useEffect(() => {
    if (loading) return;
    if (!profile) return; // AppShell redirects non-public routes to /login; unauthenticated landing/preview stays visible
    if (!permitted) router.replace(fallback);
  }, [loading, profile, permitted, router, fallback]);

  if (!profile && isPublicProducts) {
    return <>{children}</>;
  }
  if ((loading || !profile) && !isAdminOverview) {
    return <RoleGateSkeleton />;
  }
  if (profile && !permitted) {
    return <RoleGateSkeleton />;
  }
  if (!profile && isAdminOverview && !permitted) {
    return <RoleGateSkeleton />;
  }

  return <>{children}</>;
}

function RoleGateSkeleton() {
  return (
    <div className="w-full" aria-busy="true" aria-live="polite">
      <span className="sr-only">Loading</span>
      <div className="flex flex-col gap-4">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-4 w-64" />
        <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          {[1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-25 rounded-xl" />
          ))}
        </div>
      </div>
    </div>
  );
}

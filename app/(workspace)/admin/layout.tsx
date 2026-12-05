import React from "react";
import { RoleGate } from "@/components/workspace/RoleGate";

/**
 * Admin workspace gate (UX only — the APIs remain authoritative).
 * Defined once here, so every current and future /admin/** page inherits it.
 * Restricted to Superadmin; Special Admin (`admin`) users use the Client workspace.
 */
export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <RoleGate allow={["superadmin"]} fallback="/dashboard">
      {children}
    </RoleGate>
  );
}

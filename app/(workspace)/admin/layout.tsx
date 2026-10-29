import React from "react";
import { RoleGate } from "@/components/workspace/RoleGate";

/**
 * Admin workspace gate (UX only — the APIs remain authoritative).
 * Defined once here, so every current and future /admin/** page inherits it.
 */
export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <RoleGate allow={["admin", "superadmin"]} fallback="/">
      {children}
    </RoleGate>
  );
}

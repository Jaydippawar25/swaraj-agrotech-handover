import React from "react";
import { RoleGate } from "@/components/workspace/RoleGate";

/** Lead Source & Sales Record is Superadmin-only (UX only; the APIs enforce it too). */
export default function AdminLeadsLayout({ children }: { children: React.ReactNode }) {
  return (
    <RoleGate allow={["superadmin"]} fallback="/admin">
      {children}
    </RoleGate>
  );
}

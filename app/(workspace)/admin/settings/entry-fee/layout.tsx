import React from "react";
import { RoleGate } from "@/components/workspace/RoleGate";

/** Entry Fee configuration is Superadmin-only (UX only; the APIs enforce it too). */
export default function EntryFeeConfigurationLayout({ children }: { children: React.ReactNode }) {
  return (
    <RoleGate allow={["superadmin"]} fallback="/admin">
      {children}
    </RoleGate>
  );
}

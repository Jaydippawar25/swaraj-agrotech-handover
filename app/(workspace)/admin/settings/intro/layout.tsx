import React from "react";
import { RoleGate } from "@/components/workspace/RoleGate";

/** Configuration routes are Superadmin-only (UX only; the APIs enforce it too). */
export default function IntroConfigurationLayout({ children }: { children: React.ReactNode }) {
  return (
    <RoleGate allow={["superadmin"]} fallback="/admin">
      {children}
    </RoleGate>
  );
}

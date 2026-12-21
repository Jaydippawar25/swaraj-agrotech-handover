import React from "react";
import { RoleGate } from "@/components/workspace/RoleGate";

export default function AdminPaymentSettingsLayout({ children }: { children: React.ReactNode }) {
  return (
    <RoleGate allow={["superadmin"]} fallback="/admin">
      {children}
    </RoleGate>
  );
}

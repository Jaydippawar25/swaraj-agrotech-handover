import React from "react";
import { RoleGate } from "@/components/workspace/RoleGate";

export default function ClientDashboardLayout({ children }: { children: React.ReactNode }) {
  return (
    <RoleGate allow={["client"]} fallback="/admin">
      {children}
    </RoleGate>
  );
}

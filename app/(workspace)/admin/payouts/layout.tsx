import React from "react";
import { RoleGate } from "@/components/workspace/RoleGate";

/** Payout approvals and completion are Superadmin-only (the APIs enforce it too). */
export default function AdminPayoutsLayout({ children }: { children: React.ReactNode }) {
  return (
    <RoleGate allow={["superadmin"]} fallback="/dashboard">
      {children}
    </RoleGate>
  );
}

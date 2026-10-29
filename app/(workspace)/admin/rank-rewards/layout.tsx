import React from "react";
import { RoleGate } from "@/components/workspace/RoleGate";

/** The rank reward queue is Superadmin-only (UX only; the APIs enforce it too). */
export default function RankRewardsLayout({ children }: { children: React.ReactNode }) {
  return (
    <RoleGate allow={["superadmin"]} fallback="/admin">
      {children}
    </RoleGate>
  );
}

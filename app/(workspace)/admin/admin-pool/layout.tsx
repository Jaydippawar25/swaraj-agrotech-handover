import React from "react";
import { RoleGate } from "@/components/workspace/RoleGate";

/** The Special admin pool is Superadmin-only (UX only; the APIs enforce it too). */
export default function AdminPoolLayout({ children }: { children: React.ReactNode }) {
  return (
    <RoleGate allow={["superadmin"]} fallback="/admin">
      {children}
    </RoleGate>
  );
}

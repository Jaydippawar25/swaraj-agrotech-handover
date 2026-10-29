import React from "react";
import { RoleGate } from "@/components/workspace/RoleGate";

/**
 * Client-owned routes (plan Q1). A user without the `client` role is sent to the
 * admin workspace. This is workspace/UI policy, not authorization: the APIs keep
 * their existing checks unchanged.
 */
export default function ClientRouteLayout({ children }: { children: React.ReactNode }) {
  return (
    <RoleGate allow={["client"]} fallback="/admin">
      {children}
    </RoleGate>
  );
}

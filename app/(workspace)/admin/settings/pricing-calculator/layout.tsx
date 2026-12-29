import React from "react";
import { RoleGate } from "@/components/workspace/RoleGate";

/** Standalone Pricing Reverse Calculator is Superadmin-only. */
export default function PricingCalculatorLayout({ children }: { children: React.ReactNode }) {
  return (
    <RoleGate allow={["superadmin"]} fallback="/admin">
      {children}
    </RoleGate>
  );
}

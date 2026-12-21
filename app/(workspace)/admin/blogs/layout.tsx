import React from "react";
import { RoleGate } from "@/components/workspace/RoleGate";

export default function AdminBlogsLayout({ children }: { children: React.ReactNode }) {
  return (
    <RoleGate allow={["superadmin"]} fallback="/admin">
      {children}
    </RoleGate>
  );
}

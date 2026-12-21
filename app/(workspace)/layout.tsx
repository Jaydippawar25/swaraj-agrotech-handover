"use client";

import React from "react";
import { MotionConfig } from "framer-motion";
import { WorkspaceProvider } from "@/components/workspace/WorkspaceProvider";
import { AppShell } from "@/components/layout/AppShell";
import { BankDetailsGate } from "@/components/bank/BankDetailsGate";
import { IntroGate } from "@/components/intro/IntroGate";

/**
 * Shell for every authenticated page (M5.1b, plan §5.3).
 *
 * The route group `(workspace)` is URL-invisible, so no route path changes. The
 * shell and the workspace context are defined once here, which is what makes it
 * impossible to ship a page without them (the I-07/I-08 class of bug).
 *
 * `MotionConfig reducedMotion="user"` honours the OS "reduce motion" setting for
 * every Framer Motion animation beneath it.
 *
 * Pages outside this group and therefore without the shell: /login,
 * /forgot-password, /invite/[token], /styleguide.
 *
 * `IntroGate` (M6.2 CR-3) is passed as part of the shell's children, so it
 * renders only in the signed-in, not-suspended branch; it portals its dialog.
 */
export default function WorkspaceLayout({ children }: { children: React.ReactNode }) {
  return (
    <MotionConfig reducedMotion="user">
      <WorkspaceProvider>
        <AppShell>
          <BankDetailsGate />
          <IntroGate />
          {children}
        </AppShell>
      </WorkspaceProvider>
    </MotionConfig>
  );
}

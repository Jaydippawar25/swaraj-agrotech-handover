"use client";

import React, { useRef } from "react";
import { motion } from "framer-motion";
import { useWorkspace } from "@/components/workspace/WorkspaceProvider";
import { WORKSPACE_LABEL, type Workspace } from "@/lib/workspaces";
import { WORKSPACE_THUMB_LAYOUT_ID, transitionBase } from "@/lib/motion";

/**
 * Explicit two-option workspace switch for multi-role users (plan §4, §5.6).
 *
 * Always visible — never hidden in a menu — because switching must be obvious.
 * Implemented as a radiogroup with roving focus and arrow-key support.
 *
 * Switching is presentation only; it grants nothing.
 */
export function WorkspaceSwitch({
  className = "",
  idPrefix = "sw-workspace",
  variant = "default",
}: {
  className?: string;
  idPrefix?: string;
  variant?: "default" | "sidebar";
}) {
  const { available, active, setActive, canSwitch, isSuperadmin } = useWorkspace();
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});

  if (!canSwitch) return null;

  const isSidebar = variant === "sidebar";

  const getWorkspaceLabel = (ws: Workspace) => {
    if (ws === "admin") {
      return isSuperadmin ? "Admin" : "Special Admin";
    }
    return WORKSPACE_LABEL[ws];
  };

  const onKeyDown = (e: React.KeyboardEvent, index: number) => {
    let next: number | null = null;
    if (e.key === "ArrowRight" || e.key === "ArrowDown") next = (index + 1) % available.length;
    else if (e.key === "ArrowLeft" || e.key === "ArrowUp")
      next = (index - 1 + available.length) % available.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = available.length - 1;

    if (next === null) return;
    e.preventDefault();
    const target = available[next];
    refs.current[target]?.focus();
    setActive(target);
  };

  return (
    <div
      role="radiogroup"
      aria-label="Workspace"
      className={`relative grid grid-cols-2 gap-1 p-1 rounded-md border ${
        isSidebar
          ? "bg-sidebar-surface border-sidebar-border"
          : "bg-surface-muted border-border"
      } ${className}`}
    >
      {available.map((workspace: Workspace, index: number) => {
        const selected = workspace === active;
        return (
          <button
            key={workspace}
            ref={(el) => {
              refs.current[workspace] = el;
            }}
            id={`${idPrefix}-${workspace}`}
            type="button"
            role="radio"
            aria-checked={selected}
            tabIndex={selected ? 0 : -1}
            onClick={() => setActive(workspace)}
            onKeyDown={(e) => onKeyDown(e, index)}
            className={`
              relative z-10 h-8 min-h-8 px-2 rounded-sm text-label font-medium cursor-pointer
              border-none bg-transparent transition-colors duration-fast
              focus-visible:outline-none focus-visible:shadow-[0_0_0_2px_var(--primary)]
              ${
                selected
                  ? isSidebar
                    ? "text-sidebar-active-text font-semibold"
                    : "text-primary font-semibold"
                  : isSidebar
                    ? "text-sidebar-text-muted hover:text-sidebar-text"
                    : "text-text-secondary hover:text-text"
              }
            `}
          >
            {selected && (
              <motion.span
                layoutId={`${WORKSPACE_THUMB_LAYOUT_ID}-${idPrefix}`}
                transition={transitionBase}
                aria-hidden="true"
                className={`absolute inset-0 -z-10 rounded-sm border ${
                  isSidebar
                    ? "bg-sidebar-active border-sidebar-border shadow-xs"
                    : "bg-surface border border-border"
                }`}
              />
            )}
            <span className="relative whitespace-nowrap text-ellipsis overflow-hidden px-1">
              {getWorkspaceLabel(workspace)}
            </span>
          </button>
        );
      })}
    </div>
  );
}

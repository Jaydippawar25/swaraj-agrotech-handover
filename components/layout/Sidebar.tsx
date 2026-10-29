"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { motion } from "framer-motion";
import { useAuth } from "@/components/AuthProvider";
import { useWorkspace } from "@/components/workspace/WorkspaceProvider";
import { WorkspaceSwitch } from "@/components/workspace/WorkspaceSwitch";
import { navIcon } from "@/components/layout/navIcons";
import { isNavItemActive, navFor, type NavItem } from "@/lib/workspaces";
import { SIDEBAR_ACTIVE_LAYOUT_ID, transitionBase } from "@/lib/motion";

/**
 * Desktop navigation rail (M5.1b, plan §5.1).
 *
 * Entirely data-driven from `navFor()`, the same source the mobile navigation
 * uses — so the two can no longer drift apart (the I-09 class of bug).
 */
export function Sidebar({ collapsed, onToggle }: { collapsed: boolean; onToggle: () => void }) {
  const pathname = usePathname() ?? "/";
  const { profile } = useAuth();
  const { active, isSuperadmin, canSwitch } = useWorkspace();

  const groups = navFor(active, profile?.roles);

  // The rail header names the workspace the user is in.
  const workspaceName = active === "admin" ? (isSuperadmin ? "Superadmin" : "Admin") : "Client";

  const renderItem = (item: NavItem) => {
    const isActive = isNavItemActive(item, pathname);
    return (
      <Link
        key={item.href}
        href={item.href}
        aria-current={isActive ? "page" : undefined}
        title={collapsed ? item.label : undefined}
        className={`
          relative flex items-center gap-2.5 h-9.5 px-2.5 rounded-md no-underline text-label
          transition-[background,color] duration-fast ease-out
          focus-visible:outline-none focus-visible:shadow-focus-ring
          ${isActive ? "text-primary font-semibold" : "text-text-secondary font-medium hover:bg-surface-muted hover:text-text"}
        `}
      >
        {isActive && (
          <motion.span
            layoutId={SIDEBAR_ACTIVE_LAYOUT_ID}
            transition={transitionBase}
            aria-hidden="true"
            className="absolute inset-0 rounded-md bg-primary-soft"
          />
        )}
        <span className="relative z-10 flex items-center gap-2.5 min-w-0">
          {navIcon(item.href)}
          {!collapsed && <span className="whitespace-nowrap">{item.label}</span>}
        </span>
      </Link>
    );
  };

  return (
    <nav
      aria-label="Primary"
      className="flex flex-col gap-1 border-r border-border bg-surface px-3 py-4 sticky top-0 h-screen transition-[width] duration-200 ease-out overflow-y-auto sw-scroll"
      style={{ width: collapsed ? 68 : 248 }}
    >
      {/* Brand + current workspace */}
      <div className="flex items-center gap-2.5 px-1.5 pb-4 pt-1 overflow-hidden shrink-0">
        <span className="inline-flex items-center justify-center w-8 h-8 shrink-0 rounded-md border border-border text-primary">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path d="M12 22V8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            <path d="M12 8C12 4 15 2 19 2C19 6 16 8 12 8Z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
            <path d="M12 14C12 11 9 9 5 9C5 13 8 14 12 14Z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
          </svg>
        </span>
        {!collapsed && (
          <span className="flex flex-col min-w-0">
            <span className="font-display text-title tracking-[-0.01em] whitespace-nowrap text-text">
              Swaraj Agrotech
            </span>
            <span className="text-meta text-text-muted whitespace-nowrap">{workspaceName}</span>
          </span>
        )}
      </div>

      {/* Workspace switch, for multi-role users only */}
      {canSwitch && !collapsed && (
        <div className="px-1.5 pb-3 shrink-0">
          <WorkspaceSwitch idPrefix="sw-rail" />
        </div>
      )}

      {groups.map((group, index) => (
        <React.Fragment key={group.group || `group-${index}`}>
          {group.group && (
            <>
              <div className={`mt-4 mb-1 px-2.5 ${collapsed ? "hidden" : "block"} shrink-0`}>
                <span className="text-meta font-semibold text-text-muted uppercase tracking-wider">
                  {group.group}
                </span>
              </div>
              {collapsed && <div className="h-px bg-border mx-2 mt-3 mb-2 shrink-0" aria-hidden="true" />}
            </>
          )}
          <div className="flex flex-col gap-1 shrink-0">{group.items.map(renderItem)}</div>
        </React.Fragment>
      ))}

      <div className="mt-auto flex flex-col gap-1 overflow-hidden shrink-0 pt-4">
        <button
          type="button"
          onClick={onToggle}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          className="flex items-center gap-2.5 h-9.5 px-2.5 border-none rounded-md bg-transparent text-text-muted font-sans text-label font-medium cursor-pointer transition-[background,color] duration-fast ease-out hover:bg-surface-muted hover:text-text text-left focus-visible:outline-none focus-visible:shadow-focus-ring"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="shrink-0" aria-hidden="true">
            <rect x="3" y="4" width="18" height="16" rx="3" />
            <path d={collapsed ? "M14.5 4v16" : "M9.5 4v16"} />
          </svg>
          {!collapsed && <span className="whitespace-nowrap">Collapse</span>}
        </button>
      </div>
    </nav>
  );
}

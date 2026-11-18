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
import { useLanguage } from "@/components/LanguageProvider";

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
  const { t } = useLanguage();

  const groups = navFor(active, profile?.roles);

  // The rail header names the workspace the user is in.
  const workspaceName = active === "admin" ? (isSuperadmin ? t("Superadmin") : t("Special Admin")) : t("Client");

  const renderItem = (item: NavItem) => {
    const isActive = isNavItemActive(item, pathname);
    const label = t(item.label);
    return (
      <Link
        key={item.href}
        href={item.href}
        aria-current={isActive ? "page" : undefined}
        title={collapsed ? label : undefined}
        className={`
          group relative flex items-center gap-2.5 h-9.5 px-2.5 rounded-lg no-underline text-label
          transition-[background,color] duration-fast ease-out
          focus-visible:outline-none focus-visible:shadow-focus-ring
          ${
            isActive
              ? "bg-sidebar-active text-sidebar-active-text font-semibold shadow-xs"
              : "text-sidebar-text-muted font-medium hover:bg-sidebar-surface/70 hover:text-sidebar-text"
          }
        `}
      >
        {/* Theme 2 Terracotta accent indicator on active item */}
        {isActive && (
          <span
            aria-hidden="true"
            className="absolute left-0 top-2 bottom-2 w-1 rounded-r-full bg-sidebar-accent"
          />
        )}
        {isActive && (
          <motion.span
            layoutId={SIDEBAR_ACTIVE_LAYOUT_ID}
            transition={transitionBase}
            aria-hidden="true"
            className="absolute inset-0 rounded-lg bg-sidebar-active -z-10"
          />
        )}
        <span className="relative z-10 flex items-center gap-2.5 min-w-0">
          <span className={isActive ? "text-sidebar-active-text" : "text-sidebar-text-muted group-hover:text-sidebar-text transition-colors"}>
            {navIcon(item.href)}
          </span>
          {!collapsed && <span className="whitespace-nowrap">{label}</span>}
        </span>
      </Link>
    );
  };

  return (
    <nav
      aria-label="Primary"
      className="relative flex flex-col gap-1 border-r border-sidebar-border bg-sidebar-bg text-sidebar-text px-3 py-4 sticky top-0 h-screen transition-[width] duration-200 ease-out overflow-y-auto sw-scroll select-none"
      style={{ width: collapsed ? 68 : 248 }}
    >
      {/* Brand + current workspace (Theme 2: Organic Nature E-Commerce) */}
      <div className="flex items-center gap-2.5 px-1.5 pb-4 pt-1 overflow-hidden shrink-0 border-b border-sidebar-border mb-1">
        <span className="inline-flex items-center justify-center w-8 h-8 shrink-0 rounded-lg bg-sidebar-surface border border-sidebar-border text-sidebar-accent shadow-xs">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <circle cx="12" cy="7" r="3" stroke="currentColor" strokeWidth="1.5" className="text-sidebar-accent" />
            <path d="M12 21V10" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" className="text-sidebar-text" />
            <path d="M12 11C12 7 16 6 20 6C20 10 17 12 12 12Z" fill="currentColor" fillOpacity="0.35" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" className="text-sidebar-text" />
            <path d="M12 15C12 12 9 11 5 11C5 15 8 16 12 16Z" fill="currentColor" fillOpacity="0.35" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" className="text-sidebar-text" />
          </svg>
        </span>
        {!collapsed && (
          <span className="flex flex-col min-w-0">
            <span className="font-display text-title tracking-[-0.01em] whitespace-nowrap text-sidebar-text font-bold">
              Swaraj Agrotech
            </span>
            <span className="text-meta text-sidebar-text-muted whitespace-nowrap flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-sidebar-accent inline-block" />
              {workspaceName}
            </span>
          </span>
        )}
      </div>

      {/* Workspace switch, for multi-role users only */}
      {canSwitch && !collapsed && (
        <div className="px-1.5 pb-3 shrink-0">
          <WorkspaceSwitch idPrefix="sw-rail" variant="sidebar" />
        </div>
      )}

      {groups.map((group, index) => (
        <React.Fragment key={group.group || `group-${index}`}>
          {group.group && (
            <>
              <div className={`mt-4 mb-1 px-2.5 ${collapsed ? "hidden" : "block"} shrink-0`}>
                <span className="text-meta font-semibold text-sidebar-text-muted/70 uppercase tracking-wider">
                  {t(group.group)}
                </span>
              </div>
              {collapsed && <div className="h-px bg-sidebar-border mx-2 mt-3 mb-2 shrink-0" aria-hidden="true" />}
            </>
          )}
          <div className="flex flex-col gap-1 shrink-0">{group.items.map(renderItem)}</div>
        </React.Fragment>
      ))}

      {/* Botanical leaf silhouette watermark matching Theme 2 mockup */}
      <div className="pointer-events-none absolute bottom-1 right-1 overflow-hidden w-24 h-24 opacity-5 select-none text-sidebar-text">
        <svg viewBox="0 0 100 100" fill="currentColor" aria-hidden="true">
          <path d="M10 90 C 20 50, 50 20, 90 10 C 90 50, 50 80, 10 90 Z" />
          <path d="M10 90 Q 40 60, 90 10" stroke="currentColor" strokeWidth="2" fill="none" />
        </svg>
      </div>

      <div className="mt-auto flex flex-col gap-1 overflow-hidden shrink-0 pt-4 border-t border-sidebar-border">
        <button
          type="button"
          onClick={onToggle}
          aria-label={collapsed ? t("Expand sidebar") : t("Collapse sidebar")}
          className="flex items-center gap-2.5 h-9.5 px-2.5 border-none rounded-lg bg-transparent text-sidebar-text-muted font-sans text-label font-medium cursor-pointer transition-[background,color] duration-fast ease-out hover:bg-sidebar-surface/70 hover:text-sidebar-text text-left focus-visible:outline-none focus-visible:shadow-focus-ring"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="shrink-0" aria-hidden="true">
            <rect x="3" y="4" width="18" height="16" rx="3" />
            <path d={collapsed ? "M14.5 4v16" : "M9.5 4v16"} />
          </svg>
          {!collapsed && <span className="whitespace-nowrap">{t("Collapse sidebar")}</span>}
        </button>
      </div>
    </nav>
  );
}

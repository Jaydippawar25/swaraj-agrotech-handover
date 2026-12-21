"use client";

import React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useAuth } from "@/components/AuthProvider";
import { useWorkspace } from "@/components/workspace/WorkspaceProvider";
import { WorkspaceSwitch } from "@/components/workspace/WorkspaceSwitch";
import { navIcon } from "@/components/layout/navIcons";
import { isNavItemActive, navFor, type NavItem } from "@/lib/workspaces";
import { useLanguage } from "@/components/LanguageProvider";

/**
 * Desktop navigation rail matching 3D Nature Agriculture design.
 */
export function Sidebar({ collapsed, onToggle }: { collapsed: boolean; onToggle: () => void }) {
  const pathname = usePathname() ?? "/";
  const router = useRouter();
  const { user, profile, signOut } = useAuth();
  const { active, isSuperadmin, canSwitch } = useWorkspace();
  const { t } = useLanguage();

  const effectiveRoles = profile?.roles ?? (pathname.startsWith("/admin") ? ["superadmin"] : undefined);
  const effectiveActive =
    active === "admin" || (pathname.startsWith("/admin") && (!profile || isSuperadmin))
      ? "admin"
      : active;
  const groups = navFor(effectiveActive, effectiveRoles);

  const workspaceName = effectiveActive === "admin" ? t("Superadmin") : t("Client");

  const renderItem = (item: NavItem) => {
    const isActive = isNavItemActive(item, pathname);
    const label = t(item.label);
    return (
      <Link
        key={item.href}
        href={item.href}
        aria-current={isActive ? "page" : undefined}
        title={collapsed ? label : undefined}
        className={`${isActive ? "sw-sidebar-pill-active" : "sw-sidebar-pill-inactive group"} ${collapsed ? "justify-center px-0" : ""}`}
      >
        <span className={`relative z-10 flex items-center ${collapsed ? "justify-center" : "gap-2.5"} min-w-0`}>
          {isActive ? (
            <span className="sw-sidebar-pill-iconbox">
              {navIcon(item.href)}
            </span>
          ) : (
            <span className="sw-sidebar-icon-wrap">
              {navIcon(item.href)}
            </span>
          )}
          {!collapsed && <span className="whitespace-nowrap truncate">{label}</span>}
        </span>
      </Link>
    );
  };

  return (
    <nav
      aria-label="Primary"
      className="sw-sidebar relative flex flex-col px-3 py-4 h-full w-full transition-[width] duration-200 ease-out select-none"
      style={{ width: collapsed ? 68 : 240 }}
    >
      {/* 3D Curved Light Ribbon Glow on Right Edge */}
      <div className="sw-sidebar-edge-glow" aria-hidden="true" />

      {/* Brand + tagline (Swaraj Agrotech: Together for Green Future) - Always docked at top */}
      <div title={workspaceName} className={`sw-sidebar-brand shrink-0 ${collapsed ? "justify-center px-0" : "justify-between"}`}>
        <div className="flex items-center gap-2.5 min-w-0">
          <span
            onClick={onToggle}
            title={collapsed ? "Expand sidebar" : undefined}
            className={`inline-flex items-center justify-center w-10 h-10 shrink-0 rounded-full overflow-hidden shadow-sm sw-sidebar-brand-avatar ${collapsed ? "cursor-pointer hover:opacity-90 transition-opacity" : ""}`}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/images/swaraj-logo-exact.png"
              alt="Swaraj Agrotech"
              className="w-full h-full object-contain"
            />
          </span>
          {!collapsed && (
            <span className="flex flex-col min-w-0">
              <span className="sw-sidebar-brand-title truncate">
                Swaraj Agrotech
              </span>
              <span className="sw-sidebar-brand-sub truncate">
                Growing Green... Growing Together...
              </span>
            </span>
          )}
        </div>
        {!collapsed && (
          <button
            type="button"
            onClick={onToggle}
            aria-label="Collapse sidebar"
            title="Collapse sidebar"
            className="sw-sidebar-toggle-btn shrink-0"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <rect x="3" y="4" width="18" height="16" rx="3" />
              <path d="M9.5 4v16" />
            </svg>
          </button>
        )}
      </div>

      {/* Workspace switch, for multi-role users only */}
      {canSwitch && !collapsed && (
        <div className="px-1.5 pb-2 shrink-0 relative z-10">
          <WorkspaceSwitch idPrefix="sw-rail" variant="sidebar" />
        </div>
      )}

      {/* Scrollable Navigation Menu Items (scrollbar visually hidden) */}
      <div className="flex-1 min-h-0 overflow-y-auto sw-scroll sw-sidebar-scroll flex flex-col gap-0.5 pr-0.5 relative z-10">
        {groups.map((group, index) => (
          <React.Fragment key={group.group || `group-${index}`}>
            {group.group && (
              <>
                <div className={`mt-2 mb-0.5 px-3 ${collapsed ? "hidden" : "block"} shrink-0`}>
                  <span className="sw-sidebar-section-heading">
                    {t(group.group)}
                  </span>
                </div>
                {collapsed && <div className="h-px bg-sidebar-border mx-2 mt-2 mb-1.5 shrink-0" aria-hidden="true" />}
              </>
            )}
            <div className="flex flex-col gap-0.5 shrink-0">{group.items.map(renderItem)}</div>
          </React.Fragment>
        ))}
      </div>

      {/* Docked Footer (Back to Home + Logout + Collapse Button) - Always visible at bottom, never scrolled away */}
      <div className="mt-auto shrink-0 pt-3 border-t border-sidebar-border flex flex-col gap-1 relative z-10">
        <Link
          href="/"
          title={collapsed ? t("Back to Home") : undefined}
          aria-label={t("Back to Home")}
          className={`sw-sidebar-collapse-btn w-full no-underline bg-white/10 hover:bg-white/20 text-white font-semibold ${collapsed ? "justify-center px-0" : ""}`}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" className="shrink-0" aria-hidden="true">
            <path d="M19 12H5" />
            <polyline points="12 19 5 12 12 5" />
          </svg>
          {!collapsed && <span className="whitespace-nowrap">{t("Back to Home")}</span>}
        </Link>
        {user && (
          <button
            type="button"
            title={collapsed ? "Log out" : undefined}
            aria-label="Log out"
            onClick={async () => {
              await signOut();
              router.replace("/login");
            }}
            className={`sw-sidebar-logout-btn w-full ${collapsed ? "justify-center px-0" : ""}`}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="shrink-0" aria-hidden="true">
              <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
              <polyline points="16 17 21 12 16 7" />
              <line x1="21" y1="12" x2="9" y2="12" />
            </svg>
            {!collapsed && <span className="whitespace-nowrap">Log out</span>}
          </button>
        )}
        <button
          type="button"
          onClick={onToggle}
          aria-label={collapsed ? t("Expand sidebar") : t("Collapse sidebar")}
          className={`sw-sidebar-collapse-btn w-full ${collapsed ? "justify-center px-0" : ""}`}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="shrink-0" aria-hidden="true">
            <rect x="3" y="4" width="18" height="16" rx="3" />
            <path d={collapsed ? "M14.5 4v16" : "M9.5 4v16"} />
          </svg>
          {!collapsed && <span className="whitespace-nowrap">{t("Collapse sidebar")}</span>}
        </button>
      </div>
    </nav>
  );
}

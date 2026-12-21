"use client";

import React, { useCallback, useRef } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import { useAuth } from "@/components/AuthProvider";
import { useWorkspace } from "@/components/workspace/WorkspaceProvider";
import { WorkspaceSwitch } from "@/components/workspace/WorkspaceSwitch";
import { moreIcon, navIcon } from "@/components/layout/navIcons";
import { isNavItemActive, mobileTabsFor, navFor, type NavItem } from "@/lib/workspaces";
import { backdropVariants, sheetVariants } from "@/lib/motion";
import { useFocusTrap } from "@/components/hooks/useFocusTrap";
import { useLanguage } from "@/components/LanguageProvider";
import { LanguageSwitch } from "@/components/LanguageSwitch";

/**
 * Mobile navigation (M5.1b, plan §5.1).
 *
 * Bottom tabs plus a "More" sheet holding everything that doesn't fit — which
 * is what finally makes Cart and My orders reachable on a phone (I-09).
 * Tabs and sheet both render from `navFor()`, the same config as the desktop
 * rail.
 */
export function MobileNav({
  drawerOpen,
  onToggleDrawer,
}: {
  drawerOpen: boolean;
  onToggleDrawer: () => void;
}) {
  const pathname = usePathname() ?? "/";
  const router = useRouter();
  const { profile, signOut } = useAuth();
  const { active, canSwitch } = useWorkspace();
  const { t } = useLanguage();

  const tabs = mobileTabsFor(active, profile?.roles);
  const groups = navFor(active, profile?.roles);
  const tabHrefs = new Set(tabs.map((t) => t.href));

  const overlayRef = useRef<HTMLDivElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);

  const close = useCallback(() => {
    if (drawerOpen) onToggleDrawer();
  }, [drawerOpen, onToggleDrawer]);

  // Focus moves into the sheet, Tab/Shift+Tab stay inside it, everything outside
  // the overlay goes inert (so the tab bar and the page behind are unreachable by
  // pointer, keyboard and assistive tech), Escape closes, and focus returns to
  // the More button. Shared with Modal via useFocusTrap (§5.6).
  // overlayRef is the wrapper, not the sheet, so the tap-to-dismiss backdrop —
  // a sibling of the sheet — stays interactive.
  useFocusTrap({
    active: drawerOpen,
    containerRef: sheetRef,
    overlayRef,
    onEscape: close,
  });

  const tabLink = (item: NavItem) => {
    const isActive = isNavItemActive(item, pathname);
    return (
      <Link
        key={item.href}
        href={item.href}
        aria-current={isActive ? "page" : undefined}
        className={`flex flex-col items-center justify-center gap-1 py-1.5 min-h-11 no-underline text-meta focus-visible:outline-none focus-visible:shadow-focus-ring rounded-sm ${
          isActive ? "text-primary font-semibold" : "text-text-muted font-medium"
        }`}
      >
        {navIcon(item.href)}
        <span>{t(item.tabLabel ?? item.label)}</span>
      </Link>
    );
  };

  const sheetLink = (item: NavItem) => {
    const isActive = isNavItemActive(item, pathname);
    return (
      <Link
        key={item.href}
        href={item.href}
        onClick={close}
        aria-current={isActive ? "page" : undefined}
        className={`flex items-center gap-3 min-h-11 px-3 rounded-md no-underline text-label focus-visible:outline-none focus-visible:shadow-focus-ring ${
          isActive ? "bg-primary-soft text-primary font-semibold" : "text-text hover:bg-surface-muted"
        }`}
      >
        {navIcon(item.href)}
        <span>{t(item.label)}</span>
      </Link>
    );
  };

  return (
    <>
      <nav
        aria-label="Tabs"
        className="fixed bottom-0 left-0 right-0 z-30 grid glass border-x-0 border-b-0 pt-1.5 px-1 pb-2.5 md:hidden env-safe-bottom"
        style={{ gridTemplateColumns: `repeat(${tabs.length + 1}, minmax(0, 1fr))` }}
      >
        {tabs.map(tabLink)}

        <button
          type="button"
          onClick={onToggleDrawer}
          aria-expanded={drawerOpen}
          aria-haspopup="dialog"
          className={`flex flex-col items-center justify-center gap-1 py-1.5 min-h-11 border-none bg-transparent font-sans text-meta cursor-pointer rounded-sm focus-visible:outline-none focus-visible:shadow-focus-ring ${
            drawerOpen ? "text-primary font-semibold" : "text-text-muted font-medium"
          }`}
        >
          {moreIcon}
          <span>{t("More")}</span>
        </button>
      </nav>

      <AnimatePresence>
        {drawerOpen && (
          <motion.div
            ref={overlayRef}
            className="fixed inset-0 z-40 flex flex-col md:hidden"
            initial="hidden"
            animate="visible"
            exit="exit"
          >
            <motion.div
              variants={backdropVariants}
              className="flex-1 bg-scrim"
              onClick={close}
              aria-hidden="true"
            />

            <motion.div
              ref={sheetRef}
              variants={sheetVariants}
              drag="y"
              dragConstraints={{ top: 0, bottom: 0 }}
              dragElastic={{ top: 0, bottom: 0.4 }}
              onDragEnd={(_, info) => {
                if (info.offset.y > 80) close();
              }}
              role="dialog"
              aria-modal="true"
              aria-label="More navigation"
              tabIndex={-1}
              className="bg-surface border-t border-border rounded-t-xl px-4 pt-3 pb-6 env-safe-bottom max-h-[80vh] overflow-y-auto sw-scroll"
            >
              <div
                className="mx-auto mb-4 h-1 w-10 rounded-full bg-border"
                aria-hidden="true"
              />

              <div className="mb-4 px-1">
                <p className="text-meta font-semibold text-text-muted uppercase tracking-wider mb-2">
                  {t("Language")}
                </p>
                <LanguageSwitch variant="buttons" />
              </div>

              {canSwitch && (
                <div className="mb-4">
                  <p className="text-meta font-semibold text-text-muted uppercase tracking-wider mb-2 px-1">
                    {t("Workspace")}
                  </p>
                  <WorkspaceSwitch idPrefix="sw-sheet" />
                </div>
              )}

              {groups.map((group, index) => {
                const items = group.items.filter((i) => !tabHrefs.has(i.href));
                if (items.length === 0) return null;
                return (
                  <div key={group.group || `group-${index}`} className="mb-4">
                    {group.group && (
                      <p className="text-meta font-semibold text-text-muted uppercase tracking-wider mb-2 px-1">
                        {t(group.group)}
                      </p>
                    )}
                    <div className="flex flex-col gap-1">{items.map(sheetLink)}</div>
                  </div>
                );
              })}

              <Link
                href="/"
                onClick={close}
                className="flex items-center gap-3 w-full min-h-11 px-3 rounded-md no-underline text-text font-sans text-label font-medium hover:bg-surface-muted mb-1"
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M19 12H5" />
                  <polyline points="12 19 5 12 12 5" />
                </svg>
                {t("Back to Home")}
              </Link>

              <button
                type="button"
                onClick={async () => {
                  close();
                  await signOut();
                  router.replace("/login");
                }}
                className="flex items-center gap-3 w-full min-h-11 px-3 rounded-md border-none bg-transparent text-danger font-sans text-label text-left cursor-pointer hover:bg-[color-mix(in_oklab,var(--danger)_10%,transparent)] focus-visible:outline-none focus-visible:shadow-focus-ring-danger"
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                  <polyline points="16 17 21 12 16 7" />
                  <line x1="21" y1="12" x2="9" y2="12" />
                </svg>
                {t("Sign out")}
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}

"use client";

import React, { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Button, type ButtonSize, type ButtonVariant } from "@/components/ui/Button";
import { firstEnabled, indexForKey, lastEnabled } from "@/lib/ui/menu-logic";
import { transitionFast } from "@/lib/motion";

/**
 * A menu button (v0.5.2): one trigger that opens a short list of actions.
 *
 * - The trigger carries `aria-haspopup="menu"`, `aria-expanded` and
 *   `aria-controls`; the list is `role="menu"` with `role="menuitem"` items.
 * - Opening focuses the first enabled item (ArrowUp on the trigger: the last).
 *   ArrowDown / ArrowUp move with wrap-around and skip disabled items; Home and
 *   End jump to the ends (`lib/ui/menu-logic.ts`). Enter and Space activate an
 *   item natively, as on any button. Escape closes and returns focus to the
 *   trigger; Tab closes and moves on from the trigger. A click outside, a
 *   scroll or a resize closes it.
 * - The list renders in a portal on `document.body` with fixed positioning
 *   taken from the trigger's rectangle, so a table's overflow container can't
 *   clip it. Its right edge lines up with the trigger's; it opens upwards when
 *   there isn't room below.
 * - Choosing an item closes the menu and returns focus to the trigger first,
 *   so a dialog the item opens hands focus back to the trigger when it closes.
 */

export interface MenuItem {
  id: string;
  label: string;
  onSelect: () => void;
  variant?: "default" | "danger";
  disabled?: boolean;
}

export interface MenuProps {
  /** The trigger's visible text. */
  label: React.ReactNode;
  /** The trigger's accessible name, when the visible text alone is ambiguous. */
  triggerAriaLabel?: string;
  items: MenuItem[];
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Extra classes for the trigger. */
  className?: string;
}

const noSubscribe = () => () => {};
const onClient = () => true;
const onServer = () => false;

const ITEM_BASE =
  "flex items-center w-full h-11 md:h-8.5 px-2.5 rounded-sm border-none bg-transparent text-left text-label whitespace-nowrap " +
  "cursor-pointer transition-colors duration-fast focus-visible:outline-none focus-visible:shadow-focus-ring " +
  "disabled:opacity-60 disabled:cursor-not-allowed";

const ITEM_VARIANT: Record<NonNullable<MenuItem["variant"]>, string> = {
  default: "text-text hover:bg-surface-muted focus:bg-surface-muted",
  danger:
    "text-danger hover:bg-[color-mix(in_oklab,var(--danger)_10%,transparent)] focus:bg-[color-mix(in_oklab,var(--danger)_10%,transparent)] focus-visible:shadow-focus-ring-danger",
};

export function Menu({ label, triggerAriaLabel, items, variant = "outline", size = "sm", className = "" }: MenuProps) {
  const isClient = useSyncExternalStore(noSubscribe, onClient, onServer);
  const reduceMotion = useReducedMotion();
  const reactId = useId();
  const triggerId = `sw-menu-trigger-${reactId}`;
  const menuId = `sw-menu-${reactId}`;

  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const focusOnOpen = useRef<"first" | "last">("first");

  const disabled = items.map((item) => Boolean(item.disabled));
  const disabledKey = disabled.join(",");

  const close = useCallback((returnFocus: boolean) => {
    setOpen(false);
    if (returnFocus) triggerRef.current?.focus({ preventScroll: true });
  }, []);

  // Place the list against the trigger before it paints, then focus an item.
  // Written to the element directly: nothing here needs a re-render.
  useLayoutEffect(() => {
    if (!open) return;
    const trigger = triggerRef.current;
    const menu = menuRef.current;
    if (!trigger || !menu) return;
    const rect = trigger.getBoundingClientRect();
    const viewportHeight = window.innerHeight;
    const roomBelow = viewportHeight - rect.bottom;
    const upwards = roomBelow < menu.offsetHeight + 8 && rect.top > roomBelow;
    menu.style.right = `${Math.max(0, document.documentElement.clientWidth - rect.right)}px`;
    menu.style.top = upwards ? "" : `${rect.bottom}px`;
    menu.style.bottom = upwards ? `${viewportHeight - rect.top}px` : "";
    menu.style.transformOrigin = upwards ? "bottom right" : "top right";
    menu.dataset.side = upwards ? "top" : "bottom";

    const flags = disabledKey.split(",").map((d) => d === "true");
    const index = focusOnOpen.current === "last" ? lastEnabled(flags) : firstEnabled(flags);
    const target = index >= 0 ? itemRefs.current[index] : menu;
    target?.focus({ preventScroll: true });
  }, [open, disabledKey]);

  // A click outside, a scroll anywhere, or a resize closes the menu.
  useEffect(() => {
    if (!open) return;
    const inside = (node: EventTarget | null) =>
      node instanceof Node && (menuRef.current?.contains(node) || triggerRef.current?.contains(node));
    const onPointerDown = (e: PointerEvent) => {
      if (!inside(e.target)) close(false);
    };
    const onViewportChange = () => close(menuRef.current?.contains(document.activeElement) ?? false);
    document.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("scroll", onViewportChange, true);
    window.addEventListener("resize", onViewportChange);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("scroll", onViewportChange, true);
      window.removeEventListener("resize", onViewportChange);
    };
  }, [open, close]);

  const openWith = (focus: "first" | "last") => {
    focusOnOpen.current = focus;
    setOpen(true);
  };

  const onTriggerKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      openWith(e.key === "ArrowUp" ? "last" : "first");
    }
  };

  const onMenuKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      close(true);
      return;
    }
    if (e.key === "Tab") {
      // No preventDefault: with focus back on the trigger, Tab moves on from it.
      close(true);
      return;
    }
    const current = itemRefs.current.findIndex((el) => el !== null && el === document.activeElement);
    const next = indexForKey(e.key, disabled, current);
    if (next === null) return;
    e.preventDefault();
    if (next >= 0) itemRefs.current[next]?.focus({ preventScroll: true });
  };

  const choose = (item: MenuItem) => {
    if (item.disabled) return;
    close(true);
    item.onSelect();
  };

  const menu = (
    <AnimatePresence>
      {open && (
        <motion.div
          ref={menuRef}
          id={menuId}
          role="menu"
          aria-labelledby={triggerId}
          aria-orientation="vertical"
          tabIndex={-1}
          onKeyDown={onMenuKeyDown}
          initial={reduceMotion ? false : { opacity: 0, scale: 0.97 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={reduceMotion ? { opacity: 0, transition: { duration: 0 } } : { opacity: 0, scale: 0.97 }}
          transition={reduceMotion ? { duration: 0 } : transitionFast}
          className="fixed z-50 min-w-44 flex flex-col gap-0.5 p-1.5 bg-surface border border-border rounded-lg shadow-[var(--glass-shadow)] focus:outline-none data-[side=bottom]:mt-1 data-[side=top]:mb-1"
        >
          {items.map((item, i) => (
            <button
              key={item.id}
              ref={(el) => {
                itemRefs.current[i] = el;
              }}
              type="button"
              role="menuitem"
              tabIndex={-1}
              disabled={item.disabled}
              onClick={() => choose(item)}
              className={`${ITEM_BASE} ${ITEM_VARIANT[item.variant ?? "default"]}`}
            >
              {item.label}
            </button>
          ))}
        </motion.div>
      )}
    </AnimatePresence>
  );

  return (
    <>
      <Button
        ref={triggerRef}
        id={triggerId}
        variant={variant}
        size={size}
        aria-label={triggerAriaLabel}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => (open ? close(false) : openWith("first"))}
        onKeyDown={onTriggerKeyDown}
        className={className}
      >
        {label}
      </Button>
      {isClient && createPortal(menu, document.body)}
    </>
  );
}

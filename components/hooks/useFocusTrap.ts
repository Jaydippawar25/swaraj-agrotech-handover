"use client";

import { useCallback, useEffect, useRef, type RefObject } from "react";

/**
 * Focus management for modal surfaces (plan §5.6).
 *
 * Extracted from `Modal` so the mobile "More" sheet gets the same behaviour:
 * without a trap, Tab walks out of the sheet and into the page behind it.
 *
 * While `active` is true this hook:
 *   - remembers the element that had focus and moves focus into the container
 *     (first focusable, else the container itself);
 *   - keeps Tab / Shift+Tab cycling inside the container;
 *   - closes on Escape via `onEscape`;
 *   - restores focus to the original element when it deactivates;
 *   - marks the rest of the page `inert`, so nothing behind the overlay can be
 *     clicked, focused or reached by assistive technology;
 *   - optionally locks background scroll.
 *
 * The keydown listener runs in the capture phase so it sees the key before
 * anything inside the container does.
 */

const FOCUSABLE_SELECTOR = [
  "a[href]",
  "button:not([disabled])",
  'input:not([disabled]):not([type="hidden"])',
  "select:not([disabled])",
  "textarea:not([disabled])",
  '[tabindex]:not([tabindex="-1"])',
].join(",");

export interface UseFocusTrapOptions {
  /** Trap is only installed while this is true. */
  active: boolean;
  /** The element to confine focus within. */
  containerRef: RefObject<HTMLElement | null>;
  /**
   * The outermost overlay element — everything outside it becomes `inert`.
   * Defaults to `containerRef`. Pass the overlay when the container has
   * interactive siblings inside it (the sheet's tap-to-dismiss backdrop), so
   * those stay reachable.
   */
  overlayRef?: RefObject<HTMLElement | null>;
  /** Called when Escape is pressed. */
  onEscape?: () => void;
  /** Return focus to the previously focused element on deactivate. Default true. */
  restoreFocus?: boolean;
  /** Set `body { overflow: hidden }` while active. Default true. */
  lockScroll?: boolean;
  /**
   * Where focus goes when the trap opens (M6.2, additive). Default: the first
   * focusable element, else the container — the behaviour before this option.
   */
  initialFocusRef?: RefObject<HTMLElement | null>;
}

/**
 * Marks everything outside `overlay` as inert, walking from the overlay up to
 * `<body>` and inerting the siblings at each level.
 *
 * Walking the whole ancestor chain (rather than only `<body>`'s children) is
 * what makes this work for an overlay rendered in place, like the mobile sheet,
 * as well as one portaled straight into `<body>`, like Modal.
 *
 * Returns a cleanup that only un-inerts what it set, so any element that was
 * already inert stays that way.
 */
function applyInertOutside(overlay: HTMLElement | null): () => void {
  if (!overlay || typeof document === "undefined") return () => {};

  const marked: HTMLElement[] = [];
  let node: HTMLElement | null = overlay;

  while (node && node.parentElement && node !== document.body) {
    for (const sibling of Array.from(node.parentElement.children)) {
      if (sibling === node) continue;
      if (!(sibling instanceof HTMLElement)) continue;
      // Leave scripts/styles alone, and never double-mark.
      if (sibling.tagName === "SCRIPT" || sibling.tagName === "STYLE") continue;
      if (sibling.hasAttribute("inert")) continue;
      sibling.setAttribute("inert", "");
      marked.push(sibling);
    }
    node = node.parentElement;
  }

  return () => {
    for (const el of marked) el.removeAttribute("inert");
  };
}

export function useFocusTrap({
  active,
  containerRef,
  overlayRef,
  onEscape,
  restoreFocus = true,
  lockScroll = true,
  initialFocusRef,
}: UseFocusTrapOptions) {
  const previouslyFocused = useRef<HTMLElement | null>(null);

  /** Visible, focusable descendants in DOM order. */
  const focusableIn = useCallback((): HTMLElement[] => {
    const root = containerRef.current;
    if (!root) return [];
    return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
      (el) => el.offsetParent !== null || el === document.activeElement
    );
  }, [containerRef]);

  // Remember the trigger, move focus in, and restore it on deactivate.
  useEffect(() => {
    if (!active) return;

    previouslyFocused.current = (document.activeElement as HTMLElement) ?? null;

    // Defer one frame so portal / animated content is mounted before we look.
    const raf = requestAnimationFrame(() => {
      const items = focusableIn();
      (initialFocusRef?.current ?? items[0] ?? containerRef.current)?.focus();
    });

    return () => {
      cancelAnimationFrame(raf);
      if (restoreFocus) previouslyFocused.current?.focus?.();
    };
  }, [active, focusableIn, containerRef, restoreFocus, initialFocusRef]);

  // Escape closes; Tab cycles within the container.
  useEffect(() => {
    if (!active) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onEscape?.();
        return;
      }
      if (e.key !== "Tab") return;

      const items = focusableIn();
      const container = containerRef.current;

      // Nothing focusable inside: keep focus on the container itself.
      if (items.length === 0) {
        e.preventDefault();
        container?.focus();
        return;
      }

      const first = items[0];
      const last = items[items.length - 1];
      const activeEl = document.activeElement as HTMLElement | null;
      const insideContainer = Boolean(container && activeEl && container.contains(activeEl));

      if (e.shiftKey && (activeEl === first || activeEl === container || !insideContainer)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (activeEl === last || !insideContainer)) {
        e.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", handleKeyDown, true);
    return () => document.removeEventListener("keydown", handleKeyDown, true);
  }, [active, onEscape, focusableIn, containerRef]);

  // Lock background scroll while active.
  useEffect(() => {
    if (!active || !lockScroll) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [active, lockScroll]);

  // Make everything outside the overlay inert, and undo it on close.
  useEffect(() => {
    if (!active) return;
    // One frame, so a portaled or animated overlay is in the DOM before we walk.
    let cleanup: () => void = () => {};
    const raf = requestAnimationFrame(() => {
      cleanup = applyInertOutside(overlayRef?.current ?? containerRef.current);
    });
    return () => {
      cancelAnimationFrame(raf);
      cleanup();
    };
  }, [active, overlayRef, containerRef]);
}

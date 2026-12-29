"use client";

import React, { useEffect, useId, useRef, type RefObject } from "react";
import { createPortal } from "react-dom";
import { useFocusTrap } from "@/components/hooks/useFocusTrap";

/**
 * Accessible modal dialog (M5.1b a11y upgrade, plan §5.6).
 *
 * The public props are unchanged, so every existing caller keeps working.
 *
 * This component owns the markup and ARIA wiring:
 *   - `role="dialog"` + `aria-modal`, labelled by the title and described by the
 *     description via `aria-labelledby` / `aria-describedby` (not a flat
 *     `aria-label`);
 *   - clicking the backdrop, or pressing Escape, calls `onClose`;
 *   - dedicated accessible close button ("✕") in top-right header;
 *   - fixed header (title, description, close button) and fixed footer (actions);
 *   - isolated vertical scrolling for modal content with sw-scroll;
 *   - responsive viewport height (dvh) and padding for all device form factors;
 *   - it renders through a portal into `document.body`.
 *
 * Behaviour comes from `useFocusTrap`, shared with the mobile "More" sheet so
 * both surfaces behave identically: initial focus, Tab / Shift+Tab wrap, Escape,
 * focus return to the trigger, `inert` on everything outside the overlay, and a
 * background scroll lock.
 */

export interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  description?: React.ReactNode;
  children?: React.ReactNode;
  actions?: React.ReactNode;
  /**
   * Whether Escape and a backdrop click may close the dialog. Defaults to `true`,
   * so every existing caller is unaffected.
   *
   * Pass `false` while a mutation is in flight (M5.1c §4.2, R9). This is not a
   * nicety: on the wallet, dismissing mid-submit ran `closeConfirm`, which dropped
   * the idempotency key — so if that request had reached the server but its
   * response was lost, the next attempt sent a *new* key and could create a second
   * payout. A dialog that cannot be dismissed while submitting keeps one key per
   * intent.
   */
  dismissible?: boolean;
  /**
   * Where focus goes when the dialog opens (M6.2, additive). Default: the first
   * focusable element, as before. Passed through to `useFocusTrap`.
   */
  initialFocusRef?: RefObject<HTMLElement | null>;
  /**
   * M6.4 E3b (additive, UX §2.2–§2.3): a wider dialog for longer forms —
   * `"lg"` is `max-w-xl`, `"xl"` is `max-w-2xl`, `"2xl"` is `max-w-4xl`, `"3xl"` is `max-w-5xl`.
   * Default: the existing `max-w-100`, unchanged.
   */
  size?: "default" | "lg" | "xl" | "2xl" | "3xl";
  /**
   * Whether to display the top-right close ("✕") button. Defaults to `true`.
   */
  showCloseButton?: boolean;
  /**
   * Optional custom classes for the dialog container.
   */
  className?: string;
  /**
   * Optional: hide the default header bar when rendering a custom branded hero
   * header inside children. Keeps aria-label wired to `title`.
   */
  hideHeader?: boolean;
}

const SIZE_CLASS: Record<NonNullable<ModalProps["size"]>, string> = {
  default: "max-w-100",
  lg: "max-w-xl",
  xl: "max-w-2xl",
  "2xl": "max-w-4xl",
  "3xl": "max-w-5xl",
};

export function Modal({
  isOpen,
  onClose,
  title,
  description,
  children,
  actions,
  dismissible = true,
  initialFocusRef,
  size = "default",
  showCloseButton = true,
  className,
  hideHeader = false,
}: ModalProps) {
  const overlayRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const actionsRef = useRef<HTMLDivElement>(null);
  const internalFocusRef = useRef<HTMLElement | null>(null);

  const reactId = useId();
  const titleId = `sw-modal-title-${reactId}`;
  const descId = `sw-modal-desc-${reactId}`;

  // If no explicit initialFocusRef was supplied, find the first focusable element
  // inside the content or actions so initial focus does not default to the close button.
  useEffect(() => {
    if (!isOpen || initialFocusRef) return;
    const root = bodyRef.current ?? actionsRef.current;
    if (root) {
      const first = root.querySelector<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
      );
      if (first) {
        internalFocusRef.current = first;
      }
    }
  }, [isOpen, initialFocusRef]);

  useFocusTrap({
    active: isOpen,
    containerRef: dialogRef,
    overlayRef,
    // No Escape handler while locked. The trap itself stays active, so focus is
    // still contained and the background still inert.
    onEscape: dismissible ? onClose : undefined,
    initialFocusRef: initialFocusRef ?? internalFocusRef,
  });

  if (!isOpen) return null;
  if (typeof window === "undefined") return null;

  const hasContent = React.Children.toArray(children).some((child) => child !== "");

  const content = (
    <div
      ref={overlayRef}
      className="fixed inset-0 z-60 flex items-center justify-center p-3 sm:p-4 md:p-6 bg-scrim animate-[sw-fade-in_150ms_ease-out]"
      onClick={dismissible ? onClose : undefined}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={hideHeader ? undefined : titleId}
        aria-label={hideHeader ? title : undefined}
        aria-describedby={!hideHeader && description ? descId : undefined}
        aria-busy={dismissible ? undefined : true}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        className={`w-full ${SIZE_CLASS[size]} max-h-[calc(100dvh-1.5rem)] sm:max-h-[min(90vh,90dvh)] glass rounded-xl flex flex-col animate-[sw-dialog-in_220ms_cubic-bezier(0.2,0.6,0.2,1)] focus:outline-none overflow-hidden shadow-xl ${
          className ?? ""
        }`}
      >
        {/* Header: pinned at top with close button */}
        {!hideHeader && (
        <div
          className={`flex items-start justify-between gap-3 px-5 sm:px-6 pt-5 sm:pt-6 pb-3.5 shrink-0 ${
            hasContent ? "border-b border-border/40 bg-surface/30" : ""
          }`}
        >
          <div className="flex flex-col gap-1 min-w-0 pr-2">
            <h2 id={titleId} className="text-lg font-semibold text-text m-0">
              {title}
            </h2>
            {description && (
              <div id={descId} className="text-body leading-[1.65] text-text-secondary m-0 text-pretty">
                {description}
              </div>
            )}
          </div>
          {showCloseButton && (
            <button
              type="button"
              onClick={dismissible ? onClose : undefined}
              disabled={!dismissible}
              aria-label="Close dialog"
              className="shrink-0 -mr-1.5 -mt-1.5 p-2 rounded-lg text-text-muted hover:text-text hover:bg-surface-muted transition-colors cursor-pointer border-none bg-transparent disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:shadow-focus-ring"
            >
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M18 6L6 18M6 6l12 12" />
              </svg>
            </button>
          )}
        </div>
        )}

        {/* Body: vertical scroll area */}
        {hasContent && (
          <div
            ref={bodyRef}
            className={`flex-1 min-h-0 overflow-y-auto overflow-x-hidden sw-scroll overscroll-contain ${
              hideHeader ? "p-0" : `px-5 sm:px-6 py-4 ${actions ? "pb-4" : "pb-5 sm:pb-6"}`
            }`}
          >
            {children}
          </div>
        )}

        {/* Actions / Footer: pinned at bottom if content exists, or inline if compact */}
        {actions && (
          <div
            ref={actionsRef}
            className={`flex flex-wrap sm:flex-nowrap gap-2 justify-end px-5 sm:px-6 py-3.5 sm:py-4 shrink-0 ${
              hasContent ? "border-t border-border/40 bg-surface/40" : "pt-0 pb-5 sm:pb-6"
            }`}
          >
            {actions}
          </div>
        )}
      </div>
    </div>
  );

  return createPortal(content, document.body);
}

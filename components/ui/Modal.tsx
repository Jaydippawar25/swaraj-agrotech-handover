"use client";

import React, { useId, useRef, type RefObject } from "react";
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
   * `"lg"` is `max-w-xl`, `"xl"` is `max-w-2xl`, `"2xl"` is `max-w-4xl`, `"3xl"` is `max-w-5xl` — that scrolls inside the
   * viewport when tall. Default: the existing `max-w-100`, unchanged.
   */
  size?: "default" | "lg" | "xl" | "2xl" | "3xl";
}

const SIZE_CLASS: Record<NonNullable<ModalProps["size"]>, string> = {
  default: "max-w-100",
  lg: "max-w-xl max-h-[92vh] overflow-y-auto overflow-x-hidden sw-scroll",
  xl: "max-w-2xl max-h-[92vh] overflow-y-auto overflow-x-hidden sw-scroll",
  "2xl": "max-w-4xl max-h-[92vh] overflow-y-auto overflow-x-hidden sw-scroll",
  "3xl": "max-w-5xl max-h-[92vh] overflow-y-auto overflow-x-hidden sw-scroll",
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
}: ModalProps) {
  const overlayRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const reactId = useId();
  const titleId = `sw-modal-title-${reactId}`;
  const descId = `sw-modal-desc-${reactId}`;

  useFocusTrap({
    active: isOpen,
    containerRef: dialogRef,
    overlayRef,
    // No Escape handler while locked. The trap itself stays active, so focus is
    // still contained and the background still inert.
    onEscape: dismissible ? onClose : undefined,
    initialFocusRef,
  });

  if (!isOpen) return null;
  if (typeof window === "undefined") return null;

  const content = (
    <div
      ref={overlayRef}
      className="fixed inset-0 z-60 flex items-center justify-center p-6 bg-scrim animate-[sw-fade-in_150ms_ease-out]"
      onClick={dismissible ? onClose : undefined}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descId : undefined}
        aria-busy={dismissible ? undefined : true}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        className={`w-full ${SIZE_CLASS[size]} glass rounded-xl p-6 flex flex-col gap-2 animate-[sw-dialog-in_220ms_cubic-bezier(0.2,0.6,0.2,1)] focus:outline-none`}
      >
        <h2 id={titleId} className="text-lg font-semibold text-text m-0">
          {title}
        </h2>
        {description && (
          <p id={descId} className="text-body leading-[1.65] text-text-secondary m-0 text-pretty">
            {description}
          </p>
        )}
        {children}
        {actions && <div className="flex gap-2 justify-end mt-3.5">{actions}</div>}
      </div>
    </div>
  );

  return createPortal(content, document.body);
}

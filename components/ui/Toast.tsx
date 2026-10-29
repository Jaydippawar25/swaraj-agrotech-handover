import React, { useEffect } from "react";
import { createPortal } from "react-dom";

export interface ToastProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  duration?: number;
}

export function Toast({ isOpen, onClose, title, description, duration = 4200 }: ToastProps) {
  useEffect(() => {
    if (!isOpen) return;
    const timer = setTimeout(() => {
      onClose();
    }, duration);
    return () => clearTimeout(timer);
  }, [isOpen, onClose, duration]);

  if (!isOpen) return null;

  const content = (
    <div
      role="status"
      aria-live="polite"
      className="fixed right-6 bottom-6 z-70 flex items-start gap-2.5 w-80 glass rounded-lg px-3.5 py-3 animate-[sw-toast-in_220ms_cubic-bezier(0.2,0.6,0.2,1)]"
    >
      <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-primary-soft text-primary shrink-0 mt-px">
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
          <path d="m5 13 4 4L19 7" />
        </svg>
      </span>
      <span className="flex flex-col gap-0.5 flex-1 min-w-0">
        <span className="text-label font-semibold text-text">{title}</span>
        {description && <span className="text-meta text-text-secondary">{description}</span>}
      </span>
      <button
        type="button"
        onClick={onClose}
        aria-label="Dismiss"
        className="border-none bg-transparent text-text-muted cursor-pointer p-0.5 leading-[0]"
      >
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
          <path d="M6 6l12 12M18 6L6 18" />
        </svg>
      </button>
    </div>
  );

  if (typeof window === "undefined") return null;
  return createPortal(content, document.body);
}

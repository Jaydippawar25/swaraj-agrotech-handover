import React, { useId } from "react";

export interface PhoneInputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  helperText?: React.ReactNode;
}

export const PhoneInput = React.forwardRef<HTMLInputElement, PhoneInputProps>(
  ({ className = "", label, helperText, id, disabled, ...props }, ref) => {
    const defaultId = useId();
    const inputId = id || defaultId;

    return (
      <div className="flex flex-col gap-1.5">
        {label && (
          <label htmlFor={inputId} className="text-label font-medium text-text">
            {label}
          </label>
        )}
        <div className="flex items-stretch h-10 border border-border rounded-md bg-surface overflow-hidden focus-within:border-primary focus-within:shadow-focus-soft transition-[border-color,box-shadow] duration-fast ease-out">
          <button
            type="button"
            className="inline-flex items-center gap-1.5 px-3 pr-2.5 border-none border-r border-border bg-surface-muted text-text font-sans text-body tabular-nums cursor-pointer"
          >
            +91
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="m6 9 6 6 6-6" />
            </svg>
          </button>
          <input
            ref={ref}
            id={inputId}
            disabled={disabled}
            className={`flex-1 min-w-0 border-none bg-transparent px-3 text-text font-sans text-body tabular-nums outline-none ${className}`}
            {...props}
          />
        </div>
        {helperText && (
          <span className="text-meta text-text-muted">{helperText}</span>
        )}
      </div>
    );
  }
);
PhoneInput.displayName = "PhoneInput";

import React, { useId } from "react";

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  helperText?: React.ReactNode;
  error?: boolean;
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className = "", label, helperText, error, id, disabled, ...props }, ref) => {
    const defaultId = useId();
    const inputId = id || defaultId;

    return (
      <div className="flex flex-col gap-1.5 min-w-0">
        {label && (
          <label
            htmlFor={inputId}
            className={`text-label font-medium ${
              disabled ? "text-text-muted" : "text-text"
            }`}
          >
            {label}
          </label>
        )}
        <input
          ref={ref}
          id={inputId}
          disabled={disabled}
          aria-invalid={error ? "true" : undefined}
          className={`
            h-10 px-3 rounded-md font-sans text-body outline-none
            transition-[border-color,box-shadow] duration-fast ease-out
            [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:m-0 [&::-webkit-inner-spin-button]:m-0
            ${
              disabled
                ? "bg-surface-muted border border-border text-text-muted cursor-not-allowed"
                : error
                ? "bg-surface border border-danger text-text focus-visible:shadow-[0_0_0_3px_color-mix(in_oklab,var(--danger)_14%,transparent)]"
                : "bg-surface border border-border text-text focus-visible:border-primary focus-visible:shadow-focus-soft"
            }
            ${className}
          `}
          {...props}
        />
        {helperText && (
          <span
            className={`text-meta flex items-center gap-1.25 ${
              error ? "text-danger" : "text-text-muted"
            }`}
          >
            {error && (
              <svg
                width="13"
                height="13"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.7"
                strokeLinecap="round"
              >
                <circle cx="12" cy="12" r="9" />
                <path d="M12 7v6M12 16.5v.01" />
              </svg>
            )}
            {helperText}
          </span>
        )}
      </div>
    );
  }
);
Input.displayName = "Input";

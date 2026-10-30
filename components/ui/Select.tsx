import React, { useId } from "react";

export interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  helperText?: React.ReactNode;
}

export const Select = React.forwardRef<HTMLSelectElement, SelectProps>(
  ({ className = "", label, helperText, id, children, ...props }, ref) => {
    const defaultId = useId();
    const selectId = id || defaultId;

    return (
      <div className="flex flex-col gap-1.5 min-w-0">
        {label && (
          <label htmlFor={selectId} className="text-label font-medium text-text">
            {label}
          </label>
        )}
        <div className="relative flex">
          <select
            ref={ref}
            id={selectId}
            className={`
              appearance-none w-full h-10 pl-3 pr-9 border border-border rounded-md bg-surface text-text font-sans text-body outline-none cursor-pointer
              transition-[border-color,box-shadow] duration-fast ease-out
              focus-visible:border-primary focus-visible:shadow-focus-soft
              ${className}
            `}
            {...props}
          >
            {children}
          </select>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="absolute right-3 top-3.25 text-text-muted pointer-events-none">
            <path d="m6 9 6 6 6-6" />
          </svg>
        </div>
        {helperText && (
          <span className="text-meta text-text-muted">{helperText}</span>
        )}
      </div>
    );
  }
);
Select.displayName = "Select";

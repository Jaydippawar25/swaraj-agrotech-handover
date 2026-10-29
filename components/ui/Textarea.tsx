import React, { useId } from "react";

export interface TextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string;
  helperText?: React.ReactNode;
}

export const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({ className = "", label, helperText, id, ...props }, ref) => {
    const defaultId = useId();
    const textareaId = id || defaultId;

    return (
      <div className="flex flex-col gap-1.5 col-span-full">
        {label && (
          <label htmlFor={textareaId} className="text-label font-medium text-text">
            {label}
          </label>
        )}
        <textarea
          ref={ref}
          id={textareaId}
          className={`
            min-h-24 py-2.5 px-3 border border-border rounded-md bg-surface text-text font-sans text-body leading-[1.55] resize-y outline-none
            transition-[border-color,box-shadow] duration-fast ease-out
            focus-visible:border-primary focus-visible:shadow-focus-soft
            ${className}
          `}
          {...props}
        />
        {helperText && (
          <span className="text-meta text-text-muted">{helperText}</span>
        )}
      </div>
    );
  }
);
Textarea.displayName = "Textarea";

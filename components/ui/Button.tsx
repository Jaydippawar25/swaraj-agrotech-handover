import React from "react";
import { buttonClasses } from "@/components/ui/buttonStyles";

export type ButtonVariant = "primary" | "outline" | "ghost" | "danger";
export type ButtonSize = "default" | "sm" | "icon";

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className = "", variant = "primary", size = "default", loading = false, disabled, children, ...props }, ref) => {
    return (
      <button
        ref={ref}
        type="button"
        disabled={disabled || loading}
        className={buttonClasses({ variant, size, disabled: Boolean(disabled), loading, className })}
        {...props}
      >
        {loading && (
          <span className="w-3.5 h-3.5 rounded-full border-2 border-current border-t-transparent opacity-75 animate-[sw-spin_700ms_linear_infinite]" />
        )}
        {children}
      </button>
    );
  }
);
Button.displayName = "Button";

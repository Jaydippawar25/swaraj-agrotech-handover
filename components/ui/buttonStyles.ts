import type { ButtonSize, ButtonVariant } from "@/components/ui/Button";

/**
 * The single source of button classes (M5.1c, plan §4.10).
 *
 * `Button` and `LinkButton` were maintained as two hand-copied class strings and
 * had drifted apart. They now both call this function, so a change lands on both
 * at once and the parity is enforced by `tests/m51c.tokens.test.ts`.
 *
 * Pure: no React, no DOM, no imports beyond the two shared types — so the test
 * can call it directly without a DOM stack.
 *
 * Every value here is a token. No `-[Npx]`, no `text-white`, no raw colour; see
 * `styles/globals.css` for `--shadow-focus*`, `--color-danger-fg` and
 * `--color-danger-hover`.
 */
export interface ButtonClassOptions {
  variant: ButtonVariant;
  size: ButtonSize;
  disabled?: boolean;
  loading?: boolean;
  className?: string;
}

/**
 * Shared by both components.
 *
 * `no-underline` is inert on a `<button>` and the `disabled:` utilities are
 * inert on an `<a>` (an anchor is never `:disabled`), so one string is correct
 * for both elements.
 */
const BASE =
  "inline-flex items-center justify-center gap-2 font-semibold whitespace-nowrap no-underline " +
  "border transition-[background,color,border-color,box-shadow,transform] duration-fast ease-out " +
  "active:translate-y-px disabled:cursor-not-allowed disabled:active:translate-y-0";

const VARIANT: Record<ButtonVariant, string> = {
  primary:
    "border-transparent bg-primary text-primary-fg hover:bg-primary-hover " +
    "focus-visible:outline-none focus-visible:shadow-focus",
  outline:
    "border-border bg-surface text-text hover:bg-surface-muted hover:border-border " +
    "focus-visible:outline-none focus-visible:shadow-focus-soft focus-visible:border-primary",
  ghost:
    "border-transparent bg-transparent text-text-secondary hover:bg-surface-muted hover:text-text " +
    "focus-visible:outline-none focus-visible:shadow-focus-ring focus-visible:text-text",
  danger:
    "border-transparent bg-danger text-danger-fg hover:bg-danger-hover " +
    "focus-visible:outline-none focus-visible:shadow-focus-danger",
};

const DISABLED: Record<ButtonVariant, string> = {
  primary: "opacity-75 font-semibold",
  outline: "opacity-60 text-text-muted",
  ghost: "opacity-60 text-text-muted",
  danger: "opacity-75 font-semibold",
};

const LOADING: Record<ButtonVariant, string> = {
  primary: "cursor-progress opacity-100",
  outline: "cursor-progress text-text-secondary bg-surface border-border",
  ghost: "",
  danger: "cursor-progress opacity-100",
};

function sizeClasses(size: ButtonSize, variant: ButtonVariant): string {
  if (size === "sm") {
    // docs/design-reference/: the small ghost button has padding 0 10px, the
    // others 0 12px. `LinkButton` used px-3 for ghost too; it now matches.
    return variant === "ghost"
      ? "h-8 px-2.5 rounded-sm text-label"
      : "h-8 px-3 rounded-sm text-label";
  }
  if (size === "icon") return "h-8 w-8 rounded-sm flex items-center justify-center p-0";
  return "h-10 px-4 rounded-md text-body";
}

export function buttonClasses({
  variant,
  size,
  disabled = false,
  loading = false,
  className = "",
}: ButtonClassOptions): string {
  return [
    BASE,
    VARIANT[variant],
    sizeClasses(size, variant),
    disabled ? DISABLED[variant] : "",
    loading ? LOADING[variant] : "",
    className,
  ]
    .join(" ")
    .split(/\s+/)
    .filter(Boolean)
    .join(" ");
}

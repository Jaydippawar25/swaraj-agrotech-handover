"use client";

import React from "react";
import Link from "next/link";
import type { ButtonSize, ButtonVariant } from "@/components/ui/Button";
import { buttonClasses } from "@/components/ui/buttonStyles";
import { useLanguage } from "@/components/LanguageProvider";

/**
 * A `Link` styled as a button (M5.1b, plan §7.9).
 *
 * Replaces the `<Link tabIndex={-1}><Button/></Link>` pattern, which nested an
 * interactive element inside another and removed the link from the tab order.
 * This renders a single focusable anchor, so keyboard and screen-reader users
 * get one predictable control.
 *
 * Styling comes from `buttonClasses`, the same source `Button` uses, so the two
 * cannot drift apart (M5.1c, plan §4.10).
 */
export interface LinkButtonProps extends Omit<React.ComponentProps<typeof Link>, "className"> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  className?: string;
}

export function LinkButton({
  variant = "primary",
  size = "default",
  className = "",
  children,
  ...props
}: LinkButtonProps) {
  const { t } = useLanguage();
  const renderedChildren = typeof children === "string" ? t(children) : children;

  return (
    <Link {...props} className={buttonClasses({ variant, size, className })}>
      {renderedChildren}
    </Link>
  );
}

"use client";

import React from "react";
import { useLanguage } from "@/components/LanguageProvider";

export type BadgeVariant = "gold" | "silver" | "platinum" | "success" | "warning" | "danger";
export type BadgeSize = "default" | "sm";

export function Badge({
  variant,
  size = "default",
  children,
  icon,
}: {
  variant: BadgeVariant;
  size?: BadgeSize;
  children: React.ReactNode;
  icon?: React.ReactNode;
}) {
  const { t } = useLanguage();
  const renderedChildren = typeof children === "string" ? t(children) : children;

  let classes = "inline-flex items-center rounded-full font-semibold text-meta";

  if (size === "default") classes += " h-6.5 px-2.5 gap-1.5";
  else if (size === "sm") classes += " h-6 px-2.25 gap-1";

  if (variant === "gold") classes += " bg-gold-soft text-gold";
  else if (variant === "silver") classes += " border border-border text-text-secondary";
  else if (variant === "platinum") classes += " border border-border text-text-muted";
  else if (variant === "success") classes += " bg-primary-soft text-primary";
  else if (variant === "warning") classes += " bg-[color-mix(in_oklab,var(--warning)_15%,transparent)] text-warning";
  else if (variant === "danger") classes += " bg-[color-mix(in_oklab,var(--danger)_14%,transparent)] text-danger";

  return (
    <span className={classes}>
      {icon}
      {renderedChildren}
    </span>
  );
}

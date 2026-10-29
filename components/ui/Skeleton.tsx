import React from "react";

export function Skeleton({ className = "" }: { className?: string }) {
  return (
    <div
      className={`animate-[sw-shimmer_1.5s_infinite_linear] bg-[linear-gradient(90deg,var(--surface-muted)_25%,var(--surface)_50%,var(--surface-muted)_75%)] bg-[length:200%_100%] rounded-md ${className}`}
    />
  );
}

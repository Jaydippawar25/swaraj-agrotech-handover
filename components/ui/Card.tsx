import React from "react";

export function Card({
  children,
  className = "",
  padding = "p-6",
}: {
  children: React.ReactNode;
  className?: string;
  padding?: string;
}) {
  return (
    <div
      className={`border border-border rounded-2xl bg-surface shadow-[0_8px_28px_-12px_rgba(18,104,44,0.12)] transition-all duration-fast ${padding} flex flex-col ${className}`}
    >
      {children}
    </div>
  );
}

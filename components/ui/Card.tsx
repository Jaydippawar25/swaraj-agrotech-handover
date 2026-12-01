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
      className={`border border-border rounded-xl bg-surface shadow-xs transition-shadow duration-fast ${padding} flex flex-col ${className}`}
    >
      {children}
    </div>
  );
}

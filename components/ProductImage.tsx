import React, { useState } from "react";

export function ProductImage({
  src,
  alt,
  className = "",
}: {
  src?: string;
  alt: string;
  className?: string;
}) {
  const [errored, setErrored] = useState(false);

  const showPlaceholder = !src || errored;

  return (
    <div className={`overflow-hidden relative ${className}`}>
      {showPlaceholder ? (
        <div
          className="w-full h-full flex items-center justify-center bg-surface-muted text-text-muted absolute inset-0"
          aria-label={`${alt} (no image)`}
        >
          <svg
            aria-hidden="true"
            width="32"
            height="32"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="opacity-50"
          >
            <path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z" />
            <line x1="7" y1="7" x2="7.01" y2="7" />
          </svg>
        </div>
      ) : (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={src}
          alt={alt}
          loading="lazy"
          onError={() => setErrored(true)}
          className="object-cover w-full h-full absolute inset-0"
        />
      )}
    </div>
  );
}

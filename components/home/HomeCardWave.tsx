import React from "react";

/**
 * Translucent two-tone organic bottom wave shared across Client Home cards.
 */
export function HomeCardWave() {
  return (
    <svg
      className="sw-home-card-wave"
      viewBox="0 0 600 44"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <path
        className="sw-home-card-wave-back"
        d="M0,26 C110,8 220,38 350,20 C455,6 530,14 600,24 L600,44 L0,44 Z"
      />
      <path
        className="sw-home-card-wave-front"
        d="M0,34 C140,18 265,44 410,28 C500,18 555,26 600,32 L600,44 L0,44 Z"
      />
    </svg>
  );
}

import React from "react";

/**
 * Icons for navigation entries, matching Image 1 exact 3D Nature design.
 */

const stroke = {
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.8,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
};

function Icon({ children, size = 18 }: { children: React.ReactNode; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden="true"
      className="shrink-0"
      {...stroke}
    >
      {children}
    </svg>
  );
}

const ICONS: Record<string, React.ReactNode> = {
  "/": (
    <Icon>
      <path d="M12 3 2 12h3v8h6v-6h2v6h6v-8h3z" fill="currentColor" stroke="none" />
    </Icon>
  ),
  "/dashboard": (
    <Icon>
      <path d="M12 3 2 12h3v8h6v-6h2v6h6v-8h3z" fill="currentColor" stroke="none" />
    </Icon>
  ),
  "/products": (
    <Icon>
      <path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z" fill="currentColor" fillOpacity="0.25" />
      <path d="m3.3 7 8.7 5 8.7-5" />
      <path d="M12 22V12" />
    </Icon>
  ),
  "/cart": (
    <Icon>
      <circle cx="9" cy="20" r="1.6" fill="currentColor" stroke="none" />
      <circle cx="18" cy="20" r="1.6" fill="currentColor" stroke="none" />
      <path d="M1 2h3.2l2.4 12.2a1.8 1.8 0 0 0 1.8 1.5h10.4a1.8 1.8 0 0 0 1.8-1.4l1.6-7.8H5.6" strokeWidth={2.2} />
    </Icon>
  ),
  "/orders": (
    <Icon>
      <circle cx="9" cy="20" r="1.6" fill="currentColor" stroke="none" />
      <circle cx="18" cy="20" r="1.6" fill="currentColor" stroke="none" />
      <path d="M1 2h3.2l2.4 12.2a1.8 1.8 0 0 0 1.8 1.5h10.4a1.8 1.8 0 0 0 1.8-1.4l1.6-7.8H5.6" strokeWidth={2.2} />
    </Icon>
  ),
  "/scanner": (
    <Icon>
      <path d="M3 7V5a2 2 0 0 1 2-2h2" />
      <path d="M17 3h2a2 2 0 0 1 2 2v2" />
      <path d="M21 17v2a2 2 0 0 1-2 2h-2" />
      <path d="M7 21H5a2 2 0 0 1-2-2v-2" />
      <circle cx="12" cy="12" r="3.5" />
    </Icon>
  ),
  "/store": (
    <Icon>
      <path d="M3 9h18l-1.5 11a2 2 0 0 1-2 1.8H6.5a2 2 0 0 1-2-1.8z" />
      <path d="M8 9V6a4 4 0 0 1 8 0v3" />
    </Icon>
  ),
  "/store/orders": (
    <Icon>
      <circle cx="9" cy="20" r="1.6" fill="currentColor" stroke="none" />
      <circle cx="18" cy="20" r="1.6" fill="currentColor" stroke="none" />
      <path d="M1 2h3.2l2.4 12.2a1.8 1.8 0 0 0 1.8 1.5h10.4a1.8 1.8 0 0 0 1.8-1.4l1.6-7.8H5.6" strokeWidth={2.2} />
    </Icon>
  ),
  "/store/commissions": (
    <Icon>
      <circle cx="7" cy="7" r="2.5" fill="currentColor" stroke="none" />
      <circle cx="17" cy="17" r="2.5" fill="currentColor" stroke="none" />
      <line x1="19" y1="5" x2="5" y2="19" strokeWidth={2.5} />
    </Icon>
  ),
  "/store/rank": (
    <Icon>
      <path d="M19 5h-2V3H7v2H5c-1.1 0-2 .9-2 2v1c0 2.55 1.92 4.63 4.39 4.94A5.01 5.01 0 0 0 11 15.9V19H8v2h8v-2h-3v-3.1c1.76-.36 3.16-1.68 3.61-3.36C19.08 12.23 21 10.15 21 7.6V7c0-1.1-.9-2-2-2zM5 8V7h2v3.82C5.84 10.4 5 9.3 5 8zm14 0c0 1.3-.84 2.4-2 2.82V7h2v1z" fill="currentColor" stroke="none" />
    </Icon>
  ),
  "/store/invites": (
    <Icon>
      <rect x="2" y="4" width="20" height="16" rx="2" fill="currentColor" fillOpacity="0.2" />
      <path d="m2 7 10 7 10-7" />
    </Icon>
  ),
  "/wallet": (
    <Icon>
      <path d="M3 7a2 2 0 0 1 2-2h13a1 1 0 0 1 1 1v2" />
      <path d="M3 7v11a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-8a1 1 0 0 0-1-1H5a2 2 0 0 1-2-2z" />
      <circle cx="17" cy="14" r="1" />
    </Icon>
  ),
  "/settings": (
    <Icon>
      <circle cx="12" cy="12" r="3.2" />
      <path d="M12 3v2.4M12 18.6V21M3 12h2.4M18.6 12H21M5.6 5.6l1.7 1.7M16.7 16.7l1.7 1.7M18.4 5.6l-1.7 1.7M7.3 16.7l-1.7 1.7" />
    </Icon>
  ),

  "/admin": (
    <Icon>
      <path d="M12 3 2 12h3v8h6v-6h2v6h6v-8h3z" fill="currentColor" stroke="none" />
    </Icon>
  ),
  "/store/reports": (
    <Icon>
      <rect x="4" y="11" width="3.5" height="9" rx="1" fill="currentColor" stroke="none" />
      <rect x="10.25" y="5" width="3.5" height="15" rx="1" fill="currentColor" stroke="none" />
      <rect x="16.5" y="13" width="3.5" height="7" rx="1" fill="currentColor" stroke="none" />
    </Icon>
  ),
  "/admin/reports": (
    <Icon>
      <rect x="4" y="11" width="3.5" height="9" rx="1" fill="currentColor" stroke="none" />
      <rect x="10.25" y="5" width="3.5" height="15" rx="1" fill="currentColor" stroke="none" />
      <rect x="16.5" y="13" width="3.5" height="7" rx="1" fill="currentColor" stroke="none" />
    </Icon>
  ),
  "/admin/orders": (
    <Icon>
      <circle cx="9" cy="20" r="1.6" fill="currentColor" stroke="none" />
      <circle cx="18" cy="20" r="1.6" fill="currentColor" stroke="none" />
      <path d="M1 2h3.2l2.4 12.2a1.8 1.8 0 0 0 1.8 1.5h10.4a1.8 1.8 0 0 0 1.8-1.4l1.6-7.8H5.6" strokeWidth={2.2} />
    </Icon>
  ),
  "/admin/payouts": (
    <Icon>
      <rect x="2" y="6" width="20" height="12" rx="2" />
      <circle cx="12" cy="12" r="2.5" />
      <path d="M6 12h.01M18 12h.01" />
    </Icon>
  ),
  "/admin/products": (
    <Icon>
      <path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z" fill="currentColor" fillOpacity="0.25" />
      <path d="m3.3 7 8.7 5 8.7-5" />
      <path d="M12 22V12" />
    </Icon>
  ),
  "/admin/blogs": (
    <Icon>
      <rect x="2" y="4" width="20" height="16" rx="3" />
      <path d="m10 9 5 3-5 3V9Z" fill="currentColor" stroke="none" />
    </Icon>
  ),
  "/admin/users": (
    <Icon>
      <path d="M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z" fill="currentColor" stroke="none" />
    </Icon>
  ),
  "/admin/invites": (
    <Icon>
      <rect x="2" y="4" width="20" height="16" rx="2" fill="currentColor" fillOpacity="0.2" />
      <path d="m2 7 10 7 10-7" />
    </Icon>
  ),
  "/admin/commission": (
    <Icon>
      <circle cx="7" cy="7" r="2.5" fill="currentColor" stroke="none" />
      <circle cx="17" cy="17" r="2.5" fill="currentColor" stroke="none" />
      <line x1="19" y1="5" x2="5" y2="19" strokeWidth={2.5} />
    </Icon>
  ),
  "/admin/settings/ranks": (
    <Icon>
      <path d="M19 5h-2V3H7v2H5c-1.1 0-2 .9-2 2v1c0 2.55 1.92 4.63 4.39 4.94A5.01 5.01 0 0 0 11 15.9V19H8v2h8v-2h-3v-3.1c1.76-.36 3.16-1.68 3.61-3.36C19.08 12.23 21 10.15 21 7.6V7c0-1.1-.9-2-2-2zM5 8V7h2v3.82C5.84 10.4 5 9.3 5 8zm14 0c0 1.3-.84 2.4-2 2.82V7h2v1z" fill="currentColor" stroke="none" />
    </Icon>
  ),
  "/admin/rank-rewards": (
    <Icon>
      <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" fill="currentColor" stroke="none" />
    </Icon>
  ),
  "/admin/admin-pool": (
    <Icon>
      <path d="M16 11c1.66 0 2.99-1.34 2.99-3S17.66 5 16 5c-1.66 0-3 1.34-3 3s1.34 3 3 3zm-8 0c1.66 0 2.99-1.34 2.99-3S9.66 5 8 5C6.34 5 5 6.34 5 8s1.34 3 3 3zm0 2c-2.33 0-7 1.17-7 3.5V19h14v-2.5c0-2.33-4.67-3.5-7-3.5zm8 0c-.29 0-.62.02-.97.05 1.16.84 1.97 1.97 1.97 3.45V19h6v-2.5c0-2.33-4.67-3.5-7-3.5z" fill="currentColor" stroke="none" />
    </Icon>
  ),
  "/admin/leads": (
    <Icon>
      <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" />
      <path d="M14.5 2v4M12.5 4h4" />
    </Icon>
  ),
  "/admin/settings/intro": (
    <Icon>
      <path d="M8 5v14l11-7z" fill="currentColor" stroke="none" />
    </Icon>
  ),
  "/admin/scanner": (
    <Icon>
      <path d="M3 7V5a2 2 0 0 1 2-2h2" />
      <path d="M17 3h2a2 2 0 0 1 2 2v2" />
      <path d="M21 17v2a2 2 0 0 1-2 2h-2" />
      <path d="M7 21H5a2 2 0 0 1-2-2v-2" />
      <circle cx="12" cy="12" r="3.5" />
    </Icon>
  ),
  "/admin/settings/entry-fee": (
    <Icon>
      <rect x="2" y="5" width="20" height="14" rx="2" />
      <line x1="2" y1="10" x2="22" y2="10" />
      <path d="M7 15h.01M11 15h4" />
    </Icon>
  ),
  "/admin/settings/payment": (
    <Icon>
      <path d="M3 10h18" />
      <path d="M5 10v7M9 10v7M15 10v7M19 10v7" />
      <path d="M2 20h20" />
      <path d="M12 3 2 8h20L12 3Z" />
    </Icon>
  ),
  "/admin/settings/pricing-calculator": (
    <Icon>
      <rect x="4" y="2" width="16" height="20" rx="2" />
      <line x1="8" y1="6" x2="16" y2="6" />
      <line x1="8" y1="11" x2="8.01" y2="11" strokeWidth={2.4} />
      <line x1="12" y1="11" x2="12.01" y2="11" strokeWidth={2.4} />
      <line x1="16" y1="11" x2="16.01" y2="11" strokeWidth={2.4} />
      <line x1="8" y1="15" x2="8.01" y2="15" strokeWidth={2.4} />
      <line x1="12" y1="15" x2="12.01" y2="15" strokeWidth={2.4} />
      <line x1="16" y1="15" x2="16.01" y2="15" strokeWidth={2.4} />
      <line x1="8" y1="18.5" x2="12" y2="18.5" />
      <line x1="16" y1="18.5" x2="16.01" y2="18.5" strokeWidth={2.4} />
    </Icon>
  ),
};

const FALLBACK = (
  <Icon>
    <circle cx="12" cy="12" r="8" />
  </Icon>
);

export function navIcon(href: string): React.ReactNode {
  return ICONS[href] ?? FALLBACK;
}

export const moreIcon = (
  <Icon>
    <circle cx="5" cy="12" r="1.2" />
    <circle cx="12" cy="12" r="1.2" />
    <circle cx="19" cy="12" r="1.2" />
  </Icon>
);

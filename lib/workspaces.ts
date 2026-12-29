import type { Role } from "@/lib/server-guards";

/**
 * Workspace and navigation model (M5.1b, plan §6.1).
 *
 * Pure functions only — no React, no Firebase, no browser APIs — so the desktop
 * rail, the mobile tabs and the tests all read from one source and cannot drift
 * apart (the I-09 class of bug).
 *
 * IMPORTANT: everything here is **UX policy, not authorization**. Hiding a nav
 * item or gating a route decides what a user *sees*. Every API keeps its own
 * server-side checks, which remain the authoritative security layer (plan Q1).
 */

export type Workspace = "client" | "admin";

export interface NavItem {
  href: string;
  /** Label in the navigation rail / tab. */
  label: string;
  /** Page title used by the mobile top bar and PageHeader defaults. */
  title: string;
  /** Group heading in the rail. Empty string means "ungrouped, render first". */
  group: string;
  /** Match the pathname exactly, rather than as a prefix. */
  exact?: boolean;
  /**
   * Further pages (and their children) this item stays highlighted on, for an
   * `exact` item whose sub-page has no nav item of its own (M6.2: "My store" on
   * `/store/catalogue`). Additive.
   */
  activeFor?: string[];
  /** Restrict this item to callers holding one of these roles. */
  roles?: Role[];
  /** Promote to the mobile bottom tab bar (max 4 + More). */
  mobileTab?: boolean;
  /** Short label for the mobile tab, when the rail label is too long. */
  tabLabel?: string;
}

export interface NavGroup {
  group: string;
  items: NavItem[];
}

/** Client workspace navigation (plan §4.1). */
export const CLIENT_NAV: NavItem[] = [
  { href: "/dashboard", label: "Home", title: "Home", group: "", exact: true, mobileTab: true },

  { href: "/products", label: "Products", title: "Products", group: "Shop", mobileTab: true, tabLabel: "Shop" },
  { href: "/cart", label: "Cart", title: "Cart", group: "Shop" },
  { href: "/orders", label: "My orders", title: "My orders", group: "Shop" },
  { href: "/scanner", label: "Crop Scanner", title: "Crop Scanner", group: "Shop", exact: true },

  { href: "/store", label: "My store", title: "My store", group: "Sell", exact: true, mobileTab: true, tabLabel: "Sell", activeFor: ["/store/catalogue"] },
  { href: "/store/orders", label: "Sales", title: "Sales", group: "Sell", exact: true },

  { href: "/wallet", label: "Wallet", title: "Wallet", group: "Earnings", exact: true, mobileTab: true, tabLabel: "Earnings" },
  { href: "/store/commissions", label: "Commissions", title: "Commissions", group: "Earnings", exact: true },
  // M6.3 D4 (UX §2.11): Rank replaces Rewards in the same place.
  // M6.4 E5 (UX §2.7, U5): the leaderboard is a sub-page of Rank, not a nav item.
  { href: "/store/rank", label: "Rank", title: "Rank", group: "Earnings", exact: true, activeFor: ["/store/rank/leaderboard"] },
  // M6.1 B5: the client's own reports, in the existing Earnings group (UX spec §8).
  { href: "/store/reports", label: "Reports", title: "My reports", group: "Earnings", exact: true },
  // M6.1 B6c: client invites, in the same Earnings group (plan R8).
  { href: "/store/invites", label: "Invite members", title: "Invite members", group: "Earnings", exact: true },

  { href: "/settings", label: "Settings", title: "Settings", group: "Account" },
];

/** Admin workspace navigation. The Configuration group is superadmin-only. */
export const ADMIN_NAV: NavItem[] = [
  { href: "/admin", label: "Overview", title: "Overview", group: "", exact: true, mobileTab: true },
  // M6.1 B3: reports, ungrouped after Overview (UX spec §8). Not a mobile tab: the 4-tab cap holds.
  { href: "/admin/reports", label: "Reports", title: "Reports", group: "", exact: true, activeFor: ["/reports"] },

  { href: "/admin/orders", label: "Orders", title: "Orders", group: "Operations", exact: true, mobileTab: true },
  {
    href: "/admin/payouts",
    label: "Payouts",
    title: "Payouts",
    group: "Operations",
    exact: true,
    roles: ["superadmin"],
  },
  // M6.3 D4 (UX §2.11, decision 6): the rank reward queue, superadmin only.
  {
    href: "/admin/rank-rewards",
    label: "Rank rewards",
    title: "Rank rewards",
    group: "Operations",
    exact: true,
    roles: ["superadmin"],
  },
  // M6.3 D6 (UX §2.11): the Special admin pool, superadmin only, after Rank rewards.
  {
    href: "/admin/admin-pool",
    label: "Admin pool",
    title: "Special admin pool",
    group: "Operations",
    exact: true,
    roles: ["superadmin"],
  },
  // Standalone internal Lead Source & Sales Record log (superadmin only)
  {
    href: "/admin/leads",
    label: "Lead sources",
    title: "Lead Source & Sales Record",
    group: "Operations",
    exact: true,
    roles: ["superadmin"],
  },

  { href: "/admin/products", label: "Products", title: "Products", group: "Catalog", exact: true },
  {
    href: "/admin/blogs",
    label: "Blogs & Videos",
    title: "Agro Blogs & YouTube Videos",
    group: "Catalog",
    exact: true,
    roles: ["superadmin"],
  },

  { href: "/admin/users", label: "Clients / Users", title: "Clients / Users", group: "People", mobileTab: true, tabLabel: "People" },
  { href: "/admin/invites", label: "Invites", title: "Invites", group: "People" },

  {
    href: "/admin/commission",
    label: "Commission",
    title: "Commission configuration",
    group: "Configuration",
    exact: true,
    roles: ["superadmin"],
  },
  // M6.3 D4 (UX §2.11): Ranks replaces Rewards in Configuration.
  {
    href: "/admin/settings/ranks",
    label: "Ranks",
    title: "Rank settings",
    group: "Configuration",
    exact: true,
    roles: ["superadmin"],
  },
  // M6.2 CR-3: the intro editor, next to Ranks.
  {
    href: "/admin/settings/intro",
    label: "Intro",
    title: "Intro for new members",
    group: "Configuration",
    exact: true,
    roles: ["superadmin"],
  },
  // Crop Scanner settings (SC4, superadmin only)
  {
    href: "/admin/scanner",
    label: "Crop Scanner",
    title: "Crop Scanner settings",
    group: "Configuration",
    exact: true,
    roles: ["superadmin"],
  },
  // Entry fee configuration (superadmin only)
  {
    href: "/admin/settings/entry-fee",
    label: "Entry fee",
    title: "Entry fee settings",
    group: "Configuration",
    exact: true,
    roles: ["superadmin"],
  },
  // Payment gateway & Super Admin bank settlement settings (superadmin only)
  {
    href: "/admin/settings/payment",
    label: "Payment gateway",
    title: "Payment gateway",
    group: "Configuration",
    exact: true,
    roles: ["superadmin"],
  },
  // Standalone Sizes & Pricing reverse formula calculator (superadmin only; independent of Add Product)
  {
    href: "/admin/settings/pricing-calculator",
    label: "Pricing calculator",
    title: "Sizes & Pricing Reverse Calculator",
    group: "Configuration",
    exact: true,
    roles: ["superadmin"],
  },

  { href: "/settings", label: "Settings", title: "Settings", group: "Account" },
];

/**
 * Route prefixes owned by the Client workspace. A signed-in user without the
 * `client` role is redirected away from these (UX only — see the note above).
 */
export const CLIENT_PATH_PREFIXES = [
  "/dashboard",
  "/store",
  "/wallet",
  "/cart",
  "/orders",
  "/products",
  "/checkout",
  "/scanner",
] as const;

/** Route prefix owned by the Admin workspace. */
export const ADMIN_PATH_PREFIX = "/admin";

/**
 * Routes that belong to neither workspace and keep whichever is active.
 *
 * "/" is shared because it is the landing route: which workspace it shows is
 * decided by the stored preference and the role default, not by the path. If
 * "/" resolved to the client workspace, an Admin+Client user could never be
 * sent on to /admin, and a Client-workspace user would be bounced back to
 * /admin in a loop.
 */
export const SHARED_PATHS = ["/settings"] as const;

/** Where each workspace lands. */
export const WORKSPACE_HOME: Record<Workspace, string> = {
  client: "/dashboard",
  admin: "/admin",
};

export const WORKSPACE_LABEL: Record<Workspace, string> = {
  client: "Client",
  admin: "Admin",
};

function hasRole(roles: readonly string[] | undefined, role: Role): boolean {
  return Array.isArray(roles) && roles.includes(role);
}

function isAdminCapable(roles: readonly string[] | undefined): boolean {
  return hasRole(roles, "superadmin");
}

/** Workspaces this user may enter, in display order (Admin first). */
export function availableWorkspaces(roles: readonly string[] | undefined): Workspace[] {
  const out: Workspace[] = [];
  if (isAdminCapable(roles)) out.push("admin");
  if (hasRole(roles, "client")) out.push("client");
  return out;
}

/** The workspace a user lands in when they have no stored preference. */
export function defaultWorkspace(roles: readonly string[] | undefined): Workspace {
  return isAdminCapable(roles) ? "admin" : "client";
}

/** Which workspace a pathname belongs to. */
export function workspaceForPath(pathname: string): Workspace | "shared" {
  if (pathname === "/") return "shared";
  if (SHARED_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`))) return "shared";
  if (pathname === ADMIN_PATH_PREFIX || pathname.startsWith(`${ADMIN_PATH_PREFIX}/`)) return "admin";
  if (
    CLIENT_PATH_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`))
  ) {
    return "client";
  }
  // Anything unrecognised falls to the client workspace.
  return "client";
}

/**
 * Resolves the active workspace: the path wins, then any stored preference, then
 * the role default. A stored value the user is not entitled to is ignored.
 */
export function resolveActiveWorkspace(
  roles: readonly string[] | undefined,
  pathname: string,
  stored?: string | null
): Workspace {
  const available = availableWorkspaces(roles);
  if (available.length === 0) return defaultWorkspace(roles);

  const fromPath = workspaceForPath(pathname);
  if (fromPath !== "shared" && available.includes(fromPath)) return fromPath;

  if (stored === "client" || stored === "admin") {
    if (available.includes(stored)) return stored;
  }

  const preferred = defaultWorkspace(roles);
  return available.includes(preferred) ? preferred : available[0];
}

/** Navigation groups for a workspace, with role-restricted items filtered out. */
export function navFor(workspace: Workspace, roles: readonly string[] | undefined): NavGroup[] {
  const items = (workspace === "admin" ? ADMIN_NAV : CLIENT_NAV).filter((item) => {
    if (!item.roles) return true;
    return item.roles.some((r) => hasRole(roles, r));
  });

  const groups: NavGroup[] = [];
  for (const item of items) {
    const existing = groups.find((g) => g.group === item.group);
    if (existing) existing.items.push(item);
    else groups.push({ group: item.group, items: [item] });
  }
  return groups;
}

/** Flat list of nav items for a workspace (same filtering as navFor). */
export function navItemsFor(workspace: Workspace, roles: readonly string[] | undefined): NavItem[] {
  return navFor(workspace, roles).flatMap((g) => g.items);
}

/** The mobile bottom-tab items for a workspace (More is added by the component). */
export function mobileTabsFor(workspace: Workspace, roles: readonly string[] | undefined): NavItem[] {
  return navItemsFor(workspace, roles).filter((i) => i.mobileTab);
}

/** True when `pathname` should highlight `item`. */
export function isNavItemActive(item: NavItem, pathname: string): boolean {
  if (item.activeFor?.some((path) => pathname === path || pathname.startsWith(`${path}/`))) return true;
  if (item.exact) return pathname === item.href;
  if (item.href === "/") return pathname === "/";
  return pathname === item.href || pathname.startsWith(`${item.href}/`);
}

/** Page title for the mobile top bar. Falls back to the product name. */
export function titleForPath(pathname: string): string {
  const all = [...CLIENT_NAV, ...ADMIN_NAV];

  // Prefer an exact match, then the longest prefix match.
  const exact = all.find((i) => i.href === pathname);
  if (exact) return exact.title;

  const prefixMatches = all
    .filter((i) => pathname.startsWith(`${i.href}/`) && i.href !== "/")
    .sort((a, b) => b.href.length - a.href.length);
  if (prefixMatches.length > 0) return prefixMatches[0].title;

  return "Swaraj Agrotech";
}

/**
 * Invite role options a viewer may offer (plan §7.8).
 *
 * UX convenience only: the invite API independently enforces SI-2 (never
 * `superadmin`) and SI-3 (only a Superadmin may create `admin` invites).
 */
export function inviteRoleOptions(roles: readonly string[] | undefined): Array<"client" | "admin"> {
  if (hasRole(roles, "superadmin")) return ["client", "admin"];
  if (hasRole(roles, "admin")) return ["client"];
  return [];
}

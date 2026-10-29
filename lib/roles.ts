import type { UserProfile } from "@/lib/types";

export function isAdmin(profile: UserProfile | null | undefined): boolean {
  return !!profile?.roles?.some((r) => r === "admin" || r === "superadmin");
}

export function isSuperadmin(profile: UserProfile | null | undefined): boolean {
  return !!profile?.roles?.includes("superadmin");
}

/**
 * M6.4 E1 (decision 1, SI-28): the only three role sets an account may hold.
 * Each is spelled in `sanitizeRoles`' canonical order (superadmin, admin,
 * client), so a set has exactly one stored spelling and `firestore.rules`
 * compares lists exactly. Pure: the API, the pages and the roles migration
 * (`scripts/migrate/m64-roles.mjs`, which keeps its own copy) share it.
 */
export type RoleSetId = "client" | "admin_client" | "superadmin";

export const ROLE_SET_IDS: readonly RoleSetId[] = ["client", "admin_client", "superadmin"];

export const ROLE_SETS: readonly (readonly string[])[] = [["client"], ["admin", "client"], ["superadmin"]];

/** The sets the role editor may give (`superadmin` is set in the Firebase console only, SI-2). */
export const GRANTABLE_ROLE_SETS: readonly RoleSetId[] = ["client", "admin_client"];

/** The stored roles of a set: `"admin_client"` → `["admin", "client"]`. */
export function roleSetRoles(id: RoleSetId): string[] {
  return [...ROLE_SETS[ROLE_SET_IDS.indexOf(id)]];
}

/**
 * Which set `roles` is, compared exactly (order included), or null for anything
 * else: a legacy `["admin"]`, `["superadmin", "client"]`, a set in another
 * order, duplicates, junk.
 */
export function roleSetOf(roles: unknown): RoleSetId | null {
  if (!Array.isArray(roles)) return null;
  const index = ROLE_SETS.findIndex((set) => set.length === roles.length && set.every((r, i) => roles[i] === r));
  return index === -1 ? null : ROLE_SET_IDS[index];
}

/** Whether the role editor may give `roles` (exactly `["client"]` or `["admin", "client"]`). */
export function isGrantableRoleSet(roles: unknown): boolean {
  const id = roleSetOf(roles);
  return id !== null && GRANTABLE_ROLE_SETS.includes(id);
}

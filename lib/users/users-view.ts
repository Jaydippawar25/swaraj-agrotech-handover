/**
 * v0.5.2 — what the Users table (`app/(workspace)/admin/users/page.tsx`) shows
 * in each cell, and which actions a row offers. Pure: no React, no Firebase,
 * so the tests call it directly.
 *
 * Labels are for display only; the stored values (`roles`, `status`) are
 * unchanged.
 */

import type { BadgeVariant } from "@/components/ui/Badge";
import { roleSetOf, type RoleSetId } from "@/lib/roles";

export interface UserViewRow {
  uid: string;
  name?: string | null;
  email?: string | null;
  roles?: string[];
  status?: string | null;
  sponsorId?: string | null;
  sponsorName?: string | null;
  activeMembers?: number;
  rankName?: string | null;
  /** v0.5.3 fix 5: "superadmin" or "admin" while suspended; absent on older suspensions. */
  suspendedByRole?: string | null;
}

/** "client" → "Client", "superadmin" → "Superadmin". */
export function roleLabel(role: string): string {
  return role.length === 0 ? role : role[0].toUpperCase() + role.slice(1);
}

export function roleBadgeVariant(role: string): BadgeVariant {
  if (role === "superadmin") return "gold";
  if (role === "admin") return "silver";
  return "success";
}

export interface RoleBadge {
  label: string;
  variant: BadgeVariant;
}

const ROLE_SET_BADGE: Record<RoleSetId, RoleBadge> = {
  client: { label: "Client", variant: "success" },
  admin_client: { label: "Admin + client", variant: "silver" },
  superadmin: { label: "Superadmin", variant: "gold" },
};

/**
 * M6.4 E1 (UX §2.1): one badge for the account's role set. A legacy
 * `["admin"]` is "Admin (old)"; anything else that isn't one of the three sets
 * keeps one badge per role, so the screen never claims a set it doesn't hold.
 */
export function roleSetBadges(roles: string[] | undefined): RoleBadge[] {
  const id = roleSetOf(roles ?? []);
  if (id) return [ROLE_SET_BADGE[id]];
  if (isLegacyAdminOnly(roles)) return [{ label: "Admin (old)", variant: "warning" }];
  return (roles ?? []).map((r) => ({ label: roleLabel(r), variant: roleBadgeVariant(r) }));
}

/** An account from before M6.4 holding Admin only (`["admin"]`), which no longer exists. */
export function isLegacyAdminOnly(roles: string[] | undefined): boolean {
  return Array.isArray(roles) && roles.length === 1 && roles[0] === "admin";
}

export type RoleChoice = "client" | "admin_client";

/**
 * The role editor's starting choice (UX §2.1): the current set; a legacy
 * `["admin"]` (or any other account holding admin) starts on Admin + client,
 * and `legacy` shows the notice that saving gives it Admin + client.
 */
export function roleEditorStart(roles: string[] | undefined): { choice: RoleChoice; legacy: boolean } {
  const id = roleSetOf(roles ?? []);
  if (id === "client" || id === "admin_client") return { choice: id, legacy: false };
  return { choice: (roles ?? []).includes("admin") ? "admin_client" : "client", legacy: isLegacyAdminOnly(roles) };
}

/** Whether saving `choice` would change the account's roles (Save is disabled when not). */
export function roleChoiceChanges(roles: string[] | undefined, choice: RoleChoice): boolean {
  return roleSetOf(roles ?? []) !== choice;
}

export function statusLabel(status: string | null | undefined): "Active" | "Suspended" | "Unknown" {
  if (status === "active") return "Active";
  if (status === "suspended") return "Suspended";
  return "Unknown";
}

export function statusBadgeVariant(status: string | null | undefined): BadgeVariant {
  if (status === "active") return "success";
  if (status === "suspended") return "danger";
  return "platinum";
}

/**
 * The Rank cell: the rank name or "No rank", with "{n} in team" below it. A
 * user without the client role has no rank (M6.3 A4): "—" and no team line.
 */
export function rankLines(u: Pick<UserViewRow, "roles" | "rankName" | "activeMembers">): { rank: string; team: string | null } {
  if (!(u.roles ?? []).includes("client")) return { rank: "—", team: null };
  const n = u.activeMembers ?? 0;
  return { rank: u.rankName || "No rank", team: `${n.toLocaleString("en-IN")} in team` };
}

/** The Member cell's first line: the name, or "—". */
export function memberName(u: Pick<UserViewRow, "name">): string {
  return u.name?.trim() || "—";
}

/** How a dialog or toast names the user: name, else email, else a short id. */
export function displayName(u: Pick<UserViewRow, "uid" | "name" | "email">): string {
  return u.name || u.email || u.uid.slice(0, 8) || "this user";
}

/** The row's sponsor by name (resolved on the server, D5), else a short id. */
export function sponsorLabel(u: Pick<UserViewRow, "sponsorId" | "sponsorName">): string {
  if (!u.sponsorId) return "—";
  return u.sponsorName || u.sponsorId.slice(0, 8);
}

export type UserActionId = "status" | "roles" | "sponsor";

export interface UserAction {
  id: UserActionId;
  label: string;
  variant: "default" | "danger";
}

/**
 * The Manage menu's items for one row, under the same permissions as before:
 * - Suspend / Activate: anyone but yourself and a superadmin (the API refuses
 *   both). v0.5.3 fix 5 (SI-27): a plain admin sees Activate only on a
 *   suspension an admin made (`suspendedByRole: "admin"`); the API refuses the
 *   rest with `SUPERADMIN_SUSPENSION`;
 * - Change roles and Change sponsor: a superadmin caller only, never on a
 *   superadmin.
 * A row without an id can't be addressed, so it offers nothing. An empty list
 * means the cell shows "—".
 */
export function userActions(
  row: Pick<UserViewRow, "uid" | "roles" | "status" | "suspendedByRole">,
  caller: { uid: string | null | undefined; isSuperadmin: boolean }
): UserAction[] {
  if (row.uid === "") return [];
  const isSelf = row.uid === caller.uid;
  const targetIsSuperadmin = (row.roles ?? []).includes("superadmin");
  if (targetIsSuperadmin) return [];
  const actions: UserAction[] = [];
  if (!isSelf) {
    if (row.status === "active") {
      actions.push({ id: "status", label: "Suspend", variant: "danger" });
    } else if (caller.isSuperadmin || row.suspendedByRole === "admin") {
      actions.push({ id: "status", label: "Activate", variant: "default" });
    }
  }
  if (caller.isSuperadmin) {
    actions.push({ id: "roles", label: "Change roles", variant: "default" });
    actions.push({ id: "sponsor", label: "Change sponsor", variant: "default" });
  }
  return actions;
}

/** The Manage button's accessible name. */
export function manageLabel(u: Pick<UserViewRow, "uid" | "name" | "email">): string {
  return `Manage ${displayName(u)}`;
}

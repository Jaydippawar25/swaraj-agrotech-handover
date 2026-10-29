/**
 * M6.1 B6 — I-42 pagination rules (plan §5.1 R6, Rev 3 strategy; D2–D5).
 * Pure: no Firebase, no React, so the routes and the tests share one copy.
 *
 * Common contract: list endpoints take `limit` (default 25, at most 100) and
 * `cursor` (a document id the server checks; an unknown or malformed one is
 * `400 INVALID_CURSOR`), and return their existing key plus `nextCursor`
 * (null on the last page). No filter or search ever runs on a loaded page only.
 */

export const DEFAULT_LIMIT = 25;
export const MAX_LIMIT = 100;

/** Admin Users browsing reads at most this many documents per request while filling an admin's page. */
export const USERS_SCAN_CAP = 500;
/** Users search: at most this many results, and refused above this many users. */
export const SEARCH_RESULT_CAP = 50;
export const SEARCH_USER_CAP = 10_000;
export const SEARCH_MIN_LENGTH = 2;

export type LimitResult = { ok: true; limit: number } | { ok: false; error: string };

/** `?limit=`: missing → 25; a whole number 1–100 → itself; anything else is refused. */
export function parseLimit(raw: string | null): LimitResult {
  if (raw === null || raw === "") return { ok: true, limit: DEFAULT_LIMIT };
  if (!/^\d+$/.test(raw)) return { ok: false, error: "limit must be a whole number from 1 to 100." };
  const n = Number(raw);
  if (n < 1) return { ok: false, error: "limit must be a whole number from 1 to 100." };
  return { ok: true, limit: Math.min(n, MAX_LIMIT) };
}

/**
 * A cursor that could be a Firestore document id: 1–1,500 characters, no
 * slash, not "." or "..", and not the reserved `__…__` form. Whether the
 * document exists is checked by the route.
 */
export function isWellFormedCursor(raw: string): boolean {
  if (raw.length === 0 || raw.length > 1500) return false;
  if (raw.includes("/") || raw === "." || raw === "..") return false;
  if (/^__.*__$/.test(raw)) return false;
  return true;
}

/** Roles as stored, defensively. */
function rolesOf(roles: unknown): string[] {
  return Array.isArray(roles) ? roles.filter((r): r is string => typeof r === "string") : [];
}

/** An admin manages client accounts only: clients who are not also admins or superadmins. */
export function isInAdminScope(roles: unknown): boolean {
  const r = rolesOf(roles);
  return r.includes("client") && !r.includes("admin") && !r.includes("superadmin");
}

/** The search text, trimmed; null when it is too short to search. */
export function searchQuery(raw: string | null): string | null {
  const q = (raw ?? "").trim();
  return q.length >= SEARCH_MIN_LENGTH ? q : null;
}

/**
 * Whether a user matches a search: a case-insensitive substring of their name
 * or email, or their uid exactly.
 */
export function matchesUserSearch(user: { uid: string; name?: unknown; email?: unknown }, q: string): boolean {
  if (user.uid === q) return true;
  const needle = q.toLowerCase();
  const name = typeof user.name === "string" ? user.name.toLowerCase() : "";
  const email = typeof user.email === "string" ? user.email.toLowerCase() : "";
  return name.includes(needle) || email.includes(needle);
}

export const PAYOUT_STATUSES = ["requested", "approved", "completed", "rejected"] as const;
export type PayoutStatus = (typeof PAYOUT_STATUSES)[number];

/** `?status=` on the payouts list: missing or "all" → no filter; one of the four → it; anything else → invalid. */
export function parsePayoutStatus(raw: string | null): { ok: true; status: PayoutStatus | null } | { ok: false } {
  if (raw === null || raw === "" || raw === "all") return { ok: true, status: null };
  return (PAYOUT_STATUSES as readonly string[]).includes(raw) ? { ok: true, status: raw as PayoutStatus } : { ok: false };
}

/** "25 more loaded", for the Load-more live region. */
export function loadedMessage(count: number): string {
  if (count === 0) return "No more to load.";
  return `${count} more loaded`;
}

/** The line above search results. */
export function searchSummary(count: number, more: boolean, q: string): string {
  if (more) return `${count}+ results — refine your search`;
  if (count === 0) return `No users match '${q}'`;
  return `${count} ${count === 1 ? "result" : "results"} for '${q}'`;
}

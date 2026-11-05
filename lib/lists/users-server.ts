/**
 * M6.1 B6 — server helpers for the admin Users list and its search (plan
 * §5.1 R6, Rev 3; D5). Server-only.
 */

import { db } from "@/lib/firebase-admin";
import { isInAdminScope, matchesUserSearch, SEARCH_RESULT_CAP, SEARCH_USER_CAP } from "./pagination";

/**
 * The display names of `uids` in one batched read (D5: shown to admins too,
 * like the payouts `userName`). A missing user or name is simply absent.
 */
export async function namesOf(uids: string[]): Promise<Map<string, string>> {
  const names = new Map<string, string>();
  const distinct = [...new Set(uids)];
  if (distinct.length === 0) return names;
  const snaps = await db.getAll(...distinct.map((uid) => db.collection("users").doc(uid)));
  for (const snap of snaps) {
    const name = snap.exists ? snap.data()?.name : undefined;
    if (typeof name === "string" && name.length > 0) names.set(snap.id, name);
  }
  return names;
}

/** Too many users to scan for a search; nothing was scanned. */
export class SearchTooBroadError extends Error {
  readonly code = "SEARCH_TOO_BROAD";
  constructor(readonly users: number) {
    super(`There are ${users.toLocaleString("en-IN")} users, too many to search this way. Refine the search, or ask for indexed search (M7).`);
    this.name = "SearchTooBroadError";
  }
}

export interface UserSearchOptions {
  q: string;
  /** The caller is a superadmin (sees everyone) or an admin (client accounts only). */
  isSuperadmin: boolean;
  /** When non-superadmin admin + client, restricts matches to their own downline tree. */
  adminUid?: string | null;
  /** Only users holding this role. */
  role: string | null;
  /** Never return this uid (the sponsor picker excludes its target). */
  exclude: string | null;
}

/**
 * Searches **all** users on the server (never a loaded page): a
 * case-insensitive substring of the name or email, or the exact uid. The
 * collection is counted first; above 10,000 users the search is refused before
 * any document is read. Reads only the fields a result needs. At most 50
 * results, with `more` when there were more.
 */
export async function searchUsers(opts: UserSearchOptions) {
  const users = db.collection("users");
  const total = (await users.count().get()).data().count;
  if (total > SEARCH_USER_CAP) throw new SearchTooBroadError(total);

  const snap = await users.select("name", "email", "roles", "sponsorId", "status", "suspendedByRole", "createdAt").get();
  
  let downlineSet: Set<string> | null = null;
  if (opts.adminUid && !opts.isSuperadmin) {
    const { downline } = await import("@/lib/reports/client-server");
    const levels = await downline(opts.adminUid);
    downlineSet = new Set(levels.flat());
  }

  const matches: FirebaseFirestore.QueryDocumentSnapshot[] = [];
  let more = false;
  for (const doc of snap.docs) {
    const data = doc.data();
    if (opts.exclude && doc.id === opts.exclude) continue;
    if (!opts.isSuperadmin && !isInAdminScope(data.roles)) continue;
    if (downlineSet && !downlineSet.has(doc.id)) continue;
    if (opts.role && !(Array.isArray(data.roles) && data.roles.includes(opts.role))) continue;
    if (!matchesUserSearch({ uid: doc.id, name: data.name, email: data.email }, opts.q)) continue;
    if (matches.length === SEARCH_RESULT_CAP) {
      more = true;
      break;
    }
    matches.push(doc);
  }

  const sponsorIds = matches
    .map((doc) => doc.data().sponsorId)
    .filter((id): id is string => typeof id === "string" && id.length > 0);
  const names = await namesOf(sponsorIds);
  return {
    users: matches.map((doc) => {
      const d = doc.data();
      return {
        uid: doc.id,
        name: typeof d.name === "string" ? d.name : null,
        email: typeof d.email === "string" ? d.email : null,
        roles: Array.isArray(d.roles) ? d.roles : [],
        sponsorId: typeof d.sponsorId === "string" ? d.sponsorId : null,
        status: typeof d.status === "string" ? d.status : null,
        // v0.5.3 fix 5: for the Activate action, as the list rows; never `suspendedBy`.
        suspendedByRole: typeof d.suspendedByRole === "string" ? d.suspendedByRole : null,
        sponsorName: typeof d.sponsorId === "string" ? (names.get(d.sponsorId) ?? null) : null,
      };
    }),
    more,
  };
}

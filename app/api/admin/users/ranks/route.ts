import { NextResponse } from "next/server";
import { FieldPath } from "firebase-admin/firestore";
import { db } from "@/lib/firebase-admin";
import { loadCaller } from "@/lib/server-guards";
import { isInAdminScope, isWellFormedCursor } from "@/lib/lists/pagination";
import { CursorError, cursorSnapshot, invalidCursorResponse, limitOrResponse, pageOf } from "@/lib/lists/cursor-server";
import { namesOf } from "@/lib/lists/users-server";
import { NO_STORE, badRequest, errorResponse, forbidden } from "@/lib/ranks/http";
import { readMoneySettings } from "@/lib/money-settings-server";
import { storedSteps } from "@/lib/ranks/config";
import { NO_TEAM_STATS, teamStatsOf } from "@/lib/ranks/team-stats-server";

/** At most this many uids per `?uids=` request (a page of the Users list). */
const UIDS_MAX = 100;

/**
 * GET /api/admin/users/ranks?rankId=&cursor=&limit= — the Users list filtered
 * by rank (admin and superadmin; UX §2.5, plan A7 Rev 4).
 *
 * Queries `teamStats where rankId == {rankId}` (or `rankId == null` for
 * `none`) in document-id order — equality plus document id, so the automatic
 * index serves it — and joins each page to its `users` documents. Nothing is
 * written to user documents. The rows are the Users list's own row shape
 * (`{ ...user, uid, sponsorName }`) plus `activeMembers`, `rankId`, `rankName`.
 *
 * Two more read-only modes for the Users list (M6.3 D4), so the M6.1 list and
 * search routes stay unchanged:
 * - `?steps=1` → `{ steps: [{ id, name, minMembers }] }`, the filter's options
 *   (never the rewards);
 * - `?uids=a,b,c` (at most 100) → `{ stats: { [uid]: { activeMembers, rankId,
 *   rankName } } }`, the "Rank · team" column for the rows on screen. A plain
 *   admin gets only users in their scope (clients who are not admins).
 *
 * An admin sees client accounts only (`isInAdminScope`), applied to each page,
 * so a page can be short but is never wrong (the M6.1 rule). A `teamStats`
 * whose user no longer exists is skipped. The cursor is the last `teamStats`
 * id of the previous page.
 */
export async function GET(request: Request) {
  const caller = await loadCaller(request);
  if (!caller.ok) return caller.response;
  const roles = caller.profile.roles;
  const isSuperadmin = roles.includes("superadmin");
  if (!isSuperadmin && !roles.includes("admin")) return forbidden("Admin");

  const url = new URL(request.url);
  // M6.3 D4: `?steps=1` lists the rank steps for the filter (admins can't read
  // `ranks-config`): ids, names and team sizes only, never the rewards.
  if (url.searchParams.get("steps") === "1" && !url.searchParams.has("rankId")) {
    try {
      const steps = storedSteps(await readMoneySettings("ranks")).map((s) => ({ id: s.id, name: s.name, minMembers: s.minMembers }));
      return NextResponse.json({ steps }, { headers: NO_STORE });
    } catch (error: unknown) {
      return errorResponse(error, "GET /api/admin/users/ranks?steps=1");
    }
  }
  const uidsParam = url.searchParams.get("uids");
  if (uidsParam !== null && !url.searchParams.has("rankId")) {
    const uids = [...new Set(uidsParam.split(",").filter((u) => u.length > 0))];
    if (uids.length > UIDS_MAX || !uids.every(isWellFormedCursor)) {
      return badRequest("INVALID_UIDS", `uids must be 1 to ${UIDS_MAX} user ids, comma-separated.`);
    }
    try {
      const [users, stats] = await Promise.all([
        uids.length > 0 ? db.getAll(...uids.map((u) => db.collection("users").doc(u))) : Promise.resolve([]),
        teamStatsOf(uids),
      ]);
      const visible = users.filter((s) => s.exists && (isSuperadmin || isInAdminScope(s.data()?.roles))).map((s) => s.id);
      return NextResponse.json(
        { stats: Object.fromEntries(visible.map((uid) => [uid, stats.get(uid) ?? NO_TEAM_STATS])) },
        { headers: NO_STORE }
      );
    } catch (error: unknown) {
      return errorResponse(error, "GET /api/admin/users/ranks?uids=");
    }
  }
  const rankId = url.searchParams.get("rankId");
  if (rankId === null || rankId === "" || !isWellFormedCursor(rankId)) {
    return badRequest("INVALID_RANK", "rankId must be a rank step id, or none.");
  }
  const limited = limitOrResponse(url);
  if ("response" in limited) return limited.response;

  let after: Awaited<ReturnType<typeof cursorSnapshot>>;
  try {
    after = await cursorSnapshot("teamStats", url.searchParams.get("cursor"));
  } catch (error: unknown) {
    if (error instanceof CursorError) return invalidCursorResponse();
    return errorResponse(error, "GET /api/admin/users/ranks");
  }

  try {
    let query: FirebaseFirestore.Query = db
      .collection("teamStats")
      .where("rankId", "==", rankId === "none" ? null : rankId)
      .orderBy(FieldPath.documentId());
    if (after) query = query.startAfter(after.id);
    const { page, nextCursor } = pageOf((await query.limit(limited.limit + 1).get()).docs, limited.limit);

    const userSnaps = page.length > 0 ? await db.getAll(...page.map((d) => db.collection("users").doc(d.id))) : [];
    const kept = userSnaps
      .map((snap, i) => ({ snap, stats: page[i].data() }))
      .filter(({ snap }) => snap.exists && (isSuperadmin || isInAdminScope(snap.data()?.roles)));

    const names = await namesOf(
      kept.map(({ snap }) => snap.data()?.sponsorId).filter((id): id is string => typeof id === "string" && id.length > 0)
    );
    const users = kept.map(({ snap, stats }) => {
      const data = snap.data() ?? {};
      const row: Record<string, unknown> = {
        ...data,
        uid: snap.id,
        sponsorName: typeof data.sponsorId === "string" ? (names.get(data.sponsorId) ?? null) : null,
        activeMembers: typeof stats.activeMembers === "number" ? stats.activeMembers : 0,
        rankId: stats.rankId ?? null,
        rankName: stats.rankName ?? null,
      };
      // v0.5.3 fix 5: as GET /api/admin/users, `suspendedByRole` but never `suspendedBy`.
      delete row.suspendedBy;
      return row;
    });

    return NextResponse.json({ users, nextCursor }, { headers: NO_STORE });
  } catch (error: unknown) {
    return errorResponse(error, "GET /api/admin/users/ranks");
  }
}

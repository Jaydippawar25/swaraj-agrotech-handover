import { NextResponse } from "next/server";
import { db } from "@/lib/firebase-admin";
import { loadCaller } from "@/lib/server-guards";
import { CursorError, cursorSnapshot, invalidCursorResponse, limitOrResponse, pageOf } from "@/lib/lists/cursor-server";
import { NO_STORE, badRequest, errorResponse, forbidden, iso } from "@/lib/ranks/http";

/**
 * GET /api/admin/rank-rewards?status=&type=&cursor=&limit= — the rank reward
 * queue (superadmin; plan A6, UX §2.4), newest unlocked first, I-42 paging.
 *
 * - `status`: `pending | credited | handed_over | rejected`, or none / `all`.
 * - `type`: `wallet | gift`, with a status only. Index #24
 *   `rankRewards (status, unlockedAt DESC)` serves a status tab, index #25
 *   `rankRewards (status, snapshot.reward.type, unlockedAt DESC)` a status tab
 *   filtered by type, and the automatic single-field index the "All" tab. A
 *   type filter on "All" would need a third composite index, so it is refused:
 *   400 `TYPE_NEEDS_STATUS`.
 * - `counts: { all, pending, credited, handed_over, rejected }` from `count()`
 *   (equality filters only, so no composite index), within the type filter.
 * - Each row carries the member's `name`, `email` and `status` (a suspended
 *   member's money and gift actions are refused) and the decider's name.
 */

const REWARD_STATUSES = ["pending", "credited", "handed_over", "rejected"] as const;
const TYPES = ["wallet", "gift"] as const;

export async function GET(request: Request) {
  const caller = await loadCaller(request);
  if (!caller.ok) return caller.response;
  if (!caller.profile.roles.includes("superadmin")) return forbidden();

  const url = new URL(request.url);
  const rawStatus = url.searchParams.get("status");
  const status = rawStatus === null || rawStatus === "" || rawStatus === "all" ? null : rawStatus;
  if (status !== null && !(REWARD_STATUSES as readonly string[]).includes(status)) {
    return badRequest("INVALID_STATUS", "status must be pending, credited, handed_over, rejected or all.");
  }
  const rawType = url.searchParams.get("type");
  const type = rawType === null || rawType === "" || rawType === "all" ? null : rawType;
  if (type !== null && !(TYPES as readonly string[]).includes(type)) {
    return badRequest("INVALID_TYPE", "type must be wallet, gift or all.");
  }
  if (type !== null && status === null) {
    return badRequest("TYPE_NEEDS_STATUS", "Choose a status tab to filter by type.");
  }
  const limited = limitOrResponse(url);
  if ("response" in limited) return limited.response;

  let after: Awaited<ReturnType<typeof cursorSnapshot>>;
  try {
    after = await cursorSnapshot("rankRewards", url.searchParams.get("cursor"));
  } catch (error: unknown) {
    if (error instanceof CursorError) return invalidCursorResponse();
    return errorResponse(error, "GET /api/admin/rank-rewards");
  }

  try {
    const col = db.collection("rankRewards");
    const typed: FirebaseFirestore.Query = type ? col.where("snapshot.reward.type", "==", type) : col;
    let query: FirebaseFirestore.Query = status ? col.where("status", "==", status) : col;
    if (type) query = query.where("snapshot.reward.type", "==", type);
    query = query.orderBy("unlockedAt", "desc");
    if (after) query = query.startAfter(after);

    const [snap, allCount, ...statusCounts] = await Promise.all([
      query.limit(limited.limit + 1).get(),
      typed.count().get(),
      ...REWARD_STATUSES.map((s) => typed.where("status", "==", s).count().get()),
    ]);
    const counts = {
      all: allCount.data().count,
      ...Object.fromEntries(REWARD_STATUSES.map((s, i) => [s, statusCounts[i].data().count])),
    };

    const { page, nextCursor } = pageOf(snap.docs, limited.limit);
    const uids = new Set<string>();
    for (const d of page) {
      const data = d.data();
      if (typeof data.uid === "string") uids.add(data.uid);
      if (typeof data.decidedBy === "string") uids.add(data.decidedBy);
    }
    const users = new Map<string, FirebaseFirestore.DocumentData>();
    if (uids.size > 0) {
      const snaps = await db.getAll(...[...uids].map((u) => db.collection("users").doc(u)));
      for (const s of snaps) if (s.exists) users.set(s.id, s.data() ?? {});
    }

    const rewards = page.map((d) => {
      const data = d.data();
      const member = users.get(data.uid);
      const decider = typeof data.decidedBy === "string" ? users.get(data.decidedBy) : undefined;
      return {
        id: d.id,
        uid: data.uid,
        stepId: data.stepId,
        snapshot: data.snapshot,
        status: data.status,
        unlockedAt: iso(data.unlockedAt),
        decidedAt: iso(data.decidedAt),
        decidedBy: data.decidedBy ?? null,
        decidedByName: typeof decider?.name === "string" ? decider.name : null,
        ...(typeof data.reason === "string" ? { reason: data.reason } : {}),
        ...(typeof data.note === "string" ? { note: data.note } : {}),
        member: {
          name: typeof member?.name === "string" ? member.name : null,
          email: typeof member?.email === "string" ? member.email : null,
          status: typeof member?.status === "string" ? member.status : null,
        },
      };
    });

    return NextResponse.json({ rewards, nextCursor, counts }, { headers: NO_STORE });
  } catch (error: unknown) {
    return errorResponse(error, "GET /api/admin/rank-rewards");
  }
}

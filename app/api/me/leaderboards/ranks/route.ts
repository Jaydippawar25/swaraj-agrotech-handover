import { NextResponse } from "next/server";
import { db } from "@/lib/firebase-admin";
import { loadCaller } from "@/lib/server-guards";
import { readMoneySettings } from "@/lib/money-settings-server";
import { nextStep, rankFor, storedSteps } from "@/lib/ranks/config";
import { readRefreshState } from "@/lib/ranks/refresh-server";
import { readPoolSettings } from "@/lib/admin-pool/special-admins-server";
import { fyOf } from "@/lib/fy";
import { parseBoardId, parsePage } from "@/lib/ranks/leaderboard";
import { canSeeSpecialBoards, ownPlace, readBoardPage } from "@/lib/ranks/leaderboard-server";
import { NO_STORE, badRequest, errorResponse } from "@/lib/ranks/http";

/**
 * GET /api/me/leaderboards/ranks?rankId=&page= — a client rank board (M6.4 E5,
 * plan §2.5, UX §2.7; an active client, Q7).
 *
 * - The board is every listed client holding `rankId` (the caller's own rank
 *   when absent, else the first rank), by active members, 25 a page (`page`
 *   1–40). Rows are `{ position, name, activeMembers, you }` only (SI-33):
 *   competition positions (Q8), the board name (Q12), never an id.
 * - `me`: the caller's own `{ rankId, rankName, position, ahead, activeMembers,
 *   next: { name, toGo } | null }`; with no rank, `rankId: null` and the first
 *   step as `next`.
 * - `ranks` lists the boards (each rank's id and name) for the chips;
 *   `specialBoards` says whether the caller may open the Special admin boards.
 * - Read-only. The figures are the last refresh's (`computedAt`, Q11).
 */
export async function GET(request: Request) {
  const caller = await loadCaller(request);
  if (!caller.ok) return caller.response;
  if (!caller.profile.roles.includes("client")) {
    return NextResponse.json({ error: "Leaderboards are for client accounts.", code: "FORBIDDEN" }, { status: 403, headers: NO_STORE });
  }

  const url = new URL(request.url);
  const requested = parseBoardId(url.searchParams.get("rankId"));
  const page = parsePage(url.searchParams.get("page"));
  if (requested === null) return badRequest("INVALID_RANK", "Choose a rank.");
  if (page === null) return badRequest("INVALID_PAGE", "The page must be a whole number from 1 to 40.");

  try {
    const uid = caller.uid;
    const [settings, statsSnap, state, pool] = await Promise.all([
      readMoneySettings("ranks"),
      db.collection("teamStats").doc(uid).get(),
      readRefreshState(),
      readPoolSettings(),
    ]);
    const steps = storedSteps(settings);
    const mine = statsSnap.exists ? statsSnap.data() : undefined;
    const activeMembers = typeof mine?.activeMembers === "number" ? mine.activeMembers : 0;

    if (requested !== undefined && !steps.some((s) => s.id === requested)) {
      return badRequest("UNKNOWN_RANK", "That rank doesn't exist.");
    }
    const place = await ownPlace("ranks", mine);
    const myRank = place ? steps.find((s) => s.id === place.boardId) ?? null : null;
    const boardId = requested ?? myRank?.id ?? rankFor(activeMembers, steps)?.id ?? steps[0]?.id ?? null;
    const board = boardId ? await readBoardPage("ranks", boardId, page, uid) : { rows: [], hasMore: false, truncated: false };
    const next = nextStep(activeMembers, steps);

    return NextResponse.json(
      {
        ranks: steps.map((s) => ({ id: s.id, name: s.name })),
        rankId: boardId,
        page,
        rows: board.rows.map((r) => ({ position: r.position, name: r.name, activeMembers: r.figure, you: r.you })),
        hasMore: board.hasMore,
        truncated: board.truncated,
        me: {
          rankId: myRank && place ? myRank.id : null,
          rankName: myRank && place ? myRank.name : null,
          position: myRank && place ? place.position : null,
          ahead: myRank && place ? place.ahead : null,
          activeMembers,
          next: next ? { name: next.name, toGo: next.minMembers - activeMembers } : null,
        },
        specialBoards: canSeeSpecialBoards(uid, caller.profile, mine, pool, fyOf(Date.now())),
        computedAt: state.lastRunAt?.toISOString() ?? null,
      },
      { headers: NO_STORE }
    );
  } catch (error: unknown) {
    return errorResponse(error, "GET /api/me/leaderboards/ranks");
  }
}

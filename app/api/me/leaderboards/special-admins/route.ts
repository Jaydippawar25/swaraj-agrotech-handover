import { NextResponse } from "next/server";
import { db } from "@/lib/firebase-admin";
import { loadCaller } from "@/lib/server-guards";
import { readRefreshState } from "@/lib/ranks/refresh-server";
import { readPoolSettings } from "@/lib/admin-pool/special-admins-server";
import { BAND_IDS, nextBand, type BandId } from "@/lib/admin-pool/config";
import { fyOf } from "@/lib/fy";
import { boardProgressPct, parseBoardId, parsePage } from "@/lib/ranks/leaderboard";
import { canSeeSpecialBoards, countBoard, ownPlace, readBoardPage } from "@/lib/ranks/leaderboard-server";
import { NO_STORE, badRequest, errorResponse } from "@/lib/ranks/http";

/**
 * GET /api/me/leaderboards/special-admins?bandId=&page= — a Special admin band
 * board (M6.4 E5, plan §2.5, UX §2.7; Special admins and the superadmin, Q7).
 *
 * - The board is every listed Special admin in `bandId` (the caller's own band
 *   when absent, else band 1), by this year's chain sales, 25 a page (`page`
 *   1–40). Rows are `{ position, name, progressPct, you }` only: the whole
 *   percentage of the way to the next band from ₹0 (Q9), `null` in the top
 *   band. **No rupees** in any row or in `me` (decision 10, SI-33).
 * - `me`: the caller's own `{ bandId, bandName, position, ahead, count,
 *   progressPct }`, all null for someone not on a board (the superadmin).
 * - `bands` lists the boards (id and name) for the chips; `band` and
 *   `nextBand` name the board shown and the band above it.
 * - Read-only. The figures are the last refresh's (`computedAt`, Q11).
 */
export async function GET(request: Request) {
  const caller = await loadCaller(request);
  if (!caller.ok) return caller.response;
  const roles = caller.profile.roles;
  if (!roles.includes("client") && !roles.includes("superadmin")) {
    return NextResponse.json({ error: "Special admin boards are for Special admins.", code: "FORBIDDEN" }, { status: 403, headers: NO_STORE });
  }

  const url = new URL(request.url);
  const requested = parseBoardId(url.searchParams.get("bandId"));
  const page = parsePage(url.searchParams.get("page"));
  if (requested === null || (requested !== undefined && !(BAND_IDS as readonly string[]).includes(requested))) {
    return badRequest("INVALID_BAND", "Choose a band.");
  }
  if (page === null) return badRequest("INVALID_PAGE", "The page must be a whole number from 1 to 40.");

  try {
    const uid = caller.uid;
    const [settings, statsSnap, state] = await Promise.all([
      readPoolSettings(),
      db.collection("teamStats").doc(uid).get(),
      readRefreshState(),
    ]);
    const mine = statsSnap.exists ? statsSnap.data() : undefined;
    if (!canSeeSpecialBoards(uid, caller.profile, mine, settings, fyOf(Date.now()))) {
      return NextResponse.json({ error: "Special admin boards are for Special admins.", code: "FORBIDDEN" }, { status: 403, headers: NO_STORE });
    }

    const bands = settings.bands;
    const place = await ownPlace("bands", mine);
    const myBand = place ? bands.find((b) => b.id === place.boardId) ?? null : null;
    const bandId = (requested as BandId | undefined) ?? myBand?.id ?? bands[0].id;
    const band = bands.find((b) => b.id === bandId) ?? bands[0];
    const above = nextBand(band, bands);
    const [board, count] = await Promise.all([
      readBoardPage("bands", band.id, page, uid),
      myBand ? countBoard("bands", myBand.id) : Promise.resolve(null),
    ]);

    return NextResponse.json(
      {
        bands: bands.map((b) => ({ id: b.id, name: b.name })),
        band: { id: band.id, name: band.name },
        nextBand: above ? { name: above.name } : null,
        page,
        rows: board.rows.map((r) => ({ position: r.position, name: r.name, progressPct: boardProgressPct(r.figure, band.id, bands), you: r.you })),
        hasMore: board.hasMore,
        truncated: board.truncated,
        me: {
          bandId: myBand && place ? myBand.id : null,
          bandName: myBand && place ? myBand.name : null,
          position: myBand && place ? place.position : null,
          ahead: myBand && place ? place.ahead : null,
          count,
          nextBandName: myBand ? (nextBand(myBand, bands)?.name ?? null) : null,
          progressPct: myBand && place ? boardProgressPct(place.figure, myBand.id, bands) : null,
        },
        computedAt: state.lastRunAt?.toISOString() ?? null,
      },
      { headers: NO_STORE }
    );
  } catch (error: unknown) {
    return errorResponse(error, "GET /api/me/leaderboards/special-admins");
  }
}

import { NextResponse } from "next/server";
import { loadCaller } from "@/lib/server-guards";
import { refreshRanks } from "@/lib/ranks/refresh-server";
import { NO_STORE, errorResponse, forbidden } from "@/lib/ranks/http";

/**
 * POST /api/admin/ranks/refresh — **Update now** (superadmin; plan A4, Q2a).
 *
 * Runs the rank refresh at once under its lease. 200 `{ users, changedStats,
 * newUnlocks, durationMs }`; 409 `REFRESH_RUNNING` when a run is already going;
 * 422 `TOO_MANY_USERS` above 20,000 users; 500 `SPONSOR_CYCLE` on corrupt
 * sponsor data. The refresh moves no money: unlocked money rewards wait in the
 * queue for approval. v0.5.3 fix 7 (SI-7): the caller is re-read as an active
 * superadmin inside the lease transaction, before the lease is taken.
 */
export async function POST(request: Request) {
  const caller = await loadCaller(request);
  if (!caller.ok) return caller.response;
  if (!caller.profile.roles.includes("superadmin")) return forbidden();

  try {
    const outcome = await refreshRanks({ caller: { uid: caller.uid, roles: ["superadmin"] } });
    if (outcome.running) {
      return NextResponse.json(
        { error: "An update is already running. Try again in a minute.", code: "REFRESH_RUNNING" },
        { status: 409, headers: NO_STORE }
      );
    }
    const { users, changedStats, newUnlocks, durationMs } = outcome;
    return NextResponse.json({ users, changedStats, newUnlocks, durationMs }, { headers: NO_STORE });
  } catch (error: unknown) {
    return errorResponse(error, "POST /api/admin/ranks/refresh");
  }
}

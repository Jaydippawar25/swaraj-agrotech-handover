import { NextResponse } from "next/server";
import { db } from "@/lib/firebase-admin";
import { loadCaller } from "@/lib/server-guards";
import { readMoneySettings } from "@/lib/money-settings-server";
import { nextStep, rankFor, storedSteps } from "@/lib/ranks/config";
import { isStale, readRefreshState, refreshRanks } from "@/lib/ranks/refresh-server";
import { ownSpecialAdminStatus } from "@/lib/admin-pool/special-admins-server";
import { NO_STORE, errorResponse, iso } from "@/lib/ranks/http";
import { countBoard, ownPlace } from "@/lib/ranks/leaderboard-server";

/**
 * GET /api/me/rank — the caller's own rank page data (an active client;
 * plan A7, UX §2.2). Reads only the verified token's uid; no uid parameter.
 *
 * - When the last refresh is over 6 hours old and none is running, the
 *   refresh runs first (Q2a). If it fails, the stored figures are returned
 *   with `refreshFailed: true` — the page still shows them.
 * - `{ activeMembers, directActiveMembers, chainActiveMembers, rank, next, steps, rewards, computedAt, specialAdmin, specialAdminStatus, specialAdminBoard, refreshFailed? }`:
 *   the split (M6.4 E5, decision 7): direct active members, those further
 *   down (`activeMembers − directActiveMembers`) and the total;
 *   `specialAdmin` is computed live (plan B2, D6) for the Special admin badge,
 *   from this financial year's chain sales in `teamStats` (M6.4 E4);
 *   `specialAdminStatus` is the caller's own band, chain sales in rupees and
 *   what is still needed for the next band (UX §2.10, plan §7.3 Q10), for the
 *   caller only; `specialAdminBoard` `{ position, count }` is their place on
 *   their band's leaderboard (M6.4 E5, UX §2.10), or null when not on one;
 *   `rank` and `next` follow the current steps; `rewards` are the caller's own
 *   `rankRewards`, newest first, each with its snapshot, status, and the
 *   reason when it was not approved (the superadmin's handover note stays
 *   internal). `computedAt` is the last completed refresh.
 * - `Cache-Control: private, no-store`.
 */
export async function GET(request: Request) {
  const caller = await loadCaller(request);
  if (!caller.ok) return caller.response;
  if (!caller.profile.roles.includes("client")) {
    return NextResponse.json({ error: "Ranks are for client accounts.", code: "FORBIDDEN" }, { status: 403, headers: NO_STORE });
  }
  const uid = caller.uid;

  try {
    let refreshFailed = false;
    let state = await readRefreshState();
    if (isStale(state)) {
      try {
        await refreshRanks();
      } catch (error: unknown) {
        console.error("GET /api/me/rank: the stale rank refresh failed; showing stored figures:", error);
        refreshFailed = true;
      }
      state = await readRefreshState();
    }

    const [statsSnap, settings, rewardsSnap, specialAdminStatus] = await Promise.all([
      db.collection("teamStats").doc(uid).get(),
      readMoneySettings("ranks"),
      db.collection("rankRewards").where("uid", "==", uid).get(),
      ownSpecialAdminStatus(uid, caller.profile),
    ]);

    let chainsCount = 0;
    try {
      const chainsSnap = await db.collection("chainCompletions").where("sponsorId", "==", uid).count().get();
      chainsCount = chainsSnap.data().count;
    } catch {
      chainsCount = 0;
    }

    const steps = storedSteps(settings);
    const stats = statsSnap.exists ? statsSnap.data() : undefined;
    const activeMembers = typeof stats?.activeMembers === "number" ? stats.activeMembers : 0;
    const chainSalesPaise = typeof stats?.chainSalesPaise === "number" ? stats.chainSalesPaise : 0;
    const completedChainsCount = typeof stats?.completedChainsCount === "number" ? stats.completedChainsCount : chainsCount;
    const direct = stats?.directActiveMembers;
    const directActiveMembers = Number.isSafeInteger(direct) && direct >= 0 ? Math.min(direct as number, activeMembers) : 0;
    // The position line shows only while the last refresh put them on the band they are in now.
    const place = specialAdminStatus.specialAdmin ? await ownPlace("bands", stats) : null;
    const board =
      place && specialAdminStatus.band?.id === place.boardId ? { position: place.position, count: await countBoard("bands", place.boardId) } : null;

    const memberStats = { activeMembers, chainSalesPaise, completedChainsCount };
    const rank = rankFor(memberStats, steps);
    const next = nextStep(memberStats, steps);

    const rewards = rewardsSnap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: d.id,
          stepId: data.stepId,
          snapshot: data.snapshot,
          status: data.status,
          unlockedAt: iso(data.unlockedAt),
          decidedAt: iso(data.decidedAt),
          ...(data.status === "rejected" && typeof data.reason === "string" ? { reason: data.reason } : {}),
          _sort: (data.unlockedAt as { toMillis?: () => number } | undefined)?.toMillis?.() ?? 0,
        };
      })
      .sort((a, b) => b._sort - a._sort || (a.id < b.id ? -1 : 1))
      .map(({ _sort, ...r }) => {
        void _sort;
        return r;
      });

    return NextResponse.json(
      {
        activeMembers,
        directActiveMembers,
        chainActiveMembers: activeMembers - directActiveMembers,
        chainSalesPaise,
        completedChainsCount,
        rank: rank ? { id: rank.id, name: rank.name, minMembers: rank.minMembers, minSalesPaise: rank.minSalesPaise, minChains: rank.minChains } : null,
        next: next ? { id: next.id, name: next.name, minMembers: next.minMembers, minSalesPaise: next.minSalesPaise, minChains: next.minChains, reward: next.reward, toGo: Math.max(0, next.minMembers - activeMembers) } : null,
        steps,
        rewards,
        computedAt: state.lastRunAt?.toISOString() ?? null,
        specialAdmin: specialAdminStatus.specialAdmin,
        specialAdminStatus,
        specialAdminBoard: board,
        ...(refreshFailed ? { refreshFailed: true } : {}),
      },
      { headers: NO_STORE }
    );
  } catch (error: unknown) {
    return errorResponse(error, "GET /api/me/rank");
  }
}

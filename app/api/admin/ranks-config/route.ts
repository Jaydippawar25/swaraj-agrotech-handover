import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { db } from "@/lib/firebase-admin";
import { loadCaller, requireActiveCallerInTxn } from "@/lib/server-guards";
import { readMoneySettings, writeMoneySettings } from "@/lib/money-settings-server";
import { describeStepChanges, newlyReachableSteps, storedSteps, validateSteps, type RankStep } from "@/lib/ranks/config";
import { readRefreshState } from "@/lib/ranks/refresh-server";
import { NO_STORE, badRequest, errorResponse, forbidden } from "@/lib/ranks/http";

/**
 * M6.3 A5 — the rank steps (superadmin), stored in the server-only
 * `moneySettings/ranks` and logged (SI-25).
 *
 * GET  → `{ steps, refresh: { running, lastRunAt, lastResult } }`.
 * POST `{ steps }` → validates (`validateSteps`: names 1–40, unique whole
 *        thresholds ≥ 1, whole-rupee money or a 1–200 gift, at most 20; a new
 *        step gets a server id, an edited one keeps its id, an unknown id is
 *        refused) and saves in one transaction that re-reads the caller first
 *        (SI-7). 400 `INVALID_STEPS` with `fieldErrors`.
 * POST `?dryRun=1` → saves nothing and returns `{ changes, newlyUnlockingByStep }`
 *        for the save-confirmation dialog (UX §2.3.3): per added or lowered
 *        step, how many clients' current counts reach it without an unlock.
 */

const newId = () => `s_${randomUUID().replace(/-/g, "").slice(0, 12)}`;

export async function GET(request: Request) {
  const caller = await loadCaller(request);
  if (!caller.ok) return caller.response;
  if (!caller.profile.roles.includes("superadmin")) return forbidden();
  try {
    const [settings, refresh] = await Promise.all([readMoneySettings("ranks"), readRefreshState()]);
    return NextResponse.json(
      {
        steps: storedSteps(settings),
        refresh: { running: refresh.running, lastRunAt: refresh.lastRunAt?.toISOString() ?? null, lastResult: refresh.lastResult },
      },
      { headers: NO_STORE }
    );
  } catch (error: unknown) {
    return errorResponse(error, "GET /api/admin/ranks-config");
  }
}

/** For one step that more members can now reach: clients counted at or above it, minus its existing unlocks. */
async function membersNewlyReaching(step: RankStep, isNewStep: boolean): Promise<number> {
  let query: FirebaseFirestore.Query = db.collection("teamStats").where("activeMembers", ">=", step.minMembers);
  if (step.minSalesPaise && step.minSalesPaise > 0) {
    query = query.where("chainSalesPaise", ">=", step.minSalesPaise);
  }
  const reaching = await query.select().get();
  if (isNewStep) return reaching.size;
  const unlocked = await db.collection("rankUnlocks").where("stepId", "==", step.id).select("uid").get();
  const done = new Set(unlocked.docs.map((d) => d.data().uid as string));
  return reaching.docs.filter((d) => !done.has(d.id)).length;
}

export async function POST(request: Request) {
  const caller = await loadCaller(request);
  if (!caller.ok) return caller.response;
  if (!caller.profile.roles.includes("superadmin")) return forbidden();

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return badRequest("INVALID_STEPS", "Send the steps as JSON.", { fieldErrors: {} });
  }
  const dryRun = new URL(request.url).searchParams.get("dryRun") === "1";

  try {
    const existing = storedSteps(await readMoneySettings("ranks"));
    const checked = validateSteps((body as { steps?: unknown } | null)?.steps, {
      existingIds: existing.map((s) => s.id),
      newId,
    });
    if (!checked.ok) return badRequest("INVALID_STEPS", checked.error, { fieldErrors: checked.fieldErrors });
    const changes = describeStepChanges(existing, checked.steps);

    if (dryRun) {
      const addedIds = new Set(changes.added.map((s) => s.id));
      const newlyUnlockingByStep = await Promise.all(
        newlyReachableSteps(changes).map(async (s) => ({
          stepId: s.id,
          name: s.name,
          members: await membersNewlyReaching(s, addedIds.has(s.id)),
        }))
      );
      return NextResponse.json({ changes, newlyUnlockingByStep }, { headers: NO_STORE });
    }

    await db.runTransaction(async (t) => {
      // SI-7: first read in the transaction, before any write.
      await requireActiveCallerInTxn(t, caller.uid, { roles: ["superadmin"] });
      await writeMoneySettings(t, "ranks", { steps: checked.steps }, { byUid: caller.uid });
    });
    return NextResponse.json({ steps: checked.steps, changes }, { headers: NO_STORE });
  } catch (error: unknown) {
    return errorResponse(error, "POST /api/admin/ranks-config");
  }
}

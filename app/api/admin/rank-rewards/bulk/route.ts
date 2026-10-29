import { NextResponse } from "next/server";
import { loadCaller } from "@/lib/server-guards";
import { BULK_MAX, bulkRewards, parseBulkIds } from "@/lib/ranks/rewards-server";
import { NO_STORE, badRequest, errorResponse, forbidden } from "@/lib/ranks/http";

/**
 * POST /api/admin/rank-rewards/bulk — approve or hand over several rewards
 * (superadmin; plan A6, UX §2.4.3). Body `{ action: "approve" | "handover",
 * ids, note? }`, 1–100 distinct ids.
 *
 * Each id runs in its own transaction (caller re-read first, SI-7), so one
 * refusal never blocks the rest. 200 `{ results: [{ id, ok, code? }],
 * succeeded, failed }`; the codes are the single-action ones
 * (`MEMBER_SUSPENDED`, `NOT_PENDING`, `WRONG_TYPE`, …).
 */
export async function POST(request: Request) {
  const caller = await loadCaller(request);
  if (!caller.ok) return caller.response;
  if (!caller.profile.roles.includes("superadmin")) return forbidden();

  let body: Record<string, unknown>;
  try {
    const parsed = await request.json();
    body = parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
  } catch {
    return badRequest("INVALID_ACTION", "Send the request as JSON.");
  }
  if (body.action !== "approve" && body.action !== "handover") {
    return badRequest("INVALID_ACTION", "action must be approve or handover.");
  }
  const ids = parseBulkIds(body.ids);
  if (!ids) return badRequest("INVALID_IDS", `ids must be 1 to ${BULK_MAX} distinct reward ids.`);

  try {
    const results = await bulkRewards(body.action, ids, caller.uid, body.note);
    const succeeded = results.filter((r) => r.ok).length;
    return NextResponse.json({ results, succeeded, failed: results.length - succeeded }, { headers: NO_STORE });
  } catch (error: unknown) {
    return errorResponse(error, "POST /api/admin/rank-rewards/bulk");
  }
}

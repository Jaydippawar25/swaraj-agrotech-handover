import { NextResponse } from "next/server";
import { loadCaller } from "@/lib/server-guards";
import { approveReward, handOverReward, isRewardId, rejectReward } from "@/lib/ranks/rewards-server";
import { NO_STORE, badRequest, errorResponse, forbidden } from "@/lib/ranks/http";

/**
 * POST /api/admin/rank-rewards/[id] — act on one rank reward (superadmin;
 * plan A6). Body `{ action: "approve" | "handover" | "reject", note?, reason? }`.
 *
 * - approve: money only; credits the wallet exactly once (SI-23).
 * - handover: gift only; `note` optional, at most 200 characters.
 * - reject: `reason` 1–200 characters, which the member sees; allowed for a
 *   suspended member.
 *
 * Each runs in one transaction whose first read is the caller (SI-7).
 * Refusals: 404 `NOT_FOUND`, 409 `NOT_PENDING` (already handled), 400
 * `WRONG_TYPE`, 409 `MEMBER_SUSPENDED`, 400 `INVALID_NOTE` / `INVALID_REASON`.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const caller = await loadCaller(request);
  if (!caller.ok) return caller.response;
  if (!caller.profile.roles.includes("superadmin")) return forbidden();

  const { id } = await params;
  if (!isRewardId(id)) return badRequest("INVALID_ID", "A valid reward id is required.");

  let body: Record<string, unknown>;
  try {
    const parsed = await request.json();
    body = parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
  } catch {
    return badRequest("INVALID_ACTION", "Send the action as JSON.");
  }

  try {
    switch (body.action) {
      case "approve":
        return NextResponse.json({ ok: true, ...(await approveReward(id, caller.uid)) }, { headers: NO_STORE });
      case "handover":
        return NextResponse.json({ ok: true, ...(await handOverReward(id, caller.uid, body.note)) }, { headers: NO_STORE });
      case "reject":
        return NextResponse.json({ ok: true, ...(await rejectReward(id, caller.uid, body.reason)) }, { headers: NO_STORE });
      default:
        return badRequest("INVALID_ACTION", "action must be approve, handover or reject.");
    }
  } catch (error: unknown) {
    return errorResponse(error, "POST /api/admin/rank-rewards/[id]");
  }
}

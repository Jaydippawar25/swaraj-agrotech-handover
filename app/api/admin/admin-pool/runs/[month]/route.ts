import { NextResponse } from "next/server";
import { db } from "@/lib/firebase-admin";
import { loadCaller } from "@/lib/server-guards";
import { isMonthId } from "@/lib/admin-pool/config";
import { monthlyPoolRetired } from "@/lib/admin-pool/runs-server";
import { NO_STORE, badRequest, errorResponse, forbidden, iso } from "@/lib/ranks/http";

/**
 * `/api/admin/admin-pool/runs/[month]` — one past monthly run (superadmin;
 * plan B3, UX §2.6.1). `month` is `yyyy-mm` (IST).
 *
 * - GET → `{ run }` or 404 (read-only, kept).
 * - POST and DELETE → 410 `MONTHLY_POOL_RETIRED` (M6.4 E4, plan §2.4.5),
 *   after the superadmin check and the month check: nothing is read or
 *   written; the yearly pool is `/api/admin/admin-pool/years`.
 */

async function monthOr400(params: Promise<{ month: string }>) {
  const { month } = await params;
  return isMonthId(month) ? month : null;
}

export async function GET(request: Request, { params }: { params: Promise<{ month: string }> }) {
  const caller = await loadCaller(request);
  if (!caller.ok) return caller.response;
  if (!caller.profile.roles.includes("superadmin")) return forbidden();
  const month = await monthOr400(params);
  if (!month) return badRequest("INVALID_MONTH", "month must be yyyy-mm.");
  try {
    const snap = await db.collection("adminPoolRuns").doc(month).get();
    if (!snap.exists) return NextResponse.json({ error: "No run for this month.", code: "NOT_FOUND" }, { status: 404, headers: NO_STORE });
    const r = snap.data() ?? {};
    return NextResponse.json({ run: { ...r, month, createdAt: iso(r.createdAt), updatedAt: iso(r.updatedAt), approvedAt: iso(r.approvedAt) } }, { headers: NO_STORE });
  } catch (error: unknown) {
    return errorResponse(error, "GET /api/admin/admin-pool/runs/[month]");
  }
}

export async function POST(request: Request, { params }: { params: Promise<{ month: string }> }) {
  const caller = await loadCaller(request);
  if (!caller.ok) return caller.response;
  if (!caller.profile.roles.includes("superadmin")) return forbidden();
  if (!(await monthOr400(params))) return badRequest("INVALID_MONTH", "month must be yyyy-mm.");
  return monthlyPoolRetired();
}

export async function DELETE(request: Request, { params }: { params: Promise<{ month: string }> }) {
  const caller = await loadCaller(request);
  if (!caller.ok) return caller.response;
  if (!caller.profile.roles.includes("superadmin")) return forbidden();
  if (!(await monthOr400(params))) return badRequest("INVALID_MONTH", "month must be yyyy-mm.");
  return monthlyPoolRetired();
}

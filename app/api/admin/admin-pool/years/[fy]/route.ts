import { NextResponse } from "next/server";
import { db } from "@/lib/firebase-admin";
import { loadCaller } from "@/lib/server-guards";
import { isFyId } from "@/lib/fy";
import { rupeesToPaise } from "@/lib/admin-pool/config";
import { approveYear, closeYear, discardYear, previewYear, saveYearDraft } from "@/lib/admin-pool/years-server";
import { NO_STORE, badRequest, errorResponse, forbidden, iso } from "@/lib/ranks/http";

/**
 * `/api/admin/admin-pool/years/[fy]` — one financial year's pool (superadmin;
 * M6.4 E4, plan §2.4.4, UX §2.9). `fy` is `FY{yyyy}-{yy}` ("FY2025-26").
 *
 * - GET → `{ year }` or 404.
 * - POST `{ action: "save", netProfitRupees }`: the draft; a completed year
 *   only (400 `FY_NOT_COMPLETED`), not an approved or closed one (409), whole
 *   rupees up to ₹1,000 crore. Clears any preview.
 * - POST `{ action: "preview" }`: computes and stores the preview (400
 *   `NO_SPECIAL_ADMINS`, 400 `POOL_TOO_SMALL`, 409 `STALE_PREVIEW`, 422 over
 *   200 admins or 20,000 users).
 * - POST `{ action: "approve", version }`: pays the year in one transaction
 *   (409 `STALE_PREVIEW` when anything moved).
 * - POST `{ action: "close", reason }`: closes the year without paying (Q5);
 *   a reason of 1–200 characters; locked.
 * - DELETE: discards a draft (approved or closed → 409).
 * Every action re-reads the caller inside its transaction (SI-7).
 */

async function fyOr400(params: Promise<{ fy: string }>) {
  const { fy } = await params;
  return isFyId(fy) ? fy : null;
}

const INVALID_FY = "fy must be a financial year such as FY2025-26.";

export async function GET(request: Request, { params }: { params: Promise<{ fy: string }> }) {
  const caller = await loadCaller(request);
  if (!caller.ok) return caller.response;
  if (!caller.profile.roles.includes("superadmin")) return forbidden();
  const fy = await fyOr400(params);
  if (!fy) return badRequest("INVALID_FY", INVALID_FY);
  try {
    const snap = await db.collection("adminPoolYears").doc(fy).get();
    if (!snap.exists) return NextResponse.json({ error: "No pool for this year yet.", code: "NOT_FOUND" }, { status: 404, headers: NO_STORE });
    const r = snap.data() ?? {};
    return NextResponse.json(
      {
        year: {
          ...r,
          fy,
          createdAt: iso(r.createdAt),
          updatedAt: iso(r.updatedAt),
          approvedAt: iso(r.approvedAt),
          closedAt: iso(r.closedAt),
        },
      },
      { headers: NO_STORE }
    );
  } catch (error: unknown) {
    return errorResponse(error, "GET /api/admin/admin-pool/years/[fy]");
  }
}

export async function POST(request: Request, { params }: { params: Promise<{ fy: string }> }) {
  const caller = await loadCaller(request);
  if (!caller.ok) return caller.response;
  if (!caller.profile.roles.includes("superadmin")) return forbidden();
  const fy = await fyOr400(params);
  if (!fy) return badRequest("INVALID_FY", INVALID_FY);

  let body: Record<string, unknown>;
  try {
    const parsed = await request.json();
    body = parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
  } catch {
    return badRequest("INVALID_REQUEST", "Send the action as JSON.");
  }

  try {
    if (body.action === "save") {
      const profit = rupeesToPaise(String(body.netProfitRupees ?? ""));
      if (!profit.ok) return badRequest("INVALID_YEAR", "The year has errors.", { fieldErrors: { netProfit: profit.error } });
      return NextResponse.json({ year: await saveYearDraft(fy, profit.value, caller.uid) }, { headers: NO_STORE });
    }
    if (body.action === "preview") {
      return NextResponse.json({ year: await previewYear(fy, caller.uid) }, { headers: NO_STORE });
    }
    if (body.action === "approve") {
      if (typeof body.version !== "number" || !Number.isSafeInteger(body.version)) {
        return badRequest("INVALID_VERSION", "version must be the preview's version number.");
      }
      return NextResponse.json({ year: await approveYear(fy, body.version, caller.uid) }, { headers: NO_STORE });
    }
    if (body.action === "close") {
      if (typeof body.reason !== "string") return badRequest("INVALID_REASON", "Give a reason of 1 to 200 characters.");
      return NextResponse.json({ year: await closeYear(fy, body.reason, caller.uid) }, { headers: NO_STORE });
    }
    return badRequest("INVALID_REQUEST", "action must be save, preview, approve or close.");
  } catch (error: unknown) {
    return errorResponse(error, "POST /api/admin/admin-pool/years/[fy]");
  }
}

export async function DELETE(request: Request, { params }: { params: Promise<{ fy: string }> }) {
  const caller = await loadCaller(request);
  if (!caller.ok) return caller.response;
  if (!caller.profile.roles.includes("superadmin")) return forbidden();
  const fy = await fyOr400(params);
  if (!fy) return badRequest("INVALID_FY", INVALID_FY);
  try {
    return NextResponse.json(await discardYear(fy, caller.uid), { headers: NO_STORE });
  } catch (error: unknown) {
    return errorResponse(error, "DELETE /api/admin/admin-pool/years/[fy]");
  }
}

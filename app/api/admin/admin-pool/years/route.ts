import { NextResponse } from "next/server";
import { loadCaller } from "@/lib/server-guards";
import { namesOf } from "@/lib/lists/users-server";
import { fyOf } from "@/lib/fy";
import { listYears } from "@/lib/admin-pool/years-server";
import { NO_STORE, errorResponse, forbidden, iso } from "@/lib/ranks/http";

/**
 * GET /api/admin/admin-pool/years — the yearly pool's years (superadmin; M6.4
 * E4, UX §2.9).
 *
 * `{ currentFy, years }`: `years` is every completed financial year that has
 * any `sellerYearTotals`, newest first (plan §7.3, Q29), each with its
 * `adminPoolYears` record when there is one (`status` "draft", "approved" or
 * "closed", else null: not run yet) and the approver's or closer's name.
 */
export async function GET(request: Request) {
  const caller = await loadCaller(request);
  if (!caller.ok) return caller.response;
  if (!caller.profile.roles.includes("superadmin")) return forbidden();

  try {
    const now = Date.now();
    const list = await listYears(now);
    const who = await namesOf(
      list.flatMap(({ record }) => [record?.approvedBy, record?.closedBy]).filter((u): u is string => typeof u === "string")
    );
    const years = list.map(({ fy, record: r }) => ({
      fy,
      status: (r?.status as string | undefined) ?? null,
      netProfitPaise: r?.netProfitPaise ?? null,
      version: r?.version ?? null,
      preview: r?.preview ?? null,
      approved: r?.approved ?? null,
      approvedAt: iso(r?.approvedAt),
      approvedBy: r?.approvedBy ?? null,
      approvedByName: typeof r?.approvedBy === "string" ? (who.get(r.approvedBy) ?? null) : null,
      closedReason: r?.closedReason ?? null,
      closedAt: iso(r?.closedAt),
      closedBy: r?.closedBy ?? null,
      closedByName: typeof r?.closedBy === "string" ? (who.get(r.closedBy) ?? null) : null,
      updatedAt: iso(r?.updatedAt),
    }));
    return NextResponse.json({ currentFy: fyOf(now), years }, { headers: NO_STORE });
  } catch (error: unknown) {
    return errorResponse(error, "GET /api/admin/admin-pool/years");
  }
}

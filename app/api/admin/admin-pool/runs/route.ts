import { NextResponse } from "next/server";
import { db } from "@/lib/firebase-admin";
import { loadCaller } from "@/lib/server-guards";
import { namesOf } from "@/lib/lists/users-server";
import { completedMonths } from "@/lib/admin-pool/config";
import { NO_STORE, errorResponse, forbidden, iso } from "@/lib/ranks/http";

/**
 * GET /api/admin/admin-pool/runs — the monthly runs (superadmin; UX §2.6.1).
 *
 * `{ runs, completedMonths, latestUnpaid }`:
 * - `runs`: every `adminPoolRuns` document (at most one per month), newest
 *   month first, with the approver's name;
 * - `completedMonths`: the last 12 completed IST months, newest first (Q3a);
 * - `latestUnpaid`: the latest completed month when it has no approved run,
 *   else null (the page's "not run yet" heading and the overview item).
 */
export async function GET(request: Request) {
  const caller = await loadCaller(request);
  if (!caller.ok) return caller.response;
  if (!caller.profile.roles.includes("superadmin")) return forbidden();

  try {
    const snap = await db.collection("adminPoolRuns").get();
    const approvers = await namesOf(snap.docs.map((d) => d.data().approvedBy).filter((u): u is string => typeof u === "string"));
    const runs = snap.docs
      .map((d) => {
        const r = d.data();
        return {
          month: d.id,
          status: r.status,
          netProfitPaise: r.netProfitPaise,
          bp: r.bp,
          version: r.version,
          preview: r.preview ?? null,
          shares: r.shares ?? null,
          poolPaise: r.poolPaise ?? null,
          sharePaise: r.sharePaise ?? null,
          remainderPaise: r.remainderPaise ?? null,
          payTotalPaise: r.payTotalPaise ?? null,
          approvedAt: iso(r.approvedAt),
          approvedBy: r.approvedBy ?? null,
          approvedByName: typeof r.approvedBy === "string" ? (approvers.get(r.approvedBy) ?? null) : null,
          updatedAt: iso(r.updatedAt),
        };
      })
      .sort((a, b) => (a.month < b.month ? 1 : a.month > b.month ? -1 : 0));
    const months = completedMonths(Date.now(), 12);
    const latest = months[0];
    const latestUnpaid = runs.some((r) => r.month === latest && r.status === "approved") ? null : latest;
    return NextResponse.json({ runs, completedMonths: months, latestUnpaid }, { headers: NO_STORE });
  } catch (error: unknown) {
    return errorResponse(error, "GET /api/admin/admin-pool/runs");
  }
}

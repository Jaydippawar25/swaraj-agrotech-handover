import { NextResponse } from "next/server";
import { loadCaller } from "@/lib/server-guards";
import { defaultGranularity, isGranularity, validateRange } from "@/lib/reports/range";
import { ReportDataError } from "@/lib/reports/metrics";
import { isAdminSection, isSuperadminSection, ReportCapError, runSection } from "@/lib/reports/admin-server";

/**
 * M6.1 R2 — admin reports, one section per request (plan §5.1 R2, Rev 5; SI-14).
 *
 * GET /api/admin/reports?section=<name>&from=YYYY-MM-DD&to=YYYY-MM-DD&g=day|week|month
 *
 * The page requests its sections in parallel, and each succeeds or fails on its
 * own. Read-only: nothing here writes.
 *
 * Order of checks:
 *   1. an active admin or superadmin (`loadCaller`; a suspended caller is 403);
 *   2. a known `section` (400 INVALID_SECTION);
 *   3. a superadmin-only section (commissions, payouts, ranks) for an admin → 403;
 *   4. the range (400 with its code) and the granularity (400 INVALID_GRANULARITY).
 *
 * Failures are never zeros (I-30): a section over the document cap is 422
 * RANGE_TOO_LARGE with nothing read; a failed query is 500 (with
 * `needsIndex: true` when Firestore names an index); corrupt data is 500.
 */
export async function GET(request: Request) {
  const caller = await loadCaller(request);
  if (!caller.ok) return caller.response;

  const roles = caller.profile.roles;
  const isSuperadmin = roles.includes("superadmin");
  if (!isSuperadmin && !roles.includes("admin")) {
    return NextResponse.json({ error: "Forbidden. Admin or Superadmin role required.", code: "FORBIDDEN" }, { status: 403 });
  }

  const url = new URL(request.url);
  const section = url.searchParams.get("section");
  if (!isAdminSection(section)) {
    return NextResponse.json({ error: "Unknown report section.", code: "INVALID_SECTION" }, { status: 400 });
  }
  if (isSuperadminSection(section) && !isSuperadmin) {
    return NextResponse.json({ error: "Forbidden. Superadmin role required.", code: "FORBIDDEN" }, { status: 403 });
  }

  const checked = validateRange(url.searchParams.get("from"), url.searchParams.get("to"), Date.now());
  if (!checked.ok) {
    return NextResponse.json({ error: checked.error, code: checked.code }, { status: 400 });
  }
  const range = checked.range;

  const g = url.searchParams.get("g");
  if (g !== null && !isGranularity(g)) {
    return NextResponse.json({ error: "Granularity must be day, week or month.", code: "INVALID_GRANULARITY" }, { status: 400 });
  }
  const granularity = g ?? defaultGranularity(range.days);

  try {
    const data = await runSection(section, range, granularity);
    return NextResponse.json({
      section,
      range: { from: range.from, to: range.to, days: range.days },
      granularity,
      data,
    });
  } catch (error: unknown) {
    if (error instanceof ReportCapError) {
      return NextResponse.json(
        { error: error.message, code: error.code, collection: error.collection, count: error.count },
        { status: 422 }
      );
    }
    if (error instanceof ReportDataError) {
      console.error(`GET /api/admin/reports (${section}) data error:`, error);
      return NextResponse.json(
        { error: `The ${section} report could not be built: ${error.message}`, code: "REPORT_DATA_INVALID" },
        { status: 500 }
      );
    }
    // Never zeros: a failed query is an error the page shows as one (I-30).
    const message = error instanceof Error ? error.message : "Unknown error";
    const needsIndex = /index/i.test(message);
    console.error(`GET /api/admin/reports (${section}) failed:`, error);
    return NextResponse.json(
      {
        error: needsIndex
          ? `The ${section} report needs a Firestore index that is not ready yet. ${message}`
          : `The ${section} report could not be built: ${message}`,
        code: needsIndex ? "INDEX_REQUIRED" : "QUERY_FAILED",
        ...(needsIndex ? { needsIndex: true } : {}),
      },
      { status: 500 }
    );
  }
}

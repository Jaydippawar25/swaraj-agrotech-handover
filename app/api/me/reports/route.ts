import { NextResponse } from "next/server";
import { loadCaller } from "@/lib/server-guards";
import { defaultGranularity, isGranularity, validateRange } from "@/lib/reports/range";
import { ReportDataError } from "@/lib/reports/metrics";
import { ReportCapError } from "@/lib/reports/admin-server";
import { isClientSection, runClientSection, TeamTooLargeError } from "@/lib/reports/client-server";

/**
 * M6.1 R4 — the caller's own report, one section per request (plan §5.1 R4;
 * SI-14).
 *
 * GET /api/me/reports?section=<name>&from=YYYY-MM-DD&to=YYYY-MM-DD&g=day|week|month
 *
 * **Caller only.** The uid is the verified token's; a `uid` (or any other)
 * query parameter is never read. Read-only: nothing here writes.
 *
 * Checks, in order: an active caller holding the `client` role (`loadCaller`;
 * anyone else 403), a known `section` (400 INVALID_SECTION), the range (400
 * with its code), the granularity (400 INVALID_GRANULARITY).
 *
 * Failures are never zeros (I-30): over the document cap 422 RANGE_TOO_LARGE;
 * a downline over 5,000 members 422 TEAM_TOO_LARGE; a failed query 500 (with
 * `needsIndex: true` when Firestore names an index); corrupt data 500.
 */
export async function GET(request: Request) {
  const caller = await loadCaller(request);
  if (!caller.ok) return caller.response;

  if (!caller.profile.roles.includes("client")) {
    return NextResponse.json({ error: "Forbidden. Client role required.", code: "FORBIDDEN" }, { status: 403 });
  }

  const url = new URL(request.url);
  const section = url.searchParams.get("section");
  if (!isClientSection(section)) {
    return NextResponse.json({ error: "Unknown report section.", code: "INVALID_SECTION" }, { status: 400 });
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
    // SI-14: always the token's uid.
    const data = await runClientSection(section, caller.uid, range, granularity);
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
    if (error instanceof TeamTooLargeError) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: 422 });
    }
    if (error instanceof ReportDataError) {
      console.error(`GET /api/me/reports (${section}) data error:`, error);
      return NextResponse.json(
        { error: `The ${section} report could not be built: ${error.message}`, code: "REPORT_DATA_INVALID" },
        { status: 500 }
      );
    }
    const message = error instanceof Error ? error.message : "Unknown error";
    const needsIndex = /index/i.test(message);
    console.error(`GET /api/me/reports (${section}) failed:`, error);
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

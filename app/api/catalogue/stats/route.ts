import { NextResponse } from "next/server";
import { loadCaller } from "@/lib/server-guards";
import { ReportCapError } from "@/lib/reports/admin-server";
import { ReportDataError } from "@/lib/reports/metrics";
import { getCatalogueStats } from "@/lib/catalogue/stats-server";

/**
 * M6.2 CR-2 — catalogue recommendations data (plan §2; SI-20).
 *
 * GET /api/catalogue/stats → `{ computedAt, products: { [productId]: { unitsSold30d, repeatBuyers90d } } }`
 *
 * An active client only (`loadCaller`, then the client role; others 403).
 * Counts per product id, never a buyer or seller id or name. Read-only for the
 * caller; the server refreshes its own 6-hour cache.
 *
 * Failures are never zeros (I-30): over the document cap 422 RANGE_TOO_LARGE
 * (as M6.1); corrupt data or a failed query 500 (with `needsIndex` when
 * Firestore names an index). Responses are `private, no-store`.
 */

const NO_STORE = { "Cache-Control": "private, no-store" };

export async function GET(request: Request) {
  const caller = await loadCaller(request);
  if (!caller.ok) return caller.response;
  if (!caller.profile.roles.includes("client")) {
    return NextResponse.json({ error: "Forbidden. Client role required.", code: "FORBIDDEN" }, { status: 403, headers: NO_STORE });
  }

  try {
    const { computedAt, products } = await getCatalogueStats();
    return NextResponse.json({ computedAt, products }, { headers: NO_STORE });
  } catch (error: unknown) {
    if (error instanceof ReportCapError) {
      return NextResponse.json(
        { error: error.message, code: error.code, collection: error.collection, count: error.count },
        { status: 422, headers: NO_STORE }
      );
    }
    if (error instanceof ReportDataError) {
      console.error("GET /api/catalogue/stats data error:", error);
      return NextResponse.json(
        { error: `The catalogue statistics could not be built: ${error.message}`, code: "REPORT_DATA_INVALID" },
        { status: 500, headers: NO_STORE }
      );
    }
    const message = error instanceof Error ? error.message : "Unknown error";
    const needsIndex = /index/i.test(message);
    console.error("GET /api/catalogue/stats failed:", error);
    return NextResponse.json(
      {
        error: `The catalogue statistics could not be built: ${message}`,
        code: needsIndex ? "INDEX_REQUIRED" : "QUERY_FAILED",
        ...(needsIndex ? { needsIndex: true } : {}),
      },
      { status: 500, headers: NO_STORE }
    );
  }
}

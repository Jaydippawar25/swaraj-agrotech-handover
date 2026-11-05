import { NextResponse } from "next/server";
import { loadCaller } from "@/lib/server-guards";
import { searchQuery, SEARCH_MIN_LENGTH } from "@/lib/lists/pagination";
import { searchUsers, SearchTooBroadError } from "@/lib/lists/users-server";

const ROLES = ["client", "admin", "superadmin"];

/**
 * GET /api/admin/users/search?q=&role=&exclude= — find users anywhere in the
 * collection (M6.1 B6, plan §5.1 R6, Rev 3). "Search the current page only" is
 * not acceptable, so this matches **all** users on the server.
 *
 * - Admin or superadmin (`loadCaller`), with the browse scope: an admin finds
 *   client accounts only.
 * - `q` (trimmed) must be at least 2 characters → else 400 INVALID_QUERY. It
 *   matches a case-insensitive substring of the name or email, or a uid exactly.
 * - `role` (optional: client, admin, superadmin) keeps users holding it; any
 *   other value → 400 INVALID_ROLE. `exclude` (optional) is never returned —
 *   the sponsor picker passes `role=client&exclude=<target>`; the server's
 *   `assertSponsorAssignable` stays the authority on every save.
 * - At most 50 results, plus `more: true` when there were more.
 * - Above 10,000 users → 422 SEARCH_TOO_BROAD, with nothing scanned.
 */
export async function GET(request: Request) {
  try {
    const caller = await loadCaller(request);
    if (!caller.ok) return caller.response;

    const roles = caller.profile.roles;
    const isSuperadmin = roles.includes("superadmin");
    if (!isSuperadmin && !roles.includes("admin")) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const url = new URL(request.url);
    const q = searchQuery(url.searchParams.get("q"));
    if (q === null) {
      return NextResponse.json(
        { error: `Type at least ${SEARCH_MIN_LENGTH} characters to search.`, code: "INVALID_QUERY" },
        { status: 400 }
      );
    }
    const role = url.searchParams.get("role");
    if (role !== null && role !== "" && !ROLES.includes(role)) {
      return NextResponse.json({ error: "role must be client, admin or superadmin.", code: "INVALID_ROLE" }, { status: 400 });
    }
    const exclude = url.searchParams.get("exclude");
    const isRestrictedAdmin = !isSuperadmin && roles.includes("client");

    const result = await searchUsers({
      q,
      isSuperadmin,
      adminUid: isRestrictedAdmin ? caller.uid : null,
      role: role || null,
      exclude: exclude || null,
    });
    return NextResponse.json(result);
  } catch (error: unknown) {
    if (error instanceof SearchTooBroadError) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: 422 });
    }
    console.error("GET /api/admin/users/search error:", error);
    const message = error instanceof Error ? error.message : "Unknown error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

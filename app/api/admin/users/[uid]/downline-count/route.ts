import { NextResponse } from "next/server";
import { db } from "@/lib/firebase-admin";
import { loadCaller } from "@/lib/server-guards";
import { isWellFormedCursor } from "@/lib/lists/pagination";

/**
 * GET /api/admin/users/[uid]/downline-count — how many users this user
 * sponsors directly (M6.1 B6, plan §5.1 R6, Rev 3).
 *
 * Superadmin only: the roles dialog that shows the warning is superadmin-only.
 * A `count()` of `users where sponsorId == uid`, so it is correct even when the
 * downline is not on the loaded page. Read-only. The PATCH route's own
 * downline guard (`users/[uid]/route.ts:141`) is unchanged and still decides.
 */
export async function GET(request: Request, { params }: { params: Promise<{ uid: string }> }) {
  try {
    const caller = await loadCaller(request);
    if (!caller.ok) return caller.response;
    if (!caller.profile.roles.includes("superadmin")) {
      return NextResponse.json({ error: "Forbidden. Superadmin role required.", code: "FORBIDDEN" }, { status: 403 });
    }

    const { uid } = await params;
    if (typeof uid !== "string" || !isWellFormedCursor(uid)) {
      return NextResponse.json({ error: "A valid user id is required.", code: "INVALID_UID" }, { status: 400 });
    }

    const snap = await db.collection("users").where("sponsorId", "==", uid).count().get();
    return NextResponse.json({ uid, count: snap.data().count });
  } catch (error: unknown) {
    console.error("GET /api/admin/users/[uid]/downline-count error:", error);
    const message = error instanceof Error ? error.message : "Unknown error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

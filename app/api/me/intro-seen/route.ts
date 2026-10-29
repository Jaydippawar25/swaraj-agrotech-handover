import { NextResponse } from "next/server";
import { db, FieldValue } from "@/lib/firebase-admin";
import { callerErrorResponse, loadCaller, requireActiveCallerInTxn } from "@/lib/server-guards";

/**
 * M6.2 CR-3 — record that the caller has seen the intro (plan §2: Skip, Escape
 * or finishing).
 *
 * POST, no body → 204. Creates `introSeen/{uid}` `{ seenAt }` (Admin SDK
 * `create`, in a transaction that first re-reads the caller as an active client,
 * SI-7). If it already exists nothing is written, so a repeat or a retry is
 * harmless and `seenAt` keeps its first value. Writes nothing else — in
 * particular no user document. `introSeen` is server-only (the rules' catch-all
 * denies clients).
 */
export async function POST(request: Request) {
  const caller = await loadCaller(request);
  if (!caller.ok) return caller.response;
  if (!caller.profile.roles.includes("client")) {
    return NextResponse.json({ error: "Forbidden. Client role required.", code: "FORBIDDEN" }, { status: 403 });
  }

  const ref = db.collection("introSeen").doc(caller.uid);
  try {
    await db.runTransaction(async (t) => {
      await requireActiveCallerInTxn(t, caller.uid, { roles: ["client"] });
      const seen = await t.get(ref);
      if (!seen.exists) t.create(ref, { seenAt: FieldValue.serverTimestamp() });
    });
    return new Response(null, { status: 204 });
  } catch (error: unknown) {
    const mapped = callerErrorResponse(error);
    if (mapped) return mapped;
    console.error("POST /api/me/intro-seen failed:", error);
    const message = error instanceof Error ? error.message : "Unknown error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

import { NextResponse } from "next/server";
import { db, FieldValue } from "@/lib/firebase-admin";
import { callerErrorResponse, loadCaller, requireActiveCallerInTxn } from "@/lib/server-guards";
import { validateIntroContent } from "@/lib/intro/content";

/**
 * M6.2 CR-3 — the intro's content, for the superadmin editor (plan §2A, Rev 6).
 *
 * GET  → `{ content }`: the stored `settings/intro` (enabled, title, body, video,
 *        buttonLabel, updatedAt as ISO) when it is valid, otherwise `null` — so a
 *        document in the old slide shape makes the editor start from its
 *        defaults (plan §2A; it is logged).
 * POST → validates (`validateIntroContent`: title 1–80, body 0–600, button label
 *        1–24, a video link https ≤ 2048 and not a YouTube/Vimeo page, a cover
 *        image empty or https ≤ 2048) and writes `{ enabled, title, body, video,
 *        buttonLabel, updatedAt }` — no editor uid (plan Rev 4: every signed-in
 *        user can read `settings/*`). Invalid → 400 with `fieldErrors`. The
 *        caller is re-read first inside the write's transaction (SI-7).
 *
 * Superadmin only; a suspended superadmin is refused (`loadCaller`).
 */

const NO_STORE = { "Cache-Control": "private, no-store" };

function forbidden() {
  return NextResponse.json({ error: "Unauthorized. Superadmin only.", code: "FORBIDDEN" }, { status: 403, headers: NO_STORE });
}

export async function GET(request: Request) {
  const caller = await loadCaller(request);
  if (!caller.ok) return caller.response;
  if (!caller.profile.roles.includes("superadmin")) return forbidden();

  try {
    const snap = await db.collection("settings").doc("intro").get();
    if (!snap.exists) return NextResponse.json({ content: null }, { headers: NO_STORE });
    const data = snap.data() ?? {};
    const checked = validateIntroContent(data);
    if (!checked.ok) {
      console.error("GET /api/admin/intro: settings/intro is invalid (e.g. the old slide shape); the editor starts from defaults:", checked.fieldErrors);
      return NextResponse.json({ content: null }, { headers: NO_STORE });
    }
    const updatedAt = (data.updatedAt as { toDate?: () => Date } | undefined)?.toDate?.();
    return NextResponse.json(
      { content: { ...checked.value, updatedAt: updatedAt ? updatedAt.toISOString() : null } },
      { headers: NO_STORE }
    );
  } catch (error: unknown) {
    console.error("GET /api/admin/intro failed:", error);
    const message = error instanceof Error ? error.message : "Unknown error";
    return NextResponse.json({ error: message }, { status: 500, headers: NO_STORE });
  }
}

export async function POST(request: Request) {
  const caller = await loadCaller(request);
  if (!caller.ok) return caller.response;
  if (!caller.profile.roles.includes("superadmin")) return forbidden();

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Send the intro as JSON.", code: "INVALID_INTRO", fieldErrors: {} }, { status: 400, headers: NO_STORE });
  }

  const checked = validateIntroContent(body);
  if (!checked.ok) {
    return NextResponse.json(
      { error: "The intro has errors.", code: "INVALID_INTRO", fieldErrors: checked.fieldErrors },
      { status: 400, headers: NO_STORE }
    );
  }
  const { enabled, title, body: text, video, buttonLabel } = checked.value;

  try {
    await db.runTransaction(async (t) => {
      // SI-7: first read in the transaction, before any write.
      await requireActiveCallerInTxn(t, caller.uid, { roles: ["superadmin"] });
      t.set(db.collection("settings").doc("intro"), {
        enabled,
        title,
        body: text,
        video,
        buttonLabel,
        updatedAt: FieldValue.serverTimestamp(),
      });
    });
    return NextResponse.json({ content: checked.value }, { headers: NO_STORE });
  } catch (error: unknown) {
    const mapped = callerErrorResponse(error);
    if (mapped) return mapped;
    console.error("POST /api/admin/intro failed:", error);
    const message = error instanceof Error ? error.message : "Unknown error";
    return NextResponse.json({ error: message }, { status: 500, headers: NO_STORE });
  }
}

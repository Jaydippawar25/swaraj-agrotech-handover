import { NextResponse } from "next/server";
import { db } from "@/lib/firebase-admin";
import { loadCaller } from "@/lib/server-guards";
import { validateIntroContent } from "@/lib/intro/content";

/**
 * M6.2 CR-3 — whether the caller should see the intro now (plan §2, Q6: once per
 * member, ever; owner decision 2026-10-12: existing members too, no `createdAt`
 * condition).
 *
 * GET → `{ show, content }`. `show` is true only when `settings/intro` exists,
 * is valid and enabled, the caller holds the client role, and `introSeen/{uid}`
 * does not exist. `content` (`{ title, body, video, buttonLabel }`, plan §2A) is
 * null whenever `show` is false. A stored intro that fails validation (including
 * the old slide shape) is logged and not shown. The server decides, so the page
 * makes one call. Private, no-store.
 *
 * An active caller only (`loadCaller`: 401 / 403 suspended or no profile).
 */

const NO_STORE = { "Cache-Control": "private, no-store" };
const HIDDEN = { show: false, content: null };

export async function GET(request: Request) {
  try {
    const caller = await loadCaller(request);
    if (!caller.ok) {
      if (caller.response.status === 500) {
        return NextResponse.json(HIDDEN, { headers: NO_STORE });
      }
      return caller.response;
    }
    if (!caller.profile.roles.includes("client")) return NextResponse.json(HIDDEN, { headers: NO_STORE });

    const [introSnap, seenSnap] = await Promise.all([
      db.collection("settings").doc("intro").get(),
      db.collection("introSeen").doc(caller.uid).get(),
    ]);
    if (!introSnap.exists || seenSnap.exists) return NextResponse.json(HIDDEN, { headers: NO_STORE });

    const checked = validateIntroContent(introSnap.data());
    if (!checked.ok) {
      console.error("GET /api/me/intro: settings/intro is invalid, not shown:", checked.fieldErrors);
      return NextResponse.json(HIDDEN, { headers: NO_STORE });
    }
    if (!checked.value.enabled) return NextResponse.json(HIDDEN, { headers: NO_STORE });

    const { title, body, video, buttonLabel } = checked.value;
    return NextResponse.json({ show: true, content: { title, body, video, buttonLabel } }, { headers: NO_STORE });
  } catch (error: unknown) {
    console.error("GET /api/me/intro failed:", error);
    return NextResponse.json(HIDDEN, { headers: NO_STORE });
  }
}

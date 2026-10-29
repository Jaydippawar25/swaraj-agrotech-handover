import { NextResponse } from "next/server";
import { db } from "@/lib/firebase-admin";
import { loadCaller } from "@/lib/server-guards";
import { isWellFormedCursor } from "@/lib/lists/pagination";
import { invalidCursorResponse, limitOrResponse } from "@/lib/lists/cursor-server";
import { namesOf } from "@/lib/lists/users-server";
import { MONEY_SETTINGS_LOG } from "@/lib/money-settings-server";
import { describeStepChanges, storedSteps } from "@/lib/ranks/config";
import { NO_STORE, errorResponse, forbidden, iso } from "@/lib/ranks/http";

/**
 * GET /api/admin/ranks/history?cursor=&limit= — the rank settings' change
 * history (superadmin; UX §2.3.3), newest first, paged.
 *
 * The log is `moneySettingsLog where setting == "ranks"`. Ordering by `at` on
 * the server would need a new composite index `(setting, at DESC)`; settings
 * change rarely, so this reads the setting's entries (one equality filter,
 * automatic index) and sorts and pages them here. The cursor is the id of the
 * previous page's last entry.
 *
 * Each entry: `{ id, at, byUid, byName, reason?, before, after, changes }`,
 * with `changes` from `describeStepChanges`.
 */
export async function GET(request: Request) {
  const caller = await loadCaller(request);
  if (!caller.ok) return caller.response;
  if (!caller.profile.roles.includes("superadmin")) return forbidden();

  const url = new URL(request.url);
  const limited = limitOrResponse(url);
  if ("response" in limited) return limited.response;
  const cursor = url.searchParams.get("cursor");
  if (cursor !== null && cursor !== "" && !isWellFormedCursor(cursor)) return invalidCursorResponse();

  try {
    const snap = await db.collection(MONEY_SETTINGS_LOG).where("setting", "==", "ranks").get();
    const all = snap.docs
      .map((d) => ({ id: d.id, data: d.data(), at: (d.data().at as { toMillis?: () => number } | undefined)?.toMillis?.() ?? 0 }))
      .sort((a, b) => b.at - a.at || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0));

    let start = 0;
    if (cursor) {
      const at = all.findIndex((e) => e.id === cursor);
      if (at < 0) return invalidCursorResponse();
      start = at + 1;
    }
    const page = all.slice(start, start + limited.limit);
    const nextCursor = start + limited.limit < all.length && page.length > 0 ? page[page.length - 1].id : null;
    const names = await namesOf(page.map((e) => e.data.byUid as string).filter((u) => typeof u === "string"));

    const entries = page.map(({ id, data }) => ({
      id,
      at: iso(data.at),
      byUid: data.byUid ?? null,
      byName: typeof data.byUid === "string" ? (names.get(data.byUid) ?? null) : null,
      ...(typeof data.reason === "string" ? { reason: data.reason } : {}),
      before: data.before ?? null,
      after: data.after ?? null,
      changes: describeStepChanges(storedSteps(data.before), storedSteps(data.after)),
    }));
    return NextResponse.json({ entries, nextCursor }, { headers: NO_STORE });
  } catch (error: unknown) {
    return errorResponse(error, "GET /api/admin/ranks/history");
  }
}

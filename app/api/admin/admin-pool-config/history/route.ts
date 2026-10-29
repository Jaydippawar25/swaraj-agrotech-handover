import { NextResponse } from "next/server";
import { db } from "@/lib/firebase-admin";
import { loadCaller } from "@/lib/server-guards";
import { isWellFormedCursor } from "@/lib/lists/pagination";
import { invalidCursorResponse, limitOrResponse } from "@/lib/lists/cursor-server";
import { namesOf } from "@/lib/lists/users-server";
import { MONEY_SETTINGS_LOG } from "@/lib/money-settings-server";
import { NO_STORE, errorResponse, forbidden, iso } from "@/lib/ranks/http";

/**
 * GET /api/admin/admin-pool-config/history?cursor=&limit= — the pool settings'
 * change history (superadmin; UX §2.6.5), newest first, paged.
 *
 * As the rank history (D3 DV12): the `adminPool` entries are read with one
 * equality filter (automatic index) and sorted and paged here, so no composite
 * index is needed. Each entry: `{ id, at, byUid, byName, reason?, before,
 * after, names }`, where `names` maps every uid on the entry's hand lists to a
 * name, so the page can say who was added or removed.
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
    const snap = await db.collection(MONEY_SETTINGS_LOG).where("setting", "==", "adminPool").get();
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

    const uids = new Set<string>();
    for (const { data } of page) {
      if (typeof data.byUid === "string") uids.add(data.byUid);
      for (const side of [data.before, data.after]) {
        const manual = (side as { manual?: Array<{ uid?: unknown }> } | null)?.manual;
        if (Array.isArray(manual)) for (const m of manual) if (typeof m.uid === "string") uids.add(m.uid);
      }
    }
    const names = await namesOf([...uids]);

    const namesFor = (data: FirebaseFirestore.DocumentData) => {
      const out: Record<string, string> = {};
      for (const side of [data.before, data.after]) {
        const manual = (side as { manual?: Array<{ uid?: unknown }> } | null)?.manual;
        if (Array.isArray(manual)) for (const m of manual) if (typeof m.uid === "string" && names.has(m.uid)) out[m.uid] = names.get(m.uid)!;
      }
      return out;
    };
    const entries = page.map(({ id, data }) => ({
      id,
      at: iso(data.at),
      byUid: data.byUid ?? null,
      byName: typeof data.byUid === "string" ? (names.get(data.byUid) ?? null) : null,
      ...(typeof data.reason === "string" ? { reason: data.reason } : {}),
      before: data.before ?? null,
      after: data.after ?? null,
      names: namesFor(data),
    }));
    return NextResponse.json({ entries, nextCursor }, { headers: NO_STORE });
  } catch (error: unknown) {
    return errorResponse(error, "GET /api/admin/admin-pool-config/history");
  }
}

/**
 * M6.1 B6 — server helpers for cursor paging (plan §5.1 R6). Server-only.
 *
 * A cursor is the id of the last document of the previous page. It is checked
 * here: malformed, or not a document of the collection, is `400 INVALID_CURSOR`.
 * Pages read `limit + 1` documents so the route knows whether another page
 * exists without a second query.
 */

import { NextResponse } from "next/server";
import { db } from "@/lib/firebase-admin";
import { isWellFormedCursor, parseLimit } from "./pagination";

export class CursorError extends Error {
  constructor() {
    super("That page cursor is not valid. Reload the list from the start.");
    this.name = "CursorError";
  }
}

export function invalidCursorResponse() {
  return NextResponse.json(
    { error: "That page cursor is not valid. Reload the list from the start.", code: "INVALID_CURSOR" },
    { status: 400 }
  );
}

/** `?limit=` → a number, or a 400 response. */
export function limitOrResponse(url: URL): { limit: number } | { response: NextResponse } {
  const parsed = parseLimit(url.searchParams.get("limit"));
  if (!parsed.ok) {
    return { response: NextResponse.json({ error: parsed.error, code: "INVALID_LIMIT" }, { status: 400 }) };
  }
  return { limit: parsed.limit };
}

/**
 * The snapshot of the cursor document in `collection`, or null with no
 * cursor. Throws `CursorError` for a malformed id or a missing document.
 */
export async function cursorSnapshot(collection: string, cursor: string | null) {
  if (cursor === null || cursor === "") return null;
  if (!isWellFormedCursor(cursor)) throw new CursorError();
  const snap = await db.collection(collection).doc(cursor).get();
  if (!snap.exists) throw new CursorError();
  return snap;
}

/**
 * Splits a `limit + 1` read into the page and its `nextCursor`: the id of the
 * page's last document when more exist, otherwise null.
 */
export function pageOf<D extends { id: string }>(docs: readonly D[], limit: number): { page: D[]; nextCursor: string | null } {
  const page = docs.slice(0, limit);
  return { page, nextCursor: docs.length > limit && page.length > 0 ? page[page.length - 1].id : null };
}

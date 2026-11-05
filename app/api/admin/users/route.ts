import { NextRequest, NextResponse } from "next/server";
import { FieldPath } from "firebase-admin/firestore";
import { db } from "@/lib/firebase-admin";
import { loadCaller } from "@/lib/server-guards";
import { isInAdminScope, USERS_SCAN_CAP } from "@/lib/lists/pagination";
import { CursorError, cursorSnapshot, invalidCursorResponse, limitOrResponse } from "@/lib/lists/cursor-server";
import { namesOf } from "@/lib/lists/users-server";
import { downline } from "@/lib/reports/client-server";

/** Documents read per batch while filling a page (at most `USERS_SCAN_CAP` per request). */
const SCAN_BATCH = 100;

/**
 * GET /api/admin/users — browse users.
 *
 * M6.1 B6 (I-42, plan §5.1 R6, Rev 3): paged in **document-id order** (the
 * order the unpaged read returned). An admin sees client accounts only, and
 * that scope is applied **while reading**: the route reads batches and keeps
 * in-scope users until the page holds `limit` rows or the collection ends,
 * scanning at most 500 documents per request. If the scan cap comes first it
 * returns the rows found with `nextCursor` = the last id scanned, so a page is
 * only ever short, never wrong. Each row carries `sponsorName` (D5), resolved
 * in one getAll. The response keeps its `users` key and adds `nextCursor` (D2).
 */
export async function GET(req: NextRequest) {
  try {
    // A3: a suspended admin loses privileged reads too, not just writes.
    const caller = await loadCaller(req);
    if (!caller.ok) return caller.response;

    const callerRoles = caller.profile.roles;
    const isSuperadmin = callerRoles.includes("superadmin");
    const isAdmin = callerRoles.includes("admin") || isSuperadmin;

    if (!isAdmin) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const url = new URL(req.url);
    const limited = limitOrResponse(url);
    if ("response" in limited) return limited.response;
    const limit = limited.limit;

    let start: string | null = null;
    try {
      start = (await cursorSnapshot("users", url.searchParams.get("cursor")))?.id ?? null;
    } catch (error: unknown) {
      if (error instanceof CursorError) return invalidCursorResponse();
      throw error;
    }

    const isRestrictedAdmin = !isSuperadmin && callerRoles.includes("client");
    let downlineIds: Set<string> | null = null;
    let downlineLevelMap: Map<string, number> | null = null;
    if (isRestrictedAdmin) {
      const levels = await downline(caller.uid);
      downlineIds = new Set(levels.flat());
      downlineLevelMap = new Map();
      levels.forEach((lvl, idx) => {
        lvl.forEach((id) => downlineLevelMap!.set(id, idx + 1));
      });
    }

    // A superadmin sees everyone; an admin + client sees their own clients / downline only.
    const inScope = (data: FirebaseFirestore.DocumentData, docId: string) => {
      if (isSuperadmin) return true;
      if (isRestrictedAdmin) {
        return isInAdminScope(data.roles) && (downlineIds?.has(docId) ?? false);
      }
      return isInAdminScope(data.roles);
    };

    const kept: FirebaseFirestore.QueryDocumentSnapshot[] = [];
    let lastScanned: string | null = start;
    let scanned = 0;
    let exhausted = false;

    while (kept.length < limit && scanned < USERS_SCAN_CAP) {
      const batchSize = Math.min(SCAN_BATCH, USERS_SCAN_CAP - scanned);
      let query: FirebaseFirestore.Query = db.collection("users").orderBy(FieldPath.documentId());
      if (lastScanned !== null) query = query.startAfter(lastScanned);
      const snap = await query.limit(batchSize).get();
      let stoppedEarly = false;
      for (const doc of snap.docs) {
        scanned += 1;
        lastScanned = doc.id;
        if (inScope(doc.data(), doc.id)) kept.push(doc);
        if (kept.length === limit) {
          stoppedEarly = doc !== snap.docs[snap.docs.length - 1];
          break;
        }
      }
      if (snap.docs.length < batchSize && !stoppedEarly) {
        exhausted = true;
        break;
      }
    }

    // M5.1c (Q1): `uid` comes from the document ID, placed after the spread so the
    // ID wins over any stored value. Previously this returned `doc.data()` alone, so
    // a document written without a `uid` field arrived without one - which gave the
    // admin table a React key of `undefined` and, worse, sent every action on that
    // row to /api/admin/users/undefined.
    const sponsorIds = kept
      .map((doc) => doc.data().sponsorId)
      .filter((id): id is string => typeof id === "string" && id.length > 0);
    const names = await namesOf(sponsorIds);
    const users = kept.map((doc) => {
      const data = doc.data();
      const networkLevel = downlineLevelMap?.get(doc.id) ?? null;
      const row: Record<string, unknown> = {
        ...data,
        uid: doc.id,
        sponsorName: typeof data.sponsorId === "string" ? (names.get(data.sponsorId) ?? null) : null,
        networkLevel,
      };
      // v0.5.3 fix 5: a row carries who suspended the user by role
      // (`suspendedByRole`, for the Activate action), never by uid.
      delete row.suspendedBy;
      return row;
    });

    return NextResponse.json({ users, nextCursor: exhausted ? null : lastScanned });
  } catch (error: unknown) {
    console.error("GET /api/admin/users error:", error);
    const message = error instanceof Error ? error.message : "Unknown error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

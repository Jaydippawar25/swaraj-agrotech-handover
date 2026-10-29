import { NextResponse } from "next/server";
import { db } from "@/lib/firebase-admin";
import { loadCaller } from "@/lib/server-guards";
import { PAYOUT_STATUSES, parsePayoutStatus } from "@/lib/lists/pagination";
import { CursorError, cursorSnapshot, invalidCursorResponse, limitOrResponse, pageOf } from "@/lib/lists/cursor-server";

/**
 * GET /api/admin/payouts — the payout queue.
 *
 * M6.1 B6 (I-42, plan §5.1 R6, Rev 3): the status tabs filter **on the
 * server**, so paging can never hide an older request from the "requested"
 * queue (the page used to filter a full read in the browser).
 * - `?status=requested|approved|completed|rejected` → `where(status)`,
 *   `orderBy(createdAt desc)` (index `payouts (status, createdAt DESC)`);
 *   no status (the "All" tab, D4) → `orderBy(createdAt desc)` alone; any other
 *   status → 400 INVALID_STATUS.
 * - `counts: { all, requested, approved, completed, rejected }` from `count()`,
 *   so every tab can show its total.
 * - The response keeps its `payouts` key and adds `nextCursor` (D2);
 *   `limit` (default 25, max 100), `cursor` (unknown → 400 INVALID_CURSOR).
 * - The additive `userName` (M5.1b §7.5) is joined per page, in one getAll.
 */
export async function GET(request: Request) {
  try {
    // A3: a suspended admin loses privileged reads too.
    // D1: viewing the queue stays admin+; only processing is superadmin-only.
    const caller = await loadCaller(request);
    if (!caller.ok) return caller.response;

    const roles = caller.profile.roles;
    if (!roles.includes("admin") && !roles.includes("superadmin")) {
      return NextResponse.json({ error: "Unauthorized. Admin only." }, { status: 403 });
    }

    const url = new URL(request.url);
    const status = parsePayoutStatus(url.searchParams.get("status"));
    if (!status.ok) {
      return NextResponse.json(
        { error: "status must be requested, approved, completed or rejected.", code: "INVALID_STATUS" },
        { status: 400 }
      );
    }
    const limited = limitOrResponse(url);
    if ("response" in limited) return limited.response;

    let after: Awaited<ReturnType<typeof cursorSnapshot>>;
    try {
      after = await cursorSnapshot("payouts", url.searchParams.get("cursor"));
    } catch (error: unknown) {
      if (error instanceof CursorError) return invalidCursorResponse();
      throw error;
    }

    const payoutsCol = db.collection("payouts");
    let query: FirebaseFirestore.Query = status.status ? payoutsCol.where("status", "==", status.status) : payoutsCol;
    query = query.orderBy("createdAt", "desc");
    if (after) query = query.startAfter(after);

    const [payoutsSnap, ...countSnaps] = await Promise.all([
      query.limit(limited.limit + 1).get(),
      payoutsCol.count().get(),
      ...PAYOUT_STATUSES.map((s) => payoutsCol.where("status", "==", s).count().get()),
    ]);
    const counts = {
      all: countSnaps[0].data().count,
      ...Object.fromEntries(PAYOUT_STATUSES.map((s, i) => [s, countSnaps[i + 1].data().count])),
    } as { all: number } & Record<(typeof PAYOUT_STATUSES)[number], number>;

    const { page, nextCursor } = pageOf(payoutsSnap.docs, limited.limit);

    type PayoutRow = Record<string, unknown> & { id: string; userId?: string };

    const rows: PayoutRow[] = page.map((doc) => {
      const data = doc.data();
      return {
        id: doc.id,
        ...data,
        createdAt: data.createdAt?.toMillis ? data.createdAt.toMillis() : Date.now(),
        updatedAt: data.updatedAt?.toMillis ? data.updatedAt.toMillis() : Date.now()
      };
    });

    // M5.1b §7.5: additive `userName` so the admin table can show who requested
    // the payout instead of a bare uid. Existing fields are untouched. One
    // batched getAll for the distinct users of this page, not a read per row.
    const uids = [...new Set(rows.map((r) => r.userId).filter((u): u is string => typeof u === "string"))];
    const names = new Map<string, string>();

    if (uids.length > 0) {
      const userDocs = await db.getAll(...uids.map((uid) => db.collection("users").doc(uid)));
      for (const snap of userDocs) {
        if (!snap.exists) continue;
        const name = snap.data()?.name;
        if (typeof name === "string" && name.length > 0) names.set(snap.id, name);
      }
    }

    const payouts = rows.map((row) => {
      // Q5: a full account number must never leave the server. The payout
      // document should only ever hold a masked snapshot, but this endpoint
      // spreads whatever the document contains, so the destination is projected
      // explicitly rather than passed through. Defence in depth, not a fix for a
      // known write path.
      const snapshot = row.bankSnapshot as Record<string, unknown> | undefined;
      const bankSnapshot = snapshot
        ? {
            holderName: snapshot.holderName ?? null,
            ifsc: snapshot.ifsc ?? null,
            last4: snapshot.last4 ?? null,
          }
        : undefined;

      const { accountNumber: _dropped, ...safe } = row as Record<string, unknown>;
      void _dropped;

      return {
        ...safe,
        ...(bankSnapshot ? { bankSnapshot } : {}),
        userName: typeof row.userId === "string" ? (names.get(row.userId) ?? null) : null,
      };
    });

    return NextResponse.json({ payouts, nextCursor, counts });
  } catch (error: unknown) {
    console.error("Admin payouts fetch error:", error);
    const message = error instanceof Error ? error.message : "Unknown error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

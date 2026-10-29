import { NextResponse } from "next/server";
import { db } from "@/lib/firebase-admin";
import { callerErrorResponse, loadCaller, requireActiveCallerInTxn } from "@/lib/server-guards";
import { CursorError, invalidCursorResponse, limitOrResponse, pageOf } from "@/lib/lists/cursor-server";
import { isWellFormedCursor } from "@/lib/lists/pagination";
import {
  INVITE_LIMIT,
  NOT_JOINED,
  inviteStatusOf,
  invitePath,
  joinedFieldsOf,
  type JoinedFields,
  type MyInviteRow,
} from "@/lib/invites/invite-logic";
import {
  inviteDocument,
  inviteExpiryDate,
  isMyInvite,
  myInvitesQuery,
  newInviteToken,
  openInvitesQuery,
  sponsorDisplayName,
} from "@/lib/invites/invite-server";

/**
 * M6.1 B6c — a client's own invites (plan §5.1 R8, SI-18).
 *
 * Caller only: the uid is always the verified token's. Invites are written
 * with the Admin SDK; sign-up through them is the unchanged, rules-checked
 * flow in `app/invite/[token]`.
 */

class InviteLimitError extends Error {
  openCount: number;
  constructor(openCount: number) {
    super(`You have ${openCount} open invites. Revoke one or wait for one to be used or expire.`);
    this.name = "InviteLimitError";
    this.openCount = openCount;
  }
}

/** A Timestamp's millis, or null for a missing or malformed value. */
function millisOf(value: unknown): number | null {
  const ts = value as { toMillis?: unknown } | null;
  return ts && typeof ts.toMillis === "function" ? (ts.toMillis as () => number).call(ts) : null;
}

function rowOf(token: string, data: FirebaseFirestore.DocumentData, nowMillis: number, joined: JoinedFields = NOT_JOINED): MyInviteRow {
  const expiresAt = millisOf(data.expiresAt);
  return {
    token,
    status: inviteStatusOf(data.status, expiresAt, nowMillis),
    expiresAt,
    consumedAt: millisOf(data.consumedAt),
    path: invitePath(token),
    joinedName: joined.joinedName,
    joinedMoved: joined.joinedMoved,
  };
}

/**
 * Who joined through each consumed invite on a page (v0.5.2, owner decision
 * 1a): the users named by the invites' `consumedBy`, read in **one** `getAll`
 * for the whole page, never row by row. Only the name (while the member is
 * still the caller's) and a moved flag leave this function; the member's id,
 * email and phone never reach the response.
 */
async function joinedByToken(docs: FirebaseFirestore.QueryDocumentSnapshot[], uid: string, nowMillis: number) {
  const memberOf = new Map<string, string>();
  for (const d of docs) {
    const data = d.data();
    const expiresAt = millisOf(data.expiresAt);
    if (inviteStatusOf(data.status, expiresAt, nowMillis) !== "consumed") continue;
    if (typeof data.consumedBy === "string" && isWellFormedCursor(data.consumedBy)) memberOf.set(d.id, data.consumedBy);
  }
  const joined = new Map<string, JoinedFields>();
  const ids = [...new Set(memberOf.values())];
  if (ids.length === 0) return joined;

  const snaps = await db.getAll(...ids.map((id) => db.collection("users").doc(id)));
  const byId = new Map<string, FirebaseFirestore.DocumentData | null>();
  for (const s of snaps) byId.set(s.id, s.exists ? (s.data() ?? {}) : null);
  for (const [token, memberId] of memberOf) joined.set(token, joinedFieldsOf(byId.get(memberId) ?? null, uid));
  return joined;
}

function forbidden() {
  return NextResponse.json({ error: "Forbidden. Client role required.", code: "FORBIDDEN" }, { status: 403 });
}

/**
 * POST /api/me/invites — create an invite link.
 *
 * One transaction: the caller is read first (active, client role; SI-7); the
 * caller's open invites are counted (pending, not expired); at 20 or more,
 * 409 INVITE_LIMIT; otherwise the invite is written. The request body is never
 * read: a client invite is always role `client` with the caller as sponsor.
 *
 * Concurrency (R8): the count is read inside the transaction, but Firestore
 * does not document that a count read blocks a concurrent insert matching it,
 * so the limit can be exceeded only by simultaneous requests from the same
 * client, never by requests made one after another.
 */
export async function POST(request: Request) {
  const caller = await loadCaller(request);
  if (!caller.ok) return caller.response;
  if (!caller.profile.roles.includes("client")) return forbidden();
  const uid = caller.uid;

  const token = newInviteToken();
  const inviteRef = db.collection("invites").doc(token);
  const expiresAt = inviteExpiryDate();

  try {
    const { data, openCount } = await db.runTransaction(async (t) => {
      // SI-7: first read in the transaction, before any write.
      const profile = await requireActiveCallerInTxn(t, uid, { roles: ["client"] });

      const counted = await t.get(openInvitesQuery(uid, Date.now()).count());
      const open = counted.data().count;
      if (open >= INVITE_LIMIT) throw new InviteLimitError(open);

      // SI-18: role client, sponsor = the creator. The shape is the admin one.
      const doc = inviteDocument({
        token,
        sponsorId: uid,
        sponsorName: sponsorDisplayName(profile),
        createdBy: uid,
        expiresAt,
        role: "client",
      });
      t.create(inviteRef, doc);
      return { data: doc, openCount: open + 1 };
    });

    return NextResponse.json({
      invite: rowOf(token, data, Date.now()),
      openCount,
      limit: INVITE_LIMIT,
    });
  } catch (error: unknown) {
    if (error instanceof InviteLimitError) {
      return NextResponse.json(
        { error: error.message, code: "INVITE_LIMIT", limit: INVITE_LIMIT, openCount: error.openCount },
        { status: 409 }
      );
    }
    const mapped = callerErrorResponse(error);
    if (mapped) return mapped;
    console.error("POST /api/me/invites error:", error);
    return NextResponse.json({ error: "Couldn't create the invite." }, { status: 500 });
  }
}

/**
 * GET /api/me/invites — the caller's own invites (`createdBy == uid` and
 * `sponsorId == uid`, D66), newest first, paged with the B6 contract:
 * `{ invites, nextCursor, openCount, limit }`; `limit` (default 25, max 100)
 * and `cursor` (the last token of the previous page; unknown, or not one of
 * the caller's own, → 400 INVALID_CURSOR).
 *
 * Invites carry no `createdAt`; `expiresAt` is always creation + 7 days, so
 * newest first is `expiresAt` descending (index `invites (createdBy,
 * sponsorId, expiresAt DESC)`).
 *
 * Who joined (v0.5.2, amending M6.1's "never who joined"): a consumed row adds
 * `joinedName` (the member's name, while they are still in the caller's team)
 * and `joinedMoved` (they now have another sponsor). Rows never carry
 * `consumedBy`, nor the member's id, email or phone.
 */
export async function GET(request: Request) {
  const caller = await loadCaller(request);
  if (!caller.ok) return caller.response;
  if (!caller.profile.roles.includes("client")) return forbidden();
  const uid = caller.uid;

  const url = new URL(request.url);
  const limited = limitOrResponse(url);
  if ("response" in limited) return limited.response;

  try {
    let after: FirebaseFirestore.DocumentSnapshot | null = null;
    const cursor = url.searchParams.get("cursor");
    if (cursor !== null && cursor !== "") {
      if (!isWellFormedCursor(cursor)) throw new CursorError();
      const snap = await db.collection("invites").doc(cursor).get();
      if (!snap.exists || !isMyInvite(snap.data() ?? {}, uid)) throw new CursorError();
      after = snap;
    }

    const nowMillis = Date.now();
    let query = myInvitesQuery(uid).orderBy("expiresAt", "desc");
    if (after) query = query.startAfter(after);

    const [snapshot, counted] = await Promise.all([
      query.limit(limited.limit + 1).get(),
      openInvitesQuery(uid, nowMillis).count().get(),
    ]);
    const { page, nextCursor } = pageOf(snapshot.docs, limited.limit);
    const joined = await joinedByToken(page, uid, nowMillis);

    return NextResponse.json({
      invites: page.map((d) => rowOf(d.id, d.data(), nowMillis, joined.get(d.id))),
      nextCursor,
      openCount: counted.data().count,
      limit: INVITE_LIMIT,
    });
  } catch (error: unknown) {
    if (error instanceof CursorError) return invalidCursorResponse();
    console.error("GET /api/me/invites error:", error);
    return NextResponse.json({ error: "Couldn't load your invites." }, { status: 500 });
  }
}

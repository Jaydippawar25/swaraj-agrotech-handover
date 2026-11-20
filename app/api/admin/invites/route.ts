import { NextRequest, NextResponse } from "next/server";
import { FieldPath } from "firebase-admin/firestore";
import { db } from "@/lib/firebase-admin";
import {
  COMPANY_SPONSOR_NAME,
  INVITABLE_ROLES,
  CallerError,
  callerErrorResponse,
  isClientCapable,
  isInvitableRole,
  loadCaller,
  requireActiveCallerInTxn,
} from "@/lib/server-guards";
import { CursorError, cursorSnapshot, invalidCursorResponse, limitOrResponse, pageOf } from "@/lib/lists/cursor-server";
import { isWellFormedCursor } from "@/lib/lists/pagination";
import {
  InviteSponsorError,
  assertSponsorIdShape,
  inviteDocument,
  inviteExpiryDate,
  inviteSponsorErrorBody,
  newInviteToken,
  readChosenSponsorInTxn,
  sponsorDisplayName,
} from "@/lib/invites/invite-server";

/**
 * GET /api/admin/invites — the invite list.
 *
 * M6.1 B6 (I-42, plan §5.1 R6): paged in document-id order (the order the
 * unpaged read returned). The admin scope stays in the query
 * (`role in ["client", null]`); the filter that used to run after the read
 * was a no-op on what that query returns (B0) and is removed, so no filter is
 * ever applied after the page limit. The response keeps its `invites` key and
 * adds `nextCursor` (D2). `limit` (default 25, max 100), `cursor` (the last
 * token of the previous page; unknown → 400 INVALID_CURSOR).
 */
export async function GET(req: NextRequest) {
  try {
    const caller = await loadCaller(req);
    if (!caller.ok) return caller.response;

    const callerRoles = caller.profile.roles;
    const isSuperadmin = callerRoles.includes("superadmin");
    const isAdmin = callerRoles.includes("admin") || isSuperadmin;

    if (!isAdmin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

    const url = new URL(req.url);
    const limited = limitOrResponse(url);
    if ("response" in limited) return limited.response;

    let after: Awaited<ReturnType<typeof cursorSnapshot>>;
    try {
      after = await cursorSnapshot("invites", url.searchParams.get("cursor"));
    } catch (error: unknown) {
      if (error instanceof CursorError) return invalidCursorResponse();
      throw error;
    }

    let invitesRef: FirebaseFirestore.Query = db.collection("invites");
    if (!isSuperadmin) {
      // Admins view and manage client invites only (an explicit null role is a
      // legacy client invite).
      invitesRef = invitesRef.where("role", "in", ["client", null]);
    }
    invitesRef = invitesRef.orderBy(FieldPath.documentId());
    if (after) invitesRef = invitesRef.startAfter(after.id);

    const snapshot = await invitesRef.limit(limited.limit + 1).get();
    const { page, nextCursor } = pageOf(snapshot.docs, limited.limit);

    // Collect all UIDs that need resolution: consumedBy (joined member), createdBy (creator), sponsorId (sponsor)
    const consumedUids = page
      .map((doc) => doc.data())
      .filter((d) => d.status === "consumed" && typeof d.consumedBy === "string" && isWellFormedCursor(d.consumedBy))
      .map((d) => d.consumedBy as string);

    const createdUids = page
      .map((doc) => doc.data())
      .filter((d) => typeof d.createdBy === "string" && isWellFormedCursor(d.createdBy))
      .map((d) => d.createdBy as string);

    const sponsorUids = page
      .map((doc) => doc.data())
      .filter((d) => typeof d.sponsorId === "string" && isWellFormedCursor(d.sponsorId))
      .map((d) => d.sponsorId as string);

    const allUids = [...new Set([...consumedUids, ...createdUids, ...sponsorUids])];

    const usersMap = new Map<string, { name: string; email: string; status: string; roles: string[] }>();
    if (allUids.length > 0) {
      const userSnaps = await db.getAll(...allUids.map((id) => db.collection("users").doc(id)));
      for (const snap of userSnaps) {
        if (snap.exists) {
          const data = snap.data();
          const name = typeof data?.name === "string" ? data.name.trim() : "";
          const email = typeof data?.email === "string" ? data.email.trim() : "";
          const status = typeof data?.status === "string" ? data.status.trim() : "active";
          const roles = Array.isArray(data?.roles) ? data.roles : [];
          usersMap.set(snap.id, { name, email, status, roles });
        }
      }
    }

    const invites = page.map((doc) => {
      const data = doc.data();

      // Consumed user (the member who joined)
      const consumedUser =
        data.status === "consumed" && typeof data.consumedBy === "string"
          ? usersMap.get(data.consumedBy)
          : null;
      const consumedByName =
        data.status === "consumed" && typeof data.consumedBy === "string"
          ? consumedUser?.name || "A member"
          : null;
      const consumedByStatus = consumedUser?.status ?? null;
      const consumedByEmail = consumedUser?.email ?? null;

      // Creator user (which member/admin created the invite link)
      const createdUser =
        typeof data.createdBy === "string" ? usersMap.get(data.createdBy) : null;
      const createdByName = createdUser?.name || createdUser?.email || null;
      const createdByStatus = createdUser?.status ?? null;
      const createdByRole = createdUser?.roles?.[0] ?? null;

      // Sponsor user
      const sponsorUser =
        typeof data.sponsorId === "string" ? usersMap.get(data.sponsorId) : null;
      const sponsorStatus = sponsorUser?.status ?? null;

      return {
        ...data,
        token: doc.id,
        consumedByName,
        consumedByStatus,
        consumedByEmail,
        createdByName,
        createdByStatus,
        createdByRole,
        sponsorStatus,
      };
    });

    return NextResponse.json({ invites, nextCursor });
  } catch (error: unknown) {
    console.error("GET invites error:", error);
    const message = error instanceof Error ? error.message : "Unknown error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

/**
 * POST /api/admin/invites — create an invite.
 *
 * M6.1 B6c (plan §5.1 R8, option C): a client invite may carry an optional
 * `sponsorId`, the sponsor an admin or superadmin chose. It is read inside the
 * transaction after the caller and must exist, hold the client role and be
 * active (400 INVALID_SPONSOR with a `reason`). Without it the D2 rule below
 * applies unchanged. `sponsorId` on an admin-role invite is 400.
 */
export async function POST(req: NextRequest) {
  try {
    // Fast-fail pre-check. The authoritative check is inside the transaction (SI-7).
    const caller = await loadCaller(req);
    if (!caller.ok) return caller.response;
    const callerUid = caller.uid;

    if (!caller.profile.roles.some((r) => r === "admin" || r === "superadmin")) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const body = await req.json();

    // SI-1 / SI-2: only `client` and `admin` may ever be invited. This is what
    // closes the privilege-escalation hole: "superadmin" and any other string
    // are rejected outright rather than falling through.
    const requestedRole = body.role ?? "client";
    if (!isInvitableRole(requestedRole)) {
      return NextResponse.json(
        {
          error: `Invalid role. Allowed: ${INVITABLE_ROLES.join(", ")}`,
          code: "INVALID_ROLE",
        },
        { status: 400 }
      );
    }

    // R8 option C: a chosen sponsor, for client invites only. Absent (or null)
    // keeps the D2 rule.
    const chosenSponsorId: unknown = body.sponsorId ?? null;
    if (chosenSponsorId !== null) {
      if (requestedRole !== "client") throw new InviteSponsorError("ADMIN_INVITE");
      assertSponsorIdShape(chosenSponsorId);
    }

    // Expires in 7 days.
    const expiresAtDate = inviteExpiryDate();

    const token = newInviteToken();
    const inviteRef = db.collection("invites").doc(token);

    const inviteData = await db.runTransaction(async (t) => {
      // SI-7: first read in the transaction, before any write.
      const callerProfile = await requireActiveCallerInTxn(t, callerUid, {
        roles: ["admin", "superadmin"],
      });

      const isSuperadmin = callerProfile.roles.includes("superadmin");

      // SI-3: only a Superadmin may create admin invites.
      if (requestedRole === "admin" && !isSuperadmin) {
        throw new CallerError("FORBIDDEN", "Admin must NOT create admin invites.");
      }

      // D2 / A1 / A2: the inviter becomes the sponsor only for a client invite,
      // and only when the inviter is themselves client-capable. Otherwise the
      // invite is sponsor-less, because a sponsor must hold the `client` role.
      const inviterCanSponsor =
        requestedRole === "client" && isClientCapable(callerProfile.roles);

      // R8 option C: the chosen sponsor, read after the caller (SI-7).
      const chosen = typeof chosenSponsorId === "string" ? await readChosenSponsorInTxn(t, chosenSponsorId) : null;

      const data = inviteDocument({
        token,
        sponsorId: chosen ? chosen.uid : inviterCanSponsor ? callerUid : null,
        sponsorName: chosen ? chosen.name : inviterCanSponsor ? sponsorDisplayName(callerProfile) : COMPANY_SPONSOR_NAME,
        createdBy: callerUid,
        expiresAt: expiresAtDate,
        role: requestedRole,
      });

      t.set(inviteRef, data);
      return data;
    });

    return NextResponse.json({ invite: inviteData });
  } catch (error: unknown) {
    if (error instanceof InviteSponsorError) {
      return NextResponse.json(inviteSponsorErrorBody(error), { status: 400 });
    }
    const mapped = callerErrorResponse(error);
    if (mapped) return mapped;
    console.error("POST invites error:", error);
    const message = error instanceof Error ? error.message : "Unknown error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

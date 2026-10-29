import { NextResponse } from "next/server";
import { db } from "@/lib/firebase-admin";
import { callerErrorResponse, loadCaller, requireActiveCallerInTxn } from "@/lib/server-guards";
import { isWellFormedCursor } from "@/lib/lists/pagination";
import { inviteStatusOf } from "@/lib/invites/invite-logic";
import { isMyInvite } from "@/lib/invites/invite-server";

/**
 * DELETE /api/me/invites/[token] — revoke one of the caller's own pending
 * invites (M6.1 B6c, plan §5.1 R8). In a transaction, caller read first
 * (SI-7). "Own" means created by the caller with the caller as sponsor (D66);
 * anything else → 403; consumed or expired → 409; unknown →
 * 404. Deleting the document is what stops the link: the `users` create rule
 * requires the invite to exist.
 */

class RevokeError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "RevokeError";
    this.status = status;
    this.code = code;
  }
}

export async function DELETE(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const caller = await loadCaller(request);
  if (!caller.ok) return caller.response;
  if (!caller.profile.roles.includes("client")) {
    return NextResponse.json({ error: "Forbidden. Client role required.", code: "FORBIDDEN" }, { status: 403 });
  }
  const uid = caller.uid;
  const { token } = await params;

  try {
    if (!isWellFormedCursor(token)) throw new RevokeError(404, "NOT_FOUND", "Invite not found.");
    const inviteRef = db.collection("invites").doc(token);

    await db.runTransaction(async (t) => {
      // SI-7: first read in the transaction, before any write.
      await requireActiveCallerInTxn(t, uid, { roles: ["client"] });

      const snap = await t.get(inviteRef);
      if (!snap.exists) throw new RevokeError(404, "NOT_FOUND", "Invite not found.");
      const data = snap.data() ?? {};
      if (!isMyInvite(data, uid)) throw new RevokeError(403, "FORBIDDEN", "You can only revoke your own invites.");

      const ts = data.expiresAt as { toMillis?: () => number } | undefined;
      const expiresAt = typeof ts?.toMillis === "function" ? ts.toMillis() : null;
      const status = inviteStatusOf(data.status, expiresAt, Date.now());
      if (status === "consumed") throw new RevokeError(409, "INVITE_CONSUMED", "This invite has already been used.");
      if (status === "expired") throw new RevokeError(409, "INVITE_EXPIRED", "This invite has already expired.");

      t.delete(inviteRef);
    });

    return NextResponse.json({ success: true });
  } catch (error: unknown) {
    if (error instanceof RevokeError) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
    }
    const mapped = callerErrorResponse(error);
    if (mapped) return mapped;
    console.error("DELETE /api/me/invites error:", error);
    return NextResponse.json({ error: "Couldn't revoke the invite." }, { status: 500 });
  }
}

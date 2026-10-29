import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/firebase-admin";
import {
  CallerError,
  callerErrorResponse,
  loadCaller,
  requireActiveCallerInTxn,
} from "@/lib/server-guards";

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  try {
    const { token } = await params;

    // Fast-fail pre-check. The authoritative check is inside the transaction (SI-7).
    const caller = await loadCaller(req);
    if (!caller.ok) return caller.response;

    if (!caller.profile.roles.some((r) => r === "admin" || r === "superadmin")) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const inviteRef = db.collection("invites").doc(token);

    await db.runTransaction(async (t) => {
      // SI-7: first read in the transaction, before any write.
      const callerProfile = await requireActiveCallerInTxn(t, caller.uid, {
        roles: ["admin", "superadmin"],
      });
      const isSuperadmin = callerProfile.roles.includes("superadmin");

      const inviteDoc = await t.get(inviteRef);
      if (!inviteDoc.exists) {
        throw new CallerError("NO_PROFILE", "Not found");
      }

      const inviteRole = inviteDoc.data()?.role || "client";
      if (inviteRole === "admin" && !isSuperadmin) {
        throw new CallerError("FORBIDDEN", "Admin cannot manage admin invites.");
      }

      t.delete(inviteRef);
    });

    return NextResponse.json({ success: true });
  } catch (error: unknown) {
    if (error instanceof CallerError && error.message === "Not found") {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    const mapped = callerErrorResponse(error);
    if (mapped) return mapped;
    console.error("DELETE invite error:", error);
    const message = error instanceof Error ? error.message : "Unknown error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

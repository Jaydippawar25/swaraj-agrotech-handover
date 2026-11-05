import { NextRequest, NextResponse } from "next/server";
import { db, FieldValue } from "@/lib/firebase-admin";
import {
  CallerError,
  SponsorError,
  callerErrorResponse,
  loadCaller,
  requireActiveCallerInTxn,
  sanitizeRoles,
  assertSponsorAssignable,
  sponsorErrorStatus,
  type Role,
} from "@/lib/server-guards";
import { isGrantableRoleSet } from "@/lib/roles";

/** v0.5.3 fix 5 (decision 3a, SI-27): a plain admin reactivating a suspension they may not reverse. */
class SuperadminSuspensionError extends Error {
  constructor() {
    super("Only a superadmin can reactivate this account.");
    this.name = "SuperadminSuspensionError";
  }
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ uid: string }> }) {
  try {
    const { uid: targetUid } = await params;

    // Fast-fail pre-check. The authoritative check is inside the transaction (SI-7).
    const caller = await loadCaller(req);
    if (!caller.ok) return caller.response;
    const callerUid = caller.uid;

    if (!caller.profile.roles.some((r) => r === "admin" || r === "superadmin")) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const body = await req.json();

    // ---- Validate the request body before opening a transaction -------------

    let requestedRoles: Role[] | undefined;
    if (body.roles !== undefined) {
      const sanitized = sanitizeRoles(body.roles);
      if (!sanitized.ok) {
        return NextResponse.json(
          { error: sanitized.error, code: "INVALID_ROLES" },
          { status: 400 }
        );
      }
      // M6.4 E1 (SI-28): only Client or Admin + client can be given. A request
      // naming superadmin is left to the SI-2 refusal in the transaction (403).
      if (!sanitized.roles.includes("superadmin") && !isGrantableRoleSet(sanitized.roles)) {
        return NextResponse.json(
          { error: "Choose Client or Admin + client.", code: "INVALID_ROLES" },
          { status: 400 }
        );
      }
      requestedRoles = sanitized.roles;
    }

    // Normalise the sponsor: "" means "clear it".
    let requestedSponsorId: string | null | undefined;
    if (body.sponsorId !== undefined) {
      if (body.sponsorId === null || body.sponsorId === "") {
        requestedSponsorId = null;
      } else if (typeof body.sponsorId === "string") {
        requestedSponsorId = body.sponsorId;
      } else {
        return NextResponse.json(
          { error: "sponsorId must be a string or null", code: "INVALID_SPONSOR_ID" },
          { status: 400 }
        );
      }
    }

    let requestedStatus: string | undefined;
    if (body.status !== undefined) {
      if (!["active", "suspended"].includes(body.status)) {
        return NextResponse.json(
          { error: "status must be 'active' or 'suspended'", code: "INVALID_STATUS" },
          { status: 400 }
        );
      }
      requestedStatus = body.status;
    }

    // A6(a): never let a caller change their own status (prevents self-lockout).
    if (requestedStatus !== undefined && targetUid === callerUid) {
      return NextResponse.json(
        { error: "You cannot change your own account status.", code: "SELF_STATUS_CHANGE" },
        { status: 403 }
      );
    }

    // ---- Everything else happens inside one transaction ---------------------
    // All reads (caller, target, sponsor walk, downline probe) come first, then
    // a single write. This also stops two concurrent sponsor edits from closing
    // a cycle between them.

    const updates = await db.runTransaction(async (t) => {
      // SI-7: first read in the transaction.
      const callerProfile = await requireActiveCallerInTxn(t, callerUid, {
        roles: ["admin", "superadmin"],
      });
      const isSuperadmin = callerProfile.roles.includes("superadmin");

      const targetSnap = await t.get(db.collection("users").doc(targetUid));
      if (!targetSnap.exists) {
        throw new CallerError("NO_PROFILE", "Not Found");
      }

      const targetData = targetSnap.data() ?? {};
      const targetRoles: string[] = targetData.roles ?? [];
      const targetIsSuperadmin = targetRoles.includes("superadmin");
      const targetIsAdmin = targetRoles.includes("admin");

      if (targetIsSuperadmin && !isSuperadmin) {
        throw new CallerError("FORBIDDEN", "Admin cannot modify Superadmin");
      }
      if (targetIsAdmin && !isSuperadmin) {
        throw new CallerError("FORBIDDEN", "Admin cannot modify another Admin");
      }
      if (!isSuperadmin && callerProfile.roles.includes("client")) {
        const { downline } = await import("@/lib/reports/client-server");
        const levels = await downline(callerUid);
        const downlineIds = new Set(levels.flat());
        if (!downlineIds.has(targetUid)) {
          throw new CallerError("FORBIDDEN", "You can only manage clients in your own network tree.");
        }
      }

      const pending: Record<string, unknown> = {};
      // v0.5.3 fix 5: who suspended the user, written beside `status` but kept
      // out of the response's `updates`.
      const suspension: Record<string, unknown> = {};

      // ---- status ----------------------------------------------------------
      if (requestedStatus !== undefined) {
        // A6(b): a Superadmin account can never be suspended through the app.
        if (requestedStatus === "suspended" && targetIsSuperadmin) {
          throw new CallerError("FORBIDDEN", "Superadmin accounts cannot be suspended.");
        }
        const targetIsActive = targetData.status === "active";
        // v0.5.3 fix 5 (decision 3a, SI-27): a plain admin reactivates only a
        // suspension an admin made. A superadmin's, or one with no record of
        // who made it (older suspensions), needs a superadmin.
        if (requestedStatus === "active" && !targetIsActive && !isSuperadmin && targetData.suspendedByRole !== "admin") {
          throw new SuperadminSuspensionError();
        }
        if (requestedStatus === "suspended" && (targetIsActive || isSuperadmin)) {
          // A new suspension records who made it. A plain admin re-suspending
          // someone already suspended leaves the record as it is, so they
          // can't turn a superadmin's suspension into their own.
          suspension.suspendedBy = callerUid;
          suspension.suspendedByRole = isSuperadmin ? "superadmin" : "admin";
        }
        if (requestedStatus === "active" && ("suspendedBy" in targetData || "suspendedByRole" in targetData)) {
          suspension.suspendedBy = FieldValue.delete();
          suspension.suspendedByRole = FieldValue.delete();
        }
        pending.status = requestedStatus;
      }

      // ---- roles -----------------------------------------------------------
      if (requestedRoles !== undefined) {
        if (!isSuperadmin) {
          throw new CallerError("FORBIDDEN", "Only Superadmin can change user roles.");
        }

        // M6.4 E1 (SI-28): a superadmin's ["superadmin"] is set in the
        // Firebase console only, never changed here.
        if (targetIsSuperadmin) {
          throw new CallerError("FORBIDDEN", "A superadmin's role can't be changed in the app.");
        }

        // SI-2: superadmin can never be granted through the app.
        if (requestedRoles.includes("superadmin")) {
          throw new CallerError("FORBIDDEN", "Cannot assign Superadmin role through UI.");
        }

        const newRoles: Role[] = [...requestedRoles];

        // A6(c) / SI-10: a sponsor must stay client-capable. Removing `client`
        // from someone who sponsors others would silently break that invariant.
        // M6.4 E1: both grantable sets hold `client`, so this can no longer
        // happen through roles; the probe stays as a defensive check.
        const losesClient = targetRoles.includes("client") && !newRoles.includes("client");
        if (losesClient) {
          const downline = await t.get(
            db.collection("users").where("sponsorId", "==", targetUid).limit(1)
          );
          if (!downline.empty) {
            throw new CallerError(
              "FORBIDDEN",
              "SPONSOR_HAS_DOWNLINE"
            );
          }
        }

        pending.roles = newRoles;
      }

      // ---- sponsor ---------------------------------------------------------
      if (requestedSponsorId !== undefined) {
        if (!isSuperadmin) {
          throw new CallerError("FORBIDDEN", "Only Superadmin can change sponsor relationships.");
        }
        // SI-4 + SI-5: existence, client-capability, self-sponsorship and cycles.
        await assertSponsorAssignable(t, targetUid, requestedSponsorId);
        pending.sponsorId = requestedSponsorId;
      }

      if (Object.keys(pending).length === 0) {
        return pending;
      }

      // M6.4 E4 (plan §2.4.3): a sponsor change moves chain sales, so a yearly
      // pool preview built before it is stale. The version is read here, after
      // every other read, and written as one more (see the progress file, D27).
      const inputsRef = db.collection("chainSalesInputs").doc("state");
      const inputs = pending.sponsorId !== undefined ? await t.get(inputsRef) : null;
      // M6.4 E5 (plan §2.6, decision 10): a suspended member leaves the
      // leaderboards at once; the next rank refresh recomputes the board ids.
      const statsRef = db.collection("teamStats").doc(targetUid);
      const stats = pending.status === "suspended" ? await t.get(statsRef) : null;

      pending.updatedAt = FieldValue.serverTimestamp();
      t.update(db.collection("users").doc(targetUid), { ...pending, ...suspension });
      if (inputs) {
        const version = inputs.exists ? inputs.data()?.version : 0;
        t.set(inputsRef, { version: (Number.isSafeInteger(version) ? (version as number) : 0) + 1 }, { merge: true });
      }
      if (stats?.exists) t.update(statsRef, { boardRankId: null, boardBandId: null });
      return pending;
    });

    return NextResponse.json({ success: true, updates });
  } catch (error: unknown) {
    if (error instanceof SuperadminSuspensionError) {
      return NextResponse.json({ error: error.message, code: "SUPERADMIN_SUSPENSION" }, { status: 403 });
    }
    if (error instanceof SponsorError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: sponsorErrorStatus(error.code) }
      );
    }
    if (error instanceof CallerError) {
      if (error.message === "Not Found") {
        return NextResponse.json({ error: "Not Found" }, { status: 404 });
      }
      if (error.message === "SPONSOR_HAS_DOWNLINE") {
        return NextResponse.json(
          {
            error: "Cannot remove the client role from a user who still sponsors others.",
            code: "SPONSOR_HAS_DOWNLINE",
          },
          { status: 409 }
        );
      }
      const mapped = callerErrorResponse(error);
      if (mapped) return mapped;
    }
    console.error("PATCH /api/admin/users/[uid] error:", error);
    const message = error instanceof Error ? error.message : "Unknown error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

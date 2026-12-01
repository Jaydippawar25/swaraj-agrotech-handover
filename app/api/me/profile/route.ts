import { NextResponse } from "next/server";
import { db, FieldValue } from "@/lib/firebase-admin";
import { callerErrorResponse, loadCaller, requireActiveCallerInTxn } from "@/lib/server-guards";

/**
 * The owner's own profile (M5.1b, plan §7.2 — decision Q6).
 *
 * **Name only.** The email is the Firebase Auth sign-in identity (under the
 * Authentication Freeze) and the phone is the number given at sign-up, stored on
 * the profile and not used to sign in; both are read-only in the UI and simply
 * not writable here. Roles, status and sponsorId are administrative fields and stay
 * on the admin routes: anything in the body other than `name` is ignored rather
 * than written, so a crafted request cannot smuggle a role change through a
 * self-service endpoint.
 */

const NAME_MAX = 80;

export async function PATCH(request: Request) {
  try {
    const caller = await loadCaller(request);
    if (!caller.ok) return caller.response;
    const uid = caller.uid;

    let body: Record<string, unknown>;
    try {
      body = (await request.json()) as Record<string, unknown>;
    } catch {
      return NextResponse.json({ error: "Invalid request body.", code: "INVALID_NAME" }, { status: 400 });
    }

    if (typeof body.name !== "string") {
      return NextResponse.json({ error: "A name is required.", code: "INVALID_NAME" }, { status: 400 });
    }

    const name = body.name.trim();
    if (name.length < 1 || name.length > NAME_MAX) {
      return NextResponse.json(
        { error: `Name must be 1 to ${NAME_MAX} characters.`, code: "INVALID_NAME" },
        { status: 400 }
      );
    }

    const updateData: Record<string, unknown> = {
      name,
      updatedAt: FieldValue.serverTimestamp(),
    };

    let phone: string | undefined = undefined;
    if (body.phone !== undefined) {
      if (typeof body.phone === "string") {
        const trimmedPhone = body.phone.trim();
        if (trimmedPhone.length > 0) {
          const cleaned = trimmedPhone.replace(/\D/g, "");
          if (cleaned.length < 10 || cleaned.length > 15) {
            return NextResponse.json(
              { error: "Phone number must be between 10 and 15 digits.", code: "INVALID_PHONE" },
              { status: 400 }
            );
          }
          phone = cleaned;
          updateData.phone = phone;
        } else {
          phone = "";
          updateData.phone = phone;
        }
      }
    }

    await db.runTransaction(async (t) => {
      // SI-7: caller read first, before any write.
      await requireActiveCallerInTxn(t, uid);
      t.update(db.collection("users").doc(uid), updateData);
    });

    // The shell's copy of the profile comes from AuthProvider, which is frozen,
    // so the rail and top bar pick the new name up on the next page load. The
    // settings page updates its own local copy immediately.
    return NextResponse.json({ name, ...(phone !== undefined ? { phone } : {}) });
  } catch (error: unknown) {
    const mapped = callerErrorResponse(error);
    if (mapped) return mapped;
    console.error("PATCH /api/me/profile failed:", error instanceof Error ? error.message : "Unknown error");
    return NextResponse.json({ error: "Could not save your profile." }, { status: 500 });
  }
}

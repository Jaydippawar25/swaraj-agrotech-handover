import { NextResponse } from "next/server";
import { db, FieldValue } from "@/lib/firebase-admin";
import { callerErrorResponse, loadCaller, requireActiveCallerInTxn } from "@/lib/server-guards";
import {
  mergeLeadSource,
  removeLeadSource,
  sanitizeStoredSources,
  validateSourceName,
} from "@/lib/leads/lead-records";

const SOURCES_DOC = "leadSources";

export async function POST(request: Request) {
  try {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    }

    const rawName =
      typeof body === "object" && body !== null && "name" in body
        ? (body as { name: unknown }).name
        : undefined;
    const validated = validateSourceName(rawName);
    if (!validated.ok) {
      return NextResponse.json({ error: validated.error }, { status: 400 });
    }

    const caller = await loadCaller(request);
    if (!caller.ok) return caller.response;
    if (!caller.profile.roles.includes("superadmin")) {
      return NextResponse.json({ error: "Forbidden. Superadmin role required." }, { status: 403 });
    }

    const ref = db.collection("settings").doc(SOURCES_DOC);
    const result = await db.runTransaction(async (t) => {
      await requireActiveCallerInTxn(t, caller.uid, { roles: ["superadmin"] });
      const snap = await t.get(ref);
      const current = snap.exists
        ? sanitizeStoredSources(snap.data()?.sources)
        : sanitizeStoredSources([]);
      const merged = mergeLeadSource(current, validated.value);
      if (!snap.exists || merged.added) {
        t.set(ref, {
          sources: merged.next,
          updatedAt: FieldValue.serverTimestamp(),
          updatedBy: caller.uid,
        });
      }
      return { sources: merged.next, added: merged.added, source: merged.canonical };
    });

    return NextResponse.json(result);
  } catch (error: unknown) {
    const guardResp = callerErrorResponse(error);
    if (guardResp) return guardResp;
    console.error("POST /api/admin/leads/sources error:", error);
    return NextResponse.json({ error: "Couldn't add lead source." }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  try {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    }

    const rawName =
      typeof body === "object" && body !== null && "name" in body
        ? (body as { name: unknown }).name
        : undefined;
    const validated = validateSourceName(rawName);
    if (!validated.ok) {
      return NextResponse.json({ error: validated.error }, { status: 400 });
    }

    const caller = await loadCaller(request);
    if (!caller.ok) return caller.response;
    if (!caller.profile.roles.includes("superadmin")) {
      return NextResponse.json({ error: "Forbidden. Superadmin role required." }, { status: 403 });
    }

    const ref = db.collection("settings").doc(SOURCES_DOC);
    const result = await db.runTransaction(async (t) => {
      await requireActiveCallerInTxn(t, caller.uid, { roles: ["superadmin"] });
      const snap = await t.get(ref);
      const current = snap.exists
        ? sanitizeStoredSources(snap.data()?.sources)
        : sanitizeStoredSources([]);
      const res = removeLeadSource(current, validated.value);
      if (res.isDefault) {
        throw new Error("CANNOT_REMOVE_DEFAULT");
      }
      if (!snap.exists || res.removed) {
        t.set(ref, {
          sources: res.next,
          updatedAt: FieldValue.serverTimestamp(),
          updatedBy: caller.uid,
        });
      }
      return { sources: res.next, removed: res.removed };
    });

    return NextResponse.json(result);
  } catch (error: unknown) {
    if (error instanceof Error && error.message === "CANNOT_REMOVE_DEFAULT") {
      return NextResponse.json({ error: "Default lead sources cannot be removed." }, { status: 400 });
    }
    const guardResp = callerErrorResponse(error);
    if (guardResp) return guardResp;
    console.error("DELETE /api/admin/leads/sources error:", error);
    return NextResponse.json({ error: "Couldn't remove lead source." }, { status: 500 });
  }
}

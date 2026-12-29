import { NextResponse } from "next/server";
import { db, FieldValue } from "@/lib/firebase-admin";
import { callerErrorResponse, loadCaller, requireActiveCallerInTxn } from "@/lib/server-guards";
import {
  mergeLeadSource,
  sanitizeStoredSources,
  validateLeadRecordPayload,
} from "@/lib/leads/lead-records";
import { mapLeadDoc } from "@/app/api/admin/leads/route";

const SOURCES_DOC = "leadSources";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    if (!id || id.includes("/")) {
      return NextResponse.json({ error: "Invalid record ID." }, { status: 400 });
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    }

    const caller = await loadCaller(request);
    if (!caller.ok) return caller.response;
    if (!caller.profile.roles.includes("superadmin")) {
      return NextResponse.json({ error: "Forbidden. Superadmin role required." }, { status: 403 });
    }

    const obj = typeof body === "object" && body !== null && !Array.isArray(body)
      ? (body as Record<string, unknown>)
      : null;

    // Fast path for updating just purchaseAmount inline
    if (obj && Object.keys(obj).length === 1 && "purchaseAmount" in obj) {
      const rawAmt = obj.purchaseAmount;
      const amt =
        rawAmt === "" || rawAmt === null || rawAmt === undefined
          ? 0
          : typeof rawAmt === "number"
            ? rawAmt
            : Number(String(rawAmt).replace(/,/g, "").trim());
      if (!Number.isFinite(amt) || amt < 0 || amt > 99999999) {
        return NextResponse.json({ error: "Enter a valid purchase amount (0 or higher)." }, { status: 400 });
      }
      const rounded = Math.round(amt * 100) / 100;

      const ref = db.collection("leadRecords").doc(id);
      await db.runTransaction(async (t) => {
        await requireActiveCallerInTxn(t, caller.uid, { roles: ["superadmin"] });
        const snap = await t.get(ref);
        if (!snap.exists) throw new Error("NOT_FOUND");
        t.update(ref, {
          purchaseAmount: rounded,
          updatedAt: FieldValue.serverTimestamp(),
          updatedBy: caller.uid,
        });
      });

      const updated = await ref.get();
      return NextResponse.json({ record: mapLeadDoc(updated.id, updated.data() ?? {}) });
    }

    const parsed = validateLeadRecordPayload(body);
    if (!parsed.ok) {
      return NextResponse.json({ error: parsed.error }, { status: 400 });
    }

    const ref = db.collection("leadRecords").doc(id);
    const sourcesRef = db.collection("settings").doc(SOURCES_DOC);

    const nextSources = await db.runTransaction(async (t) => {
      await requireActiveCallerInTxn(t, caller.uid, { roles: ["superadmin"] });
      const [snap, sourcesSnap] = await Promise.all([t.get(ref), t.get(sourcesRef)]);
      if (!snap.exists) throw new Error("NOT_FOUND");

      const currentSources = sourcesSnap.exists
        ? sanitizeStoredSources(sourcesSnap.data()?.sources)
        : sanitizeStoredSources([]);
      const merged = mergeLeadSource(currentSources, parsed.value.source);

      if (!sourcesSnap.exists || merged.added) {
        t.set(sourcesRef, {
          sources: merged.next,
          updatedAt: FieldValue.serverTimestamp(),
          updatedBy: caller.uid,
        });
      }

      t.update(ref, {
        ...parsed.value,
        source: merged.canonical,
        updatedAt: FieldValue.serverTimestamp(),
        updatedBy: caller.uid,
      });

      return merged.next;
    });

    const updated = await ref.get();
    return NextResponse.json({
      record: mapLeadDoc(updated.id, updated.data() ?? {}),
      sources: nextSources,
    });
  } catch (error: unknown) {
    if (error instanceof Error && error.message === "NOT_FOUND") {
      return NextResponse.json({ error: "Record not found." }, { status: 404 });
    }
    const guardResp = callerErrorResponse(error);
    if (guardResp) return guardResp;
    console.error("PATCH /api/admin/leads/[id] error:", error);
    return NextResponse.json({ error: "Couldn't update lead record." }, { status: 500 });
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    if (!id || id.includes("/")) {
      return NextResponse.json({ error: "Invalid record ID." }, { status: 400 });
    }

    const caller = await loadCaller(request);
    if (!caller.ok) return caller.response;
    if (!caller.profile.roles.includes("superadmin")) {
      return NextResponse.json({ error: "Forbidden. Superadmin role required." }, { status: 403 });
    }

    const ref = db.collection("leadRecords").doc(id);
    await db.runTransaction(async (t) => {
      await requireActiveCallerInTxn(t, caller.uid, { roles: ["superadmin"] });
      const snap = await t.get(ref);
      if (!snap.exists) throw new Error("NOT_FOUND");
      t.delete(ref);
    });

    return NextResponse.json({ ok: true });
  } catch (error: unknown) {
    if (error instanceof Error && error.message === "NOT_FOUND") {
      return NextResponse.json({ error: "Record not found." }, { status: 404 });
    }
    const guardResp = callerErrorResponse(error);
    if (guardResp) return guardResp;
    console.error("DELETE /api/admin/leads/[id] error:", error);
    return NextResponse.json({ error: "Couldn't delete lead record." }, { status: 500 });
  }
}

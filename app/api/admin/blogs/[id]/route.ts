import { NextResponse } from "next/server";
import { db, FieldValue } from "@/lib/firebase-admin";
import { callerErrorResponse, loadCaller, requireActiveCallerInTxn } from "@/lib/server-guards";
import { validateBlogPayload } from "@/lib/content/blogs-videos";
import { mapBlogDoc } from "@/app/api/blogs/route";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    if (!id || id.includes("/")) {
      return NextResponse.json({ error: "Invalid post ID." }, { status: 400 });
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

    // Fast path for publish/unpublish toggle
    if (obj && Object.keys(obj).length === 1 && typeof obj.published === "boolean") {
      const ref = db.collection("blogs").doc(id);
      await db.runTransaction(async (t) => {
        await requireActiveCallerInTxn(t, caller.uid, { roles: ["superadmin"] });
        const snap = await t.get(ref);
        if (!snap.exists) {
          throw new Error("NOT_FOUND");
        }
        t.update(ref, {
          published: obj.published,
          updatedAt: FieldValue.serverTimestamp(),
          updatedBy: caller.uid,
        });
      });
      const updated = await ref.get();
      return NextResponse.json({ post: mapBlogDoc(updated.id, updated.data() ?? {}) });
    }

    const parsed = validateBlogPayload(body);
    if (!parsed.ok) {
      return NextResponse.json({ error: parsed.error }, { status: 400 });
    }

    const ref = db.collection("blogs").doc(id);
    await db.runTransaction(async (t) => {
      await requireActiveCallerInTxn(t, caller.uid, { roles: ["superadmin"] });
      const snap = await t.get(ref);
      if (!snap.exists) {
        throw new Error("NOT_FOUND");
      }
      t.update(ref, {
        ...parsed.value,
        updatedAt: FieldValue.serverTimestamp(),
        updatedBy: caller.uid,
      });
    });

    const updated = await ref.get();
    return NextResponse.json({ post: mapBlogDoc(updated.id, updated.data() ?? {}) });
  } catch (error: unknown) {
    if (error instanceof Error && error.message === "NOT_FOUND") {
      return NextResponse.json({ error: "Post not found." }, { status: 404 });
    }
    const guardResp = callerErrorResponse(error);
    if (guardResp) return guardResp;
    console.error("PATCH /api/admin/blogs/[id] error:", error);
    return NextResponse.json({ error: "Couldn't update post." }, { status: 500 });
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    if (!id || id.includes("/")) {
      return NextResponse.json({ error: "Invalid post ID." }, { status: 400 });
    }

    const caller = await loadCaller(request);
    if (!caller.ok) return caller.response;
    if (!caller.profile.roles.includes("superadmin")) {
      return NextResponse.json({ error: "Forbidden. Superadmin role required." }, { status: 403 });
    }

    const ref = db.collection("blogs").doc(id);
    await db.runTransaction(async (t) => {
      await requireActiveCallerInTxn(t, caller.uid, { roles: ["superadmin"] });
      const snap = await t.get(ref);
      if (!snap.exists) {
        throw new Error("NOT_FOUND");
      }
      t.delete(ref);
    });

    return NextResponse.json({ ok: true });
  } catch (error: unknown) {
    if (error instanceof Error && error.message === "NOT_FOUND") {
      return NextResponse.json({ error: "Post not found." }, { status: 404 });
    }
    const guardResp = callerErrorResponse(error);
    if (guardResp) return guardResp;
    console.error("DELETE /api/admin/blogs/[id] error:", error);
    return NextResponse.json({ error: "Couldn't delete post." }, { status: 500 });
  }
}

import { NextResponse } from "next/server";
import { db, FieldValue } from "@/lib/firebase-admin";
import { callerErrorResponse, loadCaller, requireActiveCallerInTxn } from "@/lib/server-guards";
import { validateBlogPayload } from "@/lib/content/blogs-videos";
import { mapBlogDoc } from "@/app/api/blogs/route";

export async function GET(request: Request) {
  try {
    const caller = await loadCaller(request);
    if (!caller.ok) return caller.response;
    if (!caller.profile.roles.includes("superadmin")) {
      return NextResponse.json({ error: "Forbidden. Superadmin role required." }, { status: 403 });
    }

    const snap = await db.collection("blogs").get();
    const posts = snap.docs
      .map((d) => mapBlogDoc(d.id, d.data()))
      .sort((a, b) => b.createdAtMs - a.createdAtMs);

    return NextResponse.json({ posts });
  } catch (error: unknown) {
    console.error("GET /api/admin/blogs error:", error);
    return NextResponse.json({ error: "Couldn't load blogs and videos." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    }

    const parsed = validateBlogPayload(body);
    if (!parsed.ok) {
      return NextResponse.json({ error: parsed.error }, { status: 400 });
    }

    const caller = await loadCaller(request);
    if (!caller.ok) return caller.response;
    if (!caller.profile.roles.includes("superadmin")) {
      return NextResponse.json({ error: "Forbidden. Superadmin role required." }, { status: 403 });
    }

    const ref = db.collection("blogs").doc();
    await db.runTransaction(async (t) => {
      const profile = await requireActiveCallerInTxn(t, caller.uid, { roles: ["superadmin"] });
      t.set(ref, {
        ...parsed.value,
        createdBy: caller.uid,
        createdByName: profile.name || "Swaraj Agrotech",
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
        updatedBy: caller.uid,
      });
    });

    const created = await ref.get();
    return NextResponse.json({ post: mapBlogDoc(created.id, created.data() ?? {}) }, { status: 201 });
  } catch (error: unknown) {
    const guardResp = callerErrorResponse(error);
    if (guardResp) return guardResp;
    console.error("POST /api/admin/blogs error:", error);
    return NextResponse.json({ error: "Couldn't save blog/video." }, { status: 500 });
  }
}

import { NextResponse } from "next/server";
import { db } from "@/lib/firebase-admin";
import { mapBlogDoc } from "@/app/api/blogs/route";

/**
 * Public read endpoint for a single published blog or YouTube video,
 * plus up to 3 related published posts for the detail page footer.
 */
export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    if (!id || id.includes("/")) {
      return NextResponse.json({ error: "Invalid blog ID." }, { status: 400 });
    }

    const doc = await db.collection("blogs").doc(id).get();
    if (!doc.exists) {
      return NextResponse.json({ error: "Post not found." }, { status: 404 });
    }

    const data = doc.data() ?? {};
    if (data.published === false) {
      return NextResponse.json({ error: "Post not found." }, { status: 404 });
    }

    const post = mapBlogDoc(doc.id, data);

    // Load a few related published posts (same collection, non-fatal if empty)
    let related: ReturnType<typeof mapBlogDoc>[] = [];
    try {
      const snap = await db.collection("blogs").where("published", "==", true).get();
      related = snap.docs
        .filter((d) => d.id !== id)
        .map((d) => mapBlogDoc(d.id, d.data()))
        .sort((a, b) => b.createdAtMs - a.createdAtMs)
        .slice(0, 3);
    } catch {
      related = [];
    }

    return NextResponse.json({ post, related });
  } catch (error: unknown) {
    console.error("GET /api/blogs/[id] error:", error);
    return NextResponse.json({ error: "Couldn't load this post." }, { status: 500 });
  }
}

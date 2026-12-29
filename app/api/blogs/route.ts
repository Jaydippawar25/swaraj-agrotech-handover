import { NextResponse } from "next/server";
import { db } from "@/lib/firebase-admin";
import type { BlogPostItem } from "@/lib/content/blogs-videos";

function toMillis(val: unknown): number {
  if (typeof val === "number") return val;
  if (val && typeof val === "object" && "toMillis" in val && typeof (val as { toMillis: () => number }).toMillis === "function") {
    return (val as { toMillis: () => number }).toMillis();
  }
  return 0;
}

export function mapBlogDoc(id: string, data: FirebaseFirestore.DocumentData): BlogPostItem {
  return {
    id,
    type: data.type === "video" ? "video" : "blog",
    title: typeof data.title === "string" ? data.title : "",
    category: typeof data.category === "string" ? data.category : "Farming Guide",
    summary: typeof data.summary === "string" ? data.summary : "",
    content: typeof data.content === "string" ? data.content : "",
    youtubeUrl: typeof data.youtubeUrl === "string" ? data.youtubeUrl : "",
    youtubeId: typeof data.youtubeId === "string" && data.youtubeId ? data.youtubeId : null,
    blogUrl: typeof data.blogUrl === "string" ? data.blogUrl : "",
    thumbnailUrl: typeof data.thumbnailUrl === "string" ? data.thumbnailUrl : "",
    bottomImageUrl: typeof data.bottomImageUrl === "string" ? data.bottomImageUrl : "",
    published: data.published !== false,
    createdByName: typeof data.createdByName === "string" ? data.createdByName : "Swaraj Agrotech",
    createdAtMs: toMillis(data.createdAt),
    updatedAtMs: toMillis(data.updatedAt),
  };
}

/**
 * Public read endpoint for published Swaraj Agro blogs and YouTube videos.
 */
export async function GET() {
  try {
    const snap = await db.collection("blogs").where("published", "==", true).get();
    const items = snap.docs
      .map((d) => mapBlogDoc(d.id, d.data()))
      .sort((a, b) => b.createdAtMs - a.createdAtMs);

    return NextResponse.json({ posts: items });
  } catch (error: unknown) {
    console.error("GET /api/blogs error:", error);
    return NextResponse.json({ posts: [] }, { status: 200 });
  }
}

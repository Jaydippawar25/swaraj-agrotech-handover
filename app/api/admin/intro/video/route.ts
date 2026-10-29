import { NextResponse } from "next/server";
import { loadCaller } from "@/lib/server-guards";
import { imageUploadEnabled } from "@/lib/uploads/flags";
import { isIntroVideoPath, registerIntroVideo } from "@/lib/uploads/video-server";

/**
 * M6.2 C6b — register an uploaded intro video (plan §2A).
 *
 * POST /api/admin/intro/video   JSON `{ path }`
 *   1. the upload switch: off → 503 `upload_not_enabled`, before anything else;
 *   2. an active superadmin (`loadCaller`; others 403 `forbidden`);
 *   3. `path` must be `intros/videos/{uuid}.{mp4|webm}` → else 400 `invalid_path`;
 *   4. the object must exist → else 404 `video_not_found`;
 *   5. its bytes must be MP4 or WebM → else it is deleted and 400 `bad_video_type`;
 *   6. at most 50 MB → else it is deleted and 413 `video_too_large`;
 *   7. → 200 `{ url }`, the download-token URL. No bucket → 500 `storage_not_configured`.
 *
 * There is no Firestore write, so the active-caller check is `loadCaller` on
 * every request, immediately before the Storage calls (D4). Error bodies are
 * `{ error: <code>, message }`, as for images (D2).
 */

function fail(status: number, code: string, message: string) {
  return NextResponse.json({ error: code, message }, { status });
}

export async function POST(request: Request) {
  if (!imageUploadEnabled()) {
    return fail(503, "upload_not_enabled", "Video upload is not enabled.");
  }

  const caller = await loadCaller(request);
  if (!caller.ok) return caller.response;
  if (!caller.profile.roles.includes("superadmin")) {
    return fail(403, "forbidden", "Only a superadmin can add an intro video.");
  }

  let path: unknown;
  try {
    path = ((await request.json()) as { path?: unknown } | null)?.path;
  } catch {
    return fail(400, "invalid_body", "Send JSON with the video path.");
  }
  if (!isIntroVideoPath(path)) {
    return fail(400, "invalid_path", "The video must be under intros/videos/ with a generated name.");
  }

  try {
    const result = await registerIntroVideo(path);
    if (result.ok) return NextResponse.json({ url: result.url });
    if (result.code === "video_not_found") return fail(404, "video_not_found", "No uploaded video was found at that path.");
    if (result.code === "bad_video_type") return fail(400, "bad_video_type", "Only MP4 and WebM videos can be used.");
    return fail(413, "video_too_large", "The video is larger than 50 MB.");
  } catch (error: unknown) {
    if ((error as { code?: unknown } | null)?.code === "storage_not_configured") {
      return fail(500, "storage_not_configured", "Video storage is not configured on the server.");
    }
    console.error("POST /api/admin/intro/video failed:", error);
    return fail(500, "register_failed", "The video could not be checked.");
  }
}

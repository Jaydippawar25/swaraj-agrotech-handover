/**
 * M6.2 C6b — making an uploaded intro video usable (plan §2A, SI-19 amended).
 *
 * The superadmin's browser uploads the video straight to Storage under
 * `intros/videos/{uuid}.{mp4|webm}` (the narrow create rule in `storage.rules`).
 * Before it can be used, the server checks the object's first bytes (MP4:
 * `ftyp` at offset 4; WebM: `1A 45 DF A3`) and its size (≤ 50 MB). A file that
 * fails is deleted. One that passes gets its content type, a long cache
 * lifetime and a Firebase download token, and its token URL — built exactly
 * as for images — is returned.
 */

import { randomUUID } from "node:crypto";
import { bucket } from "@/lib/firebase-admin";
import { IMAGE_CACHE_CONTROL, downloadUrl } from "./image-server";
import { MAX_VIDEO_BYTES, type VideoType } from "./video-client";

/** Only names a client may create (and `introVideoPath` makes). */
export const INTRO_VIDEO_PATH =
  /^intros\/videos\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(mp4|webm)$/;

export function isIntroVideoPath(path: unknown): path is string {
  return typeof path === "string" && INTRO_VIDEO_PATH.test(path);
}

/** MP4 (`ftyp` at offset 4) or WebM (`1A 45 DF A3`), by bytes; anything else is null. */
export function detectVideoType(bytes: Uint8Array): VideoType | null {
  if (bytes.length >= 8 && bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70) return "video/mp4";
  if (bytes.length >= 4 && bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) return "video/webm";
  return null;
}

export type RegisterResult =
  | { ok: true; url: string }
  | { ok: false; code: "video_not_found" | "bad_video_type" | "video_too_large" };

/** Checks an uploaded intro video and, if it passes, makes it servable. `path` must already match `INTRO_VIDEO_PATH`. */
export async function registerIntroVideo(path: string): Promise<RegisterResult> {
  const target = bucket();
  const file = target.file(path);
  const [exists] = await file.exists();
  if (!exists) return { ok: false, code: "video_not_found" };

  const [head] = await file.download({ start: 0, end: 15 });
  const type = detectVideoType(new Uint8Array(head));
  if (!type) {
    await file.delete({ ignoreNotFound: true });
    return { ok: false, code: "bad_video_type" };
  }

  const [meta] = await file.getMetadata();
  if (Number(meta.size) > MAX_VIDEO_BYTES) {
    await file.delete({ ignoreNotFound: true });
    return { ok: false, code: "video_too_large" };
  }

  const token = randomUUID();
  await file.setMetadata({
    contentType: type,
    cacheControl: IMAGE_CACHE_CONTROL,
    metadata: { firebaseStorageDownloadTokens: token },
  });
  return { ok: true, url: downloadUrl(target.name, path, token) };
}

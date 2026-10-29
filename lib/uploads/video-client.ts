/**
 * M6.2 C6b — intro video checks in the browser (plan §2A). Pure: no DOM, no
 * Firebase. The server re-checks every upload by its bytes and size
 * (`lib/uploads/video-server.ts`), and `storage.rules` limits what a client may
 * create, so nothing here is a security boundary.
 */

/** The most a video may weigh (plan §2A). */
export const MAX_VIDEO_BYTES = 50 * 1024 * 1024;

export const VIDEO_TYPES = ["video/mp4", "video/webm"] as const;
export type VideoType = (typeof VIDEO_TYPES)[number];

export const VIDEO_EXTENSION: Record<VideoType, "mp4" | "webm"> = {
  "video/mp4": "mp4",
  "video/webm": "webm",
};

const EXTENSION_TYPE: Record<string, VideoType> = { mp4: "video/mp4", webm: "video/webm" };

function extensionOf(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot === -1 ? "" : name.slice(dot + 1).toLowerCase();
}

/**
 * The type to upload as: by MIME type, or by the extension when the browser
 * reports none. Null for anything but MP4 or WebM.
 */
export function videoTypeOf(file: { name: string; type: string }): VideoType | null {
  const type = file.type.toLowerCase();
  if (type === "") return EXTENSION_TYPE[extensionOf(file.name)] ?? null;
  return (VIDEO_TYPES as readonly string[]).includes(type) ? (type as VideoType) : null;
}

/** MP4 or WebM, at most 50 MB; the type is checked before the size. */
export function checkVideoFile(file: { name: string; type: string; size: number }):
  | { ok: true; type: VideoType }
  | { ok: false; reason: "wrong_type" | "too_large" } {
  const type = videoTypeOf(file);
  if (!type) return { ok: false, reason: "wrong_type" };
  if (file.size > MAX_VIDEO_BYTES) return { ok: false, reason: "too_large" };
  return { ok: true, type };
}

/** Where a new intro video goes: `intros/videos/{uuid}.{mp4|webm}` (the only path `storage.rules` allows). */
export function introVideoPath(uuid: string, type: VideoType): string {
  return `intros/videos/${uuid}.${VIDEO_EXTENSION[type]}`;
}

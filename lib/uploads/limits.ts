/**
 * M6.2 CR-1 — image limits shared by the browser and the server (plan §2, Q2).
 * No imports, so both sides can use it.
 */

/** What the browser accepts from the device, before resizing. */
export const MAX_INPUT_BYTES = 20 * 1024 * 1024;

/** What the server stores, after the browser has resized the photo. */
export const MAX_UPLOAD_BYTES = 2 * 1024 * 1024;

/** The longest side after resizing. */
export const MAX_IMAGE_SIDE = 1200;

/** The only types ever stored. */
export const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export type ImageType = (typeof IMAGE_TYPES)[number];

/** The file extension for each stored type; never taken from the uploaded file name. */
export const IMAGE_EXTENSION: Record<ImageType, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

/** Upload kinds and their folders: `products/…`, `intros/…`. */
export const UPLOAD_KINDS = ["product", "intro"] as const;
export type UploadKind = (typeof UPLOAD_KINDS)[number];

export function isUploadKind(value: unknown): value is UploadKind {
  return typeof value === "string" && (UPLOAD_KINDS as readonly string[]).includes(value);
}

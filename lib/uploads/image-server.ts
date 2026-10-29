/**
 * M6.2 CR-1 — server side of image uploads (plan §2, SI-19).
 *
 * Files are written only here, with the Admin SDK, after a check of their bytes;
 * `storage.rules` denies every client read and write. Each file gets a Firebase
 * download token, and pages show it through its download-token URL.
 *
 * Object paths are `{kind}s/{yyyy-mm}/{uuid}.{ext}`: the month is UTC, and the
 * extension comes from the detected type, never from the uploaded file name. The
 * path doesn't depend on the product, so creating and editing work the same way.
 */

import { randomUUID } from "node:crypto";
import { bucket, db } from "@/lib/firebase-admin";
import { IMAGE_EXTENSION, MAX_UPLOAD_BYTES, type ImageType, type UploadKind } from "./limits";

/** Long-lived: an object's name never changes meaning, because a new upload always gets a new name. */
export const IMAGE_CACHE_CONTROL = "public, max-age=31536000, immutable";

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function startsWith(bytes: Uint8Array, signature: readonly number[], offset = 0): boolean {
  if (bytes.length < offset + signature.length) return false;
  return signature.every((b, i) => bytes[offset + i] === b);
}

/** JPEG (FF D8 FF), PNG (its 8-byte signature) or WebP ("RIFF" + "WEBP" at offset 8); anything else is null. */
export function detectImageType(bytes: Uint8Array): ImageType | null {
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (startsWith(bytes, PNG_SIGNATURE)) return "image/png";
  if (startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) && startsWith(bytes, [0x57, 0x45, 0x42, 0x50], 8)) return "image/webp";
  return null;
}

/** The content check the route runs: type by bytes first, then the 2 MB limit. */
export function checkImageBytes(bytes: Uint8Array):
  | { ok: true; type: ImageType }
  | { ok: false; code: "bad_image_type" | "image_too_large" } {
  const type = detectImageType(bytes);
  if (!type) return { ok: false, code: "bad_image_type" };
  if (bytes.length > MAX_UPLOAD_BYTES) return { ok: false, code: "image_too_large" };
  return { ok: true, type };
}

/**
 * The Firebase Storage download endpoint, as `getDownloadURL` (firebase-admin)
 * builds it: the Storage emulator when `STORAGE_EMULATOR_HOST` (or
 * `FIREBASE_STORAGE_EMULATOR_HOST`) is set, otherwise the real service.
 */
export function storageEndpoint(): string {
  if (process.env.STORAGE_EMULATOR_HOST) return process.env.STORAGE_EMULATOR_HOST.replace(/\/+$/, "");
  if (process.env.FIREBASE_STORAGE_EMULATOR_HOST) return `http://${process.env.FIREBASE_STORAGE_EMULATOR_HOST}`;
  return "https://firebasestorage.googleapis.com";
}

/**
 * `…/v0/b/{bucket}/o/{encoded path}?alt=media&token={token}` — the same shape
 * firebase-admin's `getDownloadURL` returns. It is built here rather than with
 * `getDownloadURL` because that call re-reads the metadata through the Firebase
 * endpoint: one more round trip, and on the Storage emulator it is refused by
 * the deny-all `storage.rules` (verified in C2), while the token URL works on both.
 */
export function downloadUrl(bucketName: string, path: string, token: string): string {
  return `${storageEndpoint()}/v0/b/${bucketName}/o/${encodeURIComponent(path)}?alt=media&token=${token}`;
}

function monthFolder(now: Date): string {
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
}

/** Writes the bytes and returns the download-token URL. The caller has already run `checkImageBytes`. */
export async function storeImage(
  kind: UploadKind,
  bytes: Uint8Array,
  type: ImageType,
  now: Date = new Date()
): Promise<{ url: string; path: string }> {
  const target = bucket();
  const path = `${kind}s/${monthFolder(now)}/${randomUUID()}.${IMAGE_EXTENSION[type]}`;
  const token = randomUUID();
  await target.file(path).save(Buffer.from(bytes), {
    resumable: false,
    contentType: type,
    metadata: {
      contentType: type,
      cacheControl: IMAGE_CACHE_CONTROL,
      metadata: { firebaseStorageDownloadTokens: token },
    },
  });
  return { url: downloadUrl(target.name, path, token), path };
}

/** Only names `storeImage` creates: a known folder, a month, a UUID and a known extension. */
const OBJECT_PATH =
  /^(products|intros)\/\d{4}-(0[1-9]|1[0-2])\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$/;

/**
 * The object path of a download URL from **our** bucket, or null for anything
 * else: another host or bucket, a malformed URL, or a path `storeImage` could
 * not have written.
 */
export function parseOurUrl(url: unknown, bucketName: string = bucket().name): string | null {
  if (typeof url !== "string" || url.length > 2048) return null;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.origin !== new URL(storageEndpoint()).origin) return null;
  const match = /^\/v0\/b\/([^/]+)\/o\/([^/]+)$/.exec(parsed.pathname);
  if (!match) return null;
  let bucketPart: string;
  let path: string;
  try {
    bucketPart = decodeURIComponent(match[1]);
    path = decodeURIComponent(match[2]);
  } catch {
    return null;
  }
  if (bucketPart !== bucketName) return null;
  return OBJECT_PATH.test(path) ? path : null;
}

/**
 * Deletes a replaced product image (plan §2): only one of ours under
 * `products/`, and only when no product's `imageUrl` still equals it. A file
 * that is already gone counts as deleted, so a retry is harmless.
 */
export async function deleteIfUnreferenced(url: unknown): Promise<"deleted" | "not_ours" | "in_use"> {
  const target = bucket();
  const path = parseOurUrl(url, target.name);
  if (!path || !path.startsWith("products/")) return "not_ours";

  const references = await db.collection("products").where("imageUrl", "==", url).count().get();
  if (references.data().count > 0) return "in_use";

  await target.file(path).delete({ ignoreNotFound: true });
  return "deleted";
}

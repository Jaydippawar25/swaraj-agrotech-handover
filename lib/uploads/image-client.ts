/**
 * M6.2 CR-1 — image handling in the browser (plan §2; UX spec §2.2.2).
 *
 * The pure helpers (file check, resize target, output type) have no DOM and are
 * unit-tested in `tests/m62.image-client.test.ts`. `resizeImage` uses Canvas and
 * runs only in the browser; C4's image field calls it. The server re-checks
 * every upload by its bytes (`lib/uploads/image-server.ts`), so nothing here is
 * a security boundary.
 */

import { IMAGE_TYPES, MAX_IMAGE_SIDE, MAX_INPUT_BYTES, MAX_UPLOAD_BYTES, type ImageType } from "./limits";

/** Why a chosen file can't be used. Each maps to one message in the UX spec copy table. */
export type FileCheckFailure = "wrong_type" | "heic" | "too_large";

const EXTENSIONS: Record<string, ImageType> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
};

function extensionOf(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot === -1 ? "" : name.slice(dot + 1).toLowerCase();
}

/**
 * JPEG, PNG or WebP by MIME type, falling back to the extension only when the
 * browser reports no type (some systems leave WebP untyped). HEIC/HEIF gets its
 * own reason, because the message differs. The type is checked before the size.
 */
export function checkImageFile(file: { name: string; type: string; size: number }):
  | { ok: true }
  | { ok: false; reason: FileCheckFailure } {
  const type = file.type.toLowerCase();
  const ext = extensionOf(file.name);

  if (type === "image/heic" || type === "image/heif" || ext === "heic" || ext === "heif") {
    return { ok: false, reason: "heic" };
  }
  const typeOk = type === "" ? ext in EXTENSIONS : (IMAGE_TYPES as readonly string[]).includes(type);
  if (!typeOk) return { ok: false, reason: "wrong_type" };
  if (file.size > MAX_INPUT_BYTES) return { ok: false, reason: "too_large" };
  return { ok: true };
}

/**
 * The size to draw at: the long side at most `maxSide`, the aspect ratio kept,
 * never upscaled, and never below 1 × 1.
 */
export function resizeTarget(width: number, height: number, maxSide: number = MAX_IMAGE_SIDE): { width: number; height: number } {
  if (!(width > 0) || !(height > 0)) throw new RangeError("Image dimensions must be positive.");
  const longSide = Math.max(width, height);
  if (longSide <= maxSide) return { width: Math.round(width), height: Math.round(height) };
  const scale = maxSide / longSide;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

/** WebP where the browser can encode it, otherwise JPEG (older iPhones). */
export function chooseOutputType(canEncodeWebp: boolean): "image/webp" | "image/jpeg" {
  return canEncodeWebp ? "image/webp" : "image/jpeg";
}

/**
 * How to decode: honour the photo's EXIF orientation, so a phone picture taken
 * upright stays upright after resizing.
 */
export function decodeOptions(): ImageBitmapOptions {
  return { imageOrientation: "from-image" };
}

/**
 * JPEG has no transparency: transparent PNG areas would come out black, so the
 * canvas is filled white first. WebP keeps transparency.
 */
export function needsOpaqueBackground(type: string): boolean {
  return type === "image/jpeg";
}

/** The background a JPEG is drawn on (canvas data, not a UI colour). */
const OPAQUE_BACKGROUND = "#ffffff";

/** Encoder quality: the first try, and one lower retry if the result is still over the server limit. */
export const OUTPUT_QUALITY = 0.85;
export const RETRY_QUALITY = 0.7;

/** The browser couldn't decode the file (HEIC on most desktop browsers, or a damaged file). */
export class ImageDecodeError extends Error {
  constructor() {
    super("This photo's format can't be opened here.");
    this.name = "ImageDecodeError";
  }
}

/** The re-encoded photo is still over the server's limit. */
export class ImageTooLargeError extends Error {
  constructor() {
    super("This photo is too large to upload.");
    this.name = "ImageTooLargeError";
  }
}

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

/**
 * Browser only. Decodes `file` (with `decodeOptions`), draws it at
 * `resizeTarget` size and re-encodes it as WebP, or as JPEG on a white
 * background where WebP can't be encoded (`toBlob` then returns PNG, which is
 * detected by the blob's type). Throws `ImageDecodeError` when the browser can't
 * read the file, and `ImageTooLargeError` if even the retry is over
 * `MAX_UPLOAD_BYTES`.
 */
export async function resizeImage(file: Blob): Promise<Blob> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, decodeOptions());
  } catch {
    throw new ImageDecodeError();
  }

  try {
    const { width, height } = resizeTarget(bitmap.width, bitmap.height);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) throw new ImageDecodeError();
    const draw = (type: string) => {
      context.clearRect(0, 0, width, height);
      if (needsOpaqueBackground(type)) {
        context.fillStyle = OPAQUE_BACKGROUND;
        context.fillRect(0, 0, width, height);
      }
      context.drawImage(bitmap, 0, 0, width, height);
    };

    draw("image/webp");
    const webp = await canvasToBlob(canvas, "image/webp", OUTPUT_QUALITY);
    const type = chooseOutputType(webp?.type === "image/webp");
    if (type !== "image/webp") draw(type);
    let blob = type === "image/webp" ? webp : await canvasToBlob(canvas, type, OUTPUT_QUALITY);
    if (blob && blob.size > MAX_UPLOAD_BYTES) blob = await canvasToBlob(canvas, type, RETRY_QUALITY);
    if (!blob) throw new ImageDecodeError();
    if (blob.size > MAX_UPLOAD_BYTES) throw new ImageTooLargeError();
    return blob;
  } finally {
    bitmap.close();
  }
}

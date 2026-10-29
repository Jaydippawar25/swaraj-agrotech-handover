import { NextResponse } from "next/server";
import { hasAnyRole, loadCaller, type Role } from "@/lib/server-guards";
import { imageUploadEnabled } from "@/lib/uploads/flags";
import { isUploadKind, MAX_UPLOAD_BYTES, type UploadKind } from "@/lib/uploads/limits";
import { checkImageBytes, deleteIfUnreferenced, storeImage } from "@/lib/uploads/image-server";

/**
 * M6.2 CR-1 — product and intro image uploads (plan §2, SI-19).
 *
 * POST /api/admin/images?kind=product|intro   multipart, one `file` field
 *   1. the switch: off → 503 `upload_not_enabled`, before anything else is read;
 *   2. an active caller (`loadCaller`: 401 without a valid token, 403 suspended or no profile);
 *   3. `kind`: unknown → 400 `invalid_kind`; `product` needs admin or superadmin,
 *      `intro` superadmin (403 `forbidden`);
 *   4. size: a `Content-Length` over the limit → 413 before reading, and the body
 *      is read with the same cap whatever the header says;
 *   5. content, by magic bytes: not JPEG/PNG/WebP → 400 `bad_image_type`, over
 *      2 MB → 413 `image_too_large`;
 *   6. stored → 201 `{ url }`. No bucket configured → 500 `storage_not_configured`.
 *
 * DELETE /api/admin/images   JSON `{ url }` — removes a replaced product image
 *   switch off → 204 with no effect; admin or superadmin; not one of ours under
 *   `products/` → 400 `not_our_image`; still used by a product → 409
 *   `image_in_use`; deleted or already gone → 204.
 *
 * There is no Firestore write here, so there is no transaction for SI-7's
 * in-transaction re-read: the active-caller check is `loadCaller`, made on every
 * request immediately before the Storage call.
 *
 * Error bodies are `{ error: <code>, message }`, the shape plan §2 names.
 */

/** Room for the multipart boundaries and headers around one file. */
const MAX_BODY_BYTES = MAX_UPLOAD_BYTES + 64 * 1024;

const KIND_ROLES: Record<UploadKind, readonly Role[]> = {
  product: ["admin", "superadmin"],
  intro: ["superadmin"],
};

function fail(status: number, code: string, message: string) {
  return NextResponse.json({ error: code, message }, { status });
}

function isStorageNotConfigured(error: unknown): boolean {
  return (error as { code?: unknown } | null)?.code === "storage_not_configured";
}

/** The body, or null once it passes `max` bytes (the rest is never read). */
async function readBodyCapped(request: Request, max: number): Promise<Uint8Array<ArrayBuffer> | null> {
  if (!request.body) return new Uint8Array(0);
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const body = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}

const TOO_LARGE = "The photo is larger than 2 MB after resizing.";

export async function POST(request: Request) {
  if (!imageUploadEnabled()) {
    return fail(503, "upload_not_enabled", "Photo upload is not enabled.");
  }

  const caller = await loadCaller(request);
  if (!caller.ok) return caller.response;

  const kind = new URL(request.url).searchParams.get("kind");
  if (!isUploadKind(kind)) {
    return fail(400, "invalid_kind", "kind must be product or intro.");
  }
  if (!hasAnyRole(caller.profile.roles, KIND_ROLES[kind])) {
    return fail(
      403,
      "forbidden",
      kind === "intro" ? "Only a superadmin can upload intro images." : "Only an admin can upload product images."
    );
  }

  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) {
    return fail(413, "image_too_large", TOO_LARGE);
  }
  const body = await readBodyCapped(request, MAX_BODY_BYTES);
  if (!body) return fail(413, "image_too_large", TOO_LARGE);

  let form: FormData;
  try {
    form = await new Response(body, {
      headers: { "content-type": request.headers.get("content-type") ?? "" },
    }).formData();
  } catch {
    return fail(400, "invalid_form", "Send the photo as multipart form data.");
  }
  const files = form.getAll("file");
  const file = files[0];
  if (files.length !== 1 || typeof file === "string") {
    return fail(400, "missing_file", "Send exactly one photo in the file field.");
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  const checked = checkImageBytes(bytes);
  if (!checked.ok) {
    return checked.code === "bad_image_type"
      ? fail(400, "bad_image_type", "Only JPEG, PNG and WebP photos can be uploaded.")
      : fail(413, "image_too_large", TOO_LARGE);
  }

  try {
    const { url } = await storeImage(kind, bytes, checked.type);
    return NextResponse.json({ url }, { status: 201 });
  } catch (error: unknown) {
    if (isStorageNotConfigured(error)) {
      return fail(500, "storage_not_configured", "Photo storage is not configured on the server.");
    }
    console.error("POST /api/admin/images failed:", error);
    return fail(500, "upload_failed", "The photo could not be stored.");
  }
}

export async function DELETE(request: Request) {
  if (!imageUploadEnabled()) {
    return new Response(null, { status: 204 });
  }

  const caller = await loadCaller(request);
  if (!caller.ok) return caller.response;
  if (!hasAnyRole(caller.profile.roles, KIND_ROLES.product)) {
    return fail(403, "forbidden", "Only an admin can remove product images.");
  }

  let url: unknown;
  try {
    url = ((await request.json()) as { url?: unknown } | null)?.url;
  } catch {
    return fail(400, "invalid_body", "Send JSON with the image url.");
  }

  try {
    const result = await deleteIfUnreferenced(url);
    if (result === "not_ours") {
      return fail(400, "not_our_image", "Only product photos uploaded here can be removed.");
    }
    if (result === "in_use") {
      return fail(409, "image_in_use", "A product still uses this photo.");
    }
    return new Response(null, { status: 204 });
  } catch (error: unknown) {
    if (isStorageNotConfigured(error)) {
      return fail(500, "storage_not_configured", "Photo storage is not configured on the server.");
    }
    console.error("DELETE /api/admin/images failed:", error);
    return fail(500, "delete_failed", "The photo could not be removed.");
  }
}

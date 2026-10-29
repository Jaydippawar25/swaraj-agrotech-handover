/**
 * M6.4 E2 — the product body `POST /api/admin/products` and
 * `PATCH /api/admin/products/[id]` accept (plan §2.2). Pure: the routes check
 * the body with it before any read, and the tests call it directly.
 *
 * Products are written by the server only from M6.4 (the rules deny every
 * client write, X3), so this is where SI-13 (integer paise) and SI-29 (an
 * integer GST rate) are enforced. `createdBy`, `createdAt`, `updatedAt` and
 * `updatedBy` are never accepted: the route sets them.
 *
 * M6.4 E3a (plan §2.3, SI-30): a product has `sizes` (1–10, each with its own
 * price) instead of one `pricePaise`, which is no longer accepted. The shape is
 * checked here; the route then gives new sizes their ids, checks a sent id is
 * one of the product's sizes, and derives `fromPricePaise`.
 */

import { isValidGstBp } from "@/lib/gst";
import { parseSizesInput, type SizeInput } from "@/lib/catalogue/sizes";

export const PRODUCT_NAME_MAX = 120;
export const PRODUCT_CATEGORY_MAX = 60;
export const PRODUCT_IMAGE_URL_MAX = 2048;

export interface ProductFields {
  name: string;
  category: string;
  imageUrl: string;
  active: boolean;
  gstBp: number;
  sizes: SizeInput[];
}

const FIELDS = ["name", "category", "imageUrl", "active", "gstBp", "sizes"] as const;
type Field = (typeof FIELDS)[number];

export type ProductInputResult<T> = { ok: true; value: T } | { ok: false; field: Field | null; error: string };

function checkField(field: Field, value: unknown): { ok: true; value: unknown } | { ok: false; error: string } {
  switch (field) {
    case "name":
    case "category": {
      const max = field === "name" ? PRODUCT_NAME_MAX : PRODUCT_CATEGORY_MAX;
      const label = field === "name" ? "Name" : "Category";
      if (typeof value !== "string" || value.trim().length === 0) return { ok: false, error: `${label} is required.` };
      if (value.trim().length > max) return { ok: false, error: `${label} must be ${max} characters or fewer.` };
      return { ok: true, value: value.trim() };
    }
    case "imageUrl":
      if (typeof value !== "string" || value.trim().length > PRODUCT_IMAGE_URL_MAX) {
        return { ok: false, error: "The photo address isn't valid." };
      }
      return { ok: true, value: value.trim() };
    case "active":
      return typeof value === "boolean" ? { ok: true, value } : { ok: false, error: "active must be true or false." };
    case "gstBp":
      return isValidGstBp(value) ? { ok: true, value } : { ok: false, error: "Enter a GST rate from 0 to 100." };
    case "sizes": {
      const sizes = parseSizesInput(value);
      return sizes.ok ? { ok: true, value: sizes.value } : { ok: false, error: sizes.error };
    }
  }
}

/** Rejects anything but a plain object holding only the known fields. */
function knownObject(body: unknown): { ok: true; obj: Record<string, unknown> } | { ok: false; field: null; error: string } {
  if (typeof body !== "object" || body === null || Array.isArray(body)) return { ok: false, field: null, error: "Invalid request" };
  const obj = body as Record<string, unknown>;
  const unknownKey = Object.keys(obj).find((k) => !(FIELDS as readonly string[]).includes(k));
  if (unknownKey !== undefined) return { ok: false, field: null, error: "Invalid request" };
  return { ok: true, obj };
}

/** A new product: every field required. */
export function parseProductCreate(body: unknown): ProductInputResult<ProductFields> {
  const known = knownObject(body);
  if (!known.ok) return known;
  const out: Record<string, unknown> = {};
  for (const field of FIELDS) {
    const checked = checkField(field, known.obj[field]);
    if (!checked.ok) return { ok: false, field, error: checked.error };
    out[field] = checked.value;
  }
  return { ok: true, value: out as unknown as ProductFields };
}

/** An update: any non-empty subset of the fields, each checked like create. */
export function parseProductUpdate(body: unknown): ProductInputResult<Partial<ProductFields>> {
  const known = knownObject(body);
  if (!known.ok) return known;
  const present = FIELDS.filter((f) => f in known.obj);
  if (present.length === 0) return { ok: false, field: null, error: "Invalid request" };
  const out: Record<string, unknown> = {};
  for (const field of present) {
    const checked = checkField(field, known.obj[field]);
    if (!checked.ok) return { ok: false, field, error: checked.error };
    out[field] = checked.value;
  }
  return { ok: true, value: out as Partial<ProductFields> };
}

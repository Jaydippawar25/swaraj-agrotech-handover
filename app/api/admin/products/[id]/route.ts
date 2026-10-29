import { NextResponse } from "next/server";
import { auth, db, FieldValue } from "@/lib/firebase-admin";
import { callerErrorResponse, loadCaller, requireActiveCallerInTxn } from "@/lib/server-guards";
import { parseProductUpdate } from "@/lib/catalogue/product-input";
import { fromPricePaise, resolveSizes, type ProductSize } from "@/lib/catalogue/sizes";
import { BASE_PRICE_ERRORS, storedBasePrices, withReady } from "@/lib/catalogue/base-prices";

/** A document id from the path: a non-empty string of at most 128 characters, no "/". */
const isId = (value: unknown): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= 128 && !value.includes("/");

class ProductNotFound extends Error {}

/** M6.4 E3a: a sent size id that isn't one of the product's sizes (400). */
class InvalidSizes extends Error {}

/** v0.7.0: an admin sent a base price (403, nothing written). */
class SuperadminOnly extends Error {}

/** v0.7.0: a selling price below the size's stored base price (400, nothing written). */
class BelowBasePrice extends Error {}

/** Whether two base-price maps hold the same sizes at the same prices. */
function sameBases(a: Readonly<Record<string, unknown>>, b: Readonly<Record<string, number>>): boolean {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((k) => Object.hasOwn(b, k) && a[k] === b[k]);
}

/**
 * PATCH /api/admin/products/[id] — update a catalogue product (M6.4 E2, plan §2.2).
 *
 * Any non-empty subset of the product fields, each validated as on create
 * (SI-13, SI-29); `createdBy` and `createdAt` can't be changed. Order: the
 * token (401), the id and the body (400, before any read), the caller
 * pre-check, then one transaction: the caller as an active admin or superadmin
 * (SI-7), then the product (404 if it doesn't exist), then the one write.
 *
 * M6.4 E3a (plan §2.3, SI-30): `sizes` replaces the whole list. A size that
 * keeps its id must be one of the product's current sizes; a size without an
 * id gets a new one; a removed size's id is never reused. Saving sizes
 * derives `fromPricePaise` and removes the legacy `pricePaise` (Q30).
 *
 * v0.7.0 (SI-35): a size may carry its base price only when the caller is an
 * active superadmin, re-checked in the transaction (SI-7); from an admin it is
 * 403 "Only the superadmin can set base prices." When `sizes` is sent, the
 * transaction reads `productCosts/{id}` after the product: a size without a
 * sent base keeps its stored one, a removed size loses it, and a selling price
 * below the stored base is 400 "This price is below the size's base price.
 * Ask the superadmin." Each size's `ready` is set from the result, and
 * `productCosts` is written in the same transaction when it changes. The
 * base price itself never goes on the product.
 */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;

    const authHeader = request.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    try {
      await auth.verifyIdToken(authHeader.split("Bearer ")[1]);
    } catch {
      return NextResponse.json({ error: "Invalid token" }, { status: 401 });
    }

    if (!isId(id)) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    }
    const parsed = parseProductUpdate(body);
    if (!parsed.ok) {
      return NextResponse.json({ error: parsed.error, code: "INVALID_PRODUCT", field: parsed.field }, { status: 400 });
    }
    const setsBase = parsed.value.sizes?.some((s) => s.basePricePaise !== undefined) ?? false;

    // Fast-fail pre-check. The authoritative check is inside the transaction (SI-7).
    const caller = await loadCaller(request);
    if (!caller.ok) return caller.response;
    if (!caller.profile.roles.some((r) => r === "admin" || r === "superadmin")) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    if (setsBase && !caller.profile.roles.includes("superadmin")) {
      return NextResponse.json({ error: BASE_PRICE_ERRORS.superadminOnly, code: "SUPERADMIN_ONLY" }, { status: 403 });
    }

    const ref = db.collection("products").doc(id);
    const costsRef = db.collection("productCosts").doc(id);
    await db.runTransaction(async (t) => {
      // SI-7: first read in the transaction, before the product and the write.
      const profile = await requireActiveCallerInTxn(t, caller.uid, { roles: ["admin", "superadmin"] });
      if (setsBase && !profile.roles.includes("superadmin")) throw new SuperadminOnly();
      const snap = await t.get(ref);
      if (!snap.exists) throw new ProductNotFound();
      const { sizes: sizesInput, ...fields } = parsed.value;
      const update: Record<string, unknown> = { ...fields, updatedAt: FieldValue.serverTimestamp(), updatedBy: caller.uid };
      let costsWrite: Record<string, number> | null = null;
      if (sizesInput !== undefined) {
        // v0.7.0: the stored base prices, read after the product and before any write.
        const costsSnap = await t.get(costsRef);
        const rawSizes = costsSnap.exists ? costsSnap.data()?.sizes : undefined;
        const stored = storedBasePrices(costsSnap.exists ? costsSnap.data() : undefined);

        const existing = Array.isArray(snap.data()?.sizes) ? (snap.data()!.sizes as ProductSize[]) : [];
        const sizes = resolveSizes(sizesInput, existing);
        if (!sizes.ok) throw new InvalidSizes(sizes.error);

        // A sent base replaces the stored one; otherwise a kept size keeps its
        // own, which its selling price may not go below; a removed size loses it.
        const bases: Record<string, number> = {};
        sizes.value.forEach((size, i) => {
          const sent = sizesInput[i].basePricePaise;
          if (sent !== undefined) {
            bases[size.id] = sent;
          } else if (Object.hasOwn(stored, size.id)) {
            if (size.pricePaise < stored[size.id]) throw new BelowBasePrice();
            bases[size.id] = stored[size.id];
          }
        });

        update.sizes = withReady(sizes.value, bases);
        update.fromPricePaise = fromPricePaise(sizes.value);
        update.pricePaise = FieldValue.delete();
        const unchanged =
          typeof rawSizes === "object" && rawSizes !== null && !Array.isArray(rawSizes)
            ? sameBases(rawSizes as Record<string, unknown>, bases)
            : Object.keys(bases).length === 0;
        if (!unchanged) costsWrite = bases;
      }
      t.update(ref, update);
      if (costsWrite !== null) {
        t.set(costsRef, { sizes: costsWrite, updatedAt: FieldValue.serverTimestamp(), updatedBy: caller.uid });
      }
    });

    return NextResponse.json({ id });
  } catch (error: unknown) {
    if (error instanceof ProductNotFound) {
      return NextResponse.json({ error: "Product not found" }, { status: 404 });
    }
    if (error instanceof InvalidSizes) {
      return NextResponse.json({ error: error.message, code: "INVALID_PRODUCT", field: "sizes" }, { status: 400 });
    }
    if (error instanceof SuperadminOnly) {
      return NextResponse.json({ error: BASE_PRICE_ERRORS.superadminOnly, code: "SUPERADMIN_ONLY" }, { status: 403 });
    }
    if (error instanceof BelowBasePrice) {
      return NextResponse.json({ error: BASE_PRICE_ERRORS.belowBase, code: "BELOW_BASE_PRICE", field: "sizes" }, { status: 400 });
    }
    const mapped = callerErrorResponse(error);
    if (mapped) return mapped;
    console.error("PATCH /api/admin/products/[id] error:", error);
    return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 });
  }
}

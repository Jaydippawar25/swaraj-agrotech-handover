import { NextResponse } from "next/server";
import { auth, db, FieldValue } from "@/lib/firebase-admin";
import { callerErrorResponse, loadCaller, requireActiveCallerInTxn } from "@/lib/server-guards";
import { parseProductCreate } from "@/lib/catalogue/product-input";
import { fromPricePaise, resolveSizes } from "@/lib/catalogue/sizes";
import { BASE_PRICE_ERRORS, withReady } from "@/lib/catalogue/base-prices";

/** v0.7.0: an admin sent a base price (403, nothing written). */
class SuperadminOnly extends Error {}

/**
 * POST /api/admin/products — create a catalogue product (M6.4 E2, plan §2.2).
 *
 * Products are written by the server only (the rules deny every client write,
 * X3), so the body is validated here: SI-13 (integer paise) and SI-29 (an
 * integer GST rate, 0–10000 bp). Order: the token (401), the body (400, before
 * any read), the caller pre-check, then one transaction that re-reads the
 * caller as an active admin or superadmin (SI-7) before the one write.
 * `createdBy`, `createdAt`, `updatedAt` and `updatedBy` are set here, never
 * taken from the body.
 *
 * M6.4 E3a (plan §2.3, SI-30): the body carries `sizes` (no `pricePaise`).
 * Every size gets a server-made id (a sent id is refused: a new product has
 * none), and `fromPricePaise` is derived as the lowest size price.
 *
 * v0.7.0 (SI-35): a size may carry its base price only when the caller is an
 * active superadmin, re-checked in the transaction (SI-7); from an admin it is
 * 403 "Only the superadmin can set base prices." The base prices go only into
 * the server-only `productCosts/{id}`, written in the same transaction; the
 * product keeps each size's `ready` (it has a base price), never the value.
 */
export async function POST(request: Request) {
  try {
    const authHeader = request.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    try {
      await auth.verifyIdToken(authHeader.split("Bearer ")[1]);
    } catch {
      return NextResponse.json({ error: "Invalid token" }, { status: 401 });
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    }
    const parsed = parseProductCreate(body);
    if (!parsed.ok) {
      return NextResponse.json({ error: parsed.error, code: "INVALID_PRODUCT", field: parsed.field }, { status: 400 });
    }
    const { sizes: sizesInput, ...fields } = parsed.value;
    const sizes = resolveSizes(sizesInput, []);
    if (!sizes.ok) {
      return NextResponse.json({ error: sizes.error, code: "INVALID_PRODUCT", field: "sizes" }, { status: 400 });
    }
    // v0.7.0: the base prices sent, by the new sizes' ids (resolveSizes keeps the order).
    const bases: Record<string, number> = {};
    sizesInput.forEach((s, i) => {
      if (s.basePricePaise !== undefined) bases[sizes.value[i].id] = s.basePricePaise;
    });
    const setsBase = Object.keys(bases).length > 0;

    // Fast-fail pre-check. The authoritative check is inside the transaction (SI-7).
    const caller = await loadCaller(request);
    if (!caller.ok) return caller.response;
    if (!caller.profile.roles.some((r) => r === "admin" || r === "superadmin")) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    if (setsBase && !caller.profile.roles.includes("superadmin")) {
      return NextResponse.json({ error: BASE_PRICE_ERRORS.superadminOnly, code: "SUPERADMIN_ONLY" }, { status: 403 });
    }

    const ref = db.collection("products").doc();
    await db.runTransaction(async (t) => {
      // SI-7: first read in the transaction, before the write.
      const profile = await requireActiveCallerInTxn(t, caller.uid, { roles: ["admin", "superadmin"] });
      if (setsBase && !profile.roles.includes("superadmin")) throw new SuperadminOnly();
      t.set(ref, {
        ...fields,
        sizes: withReady(sizes.value, bases),
        fromPricePaise: fromPricePaise(sizes.value),
        createdBy: caller.uid,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
        updatedBy: caller.uid,
      });
      if (setsBase) {
        t.set(db.collection("productCosts").doc(ref.id), {
          sizes: bases,
          updatedAt: FieldValue.serverTimestamp(),
          updatedBy: caller.uid,
        });
      }
    });

    return NextResponse.json({ id: ref.id });
  } catch (error: unknown) {
    if (error instanceof SuperadminOnly) {
      return NextResponse.json({ error: BASE_PRICE_ERRORS.superadminOnly, code: "SUPERADMIN_ONLY" }, { status: 403 });
    }
    const mapped = callerErrorResponse(error);
    if (mapped) return mapped;
    console.error("POST /api/admin/products error:", error);
    return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 });
  }
}

import { NextResponse } from "next/server";
import { auth, db, FieldValue } from "@/lib/firebase-admin";
import { callerErrorResponse, loadCaller, requireActiveCallerInTxn } from "@/lib/server-guards";
import { findSize, offersMap, parseOffersInput } from "@/lib/catalogue/sizes";

/**
 * M6.4 E3a — a seller's offers for one product (plan §2.3, SI-30).
 *
 * `PUT /api/me/listings/[productId]` `{ offers: [{ sizeId, packSize, availablePacks, active }] }`
 * writes the caller's whole listing `productListings/{productId}_{uid}`: one
 * offer per size, each a pack of 1–100 with stock in packs. A price is never
 * accepted: a pack costs the catalogue size price × the pack quantity.
 * `PATCH` `{ active }` pauses or resumes the listing.
 *
 * Order (plan §2.6): the token (401), the id and the body (400, before any
 * read), the caller pre-check, then one transaction: the caller as an active
 * client (SI-7), the product, the listing, then the one write. These replace
 * the browser writes; `firestore.rules` denies every client write to listings.
 */

const isId = (value: unknown): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= 128 && !value.includes("/");

class ListingRefusal extends Error {
  constructor(readonly status: number, readonly code: string, message: string) {
    super(message);
    this.name = "ListingRefusal";
  }
}

type Checked = { ok: true; productId: string; body: Record<string, unknown> } | { ok: false; response: NextResponse };

/** The token, the product id and a JSON object body, before any read. */
async function checkRequest(request: Request, params: Promise<{ productId: string }>): Promise<Checked> {
  const { productId } = await params;
  const authHeader = request.headers.get("Authorization");
  if (!authHeader?.startsWith("Bearer ")) {
    return { ok: false, response: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  }
  try {
    await auth.verifyIdToken(authHeader.split("Bearer ")[1]);
  } catch {
    return { ok: false, response: NextResponse.json({ error: "Invalid token" }, { status: 401 }) };
  }
  const invalid = { ok: false as const, response: NextResponse.json({ error: "Invalid request" }, { status: 400 }) };
  if (!isId(productId)) return invalid;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return invalid;
  }
  if (typeof body !== "object" || body === null || Array.isArray(body)) return invalid;
  return { ok: true, productId, body: body as Record<string, unknown> };
}

function refusalResponse(error: unknown): NextResponse {
  if (error instanceof ListingRefusal) {
    return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
  }
  const mapped = callerErrorResponse(error);
  if (mapped) return mapped;
  console.error("/api/me/listings error:", error);
  return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 });
}

export async function PUT(request: Request, { params }: { params: Promise<{ productId: string }> }) {
  try {
    const checked = await checkRequest(request, params);
    if (!checked.ok) return checked.response;
    const { productId, body } = checked;
    if (Object.keys(body).some((k) => k !== "offers")) {
      return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    }
    const offers = parseOffersInput(body.offers);
    if (!offers.ok) {
      return NextResponse.json({ error: offers.error, code: "INVALID_OFFERS" }, { status: 400 });
    }

    // Fast-fail pre-check. The authoritative check is inside the transaction (SI-7).
    const caller = await loadCaller(request);
    if (!caller.ok) return caller.response;
    if (!caller.profile.roles.includes("client")) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const listingRef = db.collection("productListings").doc(`${productId}_${caller.uid}`);
    await db.runTransaction(async (t) => {
      // SI-7: the caller first, an active client, before any other read and the write.
      const profile = await requireActiveCallerInTxn(t, caller.uid, { roles: ["client"] });

      const productSnap = await t.get(db.collection("products").doc(productId));
      if (!productSnap.exists) throw new ListingRefusal(404, "PRODUCT_NOT_FOUND", "Product not found.");
      const product = productSnap.data()!;
      if (product.active !== true) throw new ListingRefusal(400, "PRODUCT_INACTIVE", "This product isn't sold right now.");
      if (offers.value.some((o) => findSize(product, o.sizeId) === null)) {
        throw new ListingRefusal(400, "UNKNOWN_SIZE", "That size isn't one of this product's sizes.");
      }

      const listingSnap = await t.get(listingRef);
      const existing = listingSnap.exists ? listingSnap.data()! : null;

      // The whole listing: the seller's name and sponsor from their profile (as
      // the old create rule required), and only the offers sent.
      t.set(listingRef, {
        productId,
        sellerId: caller.uid,
        sellerName: profile.name ?? "",
        sponsorId: profile.sponsorId ?? null,
        active: existing ? existing.active === true : true,
        offers: offersMap(offers.value),
        createdAt: existing?.createdAt ?? FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
    });

    return NextResponse.json({ id: listingRef.id });
  } catch (error: unknown) {
    return refusalResponse(error);
  }
}

export async function PATCH(request: Request, { params }: { params: Promise<{ productId: string }> }) {
  try {
    const checked = await checkRequest(request, params);
    if (!checked.ok) return checked.response;
    const { productId, body } = checked;
    if (Object.keys(body).length !== 1 || typeof body.active !== "boolean") {
      return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    }
    const active = body.active;

    const caller = await loadCaller(request);
    if (!caller.ok) return caller.response;
    if (!caller.profile.roles.includes("client")) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const listingRef = db.collection("productListings").doc(`${productId}_${caller.uid}`);
    await db.runTransaction(async (t) => {
      await requireActiveCallerInTxn(t, caller.uid, { roles: ["client"] });
      const productSnap = await t.get(db.collection("products").doc(productId));
      if (!productSnap.exists) throw new ListingRefusal(404, "PRODUCT_NOT_FOUND", "Product not found.");
      // Resuming needs a product still on sale; pausing is always allowed.
      if (active && productSnap.data()?.active !== true) {
        throw new ListingRefusal(400, "PRODUCT_INACTIVE", "This product isn't sold right now.");
      }
      const listingSnap = await t.get(listingRef);
      if (!listingSnap.exists) throw new ListingRefusal(404, "LISTING_NOT_FOUND", "You don't sell this product yet.");
      t.update(listingRef, { active, updatedAt: FieldValue.serverTimestamp() });
    });

    return NextResponse.json({ id: listingRef.id });
  } catch (error: unknown) {
    return refusalResponse(error);
  }
}

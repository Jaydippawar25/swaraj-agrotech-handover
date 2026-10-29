import { auth } from "@/lib/firebase";
import type { OfferInput } from "@/lib/catalogue/sizes";

/**
 * A seller's listing writes, shared by the catalogue (M6.2 CR-2).
 *
 * M6.4 E3a (plan §2.3, SI-30): the browser no longer writes `productListings`
 * (the rules deny it, X7). Every change goes through
 * `PUT /api/me/listings/[productId]` (the offers: one pack quantity and stock
 * per size, never a price) and `PATCH` (pause or resume), which check
 * everything on the server. Every screen uses the offers dialog
 * (`ListingOffersDialog`, M6.4 E3b), so the E3a Standard-only helpers are gone.
 */
export function listingId(productId: string, uid: string): string {
  return `${productId}_${uid}`;
}

/** Calls the listings route as the signed-in user; throws with the server's message on a refusal. */
async function send(method: "PUT" | "PATCH", productId: string, body: Record<string, unknown>): Promise<void> {
  const token = await auth?.currentUser?.getIdToken();
  if (!token) throw new Error("You are not signed in.");
  const res = await fetch(`/api/me/listings/${encodeURIComponent(productId)}`, {
    method,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(typeof data.error === "string" ? data.error : "Couldn't save your listing. Please try again.");
  }
}

/** Saves the caller's offers for a product (the whole listing). */
export function saveListingOffers(productId: string, offers: OfferInput[]): Promise<void> {
  return send("PUT", productId, { offers });
}

/** Pauses or resumes the caller's listing. */
export function setListingActive(productId: string, active: boolean): Promise<void> {
  return send("PATCH", productId, { active });
}

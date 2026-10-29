import { NextResponse } from "next/server";
import { db } from "@/lib/firebase-admin";
import { loadCaller } from "@/lib/server-guards";
import { storedBasePrices } from "@/lib/catalogue/base-prices";
import type { ProductSize } from "@/lib/types";

/** A document id from the path: a non-empty string of at most 128 characters, no "/". */
const isId = (value: unknown): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= 128 && !value.includes("/");

/** Never cached: the base prices are private (SI-35). */
const PRIVATE = { "Cache-Control": "private, no-store" };

const reply = (body: Record<string, unknown>, status = 200) => NextResponse.json(body, { status, headers: PRIVATE });

/**
 * GET /api/admin/products/[id]/base-prices — v0.7.0 (SI-35): a product's
 * private base prices, `{ sizes: { [sizeId]: basePricePaise } }`, for the
 * superadmin's product form. Only an active superadmin (SI-7 for a privileged
 * read): no token 401, anyone else 403, a suspended superadmin 403. Only the
 * product's current sizes are returned. Writes nothing.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const caller = await loadCaller(request);
    if (!caller.ok) {
      const body = (await caller.response.json()) as Record<string, unknown>;
      return reply(body, caller.response.status);
    }
    if (!caller.profile.roles.includes("superadmin")) return reply({ error: "Forbidden" }, 403);
    if (!isId(id)) return reply({ error: "Invalid request" }, 400);

    const productSnap = await db.collection("products").doc(id).get();
    if (!productSnap.exists) return reply({ error: "Product not found" }, 404);
    const costsSnap = await db.collection("productCosts").doc(id).get();

    const stored = storedBasePrices(costsSnap.exists ? costsSnap.data() : undefined);
    const sizeIds = Array.isArray(productSnap.data()?.sizes) ? (productSnap.data()!.sizes as ProductSize[]).map((s) => s?.id) : [];
    const sizes: Record<string, number> = {};
    for (const sizeId of sizeIds) {
      if (typeof sizeId === "string" && Object.hasOwn(stored, sizeId)) sizes[sizeId] = stored[sizeId];
    }
    return reply({ sizes });
  } catch (error: unknown) {
    console.error("GET /api/admin/products/[id]/base-prices error:", error);
    return reply({ error: "Something went wrong. Please try again." }, 500);
  }
}

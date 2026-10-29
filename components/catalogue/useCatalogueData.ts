"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { collection, getDocs, limit, onSnapshot, orderBy, query, where } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { useAuth } from "@/components/AuthProvider";
import { PRODUCT_CAP, type CatalogueProduct, type ListingState, type StatsByProduct } from "@/lib/catalogue/view";
import { fromPricePaise } from "@/lib/catalogue/sizes";
import type { ListingOffer, ProductSize } from "@/lib/types";

/**
 * M6.2 CR-2 — the catalogue page's data (UX spec §2.3, §2.3.8).
 *
 * - products: `products where active == true orderBy createdAt desc limit 501`
 *   (index `products (active ASC, createdAt DESC)`), one read; more than 500
 *   means the cap notice;
 * - the caller's listings: a live listener on `productListings where sellerId == uid`,
 *   the query `/store` uses, so a second tab or `/store` stays in step;
 * - stats: `GET /api/catalogue/stats`. They "settle" on success, on failure,
 *   or after 5 s (approval change 1): the grid waits for that, so its order
 *   never jumps when stats arrive.
 *
 * M6.4 E3b: a product carries its sizes and their lowest price; a listing its
 * offers (one per size, packs in stock).
 */

/** A product's sizes as stored, keeping only well-formed entries with a price above 0. */
function sizesOf(value: unknown): ProductSize[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (s): s is ProductSize =>
      typeof s === "object" && s !== null && typeof s.id === "string" && typeof s.label === "string" && Number.isInteger(s.pricePaise) && s.pricePaise > 0
  );
}

/** A listing's offers map, or {} when it has none. */
function offersOf(value: unknown): Record<string, ListingOffer> {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, ListingOffer>) : {};
}

const STATS_SETTLE_MS = 5000;

export type StatsState =
  | { status: "loading" }
  | { status: "ready"; products: StatsByProduct; computedAtMillis: number }
  | { status: "failed" };

type Load<T> = { status: "loading" } | { status: "ready"; value: T } | { status: "error"; message: string };

function millisOf(value: unknown): number | null {
  const ts = value as { toMillis?: () => number } | null | undefined;
  return ts && typeof ts.toMillis === "function" ? ts.toMillis() : null;
}

export function useCatalogueData() {
  const { user, profile } = useAuth();
  const uid = user?.uid;

  const [productsLoad, setProductsLoad] = useState<Load<{ products: CatalogueProduct[]; capped: boolean }>>({ status: "loading" });
  const [listingsLoad, setListingsLoad] = useState<Load<Map<string, ListingState>>>({ status: "loading" });
  const [stats, setStats] = useState<StatsState>({ status: "loading" });
  const [settleTimedOut, setSettleTimedOut] = useState(false);
  const [attempt, setAttempt] = useState(0);

  // Products: one read.
  useEffect(() => {
    if (!uid) return;
    let cancelled = false;
    void (async () => {
      await Promise.resolve();
      if (cancelled) return;
      if (!db) {
        setProductsLoad({ status: "error", message: "Database not connected." });
        return;
      }
      setProductsLoad({ status: "loading" });
      try {
        const snap = await getDocs(
          query(collection(db, "products"), where("active", "==", true), orderBy("createdAt", "desc"), limit(PRODUCT_CAP + 1))
        );
        if (cancelled) return;
        const products: CatalogueProduct[] = snap.docs.slice(0, PRODUCT_CAP).map((d) => {
          const data = d.data();
          const sizes = sizesOf(data.sizes);
          return {
            id: d.id,
            name: typeof data.name === "string" ? data.name : "",
            category: typeof data.category === "string" ? data.category : "",
            fromPricePaise: fromPricePaise(sizes),
            sizes,
            createdAtMillis: millisOf(data.createdAt),
            imageUrl: typeof data.imageUrl === "string" ? data.imageUrl : "",
          };
        });
        setProductsLoad({ status: "ready", value: { products, capped: snap.docs.length > PRODUCT_CAP } });
      } catch (err) {
        console.error("Catalogue products failed:", err);
        if (!cancelled) setProductsLoad({ status: "error", message: "The products could not be read. Check your connection." });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [uid, attempt]);

  // The caller's listings: live.
  useEffect(() => {
    if (!uid || !db) return;
    const unsubscribe = onSnapshot(
      query(collection(db, "productListings"), where("sellerId", "==", uid)),
      (snap) => {
        const map = new Map<string, ListingState>();
        snap.forEach((d) => {
          const data = d.data();
          const offers = offersOf(data.offers);
          map.set(String(data.productId), data.active === false ? { kind: "paused", listingId: d.id, offers } : { kind: "listed", listingId: d.id, offers });
        });
        setListingsLoad({ status: "ready", value: map });
      },
      (err) => {
        console.error("Catalogue listings failed:", err);
        setListingsLoad({ status: "error", message: "Your listings could not be read. Check your connection." });
      }
    );
    return () => unsubscribe();
  }, [uid, attempt]);

  // Stats: the API, plus the 5 s settle timer.
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      if (!cancelled) setSettleTimedOut(true);
    }, STATS_SETTLE_MS);
    void (async () => {
      await Promise.resolve();
      if (cancelled) return;
      setStats({ status: "loading" });
      setSettleTimedOut(false);
      try {
        const token = await user.getIdToken();
        const res = await fetch("/api/catalogue/stats", { headers: { Authorization: `Bearer ${token}` } });
        const body = (await res.json()) as { computedAt?: string; products?: StatsByProduct };
        if (cancelled) return;
        const computedAtMillis = body.computedAt ? Date.parse(body.computedAt) : Number.NaN;
        if (!res.ok || !body.products || Number.isNaN(computedAtMillis)) throw new Error(`stats ${res.status}`);
        setStats({ status: "ready", products: body.products, computedAtMillis });
      } catch (err) {
        console.error("Catalogue stats failed:", err);
        if (!cancelled) setStats({ status: "failed" });
      }
    })();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [user, attempt]);

  const listingOf = useCallback(
    (productId: string): ListingState =>
      (listingsLoad.status === "ready" ? listingsLoad.value.get(productId) : undefined) ?? { kind: "none" },
    [listingsLoad]
  );

  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  const statsSettled = stats.status !== "loading" || settleTimedOut;

  return useMemo(
    () => ({
      uid,
      profile,
      products: productsLoad,
      listings: listingsLoad,
      listingOf,
      stats,
      statsSettled,
      retry,
    }),
    [uid, profile, productsLoad, listingsLoad, listingOf, stats, statsSettled, retry]
  );
}

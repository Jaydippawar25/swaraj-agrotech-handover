"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { getDoc, doc } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { Button } from "@/components/ui/Button";
import { useAuth } from "@/components/AuthProvider";
import { useCart } from "@/components/CartProvider";
import { ProductImage } from "@/components/ProductImage";
import { formatCataloguePaise } from "@/lib/catalogue-price";
import { gstMetaLine } from "@/lib/gst";
import { findOffer, findSize, isValidSizePrice } from "@/lib/catalogue/sizes";
import { useLanguage } from "@/components/LanguageProvider";
import {
  buildRows,
  createRunGuard,
  detailKey,
  hasInvalidItems as rowsHaveInvalidItems,
  hasRowError,
  lineMeta,
  linePackSize,
  lineSizeId,
  listingIdOf,
  missingDetailKeys,
  rowProblem,
  sumRowsPaise,
  MAX_LINE_PACKS,
  type CartDetailCache,
  type CartItemDetails,
  type CartRow,
} from "@/lib/cart-view";

/**
 * M6.4 E3b (UX §2.5): each line is a size in packs: "{size} · Pack of {N}",
 * "{packs} × {₹pack}" and the line total, "Incl. {gst}% GST" when the rate is
 * above 0. A line whose pack the seller changed, or whose size is no longer
 * sold, is shown like a price change or an unavailable item, and blocks
 * checkout. The stepper changes packs.
 */
function problemText(row: CartRow): string {
  switch (rowProblem(row)) {
    case "unavailable":
      return "This item is no longer available from this seller.";
    case "sizeGone":
      return "This size is no longer sold.";
    case "packChanged":
      return `The seller changed this pack to ${row.currentPackSize}. Remove it and add it again.`;
    default:
      return `Price changed to ${formatCataloguePaise(row.currentPricePaise || 0)}.`;
  }
}

export default function CartPage() {
  const router = useRouter();
  const { user } = useAuth();
  const { t } = useLanguage();
  const { cart, loading: cartLoading, updateQty, clearCart } = useCart();

  const items = useMemo(() => cart?.items ?? [], [cart]);

  /**
   * Product and listing details, cached by `productId_sellerId` (M5.1c §4.16).
   *
   * The effect below depends on this, which is deliberate and terminates: a run
   * only ever adds the keys it was missing, so the next pass finds nothing to
   * fetch and stops. Writes go through the functional updater, so an in-flight
   * run can never merge into a stale copy.
   */
  const [detailCache, setDetailCache] = useState<CartDetailCache>({});

  /** Invalidates in-flight fetches, so a slow earlier run can't overwrite a later one. */
  const runGuardRef = useRef(createRunGuard());

  /** Once details have landed once, later cart changes never show the page spinner. */
  const [firstDetailsDone, setFirstDetailsDone] = useState(false);

  /** Rows with a write in flight, and the last error for a row, both by detail key. */
  const [pendingKeys, setPendingKeys] = useState<Record<string, true>>({});
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (items.length === 0) return;

    const runId = runGuardRef.current.next();
    const missing = missingDetailKeys(items, detailCache);

    if (missing.length === 0) {
      let settled = false;
      void Promise.resolve().then(() => {
        if (!settled) setFirstDetailsDone(true);
      });
      return () => {
        settled = true;
      };
    }

    let cancelled = false;
    const itemByKey = new Map(items.map((item) => [detailKey(item), item]));

    void (async () => {
      const fetched = await Promise.all(
        missing.map(async (key) => {
          const item = itemByKey.get(key);
          const details: CartItemDetails = {};
          try {
            if (db && item) {
              const [prodSnap, listSnap] = await Promise.all([
                getDoc(doc(db, "products", item.productId)),
                getDoc(doc(db, "productListings", listingIdOf(item))),
              ]);
              const sizeId = lineSizeId(item);
              let sizeOnSale = true;
              if (prodSnap.exists()) {
                const size = findSize(prodSnap.data(), sizeId);
                details.productName = prodSnap.data().name;
                details.productImageUrl = prodSnap.data().imageUrl;
                details.currentActive = prodSnap.data().active;
                details.gstBp = prodSnap.data().gstBp;
                details.currentPricePaise =
                  size && isValidSizePrice(size.pricePaise)
                    ? size.pricePaise * linePackSize(item)
                    : Number.NaN;
                if (!size) sizeOnSale = false;
              }
              details.listingActive = listSnap.exists() ? listSnap.data().active : false;
              if (listSnap.exists()) {
                const offer = findOffer(listSnap.data(), sizeId);
                if (!offer || offer.active !== true) sizeOnSale = false;
                else details.currentPackSize = offer.packSize;
              }
              details.sizeAvailable = sizeOnSale;
            }
          } catch (e) {
            console.error("Error fetching details for cart item", e);
          }
          return [key, details] as const;
        })
      );

      if (cancelled || !runGuardRef.current.isCurrent(runId)) return;

      setDetailCache((prev) => {
        const next = { ...prev };
        for (const [key, details] of fetched) next[key] = details;
        return next;
      });
      setFirstDetailsDone(true);
    })();

    return () => {
      cancelled = true;
    };
  }, [items, detailCache]);

  const rows = useMemo(() => buildRows(items, detailCache), [items, detailCache]);

  const groupedBySeller = useMemo(() => {
    const groups: Record<string, { sellerName: string; items: CartRow[] }> = {};
    rows.forEach((row) => {
      if (!groups[row.sellerId]) {
        groups[row.sellerId] = { sellerName: row.sellerName, items: [] };
      }
      groups[row.sellerId].items.push(row);
    });
    return groups;
  }, [rows]);

  const cartGrandTotal = useMemo(() => sumRowsPaise(rows), [rows]);
  const itemCount = rows.length;

  const detailsPending = useMemo(() => rows.some((row) => row.detailsPending), [rows]);

  const hasInvalidItems = useMemo(
    () => rowsHaveInvalidItems(rows.filter((row) => !row.detailsPending)),
    [rows]
  );

  const selfItems = useMemo(
    () => rows.filter((row) => user?.uid && row.sellerId === user.uid),
    [rows, user]
  );

  const runRowAction = useCallback(async (key: string, action: () => Promise<void>) => {
    setPendingKeys((prev) => ({ ...prev, [key]: true }));
    setRowErrors((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
    try {
      await action();
    } catch (e) {
      console.error("Cart update failed", e);
      setRowErrors((prev) => ({
        ...prev,
        [key]: "Couldn't update this item. Please try again.",
      }));
    } finally {
      setPendingKeys((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
    }
  }, []);

  if (cartLoading || (!firstDetailsDone && items.length > 0)) {
    return (
      <div className="sw-cart-page flex items-center justify-center min-h-100">
        <div className="w-8 h-8 rounded-full border-2 border-border border-t-primary animate-spin" />
      </div>
    );
  }

  return (
    <div className="sw-cart-page animate-[sw-fade-in_220ms_ease-out]">
      {/* Top sunlit green farm panorama hero with curved grass + sprout crest */}
      <div className="sw-cart-hero-bg" aria-hidden="true">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/images/client-home-hero.jpg"
          alt=""
          className="sw-home-hero-img"
        />
        <div className="sw-home-hero-fade" />
        <svg
          className="sw-cart-hero-sprout"
          viewBox="0 0 1200 96"
          preserveAspectRatio="none"
        >
          <defs>
            <linearGradient id="swCartWaveGreen" x1="560" y1="60" x2="1120" y2="20" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#A6E064" stopOpacity="0.45" />
              <stop offset="50%" stopColor="#65B83E" stopOpacity="0.72" />
              <stop offset="100%" stopColor="#267D29" stopOpacity="0.85" />
            </linearGradient>
          </defs>
          <path
            d="M420 96 C620 92 760 44 960 56 C1065 62 1140 76 1200 66 L1200 96 Z"
            fill="url(#swCartWaveGreen)"
          />
          <path
            className="sw-products-hero-wave-fill"
            d="M0 96 L0 88 C380 92 670 68 920 74 C1050 78 1135 88 1200 82 L1200 96 Z"
          />
        </svg>
        <svg className="sw-cart-sprout-icon hidden sm:block" viewBox="0 0 64 64" fill="none">
          <path d="M32 56 C32 41 32 30 33 18" stroke="#2D842A" strokeWidth="3.2" strokeLinecap="round" />
          <path d="M32 32 C17 26 9 14 11 5 C23 7 33 17 32 32 Z" fill="#6EC446" />
          <path d="M33 28 C44 20 55 12 57 4 C45 4 34 13 33 28 Z" fill="#2A8228" />
        </svg>
      </div>

      <div className="relative z-10 w-full max-w-270 mx-auto px-4 md:px-[clamp(16px,3vw,32px)] pt-4 md:pt-5 pb-10">
        {/* Cart Hero Title Row */}
        <div className="flex items-center gap-3.5 mb-4">
          <div className="sw-cart-hero-icon" aria-hidden="true">
            <svg
              width="22"
              height="22"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.9"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <circle cx="9" cy="20" r="1.2" fill="currentColor" />
              <circle cx="18" cy="20" r="1.2" fill="currentColor" />
              <path d="M2 3h3l2.2 11.2a2 2 0 0 0 2 1.6h8.8a2 2 0 0 0 1.9-1.5L21 7H6.2" />
            </svg>
          </div>
          <div className="min-w-0">
            <h1 className="sw-cart-title">{t("Your Cart")}</h1>
            <p className="sw-home-welcome-sub text-label">
              {t("Review your items and proceed to checkout.")}
            </p>
          </div>
        </div>

        {!cart || cart.items.length === 0 ? (
          <div className="sw-cart-seller-card p-12 text-center">
            <h2 className="text-lg font-semibold text-text mb-2">Your cart is empty</h2>
            <p className="text-text-secondary mb-6">Looks like you haven&apos;t added anything yet.</p>
            <Link href="/products" className="no-underline">
              <Button variant="primary">Browse Products</Button>
            </Link>
          </div>
        ) : (
          <div className="flex flex-col gap-3.5">
            {Object.entries(groupedBySeller).map(([sellerId, group]) => {
              const sellerTotal = sumRowsPaise(group.items);

              return (
                <div key={sellerId} className="sw-cart-seller-card">
                  {/* Seller Header Bar */}
                  <div className="sw-cart-seller-header">
                    <span className="sw-cart-seller-avatar" aria-hidden="true">
                      <svg
                        width="15"
                        height="15"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <circle cx="12" cy="8" r="4" />
                        <path d="M5 20a7 7 0 0 1 14 0" />
                      </svg>
                    </span>
                    <span className="font-semibold text-label text-text">
                      Seller: {group.sellerName}
                    </span>
                  </div>

                  {/* Seller Line Items */}
                  <div>
                    {group.items.map((item, idx) => {
                      const hasError = !item.detailsPending && hasRowError(item);
                      const isPending = Boolean(pendingKeys[item.key]);
                      const rowError = rowErrors[item.key];

                      return (
                        <div
                          key={item.key}
                          role="group"
                          aria-label={[
                            item.productName || "Product",
                            item.sizeLabel,
                            item.sizeLabel ? `pack of ${linePackSize(item)}` : null,
                            `${item.qty} ${item.qty === 1 ? "pack" : "packs"}`,
                            hasError ? null : formatCataloguePaise(item.pricePaiseSnapshot * item.qty),
                          ]
                            .filter(Boolean)
                            .join(", ")}
                          aria-busy={isPending || undefined}
                          className={`px-4 py-3 sm:px-5 sm:py-3.5 flex flex-col md:flex-row md:items-center gap-4 transition-opacity duration-fast ease-out ${
                            idx !== 0 ? "border-t border-border" : ""
                          } ${hasError ? "bg-danger/5" : ""} ${isPending ? "opacity-60" : ""}`}
                        >
                          <div className="flex items-center gap-3.5 flex-1 min-w-0">
                            <ProductImage
                              src={item.productImageUrl || ""}
                              alt={item.productName || "Product"}
                              className="w-16 h-16 rounded-xl bg-surface-muted shrink-0"
                            />
                            <div className="flex flex-col min-w-0">
                              <h3 className="m-0 font-bold text-body text-text truncate">
                                {item.productName || "Unknown Product"}
                              </h3>
                              {lineMeta(item) && (
                                <div className="text-meta text-text-secondary">
                                  {lineMeta(item)}
                                </div>
                              )}

                              {hasError ? (
                                <div className="text-danger text-label mt-0.5 font-medium">
                                  {problemText(item)}
                                </div>
                              ) : (
                                <div className="text-text font-semibold text-label tabular-nums mt-0.5">
                                  {formatCataloguePaise(item.pricePaiseSnapshot)}
                                  {item.qty > 1 && (
                                    <span className="text-meta font-normal text-text-muted ml-1.5">
                                      × {item.qty}
                                    </span>
                                  )}
                                </div>
                              )}
                              {gstMetaLine(item.gstBp) && (
                                <div className="text-meta text-text-muted">
                                  {gstMetaLine(item.gstBp)}
                                </div>
                              )}

                              {rowError && (
                                <div role="alert" className="text-danger text-label mt-0.5 font-medium">
                                  {rowError}
                                </div>
                              )}
                            </div>
                          </div>

                          <div className="hidden md:block w-px h-11 bg-border shrink-0" aria-hidden="true" />

                          <div className="flex items-center justify-between md:justify-end gap-6 md:gap-8 shrink-0">
                            <div className="flex flex-col items-center gap-1">
                              <span className="text-meta text-text-secondary font-medium">
                                Quantity
                              </span>
                              <div className="flex items-center gap-2.5">
                                <button
                                  type="button"
                                  className="sw-cart-qty-btn"
                                  aria-label={item.qty > 1 ? "Fewer packs" : "Remove item"}
                                  disabled={isPending}
                                  onClick={() => runRowAction(item.key, () => updateQty(item, item.qty - 1))}
                                >
                                  −
                                </button>
                                <span
                                  className="min-w-5 text-center font-bold text-label text-text tabular-nums"
                                  aria-label={`${item.qty} packs`}
                                >
                                  {item.qty}
                                </span>
                                <button
                                  type="button"
                                  className="sw-cart-qty-btn"
                                  aria-label="More packs"
                                  onClick={() => runRowAction(item.key, () => updateQty(item, item.qty + 1))}
                                  disabled={
                                    hasError || isPending || item.detailsPending || item.qty >= MAX_LINE_PACKS
                                  }
                                >
                                  +
                                </button>
                              </div>
                            </div>

                            <div className="min-w-22 text-right font-sans font-bold text-lg text-text tabular-nums">
                              {hasError ? "—" : formatCataloguePaise(item.pricePaiseSnapshot * item.qty)}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Seller Subtotal Footer */}
                  <div className="sw-cart-seller-footer">
                    <span className="text-meta font-medium text-text-secondary">
                      Seller Subtotal:
                    </span>
                    <span className="font-sans font-bold text-base text-text tabular-nums">
                      {formatCataloguePaise(sellerTotal)}
                    </span>
                  </div>
                </div>
              );
            })}

            {/* Grand Total & Proceed to Checkout Card */}
            <div className="sw-cart-summary-card flex flex-col md:flex-row md:items-center md:justify-between gap-4 mt-0.5">
              <div className="flex items-center justify-between md:justify-start gap-3 flex-wrap">
                <div className="flex items-center gap-2.5">
                  <span className="sw-home-icon-box-sm" aria-hidden="true">
                    <svg
                      width="17"
                      height="17"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.9"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <circle cx="9" cy="20" r="1.2" fill="currentColor" />
                      <circle cx="18" cy="20" r="1.2" fill="currentColor" />
                      <path d="M2 3h3l2.2 11.2a2 2 0 0 0 2 1.6h8.8a2 2 0 0 0 1.9-1.5L21 7H6.2" />
                    </svg>
                  </span>
                  <span className="font-semibold text-label text-text tabular-nums">
                    {itemCount} {itemCount === 1 ? "Item" : "Items"} in Cart
                  </span>
                </div>

                <Button
                  variant="ghost"
                  size="sm"
                  className="text-danger hover:text-danger hover:bg-danger/10"
                  onClick={() => clearCart()}
                >
                  Empty Cart
                </Button>
              </div>

              <div className="hidden md:block w-px h-9 bg-border shrink-0" aria-hidden="true" />

              <div className="flex flex-col sm:flex-row sm:items-center justify-between md:justify-end gap-5">
                <div className="text-center sm:text-right">
                  <div className="text-meta font-medium text-text-secondary">Grand Total</div>
                  <div className="font-sans font-extrabold text-2xl text-text tabular-nums leading-tight">
                    {formatCataloguePaise(cartGrandTotal)}
                  </div>
                </div>

                <button
                  type="button"
                  className="sw-cart-checkout-btn w-full sm:w-auto"
                  disabled={hasInvalidItems || detailsPending || selfItems.length > 0 || cartGrandTotal === 0}
                  onClick={() => router.push("/checkout")}
                >
                  <svg
                    width="17"
                    height="17"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <circle cx="9" cy="20" r="1.2" fill="currentColor" />
                    <circle cx="18" cy="20" r="1.2" fill="currentColor" />
                    <path d="M2 3h3l2.2 11.2a2 2 0 0 0 2 1.6h8.8a2 2 0 0 0 1.9-1.5L21 7H6.2" />
                  </svg>
                  <span>Proceed to Checkout</span>
                  <span aria-hidden="true">→</span>
                </button>
              </div>
            </div>

            {selfItems.length > 0 && (
              <div role="alert" className="text-center text-body text-danger mt-1">
                You can&apos;t buy your own listing. Remove
                {selfItems.length === 1 ? " it" : " them"} to continue.
              </div>
            )}

            {hasInvalidItems && (
              <div className="text-center text-body text-danger mt-1">
                Please remove unavailable, changed or price-changed items to proceed.
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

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

    // Every cart change starts a new run, so anything still in flight is dropped.
    const runId = runGuardRef.current.next();
    const missing = missingDetailKeys(items, detailCache);

    // A quantity change touches no new key: the rows re-render from `cart.items`
    // and nothing is read at all.
    if (missing.length === 0) {
      // Deferred to a microtask, as the other set-state-in-effect fixes in this
      // repository are (B4). It matters only in one corner: if a cart change
      // supersedes the very first fetch and needs nothing new, this is what
      // releases the first-load spinner.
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
                // The pack's catalogue price now (size price × the line's pack).
                // No valid size price → NaN, which reads as "price changed".
                details.currentPricePaise = size && isValidSizePrice(size.pricePaise) ? size.pricePaise * linePackSize(item) : Number.NaN;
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

  /**
   * A row whose details have not arrived cannot be judged yet.
   *
   * Before §4.16 this state was unreachable — the page was a spinner until every
   * item was populated — so excluding pending rows changes nothing that used to
   * render, and stops a newly added item from flashing "no longer available"
   * while its two documents are still in flight. Checkout stays disabled while
   * anything is pending, which is the safe side.
   */
  const detailsPending = useMemo(() => rows.some((row) => row.detailsPending), [rows]);

  const hasInvalidItems = useMemo(
    () => rowsHaveInvalidItems(rows.filter((row) => !row.detailsPending)),
    [rows]
  );

  // P1 (M5.1c §4.11): an item of your own can only be here from before that rule,
  // since your listings are no longer offered to you. Checkout would refuse the
  // whole cart with SELF_PURCHASE, so say so here rather than at the last step.
  const selfItems = useMemo(
    () => rows.filter((row) => user?.uid && row.sellerId === user.uid),
    [rows, user]
  );

  /**
   * Runs one row's write with that row alone marked pending (§4.16).
   *
   * Other rows stay interactive throughout, and the pending mark clears whether
   * the write succeeds or fails. `updateQty` with a quantity below 1 is the
   * provider's remove path, so removal is covered by the same guard.
   */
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
      setRowErrors((prev) => ({ ...prev, [key]: "Couldn't update this item. Please try again." }));
    } finally {
      setPendingKeys((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
    }
  }, []);

  // The full-page state is for the cart itself loading, and for the very first
  // detail fetch before anything has been shown. Never for a later change.
  if (cartLoading || (!firstDetailsDone && items.length > 0)) {
    return (
      <>
        <div className="w-full flex items-center justify-center min-h-100">
          <div className="w-8 h-8 rounded-full border-2 border-border border-t-primary animate-spin"></div>
        </div>
      </>
    );
  }

  return (
    <>
      <div className="p-4 md:p-8 max-w-225 mx-auto animate-[sw-fade-in_220ms_ease-out]">
        <h1 className="text-display font-display font-semibold mb-8">Your Cart</h1>

        {!cart || cart.items.length === 0 ? (
          <div className="p-12 text-center border border-border rounded-2xl bg-surface">
            <h2 className="text-lg font-medium mb-2">Your cart is empty</h2>
            <p className="text-text-secondary mb-6">Looks like you haven&apos;t added anything yet.</p>
            <Link href="/products">
              <Button variant="primary">Browse Products</Button>
            </Link>
          </div>
        ) : (
          <div className="flex flex-col gap-8">
            {Object.entries(groupedBySeller).map(([sellerId, group]) => {
              const sellerTotal = sumRowsPaise(group.items);

              return (
                <div key={sellerId} className="border border-border rounded-2xl bg-surface overflow-hidden">
                  <div className="p-4 bg-surface-muted border-b border-border flex items-center gap-3">
                     <div className="w-8 h-8 rounded-full bg-primary/10 text-primary flex items-center justify-center font-semibold text-meta">
                        {group.sellerName.substring(0, 2).toUpperCase()}
                     </div>
                     <span className="font-semibold text-title">Seller: {group.sellerName}</span>
                  </div>

                  <div className="p-0">
                    {group.items.map((item, idx) => {
                      // A row still waiting for its two documents is not an error.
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
                          ].filter(Boolean).join(", ")}
                          aria-busy={isPending || undefined}
                          className={`p-4 md:p-6 flex flex-col md:flex-row gap-6 transition-opacity duration-fast ease-out ${idx !== 0 ? 'border-t border-border' : ''} ${hasError ? 'bg-danger/5' : ''} ${isPending ? 'opacity-60' : ''}`}
                        >
                          <div className="flex gap-4 flex-1">
                            <ProductImage src={item.productImageUrl || ""} alt={item.productName || "Product"} className="w-20 h-20 rounded-md bg-surface-muted shrink-0" />
                            <div className="flex flex-col">
                               <h3 className="font-medium text-base mb-1">{item.productName || "Unknown Product"}</h3>
                               {lineMeta(item) && <div className="text-meta text-text-secondary">{lineMeta(item)}</div>}

                               {hasError ? (
                                  <div className="text-danger text-label mt-1 font-medium">{problemText(item)}</div>
                               ) : (
                                  <div className="text-text-secondary text-body tabular-nums">
                                    {item.qty} × {formatCataloguePaise(item.pricePaiseSnapshot)}
                                  </div>
                               )}
                               {gstMetaLine(item.gstBp) && <div className="text-meta text-text-muted">{gstMetaLine(item.gstBp)}</div>}

                               {rowError && (
                                  <div role="alert" className="text-danger text-label mt-1 font-medium">
                                    {rowError}
                                  </div>
                               )}
                            </div>
                          </div>

                          <div className="flex items-center justify-between md:justify-end gap-6 md:w-48 shrink-0">
                             <div className="flex flex-col items-center gap-1">
                               <span className="text-meta text-text-secondary">Packs</span>
                               <div className="flex items-center gap-3">
                                  <Button
                                    variant="outline"
                                    className="w-11 h-11 p-0 rounded-full"
                                    aria-label={item.qty > 1 ? "Fewer packs" : "Remove item"}
                                    disabled={isPending}
                                    onClick={() => runRowAction(item.key, () => updateQty(item, item.qty - 1))}
                                  >-</Button>
                                  <span className="min-w-6 text-center font-medium tabular-nums" aria-label={`${item.qty} packs`}>{item.qty}</span>
                                  <Button
                                    variant="outline"
                                    className="w-11 h-11 p-0 rounded-full"
                                    aria-label="More packs"
                                    onClick={() => runRowAction(item.key, () => updateQty(item, item.qty + 1))}
                                    disabled={hasError || isPending || item.detailsPending || item.qty >= MAX_LINE_PACKS}
                                  >+</Button>
                               </div>
                             </div>
                             <div className="font-semibold text-base">
                                {hasError ? "—" : formatCataloguePaise(item.pricePaiseSnapshot * item.qty)}
                             </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <div className="p-4 bg-surface-muted/50 border-t border-border flex justify-end items-center gap-4">
                     <span className="text-body text-text-secondary">Seller Subtotal</span>
                     <span className="text-lg font-semibold">{formatCataloguePaise(sellerTotal)}</span>
                  </div>
                </div>
              );
            })}

            <div className="flex flex-col md:flex-row justify-between items-center gap-6 p-6 border border-border rounded-2xl bg-surface mt-4">
               <Button variant="ghost" className="text-danger hover:text-danger hover:bg-danger/10" onClick={() => clearCart()}>
                  Empty Cart
               </Button>
               <div className="flex flex-col md:flex-row items-center gap-6 w-full md:w-auto">
                 <div className="text-center md:text-right">
                    <div className="text-body text-text-secondary">Grand Total</div>
                    <div className="text-money font-display font-bold text-primary">{formatCataloguePaise(cartGrandTotal)}</div>
                 </div>
                 <Button
                   variant="primary"
                   className="w-full md:w-auto px-10 h-12 text-title rounded-md"
                   disabled={hasInvalidItems || detailsPending || selfItems.length > 0 || cartGrandTotal === 0}
                   onClick={() => router.push('/checkout')}
                 >
                   Proceed to Checkout
                 </Button>
               </div>
            </div>

            {selfItems.length > 0 && (
               <div role="alert" className="text-center text-body text-danger mt-2">
                 You can&apos;t buy your own listing. Remove
                 {selfItems.length === 1 ? " it" : " them"} to continue.
               </div>
            )}

            {hasInvalidItems && (
               <div className="text-center text-body text-danger mt-2">
                 Please remove unavailable, changed or price-changed items to proceed.
               </div>
            )}
          </div>
        )}
      </div>
    </>
  );
}

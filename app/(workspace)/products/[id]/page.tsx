"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { doc, getDoc, collection, query, where, getDocs } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { Product, ProductListing } from "@/lib/types";
import { formatSizesPrice } from "@/lib/catalogue-price";
import { gstMetaLine } from "@/lib/gst";
import { findOffer, findSize } from "@/lib/catalogue/sizes";
import {
  addButtonText,
  clampPacks,
  initialOptionKey,
  initialSellerId,
  maxPacks,
  sellersInStock,
  unitOptions,
  type PickerListing,
} from "@/lib/catalogue/unit-picker";
import { ProductImage } from "@/components/ProductImage";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { LinkButton } from "@/components/ui/LinkButton";
import { EmptyState } from "@/components/ui/EmptyState";
import { Skeleton } from "@/components/ui/Skeleton";
import { useCart } from "@/components/CartProvider";
import { Toast } from "@/components/ui/Toast";
import { useAuth } from "@/components/AuthProvider";
import { PackStepper, stepperNumber } from "@/components/catalogue/PackStepper";
import { SellerChoice, UnitPicker } from "@/components/catalogue/UnitPicker";

/**
 * The buyer's product page.
 *
 * M6.4 E3b (UX §2.4, Option A, Q23; U3, U4): the buyer picks a unit (a size in
 * a pack, from every other seller's offers), then who sells it, then how many
 * packs, and adds it to the cart. Several units → nothing pre-selected; one →
 * pre-selected; one seller for the unit → pre-selected. Prices come from the
 * catalogue (size price × pack), and checkout prices the order again on the
 * server. Before adding, the seller's offer and the size are read again, so a
 * unit that stopped selling while the page was open is refused here first.
 */

export default function ProductDetailPage() {
  const { id } = useParams() as { id: string };
  const router = useRouter();

  const [product, setProduct] = useState<Product | null>(null);
  const [listings, setListings] = useState<PickerListing[]>([]);
  // True when one of this product's active listings is the viewer's own (P1).
  const [hasOwnListing, setHasOwnListing] = useState(false);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notAvailable, setNotAvailable] = useState(false);
  const [reloadNonce, setReloadNonce] = useState(0);

  const { addItem } = useCart();
  const { user, loading: authLoading } = useAuth();
  const [adding, setAdding] = useState(false);
  const [added, setAdded] = useState(false);
  const [toastMessage, setToastMessage] = useState("");

  // The buyer's own choices; the effective selection falls back to U4's default.
  const [chosenKey, setChosenKey] = useState<string | null>(null);
  const [chosenSellerId, setChosenSellerId] = useState<string | null>(null);
  const [qtyText, setQtyText] = useState("1");

  useEffect(() => {
    if (authLoading) return;

    if (!user) {
      router.replace("/login");
      return;
    }

    let cancelled = false;
    async function fetchProductAndListings() {
      if (!db) {
        setError("Database not connected.");
        setLoading(false);
        return;
      }

      try {
        const docSnap = await getDoc(doc(db, "products", id));
        if (cancelled) return;
        if (!docSnap.exists()) {
          setNotAvailable(true);
          setLoading(false);
          return;
        }

        const data = docSnap.data() as Omit<Product, "id">;
        if (data.active === false) {
          setNotAvailable(true);
          setLoading(false);
          return;
        }

        // Active listings for this product.
        const listingsSnap = await getDocs(
          query(collection(db, "productListings"), where("productId", "==", id), where("active", "==", true))
        );
        if (cancelled) return;
        const active: PickerListing[] = [];
        listingsSnap.forEach((d) => {
          const l = d.data() as ProductListing;
          active.push({ id: d.id, sellerId: l.sellerId, sellerName: l.sellerName, sponsorId: l.sponsorId ?? null, active: l.active, offers: l.offers });
        });

        // P1 (M5.1c §4.11): your own listing is not offered to you, because
        // checkout refuses a self-purchase. Supplementary to the server check.
        setHasOwnListing(active.some((l) => l.sellerId === user?.uid));
        setProduct({ id: docSnap.id, ...data });
        setListings(active);
      } catch (err) {
        console.error("Error fetching product:", err);
        if (!cancelled) setError("Couldn't load product. Please refresh and try again.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    fetchProductAndListings();
    return () => {
      cancelled = true;
    };
  }, [id, user, authLoading, router, reloadNonce]);

  const options = useMemo(() => unitOptions(product?.sizes, listings, user?.uid), [product, listings, user]);
  // U4: the buyer's unit while it is still in stock, else the only unit in stock (or none).
  const selectedKey = chosenKey && options.some((o) => o.key === chosenKey && o.inStock) ? chosenKey : initialOptionKey(options);
  const option = options.find((o) => o.key === selectedKey) ?? null;
  const sellers = sellersInStock(option);
  // One seller in stock for the unit → pre-selected; otherwise the buyer chooses.
  const sellerId = chosenSellerId && sellers.some((s) => s.sellerId === chosenSellerId) ? chosenSellerId : initialSellerId(option);
  const seller = sellers.find((s) => s.sellerId === sellerId) ?? null;
  const max = maxPacks(seller);
  const qty = clampPacks(stepperNumber(qtyText) ?? 1, max || 1);

  const refresh = useCallback(() => setReloadNonce((n) => n + 1), []);

  const handleAddToCart = async () => {
    if (!product || !option || !seller || !db || qty < 1) return;
    setAdding(true);
    try {
      // The unit must still be on sale: the size, its price and the seller's offer (UX §2.4).
      const [productSnap, listingSnap] = await Promise.all([
        getDoc(doc(db, "products", product.id)),
        getDoc(doc(db, "productListings", seller.listingId)),
      ]);
      const size = productSnap.exists() && productSnap.data().active !== false ? findSize(productSnap.data(), option.sizeId) : null;
      const offer = listingSnap.exists() && listingSnap.data().active === true ? findOffer(listingSnap.data(), option.sizeId) : null;
      if (
        !size ||
        size.pricePaise !== option.unitPricePaise ||
        !offer ||
        offer.active !== true ||
        offer.packSize !== option.packSize ||
        offer.availablePacks < 1
      ) {
        setToastMessage("This unit is no longer on sale.");
        refresh();
        return;
      }
      await addItem({
        productId: product.id,
        sellerId: seller.sellerId,
        sellerName: seller.sellerName,
        sponsorId: seller.sponsorId,
        sizeId: option.sizeId,
        sizeLabel: option.sizeLabel,
        packSize: option.packSize,
        qty: Math.min(qty, offer.availablePacks),
        pricePaiseSnapshot: option.packPricePaise,
      });
      setAdded(true);
      setToastMessage("Added to cart");
    } catch (e) {
      console.error(e);
      setToastMessage("Couldn't add to cart. Please try again.");
    } finally {
      setAdding(false);
    }
  };

  const gstLine = product ? gstMetaLine(product.gstBp) : null;
  const canAdd = Boolean(option && seller && qty >= 1);

  return (
    <>
      <div className="p-6 md:p-8 max-w-250 mx-auto animate-[sw-fade-in_220ms_ease-out]">
        <div className="mb-6">
          <Link
            href="/products"
            className="inline-flex items-center gap-2 text-body font-medium text-text-secondary hover:text-text transition-colors outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-xs"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="m15 18-6-6 6-6" />
            </svg>
            Back to products
          </Link>
        </div>

        {error ? (
          <div role="alert" className="p-6 bg-[color-mix(in_oklab,var(--danger)_10%,transparent)] border border-[color-mix(in_oklab,var(--danger)_20%,transparent)] rounded-lg text-danger text-body">
            {error}
          </div>
        ) : loading ? (
          <div className="flex flex-col gap-8" aria-busy="true" aria-label="Loading product details">
            <div className="flex flex-col md:flex-row gap-8">
              <Skeleton className="w-full md:w-1/2 aspect-square rounded-xl" />
              <div className="w-full md:w-1/2 pt-2 md:pt-6 flex flex-col gap-4">
                <Skeleton className="w-3/4 h-10 rounded-sm" />
                <Skeleton className="w-1/4 h-8 rounded-sm" />
                <div className="flex gap-3">
                  {[1, 2, 3].map((i) => (
                    <Skeleton key={i} className="w-32 h-24 rounded-md" />
                  ))}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {[1, 2].map((i) => (
                    <Skeleton key={i} className="h-16 rounded-md" />
                  ))}
                </div>
              </div>
            </div>
          </div>
        ) : notAvailable || !product ? (
          <div className="flex flex-col items-center justify-center p-16 bg-surface border border-border rounded-xl text-center mt-4">
            <div className="w-14 h-14 rounded-full bg-surface-muted flex items-center justify-center mb-5 text-text-muted">
              <svg aria-hidden="true" width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="10" />
                <line x1="15" y1="9" x2="9" y2="15" />
              </svg>
            </div>
            <h1 className="text-xl font-display font-semibold text-text m-0">Product not available</h1>
            <p className="text-body text-text-secondary mt-2 mb-0">This product may have been removed or is no longer active.</p>
          </div>
        ) : (
          <div className="flex flex-col md:flex-row gap-8 md:gap-12">
            <div className="w-full md:w-1/2">
              <div className="border border-border rounded-3xl p-2 bg-surface">
                <ProductImage src={product.imageUrl} alt={product.name} className="w-full aspect-square md:aspect-[4/3] rounded-2xl bg-surface-muted" />
              </div>
            </div>

            <div className="w-full md:w-1/2 min-w-0 flex flex-col gap-8 pt-2 md:pt-8">
              <div>
                <h1 className="text-3xl md:text-4xl leading-[1.1] font-display font-semibold text-text m-0 mb-4">{product.name}</h1>
                <div className="flex items-center gap-4">
                  <span className="text-money font-display font-semibold text-text">{formatSizesPrice(product)}</span>
                  <Badge variant="silver">{product.category}</Badge>
                </div>
                {/* M6.4 E2 (UX §2.5, Q26): only when the product's GST is above 0. */}
                {gstLine && <p className="m-0 mt-2 text-meta text-text-muted">{gstLine}</p>}
              </div>

              {options.length === 0 ? (
                <EmptyState
                  title="No sellers are offering this product right now."
                  description={hasOwnListing ? "This is your listing." : undefined}
                />
              ) : (
                <>
                  <UnitPicker
                    options={options}
                    selectedKey={selectedKey}
                    onSelect={(key) => {
                      setChosenKey(key);
                      setChosenSellerId(null);
                      setQtyText("1");
                      setAdded(false);
                    }}
                  />

                  {option && sellers.length > 0 && (
                    <SellerChoice
                      optionKey={option.key}
                      sellers={sellers}
                      selectedSellerId={sellerId}
                      onSelect={(sid) => {
                        setChosenSellerId(sid);
                        setQtyText("1");
                        setAdded(false);
                      }}
                    />
                  )}

                  <div
                    role="region"
                    aria-label="Add to cart"
                    className="sticky bottom-20 md:static z-20 flex flex-col sm:flex-row sm:items-end gap-3 p-3 md:p-0 -mx-3 md:mx-0 rounded-xl md:rounded-none glass md:bg-transparent md:border-0"
                  >
                    <div className="sm:w-48">
                      <PackStepper
                        label="Packs"
                        value={qtyText}
                        onChange={setQtyText}
                        min={1}
                        max={Math.max(1, max)}
                        disabled={!seller || adding}
                        helperText={seller && max <= 5 ? `Only ${max} left` : undefined}
                      />
                    </div>
                    <div className="flex-1 flex flex-col gap-2">
                      <Button variant="primary" className="w-full min-h-11" onClick={handleAddToCart} loading={adding} disabled={!canAdd || adding}>
                        {option && !seller ? "Choose a seller" : addButtonText(option, qty)}
                      </Button>
                      {added && (
                        <LinkButton href="/cart" variant="outline" className="w-full min-h-11">
                          View cart
                        </LinkButton>
                      )}
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        )}
      </div>
      <Toast isOpen={!!toastMessage} title={toastMessage} onClose={() => setToastMessage("")} />
    </>
  );
}

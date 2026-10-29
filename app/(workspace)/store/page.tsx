"use client";

import React, { useState, useEffect } from "react";
import { collection, query, where, onSnapshot, getDocs } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { Product, ProductListing } from "@/lib/types";
import { formatSizesPrice } from "@/lib/catalogue-price";
import { saveListingOffers, setListingActive } from "@/lib/listings-client";
import { offerCellLines, savedToast } from "@/lib/catalogue/offers-form";
import type { OfferInput } from "@/lib/catalogue/sizes";
import { ListingOffersDialog } from "@/components/catalogue/ListingOffersDialog";
import { useAuth } from "@/components/AuthProvider";
import { Table, Thead, Tbody, Tr, Th, Td } from "@/components/ui/Table";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { LinkButton } from "@/components/ui/LinkButton";
import { Skeleton } from "@/components/ui/Skeleton";
import { Toast } from "@/components/ui/Toast";
import { ProductImage } from "@/components/ProductImage";

/**
 * My store (M6.2 CR-2).
 *
 * M6.4 E3b (UX §2.3): the Qty column became Offers ("100 ml · pack of 6 · 10
 * packs", up to 3, then "+2 more"; a size the admin removed reads "No longer
 * sold"); Edit opens the offers dialog; Activate / Deactivate pause and resume
 * through `PATCH /api/me/listings/[productId]`. The browser writes no listing.
 */
interface PopulatedListing extends ProductListing {
  productDetails?: Product;
}

export default function StorePage() {
  const { user, profile, loading: authLoading } = useAuth();
  
  const [listings, setListings] = useState<PopulatedListing[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  
  // Toast
  const [toastMessage, setToastMessage] = useState("");
  
  // The offers dialog (M6.4 E3b), for one listing.
  const [offersListing, setOffersListing] = useState<PopulatedListing | null>(null);
  // The listing whose pause or resume is in flight.
  const [togglingId, setTogglingId] = useState<string | null>(null);

  useEffect(() => {
    if (!authLoading && user && profile && profile.roles.includes('client')) {
      if (!db) {
        // Deferred to a microtask so the first state update is not synchronous
        // inside the effect, and cancelled on unmount. Timing only.
        let cancelled = false;
        void Promise.resolve().then(() => {
          if (cancelled) return;
          setError("Database not connected.");
          setLoading(false);
        });
        return () => {
          cancelled = true;
        };
      }
      
      const q = query(collection(db, "productListings"), where("sellerId", "==", user.uid));
      const unsubscribe = onSnapshot(
        q,
        async (snapshot) => {
          const docs: ProductListing[] = [];
          snapshot.forEach((d) => {
            docs.push({ id: d.id, ...d.data() } as ProductListing);
          });
          
          const populated: PopulatedListing[] = [...docs];

          // One read for the whole catalogue, then map it onto the listings.
          // (A dead loop with an empty body sat here, left from an abandoned
          // per-listing fetch; it did nothing and is removed.)
          const productsSnap = await getDocs(query(collection(db!, "products")));
          const productsMap = new Map<string, Product>();
          productsSnap.forEach(d => {
            productsMap.set(d.id, { id: d.id, ...d.data() } as Product);
          });
          
          for (const listing of populated) {
            listing.productDetails = productsMap.get(listing.productId);
          }
          
          // Sort by creation date
          populated.sort((a, b) => {
             const timeA = (a.createdAt as { toMillis?: () => number })?.toMillis?.() || 0;
             const timeB = (b.createdAt as { toMillis?: () => number })?.toMillis?.() || 0;
             return timeB - timeA;
          });
          
          setListings(populated);
          setLoading(false);
          setError("");
        },
        (err) => {
          console.error("Listings snapshot error:", err);
          setError("Couldn't load listings. Please refresh or check your access.");
          setLoading(false);
        }
      );
      return () => unsubscribe();
    }
  }, [authLoading, user, profile]);

  const saveOffers = async (offers: OfferInput[]) => {
    if (!offersListing) return;
    const name = offersListing.productDetails?.name ?? "Product";
    await saveListingOffers(offersListing.productId, offers);
    setOffersListing(null);
    setToastMessage(savedToast(name, offers));
  };

  const handleToggleActive = async (listing: PopulatedListing) => {
    setTogglingId(listing.id);
    try {
      await setListingActive(listing.productId, !listing.active);
      setToastMessage(listing.active ? "Listing deactivated" : "Listing reactivated");
    } catch (err) {
      console.error(err);
      setToastMessage(err instanceof Error ? err.message : "Failed to update listing status.");
    } finally {
      setTogglingId(null);
    }
  };

  return (
    <>
      <div className="w-full animate-[sw-fade-in_220ms_ease-out]">
        
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 mb-8">
          <div>
            <h1 className="text-2xl font-display font-semibold text-text m-0">My Store</h1>
            <p className="text-body text-text-secondary m-0 mt-1">Manage the products you are selling.</p>
          </div>
          {/* M6.2 CR-2: Add listing opens the catalogue page (UX spec §2.4). */}
          <LinkButton href="/store/catalogue" variant="primary">
            Add listing
          </LinkButton>
        </div>

        {error ? (
          <div className="p-6 bg-[color-mix(in_oklab,var(--danger)_10%,transparent)] border border-[color-mix(in_oklab,var(--danger)_20%,transparent)] rounded-lg text-danger text-body">
            {error}
          </div>
        ) : loading ? (
          <div className="flex flex-col gap-4">
            <Skeleton className="h-12 w-full rounded-md" />
            <Skeleton className="h-12 w-full rounded-md" />
            <Skeleton className="h-12 w-full rounded-md" />
          </div>
        ) : listings.length === 0 ? (
          <div className="flex flex-col items-center justify-center p-12 bg-surface border border-border rounded-lg text-center">
            <div className="w-12 h-12 rounded-full bg-surface-muted flex items-center justify-center mb-4 text-text-muted">
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z" />
                <line x1="7" y1="7" x2="7.01" y2="7" />
              </svg>
            </div>
            <h3 className="text-base font-semibold text-text m-0">No listings yet</h3>
            <p className="text-body text-text-secondary mt-1 mb-5">Choose a product from the catalogue to start selling.</p>
            <LinkButton href="/store/catalogue" variant="primary">
              Add listing
            </LinkButton>
          </div>
        ) : (
          <Table className="w-full">
            <Thead>
              <Tr>
                <Th className="w-16"><span className="sr-only">Image</span></Th>
                <Th>Product</Th>
                <Th>Category</Th>
                <Th align="right">Price</Th>
                <Th>Offers</Th>
                <Th className="w-28">Status</Th>
                <Th align="right">Actions</Th>
              </Tr>
            </Thead>
            <Tbody>
              {listings.map((l) => {
                const p = l.productDetails;
                const cell = offerCellLines(p?.sizes, l.offers);
                return (
                  <Tr key={l.id}>
                    <Td label="Image">
                      {p ? <ProductImage src={p.imageUrl} alt={p.name} className="w-12 h-12 rounded-sm shrink-0" /> : <div className="w-12 h-12 rounded-sm bg-surface-muted" />}
                    </Td>
                    <Td label="Name">
                      <span className="font-medium text-text">{p ? p.name : 'Unknown Product'}</span>
                    </Td>
                    <Td label="Category">
                      <span className="text-text-secondary">{p ? p.category : '-'}</span>
                    </Td>
                    <Td label="Price" align="right">
                      <span className="font-display font-medium text-text">{p ? formatSizesPrice(p) : '-'}</span>
                    </Td>
                    <Td label="Offers">
                      {cell.lines.length === 0 ? (
                        <span className="text-text-muted">No offers yet</span>
                      ) : (
                        <span className="flex flex-col gap-0.5 text-meta text-text tabular-nums">
                          {cell.lines.map((line, i) => (
                            <span key={i} className={line === "No longer sold" ? "text-text-muted" : undefined}>
                              {line}
                            </span>
                          ))}
                          {cell.more > 0 && <span className="text-text-secondary">+{cell.more} more</span>}
                        </span>
                      )}
                    </Td>
                    <Td label="Status">
                      {l.active ? (
                        <Badge variant="success">Active</Badge>
                      ) : (
                        <Badge variant="silver">Inactive</Badge>
                      )}
                    </Td>
                    <Td label="Actions" align="right" className="whitespace-nowrap">
                      <div className="flex justify-end gap-2">
                        <Button
                          variant="ghost"
                          onClick={() => setOffersListing(l)}
                          disabled={!p}
                          className="text-primary hover:text-primary-dark"
                        >
                          Edit
                        </Button>
                        <Button 
                          variant="ghost" 
                          onClick={() => handleToggleActive(l)}
                          loading={togglingId === l.id}
                          disabled={togglingId !== null}
                          className={l.active ? "text-danger hover:text-danger hover:bg-[color-mix(in_oklab,var(--danger)_10%,transparent)]" : "text-text-secondary hover:text-text"}
                        >
                          {l.active ? "Deactivate" : "Activate"}
                        </Button>
                      </div>
                    </Td>
                  </Tr>
                );
              })}
            </Tbody>
          </Table>
        )}

      </div>
      
      {offersListing?.productDetails && (
        <ListingOffersDialog
          productName={offersListing.productDetails.name}
          sizes={offersListing.productDetails.sizes ?? []}
          saved={offersListing.offers ?? {}}
          onSubmit={saveOffers}
          onClose={() => setOffersListing(null)}
        />
      )}

      <Toast isOpen={!!toastMessage} title={toastMessage} onClose={() => setToastMessage("")} />
    </>
  );
}

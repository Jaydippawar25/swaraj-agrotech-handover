"use client";

import React, { useEffect, useState, useMemo } from "react";
import { useRouter } from "next/navigation";
import { doc, getDoc } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { useAuth } from "@/components/AuthProvider";
import { useCart } from "@/components/CartProvider";
import { Button } from "@/components/ui/Button";
import { formatCataloguePaise } from "@/lib/catalogue-price";
import { gstMetaLine } from "@/lib/gst";
import { findOffer, findSize, isValidSizePrice } from "@/lib/catalogue/sizes";
import { lineMeta, linePackSize, lineSizeId, listingIdOf } from "@/lib/cart-view";

/**
 * M6.4 E3b (UX §2.5): every line is a size in packs. A line is valid only when
 * the size is still sold at the same price (× its pack) and the seller still
 * offers it in the same pack; the request names the size and the pack, and
 * the server prices the order again (`POST /api/checkout/init`).
 */
interface ValidatedCartItem {
  productId: string;
  sellerId: string;
  sellerName: string;
  sponsorId: string | null;
  qty: number;
  pricePaiseSnapshot: number;
  sizeId: string;
  sizeLabel?: string;
  packSize: number;
  productName: string;
  gstBp?: number;
}

import { AddressManager } from "@/components/AddressManager";

interface RazorpayHandlerResponse {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}

interface RazorpayOptions {
  key: string;
  amount: number;
  currency: string;
  name: string;
  description: string;
  order_id: string;
  prefill?: { name?: string; email?: string; contact?: string };
  theme?: { color?: string };
  handler: (response: RazorpayHandlerResponse) => void;
  modal?: { ondismiss?: () => void };
}

interface RazorpayInstance {
  open: () => void;
  on: (event: string, cb: (resp: { error?: { description?: string } }) => void) => void;
}

declare global {
  interface Window {
    Razorpay?: new (options: RazorpayOptions) => RazorpayInstance;
  }
}

function loadRazorpayCheckoutScript(): Promise<boolean> {
  if (typeof window === "undefined") return Promise.resolve(false);
  if (window.Razorpay) return Promise.resolve(true);
  return new Promise((resolve) => {
    const existing = document.querySelector('script[src="https://checkout.razorpay.com/v1/checkout.js"]');
    if (existing) {
      existing.addEventListener("load", () => resolve(Boolean(window.Razorpay)));
      existing.addEventListener("error", () => resolve(false));
      return;
    }
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.async = true;
    script.onload = () => resolve(Boolean(window.Razorpay));
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

export default function CheckoutPage() {
  const router = useRouter();
  const { user, profile } = useAuth();
  const { cart, loading: cartLoading, clearCart } = useCart();
  
  const [items, setItems] = useState<ValidatedCartItem[]>([]);
  const [validating, setValidating] = useState(true);
  const [error, setError] = useState("");
  const [placing, setPlacing] = useState(false);
  const [success, setSuccess] = useState(false);
  const [selectedAddressId, setSelectedAddressId] = useState<string>("");
  const [razorpayMockData, setRazorpayMockData] = useState<{
    purchaseId: string;
    amountPaise: number;
    razorpayOrderId: string;
  } | null>(null);

  useEffect(() => {
    async function validateCart() {
      if (!cart || cart.items.length === 0) {
        if (!success) {
          router.replace("/cart");
        }
        return;
      }
      
      setValidating(true);
      setError("");
      
      const validated: ValidatedCartItem[] = [];
      let hasError = false;
      
      for (const item of cart.items) {
        try {
          if (db) {
            const prodSnap = await getDoc(doc(db, "products", item.productId));
            const listSnap = await getDoc(doc(db, "productListings", listingIdOf(item)));

            if (!prodSnap.exists() || !listSnap.exists() || !prodSnap.data().active || !listSnap.data().active) {
              hasError = true;
              break;
            }
            const sizeId = lineSizeId(item);
            const packSize = linePackSize(item);
            const size = findSize(prodSnap.data(), sizeId);
            const offer = findOffer(listSnap.data(), sizeId);
            if (!size || !offer || offer.active !== true || offer.packSize !== packSize) {
              hasError = true;
              break;
            }
            if (!isValidSizePrice(size.pricePaise) || size.pricePaise * packSize !== item.pricePaiseSnapshot) {
              hasError = true;
              break;
            }
            validated.push({
              productId: item.productId,
              sellerId: item.sellerId,
              sellerName: item.sellerName,
              sponsorId: item.sponsorId,
              qty: item.qty,
              pricePaiseSnapshot: item.pricePaiseSnapshot,
              sizeId,
              sizeLabel: item.sizeLabel ?? size.label,
              packSize,
              productName: prodSnap.data().name,
              gstBp: prodSnap.data().gstBp,
            });
          }
        } catch (e) {
          console.error("Error validating", e);
          hasError = true;
          break;
        }
      }
      
      if (hasError) {
        setError("Some items in your cart are no longer available, or their price or pack changed. Please return to the cart.");
      } else {
        setItems(validated);
      }
      setValidating(false);
    }
    
    if (!cartLoading) {
      validateCart();
    }
  }, [cart, cartLoading, router, success]);

  const groupedBySeller = useMemo(() => {
    const groups: Record<string, { sellerName: string; sponsorId: string | null; items: ValidatedCartItem[] }> = {};
    items.forEach(item => {
      if (!groups[item.sellerId]) {
        groups[item.sellerId] = { sellerName: item.sellerName, sponsorId: item.sponsorId, items: [] };
      }
      groups[item.sellerId].items.push(item);
    });
    return groups;
  }, [items]);

  const grandTotal = useMemo(() => {
    return items.reduce((acc, item) => acc + (item.pricePaiseSnapshot * item.qty), 0);
  }, [items]);

  const handlePlaceOrder = async () => {
    if (!db || !user || !profile || items.length === 0) return;
    if (!selectedAddressId) {
      setError("Please select a shipping address.");
      return;
    }
    
    setPlacing(true);
    setError("");
    
    try {
      const token = await user.getIdToken();
      const res = await fetch("/api/checkout/init", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${token}`
        },
        body: JSON.stringify({
          items: items.map(({ productId, sellerId, sizeId, packSize, qty }) => ({ productId, sellerId, sizeId, packSize, qty })),
          addressId: selectedAddressId
        })
      });
      
      const data = await res.json();
      if (!res.ok) {
        // P1 (M5.1c §4.11). The server refuses the cart as a whole, so name the
        // fix rather than repeating the generic failure text.
        if (data.code === "SELF_PURCHASE") {
          throw new Error(
            "You can't buy your own listing. Remove it from your cart to continue."
          );
        }
        throw new Error(data.error || "Failed to initialize checkout");
      }

      if (data.mode === "mock") {
        setRazorpayMockData({
          purchaseId: data.purchaseId,
          amountPaise: data.amountPaise,
          razorpayOrderId: data.razorpayOrderId
        });
        setPlacing(false);
        return;
      }

      const loaded = await loadRazorpayCheckoutScript();
      if (!loaded || !window.Razorpay) {
        throw new Error("Could not load Razorpay Checkout. Check your internet connection and try again.");
      }

      const rzp = new window.Razorpay({
        key: data.keyId,
        amount: data.amountPaise,
        currency: "INR",
        name: "Swaraj Agrotech",
        description: "Product Purchase",
        order_id: data.razorpayOrderId,
        prefill: {
          name: profile.name || "",
          email: profile.email || user.email || "",
        },
        theme: { color: "#16864A" },
        modal: {
          ondismiss: () => {
            setPlacing(false);
          },
        },
        handler: async (response) => {
          setPlacing(true);
          setError("");
          try {
            const verifyToken = await user.getIdToken();
            const verifyRes = await fetch("/api/checkout/verify", {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                "Authorization": `Bearer ${verifyToken}`,
              },
              body: JSON.stringify({
                purchaseId: data.purchaseId,
                razorpayOrderId: response.razorpay_order_id,
                razorpayPaymentId: response.razorpay_payment_id,
                razorpaySignature: response.razorpay_signature,
              }),
            });
            const verifyData = await verifyRes.json();
            if (!verifyRes.ok) {
              throw new Error(verifyData.error || "Failed to verify payment");
            }
            await clearCart();
            setSuccess(true);
          } catch (verifyErr: unknown) {
            setError(
              verifyErr instanceof Error
                ? verifyErr.message
                : "Payment verification failed. Your stock was not deducted."
            );
          } finally {
            setPlacing(false);
          }
        },
      });

      rzp.on("payment.failed", (resp) => {
        setError(resp.error?.description || "Payment failed or was cancelled. Please try again.");
        setPlacing(false);
      });

      rzp.open();
      
    } catch (err: unknown) {
      console.error(err);
      setError(
        err instanceof Error ? err.message : "Failed to process checkout preparation. Please try again."
      );
      setPlacing(false);
    }
  };

  const handleMockRazorpaySuccess = async () => {
    if (!user || !razorpayMockData) return;
    setPlacing(true);
    setError("");
    
    try {
      const token = await user.getIdToken();
      const mockPaymentId = `pay_${Date.now()}`;
      const res = await fetch("/api/checkout/verify", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${token}`
        },
        body: JSON.stringify({
          purchaseId: razorpayMockData.purchaseId,
          razorpayOrderId: razorpayMockData.razorpayOrderId,
          razorpayPaymentId: mockPaymentId,
          razorpaySignature: "mock_signature"
        })
      });
      
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to verify payment");

      await clearCart();
      setSuccess(true);
      setRazorpayMockData(null);
    } catch (err: unknown) {
      console.error(err);
      setError(
        err instanceof Error ? err.message : "Payment verification failed. Your stock was not deducted."
      );
    } finally {
      setPlacing(false);
    }
  };

  if (cartLoading || validating) {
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
      <div className="p-4 md:p-8 max-w-200 mx-auto animate-[sw-fade-in_220ms_ease-out]">
         <h1 className="text-display font-display font-semibold mb-8">Checkout</h1>
         
         {error && (
            <div role="alert" className="mb-6 p-4 bg-danger/10 border border-danger/20 rounded-md text-danger text-body">
               {error}
               <div className="mt-2">
                 <Button variant="outline" size="sm" onClick={() => router.push('/cart')}>Return to Cart</Button>
               </div>
            </div>
         )}
         
         {razorpayMockData ? (
            <div className="flex flex-col gap-6 items-center justify-center py-12 text-center bg-surface border border-border rounded-2xl p-8">
              <h2 className="text-2xl font-display font-semibold">Test Payment</h2>
              <p className="text-base text-text-secondary max-w-100">
                You are about to pay {formatCataloguePaise(razorpayMockData.amountPaise)} for Order ID {razorpayMockData.razorpayOrderId}.
              </p>
              <Button variant="primary" onClick={handleMockRazorpaySuccess} disabled={placing}>
                {placing ? "Processing..." : "Simulate Success Payment"}
              </Button>
            </div>
         ) : success ? (
            <div className="flex flex-col gap-6 items-center justify-center py-12 text-center">
              <div className="w-16 h-16 bg-primary/10 text-primary rounded-full flex items-center justify-center mb-2">
                <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M20 6 9 17l-5-5"/>
                </svg>
              </div>
              <h2 className="text-2xl font-display font-semibold">Order placed successfully</h2>
              <p className="text-base text-text-secondary max-w-100">
                Your payment was verified, stock was securely deducted, and your order has been confirmed.
              </p>
              <div className="mt-4 flex gap-4">
                <Button variant="primary" onClick={() => router.push('/products')}>Continue Shopping</Button>
              </div>
            </div>
         ) : !error && (
            <div className="flex flex-col gap-8">
               <div className="border border-border rounded-2xl bg-surface p-6">
                 <AddressManager selectable onSelect={setSelectedAddressId} selectedAddressId={selectedAddressId} />
               </div>

               <div className="border border-border rounded-2xl bg-surface p-6">
                 <h2 className="text-lg font-semibold mb-4">Order Summary</h2>
                 <p className="text-body text-text-secondary mb-6 border-l-2 border-primary pl-3">
                    Pay securely via UPI, Cards, or NetBanking powered by Razorpay. Final totals are verified on the server.
                 </p>
                 
                 <div className="flex flex-col gap-6">
                    {Object.entries(groupedBySeller).map(([sellerId, group]) => {
                      const sellerTotal = group.items.reduce((acc, item) => acc + (item.pricePaiseSnapshot * item.qty), 0);
                      
                      return (
                        <div key={sellerId} className="flex flex-col gap-3">
                           <div className="text-body font-medium text-text-secondary">
                              Seller: {group.sellerName}
                           </div>
                           <div className="bg-surface-muted p-4 rounded-md flex flex-col gap-3">
                             {group.items.map(item => (
                               <div key={`${item.productId}_${item.sizeId}`} className="flex justify-between items-start gap-4">
                                  <div className="flex flex-col min-w-0">
                                     <span className="font-medium text-title">{item.productName}</span>
                                     {lineMeta(item) && <span className="text-meta text-text-secondary">{lineMeta(item)}</span>}
                                     <span className="text-meta text-text-muted tabular-nums">{item.qty} × {formatCataloguePaise(item.pricePaiseSnapshot)}</span>
                                     {gstMetaLine(item.gstBp) && <span className="text-meta text-text-muted">{gstMetaLine(item.gstBp)}</span>}
                                  </div>
                                  <span className="font-medium tabular-nums shrink-0">{formatCataloguePaise(item.pricePaiseSnapshot * item.qty)}</span>
                               </div>
                             ))}
                             <div className="flex justify-between items-center border-t border-border pt-3 mt-1">
                                <span className="text-label font-semibold">Subtotal</span>
                                <span className="font-semibold">{formatCataloguePaise(sellerTotal)}</span>
                             </div>
                           </div>
                        </div>
                      );
                    })}
                 </div>
                 
                 <div className="mt-8 pt-6 border-t border-border flex justify-between items-center">
                    <span className="text-lg font-semibold">Grand Total</span>
                    <span className="text-money font-display font-bold text-primary">{formatCataloguePaise(grandTotal)}</span>
                 </div>
               </div>
               
               <div className="flex justify-end gap-3">
                  <Button variant="ghost" onClick={() => router.push('/cart')} disabled={placing}>Cancel</Button>
                  <Button 
                    variant="primary" 
                    className="w-full md:w-auto px-12 h-12 text-title rounded-md"
                    disabled={placing || items.length === 0 || !selectedAddressId}
                    loading={placing}
                    onClick={handlePlaceOrder}
                  >
                    Proceed to Payment
                  </Button>
               </div>
            </div>
         )}
      </div>
    </>
  );
}

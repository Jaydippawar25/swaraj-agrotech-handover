"use client";

import React, { useState, useEffect } from "react";
import { useParams, useRouter } from "next/navigation";
import { collection, doc, onSnapshot } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { Order } from "@/lib/types";
import { useAuth } from "@/components/AuthProvider";
import { Badge } from "@/components/ui/Badge";
import { Toast } from "@/components/ui/Toast";
import { ProductImage } from "@/components/ProductImage";
import { ConfirmReceivedAction } from "@/components/ConfirmReceivedAction";
import { formatCataloguePaise } from "@/lib/catalogue-price";
import { gstMetaLine } from "@/lib/gst";
import { orderLineMeta } from "@/lib/cart-view";

export default function OrderTrackingPage() {
  const router = useRouter();
  const params = useParams();
  const orderId = params.orderId as string;
  const { user, loading: authLoading } = useAuth();
  
  const [order, setOrder] = useState<Order | null>(null);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<string | null>(null);
  const [productImages, setProductImages] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!db) return;
    const unsub = onSnapshot(
      collection(db, "products"),
      (snapshot) => {
        const map: Record<string, string> = {};
        snapshot.forEach((d) => {
          const data = d.data();
          if (data.imageUrl) map[d.id] = data.imageUrl;
        });
        setProductImages(map);
      },
      (err) => console.error("Products error in OrderTrackingPage:", err)
    );
    return () => unsub();
  }, []);

  useEffect(() => {
    if (authLoading || !user) return;
    if (!db) {
      // Deferred to a microtask so the first state update is not synchronous
      // inside the effect, and cancelled on unmount. Timing only.
      let cancelled = false;
      void Promise.resolve().then(() => {
        if (!cancelled) setLoading(false);
      });
      return () => {
        cancelled = true;
      };
    }
    
    const docRef = doc(db, "orders", orderId);
    const unsubscribe = onSnapshot(
      docRef,
      (snapshot) => {
        if (snapshot.exists()) {
          const data = snapshot.data() as Order;
          // Ensure buyer can only view their own order
          if (data.buyerId === user.uid) {
            setOrder({ ...data, id: snapshot.id });
          } else {
            setOrder(null); // Unauthorized
          }
        } else {
          setOrder(null);
        }
        setLoading(false);
      },
      (err) => {
        console.error("Order snapshot error:", err);
        setLoading(false);
      }
    );
    return () => unsubscribe();
  }, [authLoading, user, orderId]);

  if (authLoading) return <><div className="p-8">Loading...</div></>;
  if (!user) {
    router.replace("/login");
    return null;
  }

  if (loading) return <><div className="p-8">Loading Order Details...</div></>;
  if (!order) return <><div className="p-8">Order not found or unauthorized.</div></>;

  // Derived UI timeline
  const isPaid = order.status === 'paid';
  const isCancelled = order.status === 'cancelled';
  const isRefunded = order.status === 'refunded';
  const isShipped = order.deliveryStatus === 'shipped' || order.deliveryStatus === 'delivered';
  const isDelivered = order.deliveryStatus === 'delivered';
  const isProcessing = isPaid && !isShipped && !isCancelled;

  const steps = [
    { label: "Paid", active: isPaid || isCancelled },
    { label: "Processing", active: isProcessing || isShipped || isDelivered },
    { label: "Shipped", active: isShipped || isDelivered },
    { label: "Delivered", active: isDelivered }
  ];

  return (
    <>
      <div className="w-full max-w-4xl mx-auto py-8 animate-[sw-fade-in_220ms_ease-out]">
        <button onClick={() => router.push('/orders')} className="text-primary hover:underline mb-6 text-sm">
          &larr; Back to Orders
        </button>
        
        <div className="flex justify-between items-end mb-6">
          <div>
            <h1 className="text-2xl font-bold">Order #{order.id}</h1>
            <p className="text-text-secondary mt-1">
              Placed on {order.createdAt ? new Date((order.createdAt as { toMillis: () => number }).toMillis()).toLocaleDateString() : 'N/A'}
            </p>
          </div>
          <Badge variant={isCancelled ? 'danger' : isRefunded ? 'platinum' : 'success'}>
            {isRefunded ? 'Refunded' : order.status.toUpperCase()}
          </Badge>
        </div>

        {isRefunded && (
          <div className="bg-surface border border-border rounded-xl p-6 mb-8">
            <h2 className="m-0 text-title text-text">This order was refunded</h2>
            <p className="m-0 mt-1 text-meta text-text-muted">
              {formatCataloguePaise(order.amountPaise)} was refunded. It will not be shipped or delivered.
            </p>
          </div>
        )}

        {!isCancelled && !isRefunded && (
          <div className="bg-surface border border-border rounded-xl p-8 mb-8">
            <h2 className="text-lg font-semibold mb-6">Tracking Status</h2>
            <div className="flex justify-between items-center relative">
              <div className="absolute top-1/2 left-0 right-0 h-1 bg-border -translate-y-1/2 z-0" />
              <div 
                className="absolute top-1/2 left-0 h-1 bg-primary -translate-y-1/2 z-0 transition-all duration-500" 
                style={{ width: isDelivered ? '100%' : isShipped ? '66%' : isProcessing ? '33%' : '0%' }}
              />
              {steps.map((step, idx) => (
                <div key={idx} className="relative z-10 flex flex-col items-center bg-surface px-2">
                  <div className={`w-6 h-6 rounded-full border-2 mb-2 ${step.active ? 'bg-primary border-primary' : 'bg-surface border-border'}`} />
                  <span className={`text-sm font-medium ${step.active ? 'text-primary' : 'text-text-secondary'}`}>{step.label}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {isPaid && order.deliveryStatus === "shipped" && (
          <div className="bg-surface border border-border rounded-xl p-6 mb-8 flex flex-wrap items-center gap-4">
            <div className="min-w-0">
              <h2 className="m-0 text-title text-text">Has it arrived?</h2>
              <p className="m-0 mt-1 text-meta text-text-muted">
                Confirming receipt releases payment to the seller.
              </p>
            </div>
            <div className="ml-auto">
              <ConfirmReceivedAction orderId={order.id} onConfirmed={setToast} />
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
          <div>
            <h2 className="text-lg font-semibold mb-4">Items</h2>
            <div className="bg-surface border border-border rounded-xl p-4">
              {order.items.map(item => (
                <div key={`${item.productId}_${item.sizeId ?? "standard"}`} className="flex justify-between items-center py-3 border-b border-border last:border-0">
                  <div className="flex items-center gap-3 min-w-0">
                    <ProductImage
                      src={productImages[item.productId]}
                      alt={item.nameSnapshot || "Product"}
                      className="w-12 h-12 rounded-lg shrink-0 border border-border bg-surface-muted"
                    />
                    <div>
                      <div className="font-medium text-sm text-text">{item.nameSnapshot}</div>
                      <div className="text-xs text-text-secondary mt-0.5">Seller ID: {order.sellerId}</div>
                      {/* M6.4 E3b (UX §2.5): the size and pack; an order from before M6.4 has none. */}
                      {orderLineMeta(item) && <div className="text-xs text-text-secondary">{orderLineMeta(item)}</div>}
                      <div className="text-xs text-text-secondary tabular-nums">
                        {item.qty} × {formatCataloguePaise(item.pricePaiseSnapshot)}
                      </div>
                      {/* M6.4 E2 (UX §2.5, Q26): only when the line's GST is above 0. */}
                      {gstMetaLine(item.gstBp) && <div className="text-xs text-text-secondary">{gstMetaLine(item.gstBp)}</div>}
                    </div>
                  </div>
                  <div className="font-semibold text-right text-text tabular-nums">{formatCataloguePaise(item.pricePaiseSnapshot * item.qty)}</div>
                </div>
              ))}
              <div className="flex justify-between items-center pt-4 mt-2 font-bold text-lg border-t border-border">
                <span>Total</span>
                <span>{formatCataloguePaise(order.amountPaise)}</span>
              </div>
            </div>
          </div>

          <div>
            <h2 className="text-lg font-semibold mb-4">Shipping Details</h2>
            {order.shippingAddressSnapshot ? (
              <div className="bg-surface border border-border rounded-xl p-6">
                <div className="font-medium text-lg mb-2">{order.shippingAddressSnapshot.name}</div>
                <div className="text-text-secondary">
                  {order.shippingAddressSnapshot.street}<br/>
                  {order.shippingAddressSnapshot.city} - {order.shippingAddressSnapshot.postalCode}
                </div>
              </div>
            ) : (
              <div className="text-text-secondary italic">No shipping details provided.</div>
            )}
          </div>
        </div>

      </div>
      {toast && <Toast isOpen title={toast} onClose={() => setToast(null)} />}
    </>
  );
}

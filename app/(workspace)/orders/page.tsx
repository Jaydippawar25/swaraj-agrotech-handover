"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { collection, onSnapshot, query, where } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { Order } from "@/lib/types";
import { useAuth } from "@/components/AuthProvider";
import { PageHeader } from "@/components/layout/PageHeader";
import { Badge } from "@/components/ui/Badge";
import { OrderStatusBadge } from "@/components/OrderStatusBadge";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { LinkButton } from "@/components/ui/LinkButton";
import { Modal } from "@/components/ui/Modal";
import { Skeleton } from "@/components/ui/Skeleton";
import { Toast } from "@/components/ui/Toast";
import { ProductImage } from "@/components/ProductImage";
import { ConfirmReceivedAction } from "@/components/ConfirmReceivedAction";
import { formatPaise } from "@/lib/money";
import { gstMetaLine } from "@/lib/gst";
import { orderLineMeta } from "@/lib/cart-view";

/**
 * My orders (M5.1b §7.9 / I-27 — browser dialogs replaced).
 *
 * Cancelling used to go through `confirm()` and report through `alert()`. It is
 * now a `Modal` naming the order and a `Toast` for the result, with failures
 * shown inline in the modal.
 *
 * The live `onSnapshot` subscription is kept: an order's delivery status changes
 * from the seller's or an admin's screen, and watching it is the point.
 *
 * M5.2 P4: a shipped order offers "Confirm received". The buyer, not the seller,
 * confirms delivery, which is what releases payment to the seller.
 */

type LoadState = "loading" | "ready" | "error";

export default function MyOrdersPage() {
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();

  const [orders, setOrders] = useState<Order[]>([]);
  const [loadState, setLoadState] = useState<LoadState>("loading");
  const [error, setError] = useState("");

  // Bumped by the retry button to re-run the subscription effect.
  const [retryKey, setRetryKey] = useState(0);

  const [cancelling, setCancelling] = useState<Order | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [modalError, setModalError] = useState("");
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
      (err) => console.error("Products error:", err)
    );
    return () => unsub();
  }, []);

  useEffect(() => {
    if (authLoading || !user || !db) return;

    const q = query(collection(db, "orders"), where("buyerId", "==", user.uid));
    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const docs: Order[] = [];
        snapshot.forEach((d) => docs.push({ id: d.id, ...d.data() } as Order));
        docs.sort((a, b) => millisOf(b.createdAt) - millisOf(a.createdAt));
        setOrders(docs);
        setLoadState("ready");
      },
      (err) => {
        console.error("Orders snapshot error:", err);
        setError(err.message || "Couldn't load your orders.");
        setLoadState("error");
      }
    );
    return () => unsubscribe();
  }, [authLoading, user, retryKey]);

  const closeModal = () => {
    if (submitting) return; // a cancel restocks and reverses; never abandon it mid-flight
    setCancelling(null);
    setModalError("");
  };

  const submitCancel = async () => {
    if (!user || !cancelling) return;
    setSubmitting(true);
    setModalError("");
    try {
      const token = await user.getIdToken();
      const res = await fetch("/api/orders/cancel", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ orderId: cancelling.id }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || "Couldn't cancel that order.");

      setToast("Order cancelled.");
      closeModal();
      // No local patching: the subscription delivers the new status.
    } catch (err: unknown) {
      setModalError(err instanceof Error ? err.message : "Couldn't cancel that order.");
    } finally {
      setSubmitting(false);
    }
  };

  if (!authLoading && !user) {
    router.replace("/login");
    return null;
  }

  return (
    <div className="w-full">
      <PageHeader title="My orders" description="Everything you have bought, and where it is." />

      {toast && <Toast isOpen title={toast} onClose={() => setToast(null)} />}

      {(authLoading || loadState === "loading") && (
        <div className="flex flex-col gap-4" aria-busy="true">
          <span className="sr-only">Loading your orders</span>
          {[1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-40 rounded-xl" />
          ))}
        </div>
      )}

      {loadState === "error" && (
        <ErrorState
          title="Couldn't load your orders"
          message={error}
          onRetry={() => {
            setLoadState("loading");
            setRetryKey((k) => k + 1);
          }}
        />
      )}

      {loadState === "ready" && orders.length === 0 && (
        <EmptyState
          title="No orders yet"
          description="Anything you buy from the marketplace shows up here."
          action={<LinkButton href="/products" variant="primary">Browse products</LinkButton>}
        />
      )}

      {loadState === "ready" && orders.length > 0 && (
        <div className="flex flex-col gap-6">
          {orders.map((order) => (
            <article key={order.id} className="border border-border rounded-xl bg-surface p-6">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between mb-6">
                <div className="min-w-0">
                  <button
                    type="button"
                    onClick={() => router.push(`/orders/${order.id}`)}
                    className="m-0 p-0 border-none bg-transparent text-title text-primary cursor-pointer text-left hover:underline focus-visible:outline-none focus-visible:shadow-focus-ring"
                  >
                    Order {order.id.slice(0, 12)}
                  </button>
                  <p className="m-0 mt-1 text-meta text-text-muted">{formatDate(order.createdAt)}</p>
                </div>

                <div className="flex flex-wrap gap-2 sm:justify-end items-start">
                  <OrderStatusBadge status={order.status} />
                  {order.status !== "cancelled" && order.status !== "refunded" && (
                    <Badge variant={order.deliveryStatus === "delivered" ? "success" : "warning"}>
                      {order.deliveryStatus}
                    </Badge>
                  )}
                </div>
              </div>

              <div className="rounded-md bg-surface-muted p-4">
                {order.items.map((item) => (
                  <div
                    key={`${item.productId}_${item.sizeId ?? "standard"}`}
                    className="flex justify-between items-center gap-4 py-2.5 border-b border-border last:border-0"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <ProductImage
                        src={productImages[item.productId]}
                        alt={item.nameSnapshot || "Product"}
                        className="w-12 h-12 rounded-lg shrink-0 border border-border bg-surface"
                      />
                      <div className="min-w-0">
                        <p className="m-0 text-body font-medium text-text truncate">{item.nameSnapshot}</p>
                        {/* M6.4 E3b (UX §2.5): the size and pack; an order from before M6.4 has none. */}
                        {orderLineMeta(item) && <p className="m-0 text-meta text-text-secondary">{orderLineMeta(item)}</p>}
                        <p className="m-0 text-meta text-text-muted tabular-nums">
                          {item.qty} × {formatPaise(item.pricePaiseSnapshot)}
                        </p>
                        {/* M6.4 E2 (UX §2.5, Q26): only when the line's GST is above 0. */}
                        {gstMetaLine(item.gstBp) && <p className="m-0 text-meta text-text-muted">{gstMetaLine(item.gstBp)}</p>}
                      </div>
                    </div>
                    <span className="tabular-nums font-semibold text-text shrink-0">
                      {formatPaise(item.pricePaiseSnapshot * item.qty)}
                    </span>
                  </div>
                ))}
                <div className="flex justify-between items-center pt-3 mt-1 border-t border-border">
                  <span className="text-title text-text">Total</span>
                  <span className="font-display tabular-nums text-text">{formatPaise(order.amountPaise)}</span>
                </div>
              </div>

              {order.shippingAddressSnapshot && (
                <p className="m-0 mt-4 text-meta text-text-muted">
                  <span className="text-text-secondary">Shipping to: </span>
                  {order.shippingAddressSnapshot.name} — {order.shippingAddressSnapshot.street},{" "}
                  {order.shippingAddressSnapshot.city} {order.shippingAddressSnapshot.postalCode}
                </p>
              )}

              {order.status === "paid" && order.deliveryStatus === "shipped" && (
                <div className="mt-6 flex flex-wrap items-center gap-3">
                  <ConfirmReceivedAction orderId={order.id} onConfirmed={setToast} />
                  <span className="text-meta text-text-muted">Shipped. Confirm once it arrives.</span>
                </div>
              )}

              {order.status === "pending" && order.deliveryStatus === "pending" && (
                <div className="mt-6">
                  <Button variant="outline" size="sm" onClick={() => setCancelling(order)}>
                    Cancel order
                  </Button>
                </div>
              )}
            </article>
          ))}
        </div>
      )}

      <Modal
        isOpen={cancelling !== null}
        onClose={closeModal}
        dismissible={!submitting}
        title="Cancel this order?"
        description={
          cancelling
            ? `Order ${cancelling.id.slice(0, 12)} for ${formatPaise(cancelling.amountPaise)} will be cancelled. This cannot be undone.`
            : undefined
        }
        actions={
          <>
            <Button variant="ghost" onClick={closeModal} disabled={submitting}>
              Keep order
            </Button>
            <Button variant="danger" onClick={submitCancel} loading={submitting}>
              Cancel order
            </Button>
          </>
        }
      >
        {modalError && (
          <p role="alert" className="m-0 mt-3 text-body text-danger">
            {modalError}
          </p>
        )}
      </Modal>
    </div>
  );
}

function millisOf(value: Order["createdAt"] | undefined): number {
  const ts = value as { toMillis?: () => number } | undefined;
  return typeof ts?.toMillis === "function" ? ts.toMillis() : 0;
}

function formatDate(value: Order["createdAt"] | undefined): string {
  const millis = millisOf(value);
  if (!millis) return "—";
  return new Date(millis).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

"use client";

import React, { useEffect, useState } from "react";
import { collection, doc, getDoc, onSnapshot, query, where } from "firebase/firestore";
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
import { formatPaise } from "@/lib/money";
import { gstMetaLine } from "@/lib/gst";
import { orderLineMeta } from "@/lib/cart-view";
import { DEFAULT_AUTO_CONFIRM_DAYS, autoConfirmAtMillis, resolveAutoConfirmDays } from "@/lib/delivery-config";

/**
 * Sales (M5.1b §7.9 / I-27 — browser dialogs replaced).
 *
 * The delivery status used to change the instant a `<select>` changed, then
 * report through `alert()`. There was no confirmation at all for the one step
 * that moves money: **marking an order delivered releases the commission for
 * the whole sponsor chain and records the delivery statistics, and cannot be undone.** It
 * is now an explicit button plus a `Modal` that says exactly that.
 *
 * M5.2 P4 (SI-11): a seller marks **shipped** only. Delivery — and with it the
 * commission — is confirmed by the buyer, or an admin, or auto-confirmed N days
 * after shipping (`settings/delivery`). The server refuses a seller who tries.
 */

type LoadState = "loading" | "ready" | "error";
type PendingChange = { order: Order; next: "shipped" };

export default function StoreOrdersPage() {
  const { user, loading: authLoading } = useAuth();

  const [orders, setOrders] = useState<Order[]>([]);
  const [loadState, setLoadState] = useState<LoadState>("loading");
  const [error, setError] = useState("");
  const [retryKey, setRetryKey] = useState(0);

  const [pending, setPending] = useState<PendingChange | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [modalError, setModalError] = useState("");
  const [toast, setToast] = useState<string | null>(null);
  const [autoConfirmDays, setAutoConfirmDays] = useState(DEFAULT_AUTO_CONFIRM_DAYS);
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
      (err) => console.error("Products error in StoreOrdersPage:", err)
    );
    return () => unsub();
  }, []);

  // N for the "auto-confirms on" date. Any signed-in user may read settings; a
  // missing or unreadable document leaves the default.
  useEffect(() => {
    if (authLoading || !user || !db) return;
    let cancelled = false;
    getDoc(doc(db, "settings", "delivery"))
      .then((snap) => {
        const days = resolveAutoConfirmDays(snap.exists() ? snap.data() : undefined);
        if (!cancelled && days !== null) setAutoConfirmDays(days);
      })
      .catch((err) => console.error("Delivery settings read error:", err));
    return () => {
      cancelled = true;
    };
  }, [authLoading, user]);

  useEffect(() => {
    if (authLoading || !user || !db) return;

    const q = query(collection(db, "orders"), where("sellerId", "==", user.uid));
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
        console.error("Sales snapshot error:", err);
        setError(err.message || "Couldn't load your sales.");
        setLoadState("error");
      }
    );
    return () => unsubscribe();
  }, [authLoading, user, retryKey]);

  const closeModal = () => {
    if (submitting) return; // never abandon a status change mid-flight
    setPending(null);
    setModalError("");
  };

  const submitChange = async () => {
    if (!user || !pending) return;
    setSubmitting(true);
    setModalError("");
    try {
      const token = await user.getIdToken();
      const res = await fetch("/api/orders/update-delivery", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ orderId: pending.order.id, deliveryStatus: pending.next }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || "Couldn't update that order.");

      setToast("Marked as shipped.");
      closeModal();
      // No local patching: the subscription delivers the new status.
    } catch (err: unknown) {
      setModalError(err instanceof Error ? err.message : "Couldn't update that order.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="w-full">
      <PageHeader title="Sales" description="Orders placed for the products you sell." />

      {toast && <Toast isOpen title={toast} onClose={() => setToast(null)} />}

      {(authLoading || loadState === "loading") && (
        <div className="flex flex-col gap-4" aria-busy="true">
          <span className="sr-only">Loading your sales</span>
          {[1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-40 rounded-xl" />
          ))}
        </div>
      )}

      {loadState === "error" && (
        <ErrorState
          title="Couldn't load your sales"
          message={error}
          onRetry={() => {
            setLoadState("loading");
            setRetryKey((k) => k + 1);
          }}
        />
      )}

      {loadState === "ready" && orders.length === 0 && (
        <EmptyState
          title="No sales yet"
          description="When someone buys a product you list, the order appears here."
          action={<LinkButton href="/store" variant="primary">Go to my store</LinkButton>}
        />
      )}

      {loadState === "ready" && orders.length > 0 && (
        <div className="flex flex-col gap-6">
          {orders.map((order) => (
            <article key={order.id} className="border border-border rounded-xl bg-surface p-6">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between mb-6">
                <div className="min-w-0">
                  <p className="m-0 text-title text-text">Order {order.id.slice(0, 12)}</p>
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
                  <span className="text-title text-text">Order total</span>
                  <span className="font-display tabular-nums text-text">{formatPaise(order.amountPaise)}</span>
                </div>
              </div>

              {order.shippingAddressSnapshot && (
                <p className="m-0 mt-4 text-meta text-text-muted">
                  <span className="text-text-secondary">Ship to: </span>
                  {order.shippingAddressSnapshot.name} — {order.shippingAddressSnapshot.street},{" "}
                  {order.shippingAddressSnapshot.city} {order.shippingAddressSnapshot.postalCode},{" "}
                  {order.shippingAddressSnapshot.phone}
                </p>
              )}

              {order.status === "paid" && order.deliveryStatus !== "delivered" && (
                <div className="mt-6 flex flex-wrap gap-3">
                  {order.deliveryStatus === "pending" && (
                    <Button variant="outline" size="sm" onClick={() => setPending({ order, next: "shipped" })}>
                      Mark shipped
                    </Button>
                  )}
                  {order.deliveryStatus === "shipped" && (
                    <p className="m-0 text-meta text-text-secondary">
                      {awaitingLabel(order, autoConfirmDays)}
                    </p>
                  )}
                </div>
              )}
            </article>
          ))}
        </div>
      )}

      <Modal
        isOpen={pending !== null}
        onClose={closeModal}
        dismissible={!submitting}
        title="Mark this order shipped?"
        description={
          pending
            ? `The buyer will see order ${pending.order.id.slice(0, 12)} as shipped. Your commission is released when they confirm receipt, or automatically ${autoConfirmDays} ${autoConfirmDays === 1 ? "day" : "days"} after shipping.`
            : undefined
        }
        actions={
          <>
            <Button variant="ghost" onClick={closeModal} disabled={submitting}>
              Cancel
            </Button>
            <Button variant="primary" onClick={submitChange} loading={submitting}>
              Mark shipped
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

/** "Awaiting buyer confirmation · auto-confirms on 6 Oct 2026" (shippedAt, or updatedAt for older orders). */
function awaitingLabel(order: Order, days: number): string {
  const at = autoConfirmAtMillis(order, days);
  if (at === null) return "Awaiting buyer confirmation";
  const date = new Date(at).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
  return `Awaiting buyer confirmation · auto-confirms on ${date}`;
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

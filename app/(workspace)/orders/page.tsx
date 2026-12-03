"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { collection, onSnapshot, query, where } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { Order } from "@/lib/types";
import { useAuth } from "@/components/AuthProvider";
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
import { useLanguage } from "@/components/LanguageProvider";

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
type OrderFilter = "all" | "pending" | "shipped" | "delivered" | "cancelled";

const FILTER_TABS: Array<{ id: OrderFilter; label: string }> = [
  { id: "all", label: "All Orders" },
  { id: "pending", label: "Pending" },
  { id: "shipped", label: "Shipped" },
  { id: "delivered", label: "Delivered" },
  { id: "cancelled", label: "Cancelled" },
];

export default function MyOrdersPage() {
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();
  const { t } = useLanguage();

  const [orders, setOrders] = useState<Order[]>([]);
  const [filter, setFilter] = useState<OrderFilter>("all");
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

  const filteredOrders = useMemo(() => {
    if (filter === "all") return orders;
    return orders.filter((order) => {
      const isCancelled = order.status === "cancelled" || order.status === "refunded";
      if (filter === "cancelled") return isCancelled;
      if (isCancelled) return false;
      return order.deliveryStatus === filter;
    });
  }, [orders, filter]);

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
    <div className="sw-orders-page animate-[sw-fade-in_220ms_ease-out]">
      {/* Top sunlit green farm panorama hero */}
      <div className="sw-orders-hero-bg" aria-hidden="true">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/images/client-home-hero.jpg" alt="" className="sw-home-hero-img" />
        <div className="sw-home-hero-fade" />
        <svg className="sw-products-hero-wave" viewBox="0 0 1200 48" preserveAspectRatio="none">
          <path
            className="sw-products-hero-wave-fill"
            d="M0,48 L0,38 C360,44 640,8 900,12 C1050,14 1140,30 1200,34 L1200,48 Z"
          />
        </svg>
      </div>

      <div className="relative z-10 w-full max-w-270 mx-auto px-4 md:px-[clamp(16px,3vw,32px)] pt-6 md:pt-7 pb-12">
        {/* Hero Title Row */}
        <div className="flex items-start sm:items-center gap-4 mb-5">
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
              <path d="M6 7h12l1.2 12a2 2 0 0 1-2 2.2H6.8a2 2 0 0 1-2-2.2z" />
              <path d="M9 7a3 3 0 0 1 6 0" />
            </svg>
          </div>
          <div className="min-w-0">
            <h1 className="sw-home-welcome-title flex items-center gap-2.5 flex-wrap">
              <span>{t("My Orders")}</span>
              <svg width="24" height="22" viewBox="0 0 28 24" fill="none" aria-hidden="true">
                <path d="M12 20 C12 12 6 6 2 5 C2 11 6 17 12 20 Z" fill="#52B63D" />
                <path d="M13 20 C14 10 21 3 27 2 C26 10 21 17 13 20 Z" fill="#237E29" />
              </svg>
            </h1>
            <p className="sw-home-welcome-sub">
              {t("Everything you have bought, and where it is.")}
            </p>
          </div>
        </div>

        {/* Status Filter Pills */}
        {loadState === "ready" && orders.length > 0 && (
          <div className="flex flex-wrap items-center gap-2.5 mb-6" role="tablist" aria-label="Filter orders by status">
            {FILTER_TABS.map((tab) => {
              const active = filter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setFilter(tab.id)}
                  className={`sw-orders-filter-pill ${active ? "sw-orders-filter-pill-active" : ""}`}
                >
                  <FilterTabIcon id={tab.id} />
                  <span>{t(tab.label)}</span>
                </button>
              );
            })}
          </div>
        )}

        {toast && <Toast isOpen title={toast} onClose={() => setToast(null)} />}

        {(authLoading || loadState === "loading") && (
          <div className="flex flex-col gap-4" aria-busy="true">
            <span className="sr-only">Loading your orders</span>
            {[1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-44 rounded-2xl" />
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

        {loadState === "ready" && orders.length > 0 && filteredOrders.length === 0 && (
          <div className="sw-order-card text-center py-10">
            <p className="m-0 text-body font-medium text-text-secondary">
              No orders with this status right now.
            </p>
            <button
              type="button"
              onClick={() => setFilter("all")}
              className="mt-3 sw-orders-filter-pill sw-orders-filter-pill-active"
            >
              Show all orders
            </button>
          </div>
        )}

        {loadState === "ready" && filteredOrders.length > 0 && (
          <div className="flex flex-col gap-5">
            {filteredOrders.map((order) => (
              <article key={order.id} className="sw-order-card">
                {/* Order Card Header */}
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between mb-4">
                  <div className="flex items-start gap-3.5 min-w-0">
                    <span className="sw-home-icon-box-md" aria-hidden="true">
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
                        <path d="M12 2.5 20.5 7v10L12 21.5 3.5 17V7z" />
                        <path d="M3.5 7 12 11.5 20.5 7" />
                        <path d="M12 11.5V21.5" />
                      </svg>
                    </span>

                    <div className="min-w-0">
                      <button
                        type="button"
                        onClick={() => router.push(`/orders/${order.id}`)}
                        className="m-0 p-0 border-none bg-transparent font-sans font-bold text-title text-text cursor-pointer text-left hover:text-primary hover:underline focus-visible:outline-none focus-visible:shadow-focus-ring"
                      >
                        Order {order.id.slice(0, 12)}
                      </button>
                      <p className="m-0 mt-1 flex items-center gap-1.5 text-meta text-text-muted">
                        <svg
                          width="13"
                          height="13"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.9"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          aria-hidden="true"
                        >
                          <rect x="3" y="4" width="18" height="18" rx="2" />
                          <path d="M16 2v4M8 2v4M3 10h18" />
                        </svg>
                        <span>{formatDate(order.createdAt)}</span>
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2 sm:justify-end items-center shrink-0">
                    <OrderPrimaryPill status={order.status} deliveryStatus={order.deliveryStatus} />
                  </div>
                </div>

                {/* Soft Mint Order Line Items Box */}
                <div className="sw-order-items-box">
                  <svg
                    className="sw-order-items-watermark hidden sm:block"
                    viewBox="0 0 96 72"
                    fill="currentColor"
                    aria-hidden="true"
                  >
                    <path d="M84 8 C54 10 34 26 24 52 C46 56 72 42 84 8 Z" />
                    <path d="M40 24 C22 28 10 42 6 60 C22 58 34 46 40 24 Z" opacity="0.65" />
                  </svg>

                  <div className="relative z-10">
                    {order.items.map((item) => (
                      <div
                        key={`${item.productId}_${item.sizeId ?? "standard"}`}
                        className="flex justify-between items-center gap-4 py-2.5 border-b border-border/70 last:border-0"
                      >
                        <div className="flex items-center gap-3.5 min-w-0">
                          <ProductImage
                            src={productImages[item.productId]}
                            alt={item.nameSnapshot || "Product"}
                            className="w-12 h-12 rounded-xl shrink-0 border border-border bg-surface"
                          />
                          <div className="min-w-0">
                            <p className="m-0 text-body font-bold text-text truncate">
                              {item.nameSnapshot}
                            </p>
                            {orderLineMeta(item) && (
                              <p className="m-0 text-meta text-text-secondary">
                                {orderLineMeta(item)}
                              </p>
                            )}
                            <p className="m-0 text-meta text-text-muted tabular-nums">
                              {item.qty} × {formatPaise(item.pricePaiseSnapshot)}
                            </p>
                            {gstMetaLine(item.gstBp) && (
                              <p className="m-0 text-meta text-text-muted">
                                {gstMetaLine(item.gstBp)}
                              </p>
                            )}
                          </div>
                        </div>
                        <span className="font-sans font-bold text-body tabular-nums text-text shrink-0">
                          {formatPaise(item.pricePaiseSnapshot * item.qty)}
                        </span>
                      </div>
                    ))}

                    <div className="flex justify-between items-center pt-3 mt-1 border-t border-border/80">
                      <span className="font-sans font-bold text-body text-text">Total</span>
                      <span className="sw-order-total-amount tabular-nums">
                        {formatPaise(order.amountPaise)}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Shipping Destination */}
                {order.shippingAddressSnapshot && (
                  <p className="m-0 mt-3.5 flex items-start gap-2 text-meta text-text-muted leading-snug">
                    <svg
                      width="14"
                      height="14"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      className="text-text-secondary shrink-0 mt-0.5"
                      aria-hidden="true"
                    >
                      <path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z" />
                      <circle cx="12" cy="10" r="3" />
                    </svg>
                    <span>
                      <span className="text-text-secondary font-medium">Shipping to: </span>
                      {order.shippingAddressSnapshot.name} — {order.shippingAddressSnapshot.street},{" "}
                      {order.shippingAddressSnapshot.city} {order.shippingAddressSnapshot.postalCode}
                    </span>
                  </p>
                )}

                {/* Order Actions */}
                {order.status === "paid" && order.deliveryStatus === "shipped" && (
                  <div className="mt-4 flex flex-wrap items-center gap-3">
                    <ConfirmReceivedAction orderId={order.id} onConfirmed={setToast} />
                    <span className="text-meta text-text-muted">Shipped. Confirm once it arrives.</span>
                  </div>
                )}

                {order.status === "pending" && order.deliveryStatus === "pending" && (
                  <div className="mt-4">
                    <button
                      type="button"
                      className="sw-order-cancel-btn"
                      onClick={() => setCancelling(order)}
                    >
                      <svg
                        width="15"
                        height="15"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.9"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <path d="M3 6h18" />
                        <path d="M8 6V4h8v2" />
                        <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
                        <path d="M10 11v6M14 11v6" />
                      </svg>
                      <span>Cancel order</span>
                    </button>
                  </div>
                )}
              </article>
            ))}
          </div>
        )}
      </div>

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

function FilterTabIcon({ id }: { id: OrderFilter }) {
  const props = {
    width: 14,
    height: 14,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 2,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true as const,
  };

  switch (id) {
    case "all":
      return (
        <svg {...props}>
          <path d="M12 2.5 20.5 7v10L12 21.5 3.5 17V7z" />
          <path d="M3.5 7 12 11.5 20.5 7" />
          <path d="M12 11.5V21.5" />
        </svg>
      );
    case "pending":
      return (
        <svg {...props}>
          <circle cx="12" cy="12" r="9" />
          <path d="M12 7v5l3 2" />
        </svg>
      );
    case "shipped":
      return (
        <svg {...props}>
          <rect x="2" y="6" width="13" height="10" rx="1" />
          <path d="M15 9h4l3 3v4h-7z" />
          <circle cx="7" cy="18" r="2" />
          <circle cx="18" cy="18" r="2" />
        </svg>
      );
    case "delivered":
      return (
        <svg {...props}>
          <circle cx="12" cy="12" r="9" />
          <path d="m9 12 2 2 4-4" />
        </svg>
      );
    case "cancelled":
      return (
        <svg {...props}>
          <circle cx="12" cy="12" r="9" />
          <path d="m15 9-6 6M9 9l6 6" />
        </svg>
      );
  }
}

function OrderPrimaryPill({ status, deliveryStatus }: { status: string; deliveryStatus: string }) {
  if (status === "cancelled" || status === "refunded") {
    const label = status === "refunded" ? "Refunded" : "Cancelled";
    return (
      <span className="sw-order-status-pill sw-order-status-cancelled">
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" aria-hidden="true">
          <circle cx="12" cy="12" r="9" />
          <path d="m15 9-6 6M9 9l6 6" />
        </svg>
        <span>{label}</span>
      </span>
    );
  }

  if (deliveryStatus === "delivered") {
    return (
      <span className="sw-order-status-pill sw-order-status-delivered">
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="9" />
          <path d="m9 12 2 2 4-4" />
        </svg>
        <span>Delivered</span>
      </span>
    );
  }

  if (deliveryStatus === "shipped") {
    return (
      <span className="sw-order-status-pill sw-order-status-shipped">
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="2" y="6" width="13" height="10" rx="1" />
          <path d="M15 9h4l3 3v4h-7z" />
        </svg>
        <span>Shipped</span>
      </span>
    );
  }

  return (
    <span className="sw-order-status-pill sw-order-status-pending">
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="12" cy="12" r="9" />
        <path d="M12 7v5l3 2" />
      </svg>
      <span>{status === "paid" ? "Paid · Pending" : "Pending"}</span>
    </span>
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

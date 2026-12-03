"use client";

import React, { useEffect, useMemo, useState } from "react";
import { collection, doc, getDoc, onSnapshot, query, where } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { Order } from "@/lib/types";
import { useAuth } from "@/components/AuthProvider";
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
import { useLanguage } from "@/components/LanguageProvider";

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
  const { t } = useLanguage();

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

  const metrics = useMemo(() => {
    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).getTime();

    let totalOrders = 0;
    let thisMonthOrders = 0;
    let totalSalesPaise = 0;
    let thisMonthSalesPaise = 0;
    let deliveredCount = 0;
    let pendingCount = 0;
    let shippedCount = 0;

    for (const order of orders) {
      totalOrders += 1;
      const ms = millisOf(order.createdAt);
      const isThisMonth = ms >= monthStart;
      if (isThisMonth) thisMonthOrders += 1;

      const isCancelled = order.status === "cancelled" || order.status === "refunded";
      if (!isCancelled) {
        totalSalesPaise += order.amountPaise || 0;
        if (isThisMonth) thisMonthSalesPaise += order.amountPaise || 0;

        if (order.deliveryStatus === "delivered") {
          deliveredCount += 1;
        } else {
          pendingCount += 1;
          if (order.deliveryStatus === "shipped") shippedCount += 1;
        }
      }
    }

    const completionPct = totalOrders > 0 ? Math.round((deliveredCount / totalOrders) * 100) : 0;

    return {
      totalOrders,
      thisMonthOrders,
      totalSalesPaise,
      thisMonthSalesPaise,
      deliveredCount,
      pendingCount,
      shippedCount,
      completionPct,
    };
  }, [orders]);

  const closeModal = () => {
    if (submitting) return;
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
    } catch (err: unknown) {
      setModalError(err instanceof Error ? err.message : "Couldn't update that order.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="sw-sales-page animate-[sw-fade-in_220ms_ease-out]">
      {/* Top sunlit green farm panorama hero */}
      <div className="sw-sales-hero-bg" aria-hidden="true">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/images/client-home-hero.jpg" alt="" className="sw-home-hero-img" />
        <div className="sw-home-hero-fade" />
      </div>

      <div className="relative z-10 w-full max-w-290 mx-auto px-4 md:px-[clamp(16px,3vw,32px)] pt-6 md:pt-7 pb-12">
        {/* Hero Header */}
        <header className="mb-6">
          <h1 className="sw-home-welcome-title font-sans flex items-center gap-2.5 flex-wrap">
            <span>{t("Sales")}</span>
            <svg width="24" height="22" viewBox="0 0 28 24" fill="none" aria-hidden="true">
              <path d="M12 20 C12 12 6 6 2 5 C2 11 6 17 12 20 Z" fill="#52B63D" />
              <path d="M13 20 C14 10 21 3 27 2 C26 10 21 17 13 20 Z" fill="#237E29" />
            </svg>
          </h1>
          <p className="sw-home-welcome-sub">
            {t("Orders placed for the products you sell.")}
          </p>
        </header>

        {toast && <Toast isOpen title={toast} onClose={() => setToast(null)} />}

        {(authLoading || loadState === "loading") && (
          <div className="flex flex-col gap-5" aria-busy="true">
            <span className="sr-only">Loading your sales</span>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {[1, 2, 3, 4].map((i) => (
                <Skeleton key={i} className="h-26 rounded-2xl" />
              ))}
            </div>
            {[1, 2].map((i) => (
              <Skeleton key={i} className="h-44 rounded-2xl" />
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

        {loadState === "ready" && (
          <>
            {/* 4 Pastel KPI Summary Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
              {/* Total Orders */}
              <div className="sw-sales-kpi sw-sales-kpi-green">
                <div className="sw-sales-kpi-icon sw-sales-kpi-icon-green" aria-hidden="true">
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="9" cy="20" r="1.2" fill="currentColor" />
                    <circle cx="18" cy="20" r="1.2" fill="currentColor" />
                    <path d="M2 3h3l2.2 11.2a2 2 0 0 0 2 1.6h8.8a2 2 0 0 0 1.9-1.5L21 7H6.2" />
                  </svg>
                </div>
                <div className="min-w-0 relative z-10">
                  <div className="text-meta font-semibold text-text-secondary">Total Orders</div>
                  <div className="font-sans font-extrabold text-2xl text-text tabular-nums leading-tight mt-0.5">
                    {metrics.totalOrders}
                  </div>
                  <div className="text-meta font-medium text-primary mt-0.5 tabular-nums">
                    ↑ {metrics.thisMonthOrders} this month
                  </div>
                </div>
                <svg className="sw-sales-kpi-watermark text-primary" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <path d="M6 7h12l1.2 12a2 2 0 0 1-2 2.2H6.8a2 2 0 0 1-2-2.2z" />
                </svg>
              </div>

              {/* Total Sales */}
              <div className="sw-sales-kpi sw-sales-kpi-gold">
                <div className="sw-sales-kpi-icon sw-sales-kpi-icon-gold" aria-hidden="true">
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <ellipse cx="12" cy="7" rx="6" ry="2.5" />
                    <path d="M6 7v5c0 1.4 2.7 2.5 6 2.5s6-1.1 6-2.5V7" />
                    <path d="M6 12v5c0 1.4 2.7 2.5 6 2.5s6-1.1 6-2.5v-5" />
                  </svg>
                </div>
                <div className="min-w-0 relative z-10">
                  <div className="text-meta font-semibold text-text-secondary">Total Sales</div>
                  <div className="font-sans font-extrabold text-2xl text-text tabular-nums leading-tight mt-0.5">
                    {formatPaise(metrics.totalSalesPaise)}
                  </div>
                  <div className="text-meta font-medium text-primary mt-0.5 tabular-nums">
                    ↑ {formatPaise(metrics.thisMonthSalesPaise)} this month
                  </div>
                </div>
                <svg className="sw-sales-kpi-watermark text-gold" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <rect x="4" y="13" width="4" height="8" rx="1" />
                  <rect x="10" y="8" width="4" height="13" rx="1" />
                  <rect x="16" y="4" width="4" height="17" rx="1" />
                </svg>
              </div>

              {/* Delivered */}
              <div className="sw-sales-kpi sw-sales-kpi-purple">
                <div className="sw-sales-kpi-icon sw-sales-kpi-icon-purple" aria-hidden="true">
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M12 2.5 20.5 7v10L12 21.5 3.5 17V7z" />
                    <path d="M3.5 7 12 11.5 20.5 7" />
                    <path d="M12 11.5V21.5" />
                  </svg>
                </div>
                <div className="min-w-0 relative z-10">
                  <div className="text-meta font-semibold text-text-secondary">Delivered</div>
                  <div className="font-sans font-extrabold text-2xl text-text tabular-nums leading-tight mt-0.5">
                    {metrics.deliveredCount}
                  </div>
                  <div className="text-meta font-medium text-primary mt-0.5 tabular-nums">
                    ↑ {metrics.completionPct}% completed
                  </div>
                </div>
                <svg className="sw-sales-kpi-watermark text-text-muted" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <path d="M12 2.5 20.5 7v10L12 21.5 3.5 17V7z" />
                </svg>
              </div>

              {/* Pending */}
              <div className="sw-sales-kpi sw-sales-kpi-rose">
                <div className="sw-sales-kpi-icon sw-sales-kpi-icon-rose" aria-hidden="true">
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="12" cy="12" r="9" />
                    <path d="M12 7v5l3 2" />
                  </svg>
                </div>
                <div className="min-w-0 relative z-10">
                  <div className="text-meta font-semibold text-text-secondary">Pending</div>
                  <div className="font-sans font-extrabold text-2xl text-text tabular-nums leading-tight mt-0.5">
                    {metrics.pendingCount}
                  </div>
                  <div className="text-meta font-medium text-danger mt-0.5 tabular-nums">
                    {metrics.shippedCount > 0 ? `${metrics.shippedCount} in transit` : "Awaiting delivery"}
                  </div>
                </div>
                <svg className="sw-sales-kpi-watermark text-danger" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                  <path d="M5 4h14M5 20h14M7 4c0 5 5 6 5 8s-5 3-5 8M17 4c0 5-5 6-5 8s5 3 5 8" />
                </svg>
              </div>
            </div>

            {orders.length === 0 ? (
              <EmptyState
                title="No sales yet"
                description="When someone buys a product you list, the order appears here."
                action={<LinkButton href="/store" variant="primary">Go to my store</LinkButton>}
              />
            ) : (
              <div className="flex flex-col gap-5">
                {orders.map((order) => (
                  <article key={order.id} className="sw-order-card relative overflow-hidden">
                    {/* Faint decorative bottom-right leaf */}
                    <svg
                      className="sw-sales-kpi-watermark text-primary hidden sm:block"
                      viewBox="0 0 64 64"
                      fill="currentColor"
                      aria-hidden="true"
                    >
                      <path d="M56 10 C32 14 18 28 12 52 C34 52 50 38 56 10 Z" />
                    </svg>

                    {/* Order Header */}
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between mb-4">
                      <div className="flex items-start gap-3 min-w-0">
                        <span className="sw-sales-order-icon" aria-hidden="true">
                          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M12 2.5 20.5 7v10L12 21.5 3.5 17V7z" />
                            <path d="M3.5 7 12 11.5 20.5 7" />
                            <path d="M12 11.5V21.5" />
                          </svg>
                        </span>
                        <div className="min-w-0">
                          <p className="m-0 font-sans font-bold text-body text-text">
                            Order {order.id.slice(0, 12)}
                          </p>
                          <p className="m-0 mt-0.5 text-meta text-text-muted">
                            {formatDate(order.createdAt)}
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap gap-2 sm:justify-end items-center shrink-0">
                        {order.status === "paid" ? (
                          <span className="sw-sales-status-paid">paid</span>
                        ) : (
                          <OrderStatusBadge status={order.status} />
                        )}

                        {order.status !== "cancelled" && order.status !== "refunded" && (
                          order.deliveryStatus === "delivered" ? (
                            <span className="sw-sales-status-delivered">
                              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                <rect x="2" y="6" width="13" height="10" rx="1" />
                                <path d="M15 9h4l3 3v4h-7z" />
                                <circle cx="7" cy="18" r="2" />
                                <circle cx="18" cy="18" r="2" />
                              </svg>
                              <span>delivered</span>
                            </span>
                          ) : (
                            <span className="sw-order-status-pill sw-order-status-pending">
                              <span>{order.deliveryStatus}</span>
                            </span>
                          )
                        )}
                      </div>
                    </div>

                    {/* Two-Tier Mint Items & Order Total Container */}
                    <div className="sw-sales-items-wrap relative z-10">
                      <div className="sw-sales-items-top">
                        {order.items.map((item) => (
                          <div
                            key={`${item.productId}_${item.sizeId ?? "standard"}`}
                            className="flex justify-between items-center gap-4 py-1.5 border-b border-border/60 last:border-0"
                          >
                            <div className="flex items-center gap-3.5 min-w-0">
                              <ProductImage
                                src={productImages[item.productId]}
                                alt={item.nameSnapshot || "Product"}
                                className="w-13 h-13 rounded-lg shrink-0 border border-border bg-surface"
                              />
                              <div className="min-w-0">
                                <p className="m-0 font-sans font-bold text-body text-text truncate">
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
                      </div>

                      <div className="sw-sales-total-bar">
                        <div className="flex items-center gap-2.5">
                          <span className="sw-home-icon-box-sm" aria-hidden="true">
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                              <ellipse cx="12" cy="7" rx="6" ry="2.2" />
                              <path d="M6 7v5c0 1.2 2.7 2.2 6 2.2s6-1 6-2.2V7" />
                              <path d="M6 12v5c0 1.2 2.7 2.2 6 2.2s6-1 6-2.2v-5" />
                            </svg>
                          </span>
                          <span className="font-sans font-bold text-body text-text">Order total</span>
                        </div>
                        <span className="sw-sales-total-pill tabular-nums">
                          {formatPaise(order.amountPaise)}
                        </span>
                      </div>
                    </div>

                    {/* Shipping Line */}
                    {order.shippingAddressSnapshot && (
                      <p className="m-0 mt-3.5 flex items-start gap-2 text-meta text-text-muted leading-snug relative z-10">
                        <svg
                          width="15"
                          height="15"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.9"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          className="text-text-secondary shrink-0 mt-0.5"
                          aria-hidden="true"
                        >
                          <rect x="2" y="6" width="13" height="10" rx="1" />
                          <path d="M15 9h4l3 3v4h-7z" />
                          <circle cx="7" cy="18" r="2" />
                          <circle cx="18" cy="18" r="2" />
                        </svg>
                        <span>
                          <span className="font-semibold text-text">Ship to: </span>
                          {order.shippingAddressSnapshot.name} — {order.shippingAddressSnapshot.street},{" "}
                          {order.shippingAddressSnapshot.city} {order.shippingAddressSnapshot.postalCode},{" "}
                          {order.shippingAddressSnapshot.phone}
                        </span>
                      </p>
                    )}

                    {/* Seller Ship Actions */}
                    {order.status === "paid" && order.deliveryStatus !== "delivered" && (
                      <div className="mt-4 flex flex-wrap gap-3 relative z-10">
                        {order.deliveryStatus === "pending" && (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => setPending({ order, next: "shipped" })}
                          >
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
          </>
        )}
      </div>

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

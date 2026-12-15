"use client";

import React, { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { collection, onSnapshot } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { useAuth } from "@/components/AuthProvider";
import { AdminUserMenu } from "@/components/layout/AdminUserMenu";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { Select } from "@/components/ui/Select";
import { Skeleton } from "@/components/ui/Skeleton";
import { Textarea } from "@/components/ui/Textarea";
import { Toast } from "@/components/ui/Toast";
import { ProductImage } from "@/components/ProductImage";
import { formatCataloguePaise } from "@/lib/catalogue-price";
import { formatPaise } from "@/lib/money";
import { LoadMore } from "@/components/lists/LoadMore";
import { ErrorState } from "@/components/ui/ErrorState";
import { useCursorList, type Page } from "@/components/lists/useCursorList";
import type { Address, OrderItem } from "@/lib/types";

/**
 * Superadmin Order Management.
 *
 * User-friendly order lifecycle:
 * 1. Pending (Awaiting payment)
 * 2. Paid (Ready to dispatch)
 * 3. Shipped (In transit)
 * 4. Delivered (Completed & team commission released)
 * Cancelled & Refunded states supported.
 */

const REASON_MIN = 3;
const REASON_MAX = 200;

export type UnifiedOrderStatus = "pending" | "paid" | "shipped" | "delivered" | "cancelled";

const UNIFIED_STATUS_LABELS: Record<UnifiedOrderStatus, string> = {
  pending: "Payment Pending",
  paid: "Paid (Awaiting Dispatch)",
  shipped: "Shipped (In Transit)",
  delivered: "Delivered (Completed)",
  cancelled: "Cancelled",
};

function getUnifiedStatus(status: string, deliveryStatus?: string): UnifiedOrderStatus {
  if (status === "cancelled" || deliveryStatus === "cancelled") return "cancelled";
  if (deliveryStatus === "delivered") return "delivered";
  if (deliveryStatus === "shipped") return "shipped";
  if (status === "paid") return "paid";
  return "pending";
}

const isRefundable = (order: OrderRow) =>
  order.status === "paid" && (order.deliveryStatus === "pending" || order.deliveryStatus === "shipped");

interface OrderRow {
  id: string;
  createdAt?: number | string;
  buyerId: string;
  sellerId: string;
  amountPaise: number;
  status: string;
  deliveryStatus?: string;
  items?: OrderItem[];
  shippingAddressSnapshot?: Address;
  paymentMethod?: string;
  adminNote?: string;
}

interface OrdersSummary {
  total: number;
  paid: number;
  pending: number;
  delivered: number;
  revenuePaise: number;
}

type DateRangeKey = "all" | "30d" | "7d";
type LoadState = "idle" | "loading" | "ready" | "error";

function formatOrderDate(val: number | string | undefined): string {
  if (!val) return "—";
  if (typeof val === "string" && val.includes("/")) return val;
  const d = new Date(val);
  if (isNaN(d.getTime())) return String(val);
  return `${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear()}`;
}

function AdminOrdersContent() {
  const { user } = useAuth();
  const searchParams = useSearchParams();

  // Filters from query params
  const statusFilter = searchParams.get("status");
  const deliveryStatusFilter = searchParams.get("deliveryStatus");

  const [toast, setToast] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState(searchParams.get("q") || searchParams.get("search") || "");
  const [activeTab, setActiveTab] = useState<"all" | "paid" | "pending" | "delivered">(() => {
    if (deliveryStatusFilter === "delivered") return "delivered";
    if (statusFilter === "paid") return "paid";
    if (statusFilter === "pending") return "pending";
    return "all";
  });
  const [dateRange, setDateRange] = useState<DateRangeKey>("all");
  const [dateCutoffMs, setDateCutoffMs] = useState<number | null>(null);

  const handleDateRangeChange = useCallback((next: DateRangeKey) => {
    setDateRange(next);
    if (next === "all") {
      setDateCutoffMs(null);
      return;
    }
    const days = next === "7d" ? 7 : 30;
    setDateCutoffMs(Date.now() - days * 24 * 60 * 60 * 1000);
  }, []);

  // Refund dialog
  const [refundTarget, setRefundTarget] = useState<OrderRow | null>(null);
  const [refundReason, setRefundReason] = useState("");
  const [refunding, setRefunding] = useState(false);
  const [refundError, setRefundError] = useState("");
  const reasonLength = refundReason.trim().length;
  const reasonValid = reasonLength >= REASON_MIN && reasonLength <= REASON_MAX;

  // Manage Order Modal state
  const [manageTarget, setManageTarget] = useState<OrderRow | null>(null);
  const [selectedUnified, setSelectedUnified] = useState<UnifiedOrderStatus>("pending");
  const [updatingStatus, setUpdatingStatus] = useState<boolean>(false);
  const [manageError, setManageError] = useState<string>("");

  // Product images lookup
  const [productImages, setProductImages] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!db) return;
    const unsub = onSnapshot(
      collection(db, "products"),
      (snapshot) => {
        const map: Record<string, string> = {};
        snapshot.forEach((d) => {
          const data = d.data();
          if (data.imageUrl) {
            map[d.id] = data.imageUrl;
          }
        });
        setProductImages(map);
      },
      (err) => {
        console.error("Products error in AdminOrdersPage:", err);
      }
    );
    return () => unsub();
  }, []);

  const effectiveStatus = statusFilter ?? (activeTab === "paid" ? "paid" : activeTab === "pending" ? "pending" : null);
  const effectiveDeliveryStatus = deliveryStatusFilter ?? (activeTab === "delivered" ? "delivered" : null);

  const fetchPage = useCallback(
    async (cursor: string | null): Promise<Page<OrderRow, OrdersSummary>> => {
      if (!user) throw new Error("You are not signed in.");
      const token = await user.getIdToken();
      const params = new URLSearchParams();
      if (effectiveStatus) params.set("status", effectiveStatus);
      if (effectiveDeliveryStatus) params.set("deliveryStatus", effectiveDeliveryStatus);
      if (cursor) params.set("cursor", cursor);
      const suffix = params.toString() ? `?${params.toString()}` : "";
      const res = await fetch(`/api/admin/orders${suffix}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const text = await res.text();
      let body: Record<string, unknown> | null = null;
      try {
        body = text ? (JSON.parse(text) as Record<string, unknown>) : null;
      } catch {
        // Not JSON
      }
      if (!res.ok) {
        throw new Error((body?.error as string) || "Couldn't load orders.");
      }
      const liveOrders = (body?.orders ?? []) as OrderRow[];
      return {
        items: liveOrders,
        nextCursor: (body?.nextCursor as string | null) ?? null,
        extra: body?.summary as OrdersSummary | undefined,
      };
    },
    [user, effectiveStatus, effectiveDeliveryStatus]
  );

  const list = useCursorList<OrderRow, OrdersSummary>(
    user ? `orders|${effectiveStatus ?? ""}|${effectiveDeliveryStatus ?? ""}` : null,
    fetchPage
  );
  const orders = list.items;
  const loadState: LoadState = user ? list.status : "loading";
  const fetchOrders = list.reload;

  const summary: OrdersSummary = useMemo(() => {
    if (list.extra) return list.extra;
    return {
      total: orders.length,
      paid: orders.filter((o) => (o.status || "").toLowerCase() === "paid").length,
      pending: orders.filter((o) => (o.status || "").toLowerCase() === "pending").length,
      delivered: orders.filter((o) => (o.deliveryStatus || "").toLowerCase() === "delivered").length,
      revenuePaise: orders
        .filter((o) => (o.status || "").toLowerCase() === "paid")
        .reduce((acc, o) => acc + (typeof o.amountPaise === "number" ? o.amountPaise : 0), 0),
    };
  }, [list.extra, orders]);

  const displayOrders = useMemo(() => {
    let raw = orders;
    if (dateCutoffMs !== null) {
      raw = raw.filter((o) => {
        if (!o.createdAt) return false;
        const ms = typeof o.createdAt === "number" ? o.createdAt : Date.parse(String(o.createdAt));
        return Number.isFinite(ms) && ms >= dateCutoffMs;
      });
    }
    if (!searchQuery.trim()) return raw;
    const q = searchQuery.toLowerCase().trim();
    return raw.filter(
      (o) =>
        o.id.toLowerCase().includes(q) ||
        o.buyerId.toLowerCase().includes(q) ||
        o.sellerId.toLowerCase().includes(q) ||
        o.status.toLowerCase().includes(q) ||
        (o.deliveryStatus && o.deliveryStatus.toLowerCase().includes(q))
    );
  }, [orders, dateCutoffMs, searchQuery]);

  const activeTotalCount = useMemo(() => {
    if (searchQuery.trim() || dateRange !== "all" || statusFilter || deliveryStatusFilter) {
      return displayOrders.length;
    }
    if (activeTab === "paid") return summary.paid;
    if (activeTab === "pending") return summary.pending;
    if (activeTab === "delivered") return summary.delivered;
    return summary.total;
  }, [searchQuery, dateRange, statusFilter, deliveryStatusFilter, displayOrders.length, activeTab, summary]);

  const openRefund = (order: OrderRow) => {
    setRefundTarget(order);
    setRefundReason("");
    setRefundError("");
  };

  const closeRefund = () => {
    if (refunding) return;
    setRefundTarget(null);
    setRefundError("");
  };

  const submitRefund = async () => {
    if (!user || !refundTarget || !reasonValid) return;
    setRefunding(true);
    setRefundError("");
    try {
      const token = await user.getIdToken();
      const res = await fetch("/api/admin/orders/refund", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ orderId: refundTarget.id, reason: refundReason.trim() }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || "Couldn't refund that order.");
      setRefundTarget(null);
      setToast(body.alreadyRefunded ? "That order was already refunded." : "Order refunded.");
      if (manageTarget?.id === refundTarget.id) {
        setManageTarget(null);
      }
      await fetchOrders();
    } catch (err: unknown) {
      setRefundError(err instanceof Error ? err.message : "Couldn't refund that order.");
    } finally {
      setRefunding(false);
    }
  };

  const openManage = (order: OrderRow) => {
    setManageTarget(order);
    setSelectedUnified(getUnifiedStatus(order.status, order.deliveryStatus));
    setManageError("");
  };

  const closeManage = () => {
    if (updatingStatus) return;
    setManageTarget(null);
    setManageError("");
  };

  const applyUnifiedStatus = async (targetStatus: UnifiedOrderStatus, reason?: string) => {
    if (!user || !manageTarget) return;
    setUpdatingStatus(true);
    setManageError("");
    try {
      const token = await user.getIdToken();
      let paymentStatus = "pending";
      let deliveryStatus = "pending";

      if (targetStatus === "paid") {
        paymentStatus = "paid";
        deliveryStatus = "pending";
      } else if (targetStatus === "shipped") {
        paymentStatus = "paid";
        deliveryStatus = "shipped";
      } else if (targetStatus === "delivered") {
        paymentStatus = "paid";
        deliveryStatus = "delivered";
      } else if (targetStatus === "cancelled") {
        paymentStatus = "cancelled";
        deliveryStatus = "cancelled";
      }

      const res = await fetch("/api/admin/orders/status", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          orderId: manageTarget.id,
          deliveryStatus,
          paymentStatus,
          reason,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to update order status");

      setToast(`Order status updated to ${UNIFIED_STATUS_LABELS[targetStatus]}.`);
      setManageTarget((prev) => (prev ? { ...prev, status: paymentStatus, deliveryStatus } : null));
      setSelectedUnified(targetStatus);
      await fetchOrders();
    } catch (err: unknown) {
      setManageError(err instanceof Error ? err.message : "Failed to update order status");
    } finally {
      setUpdatingStatus(false);
    }
  };

  const currentUnified: UnifiedOrderStatus = manageTarget
    ? getUnifiedStatus(manageTarget.status, manageTarget.deliveryStatus)
    : "pending";

  const currentStep =
    currentUnified === "pending"
      ? 1
      : currentUnified === "paid"
      ? 2
      : currentUnified === "shipped"
      ? 3
      : currentUnified === "delivered"
      ? 4
      : 0;

  const filterNote = [
    statusFilter ? `payment: ${statusFilter}` : null,
    deliveryStatusFilter ? `delivery: ${deliveryStatusFilter}` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className="sw-orders-root">
      {/* Top Panoramic Farmland Background with Tractor */}
      <div className="sw-orders-hero-bg print:hidden">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/images/orders-hero-panorama-exact.png"
          alt="Agriculture farmland panorama with tractor"
          className="w-full h-full object-cover object-right"
        />
        <div className="sw-orders-hero-fade" />
      </div>

      {/* Floating leaves in the sky matching reference image */}
      <div className="sw-reports-floating-leaf-1 hidden sm:block">
        <svg width="34" height="26" viewBox="0 0 34 26" fill="currentColor">
          <path d="M2 18C8 12 18 8 32 2C26 12 20 22 8 24C4 24 2 21 2 18Z" opacity="0.85" />
        </svg>
      </div>
      <div className="sw-reports-floating-leaf-2 hidden md:block">
        <svg width="24" height="18" viewBox="0 0 24 18" fill="currentColor">
          <path d="M1 12C5 8 12 5 23 1C19 8 14 15 6 16C3 16 1 14 1 12Z" opacity="0.8" />
        </svg>
      </div>

      {/* ── TOPBAR: Search, Cart, Bell, Super Admin Pill ── */}
      <header className="sw-orders-topbar print:hidden relative z-40">
        <div className="flex items-center gap-3 flex-1 min-w-0 order-2 sm:order-1 w-full sm:w-auto basis-full sm:basis-auto">
          <div className="sw-reports-search-pill !max-w-full sm:!max-w-96">
            <svg
              width="15"
              height="15"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="shrink-0 text-primary"
              aria-hidden="true"
            >
              <circle cx="11" cy="11" r="8" />
              <path d="m21 21-4.35-4.35" />
            </svg>
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search category, orders..."
              className="w-full bg-transparent border-none outline-none text-xs font-semibold text-text placeholder:text-text-muted"
            />
            <kbd className="sw-reports-kbd-badge hidden sm:inline-flex">Ctrl + K</kbd>
          </div>
        </div>

        {/* Right Controls: Cart, Bell, Super Admin Pill */}
        <div className="flex items-center gap-2 sm:gap-3 shrink-0 ml-auto order-1 sm:order-2">
          <Link
            href="/admin/orders"
            aria-label="Orders cart"
            className="sw-reports-icon-btn relative no-underline"
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="text-text"
              aria-hidden="true"
            >
              <circle cx="8" cy="21" r="1" />
              <circle cx="19" cy="21" r="1" />
              <path d="M2.05 2.05h2l2.66 12.42a2 2 0 0 0 2 1.58h9.78a2 2 0 0 0 1.95-1.57l1.65-7.43H5.12" />
            </svg>
            {summary.pending > 0 && (
              <span className="sw-reports-badge-danger">{summary.pending}</span>
            )}
          </Link>

          <button
            type="button"
            onClick={() => setActiveTab("pending")}
            className="sw-reports-icon-btn relative cursor-pointer"
            aria-label="Pending orders"
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="text-text"
              aria-hidden="true"
            >
              <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
              <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
            </svg>
            {summary.pending > 0 && (
              <span className="sw-reports-badge-danger">{summary.pending}</span>
            )}
          </button>

          <AdminUserMenu variant="reports" />
        </div>
      </header>

      {/* ── HERO BANNER: 3D Green Shopping Bag + Title & Subtitle ── */}
      <section className="sw-orders-hero-banner mb-5">
        <div className="flex items-center gap-4">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/images/orders-bag-transparent.png"
            alt="Orders Bag"
            className="w-16 h-16 sm:w-20 sm:h-20 object-contain drop-shadow-md shrink-0"
          />
          <div>
            <h1 className="font-serif text-3xl sm:text-4xl font-black text-[#064B2E] tracking-tight m-0">
              Orders
            </h1>
            <p className="m-0 mt-1 text-xs sm:text-sm font-semibold text-[#1E3A29]">
              Every order across the marketplace.
            </p>
          </div>
        </div>
      </section>

      {/* ── 4 METRIC STAT CARDS ── */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-4 mb-5 relative z-10">
        {/* Card 1: Total Orders */}
        <div className="rounded-2xl p-2.5 sm:p-3.5 bg-gradient-to-b from-[#eefaf3] via-[#e4f7ec] to-[#cbf2dc] border border-surface/90 shadow-sm flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <span className="w-8 h-8 sm:w-10 sm:h-10 rounded-full bg-[#16a34a] text-primary-fg flex items-center justify-center shadow-xs shrink-0">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                <circle cx="8" cy="21" r="1" /><circle cx="19" cy="21" r="1" />
                <path d="M2.05 2.05h2l2.66 12.42a2 2 0 0 0 2 1.58h9.78a2 2 0 0 0 1.95-1.57l1.65-7.43H5.12" />
              </svg>
            </span>
            <div className="min-w-0">
              <span className="block text-base sm:text-2xl font-black text-[#143d22] leading-none tabular-nums truncate">
                {summary.total.toLocaleString("en-IN")}
              </span>
              <span className="block text-micro sm:text-xs font-semibold text-[#2d553e] mt-1 tracking-tight truncate">Total Orders</span>
            </div>
          </div>
          <div className="hidden sm:block w-16 sm:w-20 h-9 shrink-0">
            <svg viewBox="0 0 80 35" className="w-full h-full" fill="none">
              <defs>
                <linearGradient id="orderSpark1" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#22c55e" stopOpacity="0.4" />
                  <stop offset="100%" stopColor="#22c55e" stopOpacity="0" />
                </linearGradient>
              </defs>
              <path d="M0 28 Q 20 28 35 18 T 65 14 T 80 8 L 80 35 L 0 35 Z" fill="url(#orderSpark1)" />
              <path d="M0 28 Q 20 28 35 18 T 65 14 T 80 8" stroke="#16a34a" strokeWidth="2.5" strokeLinecap="round" />
            </svg>
          </div>
        </div>

        {/* Card 2: Delivered */}
        <div className="rounded-2xl p-2.5 sm:p-3.5 bg-gradient-to-b from-[#f0f8ff] via-[#e4f2ff] to-[#cae8ff] border border-surface/90 shadow-sm flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <span className="w-8 h-8 sm:w-10 sm:h-10 rounded-full bg-[#0284c7] text-primary-fg flex items-center justify-center shadow-xs shrink-0">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="20 6 9 17 4 12" />
              </svg>
            </span>
            <div className="min-w-0">
              <span className="block text-base sm:text-2xl font-black text-[#0f3657] leading-none tabular-nums truncate">
                {summary.delivered.toLocaleString("en-IN")}
              </span>
              <span className="block text-micro sm:text-xs font-semibold text-[#1e4a70] mt-1 tracking-tight truncate">Delivered</span>
            </div>
          </div>
          <div className="hidden sm:block w-16 sm:w-20 h-9 shrink-0">
            <svg viewBox="0 0 80 35" className="w-full h-full" fill="none">
              <defs>
                <linearGradient id="orderSpark2" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#0284c7" stopOpacity="0.4" />
                  <stop offset="100%" stopColor="#0284c7" stopOpacity="0" />
                </linearGradient>
              </defs>
              <path d="M0 26 Q 25 30 40 18 T 65 12 T 80 6 L 80 35 L 0 35 Z" fill="url(#orderSpark2)" />
              <path d="M0 26 Q 25 30 40 18 T 65 12 T 80 6" stroke="#0284c7" strokeWidth="2.5" strokeLinecap="round" />
            </svg>
          </div>
        </div>

        {/* Card 3: Pending */}
        <div className="rounded-2xl p-2.5 sm:p-3.5 bg-gradient-to-b from-[#fff6ef] via-[#ffeedd] to-[#feddc5] border border-surface/90 shadow-sm flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <span className="w-8 h-8 sm:w-10 sm:h-10 rounded-full bg-[#ea580c] text-primary-fg flex items-center justify-center shadow-xs shrink-0">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
                <circle cx="12" cy="12" r="10" />
                <polyline points="12 6 12 12 16 14" />
              </svg>
            </span>
            <div className="min-w-0">
              <span className="block text-base sm:text-2xl font-black text-[#6d2808] leading-none tabular-nums truncate">
                {summary.pending.toLocaleString("en-IN")}
              </span>
              <span className="block text-micro sm:text-xs font-semibold text-[#8c3a10] mt-1 tracking-tight truncate">Pending</span>
            </div>
          </div>
          <div className="hidden sm:block w-16 sm:w-20 h-9 shrink-0">
            <svg viewBox="0 0 80 35" className="w-full h-full" fill="none">
              <defs>
                <linearGradient id="orderSpark3" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#ea580c" stopOpacity="0.4" />
                  <stop offset="100%" stopColor="#ea580c" stopOpacity="0" />
                </linearGradient>
              </defs>
              <path d="M0 28 Q 20 28 35 22 T 55 16 T 80 10 L 80 35 L 0 35 Z" fill="url(#orderSpark3)" />
              <path d="M0 28 Q 20 28 35 22 T 55 16 T 80 10" stroke="#ea580c" strokeWidth="2.5" strokeLinecap="round" />
            </svg>
          </div>
        </div>

        {/* Card 4: Total Revenue */}
        <div className="rounded-2xl p-2.5 sm:p-3.5 bg-gradient-to-b from-[#f8f3ff] via-[#f1e6ff] to-[#e4d1ff] border border-surface/90 shadow-sm flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <span className="w-8 h-8 sm:w-10 sm:h-10 rounded-full bg-[#9333ea] text-primary-fg flex items-center justify-center shadow-xs shrink-0">
              <span className="text-sm sm:text-base font-bold">₹</span>
            </span>
            <div className="min-w-0">
              <span className="block text-base sm:text-xl font-black text-[#431475] leading-none tabular-nums">
                {formatPaise(summary.revenuePaise)}
              </span>
              <span className="block text-micro sm:text-xs font-semibold text-[#5a2198] mt-1 tracking-tight truncate">Total Revenue</span>
            </div>
          </div>
          <div className="hidden sm:flex w-16 sm:w-20 h-9 shrink-0 items-end justify-end gap-1 pb-1">
            <div className="w-2.5 h-3.5 rounded-t-sm bg-[#9333ea]/40" />
            <div className="w-2.5 h-5 rounded-t-sm bg-[#9333ea]/60" />
            <div className="w-2.5 h-7 rounded-t-sm bg-[#9333ea]/75" />
            <div className="w-2.5 h-6 rounded-t-sm bg-[#9333ea]/65" />
            <div className="w-2.5 h-8 rounded-t-sm bg-[#9333ea]" />
          </div>
        </div>
      </div>

      {/* ── FILTER TABS & DATE RANGE ── */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-5 relative z-10">
        <div className="flex flex-wrap items-center gap-2">
          {/* All Orders */}
          <button
            type="button"
            onClick={() => setActiveTab("all")}
            className={`px-4 py-2 rounded-full text-xs font-bold transition-all flex items-center gap-2 cursor-pointer ${
              activeTab === "all"
                ? "bg-[#0e3e28] text-primary-fg shadow-sm"
                : "bg-surface/85 text-[#19241d] border border-surface/90 hover:bg-surface"
            }`}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
              <rect x="3" y="3" width="7" height="7" rx="1.5" />
              <rect x="14" y="3" width="7" height="7" rx="1.5" />
              <rect x="14" y="14" width="7" height="7" rx="1.5" />
              <rect x="3" y="14" width="7" height="7" rx="1.5" />
            </svg>
            <span>All Orders ({summary.total.toLocaleString("en-IN")})</span>
          </button>

          {/* Paid */}
          <button
            type="button"
            onClick={() => setActiveTab("paid")}
            className={`px-4 py-2 rounded-full text-xs font-bold transition-all flex items-center gap-2 cursor-pointer ${
              activeTab === "paid"
                ? "bg-[#0e3e28] text-primary-fg shadow-sm"
                : "bg-surface/85 text-[#19241d] border border-surface/90 hover:bg-surface"
            }`}
          >
            <span className="w-4 h-4 rounded-full bg-[#16a34a] text-primary-fg flex items-center justify-center shrink-0">
              <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="20 6 9 17 4 12" />
              </svg>
            </span>
            <span>Paid ({summary.paid.toLocaleString("en-IN")})</span>
          </button>

          {/* Pending */}
          <button
            type="button"
            onClick={() => setActiveTab("pending")}
            className={`px-4 py-2 rounded-full text-xs font-bold transition-all flex items-center gap-2 cursor-pointer ${
              activeTab === "pending"
                ? "bg-[#0e3e28] text-primary-fg shadow-sm"
                : "bg-surface/85 text-[#19241d] border border-surface/90 hover:bg-surface"
            }`}
          >
            <span className="w-4 h-4 rounded-full bg-[#ea580c] text-primary-fg flex items-center justify-center shrink-0">
              <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round">
                <circle cx="12" cy="12" r="10" />
                <polyline points="12 6 12 12 16 14" />
              </svg>
            </span>
            <span>Pending ({summary.pending.toLocaleString("en-IN")})</span>
          </button>

          {/* Delivered */}
          <button
            type="button"
            onClick={() => setActiveTab("delivered")}
            className={`px-4 py-2 rounded-full text-xs font-bold transition-all flex items-center gap-2 cursor-pointer ${
              activeTab === "delivered"
                ? "bg-[#0e3e28] text-primary-fg shadow-sm"
                : "bg-surface/85 text-[#19241d] border border-surface/90 hover:bg-surface"
            }`}
          >
            <span className="w-4 h-4 rounded-full bg-[#0284c7] text-primary-fg flex items-center justify-center shrink-0">
              <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <rect x="1" y="3" width="15" height="13" rx="2" />
                <polygon points="16 8 20 8 23 11 23 16 16 16 8" />
              </svg>
            </span>
            <span>Delivered ({summary.delivered.toLocaleString("en-IN")})</span>
          </button>
        </div>

        {/* Right: Date Range Dropdown */}
        <div className="relative flex items-center">
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="text-[#16a34a] pointer-events-none absolute left-3.5"
            aria-hidden="true"
          >
            <rect x="3" y="4" width="18" height="18" rx="2" ry="2" />
            <line x1="16" y1="2" x2="16" y2="6" />
            <line x1="8" y1="2" x2="8" y2="6" />
            <line x1="3" y1="10" x2="21" y2="10" />
          </svg>
          <select
            aria-label="Filter orders by date range"
            value={dateRange}
            onChange={(e) => handleDateRangeChange(e.target.value as DateRangeKey)}
            className="appearance-none pl-9 pr-8 py-2 rounded-full bg-surface/85 text-[#19241d] border border-surface/90 shadow-2xs hover:bg-surface text-xs font-bold cursor-pointer outline-none"
          >
            <option value="all">All Time</option>
            <option value="30d">Last 30 Days</option>
            <option value="7d">Last 7 Days</option>
          </select>
          <svg
            width="12"
            height="12"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="text-gray-500 pointer-events-none absolute right-3"
            aria-hidden="true"
          >
            <path d="m6 9 6 6 6-6" />
          </svg>
        </div>
      </div>

      {toast && <Toast isOpen title={toast} onClose={() => setToast(null)} />}

      {/* Loading state skeleton */}
      {loadState === "loading" && orders.length === 0 && (
        <div className="flex flex-col gap-2 relative z-10" aria-busy="true">
          <span className="sr-only">Loading orders</span>
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <Skeleton key={i} className="h-14 rounded-2xl" />
          ))}
        </div>
      )}

      {/* Error state */}
      {loadState === "error" && orders.length === 0 && (
        <div className="relative z-10 mb-6">
          <ErrorState title="Couldn't load orders" message={list.error} onRetry={fetchOrders} />
        </div>
      )}

      {/* Empty State when filter yields 0 */}
      {displayOrders.length === 0 && loadState === "ready" && (
        <div className="bg-surface/90 backdrop-blur-xl border border-surface/95 rounded-3xl shadow-sm p-8 text-center relative z-10 mb-6">
          <p className="text-sm font-bold text-text-muted">
            {filterNote ? `No orders match filter: ${filterNote}` : "No orders match that filter."}
          </p>
        </div>
      )}

      {/* ── ORDERS TABLE (Pixel-to-Pixel Reference Styling) ── */}
      {displayOrders.length > 0 && (
        <div className="bg-surface/90 backdrop-blur-xl border border-surface/95 rounded-3xl shadow-sm p-4 sm:p-5 relative z-10 mb-6">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="bg-[#e4f2e8] text-[#1e4a30] text-xs font-semibold rounded-2xl">
                  <th className="py-3 px-4 first:rounded-l-2xl font-bold">
                    <div className="flex items-center gap-1.5">
                      <span>Order</span>
                      <span className="text-micro text-[#1e4a30]/60">⇅</span>
                    </div>
                  </th>
                  <th className="py-3 px-4 font-bold">
                    <div className="flex items-center gap-1.5">
                      <span>Date</span>
                      <span className="text-micro text-[#1e4a30]/60">⇅</span>
                    </div>
                  </th>
                  <th className="py-3 px-4 font-bold">
                    <div className="flex items-center gap-1.5">
                      <span>Buyer</span>
                      <span className="text-micro text-[#1e4a30]/60">⇅</span>
                    </div>
                  </th>
                  <th className="py-3 px-4 font-bold">
                    <div className="flex items-center gap-1.5">
                      <span>Seller</span>
                      <span className="text-micro text-[#1e4a30]/60">⇅</span>
                    </div>
                  </th>
                  <th className="py-3 px-4 font-bold">
                    <div className="flex items-center gap-1.5">
                      <span>Total</span>
                      <span className="text-micro text-[#1e4a30]/60">⇅</span>
                    </div>
                  </th>
                  <th className="py-3 px-4 font-bold">
                    <div className="flex items-center gap-1.5">
                      <span>Payment</span>
                      <span className="text-micro text-[#1e4a30]/60">⇅</span>
                    </div>
                  </th>
                  <th className="py-3 px-4 font-bold">
                    <div className="flex items-center gap-1.5">
                      <span>Delivery</span>
                      <span className="text-micro text-[#1e4a30]/60">⇅</span>
                    </div>
                  </th>
                  <th className="py-3 px-4 last:rounded-r-2xl font-bold text-center">
                    <div className="flex items-center justify-center gap-1.5">
                      <span>Actions</span>
                      <span className="text-micro text-[#1e4a30]/60">⇅</span>
                    </div>
                  </th>
                </tr>
              </thead>
              <tbody>
                {displayOrders.map((order) => {
                  const pStatus = (order.status || "pending").toLowerCase();
                  const dStatus = (order.deliveryStatus || "pending").toLowerCase();

                  return (
                    <tr key={order.id} className="border-b border-black/[0.04] hover:bg-[#f0f8f2]/60 transition-colors">
                      <td className="py-3.5 px-4">
                        <span className="px-2.5 py-1 rounded-full bg-[#f1f6f2] font-mono text-xs font-semibold text-[#1e3d2a] inline-block">
                          {order.id.slice(0, 13)}
                        </span>
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-1.5 text-xs text-[#2a4535] font-semibold">
                          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-gray-400">
                            <rect x="3" y="4" width="18" height="18" rx="2" ry="2" />
                            <line x1="16" y1="2" x2="16" y2="6" />
                            <line x1="8" y1="2" x2="8" y2="6" />
                            <line x1="3" y1="10" x2="21" y2="10" />
                          </svg>
                          <span>{formatOrderDate(order.createdAt)}</span>
                        </div>
                      </td>
                      <td className="py-3.5 px-4 font-mono text-xs text-[#1e3d2a] font-semibold">
                        {order.buyerId}
                      </td>
                      <td className="py-3.5 px-4 font-mono text-xs text-[#1e3d2a] font-semibold">
                        {order.sellerId}
                      </td>
                      <td className="py-3.5 px-4 text-xs font-black text-[#143d22]">
                        {formatPaise(order.amountPaise)}
                      </td>
                      <td className="py-3.5 px-4">
                        {pStatus === "paid" ? (
                          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#dcfce7] text-[#16a34a] text-xs font-bold shadow-2xs">
                            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                              <polyline points="20 6 9 17 4 12" />
                            </svg>
                            Paid
                          </span>
                        ) : pStatus === "pending" ? (
                          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#ffedd5] text-[#ea580c] text-xs font-bold shadow-2xs">
                            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
                              <circle cx="12" cy="12" r="10" />
                              <polyline points="12 6 12 12 16 14" />
                            </svg>
                            Pending
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#fee2e2] text-[#dc2626] text-xs font-bold">
                            {pStatus}
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-4">
                        {dStatus === "delivered" ? (
                          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#dcfce7] text-[#16a34a] text-xs font-bold shadow-2xs">
                            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                              <rect x="1" y="3" width="15" height="13" rx="2" />
                              <polygon points="16 8 20 8 23 11 23 16 16 16 8" />
                              <circle cx="5.5" cy="18.5" r="2.5" />
                              <circle cx="18.5" cy="18.5" r="2.5" />
                            </svg>
                            Delivered
                          </span>
                        ) : dStatus === "pending" ? (
                          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#ffedd5] text-[#ea580c] text-xs font-bold shadow-2xs">
                            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
                              <circle cx="12" cy="12" r="10" />
                              <polyline points="12 6 12 12 16 14" />
                            </svg>
                            Pending
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#e0f2fe] text-[#0284c7] text-xs font-bold">
                            {dStatus}
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-center">
                        <button
                          type="button"
                          onClick={() => openManage(order)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-surface border border-[#d6e3db] text-[#1e3d2a] hover:bg-emerald-50 text-xs font-semibold shadow-2xs transition-colors cursor-pointer"
                        >
                          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-[#16a34a]">
                            <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z" />
                            <circle cx="12" cy="12" r="3" />
                          </svg>
                          <span>View</span>
                          <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="text-gray-400">
                            <path d="m6 9 6 6 6-6" />
                          </svg>
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Table Footer / Pagination */}
          <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-4 border-t border-emerald-950/5 text-xs text-[#486352] font-medium">
            <span>
              Showing 1 – {displayOrders.length.toLocaleString("en-IN")} of {activeTotalCount.toLocaleString("en-IN")}{" "}
              {activeTotalCount === 1 ? "order" : "orders"}
            </span>
            <LoadMore
              hasMore={Boolean(list.nextCursor)}
              loading={list.loadingMore}
              error={list.moreError}
              announcement={list.announcement}
              onLoadMore={list.loadMore}
            />
          </div>
        </div>
      )}

      {/* ── Refund Modal ── */}
      <Modal
        isOpen={refundTarget !== null}
        onClose={closeRefund}
        dismissible={!refunding}
        title="Refund this order?"
        description={
          refundTarget
            ? `Refund ${formatCataloguePaise(refundTarget.amountPaise)} for order ${refundTarget.id.slice(0, 12)}. Commission for this order will be reversed. This is a recorded mock refund; no real money moves until M7.`
            : undefined
        }
        actions={
          <>
            <Button variant="ghost" onClick={closeRefund} disabled={refunding}>
              Cancel
            </Button>
            <Button variant="danger" onClick={submitRefund} loading={refunding} disabled={!reasonValid}>
              Refund
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-1.5">
          <Textarea
            label="Reason (required)"
            value={refundReason}
            required
            maxLength={REASON_MAX}
            disabled={refunding}
            aria-invalid={refundReason.length > 0 && !reasonValid ? "true" : undefined}
            aria-describedby="sw-refund-reason-help"
            onChange={(e) => {
              setRefundReason(e.target.value);
              if (refundError) setRefundError("");
            }}
          />
          <p
            id="sw-refund-reason-help"
            className={`m-0 text-meta ${refundReason.length > 0 && !reasonValid ? "text-danger" : "text-text-muted"}`}
          >
            {refundReason.length > 0 && !reasonValid
              ? `Enter at least ${REASON_MIN} characters.`
              : `${REASON_MIN}–${REASON_MAX} characters.`}{" "}
            <span className="tabular-nums">
              {reasonLength}/{REASON_MAX}
            </span>
          </p>
        </div>
        {refundError && (
          <p role="alert" className="m-0 mt-3 text-body text-danger">
            {refundError}
          </p>
        )}
      </Modal>

      {/* ── User-Friendly Manage Order Modal ── */}
      <Modal
        isOpen={manageTarget !== null}
        onClose={closeManage}
        dismissible={!updatingStatus}
        size="lg"
        title={`Order #${manageTarget?.id.slice(0, 12)}`}
        description="View order details and manage status in one click."
        actions={
          <Button variant="primary" onClick={closeManage} disabled={updatingStatus}>
            Done
          </Button>
        }
      >
        {manageTarget && (
          <div className="flex flex-col gap-4 text-left">
            {/* Visual Lifecycle Stepper */}
            {currentStep > 0 && (
              <div className="flex items-center justify-between px-2.5 sm:px-3 py-2 sm:py-2.5 bg-surface-muted border border-border rounded-lg text-xs sm:text-meta overflow-x-auto">
                <div className={`flex items-center gap-1 sm:gap-1.5 font-medium shrink-0 ${currentStep >= 1 ? "text-primary" : "text-text-muted"}`}>
                  <span className={`w-5 h-5 rounded-full flex items-center justify-center text-meta font-bold ${currentStep >= 1 ? "bg-primary text-primary-fg" : "bg-border text-text-muted"}`}>
                    1
                  </span>
                  <span>Pending</span>
                </div>
                <div className={`flex-1 min-w-2 h-0.5 mx-1 sm:mx-2 ${currentStep >= 2 ? "bg-primary" : "bg-border"}`} />
                <div className={`flex items-center gap-1 sm:gap-1.5 font-medium shrink-0 ${currentStep >= 2 ? "text-primary" : "text-text-muted"}`}>
                  <span className={`w-5 h-5 rounded-full flex items-center justify-center text-meta font-bold ${currentStep >= 2 ? "bg-primary text-primary-fg" : "bg-border text-text-muted"}`}>
                    2
                  </span>
                  <span>Paid</span>
                </div>
                <div className={`flex-1 min-w-2 h-0.5 mx-1 sm:mx-2 ${currentStep >= 3 ? "bg-primary" : "bg-border"}`} />
                <div className={`flex items-center gap-1 sm:gap-1.5 font-medium shrink-0 ${currentStep >= 3 ? "text-primary" : "text-text-muted"}`}>
                  <span className={`w-5 h-5 rounded-full flex items-center justify-center text-meta font-bold ${currentStep >= 3 ? "bg-primary text-primary-fg" : "bg-border text-text-muted"}`}>
                    3
                  </span>
                  <span>Shipped</span>
                </div>
                <div className={`flex-1 min-w-2 h-0.5 mx-1 sm:mx-2 ${currentStep >= 4 ? "bg-primary" : "bg-border"}`} />
                <div className={`flex items-center gap-1 sm:gap-1.5 font-medium shrink-0 ${currentStep >= 4 ? "text-primary" : "text-text-muted"}`}>
                  <span className={`w-5 h-5 rounded-full flex items-center justify-center text-meta font-bold ${currentStep >= 4 ? "bg-primary text-primary-fg" : "bg-border text-text-muted"}`}>
                    4
                  </span>
                  <span>Delivered</span>
                </div>
              </div>
            )}

            {/* Quick 1-Click Action Card */}
            {currentUnified === "pending" && (
              <div className="p-3.5 bg-amber-500/10 border border-amber-500/25 rounded-lg flex flex-col gap-2.5">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-body text-amber-900 dark:text-amber-200">
                    Awaiting Payment
                  </span>
                  <span className="sw-orders-badge-pending">Action Needed</span>
                </div>
                <p className="m-0 text-meta text-text-secondary">
                  If the client paid offline, mark this order as paid to prepare it for shipping and generate team commissions.
                </p>
                <div className="flex flex-wrap sm:flex-nowrap gap-2 pt-1">
                  <Button
                    variant="primary"
                    className="flex-1 w-full sm:w-auto"
                    onClick={() => applyUnifiedStatus("paid")}
                    loading={updatingStatus}
                  >
                    ✓ Mark as Paid
                  </Button>
                  <Button
                    variant="danger"
                    className="w-full sm:w-auto"
                    onClick={() => applyUnifiedStatus("cancelled")}
                    loading={updatingStatus}
                  >
                    Cancel Order
                  </Button>
                </div>
              </div>
            )}

            {currentUnified === "paid" && (
              <div className="p-3.5 bg-blue-500/10 border border-blue-500/25 rounded-lg flex flex-col gap-2.5">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-body text-blue-900 dark:text-blue-200">
                    Paid & Ready for Dispatch
                  </span>
                  <span className="sw-orders-badge-shipped">Ready to Ship</span>
                </div>
                <p className="m-0 text-meta text-text-secondary">
                  Package the items and click below once the order has been dispatched.
                </p>
                <div className="flex flex-wrap sm:flex-nowrap gap-2 pt-1 items-stretch sm:items-center">
                  <Button
                    variant="primary"
                    className="flex-1 w-full sm:w-auto"
                    onClick={() => applyUnifiedStatus("shipped")}
                    loading={updatingStatus}
                  >
                    🚚 Mark as Shipped (In Transit)
                  </Button>
                  {isRefundable(manageTarget) && (
                    <Button
                      variant="outline"
                      className="w-full sm:w-auto"
                      onClick={() => openRefund(manageTarget)}
                    >
                      Refund
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    className="text-danger hover:text-danger hover:bg-danger/10 w-full sm:w-auto"
                    onClick={() => applyUnifiedStatus("cancelled")}
                    loading={updatingStatus}
                  >
                    Cancel
                  </Button>
                </div>
              </div>
            )}

            {currentUnified === "shipped" && (
              <div className="p-3.5 bg-amber-500/10 border border-amber-500/25 rounded-lg flex flex-col gap-2.5">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-body text-amber-900 dark:text-amber-200">
                    In Transit
                  </span>
                  <span className="sw-orders-badge-shipped">Shipped</span>
                </div>
                <p className="m-0 text-meta text-text-secondary">
                  Order is on the way. Confirm delivery once the customer receives the package.
                </p>
                <div className="flex flex-wrap sm:flex-nowrap gap-2 pt-1 items-stretch sm:items-center">
                  <Button
                    variant="primary"
                    className="flex-1 w-full sm:w-auto"
                    onClick={() => applyUnifiedStatus("delivered")}
                    loading={updatingStatus}
                  >
                    📦 Confirm Delivered (Release Commissions)
                  </Button>
                  {isRefundable(manageTarget) && (
                    <Button
                      variant="outline"
                      className="w-full sm:w-auto"
                      onClick={() => openRefund(manageTarget)}
                    >
                      Refund
                    </Button>
                  )}
                </div>
                <span className="text-meta text-text-muted">
                  ℹ️ Confirming delivery releases team commissions to wallets and updates delivery statistics.
                </span>
              </div>
            )}

            {currentUnified === "delivered" && (
              <div className="p-3.5 bg-primary-soft border border-primary/20 rounded-lg flex items-center justify-between">
                <div className="flex items-center gap-2 text-primary font-medium">
                  <span className="text-xl">✓</span>
                  <span>Order is Delivered & Completed</span>
                </div>
                <span className="sw-orders-badge-delivered">Completed</span>
              </div>
            )}

            {currentUnified === "cancelled" && (
              <div className="p-3.5 bg-danger/10 border border-danger/20 rounded-lg flex items-center justify-between">
                <div className="flex items-center gap-2 text-danger font-medium">
                  <span className="text-xl">✕</span>
                  <span>This order was cancelled</span>
                </div>
                <span className="sw-orders-badge-cancelled">Cancelled</span>
              </div>
            )}

            {manageTarget.status === "refunded" && (
              <div className="p-3.5 bg-surface-muted border border-border rounded-lg flex items-center justify-between">
                <div className="flex items-center gap-2 text-text-secondary font-medium">
                  <span className="text-xl">↩</span>
                  <span>This order was refunded</span>
                </div>
                <span className="sw-orders-badge-refunded">Refunded</span>
              </div>
            )}

            {/* Customer Shipping Address Card */}
            {manageTarget.shippingAddressSnapshot && (
              <div className="p-3 bg-surface border border-border rounded-lg text-body flex flex-col gap-1">
                <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-1">
                  <span className="font-semibold text-text">
                    📍 {manageTarget.shippingAddressSnapshot.name}
                  </span>
                  {manageTarget.shippingAddressSnapshot.phone && (
                    <span className="font-mono text-meta text-primary font-medium">
                      📞 {manageTarget.shippingAddressSnapshot.phone}
                    </span>
                  )}
                </div>
                <p className="m-0 text-meta text-text-secondary break-words">
                  {manageTarget.shippingAddressSnapshot.street}, {manageTarget.shippingAddressSnapshot.city},{" "}
                  {manageTarget.shippingAddressSnapshot.state} - {manageTarget.shippingAddressSnapshot.postalCode}
                </p>
              </div>
            )}

            {/* Products Card */}
            <div className="border border-border rounded-lg overflow-hidden">
              <div className="px-3 py-2 bg-surface-muted text-meta font-medium text-text-secondary flex justify-between">
                <span>Products in Order</span>
                <span>Amount</span>
              </div>
              <div className="p-3 flex flex-col gap-2.5">
                {manageTarget.items && manageTarget.items.length > 0 ? (
                  manageTarget.items.map((item, idx) => (
                    <div key={idx} className="flex justify-between items-center gap-3 text-meta">
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <ProductImage
                          src={productImages[item.productId]}
                          alt={item.nameSnapshot || "Product"}
                          className="w-12 h-12 rounded-lg shrink-0 border border-border bg-surface-muted"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="m-0 font-medium text-text text-body break-words">{item.nameSnapshot}</p>
                          <span className="text-text-muted">
                            {item.sizeLabelSnapshot ? `${item.sizeLabelSnapshot} · ` : ""}
                            {item.packSize && item.packSize > 1 ? `Pack of ${item.packSize} × ` : ""}
                            Qty: {item.qty}
                          </span>
                        </div>
                      </div>
                      <span className="font-semibold tabular-nums text-text text-body shrink-0 ml-2">
                        {formatPaise(item.pricePaiseSnapshot || item.unitPricePaiseSnapshot || 0)}
                      </span>
                    </div>
                  ))
                ) : (
                  <div className="flex justify-between items-center text-meta">
                    <span className="text-text font-medium">Order Items</span>
                    <span className="font-semibold tabular-nums text-text text-body shrink-0 ml-2">
                      {formatPaise(manageTarget.amountPaise)}
                    </span>
                  </div>
                )}
              </div>
              <div className="px-3 py-2.5 bg-surface-muted border-t border-border flex justify-between items-center">
                <span className="font-semibold text-text">Total Order Amount</span>
                <span className="font-display font-bold text-lg text-primary tabular-nums shrink-0 ml-2">
                  {formatPaise(manageTarget.amountPaise)}
                </span>
              </div>
            </div>

            {/* Manual Status Selector */}
            <div className="pt-2 border-t border-border flex flex-col gap-2">
              <div className="flex justify-between items-center flex-wrap gap-2">
                <label htmlFor="unified-status-select" className="text-meta font-medium text-text-secondary">
                  Change status manually:
                </label>
                {selectedUnified !== currentUnified && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => applyUnifiedStatus(selectedUnified)}
                    loading={updatingStatus}
                  >
                    Save Status Change
                  </Button>
                )}
              </div>
              <Select
                id="unified-status-select"
                value={selectedUnified}
                onChange={(e) => setSelectedUnified(e.target.value as UnifiedOrderStatus)}
                disabled={updatingStatus}
              >
                <option value="pending">⏳ Payment Pending</option>
                <option value="paid">💳 Paid (Awaiting Dispatch)</option>
                <option value="shipped">🚚 Shipped (In Transit)</option>
                <option value="delivered">📦 Delivered (Completed)</option>
                <option value="cancelled">✕ Cancelled</option>
              </Select>
            </div>

            {manageError && (
              <p role="alert" className="m-0 text-body text-danger">
                {manageError}
              </p>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}

function AdminOrdersLoading() {
  return (
    <div className="p-6 flex flex-col gap-4" aria-busy="true">
      <Skeleton className="h-24 rounded-2xl" />
      <Skeleton className="h-96 rounded-2xl" />
    </div>
  );
}

export default function AdminOrdersPage() {
  return (
    <Suspense fallback={<AdminOrdersLoading />}>
      <AdminOrdersContent />
    </Suspense>
  );
}

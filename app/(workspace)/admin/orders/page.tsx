"use client";

import React, { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { collection, onSnapshot } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { useAuth } from "@/components/AuthProvider";
import { AdminHeroBanner } from "@/components/layout/AdminHeroBanner";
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
  buyerName?: string;
  sellerId: string;
  sellerName?: string;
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

function formatParty(name?: string, id?: string): { primary: string; secondary?: string } {
  if (name && name.trim()) {
    return { primary: name.trim(), secondary: id ? `${id.slice(0, 8)}…` : undefined };
  }
  if (!id) return { primary: "—" };
  return { primary: id.length > 10 ? `${id.slice(0, 10)}…` : id };
}

function capitalize(word: string): string {
  if (!word) return "—";
  return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
}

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
    <div className="flex flex-col gap-5">
      {/* Branded Photo Hero Header */}
      <AdminHeroBanner
        bgImage="/tractor-field.jpg"
        bgPosition="object-[62%_42%]"
        bgFrameClass="w-[62%] sm:w-[52%] lg:w-[46%]"
        eyebrow="Orders & Fulfilment"
        title="Manage"
        accentWord="Orders"
        description="Track every order, payment, and delivery across Swaraj Agrotech."
        actions={
          <div className="relative flex items-center w-full sm:w-72">
            <svg
              width="15"
              height="15"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="text-emerald-700 absolute left-3.5 pointer-events-none"
              aria-hidden="true"
            >
              <circle cx="11" cy="11" r="8" />
              <path d="m21 21-4.35-4.35" />
            </svg>
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search order ID, buyer, seller…"
              className="w-full h-11 pl-10 pr-4 rounded-full border border-emerald-200 dark:border-border bg-surface/95 text-xs font-medium text-text placeholder:text-text-muted outline-none shadow-md shadow-emerald-950/10 focus:border-primary focus:ring-2 focus:ring-primary/25"
            />
          </div>
        }
      />

      {/* 4 Clean Horizontal Stat Cards — Exact Products Page Style */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="flex items-center gap-3.5 rounded-2xl border border-border bg-surface px-5 py-4 shadow-[0_4px_18px_-10px_rgba(18,104,44,0.12)]">
          <span className="w-11 h-11 rounded-full bg-primary-soft text-primary flex items-center justify-center shrink-0">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <circle cx="8" cy="21" r="1" /><circle cx="19" cy="21" r="1" />
              <path d="M2.05 2.05h2l2.66 12.42a2 2 0 0 0 2 1.58h9.78a2 2 0 0 0 1.95-1.57l1.65-7.43H5.12" />
            </svg>
          </span>
          <div className="min-w-0">
            <div className="text-2xl font-extrabold font-display text-text tabular-nums leading-tight">
              {summary.total.toLocaleString("en-IN")}
            </div>
            <div className="text-xs font-medium text-text-secondary mt-0.5 truncate">Total Orders</div>
          </div>
        </div>

        <div className="flex items-center gap-3.5 rounded-2xl border border-border bg-surface px-5 py-4 shadow-[0_4px_18px_-10px_rgba(18,104,44,0.12)]">
          <span className="w-11 h-11 rounded-full bg-primary-soft text-primary flex items-center justify-center shrink-0">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
              <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
              <polyline points="22 4 12 14.01 9 11.01" />
            </svg>
          </span>
          <div className="min-w-0">
            <div className="text-2xl font-extrabold font-display text-text tabular-nums leading-tight">
              {summary.delivered.toLocaleString("en-IN")}
            </div>
            <div className="text-xs font-medium text-text-secondary mt-0.5 truncate">Delivered</div>
          </div>
        </div>

        <div className="flex items-center gap-3.5 rounded-2xl border border-border bg-surface px-5 py-4 shadow-[0_4px_18px_-10px_rgba(18,104,44,0.12)]">
          <span className="w-11 h-11 rounded-full bg-gold-soft text-gold flex items-center justify-center shrink-0">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
              <circle cx="12" cy="12" r="10" />
              <polyline points="12 6 12 12 16 14" />
            </svg>
          </span>
          <div className="min-w-0">
            <div className="text-2xl font-extrabold font-display text-text tabular-nums leading-tight">
              {summary.pending.toLocaleString("en-IN")}
            </div>
            <div className="text-xs font-medium text-text-secondary mt-0.5 truncate">Pending</div>
          </div>
        </div>

        <div className="flex items-center gap-3.5 rounded-2xl border border-border bg-surface px-5 py-4 shadow-[0_4px_18px_-10px_rgba(18,104,44,0.12)]">
          <span className="w-11 h-11 rounded-full bg-surface-muted text-text flex items-center justify-center shrink-0 text-base font-bold">
            ₹
          </span>
          <div className="min-w-0">
            <div className="text-2xl font-extrabold font-display text-text tabular-nums leading-tight truncate">
              {formatPaise(summary.revenuePaise)}
            </div>
            <div className="text-xs font-medium text-text-secondary mt-0.5 truncate">Total Revenue</div>
          </div>
        </div>
      </div>

      {/* Branded Pill Filter Tabs & Date Range */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              { key: "all", label: `All Orders (${summary.total.toLocaleString("en-IN")})` },
              { key: "paid", label: `Paid (${summary.paid.toLocaleString("en-IN")})` },
              { key: "pending", label: `Pending (${summary.pending.toLocaleString("en-IN")})` },
              { key: "delivered", label: `Delivered (${summary.delivered.toLocaleString("en-IN")})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveTab(tab.key)}
              className={`h-9 px-4 rounded-full text-xs font-semibold border transition-all cursor-pointer ${
                activeTab === tab.key
                  ? "sw-brand-pill-active"
                  : "bg-surface text-text-secondary border-border hover:bg-surface-muted hover:text-text shadow-2xs"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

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
            className="text-text-muted pointer-events-none absolute left-3"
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
            className="appearance-none h-8 pl-8 pr-8 rounded-lg bg-surface text-text border border-border hover:bg-surface-muted text-xs font-medium cursor-pointer outline-none"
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
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="text-text-muted pointer-events-none absolute right-2.5"
            aria-hidden="true"
          >
            <path d="m6 9 6 6 6-6" />
          </svg>
        </div>
      </div>

      {toast && <Toast isOpen title={toast} onClose={() => setToast(null)} />}

      {/* Loading skeleton */}
      {loadState === "loading" && orders.length === 0 && (
        <div className="flex flex-col gap-2" aria-busy="true">
          <span className="sr-only">Loading orders</span>
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <Skeleton key={i} className="h-14 rounded-xl" />
          ))}
        </div>
      )}

      {/* Error state */}
      {loadState === "error" && orders.length === 0 && (
        <ErrorState title="Couldn't load orders" message={list.error} onRetry={fetchOrders} />
      )}

      {/* Empty state */}
      {displayOrders.length === 0 && loadState === "ready" && (
        <div className="bg-surface border border-border rounded-xl p-10 text-center">
          <p className="m-0 text-sm text-text-secondary">
            {filterNote ? `No orders match filter: ${filterNote}` : "No orders match that filter."}
          </p>
        </div>
      )}

      {/* Clean Pure White Data Table — Exact Products Page Style */}
      {displayOrders.length > 0 && (
        <div className="rounded-2xl border border-border bg-surface shadow-[0_4px_18px_-10px_rgba(18,104,44,0.12)] overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="bg-surface-muted/70 text-text-secondary text-[11px] font-bold uppercase tracking-wider border-b border-border">
                  <th className="py-3 px-4">Order</th>
                  <th className="py-3 px-4">Date</th>
                  <th className="py-3 px-4">Buyer</th>
                  <th className="py-3 px-4">Seller</th>
                  <th className="py-3 px-4 text-right">Total</th>
                  <th className="py-3 px-4">Payment</th>
                  <th className="py-3 px-4">Delivery</th>
                  <th className="py-3 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {displayOrders.map((order) => {
                  const pStatus = (order.status || "pending").toLowerCase();
                  const dStatus = (order.deliveryStatus || "pending").toLowerCase();
                  const buyer = formatParty(order.buyerName, order.buyerId);
                  const seller = formatParty(order.sellerName, order.sellerId);
                  const buyerInit = buyer.primary.slice(0, 2).toUpperCase();
                  const sellerInit = seller.primary.slice(0, 2).toUpperCase();

                  return (
                    <tr key={order.id} className="hover:bg-primary-soft/30 transition-colors">
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <span
                          title={order.id}
                          className="px-2.5 py-1 rounded-full bg-surface-muted border border-border/80 font-mono text-xs font-semibold text-text inline-block"
                        >
                          #{order.id.slice(0, 10)}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap text-xs font-medium text-text-secondary">
                        {formatOrderDate(order.createdAt)}
                      </td>
                      <td className="py-3.5 px-4" title={order.buyerId}>
                        <div className="flex items-center gap-2.5">
                          <span className="w-7 h-7 rounded-full bg-primary-soft text-primary text-[10px] font-bold flex items-center justify-center shrink-0">
                            {buyerInit}
                          </span>
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-text truncate max-w-[160px]">{buyer.primary}</div>
                            {buyer.secondary && (
                              <div className="text-[10px] font-mono text-text-muted">{buyer.secondary}</div>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="py-3.5 px-4" title={order.sellerId}>
                        <div className="flex items-center gap-2.5">
                          <span className="w-7 h-7 rounded-full bg-sky-100 dark:bg-sky-900/40 text-sky-700 dark:text-sky-300 text-[10px] font-bold flex items-center justify-center shrink-0">
                            {sellerInit}
                          </span>
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-text truncate max-w-[160px]">{seller.primary}</div>
                            {seller.secondary && (
                              <div className="text-[10px] font-mono text-text-muted">{seller.secondary}</div>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-right whitespace-nowrap text-xs font-extrabold text-text tabular-nums">
                        {formatPaise(order.amountPaise)}
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        {pStatus === "paid" ? (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-primary-soft border border-emerald-200 dark:border-emerald-800 text-primary text-[11px] font-bold">
                            <span className="w-1.5 h-1.5 rounded-full bg-primary" />
                            Paid
                          </span>
                        ) : pStatus === "pending" ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-gold-soft text-gold text-xs font-medium">
                            Pending
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[color-mix(in_oklab,var(--danger)_12%,transparent)] text-danger text-xs font-medium">
                            {capitalize(pStatus)}
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        {dStatus === "delivered" ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-primary-soft text-primary text-xs font-medium">
                            Delivered
                          </span>
                        ) : dStatus === "pending" ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-gold-soft text-gold text-xs font-medium">
                            Pending
                          </span>
                        ) : dStatus === "cancelled" ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[color-mix(in_oklab,var(--danger)_12%,transparent)] text-danger text-xs font-medium">
                            Cancelled
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-surface-muted text-text text-xs font-medium">
                            {capitalize(dStatus)}
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => openManage(order)}
                          className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-full bg-surface border border-border text-primary hover:bg-primary-soft text-xs font-bold transition-colors cursor-pointer"
                        >
                          Manage
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Pagination Footer */}
          <div className="flex flex-col sm:flex-row items-center justify-between gap-3 px-4 py-3 border-t border-border text-xs text-text-secondary">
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

"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { collection, onSnapshot } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { useAuth } from "@/components/AuthProvider";
import { useWorkspace } from "@/components/workspace/WorkspaceProvider";
import { PageHeader } from "@/components/layout/PageHeader";
import { Table, Thead, Tbody, Tr, Th, Td } from "@/components/ui/Table";
import { Badge } from "@/components/ui/Badge";
import { OrderStatusBadge } from "@/components/OrderStatusBadge";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { Modal } from "@/components/ui/Modal";
import { Select } from "@/components/ui/Select";
import { Skeleton } from "@/components/ui/Skeleton";
import { Textarea } from "@/components/ui/Textarea";
import { Toast } from "@/components/ui/Toast";
import { ProductImage } from "@/components/ProductImage";
import { formatCataloguePaise } from "@/lib/catalogue-price";
import { formatPaise } from "@/lib/money";
import { LoadMore } from "@/components/lists/LoadMore";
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

type LoadState = "loading" | "ready" | "error";

export default function AdminOrdersPage() {
  const { user } = useAuth();
  const { isSuperadmin } = useWorkspace();
  const searchParams = useSearchParams();

  // Filters from query params
  const statusFilter = searchParams.get("status");
  const deliveryStatusFilter = searchParams.get("deliveryStatus");

  const [toast, setToast] = useState<string | null>(null);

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

  const fetchPage = useCallback(
    async (cursor: string | null): Promise<Page<OrderRow>> => {
      if (!user) throw new Error("You are not signed in.");
      const token = await user.getIdToken();
      const params = new URLSearchParams();
      if (statusFilter) params.set("status", statusFilter);
      if (deliveryStatusFilter) params.set("deliveryStatus", deliveryStatusFilter);
      if (cursor) params.set("cursor", cursor);
      const suffix = params.toString() ? `?${params.toString()}` : "";
      const res = await fetch(`/api/admin/orders${suffix}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || "Couldn't load orders.");
      return { items: (body.orders ?? []) as OrderRow[], nextCursor: body.nextCursor ?? null };
    },
    [user, statusFilter, deliveryStatusFilter]
  );

  const list = useCursorList<OrderRow>(user ? `orders|${statusFilter ?? ""}|${deliveryStatusFilter ?? ""}` : null, fetchPage);
  const orders = list.items;
  const loadState: LoadState = list.status;
  const error = list.error;
  const fetchOrders = list.reload;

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
    <div className="w-full">
      <PageHeader
        title="Orders"
        description={filterNote ? `Filtered by ${filterNote}.` : "Every order across the marketplace."}
      />

      {toast && <Toast isOpen title={toast} onClose={() => setToast(null)} />}

      {loadState === "loading" && (
        <div className="flex flex-col gap-2" aria-busy="true">
          <span className="sr-only">Loading orders</span>
          {[1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-14" />
          ))}
        </div>
      )}

      {loadState === "error" && (
        <ErrorState title="Couldn't load orders" message={error} onRetry={fetchOrders} />
      )}

      {loadState === "ready" && orders.length === 0 && (
        <EmptyState
          title={filterNote ? "No orders match that filter" : "No orders yet"}
          description={filterNote ? "Try removing the filter." : "Orders will appear here once clients buy."}
        />
      )}

      {loadState === "ready" && orders.length > 0 && (
        <Table>
          <Thead>
            <Tr>
              <Th className="@sm:!px-3">Order</Th>
              <Th className="@sm:!px-3">Product</Th>
              <Th className="@sm:!px-3">Buyer</Th>
              <Th className="@sm:!px-3">Seller</Th>
              <Th align="right" className="@sm:!px-3">Total</Th>
              <Th className="@sm:!px-3">Status</Th>
              <Th align="right" className="@sm:!px-3">Actions</Th>
            </Tr>
          </Thead>
          <Tbody>
            {orders.map((order) => (
              <Tr key={order.id}>
                <Td label="Order" className="@sm:!px-3">
                  <div className="flex flex-col text-left">
                    <span className="font-mono text-meta font-medium text-text">{order.id.slice(0, 12)}</span>
                    <span className="text-meta text-text-muted">
                      {order.createdAt ? new Date(order.createdAt).toLocaleDateString("en-IN") : "—"}
                    </span>
                  </div>
                </Td>
                <Td label="Product" className="@sm:!px-3">
                  {order.items && order.items.length > 0 ? (
                    <div className="flex flex-col gap-2">
                      {order.items.map((item, idx) => (
                        <div key={idx} className="flex items-center gap-2.5 text-left">
                          <ProductImage
                            src={productImages[item.productId]}
                            alt={item.nameSnapshot || "Product"}
                            className="w-9 h-9 rounded-md shrink-0 border border-border bg-surface-muted"
                          />
                          <div className="min-w-0 flex flex-col">
                            <span className="font-medium text-text text-body truncate max-w-40" title={item.nameSnapshot}>
                              {item.nameSnapshot || "Product"}
                            </span>
                            <span className="text-meta text-text-secondary">
                              {item.sizeLabelSnapshot ? `${item.sizeLabelSnapshot} · ` : ""}
                              {item.packSize && item.packSize > 1 ? `Pack of ${item.packSize} × ` : ""}
                              Qty: {item.qty}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <span className="text-text-muted text-meta">—</span>
                  )}
                </Td>
                <Td label="Buyer" className="@sm:!px-3">
                  <span className="font-mono text-meta text-text-secondary">{order.buyerId.slice(0, 8)}</span>
                </Td>
                <Td label="Seller" className="@sm:!px-3">
                  <span className="font-mono text-meta text-text-secondary">{order.sellerId.slice(0, 8)}</span>
                </Td>
                <Td label="Total" align="right" className="@sm:!px-3">
                  <span className="font-display tabular-nums text-text font-medium">{formatPaise(order.amountPaise)}</span>
                </Td>
                <Td label="Status" className="@sm:!px-3">
                  <div className="flex flex-col gap-1 items-start">
                    <OrderStatusBadge status={order.status} />
                    <Badge
                      variant={
                        order.deliveryStatus === "delivered"
                          ? "success"
                          : order.deliveryStatus === "cancelled"
                          ? "danger"
                          : order.deliveryStatus === "shipped"
                          ? "gold"
                          : "warning"
                      }
                    >
                      {order.deliveryStatus ?? "unknown"}
                    </Badge>
                  </div>
                </Td>
                <Td label="Actions" align="right" className="@sm:!px-3">
                  {isSuperadmin ? (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => openManage(order)}
                    >
                      Manage
                    </Button>
                  ) : (
                    <span className="text-text-muted">—</span>
                  )}
                </Td>
              </Tr>
            ))}
          </Tbody>
        </Table>
      )}

      {loadState === "ready" && orders.length > 0 && (
        <LoadMore
          hasMore={list.nextCursor !== null}
          loading={list.loadingMore}
          error={list.moreError}
          announcement={list.announcement}
          onLoadMore={list.loadMore}
          label="Load more orders"
        />
      )}

      {/* Refund Modal */}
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

      {/* User-Friendly Manage Order Modal */}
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
                  <span className={`w-5 h-5 rounded-full flex items-center justify-center text-[11px] font-bold ${currentStep >= 1 ? "bg-primary text-white" : "bg-border text-text-muted"}`}>
                    1
                  </span>
                  <span>Pending</span>
                </div>
                <div className={`flex-1 min-w-2 h-0.5 mx-1 sm:mx-2 ${currentStep >= 2 ? "bg-primary" : "bg-border"}`} />
                <div className={`flex items-center gap-1 sm:gap-1.5 font-medium shrink-0 ${currentStep >= 2 ? "text-primary" : "text-text-muted"}`}>
                  <span className={`w-5 h-5 rounded-full flex items-center justify-center text-[11px] font-bold ${currentStep >= 2 ? "bg-primary text-white" : "bg-border text-text-muted"}`}>
                    2
                  </span>
                  <span>Paid</span>
                </div>
                <div className={`flex-1 min-w-2 h-0.5 mx-1 sm:mx-2 ${currentStep >= 3 ? "bg-primary" : "bg-border"}`} />
                <div className={`flex items-center gap-1 sm:gap-1.5 font-medium shrink-0 ${currentStep >= 3 ? "text-primary" : "text-text-muted"}`}>
                  <span className={`w-5 h-5 rounded-full flex items-center justify-center text-[11px] font-bold ${currentStep >= 3 ? "bg-primary text-white" : "bg-border text-text-muted"}`}>
                    3
                  </span>
                  <span>Shipped</span>
                </div>
                <div className={`flex-1 min-w-2 h-0.5 mx-1 sm:mx-2 ${currentStep >= 4 ? "bg-primary" : "bg-border"}`} />
                <div className={`flex items-center gap-1 sm:gap-1.5 font-medium shrink-0 ${currentStep >= 4 ? "text-primary" : "text-text-muted"}`}>
                  <span className={`w-5 h-5 rounded-full flex items-center justify-center text-[11px] font-bold ${currentStep >= 4 ? "bg-primary text-white" : "bg-border text-text-muted"}`}>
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
                  <Badge variant="warning">Action Needed</Badge>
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
                  <Badge variant="gold">Ready to Ship</Badge>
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
                  <Badge variant="gold">Shipped</Badge>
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
                <span className="text-[11px] text-text-muted">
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
                <Badge variant="success">Completed</Badge>
              </div>
            )}

            {currentUnified === "cancelled" && (
              <div className="p-3.5 bg-danger/10 border border-danger/20 rounded-lg flex items-center justify-between">
                <div className="flex items-center gap-2 text-danger font-medium">
                  <span className="text-xl">✕</span>
                  <span>This order was cancelled</span>
                </div>
                <Badge variant="danger">Cancelled</Badge>
              </div>
            )}

            {manageTarget.status === "refunded" && (
              <div className="p-3.5 bg-surface-muted border border-border rounded-lg flex items-center justify-between">
                <div className="flex items-center gap-2 text-text-secondary font-medium">
                  <span className="text-xl">↩</span>
                  <span>This order was refunded</span>
                </div>
                <Badge variant="platinum">Refunded</Badge>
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

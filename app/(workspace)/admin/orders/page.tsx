"use client";

import React, { useCallback, useState } from "react";
import { useSearchParams } from "next/navigation";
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
import { formatCataloguePaise } from "@/lib/catalogue-price";
import { formatPaise } from "@/lib/money";
import { LoadMore } from "@/components/lists/LoadMore";
import { useCursorList, type Page } from "@/components/lists/useCursorList";
import type { Address, OrderItem } from "@/lib/types";

/**
 * Order management (M5.1b §7.7 / I-27).
 *
 * Superadmin order status control:
 * - Mark paid, shipped, delivered, cancelled, refunded.
 * - Manage order details modal for inspecting items, address, and overriding statuses.
 * - Marking delivered releases commission for the sponsor chain and records delivery statistics.
 * - Special admins (admin role) have read-only visibility into orders.
 */

const REASON_MIN = 3;
const REASON_MAX = 200;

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
type PendingChange = { order: OrderRow; next: "shipped" | "delivered" };

export default function AdminOrdersPage() {
  const { user } = useAuth();
  const { isSuperadmin } = useWorkspace();
  const searchParams = useSearchParams();

  // The overview's "N orders awaiting dispatch" item links here with ?status=paid
  const statusFilter = searchParams.get("status");
  const deliveryStatusFilter = searchParams.get("deliveryStatus");

  const [pending, setPending] = useState<PendingChange | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [modalError, setModalError] = useState("");
  const [toast, setToast] = useState<string | null>(null);

  // Refund dialog
  const [refundTarget, setRefundTarget] = useState<OrderRow | null>(null);
  const [refundReason, setRefundReason] = useState("");
  const [refunding, setRefunding] = useState(false);
  const [refundError, setRefundError] = useState("");
  const reasonLength = refundReason.trim().length;
  const reasonValid = reasonLength >= REASON_MIN && reasonLength <= REASON_MAX;

  // Superadmin Manage Order Modal
  const [manageTarget, setManageTarget] = useState<OrderRow | null>(null);
  const [manageDelivery, setManageDelivery] = useState<string>("pending");
  const [managePayment, setManagePayment] = useState<string>("pending");
  const [manageReason, setManageReason] = useState<string>("");
  const [updatingStatus, setUpdatingStatus] = useState<boolean>(false);
  const [manageError, setManageError] = useState<string>("");

  // Quick Action: Mark Paid
  const [markPaidTarget, setMarkPaidTarget] = useState<OrderRow | null>(null);
  const [markingPaid, setMarkPaid] = useState<boolean>(false);
  const [markPaidError, setMarkPaidError] = useState<string>("");

  // Quick Action: Cancel
  const [cancelTarget, setCancelTarget] = useState<OrderRow | null>(null);
  const [cancelling, setCancelling] = useState<boolean>(false);
  const [cancelError, setCancelError] = useState<string>("");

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

      setToast(pending.next === "shipped" ? "Order marked shipped." : "Delivery confirmed.");
      closeModal();
      await fetchOrders();
    } catch (err: unknown) {
      setModalError(err instanceof Error ? err.message : "Couldn't update that order.");
    } finally {
      setSubmitting(false);
    }
  };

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
      await fetchOrders();
    } catch (err: unknown) {
      setRefundError(err instanceof Error ? err.message : "Couldn't refund that order.");
    } finally {
      setRefunding(false);
    }
  };

  const openManage = (order: OrderRow) => {
    setManageTarget(order);
    setManageDelivery(order.deliveryStatus || "pending");
    setManagePayment(order.status || "pending");
    setManageReason(order.adminNote || "");
    setManageError("");
  };

  const closeManage = () => {
    if (updatingStatus) return;
    setManageTarget(null);
    setManageError("");
  };

  const submitStatusUpdate = async () => {
    if (!user || !manageTarget) return;
    setUpdatingStatus(true);
    setManageError("");
    try {
      const token = await user.getIdToken();
      const res = await fetch("/api/admin/orders/status", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          orderId: manageTarget.id,
          deliveryStatus: manageDelivery,
          paymentStatus: managePayment,
          reason: manageReason.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to update order status");
      setToast(`Order ${manageTarget.id.slice(0, 12)} status updated.`);
      closeManage();
      await fetchOrders();
    } catch (err: unknown) {
      setManageError(err instanceof Error ? err.message : "Failed to update order status");
    } finally {
      setUpdatingStatus(false);
    }
  };

  const submitMarkPaid = async () => {
    if (!user || !markPaidTarget) return;
    setMarkPaid(true);
    setMarkPaidError("");
    try {
      const token = await user.getIdToken();
      const res = await fetch("/api/admin/orders/status", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          orderId: markPaidTarget.id,
          paymentStatus: "paid",
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to mark order as paid");
      setToast(`Order ${markPaidTarget.id.slice(0, 12)} marked as paid.`);
      setMarkPaidTarget(null);
      await fetchOrders();
    } catch (err: unknown) {
      setMarkPaidError(err instanceof Error ? err.message : "Failed to mark order as paid");
    } finally {
      setMarkPaid(false);
    }
  };

  const submitCancel = async () => {
    if (!user || !cancelTarget) return;
    setCancelling(true);
    setCancelError("");
    try {
      const token = await user.getIdToken();
      const res = await fetch("/api/admin/orders/status", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          orderId: cancelTarget.id,
          deliveryStatus: "cancelled",
          paymentStatus: "cancelled",
          reason: "Cancelled by superadmin",
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to cancel order");
      setToast(`Order ${cancelTarget.id.slice(0, 12)} cancelled.`);
      setCancelTarget(null);
      await fetchOrders();
    } catch (err: unknown) {
      setCancelError(err instanceof Error ? err.message : "Failed to cancel order");
    } finally {
      setCancelling(false);
    }
  };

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
              <Th>Order</Th>
              <Th>Date</Th>
              <Th>Buyer</Th>
              <Th>Seller</Th>
              <Th align="right">Total</Th>
              <Th>Payment</Th>
              <Th>Delivery</Th>
              <Th align="right">Actions</Th>
            </Tr>
          </Thead>
          <Tbody>
            {orders.map((order) => (
              <Tr key={order.id}>
                <Td label="Order">
                  <span className="font-mono text-meta text-text-secondary">{order.id.slice(0, 12)}</span>
                </Td>
                <Td label="Date">
                  <span className="text-text-secondary">
                    {order.createdAt ? new Date(order.createdAt).toLocaleDateString("en-IN") : "—"}
                  </span>
                </Td>
                <Td label="Buyer">
                  <span className="font-mono text-meta text-text-secondary">{order.buyerId.slice(0, 8)}</span>
                </Td>
                <Td label="Seller">
                  <span className="font-mono text-meta text-text-secondary">{order.sellerId.slice(0, 8)}</span>
                </Td>
                <Td label="Total" align="right">
                  <span className="font-display tabular-nums text-text">{formatPaise(order.amountPaise)}</span>
                </Td>
                <Td label="Payment">
                  <OrderStatusBadge status={order.status} />
                </Td>
                <Td label="Delivery">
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
                </Td>
                <Td label="Actions" align="right">
                  <span className="flex gap-2 justify-end flex-wrap items-center">
                    {isSuperadmin && (
                      <>
                        {order.status === "pending" && (
                          <>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => {
                                setMarkPaidTarget(order);
                                setMarkPaidError("");
                              }}
                            >
                              Mark paid
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              className="text-danger hover:text-danger"
                              onClick={() => {
                                setCancelTarget(order);
                                setCancelError("");
                              }}
                            >
                              Cancel
                            </Button>
                          </>
                        )}
                        {order.status === "paid" && order.deliveryStatus === "pending" && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setPending({ order, next: "shipped" })}
                          >
                            Mark shipped
                          </Button>
                        )}
                        {order.status === "paid" && order.deliveryStatus === "shipped" && order.sellerId !== user?.uid && (
                          <Button
                            size="sm"
                            variant="primary"
                            onClick={() => setPending({ order, next: "delivered" })}
                          >
                            Confirm delivery
                          </Button>
                        )}
                        {order.status === "paid" && order.deliveryStatus === "shipped" && order.sellerId === user?.uid && (
                          <span className="text-meta text-text-muted">
                            Your own sale
                          </span>
                        )}
                        {isRefundable(order) && (
                          <Button size="sm" variant="outline" onClick={() => openRefund(order)}>
                            Refund
                          </Button>
                        )}
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => openManage(order)}
                        >
                          Manage
                        </Button>
                      </>
                    )}
                    {!isSuperadmin && (
                      <span className="text-text-muted">—</span>
                    )}
                  </span>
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

      {/* Delivery Confirmation Modal */}
      <Modal
        isOpen={pending !== null}
        onClose={closeModal}
        dismissible={!submitting}
        title={pending?.next === "delivered" ? "Confirm delivery for the buyer?" : "Mark this order shipped?"}
        description={
          pending
            ? pending.next === "delivered"
              ? `Confirming delivery of order ${pending.order.id.slice(0, 12)} on the buyer's behalf releases the commission for everyone in the seller's sponsor chain and counts the buyer as an active member of their team. This cannot be undone.`
              : `Order ${pending.order.id.slice(0, 12)} will be shown as shipped to the buyer and the seller.`
            : undefined
        }
        actions={
          <>
            <Button variant="ghost" onClick={closeModal} disabled={submitting}>
              Cancel
            </Button>
            <Button variant="primary" onClick={submitChange} loading={submitting}>
              {pending?.next === "delivered" ? "Confirm delivery" : "Mark shipped"}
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

      {/* Mark Paid Confirmation Modal */}
      <Modal
        isOpen={markPaidTarget !== null}
        onClose={() => !markingPaid && setMarkPaidTarget(null)}
        dismissible={!markingPaid}
        title="Mark this order as paid?"
        description={
          markPaidTarget
            ? `Order ${markPaidTarget.id.slice(0, 12)} for ${formatPaise(markPaidTarget.amountPaise)} will be marked as paid. This will also initialize pending commissions for the sponsor chain.`
            : undefined
        }
        actions={
          <>
            <Button variant="ghost" onClick={() => setMarkPaidTarget(null)} disabled={markingPaid}>
              Cancel
            </Button>
            <Button variant="primary" onClick={submitMarkPaid} loading={markingPaid}>
              Mark Paid
            </Button>
          </>
        }
      >
        {markPaidError && (
          <p role="alert" className="m-0 mt-3 text-body text-danger">
            {markPaidError}
          </p>
        )}
      </Modal>

      {/* Cancel Order Confirmation Modal */}
      <Modal
        isOpen={cancelTarget !== null}
        onClose={() => !cancelling && setCancelTarget(null)}
        dismissible={!cancelling}
        title="Cancel this order?"
        description={
          cancelTarget
            ? `Order ${cancelTarget.id.slice(0, 12)} will be marked as cancelled.`
            : undefined
        }
        actions={
          <>
            <Button variant="ghost" onClick={() => setCancelTarget(null)} disabled={cancelling}>
              Keep Order
            </Button>
            <Button variant="danger" onClick={submitCancel} loading={cancelling}>
              Cancel Order
            </Button>
          </>
        }
      >
        {cancelError && (
          <p role="alert" className="m-0 mt-3 text-body text-danger">
            {cancelError}
          </p>
        )}
      </Modal>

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
        <div className="mt-4 flex flex-col gap-1.5">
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

      {/* Superadmin Manage Order Modal */}
      <Modal
        isOpen={manageTarget !== null}
        onClose={closeManage}
        dismissible={!updatingStatus}
        title={`Manage Order #${manageTarget?.id.slice(0, 12)}`}
        description="Update order delivery and payment status, or record notes."
        actions={
          <>
            <Button variant="ghost" onClick={closeManage} disabled={updatingStatus}>
              Close
            </Button>
            <Button variant="primary" onClick={submitStatusUpdate} loading={updatingStatus}>
              Save Status
            </Button>
          </>
        }
      >
        {manageTarget && (
          <div className="mt-4 flex flex-col gap-4 text-left">
            {/* Quick summary cards */}
            <div className="grid grid-cols-2 gap-3 p-3 bg-surface-muted rounded-md text-meta">
              <div>
                <span className="text-text-muted block">Amount:</span>
                <span className="font-semibold text-text tabular-nums">{formatPaise(manageTarget.amountPaise)}</span>
              </div>
              <div>
                <span className="text-text-muted block">Current Status:</span>
                <span className="font-semibold capitalize text-text">
                  {manageTarget.status} / {manageTarget.deliveryStatus || "pending"}
                </span>
              </div>
              <div>
                <span className="text-text-muted block">Buyer ID:</span>
                <span className="font-mono text-text">{manageTarget.buyerId.slice(0, 12)}</span>
              </div>
              <div>
                <span className="text-text-muted block">Seller ID:</span>
                <span className="font-mono text-text">{manageTarget.sellerId.slice(0, 12)}</span>
              </div>
            </div>

            {/* Shipping details if available */}
            {manageTarget.shippingAddressSnapshot && (
              <div className="p-3 bg-surface border border-border rounded-md text-meta">
                <span className="text-text-muted font-medium block mb-1">Shipping To:</span>
                <p className="m-0 text-text">
                  <span className="font-medium">{manageTarget.shippingAddressSnapshot.name}</span>{" "}
                  {manageTarget.shippingAddressSnapshot.phone && `(${manageTarget.shippingAddressSnapshot.phone})`}
                </p>
                <p className="m-0 text-text-secondary">
                  {manageTarget.shippingAddressSnapshot.street}, {manageTarget.shippingAddressSnapshot.city},{" "}
                  {manageTarget.shippingAddressSnapshot.state} - {manageTarget.shippingAddressSnapshot.postalCode}
                </p>
              </div>
            )}

            {/* Items list if available */}
            {manageTarget.items && manageTarget.items.length > 0 && (
              <div className="border border-border rounded-md divide-y divide-border text-meta">
                <div className="p-2 bg-surface-muted font-medium text-text-secondary">
                  Items in Order ({manageTarget.items.length})
                </div>
                {manageTarget.items.map((item, idx) => (
                  <div key={idx} className="p-2.5 flex justify-between items-center">
                    <div>
                      <p className="m-0 font-medium text-text">{item.nameSnapshot}</p>
                      {item.sizeLabelSnapshot && (
                        <span className="text-meta text-text-muted">{item.sizeLabelSnapshot}</span>
                      )}
                    </div>
                    <div className="text-right">
                      <span className="tabular-nums font-mono text-text">
                        Qty: {item.qty} × {formatPaise(item.pricePaiseSnapshot || item.unitPricePaiseSnapshot || 0)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Status Selectors */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <Select
                label="Delivery Status"
                value={manageDelivery}
                onChange={(e) => setManageDelivery(e.target.value)}
                disabled={updatingStatus}
              >
                <option value="pending">Pending (Awaiting dispatch)</option>
                <option value="shipped">Shipped (In transit)</option>
                <option value="delivered">Delivered (Completed)</option>
                <option value="cancelled">Cancelled</option>
              </Select>

              <Select
                label="Payment Status"
                value={managePayment}
                onChange={(e) => setManagePayment(e.target.value)}
                disabled={updatingStatus}
              >
                <option value="pending">Pending Payment</option>
                <option value="paid">Paid</option>
                <option value="cancelled">Cancelled</option>
                <option value="refunded">Refunded</option>
              </Select>
            </div>

            {/* Note on commission / delivery release */}
            {manageDelivery === "delivered" && (
              <p className="m-0 text-meta text-primary bg-primary-soft p-2.5 rounded-md">
                ℹ️ Confirming delivery releases commissions to the sponsor chain and records delivery statistics.
              </p>
            )}

            {managePayment === "paid" && manageTarget.status !== "paid" && (
              <p className="m-0 text-meta text-primary bg-primary-soft p-2.5 rounded-md">
                ℹ️ Marking as paid will initialize pending commissions for the sponsor chain.
              </p>
            )}

            <Textarea
              label="Admin Note / Reason (optional)"
              value={manageReason}
              onChange={(e) => setManageReason(e.target.value)}
              placeholder="e.g. Verified payment via offline check / Delivered by local courier"
              disabled={updatingStatus}
              maxLength={200}
            />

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

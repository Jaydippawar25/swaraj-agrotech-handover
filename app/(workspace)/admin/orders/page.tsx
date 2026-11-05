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
import { Skeleton } from "@/components/ui/Skeleton";
import { Textarea } from "@/components/ui/Textarea";
import { Toast } from "@/components/ui/Toast";
import { formatCataloguePaise } from "@/lib/catalogue-price";
import { formatPaise } from "@/lib/money";
import { LoadMore } from "@/components/lists/LoadMore";
import { useCursorList, type Page } from "@/components/lists/useCursorList";

/**
 * Order management (M5.1b §7.7 / I-27 — the last of the browser dialogs).
 *
 * `confirm()` and `alert()` are gone. A delivery change is confirmed in a
 * `Modal` and reported with a `Toast`, matching every other admin screen.
 *
 * **Marking an order delivered is not a cosmetic change**: it releases the
 * commission for the whole sponsor chain and records the delivery statistics, and there is
 * no undo. The confirmation says so in as many words.
 *
 * M5.2 P4 (SI-11): an admin confirms delivery on the buyer's behalf — except on
 * an order the admin sold themselves, where they are the seller and the server
 * refuses it. The row says so rather than offering a button that would fail.
 *
 * M5.2 P5 (SI-12): a superadmin can refund a paid order before delivery. It is
 * a recorded mock refund until M7; the dialog requires a reason and says that
 * the order's commission will be reversed. The server decides eligibility.
 */

const REASON_MIN = 3;
const REASON_MAX = 200;

const isRefundable = (order: OrderRow) =>
  order.status === "paid" && (order.deliveryStatus === "pending" || order.deliveryStatus === "shipped");

interface OrderRow {
  id: string;
  createdAt?: number;
  buyerId: string;
  sellerId: string;
  amountPaise: number;
  status: string;
  deliveryStatus?: string;
}

type LoadState = "loading" | "ready" | "error";
type PendingChange = { order: OrderRow; next: "shipped" | "delivered" };

export default function AdminOrdersPage() {
  const { user } = useAuth();
  const { isSuperadmin } = useWorkspace();
  const searchParams = useSearchParams();

  // The overview's "N orders awaiting dispatch" item links here with
  // ?status=paid (§7.1). /api/admin/orders already supports status and
  // deliveryStatus filters; this just forwards them.
  const statusFilter = searchParams.get("status");
  const deliveryStatusFilter = searchParams.get("deliveryStatus");

  const [pending, setPending] = useState<PendingChange | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [modalError, setModalError] = useState("");
  const [toast, setToast] = useState<string | null>(null);

  const [refundTarget, setRefundTarget] = useState<OrderRow | null>(null);
  const [refundReason, setRefundReason] = useState("");
  const [refunding, setRefunding] = useState(false);
  const [refundError, setRefundError] = useState("");
  const reasonLength = refundReason.trim().length;
  const reasonValid = reasonLength >= REASON_MIN && reasonLength <= REASON_MAX;

  // M6.1 B6 (I-42): the list is paged on the server. The filters are part of
  // the list key, so a new filter loads page 1; every action reloads page 1
  // with the same filter rather than patching the loaded rows.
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
    if (submitting) return; // delivered releases commission and records the delivery statistics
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
      // Re-fetch rather than patching locally: marking delivered also moves
      // commission and delivery-statistics state, so the row is no longer ours to guess at.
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
    if (refunding) return; // a refund reverses commission; never abandon it mid-flight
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
                  <Badge variant={order.deliveryStatus === "delivered" ? "success" : "warning"}>
                    {order.deliveryStatus ?? "unknown"}
                  </Badge>
                </Td>
                <Td label="Actions" align="right">
                  <span className="flex gap-2 justify-end flex-wrap">
                    {isSuperadmin && order.status === "paid" && order.deliveryStatus === "pending" && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => setPending({ order, next: "shipped" })}
                      >
                        Mark shipped
                      </Button>
                    )}
                    {isSuperadmin && order.status === "paid" && order.deliveryStatus === "shipped" && order.sellerId !== user?.uid && (
                      <Button
                        size="sm"
                        variant="primary"
                        onClick={() => setPending({ order, next: "delivered" })}
                      >
                        Confirm delivery
                      </Button>
                    )}
                    {isSuperadmin && order.status === "paid" && order.deliveryStatus === "shipped" && order.sellerId === user?.uid && (
                      <span className="text-meta text-text-muted">
                        Your own sale — the buyer or another admin confirms
                      </span>
                    )}
                    {isSuperadmin && isRefundable(order) && (
                      <Button size="sm" variant="outline" onClick={() => openRefund(order)}>
                        Refund
                      </Button>
                    )}
                    {(!isSuperadmin || !(order.status === "paid" && order.deliveryStatus !== "delivered")) && !(isSuperadmin && isRefundable(order)) && (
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
    </div>
  );
}

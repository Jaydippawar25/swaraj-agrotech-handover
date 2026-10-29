"use client";

import React, { useState } from "react";
import { useAuth } from "@/components/AuthProvider";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";

/**
 * M5.2 P4 — the buyer confirms a shipped order arrived (plan §4.1).
 *
 * Confirming delivers the order, which releases the commission for the seller's
 * sponsor chain and records the delivery statistics, and cannot be undone. So it is an
 * explicit confirmation, and the dialog cannot be dismissed while the request
 * is in flight (the M5.1c `dismissible` pattern).
 *
 * The server decides who the caller is (SI-11); this button only asks.
 */
export function ConfirmReceivedAction({
  orderId,
  onConfirmed,
}: {
  orderId: string;
  onConfirmed?: (message: string) => void;
}) {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  const close = () => {
    if (submitting) return; // releases payment; never abandon it mid-flight
    setOpen(false);
    setError("");
  };

  const submit = async () => {
    if (!user) return;
    setSubmitting(true);
    setError("");
    try {
      const token = await user.getIdToken();
      const res = await fetch("/api/orders/update-delivery", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ orderId, deliveryStatus: "delivered" }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || "Couldn't confirm that order.");
      setOpen(false);
      onConfirmed?.("Thanks — delivery confirmed.");
      // No local patching: the order subscription delivers the new status.
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Couldn't confirm that order.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <Button variant="primary" size="sm" onClick={() => setOpen(true)}>
        Confirm received
      </Button>
      <Modal
        isOpen={open}
        onClose={close}
        dismissible={!submitting}
        title="Confirm you received this order?"
        description={`Confirming tells us order ${orderId.slice(0, 12)} arrived. It releases payment to the seller and cannot be undone, so only confirm once you have the goods.`}
        actions={
          <>
            <Button variant="ghost" onClick={close} disabled={submitting}>
              Not yet
            </Button>
            <Button variant="primary" onClick={submit} loading={submitting}>
              Confirm received
            </Button>
          </>
        }
      >
        {error && (
          <p role="alert" className="m-0 mt-3 text-body text-danger">
            {error}
          </p>
        )}
      </Modal>
    </>
  );
}

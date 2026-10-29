export function validateDeliveryTransition(
  orderStatus: string, 
  currentDeliveryStatus: string | undefined, 
  newDeliveryStatus: string
): { valid: boolean; error?: string } {
  if (orderStatus !== "paid") {
    return { valid: false, error: "Only paid orders can be updated for delivery." };
  }

  const current = currentDeliveryStatus || "pending";

  if (current === "delivered") {
    return { valid: false, error: "Delivered orders cannot be modified." };
  }
  
  if (current === "pending" && newDeliveryStatus !== "shipped") {
    return { valid: false, error: "Pending orders can only be marked as shipped." };
  }
  
  if (current === "shipped" && newDeliveryStatus !== "delivered") {
    return { valid: false, error: "Shipped orders can only be marked as delivered." };
  }

  return { valid: true };
}

/**
 * M5.2 P4 (SI-11): who may make each delivery step. `validateDeliveryTransition`
 * above keeps the sequence rules; this is the second, independent check, and
 * every caller runs both.
 *
 * - `"system"` is the auto-release run by an admin through release-due.
 * - A seller may mark shipped but never delivered, so a seller can never release
 *   their own commission.
 */
export type DeliveryActor = "seller" | "buyer" | "admin" | "system";

export function validateDeliveryActor(
  actor: DeliveryActor,
  newDeliveryStatus: string
): { valid: boolean; error?: string } {
  if (newDeliveryStatus === "shipped") {
    if (actor === "seller" || actor === "admin") return { valid: true };
    return { valid: false, error: "Only the seller or an admin can mark an order shipped." };
  }

  if (newDeliveryStatus === "delivered") {
    if (actor === "buyer" || actor === "admin" || actor === "system") return { valid: true };
    return {
      valid: false,
      error: "A seller cannot mark their own order delivered. The buyer confirms receipt, or an admin does.",
    };
  }

  return { valid: false, error: "That delivery status cannot be set." };
}

/**
 * Derives the caller's actor for an order. Server-side only, from the caller
 * re-read inside the transaction and the order read there — never from the
 * request body.
 *
 * The order of the checks is on purpose: seller, then buyer, then admin. A
 * seller who also holds an admin role is still the seller of their own order,
 * and so still cannot deliver it. A buyer who also holds an admin role is the
 * buyer of their own purchase (v0.5.3 fix 2, SI-11): they can't mark it
 * shipped, and they confirm it delivered as the buyer (`deliveredBy: "buyer"`).
 * Returns `null` for a caller with no relation to the order.
 */
export function deriveDeliveryActor(
  caller: { uid: string; roles: readonly string[] },
  order: { sellerId?: unknown; buyerId?: unknown }
): Exclude<DeliveryActor, "system"> | null {
  if (order.sellerId === caller.uid) return "seller";
  if (order.buyerId === caller.uid) return "buyer";
  if (caller.roles.includes("admin") || caller.roles.includes("superadmin")) return "admin";
  return null;
}

/**
 * M5.2 P5 (SI-12): a paid order can be refunded only before delivery — while
 * its delivery is `pending` or `shipped`. At that point every commission is
 * still pending and no reward has been credited, so the refund needs no
 * clawback. A delivered order is out of scope (Q5a).
 */
export function validateRefund(
  orderStatus: string,
  deliveryStatus: string | undefined
): { valid: boolean; error?: string } {
  if (orderStatus === "refunded") {
    return { valid: false, error: "Order is already refunded." };
  }
  if (orderStatus !== "paid") {
    return { valid: false, error: "Only paid orders can be refunded." };
  }

  const delivery = deliveryStatus || "pending";
  if (delivery === "delivered") {
    return { valid: false, error: "A delivered order cannot be refunded." };
  }
  if (delivery !== "pending" && delivery !== "shipped") {
    return { valid: false, error: `Unknown delivery status "${delivery}".` };
  }

  return { valid: true };
}

export function validateCancellation(
  orderStatus: string,
  deliveryStatus: string | undefined
): { valid: boolean; error?: string } {
  if (orderStatus === "cancelled" || orderStatus === "refunded") {
    return { valid: false, error: `Order is already ${orderStatus}.` };
  }
  
  if (orderStatus === "paid") {
    // Prohibit cancellation of an already-paid order until refund processing exists.
    return { valid: false, error: "Paid orders cannot be cancelled until automated refund processing is implemented." };
  }

  const currentDelivery = deliveryStatus || "pending";
  if (currentDelivery === "shipped" || currentDelivery === "delivered") {
    return { valid: false, error: "Cannot cancel an order that has already been shipped or delivered." };
  }

  return { valid: true };
}

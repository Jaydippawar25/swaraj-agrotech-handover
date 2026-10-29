import React from "react";
import { Badge, type BadgeVariant } from "@/components/ui/Badge";

/**
 * An order's payment status as a badge, the same on every screen that lists
 * orders. M5.2 P5 adds `refunded` (a recorded mock refund until M7), shown
 * muted and spelled out as "Refunded".
 */
export function OrderStatusBadge({ status }: { status: string }) {
  const variant: BadgeVariant =
    status === "paid"
      ? "success"
      : status === "cancelled"
        ? "danger"
        : status === "refunded"
          ? "platinum"
          : "silver";
  return <Badge variant={variant}>{status === "refunded" ? "Refunded" : status}</Badge>;
}

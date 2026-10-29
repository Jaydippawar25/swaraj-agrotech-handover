import { describe, it, expect } from "vitest";
import { validateDeliveryTransition, validateCancellation } from "../lib/order-transitions";

describe("Swaraj Agrotech Order Transitions - M3.1", () => {

  describe("Delivery State Security", () => {
    it("unpaid -> shipped denied", () => {
      const res = validateDeliveryTransition("pending", "pending", "shipped");
      expect(res.valid).toBe(false);
      expect(res.error).toContain("Only paid orders can be updated for delivery");
    });

    it("unpaid -> delivered denied", () => {
      const res = validateDeliveryTransition("failed", "pending", "delivered");
      expect(res.valid).toBe(false);
    });

    it("pending -> shipped allowed", () => {
      const res = validateDeliveryTransition("paid", "pending", "shipped");
      expect(res.valid).toBe(true);
    });

    it("shipped -> delivered allowed", () => {
      const res = validateDeliveryTransition("paid", "shipped", "delivered");
      expect(res.valid).toBe(true);
    });

    it("pending -> delivered denied", () => {
      const res = validateDeliveryTransition("paid", "pending", "delivered");
      expect(res.valid).toBe(false);
      expect(res.error).toContain("Pending orders can only be marked as shipped");
    });

    it("delivered -> pending denied", () => {
      const res = validateDeliveryTransition("paid", "delivered", "pending");
      expect(res.valid).toBe(false);
      expect(res.error).toContain("Delivered orders cannot be modified");
    });

    it("delivered -> shipped denied", () => {
      const res = validateDeliveryTransition("paid", "delivered", "shipped");
      expect(res.valid).toBe(false);
      expect(res.error).toContain("Delivered orders cannot be modified");
    });
  });

  describe("Cancellation / Refund Foundation", () => {
    it("unauthorized cancellation denied (handled via API directly, but we test valid transitions here)", () => {
      const res = validateCancellation("paid", "pending");
      expect(res.valid).toBe(false); // Changed: Paid orders cannot be cancelled
    });

    it("valid cancellation follows allowed transition (pending payment)", () => {
      const res = validateCancellation("pending", "pending");
      expect(res.valid).toBe(true);
    });

    it("invalid state transition denied (paid order cannot be cancelled)", () => {
      const res = validateCancellation("paid", "pending");
      expect(res.valid).toBe(false);
      expect(res.error).toContain("Paid orders cannot be cancelled until automated refund processing is implemented.");
    });
    
    it("invalid state transition denied (already delivered)", () => {
      const res = validateCancellation("pending", "delivered");
      expect(res.valid).toBe(false);
      expect(res.error).toContain("Cannot cancel an order that has already been shipped or delivered.");
    });

    it("invalid state transition denied (already cancelled)", () => {
      const res = validateCancellation("cancelled", "pending");
      expect(res.valid).toBe(false);
      expect(res.error).toContain("Order is already cancelled.");
    });
  });
});

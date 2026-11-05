import { describe, it, expect } from "vitest";
import { computePricing } from "@/components/catalogue/SizesEditor";

/**
 * v0.8.0 / Pricing Breakdown & Auto-Calculator:
 * Base Price + 50% Profit + 20% Commission + 10% Yearly + 5% Rewards + 5% Transport = Subtotal
 * Final Selling Price = Subtotal + GST
 */

describe("computePricing formula", () => {
  const defaultCalc = {
    profitPercent: "50",
    commissionPercent: "20",
    yearlyPercent: "10",
    rewardsPercent: "5",
    transportPercent: "5",
    autoApply: true,
  };

  it("calculates exact breakdown with base price 1000 and 18% GST", () => {
    const res = computePricing("1000", defaultCalc, "18");

    expect(res.base).toBe(1000);
    expect(res.profit).toBe(500); // 50%
    expect(res.commission).toBe(200); // 20%
    expect(res.yearly).toBe(100); // 10%
    expect(res.rewards).toBe(50); // 5%
    expect(res.transport).toBe(50); // 5%

    // Subtotal: 1000 + 500 + 200 + 100 + 50 + 50 = 1900
    expect(res.subtotal).toBe(1900);

    // GST: 18% of 1900 = 342
    expect(res.gstPct).toBe(18);
    expect(res.gstAmount).toBe(342);

    // Final Selling Price: 1900 + 342 = 2242
    expect(res.sellingPrice).toBe(2242);
  });

  it("calculates breakdown with 0% GST", () => {
    const res = computePricing("100", defaultCalc, "0");

    expect(res.base).toBe(100);
    expect(res.profit).toBe(50);
    expect(res.commission).toBe(20);
    expect(res.yearly).toBe(10);
    expect(res.rewards).toBe(5);
    expect(res.transport).toBe(5);
    expect(res.subtotal).toBe(190);
    expect(res.gstAmount).toBe(0);
    expect(res.sellingPrice).toBe(190);
  });

  it("calculates breakdown with 5% GST and custom 40% profit", () => {
    const customCalc = { ...defaultCalc, profitPercent: "40" };
    const res = computePricing("500", customCalc, "5");

    expect(res.base).toBe(500);
    expect(res.profit).toBe(200); // 40% of 500
    expect(res.commission).toBe(100); // 20% of 500
    expect(res.yearly).toBe(50); // 10% of 500
    expect(res.rewards).toBe(25); // 5% of 500
    expect(res.transport).toBe(25); // 5% of 500

    // Subtotal: 500 + 200 + 100 + 50 + 25 + 25 = 900
    expect(res.subtotal).toBe(900);

    // GST: 5% of 900 = 45
    expect(res.gstAmount).toBe(45);

    // Final: 900 + 45 = 945
    expect(res.sellingPrice).toBe(945);
  });

  it("handles empty or invalid base gracefully", () => {
    const res = computePricing("", defaultCalc, "18");
    expect(res.base).toBe(0);
    expect(res.subtotal).toBe(0);
    expect(res.sellingPrice).toBe(0);
  });
});

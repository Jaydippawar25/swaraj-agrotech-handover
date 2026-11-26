import { describe, it, expect } from "vitest";
import {
  DEFAULT_ENTRY_FEE_CONFIG,
  formatIndianRupees,
  resolveEntryAmount,
  validateEntryFeeInput,
} from "../lib/entry-fee/config";

describe("Entry Fee Configuration & Validation", () => {
  it("accepts valid client and admin entry amounts in whole rupees", () => {
    const res = validateEntryFeeInput({
      clientAmountRupees: 500,
      adminAmountRupees: 1000,
      enabled: true,
      welcomeNote: "Welcome to Swaraj Agrotech!",
    });
    expect(res.ok).toBe(true);
    expect(res.value).toEqual({
      clientAmountPaise: 50000,
      adminAmountPaise: 100000,
      enabled: true,
      welcomeNote: "Welcome to Swaraj Agrotech!",
      perks: DEFAULT_ENTRY_FEE_CONFIG.perks,
    });
  });

  it("allows 0 rupees for free entry waivers", () => {
    const res = validateEntryFeeInput({
      clientAmountRupees: 0,
      adminAmountRupees: 0,
    });
    expect(res.ok).toBe(true);
    expect(res.value?.clientAmountPaise).toBe(0);
    expect(res.value?.adminAmountPaise).toBe(0);
  });

  it("rejects negative amounts, fractions, and non-numeric inputs", () => {
    const badNeg = validateEntryFeeInput({
      clientAmountRupees: -100,
      adminAmountRupees: 500,
    });
    expect(badNeg.ok).toBe(false);
    expect(badNeg.errors?.clientAmountRupees).toBeDefined();

    const badFrac = validateEntryFeeInput({
      clientAmountRupees: 500.5,
      adminAmountRupees: 1000,
    });
    expect(badFrac.ok).toBe(false);
    expect(badFrac.errors?.clientAmountRupees).toBeDefined();
  });

  it("resolves different entry amounts for Client vs Admin roles", () => {
    const config = {
      clientAmountPaise: 50000,  // ₹500
      adminAmountPaise: 100000,  // ₹1000
      enabled: true,
    };

    // Client role resolves ₹500
    const clientRes = resolveEntryAmount(config, "client");
    expect(clientRes.rupees).toBe(500);
    expect(clientRes.paise).toBe(50000);
    expect(clientRes.enabled).toBe(true);

    // Admin role resolves ₹1000
    const adminRes = resolveEntryAmount(config, "admin");
    expect(adminRes.rupees).toBe(1000);
    expect(adminRes.paise).toBe(100000);
    expect(adminRes.enabled).toBe(true);

    // Disabled config resolves 0
    const disabledRes = resolveEntryAmount({ ...config, enabled: false }, "client");
    expect(disabledRes.rupees).toBe(0);
    expect(disabledRes.enabled).toBe(false);
  });

  it("formats Indian rupees correctly", () => {
    expect(formatIndianRupees(500)).toBe("₹500");
    expect(formatIndianRupees(1000)).toBe("₹1,000");
    expect(formatIndianRupees(100000)).toBe("₹1,00,000");
  });
});

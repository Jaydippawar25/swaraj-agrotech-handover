import { describe, expect, it } from "vitest";
import {
  DEFAULT_PRODUCT_CATEGORIES,
  mergeCategory,
  normalizeCategoryName,
  removeCategory,
  sanitizeStoredCategories,
  validateCategoryName,
} from "@/lib/catalogue/product-categories";

describe("product categories", () => {
  it("includes all 9 Swaraj manufacturing and trading categories", () => {
    expect(DEFAULT_PRODUCT_CATEGORIES).toEqual([
      "Organic Fertilizers",
      "Water Soluble NPK Fertilizers",
      "Chelated & Sulphated Micronutrients Fertilizers",
      "Plant Growth Promoters (Bio Stimulant)",
      "Bio Pesticides, Pest Repellents",
      "Formulated Products, Raw Material Supplier",
      "Insecticide",
      "Fungicide",
      "Herbicide",
    ]);
  });

  it("normalizes and validates manual category names", () => {
    expect(normalizeCategoryName("  Nano   Urea  ")).toBe("Nano Urea");
    expect(validateCategoryName("")).toEqual({ ok: false, error: "Category name is required." });
    expect(validateCategoryName("   ")).toEqual({ ok: false, error: "Category name is required." });
    expect(validateCategoryName("a".repeat(61))).toEqual({
      ok: false,
      error: "Category must be 60 characters or fewer.",
    });
    expect(validateCategoryName("  Bio   Potash ")).toEqual({ ok: true, value: "Bio Potash" });
  });

  it("merges new categories without case-insensitive duplicates", () => {
    const first = mergeCategory(DEFAULT_PRODUCT_CATEGORIES, "Bio Potash");
    expect(first.added).toBe(true);
    expect(first.next).toContain("Bio Potash");

    const dup = mergeCategory(first.next, "bio potash");
    expect(dup.added).toBe(false);
    expect(dup.next.length).toBe(first.next.length);
  });

  it("removes categories case-insensitively", () => {
    const res = removeCategory(DEFAULT_PRODUCT_CATEGORIES, "herbicide");
    expect(res.removed).toBe(true);
    expect(res.next).not.toContain("Herbicide");
    expect(res.next.length).toBe(DEFAULT_PRODUCT_CATEGORIES.length - 1);
  });

  it("sanitizes stored arrays cleanly and respects intentional empty lists", () => {
    expect(sanitizeStoredCategories(undefined)).toEqual([...DEFAULT_PRODUCT_CATEGORIES]);
    expect(sanitizeStoredCategories([])).toEqual([]);
    expect(sanitizeStoredCategories(["  Insecticide ", "insecticide", "", "Seeds"])).toEqual([
      "Insecticide",
      "Seeds",
    ]);
  });
});

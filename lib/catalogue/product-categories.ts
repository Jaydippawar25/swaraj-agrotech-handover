import { PRODUCT_CATEGORY_MAX } from "@/lib/catalogue/product-input";

/**
 * Default Swaraj Agrotech product categories (manufacturing & marketed + trading & supplier).
 * Used as the initial seed when `settings/productCategories` has not been customized yet.
 */
export const DEFAULT_PRODUCT_CATEGORIES: readonly string[] = [
  "Organic Fertilizers",
  "Water Soluble NPK Fertilizers",
  "Chelated & Sulphated Micronutrients Fertilizers",
  "Plant Growth Promoters (Bio Stimulant)",
  "Bio Pesticides, Pest Repellents",
  "Formulated Products, Raw Material Supplier",
  "Insecticide",
  "Fungicide",
  "Herbicide",
];

export function normalizeCategoryName(raw: string): string {
  return raw.trim().replace(/\s+/g, " ");
}

export function validateCategoryName(
  raw: unknown
): { ok: true; value: string } | { ok: false; error: string } {
  if (typeof raw !== "string") {
    return { ok: false, error: "Category name is required." };
  }
  const normalized = normalizeCategoryName(raw);
  if (normalized.length === 0) {
    return { ok: false, error: "Category name is required." };
  }
  if (normalized.length > PRODUCT_CATEGORY_MAX) {
    return { ok: false, error: `Category must be ${PRODUCT_CATEGORY_MAX} characters or fewer.` };
  }
  return { ok: true, value: normalized };
}

export function sanitizeStoredCategories(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [...DEFAULT_PRODUCT_CATEGORIES];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    const check = validateCategoryName(item);
    if (!check.ok) continue;
    const key = check.value.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(check.value);
  }
  return out;
}

export function mergeCategory(
  list: readonly string[],
  name: string
): { next: string[]; added: boolean } {
  const normalized = normalizeCategoryName(name);
  const key = normalized.toLowerCase();
  if (list.some((c) => c.toLowerCase() === key)) {
    return { next: [...list], added: false };
  }
  return { next: [...list, normalized], added: true };
}

export function removeCategory(
  list: readonly string[],
  name: string
): { next: string[]; removed: boolean } {
  const key = normalizeCategoryName(name).toLowerCase();
  const next = list.filter((c) => c.toLowerCase() !== key);
  return { next, removed: next.length !== list.length };
}

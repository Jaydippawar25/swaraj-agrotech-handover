import { describe, it, expect } from "vitest";
import {
  buildRows,
  createRunGuard,
  detailKey,
  hasInvalidItems,
  hasRowError,
  isRowCountable,
  isRowInvalid,
  isRowPriceChanged,
  isRowUnavailable,
  listingIdOf,
  missingDetailKeys,
  sumRowsPaise,
  type CartDetailCache,
  type CartViewItem,
} from "../lib/cart-view";

/**
 * M5.1c B5b guard (plan §4.16).
 *
 * The cart page's caching, staleness and validity logic lives in `lib/cart-view.ts`
 * precisely so it can be tested here without a DOM stack — the project's Vitest
 * environment is `node` and none is added (plan §6).
 *
 * The validity cases below are the contract that B5b changed no behaviour: they
 * assert what the v0.3.3 page did for an inactive product, an inactive listing, a
 * changed price and a fully valid row.
 */

function item(overrides: Partial<CartViewItem> = {}): CartViewItem {
  return {
    productId: "p1",
    sellerId: "s1",
    sellerName: "Seller One",
    qty: 1,
    pricePaiseSnapshot: 10_000,
    ...overrides,
  };
}

describe("m51c B5b — detailKey", () => {
  // M6.4 E3b (pre-approved, plan §6.2): a line is a product, a seller and a size,
  // so the key is {productId}_{sellerId}_{sizeId} (no size: "standard"); the
  // listing id is separate (listingIdOf).
  it("is {productId}_{sellerId}_{sizeId}, and the listing id is separate", () => {
    expect(detailKey({ productId: "prod", sellerId: "sell" })).toBe("prod_sell_standard");
    expect(detailKey({ productId: "prod", sellerId: "sell", sizeId: "sz_a" })).toBe("prod_sell_sz_a");
    expect(listingIdOf({ productId: "prod", sellerId: "sell" })).toBe("prod_sell");
  });

  it("separates the same product sold by two different sellers", () => {
    expect(detailKey(item({ sellerId: "a" }))).not.toBe(detailKey(item({ sellerId: "b" })));
  });
});

describe("m51c B5b — missingDetailKeys", () => {
  it("returns every key when the cache is empty", () => {
    const items = [item({ productId: "p1" }), item({ productId: "p2" })];
    expect(missingDetailKeys(items, {})).toEqual(["p1_s1_standard", "p2_s1_standard"]);
  });

  it("returns nothing when the cache is full", () => {
    const items = [item({ productId: "p1" }), item({ productId: "p2" })];
    const cache: CartDetailCache = { p1_s1_standard: { productName: "One" }, p2_s1_standard: { productName: "Two" } };
    expect(missingDetailKeys(items, cache)).toEqual([]);
  });

  it("returns only the keys the cache is missing", () => {
    const items = [item({ productId: "p1" }), item({ productId: "p2" }), item({ productId: "p3" })];
    expect(missingDetailKeys(items, { p2_s1_standard: {} })).toEqual(["p1_s1_standard", "p3_s1_standard"]);
  });

  it("collapses duplicates", () => {
    const items = [item({ productId: "p1" }), item({ productId: "p1" }), item({ productId: "p2" })];
    expect(missingDetailKeys(items, {})).toEqual(["p1_s1_standard", "p2_s1_standard"]);
  });

  it("keeps first-seen order", () => {
    const items = [item({ productId: "z" }), item({ productId: "a" }), item({ productId: "m" })];
    expect(missingDetailKeys(items, {})).toEqual(["z_s1_standard", "a_s1_standard", "m_s1_standard"]);
  });

  it("treats an empty cache entry as cached, so a missing product is not refetched forever", () => {
    // A product document that does not exist yields `{}`. If that counted as a
    // miss, the effect would loop on it.
    expect(missingDetailKeys([item()], { p1_s1_standard: {} })).toEqual([]);
  });

  it("does not treat inherited Object properties as cache entries", () => {
    expect(missingDetailKeys([item({ productId: "constructor" })], {})).toEqual(["constructor_s1_standard"]);
  });
});

describe("m51c B5b — buildRows", () => {
  const cache: CartDetailCache = {
    p1_s1_standard: { productName: "Tomatoes", currentActive: true, currentPricePaise: 10_000, listingActive: true },
  };

  it("joins cached details onto the cart item", () => {
    const [row] = buildRows([item()], cache);
    expect(row.productName).toBe("Tomatoes");
    expect(row.currentPricePaise).toBe(10_000);
    expect(row.detailsPending).toBe(false);
    expect(row.key).toBe("p1_s1_standard");
  });

  it("flags a row whose details are not cached yet", () => {
    const [row] = buildRows([item()], {});
    expect(row.detailsPending).toBe(true);
    expect(row.productName).toBeUndefined();
  });

  it("takes quantity and the snapshot price from the cart item, never the cache", () => {
    const poisoned = { p1_s1_standard: { ...cache.p1_s1_standard, qty: 99, pricePaiseSnapshot: 1 } } as unknown as CartDetailCache;
    const [row] = buildRows([item({ qty: 3 })], poisoned);
    expect(row.qty).toBe(3);
    expect(row.pricePaiseSnapshot).toBe(10_000);
  });

  it("renders a quantity change with no fetch, because no key is missing", () => {
    // This is §4.16's core claim: +/- changes only `qty`, so the detail keys are
    // unchanged, nothing is missing, and the row re-renders straight from the cart.
    const before = [item({ qty: 1 })];
    const after = [item({ qty: 2 })];

    expect(missingDetailKeys(after, cache)).toEqual([]);

    expect(buildRows(before, cache)[0].qty).toBe(1);
    const [row] = buildRows(after, cache);
    expect(row.qty).toBe(2);
    expect(row.detailsPending).toBe(false);
    expect(row.productName).toBe("Tomatoes");
  });

  it("keeps one row per cart item, in cart order", () => {
    const rows = buildRows([item({ productId: "b" }), item({ productId: "a" })], {});
    expect(rows.map((r) => r.productId)).toEqual(["b", "a"]);
  });
});

describe("m51c B5b — createRunGuard", () => {
  it("accepts the only run", () => {
    const guard = createRunGuard();
    const id = guard.next();
    expect(guard.isCurrent(id)).toBe(true);
  });

  it("rejects a superseded run and accepts the latest", () => {
    const guard = createRunGuard();
    const first = guard.next();
    const second = guard.next();
    expect(guard.isCurrent(first)).toBe(false);
    expect(guard.isCurrent(second)).toBe(true);
  });

  it("rejects every earlier run after several supersessions", () => {
    const guard = createRunGuard();
    const ids = [guard.next(), guard.next(), guard.next()];
    expect(ids.map((id) => guard.isCurrent(id))).toEqual([false, false, true]);
  });

  it("drops a slow earlier run's result so it cannot overwrite a later one", () => {
    // The stale-quantity flicker in §4.16: run 1 starts, run 2 starts and lands,
    // then run 1 finally returns and must be ignored.
    const guard = createRunGuard();
    const applied: string[] = [];
    const slow = guard.next();
    const fast = guard.next();

    if (guard.isCurrent(fast)) applied.push("fast");
    if (guard.isCurrent(slow)) applied.push("slow");

    expect(applied).toEqual(["fast"]);
  });

  it("gives each guard its own counter", () => {
    const a = createRunGuard();
    const b = createRunGuard();
    a.next();
    const bId = b.next();
    expect(b.isCurrent(bId)).toBe(true);
  });

  it("treats an id from before any run as not current", () => {
    const guard = createRunGuard();
    guard.next();
    expect(guard.isCurrent(0)).toBe(false);
  });
});

describe("m51c B5b — validity, unchanged from v0.3.3", () => {
  const valid = buildRows([item()], {
    p1_s1_standard: { currentActive: true, currentPricePaise: 10_000, listingActive: true },
  })[0];
  const inactiveProduct = buildRows([item()], {
    p1_s1_standard: { currentActive: false, currentPricePaise: 10_000, listingActive: true },
  })[0];
  const inactiveListing = buildRows([item()], {
    p1_s1_standard: { currentActive: true, currentPricePaise: 10_000, listingActive: false },
  })[0];
  const priceChanged = buildRows([item()], {
    p1_s1_standard: { currentActive: true, currentPricePaise: 12_500, listingActive: true },
  })[0];
  const notRead = buildRows([item()], { p1_s1_standard: {} })[0];

  it("passes a fully valid row", () => {
    expect(isRowPriceChanged(valid)).toBe(false);
    expect(isRowUnavailable(valid)).toBe(false);
    expect(hasRowError(valid)).toBe(false);
    expect(isRowInvalid(valid)).toBe(false);
    expect(isRowCountable(valid)).toBe(true);
  });

  it("fails an inactive product", () => {
    expect(isRowUnavailable(inactiveProduct)).toBe(true);
    expect(hasRowError(inactiveProduct)).toBe(true);
    expect(isRowInvalid(inactiveProduct)).toBe(true);
    expect(isRowCountable(inactiveProduct)).toBe(false);
  });

  it("fails an inactive listing", () => {
    expect(isRowUnavailable(inactiveListing)).toBe(true);
    expect(hasRowError(inactiveListing)).toBe(true);
    expect(isRowInvalid(inactiveListing)).toBe(true);
    expect(isRowCountable(inactiveListing)).toBe(false);
  });

  it("fails a changed price, and reports it as a price change rather than unavailable", () => {
    expect(isRowPriceChanged(priceChanged)).toBe(true);
    expect(isRowUnavailable(priceChanged)).toBe(false);
    expect(hasRowError(priceChanged)).toBe(true);
    expect(isRowInvalid(priceChanged)).toBe(true);
    expect(isRowCountable(priceChanged)).toBe(false);
  });

  it("treats a row whose product was never read as unavailable, not price-changed", () => {
    // The two predicates disagree in shape here and agree in outcome; the page
    // has always behaved this way and B5b preserves it exactly.
    expect(isRowPriceChanged(notRead)).toBe(false);
    expect(isRowUnavailable(notRead)).toBe(true);
    expect(hasRowError(notRead)).toBe(true);
    expect(isRowInvalid(notRead)).toBe(true);
    expect(isRowCountable(notRead)).toBe(false);
  });

  it("blocks checkout when any row is invalid, and allows it when none is", () => {
    expect(hasInvalidItems([valid])).toBe(false);
    expect(hasInvalidItems([valid, priceChanged])).toBe(true);
    expect(hasInvalidItems([valid, inactiveListing])).toBe(true);
    expect(hasInvalidItems([])).toBe(false);
  });
});

describe("m51c B5b — totals, unchanged from v0.3.3", () => {
  const cache: CartDetailCache = {
    p1_s1_standard: { currentActive: true, currentPricePaise: 10_000, listingActive: true },
    p2_s1_standard: { currentActive: true, currentPricePaise: 25_000, listingActive: true },
    p3_s1_standard: { currentActive: false, currentPricePaise: 5_000, listingActive: true },
  };

  it("sums quantity times the snapshot price for countable rows only", () => {
    const rows = buildRows(
      [
        item({ productId: "p1", qty: 2, pricePaiseSnapshot: 10_000 }),
        item({ productId: "p2", qty: 1, pricePaiseSnapshot: 25_000 }),
        item({ productId: "p3", qty: 4, pricePaiseSnapshot: 5_000 }),
      ],
      cache
    );
    expect(sumRowsPaise(rows)).toBe(2 * 10_000 + 25_000);
  });

  it("follows a quantity change immediately, with no refetch", () => {
    const rows = buildRows([item({ productId: "p1", qty: 3, pricePaiseSnapshot: 10_000 })], cache);
    expect(sumRowsPaise(rows)).toBe(30_000);
  });

  it("counts nothing when details have not arrived yet", () => {
    expect(sumRowsPaise(buildRows([item()], {}))).toBe(0);
  });

  it("is zero for an empty cart", () => {
    expect(sumRowsPaise([])).toBe(0);
  });
});

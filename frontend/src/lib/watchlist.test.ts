import { describe, expect, it } from "vitest";
import type { WatchlistEntry } from "../api/types";
import { describeRules } from "./watchlist";

function makeEntry(overrides: Partial<WatchlistEntry> = {}): WatchlistEntry {
  return {
    id: 1,
    sku: "1761Q",
    slug: "z-f-refurbished",
    product_key: "1761Q",
    label: "Nikon Z f Mirrorless Body",
    max_price_dollars: null,
    min_discount_pct_msrp: null,
    notify_on_restock: false,
    notify_on_price_drop: false,
    auto_open_browser: false,
    enabled: true,
    created_at: "2026-12-29T20:00:00Z",
    ...overrides,
  };
}

describe("describeRules", () => {
  it("returns all applicable rules in the required order", () => {
    const entry = makeEntry({
      max_price_dollars: 1999.95,
      min_discount_pct_msrp: 50,
      notify_on_restock: true,
      notify_on_price_drop: true,
      auto_open_browser: true,
    });
    expect(describeRules(entry)).toEqual([
      "At or under $1,999.95",
      "50% off or more",
      "Restock",
      "Any price drop",
      "Opens the page",
    ]);
  });

  it("omits null, zero, and disabled rules", () => {
    expect(describeRules(makeEntry())).toEqual([]);
    expect(
      describeRules(
        makeEntry({
          max_price_dollars: 0,
          min_discount_pct_msrp: 0,
        }),
      ),
    ).toEqual([]);
  });

  it("formats fractional discount thresholds and partial combinations", () => {
    const entry = makeEntry({
      min_discount_pct_msrp: 53.2,
      notify_on_restock: true,
    });
    expect(describeRules(entry)).toEqual(["53.2% off or more", "Restock"]);
  });
});

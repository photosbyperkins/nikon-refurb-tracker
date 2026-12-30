import { describe, expect, it } from "vitest";
import {
  DEFAULT_FILTERS,
  SORT_OPTIONS,
  isDefaultFilters,
  nextSort,
  sortDirection,
  toDealsQuery,
} from "./deals";
import type { DealFilters, SortColumn, SortKey } from "./deals";

describe("DEFAULT_FILTERS and SORT_OPTIONS", () => {
  it("sets default filters with only inStockOnly enabled", () => {
    expect(DEFAULT_FILTERS).toEqual({
      q: "",
      category: "ALL",
      mount: "ALL",
      sort: "discount_desc",
      hotOnly: false,
      lowestOnly: false,
      inStockOnly: true,
      promoOnly: false,
      cheaperThanNewOnly: false,
    });
  });

  it("lists all sort options in the expected order", () => {
    expect(SORT_OPTIONS).toEqual([
      { value: "discount_desc", label: "Biggest % off" },
      { value: "savings_desc", label: "Biggest savings" },
      { value: "velocity_desc", label: "Selling fastest" },
      { value: "stock_desc", label: "Most in stock" },
      { value: "price_asc", label: "Price: low to high" },
      { value: "price_desc", label: "Price: high to low" },
      { value: "name_asc", label: "Name: A to Z" },
    ]);
  });
});

describe("toDealsQuery", () => {
  it("maps filter fields to /api/deals parameter names and omits blank q", () => {
    const params = toDealsQuery({ ...DEFAULT_FILTERS, q: "   " });
    expect(params.get("sub_50_only")).toBe("false");
    expect(params.get("atl_only")).toBe("false");
    expect(params.get("in_stock_only")).toBe("true");
    expect(params.get("extra_sale_only")).toBe("false");
    expect(params.get("category")).toBe("ALL");
    expect(params.get("mount")).toBe("ALL");
    expect(params.get("sort_by")).toBe("discount_desc");
    expect(params.has("q")).toBe(false);
  });

  it("trims q and serializes all active flags", () => {
    const filters: DealFilters = {
      q: "  Z 8  ",
      category: "Mirrorless Cameras (Z Series)",
      mount: "Z-Mount FX",
      sort: "price_asc",
      hotOnly: true,
      lowestOnly: true,
      inStockOnly: false,
      promoOnly: true,
      cheaperThanNewOnly: true,
    };
    const params = toDealsQuery(filters);
    expect(params.get("q")).toBe("Z 8");
    expect(params.get("sub_50_only")).toBe("true");
    expect(params.get("atl_only")).toBe("true");
    expect(params.get("in_stock_only")).toBe("false");
    expect(params.get("extra_sale_only")).toBe("true");
    expect(params.get("cheaper_than_new_only")).toBe("true");
    expect(params.get("category")).toBe("Mirrorless Cameras (Z Series)");
    expect(params.get("mount")).toBe("Z-Mount FX");
    expect(params.get("sort_by")).toBe("price_asc");
  });
});

describe("isDefaultFilters", () => {
  it("treats default filters and whitespace-only q as default", () => {
    expect(isDefaultFilters(DEFAULT_FILTERS)).toBe(true);
    expect(isDefaultFilters({ ...DEFAULT_FILTERS, q: "   \t " })).toBe(true);
  });

  it("returns false when any field differs from default", () => {
    expect(isDefaultFilters({ ...DEFAULT_FILTERS, q: "z8" })).toBe(false);
    expect(isDefaultFilters({ ...DEFAULT_FILTERS, category: "DSLR Cameras" })).toBe(false);
    expect(isDefaultFilters({ ...DEFAULT_FILTERS, mount: "F-Mount" })).toBe(false);
    expect(isDefaultFilters({ ...DEFAULT_FILTERS, sort: "price_asc" })).toBe(false);
    expect(isDefaultFilters({ ...DEFAULT_FILTERS, hotOnly: true })).toBe(false);
    expect(isDefaultFilters({ ...DEFAULT_FILTERS, lowestOnly: true })).toBe(false);
    expect(isDefaultFilters({ ...DEFAULT_FILTERS, inStockOnly: false })).toBe(false);
    expect(isDefaultFilters({ ...DEFAULT_FILTERS, promoOnly: true })).toBe(false);
  });
});

describe("nextSort", () => {
  it("toggles within a column and resets to first when switching columns", () => {
    expect(nextSort("stock", "discount_desc")).toBe("velocity_desc");
    expect(nextSort("stock", "velocity_desc")).toBe("stock_desc");
    expect(nextSort("stock", "stock_desc")).toBe("velocity_desc");

    expect(nextSort("price", "discount_desc")).toBe("price_asc");
    expect(nextSort("price", "price_asc")).toBe("price_desc");
    expect(nextSort("price", "price_desc")).toBe("price_asc");

    expect(nextSort("savings", "price_asc")).toBe("discount_desc");
    expect(nextSort("savings", "discount_desc")).toBe("savings_desc");
    expect(nextSort("savings", "savings_desc")).toBe("discount_desc");

    expect(nextSort("name", "discount_desc")).toBe("name_asc");
    expect(nextSort("name", "name_asc")).toBe("name_asc");
  });
});

describe("sortDirection", () => {
  it("returns aria-sort direction only for the active column", () => {
    const cases: [SortColumn, SortKey, "ascending" | "descending" | null][] = [
      ["name", "name_asc", "ascending"],
      ["name", "price_asc", null],
      ["stock", "velocity_desc", "descending"],
      ["stock", "stock_desc", "descending"],
      ["stock", "discount_desc", null],
      ["price", "price_asc", "ascending"],
      ["price", "price_desc", "descending"],
      ["price", "name_asc", null],
      ["savings", "discount_desc", "descending"],
      ["savings", "savings_desc", "descending"],
      ["savings", "stock_desc", null],
    ];
    for (const [col, key, expected] of cases) {
      expect(sortDirection(col, key)).toBe(expected);
    }
  });
});

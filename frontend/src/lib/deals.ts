export type SortKey =
  | "discount_desc"
  | "savings_desc"
  | "velocity_desc"
  | "stock_desc"
  | "price_asc"
  | "price_desc"
  | "name_asc";

export type SortColumn = "name" | "stock" | "price" | "savings";

export interface DealFilters {
  q: string;
  category: string;
  mount: string;
  sort: SortKey;
  hotOnly: boolean;
  lowestOnly: boolean;
  inStockOnly: boolean;
  promoOnly: boolean;
  /** Leaves out items that cost the same or less brand-new today. */
  cheaperThanNewOnly: boolean;
}

export const DEFAULT_FILTERS: DealFilters = {
  q: "",
  category: "ALL",
  mount: "ALL",
  sort: "discount_desc",
  hotOnly: false,
  lowestOnly: false,
  inStockOnly: true,
  promoOnly: false,
  cheaperThanNewOnly: false,
};

export const SORT_OPTIONS: { value: SortKey; label: string }[] = [
  { value: "discount_desc", label: "Biggest % off" },
  { value: "savings_desc", label: "Biggest savings" },
  { value: "velocity_desc", label: "Selling fastest" },
  { value: "stock_desc", label: "Most in stock" },
  { value: "price_asc", label: "Price: low to high" },
  { value: "price_desc", label: "Price: high to low" },
  { value: "name_asc", label: "Name: A to Z" },
];

export function toDealsQuery(filters: DealFilters): URLSearchParams {
  const params = new URLSearchParams({
    sub_50_only: String(filters.hotOnly),
    atl_only: String(filters.lowestOnly),
    in_stock_only: String(filters.inStockOnly),
    extra_sale_only: String(filters.promoOnly),
    cheaper_than_new_only: String(filters.cheaperThanNewOnly),
    category: filters.category,
    mount: filters.mount,
    sort_by: filters.sort,
  });
  const q = filters.q.trim();
  if (q) {
    params.set("q", q);
  }
  return params;
}

export function isDefaultFilters(filters: DealFilters): boolean {
  return (
    filters.q.trim() === "" &&
    filters.category === DEFAULT_FILTERS.category &&
    filters.mount === DEFAULT_FILTERS.mount &&
    filters.sort === DEFAULT_FILTERS.sort &&
    filters.hotOnly === DEFAULT_FILTERS.hotOnly &&
    filters.lowestOnly === DEFAULT_FILTERS.lowestOnly &&
    filters.inStockOnly === DEFAULT_FILTERS.inStockOnly &&
    filters.promoOnly === DEFAULT_FILTERS.promoOnly &&
    filters.cheaperThanNewOnly === DEFAULT_FILTERS.cheaperThanNewOnly
  );
}

export function nextSort(column: SortColumn, current: SortKey): SortKey {
  switch (column) {
    case "stock":
      return current === "velocity_desc" ? "stock_desc" : "velocity_desc";
    case "price":
      return current === "price_asc" ? "price_desc" : "price_asc";
    case "savings":
      return current === "discount_desc" ? "savings_desc" : "discount_desc";
    case "name":
      return "name_asc";
  }
}

export function sortDirection(
  column: SortColumn,
  current: SortKey,
): "ascending" | "descending" | null {
  switch (column) {
    case "name":
      return current === "name_asc" ? "ascending" : null;
    case "stock":
      return current === "velocity_desc" || current === "stock_desc" ? "descending" : null;
    case "price":
      if (current === "price_asc") return "ascending";
      if (current === "price_desc") return "descending";
      return null;
    case "savings":
      return current === "discount_desc" || current === "savings_desc" ? "descending" : null;
  }
}

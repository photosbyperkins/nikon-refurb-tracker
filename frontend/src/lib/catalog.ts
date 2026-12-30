import type { CatalogItem } from "../api/types";

export type CatalogStock = "ALL" | "OOS" | "INSTOCK" | "HOT";

export interface CatalogFilters {
  q: string;
  category: string;
  stock: CatalogStock;
}

export function filterCatalog(
  items: CatalogItem[],
  filters: CatalogFilters,
  thresholdPct: number,
): CatalogItem[] {
  const needle = filters.q.trim().toLowerCase();

  return items.filter((item) => {
    if (filters.category !== "ALL" && item.category !== filters.category) {
      return false;
    }
    if (filters.stock === "OOS" && item.is_on_stock) {
      return false;
    }
    if (filters.stock === "INSTOCK" && !item.is_on_stock) {
      return false;
    }
    if (
      filters.stock === "HOT" &&
      (item.discount_pct_vs_msrp == null || item.discount_pct_vs_msrp < thresholdPct)
    ) {
      return false;
    }
    if (needle) {
      const matches = [item.label, item.sku, item.slug, item.category].some((field) =>
        field.toLowerCase().includes(needle),
      );
      if (!matches) return false;
    }
    return true;
  });
}

export function productUrl(slug: string, productKey: string): string {
  return `https://www.nikonusa.com/p/${encodeURIComponent(slug)}/${encodeURIComponent(productKey)}/overview`;
}

/** A category without its bracketed part: "Mirrorless Cameras (Z Series)" is "Mirrorless Cameras". */
export function shortCategory(category: string): string {
  return category.replace(/ \(.*\)$/, "");
}

import type { VariantSnapshot } from "../api/types";
import { productUrl } from "./catalog";
import { formatMoney } from "./format";

export interface NewToday {
  /** Nikon’s price for a new one right now, such as "$1,449.95 today". */
  price: string;
  note: string;
  url: string;
  /** Set when a new one costs no more than this refurbished one. */
  warning: string | null;
}

/** What the item costs new today. null when that isn’t known, or adds nothing to the MSRP. */
export function describeNewToday(item: VariantSnapshot): NewToday | null {
  const savings = item.savings_vs_new_dollars;
  if (savings === null || item.new_retail_dollars === null) return null;
  const isDearer = savings <= 0;
  const isOnSale = item.msrp_dollars === null || item.new_retail_dollars < item.msrp_dollars;
  if (!isDearer && !isOnSale) return null;
  return {
    price: `${formatMoney(item.new_retail_dollars)} today`,
    note: item.new_availability === "backorder" ? ", on back order" : "",
    url: productUrl(item.new_slug, item.new_product_key),
    warning: !isDearer
      ? null
      : savings === 0
        ? "New costs the same"
        : `New costs ${formatMoney(-savings)} less`,
  };
}

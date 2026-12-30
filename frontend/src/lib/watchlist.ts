import type { WatchlistEntry } from "../api/types";
import { formatMoney, formatPercent } from "./format";

export function describeRules(entry: WatchlistEntry): string[] {
  const rules: string[] = [];
  if (entry.max_price_dollars != null && entry.max_price_dollars > 0) {
    rules.push(`At or under ${formatMoney(entry.max_price_dollars)}`);
  }
  if (entry.min_discount_pct_msrp != null && entry.min_discount_pct_msrp > 0) {
    rules.push(`${formatPercent(entry.min_discount_pct_msrp)} off or more`);
  }
  if (entry.notify_on_restock) {
    rules.push("Restock");
  }
  if (entry.notify_on_price_drop) {
    rules.push("Any price drop");
  }
  if (entry.auto_open_browser) {
    rules.push("Opens the page");
  }
  return rules;
}

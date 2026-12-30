import type { DealFilters } from "../lib/deals";
import { formatNumber, formatPercent } from "../lib/format";
import { goTo } from "../state/route";
import { useTracker } from "../state/tracker";

type FilterCell = "hotOnly" | "inStockOnly" | "promoOnly";

/** The page's one loud element. Three numbers filter the table; the last opens the watchlist. */
export function Scoreboard({
  filters,
  onToggle,
}: {
  filters: DealFilters;
  onToggle: (filter: FilterCell) => void;
}) {
  const { status, watchlist } = useTracker();
  const threshold = formatPercent(status?.global_discount_threshold_pct ?? 50);

  const cells: { filter: FilterCell; count: number | undefined; label: string; detail: string }[] =
    [
      {
        filter: "hotOnly",
        count: status?.sub_50_msrp_count,
        label: `${threshold} off or more`,
        detail: status ? `Best is ${formatPercent(status.max_discount_pct)} off` : "",
      },
      {
        filter: "inStockOnly",
        count: status?.in_stock_count,
        label: "In stock",
        detail: status ? `Of ${formatNumber(status.total_tracked_skus)} tracked` : "",
      },
      {
        filter: "promoOnly",
        count: status?.extra_sale_count,
        label: "Extra promo",
        detail: status ? `${formatNumber(status.atl_count)} at an all-time low` : "",
      },
    ];

  return (
    <section className="scoreboard" aria-label="Summary">
      {cells.map(({ filter, count, label, detail }) => (
        <button
          key={filter}
          type="button"
          aria-pressed={filters[filter]}
          data-lead={filter === "hotOnly" || undefined}
          onClick={() => onToggle(filter)}
        >
          <Score value={count} />
          <span className="score-label">{label}</span>
          <span className="score-detail">{detail}</span>
        </button>
      ))}
      <button type="button" onClick={() => goTo("watchlist")}>
        <Score value={watchlist?.items.length} />
        <span className="score-label">Watching</span>
        <span className="score-detail">Open the watchlist</span>
      </button>
    </section>
  );
}

function Score({ value }: { value: number | undefined }) {
  return <span className="score">{value === undefined ? "–" : formatNumber(value)}</span>;
}

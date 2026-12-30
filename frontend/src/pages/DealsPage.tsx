import { useEffect, useRef, useState, type ReactNode } from "react";
import { api, messageOf } from "../api/client";
import type { Deal, DealsResponse } from "../api/types";
import { Banner, EmptyState, LoadError, PageHeader, Tag } from "../components/bits";
import { Button, IconButton, LinkButton } from "../components/Button";
import { SearchField, SelectField, ToggleChip } from "../components/fields";
import { HistoryDialog } from "../components/HistoryDialog";
import { Icon } from "../components/Icon";
import { MsrpCell } from "../components/MsrpCell";
import { ProductCell } from "../components/ProductCell";
import { Scoreboard } from "../components/Scoreboard";
import { ScannerControls } from "../components/Shell";
import constants from "../api/generated/constants.json";
import {
  DEFAULT_FILTERS,
  isDefaultFilters,
  nextSort,
  SORT_OPTIONS,
  sortDirection,
  toDealsQuery,
  type DealFilters,
  type SortColumn,
  type SortKey,
} from "../lib/deals";
import { shortCategory } from "../lib/catalog";
import { describeNewToday } from "../lib/newPrice";
import { formatMoney, formatNumber, formatPercent, plural } from "../lib/format";
import { describeSellout, describeStock, describeVelocity } from "../lib/stock";
import { useDebounced, useSearchShortcut } from "../state/hooks";
import { goTo } from "../state/route";
import { useToasts } from "../state/toasts";
import { useTracker } from "../state/tracker";
import { ActionsColumn, Cell, Column, Row, Table } from "../components/Table";

/** The categories people ask for most, under shorter names. */
const QUICK_CATEGORIES: { value: string; label: string }[] = [
  { value: "ALL", label: "All gear" },
  { value: "Mirrorless Cameras (Z Series)", label: "Mirrorless" },
  { value: "NIKKOR Z Lenses & Teleconverters", label: "Z lenses" },
  { value: "DSLR Cameras", label: "DSLRs" },
  { value: "F-Mount DSLR Lenses (AF-S / AF-P / PC)", label: "F lenses" },
  { value: "Adapters & Accessories (FTZ)", label: "Adapters" },
  { value: "Sport Optics (Binoculars, Rangefinders, Fieldscopes)", label: "Sport optics" },
];

export function DealsPage() {
  const { revision, changedSkus, watchedSkus, refresh, watch } = useTracker();
  const { notify, notifyError } = useToasts();
  const [filters, setFilters] = useState<DealFilters>(DEFAULT_FILTERS);
  const [deals, setDeals] = useState<DealsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [editingSku, setEditingSku] = useState<string | null>(null);
  const [historySku, setHistorySku] = useState<string | null>(null);
  const [loadingCatalog, setLoadingCatalog] = useState(false);
  const search = useRef<HTMLInputElement>(null);
  useSearchShortcut(search);

  const change = (part: Partial<DealFilters>) => setFilters((old) => ({ ...old, ...part }));
  const query = toDealsQuery({ ...filters, q: useDebounced(filters.q, 150) }).toString();

  // The table holds still while a price is being edited, then catches up.
  const editing = editingSku !== null;
  useEffect(() => {
    if (editing) return;
    let current = true;
    api.deals(new URLSearchParams(query)).then(
      (response) => {
        if (!current) return;
        setDeals(response);
        setError(null);
      },
      (reason: unknown) => {
        if (current) setError(messageOf(reason));
      },
    );
    return () => {
      current = false;
    };
  }, [query, revision, editing, attempt]);

  const saveMsrp = async (deal: Deal, dollars: number) => {
    try {
      await api.setMsrp(deal.sku, dollars);
      setEditingSku(null);
      notify(`${deal.sku}’s new price is now ${formatMoney(dollars)}.`);
      await refresh();
    } catch (reason) {
      notifyError(reason);
    }
  };

  const watchDeal = async (deal: Deal) => {
    try {
      await watch({
        sku: deal.sku,
        slug: deal.slug,
        product_key: deal.product_key,
        label: deal.name,
        max_price_dollars: null,
        min_discount_pct_msrp: 50,
        notify_on_restock: true,
        notify_on_price_drop: true,
        auto_open_browser: false,
      });
      notify(`Watching ${deal.name}.`);
    } catch (reason) {
      notifyError(reason);
    }
  };

  const loadCatalog = async () => {
    setLoadingCatalog(true);
    try {
      const result = await api.loadCatalog();
      change({ inStockOnly: false });
      notify(
        `The full catalog is loaded: ${plural(result.total_catalog_count, "item")}, ` +
          `${formatNumber(result.seeded_count)} of them new.`,
      );
      await refresh();
    } catch (reason) {
      notifyError(reason);
    } finally {
      setLoadingCatalog(false);
    }
  };

  const categories = [...new Set([...constants.categories, ...(deals?.categories ?? [])])];
  const threshold = deals?.threshold_pct ?? 50;
  const catalogButton = (
    <Button icon="load" compact busy={loadingCatalog} onClick={() => void loadCatalog()}>
      Load the full catalog
    </Button>
  );

  return (
    <>
      <PageHeader
        title="Deals"
        detail="Refurbished gear on nikonusa.com, against its price when new"
      >
        <ScannerControls />
      </PageHeader>
      <StatusBanners onShowPromos={() => change({ promoOnly: true })} />
      <Scoreboard filters={filters} onToggle={(filter) => change({ [filter]: !filters[filter] })} />

      <section className="stack" aria-label="Find a deal">
        <div className="filter-row">
          <SearchField
            ref={search}
            label="Search deals"
            placeholder="Search a model, lens, mount or SKU"
            value={filters.q}
            onChange={(event) => change({ q: event.target.value })}
            onKeyDown={(event) => {
              if (event.key !== "Escape") return;
              change({ q: "" });
              event.currentTarget.blur();
            }}
          />
          <SelectField
            label="Mount"
            value={filters.mount}
            onChange={(event) => change({ mount: event.target.value })}
          >
            <option value="ALL">All mounts</option>
            {constants.mounts.map((mount) => (
              <option key={mount}>{mount}</option>
            ))}
          </SelectField>
          <SelectField
            label="Category"
            value={filters.category}
            onChange={(event) => change({ category: event.target.value })}
          >
            <option value="ALL">All categories</option>
            {categories.map((category) => (
              <option key={category}>{category}</option>
            ))}
          </SelectField>
          <SelectField
            label="Sort by"
            value={filters.sort}
            onChange={(event) => change({ sort: event.target.value as SortKey })}
          >
            {SORT_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </SelectField>
        </div>
        <div className="chip-row">
          <div className="chip-group" role="group" aria-label="Quick categories">
            {QUICK_CATEGORIES.map(({ value, label }) => (
              <ToggleChip
                key={value}
                pressed={filters.category === value}
                onClick={() => change({ category: value })}
              >
                {label}
              </ToggleChip>
            ))}
          </div>
          <div className="chip-group" role="group" aria-label="Show only">
            <ToggleChip
              pressed={filters.hotOnly}
              onClick={() => change({ hotOnly: !filters.hotOnly })}
            >
              {formatPercent(threshold)} off or more
            </ToggleChip>
            <ToggleChip
              pressed={filters.lowestOnly}
              onClick={() => change({ lowestOnly: !filters.lowestOnly })}
            >
              All-time low
            </ToggleChip>
            <ToggleChip
              pressed={filters.inStockOnly}
              onClick={() => change({ inStockOnly: !filters.inStockOnly })}
            >
              In stock
            </ToggleChip>
            <ToggleChip
              pressed={filters.promoOnly}
              onClick={() => change({ promoOnly: !filters.promoOnly })}
            >
              Extra promo
            </ToggleChip>
            <ToggleChip
              pressed={filters.cheaperThanNewOnly}
              title="Hides items that cost the same or less brand-new today"
              onClick={() => change({ cheaperThanNewOnly: !filters.cheaperThanNewOnly })}
            >
              Cheaper than new
            </ToggleChip>
          </div>
        </div>
      </section>

      <section className="stack" aria-label="Results">
        <div className="results-bar">
          <p className="soft" role="status">
            {deals
              ? `${formatNumber(deals.count)} of ${plural(deals.total_count, "item")}`
              : "Loading deals"}
          </p>
          {!isDefaultFilters(filters) && (
            <Button
              look="quiet"
              icon="reset"
              compact
              onClick={() => {
                setFilters(DEFAULT_FILTERS);
                search.current?.focus(); // This button is about to go.
              }}
            >
              Reset filters
            </Button>
          )}
          <span className="spacer" />
          <LinkButton icon="save" compact href={`/api/deals/export.csv?${query}`} download>
            Export CSV
          </LinkButton>
          {catalogButton}
        </div>

        {error && deals && (
          <Banner
            tone="bad"
            icon="warning"
            action={
              <Button compact onClick={() => setAttempt((count) => count + 1)}>
                Try again
              </Button>
            }
          >
            <strong>This list may be out of date.</strong> {error}
          </Banner>
        )}
        {error && !deals ? (
          <LoadError message={error} onRetry={() => setAttempt((count) => count + 1)} />
        ) : deals?.items.length === 0 ? (
          <EmptyState title={deals.total_count === 0 ? "No items yet" : "Nothing matches"}>
            {deals.total_count === 0
              ? "The first check fills this list. You can also load the full catalog, which includes items that are out of stock."
              : "Try resetting the filters, or turning off “In stock”."}
          </EmptyState>
        ) : (
          deals && (
            <Table
              fits="wide"
              head={
                <>
                  <SortHeader column="name" filters={filters} onSort={change}>
                    Item
                  </SortHeader>
                  <SortHeader column="stock" filters={filters} onSort={change}>
                    Stock
                  </SortHeader>
                  <SortHeader column="price" filters={filters} onSort={change}>
                    Refurb price
                  </SortHeader>
                  <Column>Price new</Column>
                  <SortHeader column="savings" filters={filters} onSort={change}>
                    Off
                  </SortHeader>
                  <ActionsColumn />
                </>
              }
            >
              {deals.items.map((deal) => (
                <DealRow
                  key={deal.sku}
                  deal={deal}
                  hot={(deal.discount_pct_vs_msrp ?? -1) >= threshold}
                  changed={changedSkus.has(deal.sku.toUpperCase())}
                  watched={watchedSkus.has(deal.sku.toUpperCase())}
                  editing={editingSku === deal.sku}
                  onEdit={() => setEditingSku(deal.sku)}
                  onCancelEdit={() => setEditingSku(null)}
                  onSaveMsrp={(dollars) => saveMsrp(deal, dollars)}
                  onHistory={() => setHistorySku(deal.sku)}
                  onWatch={() => watchDeal(deal)}
                />
              ))}
            </Table>
          )
        )}
      </section>
      {historySku && <HistoryDialog sku={historySku} onClose={() => setHistorySku(null)} />}
    </>
  );
}

function StatusBanners({ onShowPromos }: { onShowPromos: () => void }) {
  const { status, checking, checkNow } = useTracker();
  if (!status) return null;
  return (
    <>
      {status.last_error && (
        <Banner
          tone="bad"
          icon="warning"
          action={
            <Button compact busy={checking} onClick={() => void checkNow()}>
              Try again
            </Button>
          }
        >
          <strong>The last check failed.</strong> {status.last_error}
        </Banner>
      )}
      {status.flash_sale_active && status.extra_sale_count >= 3 && (
        <Banner
          tone="brand"
          icon="sale"
          action={
            <Button compact onClick={onShowPromos}>
              Show them
            </Button>
          }
        >
          <strong>Nikon is running a sale.</strong> {plural(status.extra_sale_count, "item")} in
          stock {status.extra_sale_count === 1 ? "is" : "are"} up to{" "}
          {formatPercent(status.max_extra_sale_pct)} below the usual refurb price.
        </Banner>
      )}
    </>
  );
}

function SortHeader({
  column,
  filters,
  onSort,
  children,
}: {
  column: SortColumn;
  filters: DealFilters;
  onSort: (part: Partial<DealFilters>) => void;
  children: ReactNode;
}) {
  const direction = sortDirection(column, filters.sort);
  return (
    <Column
      sorted={direction ?? undefined}
      onSort={() => onSort({ sort: nextSort(column, filters.sort) })}
      sortIcon={<Icon name={direction === "ascending" ? "up" : "down"} size={14} />}
    >
      {children}
    </Column>
  );
}

function DealRow({
  deal,
  hot,
  changed,
  watched,
  editing,
  onEdit,
  onCancelEdit,
  onSaveMsrp,
  onHistory,
  onWatch,
}: {
  deal: Deal;
  hot: boolean;
  changed: boolean;
  watched: boolean;
  editing: boolean;
  onEdit: () => void;
  onCancelEdit: () => void;
  onSaveMsrp: (dollars: number) => Promise<void>;
  onHistory: () => void;
  onWatch: () => Promise<void>;
}) {
  const [saving, setSaving] = useState(false);
  const stock = describeStock(deal.is_on_stock, deal.available_quantity);
  const sellout = describeSellout(deal.velocity, deal.is_on_stock);
  const velocity = describeVelocity(deal.velocity);
  const today = describeNewToday(deal);
  const isLowest = deal.is_all_time_low && deal.is_on_stock;

  return (
    <Row
      data-out={!deal.is_on_stock || undefined}
      data-hot={(hot && deal.is_on_stock) || undefined}
      data-changed={changed || undefined}
    >
      <Cell>
        <ProductCell
          name={deal.name}
          href={deal.product_url}
          sku={deal.sku}
          image={deal.image_url}
          details={[
            deal.mount_system,
            shortCategory(deal.category),
            deal.lowest_seen_cents ? `Low ${formatMoney(deal.lowest_seen_cents / 100)}` : "",
          ]}
        >
          {(deal.promo_message || isLowest || today?.warning) && (
            <div className="tag-row">
              {today?.warning && (
                <Tag tone="warn" icon="warning">
                  {today.warning}
                </Tag>
              )}
              {isLowest && (
                <Tag tone="info" icon="lowest" title="The lowest price seen for this item">
                  All-time low
                </Tag>
              )}
              {deal.promo_message && <Tag icon="sale">{deal.promo_message}</Tag>}
            </div>
          )}
        </ProductCell>
      </Cell>
      <Cell label="Stock">
        <Tag tone={stock.tone}>{stock.text}</Tag>
        {sellout && (
          <p className="small" data-tone={sellout.tone}>
            {sellout.text}
          </p>
        )}
        {velocity && <p className="faint small">{velocity}</p>}
      </Cell>
      <Cell label="Refurb price" className="figures">
        <strong className="price">{formatMoney(deal.effective_price_dollars)}</strong>
        {deal.is_extra_refurb_sale && (
          <p className="faint small">
            <s>{formatMoney(deal.refurb_reg_dollars)}</s>,{" "}
            {formatPercent(deal.discount_pct_vs_refurb_reg)} less
          </p>
        )}
      </Cell>
      <Cell label="Price new" className="figures">
        <MsrpCell
          deal={deal}
          editing={editing}
          onEdit={onEdit}
          onCancel={onCancelEdit}
          onSave={onSaveMsrp}
        />
        {today && (
          <p className="faint small">
            <a href={today.url} target="_blank" rel="noopener">
              {today.price}
            </a>
            {today.note}
          </p>
        )}
      </Cell>
      <Cell label="Off" className="figures">
        {deal.discount_pct_vs_msrp === null ? (
          <span className="faint">Unknown</span>
        ) : (
          <>
            <span className="off" data-hot={hot || undefined}>
              {formatPercent(deal.discount_pct_vs_msrp)}
            </span>
            <p className="faint small">Save {formatMoney(deal.savings_vs_msrp_dollars)}</p>
          </>
        )}
      </Cell>
      <Cell className="row-actions">
        <IconButton
          label={`Price and stock history of ${deal.name}`}
          icon="history"
          onClick={onHistory}
        />
        {watched ? (
          <IconButton
            label={`${deal.name} is on your watchlist. Open it`}
            icon="watch"
            className="is-on"
            onClick={() => goTo("watchlist")}
          />
        ) : (
          <IconButton
            label={`Watch ${deal.name}`}
            icon="watch"
            busy={saving}
            onClick={() => {
              setSaving(true);
              void onWatch().finally(() => setSaving(false));
            }}
          />
        )}
        <LinkButton
          compact
          href={deal.product_url}
          target="_blank"
          rel="noopener"
          aria-label={`Buy ${deal.name}`}
        >
          Buy
          <Icon name="open" size={14} />
        </LinkButton>
      </Cell>
    </Row>
  );
}

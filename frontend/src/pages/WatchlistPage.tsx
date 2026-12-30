import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, messageOf } from "../api/client";
import type { CatalogItem, WatchlistItem } from "../api/types";
import { EmptyState, LoadError, PageHeader, Tag } from "../components/bits";
import { Button, IconButton } from "../components/Button";
import { SearchField, SelectField } from "../components/fields";
import { HistoryDialog } from "../components/HistoryDialog";
import { ProductCell } from "../components/ProductCell";
import { RestockTimes } from "../components/RestockGrid";
import { RuleList } from "../components/RuleList";
import { ScannerControls } from "../components/Shell";
import { WatchDialog } from "../components/WatchDialog";
import {
  filterCatalog,
  productUrl,
  shortCategory,
  type CatalogFilters,
  type CatalogStock,
} from "../lib/catalog";
import { formatMoney, formatNumber, formatPercent, plural } from "../lib/format";
import { describeStock } from "../lib/stock";
import { describeRules } from "../lib/watchlist";
import { useSearchShortcut } from "../state/hooks";
import { useToasts } from "../state/toasts";
import { useTracker } from "../state/tracker";
import { ActionsColumn, Cell, Column, Row, Table } from "../components/Table";

export function WatchlistPage() {
  const { watchlist, unwatch, refreshWatchlist } = useTracker();
  const { notify, notifyError } = useToasts();
  const [dialog, setDialog] = useState<"add" | WatchlistItem | null>(null);
  const [historySku, setHistorySku] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const addButton = useRef<HTMLButtonElement>(null);

  const load = useCallback(
    () =>
      refreshWatchlist().then(
        () => setError(null),
        (reason: unknown) => setError(messageOf(reason)),
      ),
    [refreshWatchlist],
  );
  useEffect(() => void load(), [load]);

  const remove = async (item: WatchlistItem) => {
    try {
      await unwatch(item.sku);
      notify(`Stopped watching ${item.label}.`);
      addButton.current?.focus(); // The row is gone, and the button that had the focus with it.
    } catch (reason) {
      notifyError(reason);
    }
  };

  return (
    <>
      <PageHeader
        title="Watchlist"
        detail="Checked every time, even while Nikon hides them as out of stock"
      >
        <ScannerControls />
      </PageHeader>

      <section className="stack" aria-labelledby="watching">
        <div className="results-bar">
          <h2 id="watching">Watching</h2>
          <span className="spacer" />
          <Button ref={addButton} icon="add" onClick={() => setDialog("add")}>
            Watch an item
          </Button>
        </div>
        {!watchlist && error ? (
          <LoadError message={error} onRetry={() => void load()} />
        ) : !watchlist ? (
          <p className="soft">Loading your watchlist</p>
        ) : watchlist.items.length === 0 ? (
          <EmptyState title="You aren’t watching anything">
            Pick something from the catalog below, or paste a Nikon page address.
          </EmptyState>
        ) : (
          <Table
            fits="medium"
            head={
              <>
                <Column>Item</Column>
                <Column>Stock</Column>
                <Column>Refurb price</Column>
                <Column>Price new</Column>
                <Column>Alerts</Column>
                <ActionsColumn />
              </>
            }
          >
            {watchlist.items.map((item) => (
              <WatchRow
                key={item.sku}
                item={item}
                onEdit={() => setDialog(item)}
                onHistory={() => setHistorySku(item.sku)}
                onRemove={() => remove(item)}
              />
            ))}
          </Table>
        )}
      </section>

      <RuleList />

      <section className="stack" aria-labelledby="restocks">
        <div>
          <h2 id="restocks">When items come back</h2>
          <p className="soft small">Restocks the tracker has seen, in your time zone</p>
        </div>
        <RestockTimes />
      </section>

      {watchlist && (
        <Catalog
          items={watchlist.presets}
          categories={watchlist.preset_categories}
          onEdit={(sku) =>
            setDialog(watchlist.items.find((item) => item.sku.toUpperCase() === sku) ?? null)
          }
        />
      )}

      {dialog && (
        <WatchDialog {...(dialog !== "add" && { item: dialog })} onClose={() => setDialog(null)} />
      )}
      {historySku && <HistoryDialog sku={historySku} onClose={() => setHistorySku(null)} />}
    </>
  );
}

function WatchRow({
  item,
  onEdit,
  onHistory,
  onRemove,
}: {
  item: WatchlistItem;
  onEdit: () => void;
  onHistory: () => void;
  onRemove: () => Promise<void>;
}) {
  const [removing, setRemoving] = useState(false);
  const live = item.live_variant;
  const stock = live && describeStock(live.is_on_stock, live.available_quantity);
  return (
    <Row>
      <Cell>
        <ProductCell
          name={item.label}
          href={live?.product_url || productUrl(item.slug, item.product_key)}
          sku={item.sku}
        />
      </Cell>
      <Cell label="Stock">
        {stock ? (
          <Tag tone={stock.tone}>{stock.text}</Tag>
        ) : (
          <span className="faint">Not checked yet</span>
        )}
      </Cell>
      <Cell label="Refurb price" className="figures">
        <strong className="price">{formatMoney(live?.effective_price_dollars)}</strong>
      </Cell>
      <Cell label="Price new" className="figures">
        {formatMoney(live?.msrp_dollars)}
        {live?.discount_pct_vs_msrp != null && (
          <p className="faint small">{formatPercent(live.discount_pct_vs_msrp)} off</p>
        )}
      </Cell>
      <Cell label="Alerts">
        <ul className="rules">
          {describeRules(item).map((rule) => (
            <li key={rule}>{rule}</li>
          ))}
        </ul>
      </Cell>
      <Cell className="row-actions">
        <IconButton
          label={`Price and stock history of ${item.label}`}
          icon="history"
          onClick={onHistory}
        />
        <IconButton label={`Edit the alert rules for ${item.label}`} icon="edit" onClick={onEdit} />
        <IconButton
          label={`Stop watching ${item.label}`}
          icon="remove"
          busy={removing}
          onClick={() => {
            setRemoving(true);
            void onRemove().finally(() => setRemoving(false));
          }}
        />
      </Cell>
    </Row>
  );
}

const NO_FILTERS: CatalogFilters = { q: "", category: "ALL", stock: "ALL" };

function Catalog({
  items,
  categories,
  onEdit,
}: {
  items: CatalogItem[];
  categories: string[];
  onEdit: (sku: string) => void;
}) {
  const { status, watchedSkus, watch, refresh } = useTracker();
  const { notify, notifyError } = useToasts();
  const [filters, setFilters] = useState(NO_FILTERS);
  const [probing, setProbing] = useState(false);
  const [loading, setLoading] = useState(false);
  const search = useRef<HTMLInputElement>(null);
  useSearchShortcut(search);

  const threshold = status?.global_discount_threshold_pct ?? 50;
  const shown = useMemo(
    () => filterCatalog(items, filters, threshold),
    [items, filters, threshold],
  );
  const change = (part: Partial<CatalogFilters>) => setFilters((old) => ({ ...old, ...part }));

  const probe = async () => {
    setProbing(true);
    try {
      const result = await api.probeSitemap();
      notify(`Found ${plural(result.discovered_count, "refurbished item")} on Nikon’s site.`);
      await refresh();
    } catch (reason) {
      notifyError(reason);
    } finally {
      setProbing(false);
    }
  };

  const load = async () => {
    setLoading(true);
    try {
      const result = await api.loadCatalog();
      notify(`Added ${plural(result.seeded_count, "item")} to Deals.`);
      await refresh();
    } catch (reason) {
      notifyError(reason);
    } finally {
      setLoading(false);
    }
  };

  const add = async (item: CatalogItem) => {
    try {
      await watch({
        sku: item.sku,
        slug: item.slug,
        product_key: item.product_key,
        label: item.label,
        max_price_dollars: null,
        min_discount_pct_msrp: 50,
        notify_on_restock: true,
        notify_on_price_drop: true,
        auto_open_browser: false,
      });
      notify(`Watching ${item.label}.`);
    } catch (reason) {
      notifyError(reason);
    }
  };

  return (
    <section className="stack" aria-labelledby="catalog">
      <div className="results-bar">
        <div>
          <h2 id="catalog">Catalog</h2>
          <p className="soft small">
            Every refurbished item we know of, including the pages Nikon hides when they sell out
          </p>
        </div>
        <span className="spacer" />
        <Button icon="load" compact busy={loading} onClick={() => void load()}>
          Add all to Deals
        </Button>
        <Button
          icon="radar"
          compact
          busy={probing}
          title="Takes 10 to 15 seconds"
          onClick={() => void probe()}
        >
          {probing ? "Searching Nikon’s site" : "Find new pages"}
        </Button>
      </div>
      <div className="filter-row">
        <SearchField
          ref={search}
          label="Search the catalog"
          placeholder="Search a model, lens or SKU"
          value={filters.q}
          onChange={(event) => change({ q: event.target.value })}
          onKeyDown={(event) => {
            if (event.key !== "Escape") return;
            change({ q: "" });
            event.currentTarget.blur();
          }}
        />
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
          label="Stock"
          value={filters.stock}
          onChange={(event) => change({ stock: event.target.value as CatalogStock })}
        >
          <option value="ALL">Any stock</option>
          <option value="OOS">Out of stock</option>
          <option value="INSTOCK">In stock</option>
          <option value="HOT">{formatPercent(threshold)} off or more</option>
        </SelectField>
      </div>
      <p className="soft" role="status">
        {formatNumber(shown.length)} of {plural(items.length, "item")}
      </p>
      {shown.length === 0 ? (
        <EmptyState title="Nothing matches">Try a shorter search, or another category.</EmptyState>
      ) : (
        <Table
          fits="medium"
          scroll
          head={
            <>
              <Column>Item</Column>
              <Column>Stock</Column>
              <Column>Refurb price</Column>
              <Column>Price new</Column>
              <Column>Off</Column>
              <ActionsColumn />
            </>
          }
        >
          {shown.map((item) => (
            <CatalogRow
              key={item.sku}
              item={item}
              hot={(item.discount_pct_vs_msrp ?? -1) >= threshold}
              watched={watchedSkus.has(item.sku.toUpperCase())}
              onEdit={() => onEdit(item.sku.toUpperCase())}
              onAdd={() => add(item)}
            />
          ))}
        </Table>
      )}
    </section>
  );
}

function CatalogRow({
  item,
  hot,
  watched,
  onEdit,
  onAdd,
}: {
  item: CatalogItem;
  hot: boolean;
  watched: boolean;
  onEdit: () => void;
  onAdd: () => Promise<void>;
}) {
  const [adding, setAdding] = useState(false);
  const stock = describeStock(item.is_on_stock, item.qty);
  return (
    <Row>
      <Cell>
        <ProductCell
          name={item.label}
          href={productUrl(item.slug, item.product_key)}
          sku={item.sku}
          details={[item.mount_system, shortCategory(item.category)]}
        />
      </Cell>
      <Cell label="Stock">
        <Tag tone={stock.tone}>{stock.text}</Tag>
      </Cell>
      <Cell label="Refurb price" className="figures">
        {formatMoney(item.refurb_dollars)}
      </Cell>
      <Cell label="Price new" className="figures">
        {formatMoney(item.msrp_dollars)}
      </Cell>
      <Cell label="Off" className="figures">
        {item.discount_pct_vs_msrp === null ? (
          <span className="faint">Unknown</span>
        ) : (
          <span className="off" data-hot={hot || undefined}>
            {formatPercent(item.discount_pct_vs_msrp)}
          </span>
        )}
      </Cell>
      <Cell className="row-actions">
        {/* One button that changes, so it keeps the focus once the item is watched. */}
        <Button
          look={watched ? "quiet" : "plain"}
          icon={watched ? "done" : "watch"}
          compact
          busy={adding}
          title={watched ? "Edit its alert rules" : undefined}
          aria-label={watched ? `Watching ${item.label}. Edit its rules` : `Watch ${item.label}`}
          onClick={() => {
            if (watched) {
              onEdit();
              return;
            }
            setAdding(true);
            void onAdd().finally(() => setAdding(false));
          }}
        >
          {watched ? "Watching" : "Watch"}
        </Button>
      </Cell>
    </Row>
  );
}

import { useEffect, useState } from "react";
import { api, messageOf } from "../api/client";
import type { DailyPoint, HistoryPoint, HistoryResponse } from "../api/types";
import { formatDateTime, formatDay, formatMoney, formatPercent, plural } from "../lib/format";
import { describeSellout, describeStock, describeVelocity } from "../lib/stock";
import { EmptyState, LoadError, Tag } from "./bits";
import { Dialog } from "./Dialog";
import { Segments } from "./fields";
import { HistoryChart } from "./HistoryChart";
import { Cell, Column, Row, Table } from "./Table";

type View = "daily" | "checks";

export function HistoryDialog({ sku, onClose }: { sku: string; onClose: () => void }) {
  const [history, setHistory] = useState<HistoryResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [view, setView] = useState<View>("daily");

  useEffect(() => {
    let current = true;
    api.history(sku).then(
      (response) => {
        if (!current) return;
        setHistory(response);
        setError(null);
      },
      (reason: unknown) => {
        if (current) setError(messageOf(reason));
      },
    );
    return () => {
      current = false;
    };
  }, [sku, attempt]);

  const item = history?.variant;
  return (
    <Dialog
      wide
      title={item?.name ?? sku}
      detail={
        <p className="soft small">
          Price and stock history of <code>{sku}</code>
        </p>
      }
      onClose={onClose}
    >
      {error && <LoadError message={error} onRetry={() => setAttempt((count) => count + 1)} />}
      {!error && !history && <p className="soft">Loading the history</p>}
      {history && !error && (
        <>
          <Facts history={history} />
          {history.daily_history.length === 0 ? (
            <EmptyState title="No history yet">
              Each check that sees this item adds to it.
            </EmptyState>
          ) : (
            <>
              <HistoryChart
                days={history.daily_history}
                target={item?.msrp_dollars ? item.msrp_dollars / 2 : null}
              />
              <div className="results-bar">
                <Segments
                  label="Show"
                  value={view}
                  onChange={setView}
                  options={[
                    { value: "daily", label: "By day" },
                    { value: "checks", label: "Every change" },
                  ]}
                />
                <span className="faint small">
                  {view === "daily"
                    ? `${plural(history.daily_history.length, "day")}, in UTC`
                    : plural(history.history.length, "entry", "entries")}
                </span>
              </div>
              {view === "daily" ? (
                <DailyTable days={history.daily_history} />
              ) : (
                <ChecksTable points={history.history} />
              )}
            </>
          )}
        </>
      )}
    </Dialog>
  );
}

function Facts({ history }: { history: HistoryResponse }) {
  const { variant: item, velocity } = history;
  if (!item) return null;
  const stock = describeStock(item.is_on_stock, item.available_quantity);
  const lowest = item.lowest_seen_cents
    ? item.lowest_seen_cents / 100
    : item.effective_price_dollars;
  const facts: [string, string][] = [
    ["Refurb price", formatMoney(item.effective_price_dollars)],
    [
      "Price new",
      item.discount_pct_vs_msrp === null
        ? formatMoney(item.msrp_dollars)
        : `${formatMoney(item.msrp_dollars)} (${formatPercent(item.discount_pct_vs_msrp)} off)`,
    ],
    ["Lowest seen", formatMoney(lowest)],
    ["Last 24 hours", describeVelocity(velocity) ?? "No sales"],
    ["Outlook", describeSellout(velocity, item.is_on_stock)?.text ?? stock.text],
  ];
  return (
    <dl className="facts">
      {facts.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function DailyTable({ days }: { days: DailyPoint[] }) {
  return (
    <Table
      fits="narrow"
      head={
        <>
          <Column>Day</Column>
          <Column>Refurb price</Column>
          <Column>Price new</Column>
          <Column>Stock</Column>
          <Column>Movement</Column>
        </>
      }
    >
      {days.toReversed().map((day) => (
        <Row key={day.date}>
          <Cell>
            <strong>{formatDay(day.date)}</strong>
          </Cell>
          <Cell label="Refurb price" className="figures">
            {formatMoney(day.effective_price_dollars)}
            {day.low_price_dollars !== day.high_price_dollars && (
              <p className="faint small">
                {formatMoney(day.low_price_dollars)} to {formatMoney(day.high_price_dollars)}
              </p>
            )}
          </Cell>
          <Cell label="Price new" className="figures">
            {formatMoney(day.msrp_dollars)}
          </Cell>
          <Cell label="Stock" className="figures">
            {day.open_quantity === day.close_quantity
              ? day.close_quantity
              : `${day.open_quantity} to ${day.close_quantity}`}
            {day.high_quantity !== day.low_quantity && (
              <p className="faint small">
                Between {day.low_quantity} and {day.high_quantity}
              </p>
            )}
          </Cell>
          <Cell label="Movement">
            <Movement day={day} />
          </Cell>
        </Row>
      ))}
    </Table>
  );
}

function Movement({ day }: { day: DailyPoint }) {
  if (day.units_sold_est === 0 && day.units_restocked === 0) {
    return <span className="faint">None</span>;
  }
  return (
    <span className="tag-row">
      {day.units_sold_est > 0 && <Tag>{day.units_sold_est} sold</Tag>}
      {day.units_restocked > 0 && <Tag tone="ok">{day.units_restocked} restocked</Tag>}
    </span>
  );
}

function ChecksTable({ points }: { points: HistoryPoint[] }) {
  return (
    <Table
      fits="narrow"
      head={
        <>
          <Column>Recorded</Column>
          <Column>Refurb price</Column>
          <Column>Usual refurb price</Column>
          <Column>Price new</Column>
          <Column>Stock</Column>
        </>
      }
    >
      {points.toReversed().map((point) => {
        const stock = describeStock(point.is_on_stock, point.available_quantity);
        return (
          <Row key={point.recorded_at}>
            <Cell className="figures">{formatDateTime(point.recorded_at)}</Cell>
            <Cell label="Refurb price" className="figures">
              {formatMoney(point.effective_price_dollars)}
            </Cell>
            <Cell label="Usual refurb price" className="figures">
              {formatMoney(point.refurb_reg_dollars)}
            </Cell>
            <Cell label="Price new" className="figures">
              {formatMoney(point.msrp_dollars)}
            </Cell>
            <Cell label="Stock">
              <Tag tone={stock.tone}>{stock.text}</Tag>
            </Cell>
          </Row>
        );
      })}
    </Table>
  );
}

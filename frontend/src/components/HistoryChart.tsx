import { useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import type { DailyPoint } from "../api/types";
import {
  barPath,
  clearestSpot,
  dayPositions,
  labelledDays,
  linearScale,
  nearestIndex,
  roundTicks,
} from "../lib/chart";
import { formatDay, formatMoney, formatNumber } from "../lib/format";

const HEIGHT = 300;
const RIGHT = 18;
const PRICE = { top: 34, bottom: 156 };
const STOCK = { top: 206, bottom: 272 };

/**
 * Price above and stock below, on one row of days. They have different units, so each gets its own
 * plot instead of sharing two axes. The table under the chart holds every value.
 */
export function HistoryChart({ days, target }: { days: DailyPoint[]; target: number | null }) {
  const frame = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(720);
  const [active, setActive] = useState<number | null>(null);

  useLayoutEffect(() => {
    const element = frame.current;
    if (!element) return;
    const measure = () => setWidth(Math.max(280, element.clientWidth || 720));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const prices = days.map((day) => day.effective_price_dollars);
  const priceTicks = roundTicks(
    Math.min(...prices, target ?? Infinity),
    Math.max(...prices, target ?? -Infinity),
  );
  const mostStock = Math.max(1, ...days.map((day) => day.close_quantity));
  // Room for the longest number on either scale, and the dollar sign.
  const scaleText = [...priceTicks, mostStock].map((value) => formatNumber(value).length);
  const left = 24 + Math.max(4, ...scaleText) * 7;
  const right = width - RIGHT;
  const xs = dayPositions(days.length, left + 16, right - 16);
  const priceY = linearScale(
    [priceTicks[0] ?? 0, priceTicks.at(-1) ?? 1],
    [PRICE.bottom, PRICE.top],
  );
  const stockY = linearScale([0, mostStock], [STOCK.bottom, STOCK.top]);
  const barWidth = Math.max(3, Math.min(24, ((right - left) / days.length) * 0.6));
  const labels = labelledDays(days.length, Math.floor((right - left) / 64));

  const line = days
    .map((_, i) => `${i === 0 ? "M" : "L"}${xs[i]} ${priceY(prices[i] ?? 0)}`)
    .join("");

  const pick = (event: PointerEvent<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    setActive(nearestIndex(xs, event.clientX - box.left));
  };
  const step = (event: KeyboardEvent) => {
    const last = days.length - 1;
    const before = Math.max(0, (active ?? last + 1) - 1);
    const after = Math.min(last, (active ?? last - 1) + 1);
    const moves: Record<string, number> = {
      ArrowLeft: before,
      ArrowDown: before,
      ArrowRight: after,
      ArrowUp: after,
      Home: 0,
      End: last,
    };
    const next = moves[event.key];
    if (next === undefined) return;
    event.preventDefault();
    setActive(next);
  };

  const note = clearestSpot(prices, target ?? 0);
  const day = active === null ? undefined : days[active];
  const first = days[0];
  const latest = days.at(-1);
  if (!first || !latest) return null;

  return (
    <div className="chart" ref={frame}>
      <svg
        width={width}
        height={HEIGHT}
        viewBox={`0 0 ${width} ${HEIGHT}`}
        role="slider"
        tabIndex={0}
        aria-label={`Price and stock by day, ${formatDay(first.date)} to ${formatDay(latest.date)}`}
        aria-valuemin={1}
        aria-valuemax={days.length}
        aria-valuenow={(active ?? days.length - 1) + 1}
        aria-valuetext={describeDay(day ?? latest)}
        onPointerMove={pick}
        onPointerDown={pick}
        onPointerLeave={(event) => {
          if (event.pointerType === "mouse") setActive(null);
        }}
        onKeyDown={step}
        onBlur={() => setActive(null)}
      >
        <text className="chart-title" x={0} y={14}>
          Refurb price
        </text>
        {priceTicks.map((tick) => (
          <g key={tick}>
            <line className="chart-grid" x1={left} x2={right} y1={priceY(tick)} y2={priceY(tick)} />
            <text className="chart-tick" x={left - 8} y={priceY(tick) + 4} textAnchor="end">
              ${formatNumber(tick)}
            </text>
          </g>
        ))}
        {target !== null && (
          <g>
            <line
              className="chart-target"
              x1={left}
              x2={right}
              y1={priceY(target)}
              y2={priceY(target)}
            />
            <text
              className="chart-note"
              x={note.side === "left" ? left + 4 : right}
              y={priceY(target) + (note.above ? -6 : 15)}
              textAnchor={note.side === "left" ? "start" : "end"}
            >
              Half of new, {formatMoney(target)}
            </text>
          </g>
        )}

        <text className="chart-title" x={0} y={STOCK.top - 18}>
          In stock at the end of the day
        </text>
        <line className="chart-axis" x1={left} x2={right} y1={STOCK.bottom} y2={STOCK.bottom} />
        <text className="chart-tick" x={left - 8} y={STOCK.top + 4} textAnchor="end">
          {formatNumber(mostStock)}
        </text>
        <text className="chart-tick" x={left - 8} y={STOCK.bottom + 4} textAnchor="end">
          0
        </text>
        {days.map((each, index) => {
          const x = xs[index] ?? 0;
          return (
            <g key={each.date} data-dim={(active !== null && active !== index) || undefined}>
              {each.close_quantity > 0 && (
                <path
                  className="chart-bar"
                  d={barPath(x, barWidth, stockY(each.close_quantity), STOCK.bottom)}
                />
              )}
              {labels.has(index) && (
                <text className="chart-tick" x={x} y={HEIGHT - 8} textAnchor="middle">
                  {formatDay(each.date)}
                </text>
              )}
            </g>
          );
        })}

        {active !== null && (
          <line
            className="chart-cursor"
            x1={xs[active]}
            x2={xs[active]}
            y1={24}
            y2={STOCK.bottom}
          />
        )}
        <path className="chart-line" d={line} />
        {days.map((each, index) =>
          index === active || days.length === 1 || index === days.length - 1 ? (
            <circle
              key={each.date}
              className="chart-dot"
              cx={xs[index]}
              cy={priceY(prices[index] ?? 0)}
              r={5}
            />
          ) : null,
        )}
      </svg>
      <div className="chart-readout">
        {day ? <Readout day={day} /> : <span className="faint">Pick a day to read it.</span>}
      </div>
    </div>
  );
}

function describeMovement(day: DailyPoint): string {
  return `${formatNumber(day.units_sold_est)} sold, ${formatNumber(day.units_restocked)} restocked`;
}

/** What a screen reader says for a day, since the readout is only seen. */
function describeDay(day: DailyPoint): string {
  return (
    `${formatDay(day.date)}: ${formatMoney(day.effective_price_dollars)}, ` +
    `${formatNumber(day.close_quantity)} in stock, ${describeMovement(day)}`
  );
}

function Readout({ day }: { day: DailyPoint }) {
  return (
    <>
      <strong>{formatDay(day.date)}</strong>
      <span className="chart-key" data-series="price">
        <strong>{formatMoney(day.effective_price_dollars)}</strong>
      </span>
      <span className="chart-key" data-series="stock">
        <strong>{formatNumber(day.close_quantity)}</strong> in stock
      </span>
      <span>{describeMovement(day)}</span>
    </>
  );
}

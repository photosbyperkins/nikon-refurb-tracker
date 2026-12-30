import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it } from "vitest";
import type { DailyPoint } from "../api/types";
import { HistoryChart } from "./HistoryChart";

function point(
  date: string,
  price: number,
  stock: number,
  sold: number,
  restocked: number,
): DailyPoint {
  const open = stock + sold - restocked;
  return {
    date,
    effective_price_dollars: price,
    low_price_dollars: price,
    high_price_dollars: price,
    refurb_reg_dollars: 2100,
    msrp_dollars: 4000,
    is_on_stock: stock > 0,
    open_quantity: open,
    close_quantity: stock,
    available_quantity: stock,
    high_quantity: Math.max(open, stock),
    low_quantity: Math.min(open, stock),
    net_quantity_change: stock - open,
    units_sold_est: sold,
    units_restocked: restocked,
    snapshots_count: 2,
    recorded_at: date + "T21:00:00Z",
  };
}
const first = point("2026-12-27", 1950, 5, 1, 0);
const days = [first, point("2026-12-28", 1820, 7, 0, 2), point("2026-12-29", 1720, 0, 7, 0)];

it("reads dates, prices, stock and movement with arrows, Home and End", async () => {
  const user = userEvent.setup({ delay: null });
  render(<HistoryChart days={days} target={2000} />);
  const chart = screen.getByRole("slider", { name: "Price and stock by day, Dec 27 to Dec 29" });
  expect(chart.getAttribute("aria-valuetext")).toBe(
    "Dec 29: $1,720.00, 0 in stock, 7 sold, 0 restocked",
  );
  expect(screen.getByText("Half of new, $2,000.00")).toBeTruthy();
  expect(screen.getByText("Pick a day to read it.")).toBeTruthy();
  await user.tab();
  expect(document.activeElement).toBe(chart);
  function read(day: string, price: string, stock: string, movement: string) {
    expect(screen.getAllByText(day)).toHaveLength(2);
    expect(screen.getByText(price)).toBeTruthy();
    expect(screen.getByText((_, node) => node?.textContent === stock + " in stock")).toBeTruthy();
    expect(screen.getByText(movement)).toBeTruthy();
    // A screen reader hears the whole day, even the parts that didn't change.
    expect(chart.getAttribute("aria-valuetext")).toBe(
      `${day}: ${price}, ${stock} in stock, ${movement}`,
    );
  }
  await user.keyboard("{ArrowLeft}");
  read("Dec 29", "$1,720.00", "0", "7 sold, 0 restocked");
  await user.keyboard("{ArrowLeft}");
  read("Dec 28", "$1,820.00", "7", "0 sold, 2 restocked");
  await user.keyboard("{Home}");
  read("Dec 27", "$1,950.00", "5", "1 sold, 0 restocked");
  await user.keyboard("{ArrowLeft}");
  read("Dec 27", "$1,950.00", "5", "1 sold, 0 restocked");
  await user.keyboard("{ArrowRight}");
  read("Dec 28", "$1,820.00", "7", "0 sold, 2 restocked");
  await user.keyboard("{End}");
  read("Dec 29", "$1,720.00", "0", "7 sold, 0 restocked");
  await user.keyboard("{ArrowRight}");
  read("Dec 29", "$1,720.00", "0", "7 sold, 0 restocked");
  await user.tab();
  expect(screen.getByText("Pick a day to read it.")).toBeTruthy();
  expect(screen.queryByText("$1,720.00")).toBeNull();
});

it("keeps both arrows on the only day", async () => {
  const user = userEvent.setup({ delay: null });
  render(<HistoryChart days={[first]} target={1950} />);
  const chart = screen.getByRole("slider", { name: /Dec 27 to Dec 27/ });
  expect(chart.getAttribute("aria-valuetext")).toContain("5 in stock");
  await user.tab();
  for (const key of ["{ArrowRight}", "{ArrowRight}", "{ArrowLeft}"]) {
    await user.keyboard(key);
    expect(screen.getByText("$1,950.00")).toBeTruthy();
    expect(screen.getByText("1 sold, 0 restocked")).toBeTruthy();
  }
});

it("still offers daily readings when there is no target", async () => {
  const user = userEvent.setup({ delay: null });
  render(<HistoryChart days={days} target={null} />);
  expect(screen.queryByText(/Half of new/)).toBeNull();
  await user.tab();
  await user.keyboard("{Home}");
  expect(screen.getByText("$1,950.00")).toBeTruthy();
});

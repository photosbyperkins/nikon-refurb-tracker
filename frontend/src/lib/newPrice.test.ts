import { expect, it } from "vitest";
import { deal } from "../test/fakeServer";
import { describeNewToday } from "./newPrice";

const today = (dollars: number, savings: number | null, overrides = {}) =>
  describeNewToday(
    deal({ new_retail_dollars: dollars, savings_vs_new_dollars: savings, ...overrides }),
  );

it("shows a new price only when it is known and differs from the MSRP", () => {
  expect(today(4000, 2200)).toBeNull();
  expect(today(3500, null)).toBeNull();
  expect(today(3500, 1700)).toEqual({
    price: "$3,500.00 today",
    note: "",
    url: "https://www.nikonusa.com/p/z-8/1695/overview",
    warning: null,
  });
});

it("warns when a new one costs no more, and says when it is on back order", () => {
  expect(today(1700, -100)?.warning).toBe("New costs $100.00 less");
  expect(today(1800, 0)?.warning).toBe("New costs the same");
  expect(today(1700, -100, { new_availability: "backorder" })?.note).toBe(", on back order");
  expect(today(1800, 0, { msrp_dollars: 1800 })?.warning).toBe("New costs the same");
});

import { describe, expect, it } from "vitest";
import type { Velocity } from "../api/types";
import { describeSellout, describeStock, describeVelocity } from "./stock";

function makeVelocity(overrides: Partial<Velocity> = {}): Velocity {
  return {
    units_sold_24h: 0,
    units_restocked_24h: 0,
    units_sold_7d: 0,
    net_change_24h: 0,
    burn_rate_per_hour: 0,
    burn_rate_per_day: 0,
    estimated_hours_left: null,
    sellout_today_likely: false,
    sellout_risk: "low",
    sellout_forecast: "🔥 Ignore me",
    ...overrides,
  };
}

describe("describeStock", () => {
  it("describes out of stock, low stock, normal stock, and unknown quantity", () => {
    expect(describeStock(false, 0)).toEqual({ text: "Out of stock", tone: "neutral" });
    expect(describeStock(false, 10)).toEqual({ text: "Out of stock", tone: "neutral" });

    expect(describeStock(true, 1)).toEqual({ text: "1 left", tone: "warn" });
    expect(describeStock(true, 2)).toEqual({ text: "2 left", tone: "warn" });
    expect(describeStock(true, 3)).toEqual({ text: "3 left", tone: "warn" });

    expect(describeStock(true, 4)).toEqual({ text: "4 in stock", tone: "ok" });
    expect(describeStock(true, 26)).toEqual({ text: "26 in stock", tone: "ok" });
    expect(describeStock(true, 1250)).toEqual({ text: "1,250 in stock", tone: "ok" });

    expect(describeStock(true, 0)).toEqual({ text: "In stock", tone: "ok" });
    expect(describeStock(true, -5)).toEqual({ text: "In stock", tone: "ok" });
    expect(describeStock(true, Number.NaN)).toEqual({ text: "In stock", tone: "ok" });
  });
});

describe("describeSellout", () => {
  it("returns null when out of stock, velocity missing, hours missing, or non-urgent risk", () => {
    expect(describeSellout(null, true)).toBeNull();
    expect(
      describeSellout(makeVelocity({ sellout_risk: "critical", estimated_hours_left: 2 }), false),
    ).toBeNull();
    expect(
      describeSellout(makeVelocity({ sellout_risk: "critical", estimated_hours_left: null }), true),
    ).toBeNull();
    expect(
      describeSellout(makeVelocity({ sellout_risk: "low", estimated_hours_left: 120 }), true),
    ).toBeNull();
    expect(
      describeSellout(
        makeVelocity({ sellout_risk: "low_stock", estimated_hours_left: null }),
        true,
      ),
    ).toBeNull();
    expect(
      describeSellout(
        makeVelocity({ sellout_risk: "out_of_stock", estimated_hours_left: 0 }),
        true,
      ),
    ).toBeNull();
  });

  it("formats critical, high, and moderate sellout risk without using sellout_forecast", () => {
    expect(
      describeSellout(
        makeVelocity({
          sellout_risk: "critical",
          estimated_hours_left: 0.5,
          sellout_forecast: "⚡ Sells out in < 1h",
        }),
        true,
      ),
    ).toEqual({ text: "Sells out in under 1h", tone: "bad" });

    expect(
      describeSellout(makeVelocity({ sellout_risk: "critical", estimated_hours_left: 4.2 }), true),
    ).toEqual({ text: "Sells out in about 4h", tone: "bad" });

    expect(
      describeSellout(makeVelocity({ sellout_risk: "high", estimated_hours_left: 18 }), true),
    ).toEqual({ text: "Sells out in about 18h", tone: "warn" });

    expect(
      describeSellout(makeVelocity({ sellout_risk: "moderate", estimated_hours_left: 26 }), true),
    ).toEqual({ text: "About 1 day left", tone: "info" });

    expect(
      describeSellout(makeVelocity({ sellout_risk: "moderate", estimated_hours_left: 48 }), true),
    ).toEqual({ text: "About 2 days left", tone: "info" });
  });
});

describe("describeVelocity", () => {
  it("returns null when velocity is null or both counts are zero", () => {
    expect(describeVelocity(null)).toBeNull();
    expect(describeVelocity(makeVelocity())).toBeNull();
  });

  it("formats sold, restocked, or both joined with a middle dot", () => {
    expect(describeVelocity(makeVelocity({ units_sold_24h: 5 }))).toBe("5 sold in 24h");
    expect(describeVelocity(makeVelocity({ units_restocked_24h: 3 }))).toBe("3 restocked");
    expect(describeVelocity(makeVelocity({ units_sold_24h: 5, units_restocked_24h: 3 }))).toBe(
      "5 sold in 24h · 3 restocked",
    );
  });
});

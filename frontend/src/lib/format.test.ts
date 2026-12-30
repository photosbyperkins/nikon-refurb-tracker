import { describe, expect, it } from "vitest";
import {
  formatDateTime,
  formatDay,
  formatMoney,
  formatNumber,
  formatPercent,
  formatRelativeTime,
  plural,
  secondsUntil,
} from "./format";

describe("formatMoney", () => {
  it("formats dollar amounts with commas and two decimals", () => {
    expect(formatMoney(1999.95)).toBe("$1,999.95");
    expect(formatMoney(1250)).toBe("$1,250.00");
    expect(formatMoney(0)).toBe("$0.00");
    expect(formatMoney(-0)).toBe("$0.00");
  });

  it("returns an em dash for missing or non-finite values", () => {
    expect(formatMoney(null)).toBe("—");
    expect(formatMoney(undefined)).toBe("—");
    expect(formatMoney(Number.NaN)).toBe("—");
    expect(formatMoney(Number.POSITIVE_INFINITY)).toBe("—");
  });
});

describe("formatPercent", () => {
  it("formats with at most one decimal place", () => {
    expect(formatPercent(53.2)).toBe("53.2%");
    expect(formatPercent(50)).toBe("50%");
    expect(formatPercent(50.0)).toBe("50%");
    expect(formatPercent(49.99)).toBe("50%");
    expect(formatPercent(53.24)).toBe("53.2%");
    expect(formatPercent(53.26)).toBe("53.3%");
    expect(formatPercent(0)).toBe("0%");
    expect(formatPercent(-0)).toBe("0%");
  });

  it("returns an em dash for missing or non-finite values", () => {
    expect(formatPercent(null)).toBe("—");
    expect(formatPercent(undefined)).toBe("—");
    expect(formatPercent(Number.NaN)).toBe("—");
  });
});

describe("formatNumber", () => {
  it("formats integers with thousands separators", () => {
    expect(formatNumber(0)).toBe("0");
    expect(formatNumber(42)).toBe("42");
    expect(formatNumber(1250)).toBe("1,250");
    expect(formatNumber(1_000_000)).toBe("1,000,000");
  });
});

describe("plural", () => {
  it("handles singular, plural, zero, and custom plural forms", () => {
    expect(plural(1, "alert")).toBe("1 alert");
    expect(plural(3, "alert")).toBe("3 alerts");
    expect(plural(0, "alert")).toBe("0 alerts");
    expect(plural(1, "lens", "lenses")).toBe("1 lens");
    expect(plural(2, "lens", "lenses")).toBe("2 lenses");
    expect(plural(0, "lens", "lenses")).toBe("0 lenses");
    expect(plural(1250, "item")).toBe("1,250 items");
  });
});

describe("formatRelativeTime", () => {
  const now = Date.parse("2026-12-29T20:41:00Z");

  it("returns Never when missing or invalid", () => {
    expect(formatRelativeTime(null, now)).toBe("Never");
    expect(formatRelativeTime(undefined, now)).toBe("Never");
    expect(formatRelativeTime("", now)).toBe("Never");
    expect(formatRelativeTime("not-a-date", now)).toBe("Never");
  });

  it("returns Just now for future times and under 5 seconds", () => {
    expect(formatRelativeTime("2026-12-29T20:42:00Z", now)).toBe("Just now");
    expect(formatRelativeTime("2026-12-29T20:41:00Z", now)).toBe("Just now");
    expect(formatRelativeTime("2026-12-29T20:40:55.100Z", now)).toBe("Just now");
  });

  it("formats seconds, minutes, hours, and falls back to a date at 24h", () => {
    expect(formatRelativeTime("2026-12-29T20:40:55Z", now)).toBe("5s ago");
    expect(formatRelativeTime("2026-12-29T20:40:18Z", now)).toBe("42s ago");
    expect(formatRelativeTime("2026-12-29T20:40:01Z", now)).toBe("59s ago");
    expect(formatRelativeTime("2026-12-29T20:40:00Z", now)).toBe("1m ago");
    expect(formatRelativeTime("2026-12-29T20:36:00Z", now)).toBe("5m ago");
    expect(formatRelativeTime("2026-12-29T19:41:01Z", now)).toBe("59m ago");
    expect(formatRelativeTime("2026-12-29T19:41:00Z", now)).toBe("1h ago");
    expect(formatRelativeTime("2026-12-29T17:41:00Z", now)).toBe("3h ago");
    expect(formatRelativeTime("2026-12-28T20:41:01Z", now)).toBe("23h ago");
    expect(formatRelativeTime("2026-12-28T20:41:00Z", now)).toBe("Dec 28");
  });
});

describe("formatDateTime", () => {
  it("formats ISO timestamps in en-US viewer time zone", () => {
    expect(formatDateTime("2026-12-29T20:41:00Z")).toBe("Dec 29, 2026, 8:41 PM");
    expect(formatDateTime("2026-12-29T15:41:00-05:00")).toBe("Dec 29, 2026, 8:41 PM");
  });

  it("returns input unchanged when unparseable", () => {
    expect(formatDateTime("invalid")).toBe("invalid");
  });
});

describe("formatDay", () => {
  it("formats YYYY-MM-DD without shifting across time zones", () => {
    expect(formatDay("2026-12-29")).toBe("Dec 29");
    expect(formatDay("2026-01-01")).toBe("Jan 1");
    expect(formatDay("2028-02-29")).toBe("Feb 29");
    expect(formatDay(" 2026-07-04 ")).toBe("Jul 4");
  });

  it("returns input unchanged when not YYYY-MM-DD", () => {
    expect(formatDay("Dec 29")).toBe("Dec 29");
  });
});

describe("secondsUntil", () => {
  const now = Date.parse("2026-12-29T20:41:00Z");

  it("returns null when missing or invalid", () => {
    expect(secondsUntil(null, now)).toBeNull();
    expect(secondsUntil(undefined, now)).toBeNull();
    expect(secondsUntil("nope", now)).toBeNull();
  });

  it("returns whole seconds and clamps negative values to 0", () => {
    expect(secondsUntil("2026-12-29T20:41:45Z", now)).toBe(45);
    expect(secondsUntil("2026-12-29T20:41:01.600Z", now)).toBe(2);
    expect(secondsUntil("2026-12-29T20:41:00Z", now)).toBe(0);
    expect(secondsUntil("2026-12-29T20:40:00Z", now)).toBe(0);
  });
});

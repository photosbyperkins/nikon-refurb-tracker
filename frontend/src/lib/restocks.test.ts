import { expect, it } from "vitest";
import { restock } from "../test/fakeServer";
import { findPattern, hourName } from "./restocks";

// The tests run in UTC. December 29, 2026 is a Tuesday.
it("counts restocks by weekday and three-hour block, leaving out unknown times", () => {
  const { counts, timed } = findPattern([
    restock({ at: "2026-12-29T09:00:00Z" }),
    restock({ at: "2026-12-29T11:59:00Z" }),
    restock({ at: "2026-12-27T23:30:00Z" }),
    restock({ at: "2026-12-29T09:30:00Z", time_is_known: false }),
  ]);
  expect(timed).toBe(3);
  expect(counts[2]?.[3]).toBe(2);
  expect(counts[0]?.[7]).toBe(1);
  expect(counts.flat().reduce((sum, count) => sum + count)).toBe(3);
});

it("names the busiest day and time only once there are enough", () => {
  const tuesdays = Array.from({ length: 9 }, () => restock({ at: "2026-12-29T14:00:00Z" }));
  expect(findPattern(tuesdays).busiest).toBeNull();
  const enough = [...tuesdays, restock({ at: "2026-12-27T01:00:00Z" })];
  expect(findPattern(enough).busiest).toEqual({ weekday: 2, block: 4 });
});

it("finds how long half of them lasted", () => {
  const lasting = (...hours: (number | null)[]) =>
    findPattern(hours.map((hours_in_stock) => restock({ hours_in_stock }))).typicalHours;
  expect(lasting()).toBeNull();
  expect(lasting(null)).toBeNull();
  expect(lasting(30, null, 2, 5)).toBe(5);
  expect(lasting(4, 2)).toBe(3);
});

it("names hours the way people say them", () => {
  expect([0, 9, 12, 15, 24].map(hourName)).toEqual([
    "midnight",
    "9 AM",
    "noon",
    "3 PM",
    "midnight",
  ]);
});

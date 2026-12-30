import { expect, it } from "vitest";
import {
  barPath,
  clearestSpot,
  dayPositions,
  labelledDays,
  linearScale,
  nearestIndex,
  roundTicks,
} from "./chart";

it("maps prices to a reversed vertical axis, including both endpoints", () => {
  const y = linearScale([600, 1000], [150, 30]);
  expect([600, 700, 1000].map(y)).toEqual([150, 120, 30]);
});

it("centers a flat price series and gives it a readable tick range", () => {
  expect(linearScale([900, 900], [130, 30])(900)).toBe(80);
  expect(roundTicks(900, 900)).toEqual([800, 900, 1000]);
  expect(roundTicks(0, 0)).toEqual([-1, 0, 1]);
});

it("rounds ticks outward with a uniform step for the requested density", () => {
  expect(roundTicks(1099.99, 1749.95)).toEqual([1000, 1250, 1500, 1750]);
  expect(roundTicks(1099.99, 1749.95, 8)).toEqual([
    1000, 1100, 1200, 1300, 1400, 1500, 1600, 1700, 1800,
  ]);
});

it("spreads multiple days evenly and centers a single day", () => {
  expect(dayPositions(0, 20, 200)).toEqual([]);
  expect(dayPositions(1, 20, 200)).toEqual([110]);
  expect(dayPositions(4, 20, 200)).toEqual([20, 80, 140, 200]);
});

it("picks the nearest day including beyond either edge and on a tie", () => {
  const xs = [30, 70, 110];
  expect([-20, 51, 90, 91, 500].map((x) => nearestIndex(xs, x))).toEqual([0, 1, 1, 2, 2]);
  expect(nearestIndex([60], 120)).toBe(0);
});

it("labels every day when there is room", () => {
  expect(labelledDays(0, 4)).toEqual(new Set());
  expect(labelledDays(1, 4)).toEqual(new Set([0]));
  expect(labelledDays(4, 4)).toEqual(new Set([0, 1, 2, 3]));
});

it("keeps the last day without crowding its neighbor when the range is uneven", () => {
  for (const count of [5, 8, 10, 11, 31, 90, 365]) {
    for (const capacity of [1, 2, 3, 4, 7, 10]) {
      const labels = [...labelledDays(count, capacity)].sort((a, b) => a - b);
      expect(labels.at(-1)).toBe(count - 1);
      expect(labels.length).toBeLessThanOrEqual(capacity);
      const stride = Math.ceil(count / capacity);
      expect(labels.length).toBe(Math.ceil(count / stride));
      labels.slice(1).forEach((day, i) => expect(day - labels[i]!).toBeGreaterThanOrEqual(stride));
    }
  }
});

it("rounds only the top of a centered bar and limits the radius on short or thin bars", () => {
  expect(barPath(20, 12, 10, 30)).toBe("M14 30V14Q14 10 18 10H22Q26 10 26 14V30Z");
  expect(barPath(20, 12, 29, 30)).toBe("M14 30V30Q14 29 15 29H25Q26 29 26 30V30Z");
  expect(barPath(20, 4, 10, 30)).toBe("M18 30V12Q18 10 20 10H20Q22 10 22 12V30Z");
});

it("puts the label opposite the price at the end furthest from the target", () => {
  expect(clearestSpot([80, 200, 105], 100)).toEqual({ side: "left", above: true });
  expect(clearestSpot([105, 140], 100)).toEqual({ side: "right", above: false });
  expect(clearestSpot([110, 90], 100)).toEqual({ side: "right", above: true });
  expect(clearestSpot([150], 100)).toEqual({ side: "right", above: false });
});

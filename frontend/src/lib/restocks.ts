import type { Restock } from "../api/types";

export const WEEKDAYS = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
] as const;
export const HOURS_PER_BLOCK = 3;
/** Fewer than this say more about chance than about Nikon. */
export const ENOUGH_FOR_A_PATTERN = 10;

export interface RestockPattern {
  /** Restocks by weekday, then by block of hours, in this device’s time zone. */
  counts: number[][];
  /** How many of them came back while the tracker was watching. */
  timed: number;
  busiest: { weekday: number; block: number } | null;
  typicalHours: number | null;
}

function indexOfLargest(values: number[]): number {
  return values.indexOf(Math.max(...values));
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = values.toSorted((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  const upper = sorted[middle] ?? 0;
  return sorted.length % 2 === 1 ? upper : ((sorted[middle - 1] ?? upper) + upper) / 2;
}

export function findPattern(restocks: Restock[]): RestockPattern {
  const counts = WEEKDAYS.map(() => new Array<number>(24 / HOURS_PER_BLOCK).fill(0));
  const byBlock = new Array<number>(24 / HOURS_PER_BLOCK).fill(0);
  let timed = 0;
  for (const restock of restocks) {
    if (!restock.time_is_known) continue;
    const at = new Date(restock.at);
    const block = Math.floor(at.getHours() / HOURS_PER_BLOCK);
    const day = counts[at.getDay()];
    if (!day) continue; // An unreadable date.
    day[block] = (day[block] ?? 0) + 1;
    byBlock[block] = (byBlock[block] ?? 0) + 1;
    timed++;
  }
  const byDay = counts.map((day) => day.reduce((sum, count) => sum + count, 0));
  return {
    counts,
    timed,
    busiest:
      timed < ENOUGH_FOR_A_PATTERN
        ? null
        : { weekday: indexOfLargest(byDay), block: indexOfLargest(byBlock) },
    typicalHours: median(restocks.flatMap((restock) => restock.hours_in_stock ?? [])),
  };
}

/** "9 AM", for the hour a block starts. */
export function hourName(hour: number): string {
  const clock = hour % 24;
  if (clock === 0) return "midnight";
  if (clock === 12) return "noon";
  return `${clock % 12} ${clock < 12 ? "AM" : "PM"}`;
}

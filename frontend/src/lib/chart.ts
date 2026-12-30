/** Geometry for the history chart, kept apart from React so it can be tested. */

export interface Scale {
  (value: number): number;
}

export function linearScale(from: [number, number], to: [number, number]): Scale {
  const span = from[1] - from[0];
  return (value) =>
    span === 0 ? (to[0] + to[1]) / 2 : to[0] + ((value - from[0]) / span) * (to[1] - to[0]);
}

const STEPS = [1, 2, 2.5, 5, 10];

/** Round numbers that cover `min` to `max`, about `count` of them. */
export function roundTicks(min: number, max: number, count = 3): number[] {
  if (min === max) {
    const pad = Math.max(1, Math.abs(min) * 0.1);
    return roundTicks(min - pad, max + pad, count);
  }
  const rough = (max - min) / count;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = (STEPS.find((candidate) => candidate * power >= rough) ?? 10) * power;
  const first = Math.floor(min / step);
  const last = Math.ceil(max / step);
  return Array.from({ length: last - first + 1 }, (_, index) => (first + index) * step);
}

/** The x of each of `count` days: evenly spread, or centered when there is only one. */
export function dayPositions(count: number, left: number, right: number): number[] {
  if (count === 1) return [(left + right) / 2];
  return Array.from({ length: count }, (_, i) => left + (i / (count - 1)) * (right - left));
}

export function nearestIndex(positions: number[], x: number): number {
  let best = 0;
  positions.forEach((position, index) => {
    if (Math.abs(position - x) < Math.abs((positions[best] ?? 0) - x)) best = index;
  });
  return best;
}

/** Which days to label so that at most `most` labels fit, always with the last day. */
export function labelledDays(count: number, most: number): Set<number> {
  const every = Math.max(1, Math.ceil(count / most));
  const shown = new Set<number>();
  for (let index = count - 1; index >= 0; index -= every) shown.add(index);
  return shown;
}

/** A bar standing on `bottom`, with rounded top corners. */
export function barPath(center: number, width: number, top: number, bottom: number): string {
  const radius = Math.min(4, width / 2, bottom - top);
  const left = center - width / 2;
  const right = center + width / 2;
  return (
    `M${left} ${bottom}V${top + radius}Q${left} ${top} ${left + radius} ${top}` +
    `H${right - radius}Q${right} ${top} ${right} ${top + radius}V${bottom}Z`
  );
}

/**
 * Where the target line's label stays clear of the prices: at the end where they are furthest from
 * the target, on the side of the line they are not on.
 */
export function clearestSpot(
  prices: number[],
  target: number,
): { side: "left" | "right"; above: boolean } {
  const first = (prices[0] ?? target) - target;
  const last = (prices.at(-1) ?? target) - target;
  const side = Math.abs(first) > Math.abs(last) ? "left" : "right";
  return { side, above: (side === "left" ? first : last) < 0 };
}

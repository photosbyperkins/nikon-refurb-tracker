import type { Velocity } from "../api/types";
import { formatNumber, plural } from "./format";

export type Tone = "ok" | "warn" | "bad" | "info" | "neutral";

export interface Label {
  text: string;
  tone: Tone;
}

export function describeStock(isOnStock: boolean, quantity: number): Label {
  if (!isOnStock) {
    return { text: "Out of stock", tone: "neutral" };
  }
  if (Number.isFinite(quantity) && quantity > 0 && quantity <= 3) {
    return { text: `${quantity} left`, tone: "warn" };
  }
  if (Number.isFinite(quantity) && quantity > 3) {
    return { text: `${formatNumber(quantity)} in stock`, tone: "ok" };
  }
  return { text: "In stock", tone: "ok" };
}

export function describeSellout(velocity: Velocity | null, isOnStock: boolean): Label | null {
  if (!isOnStock || !velocity) return null;
  const hours = velocity.estimated_hours_left;
  if (hours == null || !Number.isFinite(hours)) return null;

  switch (velocity.sellout_risk) {
    case "critical":
      return {
        text: hours < 1 ? "Sells out in under 1h" : `Sells out in about ${Math.round(hours)}h`,
        tone: "bad",
      };
    case "high":
      return {
        text: `Sells out in about ${Math.max(1, Math.round(hours))}h`,
        tone: "warn",
      };
    case "moderate": {
      const days = Math.max(1, Math.round(hours / 24));
      return {
        text: `About ${plural(days, "day")} left`,
        tone: "info",
      };
    }
    default:
      return null;
  }
}

export function describeVelocity(velocity: Velocity | null): string | null {
  if (!velocity) return null;
  const parts: string[] = [];
  if (velocity.units_sold_24h > 0) {
    parts.push(`${formatNumber(velocity.units_sold_24h)} sold in 24h`);
  }
  if (velocity.units_restocked_24h > 0) {
    parts.push(`${formatNumber(velocity.units_restocked_24h)} restocked`);
  }
  return parts.length > 0 ? parts.join(" · ") : null;
}

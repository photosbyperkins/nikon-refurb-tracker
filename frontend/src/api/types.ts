// Shapes of the API's responses. The models inside them are generated from the Python code.
import type {
  AlertEvent,
  Restock,
  VariantSnapshot,
  WatchlistEntry,
  WatchRule,
} from "./generated/models";

export type {
  AlertEvent,
  Restock,
  TrackerSettings,
  VariantSnapshot,
  WatchlistEntry,
  WatchRule,
} from "./generated/models";

export interface TrackerStatus {
  version: string;
  /** When the current quiet hours end, or null outside them. */
  quiet_until: string | null;
  is_running: boolean;
  is_paused: boolean;
  is_polling_now: boolean;
  mute_desktop: boolean;
  poll_interval_seconds: number;
  global_discount_threshold_pct: number;
  last_poll_at: string | null;
  next_poll_at: string | null;
  last_poll_duration_ms: number | null;
  last_error: string | null;
  total_polls: number;
  total_tracked_skus: number;
  in_stock_count: number;
  sub_50_msrp_count: number;
  extra_sale_count: number;
  atl_count: number;
  max_extra_sale_pct: number;
  max_discount_pct: number;
  flash_sale_active: boolean;
  last_changed_skus: string[];
}

export type SelloutRisk = "out_of_stock" | "critical" | "high" | "moderate" | "low" | "low_stock";

export interface Velocity {
  units_sold_24h: number;
  units_restocked_24h: number;
  units_sold_7d: number;
  net_change_24h: number;
  burn_rate_per_hour: number;
  burn_rate_per_day: number;
  estimated_hours_left: number | null;
  sellout_today_likely: boolean;
  sellout_risk: SelloutRisk;
  sellout_forecast: string;
}

export interface Deal extends VariantSnapshot {
  velocity: Velocity | null;
}

export interface DealsResponse {
  count: number;
  total_count: number;
  threshold_pct: number;
  categories: string[];
  mounts: string[];
  items: Deal[];
}

export interface WatchlistItem extends WatchlistEntry {
  live_variant: VariantSnapshot | null;
}

export interface CatalogItem {
  sku: string;
  product_key: string;
  slug: string;
  label: string;
  category: string;
  mount_system: string;
  refurb_dollars: number | null;
  msrp_dollars: number | null;
  discount_pct_vs_msrp: number | null;
  is_on_stock: boolean;
  qty: number;
}

export interface WatchlistResponse {
  items: WatchlistItem[];
  presets: CatalogItem[];
  preset_categories: string[];
}

export interface HistoryPoint {
  recorded_at: string;
  effective_price_dollars: number;
  refurb_reg_dollars: number;
  msrp_dollars: number | null;
  is_on_stock: boolean;
  available_quantity: number;
}

export interface DailyPoint {
  /** UTC day, as YYYY-MM-DD. */
  date: string;
  effective_price_dollars: number;
  low_price_dollars: number;
  high_price_dollars: number;
  refurb_reg_dollars: number;
  msrp_dollars: number | null;
  is_on_stock: boolean;
  open_quantity: number;
  close_quantity: number;
  available_quantity: number;
  high_quantity: number;
  low_quantity: number;
  net_quantity_change: number;
  units_sold_est: number;
  units_restocked: number;
  snapshots_count: number;
  recorded_at: string;
}

export interface HistoryResponse {
  sku: string;
  variant: VariantSnapshot | null;
  velocity: Velocity | null;
  /** Newest first. */
  restocks: Restock[];
  daily_history: DailyPoint[];
  history: HistoryPoint[];
}

export interface Snooze {
  sku: string;
  name: string;
  until: string;
}

export interface AlertsResponse {
  items: AlertEvent[];
  snoozes: Snooze[];
}

export interface WatchRuleItem extends WatchRule {
  /** Items in stock that fit it right now. */
  matching_now: number;
}

/** Facts about the computer the tracker runs on, which a backup leaves out. */
export interface ThisComputer {
  /** null when this tracker can’t start at login, as in Docker. */
  starts_at_login: boolean | null;
  update: { version: string; url: string } | null;
}

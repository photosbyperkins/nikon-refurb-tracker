/* Generated from nikon_tracker.models. Do not edit: run scripts/export_schema.py, then npm run types. */

/**
 * Triggered alert event ready for multi-channel dispatch and logging.
 */
export interface AlertEvent {
  id: number | null;
  event_type:
    "SUB_50_MSRP" | "FLASH_SALE_DROP" | "WATCHLIST_PRICE" | "WATCHLIST_PRICE_DROP" | "WATCHLIST_RESTOCK" | "TEST_ALERT";
  sku: string;
  name: string;
  title: string;
  message: string;
  product_url: string;
  image_url: string;
  effective_price_dollars: number;
  msrp_dollars: number | null;
  discount_pct_vs_msrp: number | null;
  available_quantity: number;
  previous_price_dollars: number | null;
  auto_open_browser: boolean;
  channels_sent: string[];
  triggered_at: string;
}

/**
 * Global tracker & notification settings persisted in SQLite.
 */
export interface TrackerSettings {
  poll_interval_seconds: number;
  /**
   * Trigger hot-deal alerts when refurb price is at least this % off New MSRP (50% = <= 50% of MSRP)
   */
  global_discount_threshold_pct: number;
  /**
   * Alert when a new refurb flash sale drops an in-stock item's price by >= 5%
   */
  alert_on_any_extra_refurb_sale: boolean;
  /**
   * Minimum minutes before re-alerting on the exact same SKU at the same price
   */
  alert_cooldown_minutes: number;
  desktop_notifications_enabled: boolean;
  desktop_sound_enabled: boolean;
  auto_open_browser_on_sub50: boolean;
  ntfy_enabled: boolean;
  ntfy_server_url: string;
  ntfy_topic: string;
  ntfy_token: string;
  discord_enabled: boolean;
  discord_webhook_url: string;
  telegram_enabled: boolean;
  telegram_bot_token: string;
  telegram_chat_id: string;
  pushover_enabled: boolean;
  pushover_user_key: string;
  pushover_api_token: string;
}

/**
 * Represents the live or stored state of a single NikonUSA refurbished SKU variant.
 */
export interface VariantSnapshot {
  sku: string;
  new_sku: string;
  product_key: string;
  new_product_key: string;
  name: string;
  variant_label: string;
  slug: string;
  new_slug: string;
  category: string;
  product_type_key: string;
  product_url: string;
  image_url: string;
  /**
   * Regular refurbished price in cents
   */
  refurb_reg_cents: number;
  /**
   * Current effective refurbished price in cents
   */
  refurb_sale_cents: number;
  /**
   * Current brand-new retail price on NikonUSA in cents
   */
  new_retail_cents: number | null;
  /**
   * Official brand-new MSRP in cents
   */
  true_msrp_cents: number | null;
  msrp_source: "new_catalog" | "refurb_base" | "manual" | "unknown";
  promo_message: string;
  is_on_stock: boolean;
  available_quantity: number;
  add_to_cart_status: string;
  lowest_seen_cents: number | null;
  highest_seen_cents: number | null;
  last_in_stock_at: string | null;
  updated_at: string;
  effective_price_dollars: number;
  refurb_reg_dollars: number;
  msrp_dollars: number | null;
  new_retail_dollars: number | null;
  savings_vs_msrp_dollars: number | null;
  /**
   * Current refurbished price as a percentage of official New MSRP (e.g., 46.8 means 46.8% of MSRP).
   */
  pct_of_msrp: number | null;
  /**
   * Total discount percentage off official New MSRP (e.g., 53.2 means 53.2% off MSRP).
   */
  discount_pct_vs_msrp: number | null;
  /**
   * Extra promotional discount percentage off the regular refurbished price.
   */
  discount_pct_vs_refurb_reg: number;
  /**
   * True when refurbished sale price is at or below 50% of the official New MSRP.
   */
  is_sub_50_msrp: boolean;
  /**
   * True when an additional refurbished flash sale discount is active below regular refurb price.
   */
  is_extra_refurb_sale: boolean;
  /**
   * True when current price is at the all-time lowest recorded price and represents a markdown.
   */
  is_all_time_low: boolean;
  /**
   * Mount & sensor system classification (Z-Mount FX, Z-Mount DX, F-Mount, Optics & Accessories).
   */
  mount_system: string;
}

/**
 * User-configured product/SKU watchlist item with custom alert rules.
 */
export interface WatchlistEntry {
  id: number | null;
  /**
   * Refurbished SKU (e.g. 1761Q, 1695B, 1659B)
   */
  sku: string;
  /**
   * Refurbished product slug (e.g. z-f-refurbished)
   */
  slug: string;
  /**
   * Refurbished product key (e.g. 1761Q)
   */
  product_key: string;
  /**
   * Display name for the watchlisted item
   */
  label: string;
  /**
   * Alert when price is at or below this USD amount
   */
  max_price_dollars: number | null;
  /**
   * Alert when % off MSRP is at or above this threshold
   */
  min_discount_pct_msrp: number | null;
  /**
   * Alert immediately when stock transitions from 0 to >0
   */
  notify_on_restock: boolean;
  /**
   * Alert whenever in-stock price drops below its previous recorded price
   */
  notify_on_price_drop: boolean;
  /**
   * Automatically open NikonUSA product page in browser on hit
   */
  auto_open_browser: boolean;
  enabled: boolean;
  created_at: string;
}

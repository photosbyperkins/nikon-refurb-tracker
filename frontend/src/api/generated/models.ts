/* Generated from nikon_tracker.models. Do not edit: run scripts/export_schema.py, then npm run types. */

/**
 * Triggered alert event ready for multi-channel dispatch and logging.
 */
export interface AlertEvent {
  id: number | null;
  event_type:
    | "SUB_50_MSRP"
    | "FLASH_SALE_DROP"
    | "WATCHLIST_PRICE"
    | "WATCHLIST_PRICE_DROP"
    | "WATCHLIST_RESTOCK"
    | "RULE_MATCH"
    | "NEW_ARRIVAL"
    | "TEST_ALERT";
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
  /**
   * Channels that didn't get the alert yet and will be tried again
   */
  channels_waiting: string[];
  triggered_at: string;
}

/**
 * One time an item came back in stock.
 */
export interface Restock {
  sku: string;
  name: string;
  at: string;
  sold_out_at: string | null;
  /**
   * None while it's still in stock, or when either end wasn't seen
   */
  hours_in_stock: number | null;
  /**
   * False when it came back while the tracker was off
   */
  time_is_known: boolean;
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
   * Alert when Nikon lists something refurbished for the first time
   */
  alert_on_new_arrivals: boolean;
  /**
   * Minutes before the same alert can repeat, if the item sold out or changed price in between. A deal that hasn't changed is never repeated.
   */
  alert_cooldown_minutes: number;
  quiet_hours_enabled: boolean;
  quiet_hours_start: string;
  quiet_hours_end: string;
  /**
   * Ask GitHub once a day whether a newer version is out
   */
  check_for_updates: boolean;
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
   * Whether NikonUSA sells it brand-new right now
   */
  new_availability: "in_stock" | "backorder" | "unavailable" | "unknown";
  /**
   * When Nikon's page for the brand-new item was last read
   */
  new_price_checked_at: string | null;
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
   * How much less this costs than buying it brand-new today. Zero or less when new is no dearer.
   *
   * None when Nikon doesn't sell it new right now, or that price hasn't been read lately.
   */
  savings_vs_new_dollars: number | null;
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
 * Watches every item that fits a description, such as any Z lens under $500.
 */
export interface WatchRule {
  id: number | null;
  /**
   * Shown in alerts; made up from the conditions if empty
   */
  name: string;
  /**
   * Words the item's name or SKU must contain
   */
  search: string;
  /**
   * A catalog category, or ALL
   */
  category: string;
  /**
   * A mount system, or ALL
   */
  mount: string;
  /**
   * Highest refurbished price
   */
  max_price_dollars: number | null;
  /**
   * Smallest % off MSRP
   */
  min_discount_pct_msrp: number | null;
  enabled: boolean;
  created_at: string;
  /**
   * The rule's name, or its conditions in words.
   */
  title: string;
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

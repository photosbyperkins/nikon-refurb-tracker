import { onTestFinished, vi } from "vitest";
import type { api } from "../api/client";
import type {
  AlertEvent,
  Deal,
  Restock,
  TrackerSettings,
  TrackerStatus,
  WatchlistItem,
  WatchRuleItem,
} from "../api/types";
import type { TrackerEvent } from "../state/events";

export const now = "2026-12-29T12:00:00Z";

export function deal(overrides: Partial<Deal> = {}): Deal {
  return {
    sku: "1695B",
    new_sku: "1695",
    product_key: "1695Q",
    new_product_key: "1695",
    name: "Nikon Z 8",
    variant_label: "Body",
    slug: "z-8-refurbished",
    new_slug: "z-8",
    category: "Mirrorless Cameras (Z Series)",
    product_type_key: "camera",
    product_url: "https://www.nikonusa.com/p/z-8-refurbished/1695Q/overview",
    image_url: "",
    refurb_reg_cents: 180000,
    refurb_sale_cents: 180000,
    new_retail_cents: 400000,
    new_availability: "in_stock",
    new_price_checked_at: now,
    true_msrp_cents: 400000,
    msrp_source: "new_catalog",
    promo_message: "",
    is_on_stock: true,
    available_quantity: 6,
    add_to_cart_status: "available",
    lowest_seen_cents: 170000,
    highest_seen_cents: 210000,
    last_in_stock_at: now,
    updated_at: now,
    effective_price_dollars: 1800,
    refurb_reg_dollars: 1800,
    msrp_dollars: 4000,
    new_retail_dollars: 4000,
    savings_vs_msrp_dollars: 2200,
    savings_vs_new_dollars: 2200,
    pct_of_msrp: 45,
    discount_pct_vs_msrp: 55,
    discount_pct_vs_refurb_reg: 0,
    is_sub_50_msrp: true,
    is_extra_refurb_sale: false,
    is_all_time_low: false,
    mount_system: "Z-Mount FX",
    velocity: null,
    ...overrides,
  };
}

export function watchItem(overrides: Partial<WatchlistItem> = {}): WatchlistItem {
  const item = deal();
  return {
    id: 1,
    sku: item.sku,
    product_key: item.product_key,
    slug: item.slug,
    label: item.name,
    max_price_dollars: null,
    min_discount_pct_msrp: 50,
    notify_on_restock: true,
    notify_on_price_drop: true,
    auto_open_browser: false,
    enabled: true,
    created_at: now,
    live_variant: item,
    ...overrides,
  };
}

export function watchRule(overrides: Partial<WatchRuleItem> = {}): WatchRuleItem {
  return {
    id: 1,
    name: "",
    search: "",
    category: "NIKKOR Z Lenses & Teleconverters",
    mount: "ALL",
    max_price_dollars: 500,
    min_discount_pct_msrp: null,
    enabled: true,
    created_at: now,
    title: "NIKKOR Z Lenses & Teleconverters, up to $500",
    matching_now: 3,
    ...overrides,
  };
}

export function restock(overrides: Partial<Restock> = {}): Restock {
  return {
    sku: "1695B",
    name: "Nikon Z 8",
    at: now,
    sold_out_at: null,
    hours_in_stock: null,
    time_is_known: true,
    ...overrides,
  };
}

export function alertEvent(overrides: Partial<AlertEvent> = {}): AlertEvent {
  const item = deal();
  return {
    id: 1,
    event_type: "SUB_50_MSRP",
    sku: item.sku,
    name: item.name,
    title: "Hot deal",
    message: "The body is 55% off.",
    product_url: item.product_url,
    image_url: "",
    effective_price_dollars: 1800,
    msrp_dollars: 4000,
    discount_pct_vs_msrp: 55,
    available_quantity: 6,
    previous_price_dollars: 2100,
    auto_open_browser: false,
    channels_sent: ["desktop"],
    channels_waiting: [],
    triggered_at: now,
    ...overrides,
  };
}

export function settings(overrides: Partial<TrackerSettings> = {}): TrackerSettings {
  return {
    poll_interval_seconds: 60,
    global_discount_threshold_pct: 50,
    alert_cooldown_minutes: 15,
    alert_on_any_extra_refurb_sale: true,
    alert_on_new_arrivals: true,
    quiet_hours_enabled: false,
    quiet_hours_start: "22:00",
    quiet_hours_end: "07:00",
    check_for_updates: true,
    desktop_notifications_enabled: true,
    desktop_sound_enabled: true,
    auto_open_browser_on_sub50: false,
    ntfy_enabled: false,
    ntfy_server_url: "https://ntfy.example.org",
    ntfy_topic: "",
    ntfy_token: "",
    discord_enabled: false,
    discord_webhook_url: "",
    telegram_enabled: false,
    telegram_bot_token: "",
    telegram_chat_id: "",
    pushover_enabled: false,
    pushover_user_key: "",
    pushover_api_token: "",
    ...overrides,
  };
}

export function status(overrides: Partial<TrackerStatus> = {}): TrackerStatus {
  return {
    version: "1.2.3",
    quiet_until: null,
    is_running: true,
    is_paused: false,
    is_polling_now: false,
    mute_desktop: false,
    poll_interval_seconds: 60,
    global_discount_threshold_pct: 50,
    last_poll_at: now,
    next_poll_at: "2026-12-29T12:01:00Z",
    last_poll_duration_ms: 1200,
    last_error: null,
    total_polls: 32,
    total_tracked_skus: 24,
    in_stock_count: 13,
    sub_50_msrp_count: 4,
    extra_sale_count: 2,
    atl_count: 1,
    max_extra_sale_pct: 25,
    max_discount_pct: 55,
    flash_sale_active: false,
    last_changed_skus: [],
    ...overrides,
  };
}

type Result<K extends keyof typeof api> = Awaited<ReturnType<(typeof api)[K]>>;
interface Routes {
  "GET /api/status": TrackerStatus;
  "POST /api/check-now": Result<"checkNow">;
  "POST /api/pause": TrackerStatus;
  "POST /api/resume": TrackerStatus;
  "POST /api/mute-desktop": TrackerStatus;
  "GET /api/deals": Result<"deals">;
  [route: `POST /api/deals/${string}/msrp`]: Result<"setMsrp">;
  [route: `GET /api/history/${string}`]: Result<"history">;
  "POST /api/seed-catalog": Result<"loadCatalog">;
  "POST /api/discover-oos": Result<"probeSitemap">;
  "GET /api/watchlist": Result<"watchlist">;
  "POST /api/watchlist": WatchlistItem;
  [route: `DELETE /api/watchlist/${string}`]: Result<"removeWatch">;
  "GET /api/watch-rules": Result<"rules">;
  "POST /api/watch-rules": Result<"addRule">;
  [route: `PUT /api/watch-rules/${number}`]: Result<"changeRule">;
  [route: `DELETE /api/watch-rules/${number}`]: Result<"removeRule">;
  "GET /api/restocks": Result<"restocks">;
  [route: `PUT /api/snoozes/${string}`]: Result<"snooze">;
  [route: `DELETE /api/snoozes/${string}`]: Result<"endSnooze">;
  "GET /api/this-computer": Result<"thisComputer">;
  "PUT /api/autostart": Result<"setStartsAtLogin">;
  "GET /api/alerts": Result<"alerts">;
  "POST /api/test-alert": AlertEvent;
  "GET /api/settings": TrackerSettings;
  "PUT /api/settings": TrackerSettings;
  "POST /api/backup": Result<"restore">;
}

export interface RecordedRequest {
  method: string;
  path: string;
  body?: unknown;
}

class Stream {
  closed = false;
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onmessage: ((message: MessageEvent<string>) => void) | null = null;
  constructor(readonly url: string) {}
  open() {
    if (!this.closed) this.onopen?.();
  }
  fail() {
    if (!this.closed) this.onerror?.();
  }
  send(event: TrackerEvent | string) {
    const data = typeof event === "string" ? event : JSON.stringify(event);
    if (!this.closed) this.onmessage?.(new MessageEvent("message", { data }));
  }
  close() {
    this.closed = true;
  }
}

/** Routes ignore query parameters. The request log retains them for exact assertions. */
export function fakeServer() {
  const requests: RecordedRequest[] = [];
  const streams: Stream[] = [];
  const routes = new Map<string, () => Promise<Response>>();
  function reply<K extends keyof Routes>(route: K, answer: Routes[K] | Promise<Routes[K]>) {
    routes.set(route, async () => Response.json(await answer));
  }
  function refuse(route: keyof Routes, code: number, detail: unknown) {
    routes.set(route, async () => Response.json({ detail }, { status: code }));
  }

  reply("GET /api/status", status());
  reply("GET /api/alerts", { items: [], snoozes: [] });
  reply("GET /api/watch-rules", { items: [] });
  reply("GET /api/restocks", { items: [] });
  reply("GET /api/this-computer", { starts_at_login: null, update: null });
  reply("GET /api/watchlist", { items: [], presets: [], preset_categories: [] });

  const fetch: typeof globalThis.fetch = async (input, init) => {
    const path = input instanceof Request ? input.url : String(input);
    const method = init?.method ?? "GET";
    const body: unknown = typeof init?.body === "string" ? JSON.parse(init.body) : init?.body;
    requests.push({ method, path, ...(body !== undefined && { body }) });
    const key = `${method} ${path.split("?")[0]}`;
    const handle = routes.get(key);
    if (!handle) throw new Error(`Missing fake response for ${key}`);
    return handle();
  };
  vi.stubGlobal("fetch", fetch);
  vi.stubGlobal(
    "EventSource",
    class extends Stream {
      constructor(url: string) {
        super(url);
        streams.push(this);
      }
    },
  );
  onTestFinished(() => {
    vi.unstubAllGlobals();
  });

  return {
    requests,
    streams,
    reply,
    refuse,
    get stream() {
      const current = streams.at(-1);
      if (!current) throw new Error("No event stream opened");
      return current;
    },
    respond(route: keyof Routes, handler: () => Promise<Response>) {
      routes.set(route, handler);
    },
  };
}

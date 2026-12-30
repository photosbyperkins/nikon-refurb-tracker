import type {
  AlertEvent,
  AlertsResponse,
  DealsResponse,
  HistoryResponse,
  Restock,
  ThisComputer,
  TrackerSettings,
  TrackerStatus,
  VariantSnapshot,
  WatchlistItem,
  WatchlistResponse,
  WatchRuleItem,
} from "./types";

/** A failed request, with a message fit to show. */
export class ApiError extends Error {
  readonly status: number;
  /** The server's complaint about each field, by field name. */
  readonly fields: Readonly<Record<string, string>>;

  constructor(message: string, status = 0, fields: Record<string, string> = {}) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.fields = fields;
  }
}

export function messageOf(error: unknown): string {
  return error instanceof ApiError ? error.message : "Something went wrong. Try again.";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** FastAPI sends `detail` as a sentence, or as a list with one entry per invalid field. */
async function toApiError(response: Response): Promise<ApiError> {
  const body: unknown = await response.json().catch(() => null);
  const detail = isRecord(body) ? body.detail : null;

  if (typeof detail === "string") return new ApiError(detail, response.status);

  if (Array.isArray(detail)) {
    const fields: Record<string, string> = {};
    for (const entry of detail) {
      if (!isRecord(entry) || !Array.isArray(entry.loc) || typeof entry.msg !== "string") continue;
      const field = entry.loc.at(-1);
      if (typeof field === "string") fields[field] = entry.msg;
    }
    return new ApiError("Some values weren’t accepted.", response.status, fields);
  }
  return new ApiError(`The tracker reported an error (${response.status}).`, response.status);
}

async function request<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      method,
      ...(body !== undefined && {
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }),
    });
  } catch {
    throw new ApiError("Can’t reach the tracker. Is it still running?");
  }
  if (!response.ok) throw await toApiError(response);
  return (await response.json()) as T;
}

export interface WatchlistInput {
  url_or_sku?: string;
  sku?: string;
  slug?: string;
  product_key?: string;
  label: string;
  max_price_dollars: number | null;
  min_discount_pct_msrp: number | null;
  notify_on_restock: boolean;
  notify_on_price_drop: boolean;
  auto_open_browser: boolean;
  /** Left out, the server turns the rule on. */
  enabled?: boolean;
}

export interface WatchRuleInput {
  name: string;
  search: string;
  category: string;
  mount: string;
  max_price_dollars: number | null;
  min_discount_pct_msrp: number | null;
  enabled: boolean;
}

export interface CheckResult {
  updated_count: number;
  changed_skus: string[];
  triggered_alerts: AlertEvent[];
}

export interface RestoreResult {
  settings_restored: number;
  watchlist_restored: number;
  rules_restored: number;
  manual_msrps_restored: number;
}

export type Channel = "desktop" | "ntfy" | "discord" | "telegram" | "pushover";

const sku = encodeURIComponent;

export const api = {
  status: () => request<TrackerStatus>("/api/status"),
  checkNow: () => request<CheckResult>("/api/check-now", "POST"),
  pause: () => request<TrackerStatus>("/api/pause", "POST"),
  resume: () => request<TrackerStatus>("/api/resume", "POST"),
  setMuted: (muted: boolean) => request<TrackerStatus>("/api/mute-desktop", "POST", { muted }),

  deals: (query: URLSearchParams) => request<DealsResponse>(`/api/deals?${query}`),
  setMsrp: (id: string, dollars: number) =>
    request<VariantSnapshot>(`/api/deals/${sku(id)}/msrp`, "POST", { msrp_dollars: dollars }),
  history: (id: string) => request<HistoryResponse>(`/api/history/${sku(id)}`),
  loadCatalog: () =>
    request<{ seeded_count: number; total_catalog_count: number }>("/api/seed-catalog", "POST"),
  probeSitemap: () => request<{ discovered_count: number }>("/api/discover-oos", "POST"),

  watchlist: () => request<WatchlistResponse>("/api/watchlist"),
  saveWatch: (entry: WatchlistInput) => request<WatchlistItem>("/api/watchlist", "POST", entry),
  removeWatch: (id: string) => request<{ deleted: boolean }>(`/api/watchlist/${sku(id)}`, "DELETE"),

  rules: () => request<{ items: WatchRuleItem[] }>("/api/watch-rules"),
  addRule: (rule: WatchRuleInput) => request<WatchRuleItem>("/api/watch-rules", "POST", rule),
  changeRule: (id: number, rule: WatchRuleInput) =>
    request<WatchRuleItem>(`/api/watch-rules/${id}`, "PUT", rule),
  removeRule: (id: number) => request<{ deleted: boolean }>(`/api/watch-rules/${id}`, "DELETE"),
  restocks: () => request<{ items: Restock[] }>("/api/restocks"),

  snooze: (id: string, days: number) =>
    request<{ until: string }>(`/api/snoozes/${sku(id)}`, "PUT", { days }),
  endSnooze: (id: string) => request<{ ended: boolean }>(`/api/snoozes/${sku(id)}`, "DELETE"),
  alerts: () => request<AlertsResponse>("/api/alerts"),
  /** With no channel, every enabled one. `settings` tests values that aren't saved yet. */
  testAlert: (channel?: Channel, settings?: TrackerSettings) =>
    request<AlertEvent>(`/api/test-alert${channel ? `?channel=${channel}` : ""}`, "POST", settings),

  settings: () => request<TrackerSettings>("/api/settings"),
  saveSettings: (settings: TrackerSettings) =>
    request<TrackerSettings>("/api/settings", "PUT", settings),
  thisComputer: () => request<ThisComputer>("/api/this-computer"),
  setStartsAtLogin: (enabled: boolean) =>
    request<{ starts_at_login: boolean }>("/api/autostart", "PUT", { enabled }),
  restore: (backup: unknown) => request<RestoreResult>("/api/backup", "POST", backup),
};

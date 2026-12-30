import { expect, it, vi } from "vitest";
import {
  alertEvent,
  deal,
  fakeServer,
  settings,
  status,
  watchItem,
  type RecordedRequest,
} from "../test/fakeServer";
import { api, ApiError, messageOf, type WatchlistInput } from "./client";

const sku = "Z 8/Q";
const watch: WatchlistInput = {
  url_or_sku: sku,
  label: "Travel camera",
  max_price_dollars: 1500.25,
  min_discount_pct_msrp: null,
  notify_on_price_drop: false,
  notify_on_restock: true,
  auto_open_browser: false,
};
const draft = settings({ ntfy_enabled: true, ntfy_topic: "travel" });
const backup = { settings: draft, watchlist: [watch] };
const testCases: [string, () => Promise<unknown>, RecordedRequest, unknown][] = [
  ["status", api.status, { method: "GET", path: "/api/status" }, status()],
  [
    "checkNow",
    api.checkNow,
    { method: "POST", path: "/api/check-now" },
    { updated_count: 2, changed_skus: [sku], triggered_alerts: [] },
  ],
  ["pause", api.pause, { method: "POST", path: "/api/pause" }, status({ is_paused: true })],
  ["resume", api.resume, { method: "POST", path: "/api/resume" }, status()],
  [
    "setMuted",
    () => api.setMuted(false),
    { method: "POST", path: "/api/mute-desktop", body: { muted: false } },
    status(),
  ],
  [
    "deals",
    () => api.deals(new URLSearchParams({ q: "Z 8", sort_by: "price_asc" })),
    { method: "GET", path: "/api/deals?q=Z+8&sort_by=price_asc" },
    { items: [deal()], count: 1, total_count: 1, threshold_pct: 50, categories: [], mounts: [] },
  ],
  [
    "setMsrp",
    () => api.setMsrp(sku, 2500.75),
    { method: "POST", path: "/api/deals/Z%208%2FQ/msrp", body: { msrp_dollars: 2500.75 } },
    deal({ msrp_dollars: 2500.75 }),
  ],
  [
    "history",
    () => api.history(sku),
    { method: "GET", path: "/api/history/Z%208%2FQ" },
    { sku, history: [], daily_history: [], variant: null, velocity: null },
  ],
  [
    "loadCatalog",
    api.loadCatalog,
    { method: "POST", path: "/api/seed-catalog" },
    { seeded_count: 12, total_catalog_count: 23 },
  ],
  [
    "probeSitemap",
    api.probeSitemap,
    { method: "POST", path: "/api/discover-oos" },
    { discovered_count: 3 },
  ],
  [
    "watchlist",
    api.watchlist,
    { method: "GET", path: "/api/watchlist" },
    { items: [watchItem()], presets: [], preset_categories: [] },
  ],
  [
    "saveWatch",
    () => api.saveWatch(watch),
    { method: "POST", path: "/api/watchlist", body: watch },
    watchItem({ sku }),
  ],
  [
    "removeWatch",
    () => api.removeWatch(sku),
    { method: "DELETE", path: "/api/watchlist/Z%208%2FQ" },
    { deleted: true },
  ],
  ["alerts", api.alerts, { method: "GET", path: "/api/alerts" }, { items: [alertEvent()] }],
  ["testAlert", () => api.testAlert(), { method: "POST", path: "/api/test-alert" }, alertEvent()],
  [
    "testAlert with a draft",
    () => api.testAlert("ntfy", draft),
    { method: "POST", path: "/api/test-alert?channel=ntfy", body: draft },
    alertEvent({ channels_sent: ["ntfy"] }),
  ],
  ["settings", api.settings, { method: "GET", path: "/api/settings" }, settings()],
  [
    "saveSettings",
    () => api.saveSettings(draft),
    { method: "PUT", path: "/api/settings", body: draft },
    draft,
  ],
  [
    "restore",
    () => api.restore(backup),
    { method: "POST", path: "/api/backup", body: backup },
    { settings_restored: 1, watchlist_restored: 1, manual_msrps_restored: 0 },
  ],
];

it.each(testCases)(
  "api.%s sends exactly one request and returns the response",
  async (_name, call, expected, response) => {
    const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json(response));
    await expect(call()).resolves.toEqual(response);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith(expected.path, {
      method: expected.method,
      ...(expected.body !== undefined && {
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(expected.body),
      }),
    });
  },
);

it("keeps a sentence supplied in detail", async () => {
  const server = fakeServer();
  server.refuse("GET /api/status", 409, "Already checking.");
  await expect(api.status()).rejects.toMatchObject({
    name: "ApiError",
    message: "Already checking.",
    status: 409,
    fields: {},
  });
});

it("associates each validation error with the last field in its location", async () => {
  const server = fakeServer();
  server.refuse("PUT /api/settings", 422, [
    { loc: ["body", "settings", "ntfy_topic"], msg: "Missing topic" },
    { loc: ["body", "poll_interval_seconds"], msg: "Too frequent" },
    { loc: ["body", 0], msg: "No field" },
    null,
    { loc: ["body", "bad"] },
  ]);
  await expect(api.saveSettings(draft)).rejects.toMatchObject({
    status: 422,
    message: "Some values weren’t accepted.",
    fields: { ntfy_topic: "Missing topic", poll_interval_seconds: "Too frequent" },
  });
});

it("shows the HTTP status when the error is not JSON", async () => {
  const server = fakeServer();
  server.respond(
    "GET /api/status",
    async () => new Response("<h1>Bad gateway</h1>", { status: 502 }),
  );
  await expect(api.status()).rejects.toMatchObject({
    status: 502,
    message: "The tracker reported an error (502).",
    fields: {},
  });
});

it("explains a failed connection without exposing a fetch exception", async () => {
  const server = fakeServer();
  server.respond("GET /api/status", async () => {
    throw new TypeError("offline");
  });
  await expect(api.status()).rejects.toMatchObject({
    status: 0,
    message: "Can’t reach the tracker. Is it still running?",
  });
});

it("only shows messages from API errors", () => {
  expect(messageOf(new ApiError("Try later"))).toBe("Try later");
  expect(messageOf(new Error("internal"))).toBe("Something went wrong. Try again.");
});

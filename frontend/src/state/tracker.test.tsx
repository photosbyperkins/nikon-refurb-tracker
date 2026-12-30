import { readFileSync } from "node:fs";
import { act, screen, within } from "@testing-library/react";
import { expect, it } from "vitest";
import type { CheckResult } from "../api/client";
import { ScannerControls, Shell } from "../components/Shell";
import { DealsPage } from "../pages/DealsPage";
import { advance, button, renderDashboard } from "../test/dashboard";
import { alertEvent, deal, fakeServer, status, watchItem } from "../test/fakeServer";

const controls = (
  <Shell page="deals">
    <ScannerControls />
  </Shell>
);
const next = status({ last_poll_at: "2026-12-29T12:00:15Z", in_stock_count: 12 });
const completion = {
  event: "poll_completed",
  status: next,
  changed_skus: ["1695b"],
  triggered_alerts: [alertEvent()],
};

it("loads status, watchlist and alerts before the live connection opens", async () => {
  const server = fakeServer();
  server.reply("GET /api/watchlist", { items: [watchItem()], presets: [], preset_categories: [] });
  server.reply("GET /api/alerts", { items: [alertEvent(), alertEvent({ id: 2 })], snoozes: [] });
  await renderDashboard(controls);
  expect(server.requests).toEqual(
    expect.arrayContaining(
      ["status", "watchlist", "alerts"].map((path) => ({ method: "GET", path: "/api/" + path })),
    ),
  );
  for (const name of ["Deals 13", "Watchlist 1", "Alerts 2"])
    expect(screen.getByRole("link", { name })).toBeTruthy();
  expect(screen.getByText("Reconnecting")).toBeTruthy();
  act(() => server.stream.open());
  expect(screen.getByText("Next check in 60s")).toBeTruthy();
  act(() => server.stream.send({ event: "poll_started" }));
  expect(screen.getByText("Checking Nikon")).toBeTruthy();
});

it("reloads deals and the watchlist on completion and highlights only changed rows for eight seconds", async () => {
  const server = fakeServer();
  const other = deal({ sku: "1761Q", name: "Nikon Z f" });
  const list = {
    count: 2,
    total_count: 24,
    threshold_pct: 50,
    categories: [],
    mounts: [],
    items: [deal(), other],
  };
  server.reply("GET /api/deals", list);
  const css = readFileSync(import.meta.dirname + "/../styles/pages.css", "utf8");
  await renderDashboard(
    <>
      <style>{css}</style>
      <Shell page="deals">
        <DealsPage />
      </Shell>
    </>,
  );
  expect(screen.getByRole("link", { name: "Deals 13" })).toBeTruthy();
  const animation = (name: RegExp) => {
    const row = within(screen.getByRole("row", { name }));
    return getComputedStyle(row.getByRole("cell", { name: /in stock/ })).animation;
  };
  expect(animation(/Nikon Z 8/)).not.toContain("8s");
  server.reply("GET /api/deals", {
    ...list,
    items: [deal({ effective_price_dollars: 1650 }), other],
  });
  server.reply("GET /api/watchlist", { items: [watchItem()], presets: [], preset_categories: [] });
  await act(async () => server.stream.send({ ...completion, triggered_alerts: [] }));
  expect(screen.getByRole("link", { name: "Deals 12" })).toBeTruthy();
  expect(screen.getByRole("link", { name: "Watchlist 1" })).toBeTruthy();
  expect(screen.getByRole("cell", { name: "$1,650.00" })).toBeTruthy();
  expect(animation(/Nikon Z 8/)).toContain("8s");
  expect(animation(/Nikon Z f/)).not.toContain("8s");
  await advance(7999);
  expect(animation(/Nikon Z 8/)).toContain("8s");
  await advance(1);
  expect(animation(/Nikon Z 8/)).not.toContain("8s");
});

it("announces an incoming alert once and updates the alert count", async () => {
  const server = fakeServer();
  await renderDashboard(controls);
  server.reply("GET /api/alerts", { items: [alertEvent()], snoozes: [] });
  await act(async () => server.stream.send(completion));
  expect(screen.getByRole("link", { name: "Alerts 1" })).toBeTruthy();
  expect(screen.getByRole("status").textContent).toBe("1 new alert");
});

it("lets a pending manual check announce its own result even when its event arrives first", async () => {
  const server = fakeServer();
  let finish!: (result: CheckResult) => void;
  server.reply(
    "POST /api/check-now",
    new Promise<CheckResult>((resolve) => {
      finish = resolve;
    }),
  );
  const user = await renderDashboard(controls);
  await user.click(button("Check now"));
  expect(server.requests.at(-1)).toEqual({ method: "POST", path: "/api/check-now" });
  expect(button("Checking").getAttribute("aria-busy")).toBe("true");
  await act(async () => server.stream.send(completion));
  expect(screen.getByRole("status").textContent).toBe("");
  server.reply("GET /api/status", next);
  await act(async () =>
    finish({ updated_count: 24, changed_skus: ["1695B"], triggered_alerts: [alertEvent()] }),
  );
  expect(screen.getByRole("status").textContent).toBe("Checked 24 items. 1 new alert.");
  expect(button("Check now")).toBeTruthy();
});

it("shows a check failure, refreshes the scanner and allows another check", async () => {
  const server = fakeServer();
  const user = await renderDashboard(controls);
  act(() => server.stream.open());
  server.refuse("POST /api/check-now", 503, "Nikon did not respond.");
  server.reply("GET /api/status", status({ last_error: "Timeout" }));
  await user.click(button("Check now"));
  expect(screen.getByRole("alert").textContent).toBe("Nikon did not respond.");
  expect(screen.getByText("Last check failed")).toBeTruthy();
  expect(button("Check now")).toBeTruthy();
});

it("pauses and resumes from the scanner controls", async () => {
  const server = fakeServer();
  server.reply("POST /api/pause", status({ is_paused: true }));
  server.reply("POST /api/resume", status());
  const user = await renderDashboard(controls);
  act(() => server.stream.open());
  await user.click(button("Pause"));
  expect(server.requests.at(-1)).toEqual({ method: "POST", path: "/api/pause" });
  expect(screen.getByText("Paused")).toBeTruthy();
  await user.click(button("Resume"));
  expect(server.requests.at(-1)).toEqual({ method: "POST", path: "/api/resume" });
  expect(screen.getByText("Next check in 60s")).toBeTruthy();
  expect(button("Pause")).toBeTruthy();
});

it("mutes and unmutes desktop alerts", async () => {
  const server = fakeServer();
  const user = await renderDashboard(controls);
  server.reply("POST /api/mute-desktop", status({ mute_desktop: true }));
  await user.click(button("Mute"));
  expect(server.requests.at(-1)).toEqual({
    method: "POST",
    path: "/api/mute-desktop",
    body: { muted: true },
  });
  expect(screen.getByText("Desktop alerts muted.")).toBeTruthy();
  server.reply("POST /api/mute-desktop", status());
  await user.click(button("Unmute"));
  expect(server.requests.at(-1)).toEqual({
    method: "POST",
    path: "/api/mute-desktop",
    body: { muted: false },
  });
  expect(screen.getByText("Desktop alerts are back on.")).toBeTruthy();
  expect(button("Mute")).toBeTruthy();
});

it("refreshes the status after ten seconds without a live connection", async () => {
  const server = fakeServer();
  await renderDashboard(controls);
  const start = server.requests.length;
  server.reply("GET /api/status", next);
  await advance(9999);
  expect(server.requests).toHaveLength(start);
  expect(screen.getByRole("link", { name: "Deals 13" })).toBeTruthy();
  await advance(1);
  expect(server.requests.slice(start)).toEqual([{ method: "GET", path: "/api/status" }]);
  expect(screen.getByRole("link", { name: "Deals 12" })).toBeTruthy();
});

it("doesn't announce a manual check again when its event arrives late", async () => {
  const server = fakeServer();
  server.reply("POST /api/check-now", {
    updated_count: 24,
    changed_skus: [],
    triggered_alerts: [alertEvent()],
  });
  const user = await renderDashboard(controls);
  server.reply("GET /api/status", next);
  await user.click(button("Check now"));
  expect(screen.getByRole("status").textContent).toBe("Checked 24 items. 1 new alert.");
  await act(async () => server.stream.send(completion));
  expect(screen.getByRole("status").textContent).toBe("Checked 24 items. 1 new alert.");

  const later = status({ last_poll_at: "2026-12-29T12:01:15Z" });
  await act(async () => server.stream.send({ ...completion, status: later }));
  expect(screen.getByRole("status").textContent).toContain(
    "Checked 24 items. 1 new alert.1 new alert",
  );
});

it("catches up on what it missed when the live connection comes back", async () => {
  const server = fakeServer();
  await renderDashboard(controls);
  const connected = { event: "connected", status: status() };
  await act(async () => server.stream.send(connected));
  expect(screen.getByRole("link", { name: "Watchlist 0" })).toBeTruthy();
  server.reply("GET /api/watchlist", { items: [watchItem()], presets: [], preset_categories: [] });
  server.reply("GET /api/alerts", { items: [alertEvent()], snoozes: [] });
  act(() => server.stream.fail());
  await advance(5000);
  await act(async () => server.stream.send(connected));
  expect(screen.getByRole("link", { name: "Watchlist 1" })).toBeTruthy();
  expect(screen.getByRole("link", { name: "Alerts 1" })).toBeTruthy();
});

it("loads everything once the server is up when the first load failed", async () => {
  const server = fakeServer();
  server.refuse("GET /api/watchlist", 503, "Starting");
  await renderDashboard(controls);
  server.reply("GET /api/watchlist", { items: [watchItem()], presets: [], preset_categories: [] });
  await act(async () => server.stream.send({ event: "connected", status: status() }));
  expect(screen.getByRole("link", { name: "Watchlist 1" })).toBeTruthy();
});

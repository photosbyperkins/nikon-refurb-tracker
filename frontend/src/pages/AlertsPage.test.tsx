import { act, screen, within } from "@testing-library/react";
import { expect, it } from "vitest";
import { alertEvent, fakeServer } from "../test/fakeServer";
import { button, renderDashboard } from "../test/dashboard";
import { AlertsPage } from "./AlertsPage";

it("shows the alert history with the original price, reason, channels and Nikon link", async () => {
  const server = fakeServer();
  const item = alertEvent({ channels_sent: ["desktop", "telegram"] });
  server.reply("GET /api/alerts", {
    items: [
      item,
      alertEvent({ id: 2, name: "Z f", event_type: "WATCHLIST_RESTOCK", channels_sent: [] }),
    ],
    snoozes: [],
  });
  await renderDashboard(<AlertsPage />);
  expect(server.requests).toContainEqual({ method: "GET", path: "/api/alerts" });
  const row = within(screen.getByRole("row", { name: /Nikon Z 8/ }));
  expect(row.getByText("The body is 55% off.")).toBeTruthy();
  expect(row.getByText("Hot deal")).toBeTruthy();
  expect(row.getByText("$1,800.00")).toBeTruthy();
  expect(row.getByText("55% off $4,000.00")).toBeTruthy();
  expect(row.getByText("Desktop, Telegram")).toBeTruthy();
  expect(row.getByText("Dec 29, 2026, 12:00 PM")).toBeTruthy();
  expect(row.getByRole("link", { name: "View " + item.name }).getAttribute("href")).toBe(
    item.product_url,
  );
  expect(screen.getByRole("row", { name: /Z f.*Back in stock.*Only this list/ })).toBeTruthy();
});

it("refreshes an empty list and allows a retry after a failed load", async () => {
  const server = fakeServer();
  const user = await renderDashboard(<AlertsPage />);
  expect(screen.getByRole("heading", { name: "No alerts yet" })).toBeTruthy();
  server.refuse("GET /api/alerts", 503, "History unavailable");
  await user.click(button("Refresh"));
  expect(screen.getByText("History unavailable")).toBeTruthy();
  server.reply("GET /api/alerts", { items: [alertEvent()], snoozes: [] });
  await user.click(button("Try again"));
  expect(screen.queryByText("History unavailable")).toBeNull();
  expect(screen.getByRole("link", { name: "Nikon Z 8" })).toBeTruthy();
});

it("tests all enabled channels and reloads the history", async () => {
  const server = fakeServer();
  const user = await renderDashboard(<AlertsPage />);
  const item = alertEvent({ event_type: "TEST_ALERT", channels_sent: ["ntfy", "discord"] });
  server.reply("POST /api/test-alert", item);
  server.reply("GET /api/alerts", { items: [item], snoozes: [] });
  const start = server.requests.length;
  await user.click(button("Send a test alert"));
  expect(server.requests.slice(start)).toEqual([
    { method: "POST", path: "/api/test-alert" },
    { method: "GET", path: "/api/alerts" },
  ]);
  expect(screen.getByText("Test alert sent: ntfy, Discord.")).toBeTruthy();
  expect(screen.getByRole("cell", { name: "Test" })).toBeTruthy();
});

it("explains when no channel sent the test", async () => {
  const server = fakeServer();
  server.reply("POST /api/test-alert", alertEvent({ channels_sent: [] }));
  const user = await renderDashboard(<AlertsPage />);
  await user.click(button("Send a test alert"));
  expect(screen.getByRole("alert").textContent).toContain(
    "No channel sent the test. Turn one on in Settings.",
  );
});

it("shows which channels an alert is still waiting for", async () => {
  const server = fakeServer();
  server.reply("GET /api/alerts", {
    items: [
      alertEvent({ channels_sent: ["desktop"], channels_waiting: ["ntfy", "discord"] }),
      alertEvent({ id: 2, name: "Z f", channels_sent: [], channels_waiting: ["ntfy"] }),
    ],
    snoozes: [],
  });
  await renderDashboard(<AlertsPage />);
  expect(screen.getByRole("cell", { name: /Desktop\s*Not sent yet: ntfy, Discord/ })).toBeTruthy();
  expect(screen.getByRole("cell", { name: "Not sent yet: ntfy" })).toBeTruthy();
});

it("keeps the next snooze dialog open when an earlier one finishes saving", async () => {
  const server = fakeServer();
  server.reply("GET /api/alerts", {
    items: [alertEvent(), alertEvent({ id: 2, sku: "1761Q", name: "Nikon Z f" })],
    snoozes: [],
  });
  const user = await renderDashboard(<AlertsPage />);
  let finish: (answer: { until: string }) => void = () => undefined;
  server.reply(
    "PUT /api/snoozes/1695B",
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  await user.click(button("Snooze alerts about Nikon Z 8"));
  await user.click(button("For a day"));
  await user.click(button("Close"));
  await user.click(button("Snooze alerts about Nikon Z f"));
  await act(async () => finish({ until: "2026-12-30T12:00:00Z" }));
  expect(screen.getByText("No alerts about Nikon Z 8 until Dec 30.")).toBeTruthy();
  expect(within(screen.getByRole("dialog")).getByText("Nikon Z f")).toBeTruthy();
});

it("snoozes an item for a week and ends it early", async () => {
  const server = fakeServer();
  const items = [alertEvent()];
  server.reply("GET /api/alerts", { items, snoozes: [] });
  const user = await renderDashboard(<AlertsPage />);
  await user.click(button("Snooze alerts about Nikon Z 8"));

  server.refuse("PUT /api/snoozes/1695B", 500, "The database is busy.");
  await user.click(button("For a week"));
  expect(within(screen.getByRole("dialog")).getByRole("alert").textContent).toBe(
    "The database is busy.",
  );
  const until = "2027-01-05T12:00:00Z";
  server.reply("PUT /api/snoozes/1695B", { until });
  server.reply("GET /api/alerts", { items, snoozes: [{ sku: "1695B", name: "Nikon Z 8", until }] });
  await user.click(button("For a week"));
  expect(server.requests.filter((r) => r.method === "PUT").at(-1)?.body).toEqual({ days: 7 });
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.getByText("No alerts about Nikon Z 8 until Jan 5.")).toBeTruthy();
  expect(screen.queryByRole("button", { name: /^Snooze alerts/ })).toBeNull();
  const snoozed = within(screen.getByRole("region", { name: "Snoozed" }));
  expect(snoozed.getByText("until Jan 5")).toBeTruthy();

  server.reply("DELETE /api/snoozes/1695B", { ended: true });
  server.reply("GET /api/alerts", { items, snoozes: [] });
  await user.click(button("End the snooze of Nikon Z 8"));
  expect(screen.queryByRole("region", { name: "Snoozed" })).toBeNull();
  expect(button("Snooze alerts about Nikon Z 8")).toBeTruthy();
});

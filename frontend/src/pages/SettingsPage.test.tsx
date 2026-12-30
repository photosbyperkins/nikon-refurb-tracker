import { fireEvent, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { button, renderDashboard } from "../test/dashboard";
import { alertEvent, fakeServer, settings } from "../test/fakeServer";
import { SettingsPage } from "./SettingsPage";

const interval = () =>
  screen.getByRole<HTMLInputElement>("spinbutton", { name: "Seconds between checks" });
const topic = () => screen.getByRole<HTMLInputElement>("textbox", { name: "Topic" });

async function openSettings() {
  const server = fakeServer();
  server.reply("GET /api/settings", settings());
  const user = await renderDashboard(<SettingsPage />);
  return { server, user };
}

it("retries a failed settings load and fills the controls with the saved values", async () => {
  const server = fakeServer();
  server.refuse("GET /api/settings", 503, "Could not read settings");
  const user = await renderDashboard(<SettingsPage />);
  expect(screen.getByText("Could not read settings")).toBeTruthy();
  server.reply(
    "GET /api/settings",
    settings({ poll_interval_seconds: 37, desktop_sound_enabled: false, ntfy_topic: "studio" }),
  );
  await user.click(button("Try again"));
  expect(server.requests.filter((r) => r.path === "/api/settings")).toHaveLength(2);
  expect(interval().valueAsNumber).toBe(37);
  expect(topic().value).toBe("studio");
  expect(screen.getByRole("switch", { name: "Sound", checked: false })).toBeTruthy();
  expect(screen.getByRole("link", { name: "Download a backup" }).getAttribute("href")).toBe(
    "/api/backup",
  );
});

it("saves numbers, switches and text, then uses the returned settings until another edit", async () => {
  const { server, user } = await openSettings();
  const draft = settings({
    poll_interval_seconds: 45,
    global_discount_threshold_pct: 42.5,
    alert_cooldown_minutes: 23,
    ntfy_enabled: true,
    ntfy_topic: "birds",
    desktop_sound_enabled: false,
  });
  server.reply("PUT /api/settings", { ...draft, ntfy_topic: "birds-us" });
  const discount = screen.getByRole("spinbutton", { name: /Alert at this much off/ });
  const cooldown = screen.getByRole("spinbutton", { name: /Minutes before/ });
  await user.clear(interval());
  await user.type(interval(), "45");
  await user.clear(discount);
  await user.type(discount, "42.5");
  await user.clear(cooldown);
  await user.type(cooldown, "23");
  await user.click(screen.getByRole("switch", { name: "Sound" }));
  await user.click(screen.getByRole("switch", { name: "Send to ntfy" }));
  await user.type(topic(), "birds");
  await user.click(button("Save settings"));
  expect(server.requests.filter((r) => r.method !== "GET")).toEqual([
    { method: "PUT", path: "/api/settings", body: draft },
  ]);
  expect(topic().value).toBe("birds-us");
  expect(screen.getByText("Saved.")).toBeTruthy();
  await user.type(topic(), "a");
  expect(screen.queryByText("Saved.")).toBeNull();
});

it("keeps refused values and associates each error with the right field without claiming success", async () => {
  const { server, user } = await openSettings();
  server.reply("PUT /api/settings", settings());
  await user.click(button("Save settings"));
  expect(screen.getByText("Saved.")).toBeTruthy();
  server.refuse("PUT /api/settings", 422, [
    { loc: ["body", "ntfy_topic"], msg: "Topic is reserved" },
    { loc: ["body", "poll_interval_seconds"], msg: "Check less often" },
  ]);
  await user.clear(interval());
  await user.type(interval(), "20");
  await user.type(topic(), "reserved");
  await user.click(button("Save settings"));
  expect(server.requests.at(-1)).toEqual({
    method: "PUT",
    path: "/api/settings",
    body: settings({ poll_interval_seconds: 20, ntfy_topic: "reserved" }),
  });
  expect(screen.getByText("Some values weren’t accepted.")).toBeTruthy();
  expect(interval().value).toBe("20");
  expect(topic().value).toBe("reserved");
  for (const [field, reason] of [
    [interval(), "Check less often"],
    [topic(), "Topic is reserved"],
  ] as const) {
    expect(field.getAttribute("aria-invalid")).toBe("true");
    const error = screen.getByText(reason);
    expect(error.id).not.toBe("");
    expect(field.getAttribute("aria-describedby")?.split(" ")).toContain(error.id);
  }
  expect(screen.queryByText(/^Saved/)).toBeNull();
});

it("tests just the selected channel with unsaved values and does not persist them", async () => {
  const { server, user } = await openSettings();
  server.reply("POST /api/test-alert", alertEvent({ channels_sent: ["telegram"] }));
  await user.click(screen.getByRole("switch", { name: "Send to Telegram" }));
  await user.type(screen.getByLabelText("Bot token"), "demo-token");
  await user.type(screen.getByRole("textbox", { name: "Chat ID" }), "1042");
  await user.click(button("Send a test to Telegram"));
  expect(server.requests.filter((r) => r.method !== "GET")).toEqual([
    {
      method: "POST",
      path: "/api/test-alert?channel=telegram",
      body: settings({
        telegram_enabled: true,
        telegram_bot_token: "demo-token",
        telegram_chat_id: "1042",
      }),
    },
  ]);
  expect(screen.getByText("Test alert sent to Telegram.")).toBeTruthy();
  expect(screen.queryByText("Saved.")).toBeNull();
});

it("explains why a test sent to a disabled channel produced no notification", async () => {
  const { server, user } = await openSettings();
  server.reply("POST /api/test-alert", alertEvent({ channels_sent: [] }));
  await user.click(button("Send a test to Discord"));
  expect(
    screen.getByText("Discord didn’t send it. Check that it’s on and filled in."),
  ).toBeTruthy();
});

const backup = { settings: settings({ poll_interval_seconds: 90 }), watchlist: [{ sku: "1695B" }] };
const file = (contents: string) =>
  new File([contents], "tracker.json", { type: "application/json" });

it("opens the file chooser, uploads the backup and reloads restored settings", async () => {
  const { server, user } = await openSettings();
  server.reply("POST /api/backup", {
    settings_restored: 1,
    watchlist_restored: 1,
    rules_restored: 0,
    manual_msrps_restored: 2,
  });
  server.reply("GET /api/settings", backup.settings);
  const input = within(screen.getByRole("region", { name: "Backup" })).getByLabelText(
    "Backup file",
  );
  const pick = vi.fn();
  input.addEventListener("click", pick);
  await user.click(button("Restore a backup"));
  expect(pick).toHaveBeenCalledOnce();
  await user.upload(input, file(JSON.stringify(backup)));
  expect(server.requests.filter((r) => r.method !== "GET")).toEqual([
    { method: "POST", path: "/api/backup", body: backup },
  ]);
  expect(
    screen.getByText("Restored 1 watchlist item and 2 prices, and your settings."),
  ).toBeTruthy();
  expect(interval().value).toBe("90");
});

it("rejects malformed JSON before making a request", async () => {
  const { server, user } = await openSettings();
  const start = server.requests.length;
  await user.upload(screen.getByLabelText("Backup file"), file('{"settings":'));
  expect(server.requests.slice(start)).toEqual([]);
  expect(screen.getByText("That file isn’t a tracker backup.")).toBeTruthy();
  expect(interval().value).toBe("60");
});

it("reports a refused backup and leaves the draft alone", async () => {
  const { server, user } = await openSettings();
  server.refuse("POST /api/backup", 400, "Unsupported backup version.");
  await user.type(topic(), "draft");
  await user.upload(screen.getByLabelText("Backup file"), file(JSON.stringify(backup)));
  expect(server.requests.at(-1)).toEqual({ method: "POST", path: "/api/backup", body: backup });
  expect(screen.getByText("Unsupported backup version.")).toBeTruthy();
  expect(screen.queryByText(/^Restored/)).toBeNull();
  expect(topic().value).toBe("draft");
});

it("stops saying Saved when saving the same settings again fails", async () => {
  const { server, user } = await openSettings();
  server.reply("PUT /api/settings", settings());
  await user.click(button("Save settings"));
  expect(screen.getByText("Saved.")).toBeTruthy();
  server.refuse("PUT /api/settings", 500, "The database is busy.");
  await user.click(button("Save settings"));
  expect(screen.getByText(/The database is busy/)).toBeTruthy();
  expect(screen.queryByText("Saved.")).toBeNull();
});

it("saves quiet hours with the settings", async () => {
  const { server, user } = await openSettings();
  const draft = settings({ quiet_hours_enabled: true, quiet_hours_start: "23:30" });
  server.reply("PUT /api/settings", draft);
  await user.click(screen.getByRole("switch", { name: "Use quiet hours" }));
  fireEvent.change(screen.getByLabelText("From"), { target: { value: "23:30" } });
  await user.click(button("Save settings"));
  expect(server.requests.filter((r) => r.method === "PUT")).toEqual([
    { method: "PUT", path: "/api/settings", body: draft },
  ]);
  expect(screen.getByText("Saved.")).toBeTruthy();
});

const atLogin = () => screen.getByRole<HTMLInputElement>("switch", { name: "Start at login" });

it("offers to start at login only where that works", async () => {
  await openSettings();
  expect(screen.queryByRole("switch", { name: "Start at login" })).toBeNull();
});

it("changes start at login when saving, and says why when the computer refuses", async () => {
  const server = fakeServer();
  server.reply("GET /api/settings", settings());
  server.reply("GET /api/this-computer", { starts_at_login: false, update: null });
  const user = await renderDashboard(<SettingsPage />);
  server.reply("PUT /api/settings", settings());
  const changes = () =>
    server.requests.filter((r) => r.path === "/api/autostart").map((r) => r.body);

  await user.click(button("Save settings"));
  expect(changes()).toEqual([]); // Nothing to change yet.

  server.refuse("PUT /api/autostart", 409, "Move the app to your Applications folder first.");
  await user.click(atLogin());
  await user.click(button("Save settings"));
  expect(screen.getByText("Move the app to your Applications folder first.")).toBeTruthy();
  expect(screen.queryByText("Saved.")).toBeNull();

  server.reply("PUT /api/autostart", { starts_at_login: true });
  await user.click(button("Save settings"));
  expect(changes()).toEqual([{ enabled: true }, { enabled: true }]);
  expect(screen.getByText("Saved.")).toBeTruthy();
  expect(atLogin().checked).toBe(true);
});

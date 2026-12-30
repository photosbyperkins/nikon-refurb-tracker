import { screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { renderDashboard } from "../test/dashboard";
import { fakeServer, status } from "../test/fakeServer";
import { Shell } from "./Shell";

it("offers a newer version and says until when it is quiet", async () => {
  const server = fakeServer();
  const url = "https://github.com/photosbyperkins/nikon-refurb-tracker/releases/tag/v1.3.0";
  server.reply("GET /api/this-computer", {
    starts_at_login: null,
    update: { version: "1.3.0", url },
  });
  server.reply("GET /api/status", status({ quiet_until: "2026-12-30T07:00:00Z" }));
  await renderDashboard(<Shell page="deals">Page</Shell>);
  expect(screen.getByRole("link", { name: "Get version 1.3.0" }).getAttribute("href")).toBe(url);
  expect(screen.getByText("Quiet until 7:00 AM")).toBeTruthy();
});

it("says nothing about versions or quiet hours without a reason", async () => {
  fakeServer();
  await renderDashboard(<Shell page="deals">Page</Shell>);
  expect(screen.getByText("Version 1.2.3")).toBeTruthy();
  expect(screen.queryByRole("link", { name: /Get version/ })).toBeNull();
  expect(screen.queryByText(/Quiet until/)).toBeNull();
});

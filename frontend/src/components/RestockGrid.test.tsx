import { screen, within } from "@testing-library/react";
import { expect, it } from "vitest";
import { button, renderDashboard } from "../test/dashboard";
import { fakeServer, restock } from "../test/fakeServer";
import { RestockTimes } from "./RestockGrid";

it("says what it needs before there is anything to show", async () => {
  fakeServer();
  await renderDashboard(<RestockTimes />);
  expect(screen.getByRole("heading", { name: "No restocks seen yet" })).toBeTruthy();
});

it("sums up the pattern and puts each count in its day and time", async () => {
  const server = fakeServer();
  server.reply("GET /api/restocks", {
    items: [
      ...Array.from({ length: 10 }, () =>
        restock({ at: "2026-12-29T10:00:00Z", hours_in_stock: 6 }),
      ),
      restock({ time_is_known: false }),
    ],
  });
  await renderDashboard(<RestockTimes />);
  expect(
    screen.getByText(
      "11 restocks in 90 days. Most came on Tuesdays, and most between 9 AM and noon. " +
        "Half were gone within 6 hours. 1 more came back while the tracker was off.",
    ),
  ).toBeTruthy();
  const table = screen.getByRole("table", { name: /Restocks by weekday and time/ });
  const tuesday = within(table).getByRole("row", { name: /^Tuesday/ });
  expect(
    within(tuesday)
      .getAllByRole("cell")
      .map((cell) => cell.textContent),
  ).toEqual(
    ["0", "0", "0", "10", "0", "0", "0", "0"], // Eight blocks of three hours.
  );
  expect(within(table).getByRole("columnheader", { name: /^9 AM to noon/ })).toBeTruthy();
});

it("draws no conclusion from a few", async () => {
  const server = fakeServer();
  server.reply("GET /api/restocks", { items: [restock()] });
  await renderDashboard(<RestockTimes />);
  expect(
    screen.getByText("1 restock in 90 days. It takes 10 to say which days and times are best."),
  ).toBeTruthy();
});

it("can try again after it failed to load", async () => {
  const server = fakeServer();
  server.refuse("GET /api/restocks", 500, "The database is busy.");
  const user = await renderDashboard(<RestockTimes />);
  expect(screen.getByText("The database is busy.")).toBeTruthy();
  server.reply("GET /api/restocks", { items: [restock()] });
  await user.click(button("Try again"));
  expect(screen.getByText(/^1 restock in 90 days/)).toBeTruthy();
});

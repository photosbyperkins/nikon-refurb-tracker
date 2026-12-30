import { expect, names, row, test, Z6II, Z8 } from "./fixtures";

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await expect(names(page)).toHaveCount(6);
});

test("the scoreboard counts deals and filters the table", async ({ page }) => {
  const board = page.getByRole("region", { name: "Summary" });
  const hot = board.getByRole("button", { name: /50% off or more/ });
  await expect(hot).toContainText("2");
  await expect(board.getByRole("button", { name: /In stock/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );

  await hot.click();
  await expect(hot).toHaveAttribute("aria-pressed", "true");
  await expect(names(page)).toHaveText([Z6II, Z8]);

  await board.getByRole("button", { name: /Watching/ }).click();
  await expect(page.getByRole("heading", { name: "Watchlist", level: 1 })).toBeVisible();
});

test("search, filters and reset", async ({ page }) => {
  await page.keyboard.press("/");
  const search = page.getByRole("searchbox", { name: "Search deals" });
  await expect(search).toBeFocused();
  await search.fill("z 8");
  await expect(names(page)).toHaveText([Z8]);
  await search.press("Escape");
  await expect(search).toHaveValue("");
  await expect(names(page)).toHaveCount(6);

  await page.getByRole("combobox", { name: "Mount" }).selectOption("F-Mount");
  await expect(names(page)).toHaveCount(1);
  await page.getByRole("button", { name: "In stock", exact: true }).click();
  await expect(names(page)).toHaveCount(2);

  await page.getByRole("button", { name: "Reset filters" }).click();
  await expect(names(page)).toHaveCount(6);
  await expect(page.getByRole("button", { name: "Reset filters" })).toBeHidden();
});

test("a column header sorts, and says which way", async ({ page }) => {
  const header = page.getByRole("columnheader", { name: "Refurb price" });
  await header.getByRole("button").click();
  await expect(header).toHaveAttribute("aria-sort", "ascending");
  await expect(names(page).first()).toHaveText("NIKKOR Z DX 24mm f/1.7 (Refurbished)");
  await header.getByRole("button").click();
  await expect(header).toHaveAttribute("aria-sort", "descending");
  await expect(names(page).first()).toHaveText(Z8);
});

test("correcting the price new updates the discount", async ({ page }) => {
  const z8 = row(page, Z8);
  await z8.getByRole("button", { name: /Edit the new price/ }).click();
  const field = z8.getByRole("spinbutton");
  await expect(field).toBeFocused();
  await field.fill("0");
  await field.press("Enter");
  await expect(z8.getByRole("alert")).toHaveText("Enter a price above $0.");
  await field.fill("4999.95");
  await field.press("Enter");
  await expect(z8).toContainText("60%");
  await expect(z8).toContainText("Set by you");
  await expect(z8.getByRole("button", { name: /Edit the new price/ })).toBeFocused();
});

test("Escape cancels a price edit from its buttons too", async ({ page }) => {
  const z8 = row(page, Z8);
  await z8.getByRole("button", { name: /Edit the new price/ }).click();
  await z8.getByRole("spinbutton").fill("1");
  await z8.getByRole("button", { name: "Cancel" }).focus();
  await page.keyboard.press("Escape");
  await expect(z8.getByRole("spinbutton")).toBeHidden();
  await expect(z8).toContainText("$3,999.95");
});

test("history opens, reads by keyboard and gives the focus back", async ({ page }) => {
  const opener = row(page, Z6II).getByRole("button", { name: /history/ });
  await opener.click();
  const dialog = page.getByRole("dialog", { name: Z6II });
  await expect(dialog.getByRole("row")).toHaveCount(7); // The header and six days.

  await dialog.getByRole("slider", { name: /Price and stock by day/ }).focus();
  await page.keyboard.press("End");
  await expect(dialog.locator(".chart-readout")).toContainText("$1,099.95");
  await page.keyboard.press("Home");
  await expect(dialog.locator(".chart-readout")).toContainText("$1,499.95");

  await dialog.getByText("Every change").click();
  await expect(dialog.getByRole("columnheader", { name: "Usual refurb price" })).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(opener).toBeFocused();
});

test("a check reports back, and a failed one says why until the next works", async ({
  page,
  request,
}) => {
  await page.getByRole("button", { name: "Check now" }).click();
  await expect(page.getByText(/^Checked \d+ items/)).toBeVisible();

  await request.post("/__test__/fail", { data: { fail: true } });
  await page.getByRole("button", { name: "Check now" }).click();
  const banner = page.getByRole("alert").filter({ hasText: "The last check failed" });
  await expect(banner).toContainText("Nikon is not responding");

  await request.post("/__test__/fail", { data: { fail: false } });
  await banner.getByRole("button", { name: "Try again" }).click();
  await expect(banner).toBeHidden();
});

test("pause and mute show their state", async ({ page }) => {
  await page.getByRole("button", { name: "Pause" }).click();
  await expect(page.getByRole("button", { name: "Resume" })).toBeVisible();
  await expect(page.getByText("Paused")).toBeVisible();
  await page.getByRole("button", { name: "Resume" }).click();
  await expect(page.getByRole("button", { name: "Pause" })).toBeVisible();

  await page.getByRole("button", { name: "Mute" }).click();
  await expect(page.getByRole("button", { name: "Unmute" })).toBeVisible();
});

test("a check started elsewhere reaches this page", async ({ page, request }) => {
  await expect(page.getByText(/^Every \d+s$/)).toBeVisible(); // The live connection is open.
  await request.post("/api/pause");
  await expect(page.getByText("Paused")).toBeVisible();
});

test("the full catalog loads into the table, and the results export", async ({ page }) => {
  await page.getByRole("button", { name: "Load the full catalog" }).click();
  await expect(page.getByText(/^The full catalog is loaded/)).toBeVisible();
  await expect.poll(() => names(page).count()).toBeGreaterThan(200);

  const download = page.waitForEvent("download");
  await page.getByRole("link", { name: "Export CSV" }).click();
  expect((await download).suggestedFilename()).toMatch(/\.csv$/);
});

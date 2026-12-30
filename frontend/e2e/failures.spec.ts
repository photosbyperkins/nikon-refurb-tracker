import { expect, names, test, Z6II, Z8 } from "./fixtures";

test("a filter that can't load says so instead of showing the wrong list quietly", async ({
  page,
}) => {
  await page.goto("/");
  await expect(names(page)).toHaveCount(6);
  await page.route("**/api/deals?*", (route) =>
    route.fulfill({ status: 500, json: { detail: "The database is busy." } }),
  );
  await page.getByRole("combobox", { name: "Mount" }).selectOption("F-Mount");
  const banner = page.getByRole("alert").filter({ hasText: "This list may be out of date" });
  await expect(banner).toContainText("The database is busy.");

  await page.unroute("**/api/deals?*");
  await banner.getByRole("button", { name: "Try again" }).click();
  await expect(names(page)).toHaveCount(1);
  await expect(banner).toBeHidden();
});

test("a watchlist that failed to load comes back with Try again", async ({ page }) => {
  // Without live events either, or the page may recover by itself before the button is pressed.
  await page.route("**/api/events", (route) => route.abort());
  await page.route("**/api/watchlist", (route) => route.abort());
  await page.goto("/#watchlist");
  await expect(page.getByRole("heading", { name: "This didn’t load" })).toBeVisible();
  await page.unroute("**/api/watchlist");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("region", { name: "Watching" }).getByRole("row")).toHaveCount(3);
});

test("typing while settings save keeps the new text and doesn't call it saved", async ({
  page,
}) => {
  await page.goto("/#settings");
  const wait = page.getByLabel("Seconds between checks");
  await wait.fill("45");
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/api/settings", async (route) => {
    await held;
    await route.continue();
  });
  await page.getByRole("button", { name: "Save settings" }).click();
  await wait.fill("50");
  const stored = page.waitForResponse("**/api/settings");
  release();
  await stored;
  await expect(page.getByRole("button", { name: "Save settings" })).not.toHaveAttribute(
    "aria-busy",
    "true",
  );
  await expect(wait).toHaveValue("50");
  await expect(page.getByText("Saved.", { exact: true })).toBeHidden();
});

test("the focus stays somewhere useful after an action", async ({ page }) => {
  await page.goto("/");
  const row = page.getByRole("row").filter({ hasText: Z6II });
  const watch = row.getByRole("button", { name: /^Watch / });
  await watch.click();
  await expect(page.getByText(/^Watching Nikon Z 6II/)).toBeVisible();
  await expect(row.getByRole("button", { name: /watch/i })).toBeFocused();

  await page.getByRole("button", { name: "50% off or more", exact: true }).click();
  await page.getByRole("button", { name: "Reset filters" }).click();
  await expect(page.getByRole("searchbox", { name: "Search deals" })).toBeFocused();

  await page.goto("/#watchlist");
  await page.getByRole("button", { name: `Stop watching ${Z8}` }).click();
  await expect(page.getByRole("button", { name: "Watch an item" })).toBeFocused();
});

test("editing another row's price moves the focus to that row", async ({ page }) => {
  await page.goto("/");
  const edit = page.getByRole("button", { name: /Edit the new price/ });
  await edit.nth(2).click();
  await edit.first().click();
  await expect(page.getByRole("spinbutton")).toHaveCount(1);
  await expect(page.getByRole("spinbutton")).toBeFocused();
});

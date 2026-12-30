import { readFile } from "node:fs/promises";
import { expect, names, row, test, Z8 } from "./fixtures";

test("every page opens from the menu, and Back returns", async ({ page }) => {
  await page.goto("/");
  const menu = page.getByRole("navigation", { name: "Pages" });
  for (const name of ["Watchlist", "Alerts", "Settings", "Deals"]) {
    await menu.getByRole("link", { name }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(name);
    await expect(menu.getByRole("link", { name })).toHaveAttribute("aria-current", "page");
  }
  await page.goBack();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Settings");
  await page.reload();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Settings");
});

test("the theme follows the device until you choose one", async ({ page }) => {
  await page.goto("/");
  const html = page.locator("html");
  await expect(html).toHaveAttribute("data-theme", "dark");
  await page.emulateMedia({ colorScheme: "light" });
  await expect(html).toHaveAttribute("data-theme", "light");

  await page.getByRole("button", { name: "Use the dark theme" }).click();
  await expect(html).toHaveAttribute("data-theme", "dark");
  await page.reload();
  await expect(html).toHaveAttribute("data-theme", "dark");
});

test("watch an item by SKU, change its rules, then stop", async ({ page }) => {
  await page.goto("/#watchlist");
  await page.getByRole("button", { name: "Watch an item" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Nikon page address or SKU").fill("not a sku");
  await dialog.getByRole("button", { name: "Add to watchlist" }).click();
  await expect(dialog.getByRole("alert")).toContainText("valid NikonUSA product URL");

  await dialog.getByLabel("Nikon page address or SKU").fill("1781Q");
  await dialog.getByLabel("Alert at or under ($)").fill("650");
  await dialog.getByRole("button", { name: "Add to watchlist" }).click();
  await expect(dialog).toBeHidden();

  const added = page.getByRole("row").filter({ hasText: "At or under $650.00" });
  await added.getByRole("button", { name: /Edit the alert rules/ }).click();
  await dialog.getByLabel("Alert at or under ($)").fill("");
  await dialog.getByLabel("Any price drop").click();
  await dialog.getByRole("button", { name: "Save rules" }).click();
  await expect(dialog).toBeHidden();
  await expect(added).toBeHidden();

  const watching = page.getByRole("region", { name: "Watching" });
  await expect(names(page).first()).toBeVisible();
  await watching.getByRole("button", { name: `Stop watching ${Z8}` }).click();
  await expect(row(page, Z8).getByRole("button", { name: /Stop watching/ })).toBeHidden();
});

test("the catalog filters and adds to the watchlist", async ({ page }) => {
  await page.goto("/#watchlist");
  const catalog = page.getByRole("region", { name: "Catalog" });
  await expect(catalog.getByRole("status")).toHaveText(/^(\d+) of \1 items$/);
  await catalog.getByRole("searchbox").fill("180-600");
  const first = catalog.getByRole("button", { name: /^Watch / }).first();
  await first.click();
  // The same button, so the focus stays on it.
  await expect(catalog.getByRole("button", { name: /^Watching / })).toBeFocused();
});

test("alerts list what was sent, and a test joins them", async ({ page }) => {
  await page.goto("/#alerts");
  await expect(names(page)).toHaveCount(2);
  await page.getByRole("button", { name: "Send a test alert" }).click();
  await expect(page.getByText("Test alert sent: Desktop.")).toBeVisible();
  await expect(names(page)).toHaveCount(3);
});

test("settings save, and never claim to when refused", async ({ page }) => {
  await page.goto("/#settings");
  const wait = page.getByLabel("Seconds between checks");
  const save = page.getByRole("button", { name: "Save settings" });
  await wait.fill("45");
  await save.click();
  await expect(page.getByText("Saved.", { exact: true })).toBeVisible();
  await page.reload();
  await expect(wait).toHaveValue("45");

  // Past the browser's own check, to see what the server's refusal looks like.
  await page.locator("form").evaluate((form: HTMLFormElement) => (form.noValidate = true));
  await wait.fill("5");
  await expect(page.getByText("Saved.", { exact: true })).toBeHidden();
  await save.click();
  await expect(wait).toHaveAttribute("aria-invalid", "true");
  await expect(page.getByText("Some values weren’t accepted.")).toBeVisible();
  await expect(page.getByText("Saved.", { exact: true })).toBeHidden();
});

test("a backup downloads and restores", async ({ page }) => {
  await page.goto("/#settings");
  const download = page.waitForEvent("download");
  await page.getByRole("link", { name: "Download a backup" }).click();
  const path = await (await download).path();
  const backup = JSON.parse(await readFile(path, "utf8")) as { settings: object };

  const chosen = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Restore a backup" }).click();
  await (
    await chosen
  ).setFiles({
    name: "backup.json",
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify({ ...backup, settings: { ...backup.settings, poll_interval_seconds: 90 } }),
    ),
  });
  await expect(page.getByText(/^Restored 2 watchlist items/)).toBeVisible();
  await expect(page.getByLabel("Seconds between checks")).toHaveValue("90");
});

import { expect, names, row, test, Z6II } from "./fixtures";

test("nothing runs off the side of a phone", async ({ page }) => {
  for (const name of ["deals", "watchlist", "alerts", "settings"]) {
    await page.goto(`/#${name}`);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    if (name !== "settings") await expect(names(page).first()).toBeVisible();
    const extra = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(extra, `${name} scrolls sideways`).toBeLessThanOrEqual(0);
  }
});

test("rows are cards that name their values, and the menu is at the bottom", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("thead")).toBeHidden();
  const card = page.locator("tbody tr").first();
  await expect(card.locator('td[data-label="Refurb price"]')).toContainText("$1,099.95");

  const menu = await page.getByRole("navigation", { name: "Pages" }).boundingBox();
  const height = page.viewportSize()?.height ?? 0;
  expect((menu?.y ?? 0) + (menu?.height ?? 0)).toBeCloseTo(height, 0);
});

test("history fits the screen and answers a tap", async ({ page }) => {
  await page.goto("/");
  await row(page, Z6II)
    .or(page.locator("tbody tr").filter({ hasText: Z6II }))
    .first()
    .getByRole("button", { name: /history/ })
    .click();
  const dialog = page.getByRole("dialog");
  const chart = dialog.getByRole("slider");
  await chart.click({ position: { x: 90, y: 100 } });
  await expect(dialog.locator(".chart-readout")).toContainText("in stock");
});

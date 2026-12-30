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
  const card = page.locator("tbody tr").first();
  await expect(card.locator('td[data-label="Refurb price"]')).toContainText("$1,099.95");

  const menu = await page.getByRole("navigation", { name: "Pages" }).boundingBox();
  const height = page.viewportSize()?.height ?? 0;
  expect((menu?.y ?? 0) + (menu?.height ?? 0)).toBeCloseTo(height, 0);
});

test("cards still tell screen readers which column each value is in", async ({ page }) => {
  const actions = "Actions";
  const columns = {
    deals: ["Item", "Stock", "Refurb price", "Price new", "Off", actions],
    watchlist: ["Item", "Stock", "Refurb price", "Price new", "Alerts", actions],
    alerts: ["Item", "Reason", "Price then", "Sent to", "When", actions],
  };
  for (const [name, expected] of Object.entries(columns)) {
    await page.goto(`/#${name}`);
    const table = page.getByRole("table").first();
    const card = table.getByRole("row").nth(1);
    await expect(card).toHaveCSS("display", "block"); // It is a card, not a table row.
    await expect(table.getByRole("columnheader")).toHaveCount(expected.length);
    for (const [index, column] of expected.entries()) {
      const header = table.getByRole("columnheader").nth(index);
      await expect(header).toHaveAccessibleName(column);
      const cell = card.getByRole("cell").nth(index);
      const label = await cell.getAttribute("data-label");
      if (label !== null) {
        expect(label).toBe(column);
        // The visible label is for the eye only, or the column would be read out twice.
        await expect(cell).not.toHaveAccessibleName(new RegExp(`^${column}`));
      }
    }
    await expect(card.getByRole("cell")).toHaveCount(expected.length);
  }
});

test("cards have no sort buttons to land on out of sight", async ({ page }) => {
  await page.goto("/");
  await expect(names(page).first()).toBeVisible();
  await expect(page.locator("thead").getByRole("button")).toHaveCount(0);
  await page.getByLabel("Sort by").selectOption({ label: "Price: low to high" });
  await expect(page.getByRole("columnheader", { name: "Refurb price" })).toHaveAttribute(
    "aria-sort",
    "ascending",
  );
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

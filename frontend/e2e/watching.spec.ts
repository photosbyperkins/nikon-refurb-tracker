import { expect, names, row, test, Z8 } from "./fixtures";

const D850 = "Nikon D850 DSLR Body (Refurbished)";
const ZF = "Nikon Z f Mirrorless Body (Refurbished)";

test("items that cost less new are marked, and can be hidden", async ({ page }) => {
  await page.goto("/");
  const d850 = row(page, D850);
  await expect(d850).toContainText("New costs $50.00 less");
  await expect(d850).toContainText("$1,749.95 today, on back order");
  await expect(row(page, Z8)).toContainText("$3,399.95 today");
  await expect(row(page, Z8)).not.toContainText("New costs");

  await page.getByRole("button", { name: "Cheaper than new" }).click();
  await expect(d850).toBeHidden();
  await expect(row(page, Z8)).toBeVisible();
});

test("a rule is added, counts what fits, changes and goes", async ({ page }) => {
  await page.goto("/#watchlist");
  const rules = page.getByRole("region", { name: "Rules" });
  await expect(rules.getByRole("row", { name: /up to \$500/ })).toContainText("1");

  await rules.getByRole("button", { name: "Add a rule" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Save the rule" }).click();
  await expect(dialog.getByRole("alert")).toHaveText("Set at least one condition.");
  await dialog.getByLabel("Words in the name").fill("body nikon");
  await dialog.getByLabel("At or under ($)").fill("1999.95");
  await dialog.getByRole("button", { name: "Save the rule" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText("Saved the rule. 3 items in stock fit it now.")).toBeVisible();

  const added = rules.getByRole("row", { name: /body nikon/ });
  await added.getByRole("button", { name: /^Edit the rule/ }).click();
  await dialog.getByLabel("At least this much off new (%)").fill("50");
  await dialog.getByLabel("Name", { exact: true }).fill("Half-price bodies");
  await dialog.getByRole("button", { name: "Save the rule" }).click();
  const renamed = rules.getByRole("row", { name: /Half-price bodies/ });
  await expect(renamed).toContainText("50% off or more");
  await page.reload();
  await renamed.getByRole("button", { name: "Remove the rule Half-price bodies" }).click();
  await expect(renamed).toBeHidden();
  await expect(rules.getByRole("button", { name: "Add a rule" })).toBeFocused();
});

test("restocks show their pattern, and each item’s own", async ({ page }) => {
  await page.goto("/#watchlist");
  const times = page.getByRole("region", { name: "When items come back" });
  await expect(times).toContainText("12 restocks in 90 days. Most came on Tuesdays");
  await expect(times).toContainText("between 9 AM and noon");
  await expect(
    times.getByRole("row", { name: /^Tuesday/ }).getByRole("cell", { name: "9" }),
  ).toBeVisible();

  await row(page, ZF)
    .first()
    .getByRole("button", { name: /history/ })
    .click();
  const dialog = page.getByRole("dialog", { name: ZF });
  await expect(dialog).toContainText("Restocks usually last5 hours");
  await dialog.getByText("Restocks", { exact: true }).click();
  await expect(dialog.getByRole("row")).toHaveCount(7); // The header and six restocks.
});

test("snoozing an item, then ending it", async ({ page }) => {
  await page.goto("/#alerts");
  await row(page, Z8)
    .getByRole("button", { name: /^Snooze/ })
    .click();
  await page.getByRole("dialog").getByRole("button", { name: "For a week" }).click();
  const snoozed = page.getByRole("region", { name: "Snoozed" });
  await expect(snoozed).toContainText(Z8);
  await expect(row(page, Z8).getByRole("button", { name: /^Snooze/ })).toBeHidden();
  await page.reload();
  await snoozed.getByRole("button", { name: /^End the snooze/ }).click();
  await expect(snoozed).toBeHidden();
  await expect(names(page)).toHaveCount(2);
});

test("quiet hours and start at login are kept", async ({ page }) => {
  await page.goto("/#settings");
  const quiet = page.getByRole("switch", { name: "Use quiet hours" });
  const login = page.getByRole("switch", { name: "Start at login" });
  await quiet.check();
  await page.getByLabel("From").fill("00:00");
  await page.getByLabel("Until").fill("23:59");
  await login.check();
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect(page.getByText("Saved.", { exact: true })).toBeVisible();
  await expect(page.getByText("Quiet until 11:59 PM")).toBeVisible();

  await page.reload();
  await expect(quiet).toBeChecked();
  await expect(login).toBeChecked();
  await expect(page.getByLabel("From")).toHaveValue("00:00");
});

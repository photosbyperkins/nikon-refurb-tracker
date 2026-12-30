import AxeBuilder from "@axe-core/playwright";
import { expect, names, test } from "./fixtures";

for (const theme of ["dark", "light"] as const) {
  test(`no accessibility problems in the ${theme} theme`, async ({ page }) => {
    test.slow(); // Six scans, which take long on a busy computer.
    await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
    const problems: string[] = [];
    const scan = async (where: string) => {
      const { violations } = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
        .analyze();
      for (const { id, nodes } of violations) {
        problems.push(`${where}: ${id}: ${nodes.map((node) => node.target.join(" ")).join(", ")}`);
      }
    };

    for (const name of ["deals", "watchlist", "alerts", "settings"]) {
      await page.goto(`/#${name}`);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      if (name === "settings")
        await expect(page.getByLabel("Seconds between checks")).toBeVisible();
      else await expect(names(page).first()).toBeVisible();
      if (name === "watchlist") await page.getByRole("searchbox").fill("180-600"); // Not all of them.
      await scan(name);
    }

    await page.goto("/#deals");
    await page
      .getByRole("button", { name: /history/ })
      .first()
      .click();
    await expect(page.getByRole("dialog").getByRole("slider")).toBeVisible();
    await scan("history");

    await page.goto("/#watchlist");
    await page.getByRole("button", { name: "Add a rule" }).click();
    await expect(page.getByRole("dialog", { name: "Watch by rule" })).toBeVisible();
    await scan("rule");
    expect(problems).toEqual([]);
  });
}

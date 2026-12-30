import { screen, within } from "@testing-library/react";
import { expect, it } from "vitest";
import { button, renderDashboard } from "../test/dashboard";
import { fakeServer, watchRule } from "../test/fakeServer";
import { RuleList } from "./RuleList";

const dialog = () => within(screen.getByRole("dialog"));
const changes = (server: ReturnType<typeof fakeServer>) =>
  server.requests.filter((request) => request.method !== "GET");

it("adds a rule from its conditions and shows how many items fit", async () => {
  const server = fakeServer();
  const user = await renderDashboard(<RuleList />);
  expect(screen.getByRole("heading", { name: "No rules yet" })).toBeTruthy();
  await user.click(button("Add a rule"));

  await user.click(dialog().getByRole("button", { name: "Save the rule" }));
  expect(dialog().getByRole("alert").textContent).toBe("Set at least one condition.");
  expect(changes(server)).toEqual([]);

  const rule = watchRule({ mount: "Z-Mount FX", search: "2.8" });
  server.reply("POST /api/watch-rules", rule);
  server.reply("GET /api/watch-rules", { items: [rule] });
  await user.type(dialog().getByRole("textbox", { name: "Words in the name" }), " 2.8 ");
  await user.selectOptions(dialog().getByRole("combobox", { name: "Category" }), rule.category);
  await user.selectOptions(dialog().getByRole("combobox", { name: "Mount" }), "Z-Mount FX");
  await user.type(dialog().getByRole("spinbutton", { name: "At or under ($)" }), "500");
  await user.click(dialog().getByRole("button", { name: "Save the rule" }));

  expect(changes(server)).toEqual([
    {
      method: "POST",
      path: "/api/watch-rules",
      body: {
        name: "",
        search: "2.8",
        category: rule.category,
        mount: "Z-Mount FX",
        max_price_dollars: 500,
        min_discount_pct_msrp: null,
        enabled: true,
      },
    },
  ]);
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.getByText("Saved the rule. 3 items in stock fit it now.")).toBeTruthy();
  const row = within(screen.getByRole("row", { name: /up to \$500/ }));
  expect(row.getAllByRole("listitem").map((item) => item.textContent)).toEqual([
    "“2.8” in the name",
    "NIKKOR Z Lenses & Teleconverters",
    "Z-Mount FX",
    "At or under $500.00",
  ]);
  expect(row.getByRole("cell", { name: "3" })).toBeTruthy();
});

it("changes a rule, and keeps the dialog open when that is refused", async () => {
  const server = fakeServer();
  const rule = watchRule({ id: 7, name: "Cheap lenses", title: "Cheap lenses" });
  server.reply("GET /api/watch-rules", { items: [rule] });
  const user = await renderDashboard(<RuleList />);
  await user.click(button("Edit the rule Cheap lenses"));
  const price = dialog().getByRole<HTMLInputElement>("spinbutton", { name: "At or under ($)" });
  expect(price.value).toBe("500");
  await user.clear(price);
  await user.type(price, "400");
  server.refuse("PUT /api/watch-rules/7", 404, "That rule is gone. It may have been removed.");
  await user.click(dialog().getByRole("button", { name: "Save the rule" }));
  expect(dialog().getByRole("alert").textContent).toMatch(/^That rule is gone/);

  server.reply("PUT /api/watch-rules/7", { ...rule, max_price_dollars: 400, matching_now: 1 });
  await user.click(dialog().getByRole("button", { name: "Save the rule" }));
  expect(changes(server).at(-1)?.body).toMatchObject({
    name: "Cheap lenses",
    max_price_dollars: 400,
  });
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.getByText("Saved the rule. 1 item in stock fit it now.")).toBeTruthy();
});

it("removes a rule and leaves the focus somewhere useful", async () => {
  const server = fakeServer();
  server.reply("GET /api/watch-rules", { items: [watchRule({ id: 7 })] });
  const user = await renderDashboard(<RuleList />);
  server.reply("DELETE /api/watch-rules/7", { deleted: true });
  server.reply("GET /api/watch-rules", { items: [] });
  await user.click(button(/^Remove the rule/));
  expect(changes(server)).toEqual([{ method: "DELETE", path: "/api/watch-rules/7" }]);
  expect(screen.getByRole("heading", { name: "No rules yet" })).toBeTruthy();
  expect(document.activeElement).toBe(button("Add a rule"));
});

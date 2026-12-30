import { screen, within } from "@testing-library/react";
import { expect, it } from "vitest";
import type { CatalogItem, WatchlistItem } from "../api/types";
import { button, renderDashboard } from "../test/dashboard";
import { fakeServer, watchItem, status } from "../test/fakeServer";
import { WatchlistPage } from "./WatchlistPage";

const body: CatalogItem = {
  sku: "1695B",
  product_key: "1695Q",
  slug: "z-8-refurbished",
  label: "Nikon Z 8",
  category: "Mirrorless Cameras (Z Series)",
  mount_system: "Z-Mount FX",
  refurb_dollars: 1800,
  msrp_dollars: 4000,
  discount_pct_vs_msrp: 55,
  is_on_stock: true,
  qty: 6,
};
const lens: CatalogItem = {
  sku: "2010B",
  product_key: "2010Q",
  slug: "z-50-refurbished",
  label: "NIKKOR Z 50mm",
  category: "Lenses",
  mount_system: "Z-Mount FX",
  refurb_dollars: 400,
  msrp_dollars: 500,
  discount_pct_vs_msrp: 20,
  is_on_stock: true,
  qty: 2,
};
const soldOut: CatalogItem = {
  ...body,
  sku: "1761Q",
  product_key: "1761Q",
  slug: "z-f-refurbished",
  label: "Nikon Z f",
  is_on_stock: false,
  qty: 0,
  refurb_dollars: 1000,
  msrp_dollars: 2000,
  discount_pct_vs_msrp: 50,
};
function watchlist(items: WatchlistItem[], presets: CatalogItem[] = []) {
  return { items, presets, preset_categories: [body.category, lens.category] };
}
const watching = () => within(screen.getByRole("region", { name: "Watching" }));
const catalog = () => within(screen.getByRole("region", { name: "Catalog" }));

async function openList(items: WatchlistItem[] = [], presets: CatalogItem[] = []) {
  const server = fakeServer();
  server.reply("GET /api/watchlist", watchlist(items, presets));
  server.reply("GET /api/status", status({ global_discount_threshold_pct: 55 }));
  const user = await renderDashboard(<WatchlistPage />);
  return { server, user };
}

it("shows live stock, prices and rules, and links unchecked items to their product pages", async () => {
  await openList([
    watchItem({ max_price_dollars: 1600 }),
    watchItem({
      sku: "1761Q",
      product_key: "1761Q",
      slug: "z-f-refurbished",
      label: "Nikon Z f",
      live_variant: null,
    }),
  ]);
  const live = within(watching().getByRole("row", { name: /Nikon Z 8/ }));
  expect(live.getByRole("cell", { name: "6 in stock" })).toBeTruthy();
  expect(live.getByRole("cell", { name: "$1,800.00" })).toBeTruthy();
  expect(live.getByRole("cell", { name: "$4,000.00 55% off" })).toBeTruthy();
  expect(live.getAllByRole("listitem").map((item) => item.textContent)).toEqual([
    "At or under $1,600.00",
    "50% off or more",
    "Restock",
    "Any price drop",
  ]);
  const pending = within(watching().getByRole("row", { name: /Nikon Z f/ }));
  expect(pending.getByRole("link", { name: "Nikon Z f" }).getAttribute("href")).toBe(
    "https://www.nikonusa.com/p/z-f-refurbished/1761Q/overview",
  );
  expect(pending.getByText("Not checked yet")).toBeTruthy();
});

it("adds a SKU with a trimmed name, a price limit and no percentage rule", async () => {
  const { server, user } = await openList();
  expect(watching().getByRole("heading", { name: "You aren’t watching anything" })).toBeTruthy();
  await user.click(button("Watch an item"));
  const dialog = within(screen.getByRole("dialog", { name: "Watch an item" }));
  await user.type(dialog.getByRole("textbox", { name: "Nikon page address or SKU" }), " 1695B ");
  await user.type(dialog.getByRole("textbox", { name: "Name" }), " Travel kit ");
  // Powers of two in cents pass happy-dom’s floating-point step check for step="0.01".
  await user.type(dialog.getByRole("spinbutton", { name: /at or under/ }), "1310.72");
  await user.clear(dialog.getByRole("spinbutton", { name: /this much off/ }));
  await user.click(dialog.getByRole("switch", { name: "Open the Nikon page" }));
  const item = watchItem({
    label: "Travel kit",
    max_price_dollars: 1310.72,
    min_discount_pct_msrp: null,
    auto_open_browser: true,
  });
  server.reply("POST /api/watchlist", item);
  server.reply("GET /api/watchlist", watchlist([item]));
  await user.click(button("Add to watchlist"));
  expect(server.requests.filter((r) => r.method === "POST")).toEqual([
    {
      method: "POST",
      path: "/api/watchlist",
      body: {
        url_or_sku: "1695B",
        label: "Travel kit",
        max_price_dollars: 1310.72,
        min_discount_pct_msrp: null,
        notify_on_restock: true,
        notify_on_price_drop: true,
        auto_open_browser: true,
      },
    },
  ]);
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(watching().getByRole("link", { name: "Travel kit" })).toBeTruthy();
  expect(watching().getByText("At or under $1,310.72")).toBeTruthy();
  expect(screen.getByText("Added to your watchlist.")).toBeTruthy();
});

it("edits rules on the existing SKU, leaving a switched-off rule off", async () => {
  const { server, user } = await openList([watchItem({ max_price_dollars: 1200, enabled: false })]);
  await user.click(button("Edit the alert rules for Nikon Z 8"));
  const dialog = within(screen.getByRole("dialog", { name: "Edit alert rules" }));
  const limit = dialog.getByRole<HTMLInputElement>("spinbutton", { name: /at or under/ });
  expect(limit.valueAsNumber).toBe(1200);
  await user.clear(limit);
  const off = dialog.getByRole("spinbutton", { name: /this much off/ });
  await user.clear(off);
  await user.type(off, "60");
  await user.click(dialog.getByRole("switch", { name: "Back in stock" }));
  await user.click(dialog.getByRole("switch", { name: "Any price drop" }));
  const revised = watchItem({
    min_discount_pct_msrp: 60,
    notify_on_restock: false,
    notify_on_price_drop: false,
  });
  server.reply("POST /api/watchlist", revised);
  server.reply("GET /api/watchlist", watchlist([revised]));
  await user.click(button("Save rules"));
  expect(server.requests.filter((r) => r.method === "POST")).toEqual([
    {
      method: "POST",
      path: "/api/watchlist",
      body: {
        sku: "1695B",
        product_key: "1695Q",
        slug: "z-8-refurbished",
        label: "Nikon Z 8",
        max_price_dollars: null,
        min_discount_pct_msrp: 60,
        notify_on_restock: false,
        notify_on_price_drop: false,
        auto_open_browser: false,
        enabled: false,
      },
    },
  ]);
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(watching().getByRole("listitem").textContent).toBe("60% off or more");
});

it("keeps a refused entry open with the typed values and a retry button", async () => {
  const { server, user } = await openList();
  server.refuse("POST /api/watchlist", 400, "Could not find this camera.");
  await user.click(button("Watch an item"));
  await user.type(screen.getByRole("textbox", { name: "Nikon page address or SKU" }), "1761");
  await user.type(screen.getByRole("textbox", { name: "Name" }), "Trip");
  await user.type(screen.getByRole("spinbutton", { name: /at or under/ }), "655.36");
  await user.click(button("Add to watchlist"));
  const dialog = within(screen.getByRole("dialog", { name: "Watch an item" }));
  expect(dialog.getByRole("alert").textContent).toBe("Could not find this camera.");
  expect(
    dialog.getByRole<HTMLInputElement>("textbox", { name: "Nikon page address or SKU" }).value,
  ).toBe("1761");
  expect(dialog.getByRole<HTMLInputElement>("textbox", { name: "Name" }).value).toBe("Trip");
  expect(dialog.getByRole<HTMLInputElement>("spinbutton", { name: /at or under/ }).value).toBe(
    "655.36",
  );
  expect(button("Add to watchlist").getAttribute("aria-busy")).not.toBe("true");
  expect(screen.queryByText("Added to your watchlist.")).toBeNull();
});

it("keeps changes to existing rules after a refusal and allows retrying", async () => {
  const { server, user } = await openList([watchItem()]);
  await user.click(button("Edit the alert rules for Nikon Z 8"));
  const discount = screen.getByRole("spinbutton", { name: /this much off/ });
  await user.clear(discount);
  await user.type(discount, "65");
  await user.click(screen.getByRole("switch", { name: "Back in stock" }));
  server.refuse("POST /api/watchlist", 503, "Watchlist is busy.");
  await user.click(button("Save rules"));
  const dialog = within(screen.getByRole("dialog", { name: "Edit alert rules" }));
  expect(dialog.getByRole("alert").textContent).toBe("Watchlist is busy.");
  expect(
    dialog.getByRole<HTMLInputElement>("spinbutton", { name: /this much off/ }).valueAsNumber,
  ).toBe(65);
  expect(dialog.getByRole("switch", { name: "Back in stock", checked: false })).toBeTruthy();
  expect(watching().getByText("50% off or more")).toBeTruthy();
  const revised = watchItem({ min_discount_pct_msrp: 65, notify_on_restock: false });
  server.reply("POST /api/watchlist", revised);
  server.reply("GET /api/watchlist", watchlist([revised]));
  await user.click(button("Save rules"));
  const attempts = server.requests.filter((r) => r.method === "POST");
  expect(attempts).toHaveLength(2);
  expect(attempts[1]).toEqual(attempts[0]);
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(watching().getByText("65% off or more")).toBeTruthy();
});

it("removes a watch and offers it again in the catalog", async () => {
  const { server, user } = await openList([watchItem()], [body]);
  expect(catalog().getByRole("button", { name: /^Watching / })).toBeTruthy();
  server.reply("DELETE /api/watchlist/1695B", { deleted: true });
  server.reply("GET /api/watchlist", watchlist([], [body]));
  await user.click(button("Stop watching Nikon Z 8"));
  expect(server.requests).toContainEqual({ method: "DELETE", path: "/api/watchlist/1695B" });
  expect(watching().queryByRole("link", { name: "Nikon Z 8" })).toBeNull();
  expect(catalog().getByRole("button", { name: "Watch Nikon Z 8" })).toBeTruthy();
  expect(screen.getByText("Stopped watching Nikon Z 8.")).toBeTruthy();
});

it("combines category and search filters in the catalog", async () => {
  const { user } = await openList([], [body, lens, soldOut]);
  const list = catalog();
  await user.selectOptions(list.getByRole("combobox", { name: "Category" }), body.category);
  expect(list.getByRole("status").textContent).toBe("2 of 3 items");
  expect(list.queryByRole("link", { name: lens.label })).toBeNull();
  const search = list.getByRole("searchbox", { name: "Search the catalog" });
  await user.type(search, "1761q");
  expect(list.getByRole("status").textContent).toBe("1 of 3 items");
  expect(list.getByRole("link", { name: "Nikon Z f" })).toBeTruthy();
  await user.clear(search);
  await user.type(search, "50mm");
  expect(list.getByRole("heading", { name: "Nothing matches" })).toBeTruthy();
  await user.keyboard("{Escape}");
  expect(list.getByRole("status").textContent).toBe("2 of 3 items");
});

it.each([
  ["In stock", ["Nikon Z 8", "NIKKOR Z 50mm"]],
  ["Out of stock", ["Nikon Z f"]],
  ["55% off or more", ["Nikon Z 8"]],
] as const)("filters catalog stock by %s", async (label, names) => {
  const { user } = await openList([], [body, lens, soldOut]);
  const list = catalog();
  await user.selectOptions(
    list.getByRole("combobox", { name: "Stock" }),
    list.getByRole("option", { name: label }),
  );
  expect(list.getAllByRole("link").map((link) => link.textContent)).toEqual(names);
});

it("watches an out-of-stock item from the catalog and opens its rules from Watching", async () => {
  const { server, user } = await openList([], [soldOut]);
  const item = watchItem({
    sku: "1761Q",
    slug: soldOut.slug,
    product_key: "1761Q",
    label: soldOut.label,
    live_variant: null,
  });
  server.reply("POST /api/watchlist", item);
  server.reply("GET /api/watchlist", watchlist([item], [soldOut]));
  await user.click(button("Watch Nikon Z f"));
  expect(server.requests).toContainEqual({
    method: "POST",
    path: "/api/watchlist",
    body: {
      sku: "1761Q",
      product_key: "1761Q",
      slug: "z-f-refurbished",
      label: "Nikon Z f",
      max_price_dollars: null,
      min_discount_pct_msrp: 50,
      notify_on_restock: true,
      notify_on_price_drop: true,
      auto_open_browser: false,
    },
  });
  expect(watching().getByRole("link", { name: "Nikon Z f" })).toBeTruthy();
  await user.click(catalog().getByRole("button", { name: /^Watching / }));
  expect(screen.getByRole("dialog", { name: "Edit alert rules" }).textContent).toContain(
    "Nikon Z f",
  );
});

it("finds new pages and refreshes the catalog", async () => {
  const { server, user } = await openList([], [body]);
  server.reply("POST /api/discover-oos", { discovered_count: 1 });
  server.reply("GET /api/watchlist", watchlist([], [body, lens]));
  await user.click(button("Find new pages"));
  expect(server.requests).toContainEqual({ method: "POST", path: "/api/discover-oos" });
  expect(screen.getByText("Found 1 refurbished item on Nikon’s site.")).toBeTruthy();
  expect(catalog().getByRole("link", { name: lens.label })).toBeTruthy();
});

it("adds all catalog items to Deals", async () => {
  const { server, user } = await openList([], [body, lens]);
  server.reply("POST /api/seed-catalog", { seeded_count: 2, total_catalog_count: 24 });
  await user.click(button("Add all to Deals"));
  expect(server.requests).toContainEqual({ method: "POST", path: "/api/seed-catalog" });
  expect(screen.getByText("Added 2 items to Deals.")).toBeTruthy();
});

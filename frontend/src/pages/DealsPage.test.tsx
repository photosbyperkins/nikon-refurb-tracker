import { act, screen, within } from "@testing-library/react";
import { expect, it } from "vitest";
import type { DealsResponse, TrackerStatus } from "../api/types";
import { advance, button, renderDashboard } from "../test/dashboard";
import { deal, fakeServer, status, watchItem } from "../test/fakeServer";
import { DealsPage } from "./DealsPage";

const defaults = {
  sub_50_only: "false",
  atl_only: "false",
  in_stock_only: "true",
  extra_sale_only: "false",
  cheaper_than_new_only: "false",
  category: "ALL",
  mount: "ALL",
  sort_by: "discount_desc",
};
const results: DealsResponse = {
  count: 1,
  total_count: 24,
  threshold_pct: 50,
  categories: ["Film cameras"],
  mounts: ["Z-Mount FX"],
  items: [deal()],
};
type Server = ReturnType<typeof fakeServer>;
const queries = (server: Server) => server.requests.filter((r) => r.path.startsWith("/api/deals?"));

function expectDeals(server: Server, changes: Partial<typeof defaults> & { q?: string } = {}) {
  const query = new URLSearchParams({ ...defaults, ...changes });
  expect(queries(server).at(-1)).toEqual({ method: "GET", path: "/api/deals?" + query });
  expect(screen.getByRole("link", { name: "Export CSV" }).getAttribute("href")).toBe(
    "/api/deals/export.csv?" + query,
  );
}
async function openDeals(data: Partial<DealsResponse> = {}, scanner: Partial<TrackerStatus> = {}) {
  const server = fakeServer();
  server.reply("GET /api/status", status(scanner));
  server.reply("GET /api/deals", { ...results, ...data });
  const user = await renderDashboard(<DealsPage />);
  return { server, user };
}
const menu = (name: string) => screen.getByRole("combobox", { name });
const search = () => screen.getByRole<HTMLInputElement>("searchbox", { name: "Search deals" });
const editName = "Edit the new price of Nikon Z 8";
const price = () =>
  screen.getByRole<HTMLInputElement>("spinbutton", { name: "New price of Nikon Z 8, in dollars" });

it("loads in-stock deals, prices, savings and a matching export", async () => {
  const { server } = await openDeals();
  expectDeals(server);
  const section = within(screen.getByRole("region", { name: "Results" }));
  expect(section.getByRole("status").textContent).toBe("1 of 24 items");
  const row = within(section.getByRole("row", { name: /Nikon Z 8/ }));
  expect(row.getByRole("link", { name: "Buy Nikon Z 8" }).getAttribute("href")).toBe(
    deal().product_url,
  );
  expect(row.getByRole("cell", { name: "6 in stock" })).toBeTruthy();
  expect(row.getByRole("cell", { name: "$1,800.00" })).toBeTruthy();
  expect(row.getByText("From new SKU 1695")).toBeTruthy();
  expect(row.getByRole("cell", { name: "55% Save $2,200.00" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Reset filters" })).toBeNull();
});

it("combines the mount and a server-supplied category", async () => {
  const { server, user } = await openDeals();
  await user.selectOptions(menu("Mount"), "Z-Mount FX");
  expectDeals(server, { mount: "Z-Mount FX" });
  await user.selectOptions(menu("Category"), "Film cameras");
  expectDeals(server, { mount: "Z-Mount FX", category: "Film cameras" });
});

it.each([
  ["Mirrorless", "Mirrorless Cameras (Z Series)"],
  ["Z lenses", "NIKKOR Z Lenses & Teleconverters"],
  ["DSLRs", "DSLR Cameras"],
  ["F lenses", "F-Mount DSLR Lenses (AF-S / AF-P / PC)"],
  ["Adapters", "Adapters & Accessories (FTZ)"],
  ["Sport optics", "Sport Optics (Binoculars, Rangefinders, Fieldscopes)"],
])("selects %s from quick categories and returns to all gear", async (label, category) => {
  const { server, user } = await openDeals();
  await user.click(button(label));
  expectDeals(server, { category });
  expect(button(label).getAttribute("aria-pressed")).toBe("true");
  expect(screen.getByRole("option", { name: category, selected: true })).toBeTruthy();
  await user.click(button("All gear"));
  expectDeals(server);
});

it.each([
  ["45% off or more", { sub_50_only: "true" }],
  ["All-time low", { atl_only: "true" }],
  ["In stock", { in_stock_only: "false" }],
  ["Extra promo", { extra_sale_only: "true" }],
] as const)("toggles the %s filter both ways", async (label, change) => {
  const { server, user } = await openDeals(
    { threshold_pct: 45 },
    { global_discount_threshold_pct: 45 },
  );
  const filters = within(screen.getByRole("group", { name: "Show only" }));
  const chip = filters.getByRole("button", { name: label });
  await user.click(chip);
  expectDeals(server, change);
  expect(chip.getAttribute("aria-pressed")).toBe(String(label !== "In stock"));
  await user.click(chip);
  expectDeals(server);
});

it.each([
  [/4 50% off or more Best is 55% off/, "50% off or more", { sub_50_only: "true" }],
  [/13 In stock Of 24 tracked/, "In stock", { in_stock_only: "false" }],
  [/2 Extra promo 1 at an all-time low/, "Extra promo", { extra_sale_only: "true" }],
] as const)("keeps the scoreboard and the %s filter in sync", async (name, label, change) => {
  const { server, user } = await openDeals();
  const score = within(screen.getByRole("region", { name: "Summary" })).getByRole("button", {
    name,
  });
  await user.click(score);
  expectDeals(server, change);
  expect(button(label).getAttribute("aria-pressed")).toBe(String(label !== "In stock"));
  await user.click(button(label));
  expectDeals(server);
  expect(score.getAttribute("aria-pressed")).toBe(String(label === "In stock"));
});

it("opens the watchlist from its score", async () => {
  const { user } = await openDeals();
  const old = window.location.hash;
  try {
    await user.click(button(/0 Watching Open the watchlist/));
    expect(window.location.hash).toBe("#watchlist");
  } finally {
    window.location.hash = old;
  }
});

it("sorts by every header, cycles the available orders and updates the sort menu", async () => {
  const { server, user } = await openDeals();
  for (const [name, sort, label, direction] of [
    ["Item", "name_asc", "Name: A to Z", "ascending"],
    ["Stock", "velocity_desc", "Selling fastest", "descending"],
    ["Stock", "stock_desc", "Most in stock", "descending"],
    ["Refurb price", "price_asc", "Price: low to high", "ascending"],
    ["Refurb price", "price_desc", "Price: high to low", "descending"],
    ["Off", "discount_desc", "Biggest % off", "descending"],
    ["Off", "savings_desc", "Biggest savings", "descending"],
  ] as const) {
    await user.click(button(name));
    expectDeals(server, { sort_by: sort });
    expect(screen.getByRole("columnheader", { name }).getAttribute("aria-sort")).toBe(direction);
    expect(
      within(menu("Sort by")).getByRole("option", { name: label, selected: true }),
    ).toBeTruthy();
  }
});

it("sends the sort menu choice while retaining the current filters", async () => {
  const { server, user } = await openDeals();
  await user.click(button("Extra promo"));
  const sort = menu("Sort by");
  for (const [label, key] of [
    ["Biggest savings", "savings_desc"],
    ["Selling fastest", "velocity_desc"],
    ["Most in stock", "stock_desc"],
    ["Price: low to high", "price_asc"],
    ["Price: high to low", "price_desc"],
    ["Name: A to Z", "name_asc"],
    ["Biggest % off", "discount_desc"],
  ] as const) {
    await user.selectOptions(sort, within(sort).getByRole("option", { name: label }));
    expectDeals(server, { sort_by: key, extra_sale_only: "true" });
  }
});

it("resets the search, menus and chips to the starting query", async () => {
  const { server, user } = await openDeals();
  await user.type(search(), "Z 8");
  await advance(150);
  await user.selectOptions(menu("Mount"), "Z-Mount FX");
  await user.click(button("Mirrorless"));
  await user.click(button("In stock"));
  await user.click(button("Item"));
  expectDeals(server, {
    q: "Z 8",
    mount: "Z-Mount FX",
    category: "Mirrorless Cameras (Z Series)",
    in_stock_only: "false",
    sort_by: "name_asc",
  });
  await user.click(button("Reset filters"));
  await advance(150);
  expectDeals(server);
  expect(search().value).toBe("");
  expect(screen.getByRole("option", { name: "All mounts", selected: true })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Reset filters" })).toBeNull();
});

it("focuses search on slash, allows typing a slash, and clears and blurs on Escape", async () => {
  const { server, user } = await openDeals();
  const start = queries(server).length;
  await user.keyboard("/");
  expect(document.activeElement).toBe(search());
  await user.keyboard(" 24/70 ");
  await advance(149);
  expect(queries(server)).toHaveLength(start);
  await advance(1);
  expect(queries(server)).toHaveLength(start + 1);
  expectDeals(server, { q: "24/70" });
  await user.keyboard("{Escape}");
  expect(search().value).toBe("");
  expect(document.activeElement).not.toBe(search());
  await advance(150);
  expectDeals(server);
});

async function editPrice(value: string) {
  const { user, server } = await openDeals();
  await user.click(button(editName));
  expect(price().valueAsNumber).toBe(4000);
  await user.clear(price());
  await user.type(price(), value);
  return { user, server };
}

it("saves cents for the right SKU, refreshes the price source and restores focus", async () => {
  const { server, user } = await editPrice("3699.95");
  const revised = deal({ msrp_source: "manual", msrp_dollars: 3699.95 });
  server.reply("POST /api/deals/1695B/msrp", revised);
  server.reply("GET /api/deals", { ...results, items: [revised] });
  await user.click(button("Save"));
  expect(server.requests.filter((r) => r.method === "POST")).toEqual([
    { method: "POST", path: "/api/deals/1695B/msrp", body: { msrp_dollars: 3699.95 } },
  ]);
  expect(screen.getByText("1695B’s new price is now $3,699.95.")).toBeTruthy();
  expect(screen.getByText("$3,699.95")).toBeTruthy();
  expect(screen.getByText("Set by you")).toBeTruthy();
  expect(document.activeElement).toBe(button(editName));
});

it("rejects a zero price before submitting and focuses its error", async () => {
  const { server, user } = await editPrice("0");
  await user.click(button("Save"));
  expect(price().getAttribute("aria-invalid")).toBe("true");
  expect(price().getAttribute("aria-describedby")).toBe(
    screen.getByText("Enter a price above $0.").id,
  );
  expect(document.activeElement).toBe(price());
  expect(server.requests.filter((r) => r.method !== "GET")).toEqual([]);
});

it.each(["field", "Save button"])("cancels an edit with Escape from the %s", async (place) => {
  const { server, user } = await editPrice("3200");
  if (place === "Save button") {
    await user.tab();
    expect(document.activeElement).toBe(button("Save"));
  } else expect(document.activeElement).toBe(price());
  await user.keyboard("{Escape}");
  expect(screen.queryByRole("spinbutton")).toBeNull();
  expect(document.activeElement).toBe(button(editName));
  expect(screen.getByText("$4,000.00")).toBeTruthy();
  expect(server.requests.filter((r) => r.method !== "GET")).toEqual([]);
});

it("retains a refused price for correction", async () => {
  const { server, user } = await editPrice("3300");
  server.refuse("POST /api/deals/1695B/msrp", 422, "Price below the permitted range.");
  await user.keyboard("{Enter}");
  expect(server.requests.at(-1)).toEqual({
    method: "POST",
    path: "/api/deals/1695B/msrp",
    body: { msrp_dollars: 3300 },
  });
  expect(screen.getByRole("alert").textContent).toBe("Price below the permitted range.");
  expect(price().valueAsNumber).toBe(3300);
  expect(button("Save").hasAttribute("disabled")).toBe(false);
});

it("holds the table through a poll and a filter change, then catches up on cancel", async () => {
  const { server, user } = await editPrice("3899");
  const before = queries(server).length;
  server.reply("GET /api/deals", {
    ...results,
    items: [deal({ name: "Nikon Z f", sku: "1761Q" })],
  });
  await act(async () =>
    server.stream.send({
      event: "poll_completed",
      status: status({ last_poll_at: "2026-12-29T12:01:00Z" }),
    }),
  );
  await user.click(button("All-time low"));
  expect(queries(server)).toHaveLength(before);
  expect(price().valueAsNumber).toBe(3899);
  expect(screen.getByRole("link", { name: "Nikon Z 8" })).toBeTruthy();
  await user.click(button("Cancel"));
  expectDeals(server, { atl_only: "true" });
  expect(screen.getByRole("link", { name: "Nikon Z f" })).toBeTruthy();
  expect(screen.queryByRole("link", { name: "Nikon Z 8" })).toBeNull();
});

it("watches a deal with the default rules and replaces its action after the refresh", async () => {
  const { server, user } = await openDeals();
  server.reply("POST /api/watchlist", watchItem());
  server.reply("GET /api/watchlist", { items: [watchItem()], presets: [], preset_categories: [] });
  await user.click(button("Watch Nikon Z 8"));
  expect(server.requests.filter((r) => r.method === "POST")).toEqual([
    {
      method: "POST",
      path: "/api/watchlist",
      body: {
        sku: "1695B",
        slug: "z-8-refurbished",
        product_key: "1695Q",
        label: "Nikon Z 8",
        max_price_dollars: null,
        min_discount_pct_msrp: 50,
        notify_on_restock: true,
        notify_on_price_drop: true,
        auto_open_browser: false,
      },
    },
  ]);
  expect(button("Nikon Z 8 is on your watchlist. Open it")).toBeTruthy();
  expect(screen.getByText("Watching Nikon Z 8.")).toBeTruthy();
  expect(button(/1 Watching Open the watchlist/)).toBeTruthy();
});

it("loads the full catalog including sold-out products", async () => {
  const { server, user } = await openDeals();
  server.reply("POST /api/seed-catalog", { seeded_count: 3, total_catalog_count: 27 });
  server.reply("GET /api/deals", {
    ...results,
    total_count: 27,
    items: [deal({ is_on_stock: false, available_quantity: 0 })],
  });
  await user.click(button("Load the full catalog"));
  expect(server.requests).toContainEqual({ method: "POST", path: "/api/seed-catalog" });
  expectDeals(server, { in_stock_only: "false" });
  expect(screen.getByText("The full catalog is loaded: 27 items, 3 of them new.")).toBeTruthy();
  expect(screen.getByRole("cell", { name: "Out of stock" })).toBeTruthy();
  expect(button("In stock").getAttribute("aria-pressed")).toBe("false");
});

it("suggests resetting the filters when there are tracked items but no matches", async () => {
  await openDeals({ items: [], count: 0 });
  expect(screen.getByRole("heading", { name: "Nothing matches" })).toBeTruthy();
  expect(screen.getByText("Try resetting the filters, or turning off “In stock”.")).toBeTruthy();
  expect(screen.getByText("0 of 24 items")).toBeTruthy();
  expect(screen.queryByRole("table")).toBeNull();
});

it("explains how to populate a first-run catalog", async () => {
  await openDeals(
    { items: [], count: 0, total_count: 0 },
    { last_poll_at: null, total_polls: 0, total_tracked_skus: 0, in_stock_count: 0 },
  );
  expect(screen.getByRole("heading", { name: "No items yet" })).toBeTruthy();
  expect(screen.getByText(/The first check fills this list/)).toBeTruthy();
  expect(button("Load the full catalog")).toBeTruthy();
});

it("lets the user retry a failed initial request", async () => {
  const server = fakeServer();
  server.refuse("GET /api/deals", 503, "Catalog unavailable.");
  const user = await renderDashboard(<DealsPage />);
  expect(screen.getByText("Catalog unavailable.")).toBeTruthy();
  expect(screen.queryByRole("table")).toBeNull();
  server.reply("GET /api/deals", results);
  await user.click(button("Try again"));
  expectDeals(server);
  expect(screen.queryByText("Catalog unavailable.")).toBeNull();
  expect(screen.getByRole("link", { name: "Nikon Z 8" })).toBeTruthy();
});

it("runs a new check from the failure banner and clears it on success", async () => {
  const { user, server } = await openDeals({}, { last_error: "Nikon timed out." });
  expect(screen.getByText("The last check failed.")).toBeTruthy();
  expect(screen.getByText(/Nikon timed out/)).toBeTruthy();
  server.reply("POST /api/check-now", {
    updated_count: 24,
    triggered_alerts: [],
    changed_skus: [],
  });
  server.reply("GET /api/status", status());
  await user.click(button("Try again"));
  expect(server.requests).toContainEqual({ method: "POST", path: "/api/check-now" });
  expect(screen.queryByText("The last check failed.")).toBeNull();
  expect(screen.getByText("Checked 24 items. 0 new alerts.")).toBeTruthy();
});

it("links the sale banner to the promo filter at three items", async () => {
  const { user, server } = await openDeals(
    {},
    { flash_sale_active: true, extra_sale_count: 3, max_extra_sale_pct: 18 },
  );
  expect(screen.getByText("Nikon is running a sale.")).toBeTruthy();
  expect(
    screen.getByText(/3 items in stock are up to 18% below the usual refurb price/),
  ).toBeTruthy();
  await user.click(button("Show them"));
  expectDeals(server, { extra_sale_only: "true" });
  expect(button("Extra promo").getAttribute("aria-pressed")).toBe("true");
});

it("leaves the sale banner off below three items", async () => {
  await openDeals({}, { flash_sale_active: true, extra_sale_count: 2 });
  expect(screen.getByRole("link", { name: "Nikon Z 8" })).toBeTruthy();
  expect(screen.queryByText("Nikon is running a sale.")).toBeNull();
});

it("opens price history for the requested SKU and keeps slash out of the search box in the dialog", async () => {
  const { user, server } = await openDeals();
  server.reply("GET /api/history/1695B", {
    sku: "1695B",
    variant: deal(),
    velocity: null,
    history: [],
    daily_history: [],
    restocks: [],
  });
  await user.click(button("Price and stock history of Nikon Z 8"));
  expect(server.requests.at(-1)).toEqual({ method: "GET", path: "/api/history/1695B" });
  const dialog = within(screen.getByRole("dialog", { name: "Nikon Z 8" }));
  expect(dialog.getByRole("heading", { name: "No history yet" })).toBeTruthy();
  await user.keyboard("/");
  expect(document.activeElement).not.toBe(search());
  await user.click(dialog.getByRole("button", { name: "Close" }));
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("warns about items that cost less new today, and can hide them", async () => {
  const { server, user } = await openDeals({
    items: [
      deal({
        new_retail_dollars: 1749.95,
        savings_vs_new_dollars: -50.05,
        new_availability: "backorder",
      }),
    ],
  });
  const row = within(screen.getByRole("row", { name: /Nikon Z 8/ }));
  expect(row.getByText("New costs $50.05 less")).toBeTruthy();
  expect(row.getByText(/, on back order/)).toBeTruthy();
  expect(row.getByRole("link", { name: "$1,749.95 today" }).getAttribute("href")).toBe(
    "https://www.nikonusa.com/p/z-8/1695/overview",
  );
  await user.click(button("Cheaper than new"));
  expectDeals(server, { cheaper_than_new_only: "true" });
});

import { describe, expect, it } from "vitest";
import type { CatalogItem } from "../api/types";
import { filterCatalog, productUrl, shortCategory } from "./catalog";

const sampleItems: CatalogItem[] = [
  {
    sku: "1663B",
    product_key: "1659B",
    slug: "z-6ii-refurbished",
    label: "Nikon Z 6II Kit",
    category: "Mirrorless Cameras (Z Series)",
    mount_system: "Z-Mount FX",
    refurb_dollars: 1099.95,
    msrp_dollars: 2349.95,
    discount_pct_vs_msrp: 53.2,
    is_on_stock: true,
    qty: 6,
  },
  {
    sku: "1695B",
    product_key: "1695Q",
    slug: "z-8-refurbished",
    label: "Nikon Z 8 Body",
    category: "Mirrorless Cameras (Z Series)",
    mount_system: "Z-Mount FX",
    refurb_dollars: 1999.95,
    msrp_dollars: 3999.95,
    discount_pct_vs_msrp: 50.0,
    is_on_stock: false,
    qty: 0,
  },
  {
    sku: "20089B",
    product_key: "20089B",
    slug: "nikkor-z-24-70mm-f28-s-refurbished",
    label: "NIKKOR Z 24-70mm f/2.8 S",
    category: "NIKKOR Z Lenses & Teleconverters",
    mount_system: "Z-Mount FX",
    refurb_dollars: 1899.95,
    msrp_dollars: 2399.95,
    discount_pct_vs_msrp: 20.8,
    is_on_stock: true,
    qty: 4,
  },
  {
    sku: "16768B",
    product_key: "16768Q",
    slug: "monarch-m7-8x42-refurbished",
    label: "MONARCH M7 8x42",
    category: "Sport Optics",
    mount_system: "Optics & Accessories",
    refurb_dollars: 349.95,
    msrp_dollars: null,
    discount_pct_vs_msrp: null,
    is_on_stock: false,
    qty: 0,
  },
];

describe("filterCatalog", () => {
  it("returns all items when no filters narrow the list", () => {
    const out = filterCatalog(sampleItems, { q: "", category: "ALL", stock: "ALL" }, 50);
    expect(out.map((i) => i.sku)).toEqual(["1663B", "1695B", "20089B", "16768B"]);
  });

  it("filters by stock mode including HOT threshold boundary", () => {
    expect(
      filterCatalog(sampleItems, { q: "", category: "ALL", stock: "INSTOCK" }, 50).map(
        (i) => i.sku,
      ),
    ).toEqual(["1663B", "20089B"]);

    expect(
      filterCatalog(sampleItems, { q: "", category: "ALL", stock: "OOS" }, 50).map((i) => i.sku),
    ).toEqual(["1695B", "16768B"]);

    expect(
      filterCatalog(sampleItems, { q: "", category: "ALL", stock: "HOT" }, 50).map((i) => i.sku),
    ).toEqual(["1663B", "1695B"]);

    expect(
      filterCatalog(sampleItems, { q: "", category: "ALL", stock: "HOT" }, 50.1).map((i) => i.sku),
    ).toEqual(["1663B"]);
  });

  it("filters by category", () => {
    const out = filterCatalog(
      sampleItems,
      { q: "", category: "NIKKOR Z Lenses & Teleconverters", stock: "ALL" },
      50,
    );
    expect(out.map((i) => i.sku)).toEqual(["20089B"]);
  });

  it("matches q across label, SKU, slug, and category ignoring case and outer spaces", () => {
    expect(
      filterCatalog(sampleItems, { q: "  monarch  ", category: "ALL", stock: "ALL" }, 50).map(
        (i) => i.sku,
      ),
    ).toEqual(["16768B"]);
    expect(
      filterCatalog(sampleItems, { q: " 20089b ", category: "ALL", stock: "ALL" }, 50).map(
        (i) => i.sku,
      ),
    ).toEqual(["20089B"]);
    expect(
      filterCatalog(sampleItems, { q: "Z-8-REFURBISHED", category: "ALL", stock: "ALL" }, 50).map(
        (i) => i.sku,
      ),
    ).toEqual(["1695B"]);
    expect(
      filterCatalog(sampleItems, { q: "sport optics", category: "ALL", stock: "ALL" }, 50).map(
        (i) => i.sku,
      ),
    ).toEqual(["16768B"]);
    expect(
      filterCatalog(sampleItems, { q: "   ", category: "ALL", stock: "ALL" }, 50),
    ).toHaveLength(4);
  });
});

describe("productUrl", () => {
  it("builds a NikonUSA product URL and encodes both path parts", () => {
    expect(productUrl("z-f-refurbished", "1761Q")).toBe(
      "https://www.nikonusa.com/p/z-f-refurbished/1761Q/overview",
    );
    expect(productUrl("z 8/body", "1695 Q")).toBe(
      "https://www.nikonusa.com/p/z%208%2Fbody/1695%20Q/overview",
    );
  });
});

describe("shortCategory", () => {
  it("drops a bracketed ending and leaves other names alone", () => {
    expect(shortCategory("Mirrorless Cameras (Z Series)")).toBe("Mirrorless Cameras");
    expect(shortCategory("DSLR Cameras")).toBe("DSLR Cameras");
  });
});

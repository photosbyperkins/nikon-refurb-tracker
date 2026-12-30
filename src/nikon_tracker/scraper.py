"""NikonUSA Next.js JSON scraper and True New-MSRP Resolver."""

from __future__ import annotations

import asyncio
import json
import logging
import re
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Any
from urllib.parse import urlparse

import httpx

from nikon_tracker.database import TrackerDatabase
from nikon_tracker.models import (
    NewAvailability,
    VariantSnapshot,
    WatchlistEntry,
    classify_nikon_category,
    clean_promo_message,
    strip_refurb_sku,
    strip_refurb_slug,
)

logger = logging.getLogger(__name__)

NIKON_BASE_URL = "https://www.nikonusa.com"
REFURB_CATALOG_PATH = "/refurbished-cameras"
REFURB_DATASOURCE_ID = "b0ba7574-a75f-49f3-98a2-bf26e32de0a6"

DEFAULT_HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) "
        "Chrome/125.0.0.0 Safari/537.36"
    ),
    "Accept": "application/json,text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "Accept-Language": "en-US,en;q=0.9",
}

PRODUCT_TYPE_LABELS: dict[str, str] = {
    "pt-mirrorless-cameras": "Mirrorless Cameras",
    "pt-dslr-cameras": "DSLR Cameras",
    "pt-lenses": "NIKKOR Lenses",
    "pt-lenses-nikon1": "NIKKOR Lenses",
    "pt-cinema-cameras": "Cinema Cameras",
    "pt-point-shoot-cameras": "Compact Cameras",
    "pt-binoculars": "Sport Optics",
    "pt-rangefinders": "Sport Optics",
    "pt-fieldscopes": "Sport Optics",
    "pt-flashes": "Flashes & Speedlights",
    "pt-accessories": "Accessories",
}


def parse_nikon_url(url_or_path: str) -> tuple[str, str] | None:
    """Extract (slug, product_key) from a NikonUSA product URL or path.

    Example: 'https://www.nikonusa.com/p/z-f-refurbished/1761Q/overview'
    -> ('z-f-refurbished', '1761Q')
    """
    text = url_or_path.strip()
    if text.startswith("http://") or text.startswith("https://"):
        parsed = urlparse(text)
        path = parsed.path
    else:
        path = text
    m = re.search(r"/p/([^/]+)/([^/?#]+)", path)
    if m:
        return m.group(1), m.group(2)
    return None


def extract_next_data_from_html(html_text: str) -> dict[str, Any]:
    """Extract and parse the <script id="__NEXT_DATA__"> JSON object from HTML."""
    m = re.search(
        r'<script[^>]+id=["\']__NEXT_DATA__["\'][^>]*>(.*?)</script>',
        html_text,
        re.DOTALL | re.IGNORECASE,
    )
    if not m:
        raise ValueError("Could not locate __NEXT_DATA__ script tag in NikonUSA HTML response.")
    return json.loads(m.group(1))


# Nikon's price for a new item changes far less often than refurbished stock does.
READ_NEW_PRICE_EVERY = timedelta(hours=6)
RETRY_NEW_PRICE_AFTER = timedelta(minutes=15)


@dataclass(frozen=True)
class NewPrice:
    """What Nikon asks for the brand-new version of an item, and whether it sells it now."""

    msrp_cents: int
    retail_cents: int
    availability: NewAvailability
    read_at: datetime

    @classmethod
    def from_variant(cls, variant: dict[str, Any]) -> NewPrice | None:
        price = variant.get("price")
        if not isinstance(price, dict):
            return None
        retail = price.get("centAmount")
        if not isinstance(retail, int) or retail <= 0:
            return None
        base = price.get("custom", {}).get("fields", {}).get("basePrice", {}).get("centAmount")
        discounted = (variant.get("discountedPrice") or {}).get("centAmount")
        availability: NewAvailability = "unknown"
        if variant.get("isOnStock"):
            availability = "in_stock"
        elif variant.get("addToCartStatus") in ("BACKORDER", "PREORDER"):
            availability = "backorder"
        elif "isOnStock" in variant:
            availability = "unavailable"
        return cls(
            msrp_cents=base if isinstance(base, int) and base >= retail else retail,
            retail_cents=min(retail, discounted) if isinstance(discounted, int) and discounted > 0 else retail,
            availability=availability,
            read_at=datetime.now(timezone.utc),
        )

    def is_fresh(self) -> bool:
        return datetime.now(timezone.utc) - self.read_at < READ_NEW_PRICE_EVERY

    def apply_to(self, item: VariantSnapshot) -> None:
        item.true_msrp_cents = self.msrp_cents
        item.msrp_source = "new_catalog"
        item.new_retail_cents = self.retail_cents
        item.new_availability = self.availability
        item.new_price_checked_at = self.read_at.isoformat()


class NikonPageError(RuntimeError):
    """Nikon's site answered, but without the list the tracker needs. The message is for the user."""


class NikonUSAClient:
    """Async client for scraping NikonUSA refurbished listings and resolving true New MSRPs."""

    def __init__(
        self,
        db: TrackerDatabase | None = None,
        client: httpx.AsyncClient | None = None,
        max_concurrency: int = 6,
    ) -> None:
        self.db = db
        self._external_client = client
        self._shared_client: httpx.AsyncClient | None = None
        self._shared_loop: asyncio.AbstractEventLoop | None = None
        self.build_id: str | None = None
        self._semaphore = asyncio.Semaphore(max_concurrency)
        # By new SKU: what its page said, and when a page that didn't say is worth another look.
        self._new_prices: dict[str, NewPrice] = {}
        self._look_again_at: dict[str, datetime] = {}

    async def _get_client(self) -> httpx.AsyncClient:
        if self._external_client is not None:
            return self._external_client
        current_loop = asyncio.get_running_loop()
        if (
            self._shared_client is None
            or self._shared_client.is_closed
            or self._shared_loop is not current_loop
        ):
            if self._shared_client is not None and not self._shared_client.is_closed:
                try:
                    await self._shared_client.aclose()
                except Exception:
                    pass
            self._shared_client = httpx.AsyncClient(
                headers=DEFAULT_HEADERS,
                timeout=httpx.Timeout(15.0, connect=10.0),
                follow_redirects=True,
                limits=httpx.Limits(max_keepalive_connections=12, max_connections=20),
            )
            self._shared_loop = current_loop
        return self._shared_client

    async def aclose(self) -> None:
        """Close the internal persistent HTTP client if open."""
        if self._shared_client is not None and not self._shared_client.is_closed:
            try:
                await self._shared_client.aclose()
            except Exception:
                pass
        self._shared_client = None
        self._shared_loop = None

    async def ensure_build_id(self, client: httpx.AsyncClient, force_refresh: bool = False) -> str:
        """Fetch NikonUSA's current Next.js buildId from HTML if not cached or if invalidated."""
        if self.build_id and not force_refresh:
            return self.build_id

        url = f"{NIKON_BASE_URL}{REFURB_CATALOG_PATH}?limit=99"
        resp = await client.get(url)
        resp.raise_for_status()
        next_data = extract_next_data_from_html(resp.text)
        build_id = next_data.get("buildId")
        if not build_id:
            raise ValueError("NikonUSA __NEXT_DATA__ did not contain a buildId.")
        self.build_id = str(build_id)
        # Opportunistically harvest any new-product MSRPs embedded in __master preloadedValue
        self._harvest_master_msrps(next_data.get("props", {}).get("pageProps", {}))
        return self.build_id

    async def fetch_next_json(
        self, client: httpx.AsyncClient, route_path: str, params: dict[str, Any] | None = None
    ) -> dict[str, Any]:
        """Fetch a Next.js /_next/data/{buildId}/en-US/{route_path}.json endpoint with auto-recovery."""
        build_id = await self.ensure_build_id(client)
        clean_route = route_path.lstrip("/")
        if not clean_route.endswith(".json"):
            clean_route = f"{clean_route}.json"

        url = f"{NIKON_BASE_URL}/_next/data/{build_id}/en-US/{clean_route}"
        resp = await client.get(url, params=params)

        if resp.status_code == 404:
            # Could be an expired buildId OR a non-existent product route.
            # Try refreshing buildId once if it looks like a catalog route or if buildId changed.
            new_build_id = await self.ensure_build_id(client, force_refresh=True)
            if new_build_id != build_id:
                retry_url = f"{NIKON_BASE_URL}/_next/data/{new_build_id}/en-US/{clean_route}"
                resp = await client.get(retry_url, params=params)

        resp.raise_for_status()
        data = resp.json()
        page_props = data.get("pageProps", data.get("props", {}).get("pageProps", {}))
        self._harvest_master_msrps(page_props)
        return page_props

    def _harvest_master_msrps(self, page_props: dict[str, Any]) -> None:
        """Harvest any brand-new product prices present in __master dataSourceConfigurations."""
        try:
            dsc_list = (
                page_props.get("data", {})
                .get("pageFolder", {})
                .get("dataSourceConfigurations", [])
            )
            for dsc in dsc_list:
                if dsc.get("dataSourceId") == "__master" and isinstance(
                    dsc.get("preloadedValue"), dict
                ):
                    pv = dsc["preloadedValue"]
                    for item in pv.get("items", []):
                        self._extract_new_product_variants_to_cache(item)
        except Exception:
            pass

    def _extract_new_product_variants_to_cache(self, product: dict[str, Any]) -> None:
        """Store brand-new variant MSRPs and current retail prices into in-memory cache."""
        for var in product.get("variants", []):
            attrs = var.get("attributes", {})
            if attrs.get("isRefurbished"):
                continue
            sku = str(var.get("sku") or "").strip()
            price = NewPrice.from_variant(var)
            if sku and price:
                self._new_prices[sku] = price

    async def fetch_refurbished_catalog(self) -> list[VariantSnapshot]:
        """Fetch all refurbished products & variants from NikonUSA and resolve their true New MSRPs.

        Raises NikonPageError when the list is missing, empty or cut short. Everything absent from
        the result is taken to be sold out, so a page that can't be read must not look like one.
        """
        client = await self._get_client()
        all_products: list[dict[str, Any]] = []
        offset = 0
        limit = 99

        while True:
            params = {"limit": str(limit), "offset": str(offset)}
            refurb_ds: dict[str, Any] | None = None
            try:
                refurb_ds = self._find_refurb_datasource(
                    await self.fetch_next_json(client, "refurbished-cameras.json", params=params)
                )
            except Exception as exc:
                logger.debug("Could not read the refurbished list as JSON: %s", exc)
            if refurb_ds is None:
                # Fallback directly to HTML __NEXT_DATA__ extraction
                resp = await client.get(f"{NIKON_BASE_URL}{REFURB_CATALOG_PATH}", params=params)
                resp.raise_for_status()
                next_data = extract_next_data_from_html(resp.text)
                self.build_id = str(next_data.get("buildId") or self.build_id or "")
                refurb_ds = self._find_refurb_datasource(
                    next_data.get("props", {}).get("pageProps", {})
                )
            if refurb_ds is None:
                raise NikonPageError(
                    "Nikon’s refurbished page has no product list. The page may have changed."
                )

            items = refurb_ds.get("items") or []
            total = refurb_ds.get("total") or 0
            all_products.extend(items)
            offset += len(items)
            if offset >= total:
                break
            if not items:
                raise NikonPageError(
                    f"Nikon sent only {offset} of its {total} refurbished products."
                )

        snapshots: list[VariantSnapshot] = []
        seen_skus: set[str] = set()
        for prod in all_products:
            for snap in self._parse_product_variants(prod):
                if snap.sku not in seen_skus:
                    seen_skus.add(snap.sku)
                    snapshots.append(snap)
        if not snapshots:
            raise NikonPageError("Nikon’s refurbished list came back empty.")

        # Resolve true brand-new MSRPs for all snapshots
        await self._resolve_msrps_batch(client, snapshots)
        return snapshots

    async def fetch_watchlist_items(
        self, watchlist: list[WatchlistEntry], catalog_skus: set[str]
    ) -> tuple[list[VariantSnapshot], set[str]]:
        """Fetch individual product pages concurrently for watchlisted items not already in the in-stock catalog.

        Returns what the pages say, and the watched SKUs whose page couldn't be read this time.
        """
        missing_entries = [
            w for w in watchlist if w.enabled and w.sku.upper() not in catalog_skus
        ]
        if not missing_entries:
            return [], set()

        client = await self._get_client()
        # Group by (slug, product_key) to avoid duplicate product page fetches
        by_page: dict[tuple[str, str], list[WatchlistEntry]] = {}
        for w in missing_entries:
            by_page.setdefault((w.slug, w.product_key), []).append(w)

        page_results = await asyncio.gather(
            *(
                self._fetch_single_product_page(client, slug, product_key)
                for (slug, product_key) in by_page
            )
        )
        snapshots: list[VariantSnapshot] = []
        seen_skus: set[str] = set()
        unread_skus: set[str] = set()
        for entries, prod_snaps in zip(by_page.values(), page_results, strict=True):
            if prod_snaps is None:
                unread_skus.update(w.sku.upper() for w in entries)
                continue
            for snap in prod_snaps:
                if snap.sku not in seen_skus:
                    seen_skus.add(snap.sku)
                    snapshots.append(snap)

        if snapshots:
            await self._resolve_msrps_batch(client, snapshots)
        return snapshots, unread_skus - seen_skus

    async def fetch_product_by_url_or_slug(
        self, slug: str, product_key: str
    ) -> list[VariantSnapshot]:
        """Public helper to fetch and resolve all variants for a single product page."""
        client = await self._get_client()
        snaps = await self._fetch_single_product_page(client, slug, product_key)
        if snaps:
            await self._resolve_msrps_batch(client, snaps)
        return snaps or []

    async def _fetch_single_product_page(
        self, client: httpx.AsyncClient, slug: str, product_key: str
    ) -> list[VariantSnapshot] | None:
        """Fetch /_next/data/{buildId}/en-US/p/{slug}/{product_key}/overview.json (or HTML fallback).

        An empty list means Nikon has no such page. None means it couldn't be read this time.
        """
        route = f"p/{slug}/{product_key}/overview.json"
        page_props: dict[str, Any] | None = None
        async with self._semaphore:
            try:
                page_props = await self.fetch_next_json(client, route)
            except httpx.HTTPStatusError as e:
                if e.response.status_code != 404:
                    return None
                if product_key.endswith(("B", "Q")):
                    # Try alternate refurb suffix (B <-> Q) in case Nikon switched the SKU suffix
                    alt_suffix = "Q" if product_key.endswith("B") else "B"
                    alt_key = product_key[:-1] + alt_suffix
                    try:
                        page_props = await self.fetch_next_json(
                            client, f"p/{slug}/{alt_key}/overview.json"
                        )
                    except httpx.HTTPStatusError as alt:
                        return [] if alt.response.status_code == 404 else None
                    except Exception:
                        return None
                else:
                    return []
            except Exception:
                # Fallback to HTML page
                try:
                    resp = await client.get(f"{NIKON_BASE_URL}/p/{slug}/{product_key}/overview")
                    if resp.status_code == 404:
                        return []
                    resp.raise_for_status()
                    next_data = extract_next_data_from_html(resp.text)
                    page_props = next_data.get("props", {}).get("pageProps", {})
                except Exception:
                    return None

        if not page_props:
            return None

        ds = page_props.get("data", {}).get("data", {}).get("dataSources", {})
        for val in ds.values():
            if isinstance(val, dict) and isinstance(val.get("product"), dict):
                return self._parse_product_variants(val["product"])
        return None

    async def _resolve_msrps_batch(
        self, client: httpx.AsyncClient, snapshots: list[VariantSnapshot]
    ) -> None:
        """Fill in what each item costs new: its official MSRP, and Nikon's price today."""
        now = datetime.now(timezone.utc)
        to_lookup_by_page: dict[tuple[str, str], list[VariantSnapshot]] = {}
        for snap in snapshots:
            if self._use_known_price(snap):
                continue
            due = self._look_again_at.get(snap.new_sku, now) <= now
            if due and snap.new_slug and snap.new_product_key:
                to_lookup_by_page.setdefault((snap.new_slug, snap.new_product_key), []).append(snap)
            else:
                self._use_stored_msrp(snap)

        async def _lookup_new_page(slug: str, key: str, group: list[VariantSnapshot]) -> None:
            async with self._semaphore:
                try:
                    page_props = await self.fetch_next_json(client, f"p/{slug}/{key}/overview.json")
                    ds = page_props.get("data", {}).get("data", {}).get("dataSources", {})
                    for val in ds.values():
                        if isinstance(val, dict) and isinstance(val.get("product"), dict):
                            prod = val["product"]
                            self._extract_new_product_variants_to_cache(prod)
                            # If single-variant product and SKU mapping differed slightly, map primary variant
                            variants = prod.get("variants", [])
                            if len(variants) == 1 and len(group) == 1:
                                price = NewPrice.from_variant(variants[0])
                                if price:
                                    self._new_prices[group[0].new_sku] = price
                except Exception as exc:
                    logger.debug("Could not resolve new product page %s/%s: %s", slug, key, exc)

            for snap in group:
                if not self._use_known_price(snap):
                    self._look_again_at[snap.new_sku] = now + RETRY_NEW_PRICE_AFTER
                    self._use_stored_msrp(snap)

        await asyncio.gather(
            *(_lookup_new_page(slug, key, group) for (slug, key), group in to_lookup_by_page.items())
        )

    def _use_known_price(self, snap: VariantSnapshot) -> bool:
        """Take the new price from memory, or from before a restart, if it was read recently."""
        known = self._new_prices.get(snap.new_sku)
        if known is None and self.db is not None:
            stored = self.db.get_variant(snap.sku)
            if (
                stored
                and stored.new_price_checked_at
                and stored.new_retail_cents
                and stored.true_msrp_cents
                and stored.msrp_source == "new_catalog"
            ):
                known = NewPrice(
                    msrp_cents=stored.true_msrp_cents,
                    retail_cents=stored.new_retail_cents,
                    availability=stored.new_availability,
                    read_at=datetime.fromisoformat(stored.new_price_checked_at),
                )
        if known is None or not known.is_fresh():
            return False
        known.apply_to(snap)
        return True

    def _use_stored_msrp(self, snap: VariantSnapshot) -> None:
        """When its page can't be read, the official MSRP it had last is still the best there is.

        The refurbished list has a base price too, but that is often a lower street price.
        """
        known = self._new_prices.get(snap.new_sku)
        if known is not None:
            snap.true_msrp_cents, snap.msrp_source = known.msrp_cents, "new_catalog"
            return
        if self.db is None:
            return
        stored = self.db.get_variant(snap.sku)
        if stored and stored.true_msrp_cents and stored.msrp_source == "new_catalog":
            snap.true_msrp_cents, snap.msrp_source = stored.true_msrp_cents, "new_catalog"
            return
        cached = self.db.get_cached_msrp(snap.sku)
        if cached is not None:
            snap.true_msrp_cents, _, source = cached
            snap.msrp_source = source  # type: ignore[assignment]

    @staticmethod
    def _find_refurb_datasource(page_props: dict[str, Any]) -> dict[str, Any] | None:
        ds = page_props.get("data", {}).get("data", {}).get("dataSources", {})
        if REFURB_DATASOURCE_ID in ds and isinstance(ds[REFURB_DATASOURCE_ID], dict):
            return ds[REFURB_DATASOURCE_ID]
        for val in ds.values():
            if isinstance(val, dict) and val.get("slug") == "/refurbished-cameras":
                return val
        for val in ds.values():
            if isinstance(val, dict) and isinstance(val.get("items"), list):
                items = val["items"]
                if items and any(
                    v.get("attributes", {}).get("isRefurbished")
                    for v in items[0].get("variants", [])
                ):
                    return val
        return None

    @staticmethod
    def _parse_product_variants(prod: dict[str, Any]) -> list[VariantSnapshot]:
        """Convert a NikonUSA Frontastic/Commercetools product dict into VariantSnapshot objects."""
        product_name = str(prod.get("name") or "Unknown Nikon Product").strip()
        product_key = str(prod.get("key") or "").strip()
        slug = str(prod.get("slug") or "").strip()
        product_type_key = str(prod.get("productTypeKey") or "").strip()
        category = classify_nikon_category(product_type_key, slug)
        raw_url = str(prod.get("_url") or f"/p/{slug}/{product_key}").strip()
        if not raw_url.endswith("/overview"):
            raw_url = f"{raw_url.rstrip('/')}/overview"
        product_url = (
            raw_url if raw_url.startswith("http") else f"{NIKON_BASE_URL}{raw_url}"
        )

        variants = prod.get("variants") or []
        multi_variant = len(variants) > 1
        results: list[VariantSnapshot] = []

        for var in variants:
            sku = str(var.get("sku") or "").strip()
            price_obj = var.get("price")
            if not sku or not isinstance(price_obj, dict):
                continue

            reg_cents = price_obj.get("centAmount")
            if not isinstance(reg_cents, int) or reg_cents <= 0:
                continue

            disc_obj = var.get("discountedPrice")
            discount = disc_obj.get("centAmount") if isinstance(disc_obj, dict) else None
            sale_cents = discount if isinstance(discount, int) else reg_cents

            custom_fields = price_obj.get("custom", {}).get("fields", {})
            base_cents = custom_fields.get("basePrice", {}).get("centAmount")
            has_refurb_base = isinstance(base_cents, int) and base_cents > reg_cents

            raw_promo = (
                (disc_obj.get("discountedPriceMsg") if isinstance(disc_obj, dict) else None)
                or custom_fields.get("marketingCopy")
                or ""
            )
            promo_message = clean_promo_message(raw_promo)

            attrs = var.get("attributes") or {}
            variant_label = ""
            if multi_variant:
                kit_items = attrs.get("kitItems")
                bundle_list = attrs.get("bundleWithList")
                color = attrs.get("color")
                if isinstance(kit_items, list) and kit_items:
                    # The catalog lists product keys; product pages list whole product records.
                    kit_names = [
                        str(k.get("name") or k.get("key") or "") if isinstance(k, dict) else str(k)
                        for k in kit_items
                    ]
                    variant_label = f"Kit ({', '.join(name for name in kit_names if name)})"
                elif isinstance(bundle_list, list) and bundle_list:
                    lens_names = [
                        str(b.get("name") or b.get("label") or "")
                        for b in bundle_list
                        if isinstance(b, dict) and (b.get("name") or b.get("label"))
                    ]
                    if lens_names:
                        variant_label = f"{' + '.join(lens_names)} Kit"
                elif attrs.get("bodyOnly") is True:
                    variant_label = "Body Only"
                elif isinstance(color, dict) and color.get("label"):
                    variant_label = str(color["label"])
                elif isinstance(color, list) and color and isinstance(color[0], dict):
                    variant_label = str(color[0].get("label") or f"Option {sku}")
                elif sku == product_key and "cameras" in product_type_key:
                    variant_label = "Body Only"
                else:
                    variant_label = f"Option {sku}"

            display_name = (
                f"{product_name} — {variant_label}" if variant_label else product_name
            )
            image_url = str(
                var.get("representativeImage")
                or (var.get("images")[0] if var.get("images") else "")
                or ""
            )

            avail = var.get("availability") if isinstance(var.get("availability"), dict) else {}
            is_on_stock = bool(var.get("isOnStock") if "isOnStock" in var else avail.get("isOnStock"))
            available_qty = int(
                (var.get("availableQuantity") if "availableQuantity" in var else avail.get("availableQuantity")) or 0
            )
            cart_status = str(
                var.get("addToCartStatus") or avail.get("addToCartStatus") or ("AVAILABLE" if is_on_stock else "OUT_OF_STOCK")
            )

            snap = VariantSnapshot(
                sku=sku,
                new_sku=strip_refurb_sku(sku),
                product_key=product_key or sku,
                new_product_key=strip_refurb_sku(product_key or sku),
                name=display_name,
                variant_label=variant_label,
                slug=slug,
                new_slug=strip_refurb_slug(slug),
                category=category,
                product_type_key=product_type_key,
                product_url=product_url,
                image_url=image_url,
                refurb_reg_cents=reg_cents,
                refurb_sale_cents=sale_cents,
                new_retail_cents=base_cents if has_refurb_base else None,
                true_msrp_cents=base_cents if has_refurb_base else None,
                msrp_source="refurb_base" if has_refurb_base else "unknown",
                promo_message=promo_message,
                is_on_stock=is_on_stock,
                available_quantity=available_qty,
                add_to_cart_status=cart_status,
            )
            results.append(snap)

        return results

    async def discover_all_refurbished_from_sitemap(self) -> list[VariantSnapshot]:
        """Probe NikonUSA's /google/sitemap.xml to discover all refurbished product pages (including out-of-stock)."""
        own_client = self._external_client is None
        client = await self._get_client()
        try:
            await self.ensure_build_id(client)
            resp = await client.get(f"{NIKON_BASE_URL}/google/sitemap.xml")
            resp.raise_for_status()

            locs = re.findall(r"<loc>(https://www\.nikonusa\.com/p/[^<]+)</loc>", resp.text)
            base_candidates: dict[tuple[str, str], None] = {}
            for loc in locs:
                parsed = parse_nikon_url(loc)
                if not parsed:
                    continue
                slug, key = parsed
                base_slug = strip_refurb_slug(slug)
                base_key = strip_refurb_sku(key)
                base_candidates[(base_slug, base_key)] = None

            snapshots: list[VariantSnapshot] = []
            seen_skus: set[str] = set()

            async def _probe_base(bslug: str, bkey: str) -> list[VariantSnapshot]:
                ref_slug = f"{bslug}-refurbished"
                for suffix in ("Q", "B"):
                    ref_key = f"{bkey}{suffix}"
                    snaps = await self._fetch_single_product_page(client, ref_slug, ref_key)
                    if snaps:
                        return snaps
                return []

            results = await asyncio.gather(
                *(_probe_base(bs, bk) for (bs, bk) in base_candidates)
            )
            for group in results:
                for snap in group:
                    if snap.sku not in seen_skus:
                        seen_skus.add(snap.sku)
                        snapshots.append(snap)

            if snapshots:
                await self._resolve_msrps_batch(client, snapshots)
            return snapshots
        finally:
            if own_client:
                await client.aclose()


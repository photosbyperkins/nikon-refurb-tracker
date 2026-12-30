"""Sitemap discovery, manual MSRPs and watchlist additions through the in-process API."""

from __future__ import annotations

from collections.abc import AsyncIterator
from pathlib import Path
from unittest.mock import AsyncMock

import httpx
import pytest

from nikon_tracker.database import TrackerDatabase
from nikon_tracker.models import VariantSnapshot
from nikon_tracker.scheduler import TrackerScheduler
from nikon_tracker.scraper import NikonUSAClient
from nikon_tracker.web.app import create_app


def _camera(sku: str, quantity: int) -> VariantSnapshot:
    return VariantSnapshot(
        sku=sku,
        product_key=sku,
        name="Z 8",
        slug="z-8-refurbished",
        product_url=f"https://www.nikonusa.com/p/z-8-refurbished/{sku}/overview",
        refurb_reg_cents=240000,
        refurb_sale_cents=180000,
        is_on_stock=quantity > 0,
        available_quantity=quantity,
    )


@pytest.fixture
def db(tmp_path: Path) -> TrackerDatabase:
    database = TrackerDatabase(tmp_path / "discovery.db")
    database.upsert_variant(_camera("1695Q", 4))
    return database


@pytest.fixture
def scraper() -> AsyncMock:
    return AsyncMock(spec=NikonUSAClient)


@pytest.fixture
async def client(db: TrackerDatabase, scraper: AsyncMock) -> AsyncIterator[httpx.AsyncClient]:
    scheduler = TrackerScheduler(db=db, scraper=scraper)
    app = create_app(db=db, scheduler=scheduler, start_background_poller=False)
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
        yield client


@pytest.mark.asyncio
async def test_discovery_inserts_and_updates_stock(
    client: httpx.AsyncClient, db: TrackerDatabase, scraper: AsyncMock
) -> None:
    scraper.discover_all_refurbished_from_sitemap.return_value = [
        _camera("1695Q", 2),
        _camera("1695B", 0),
    ]
    response = await client.post("/api/discover-oos")
    assert response.status_code == 200
    body = response.json()
    assert body["discovered_count"] == 2
    assert body["status"]["total_tracked_skus"] == 2
    assert body["status"]["in_stock_count"] == 1
    assert {v.sku: (v.is_on_stock, v.available_quantity) for v in db.get_all_variants()} == {
        "1695Q": (True, 2),
        "1695B": (False, 0),
    }


@pytest.mark.asyncio
async def test_empty_discovery_preserves_existing_stock(
    client: httpx.AsyncClient, db: TrackerDatabase, scraper: AsyncMock
) -> None:
    scraper.discover_all_refurbished_from_sitemap.return_value = []
    before = db.get_variant("1695Q")
    response = await client.post("/api/discover-oos")
    assert response.status_code == 200
    scraper.discover_all_refurbished_from_sitemap.assert_awaited_once_with()
    body = response.json()
    assert body["discovered_count"] == 0
    assert body["status"]["total_tracked_skus"] == body["status"]["in_stock_count"] == 1
    assert db.get_variant("1695Q") == before


@pytest.mark.asyncio
async def test_manual_msrp_recalculates_discount(
    client: httpx.AsyncClient, db: TrackerDatabase
) -> None:
    response = await client.post("/api/deals/1695q/msrp", json={"msrp_dollars": 3999.95})
    assert response.status_code == 200
    body = response.json()
    assert body["sku"] == "1695Q"
    assert body["true_msrp_cents"] == 399995
    assert body["msrp_dollars"] == 3999.95
    assert body["msrp_source"] == "manual"
    assert body["discount_pct_vs_msrp"] == 55.0
    assert body["is_sub_50_msrp"] is True
    assert db.get_manual_msrps() == {"1695Q": 3999.95}
    stored = db.get_variant("1695Q")
    assert stored is not None
    assert stored.true_msrp_cents == 399995
    assert stored.msrp_source == "manual"


@pytest.mark.asyncio
async def test_zero_msrp_rejected(client: httpx.AsyncClient, db: TrackerDatabase) -> None:
    before = db.get_variant("1695Q")
    response = await client.post("/api/deals/1695Q/msrp", json={"msrp_dollars": 0})
    assert response.status_code == 400
    assert response.json() == {"detail": "msrp_dollars must be > 0"}
    assert db.get_variant("1695Q") == before
    assert db.get_manual_msrps() == {}


@pytest.mark.asyncio
async def test_unknown_sku_returns_404(client: httpx.AsyncClient, db: TrackerDatabase) -> None:
    response = await client.post("/api/deals/UNKNOWN/msrp", json={"msrp_dollars": 999.95})
    assert response.status_code == 404
    assert response.json() == {"detail": "SKU UNKNOWN not found"}
    assert db.get_variant("UNKNOWN") is None
    assert db.get_manual_msrps() == {}


@pytest.mark.asyncio
async def test_watching_a_missing_sku_leaves_other_rules_alone(
    client: httpx.AsyncClient, db: TrackerDatabase, scraper: AsyncMock
) -> None:
    camera = {"slug": "z-8-refurbished", "product_key": "1695Q", "label": "My Z 8"}
    await client.post("/api/watchlist", json={**camera, "sku": "1695Q", "max_price_dollars": 1500})
    # Nikon's page doesn't list the kit right now, only the body.
    scraper.fetch_product_by_url_or_slug.return_value = [_camera("1695Q", 4)]

    kit = {"slug": "z-8-refurbished", "product_key": "1695Q", "label": "Z 8 kit", "sku": "2045Q"}
    response = await client.post("/api/watchlist", json=kit)
    assert response.status_code == 200
    assert response.json()["sku"] == "2045Q"
    assert response.json()["live_variant"] is None

    rules = {entry.sku: entry for entry in db.get_watchlist()}
    assert rules["2045Q"].label == "Z 8 kit"
    assert (rules["1695Q"].label, rules["1695Q"].max_price_dollars) == ("My Z 8", 1500)


@pytest.mark.asyncio
async def test_watching_an_address_uses_the_sku_on_the_page(
    client: httpx.AsyncClient, db: TrackerDatabase, scraper: AsyncMock
) -> None:
    scraper.fetch_product_by_url_or_slug.return_value = [_camera("1695B", 2)]
    address = "https://www.nikonusa.com/p/z-8-refurbished/1700Q/overview"
    response = await client.post("/api/watchlist", json={"url_or_sku": address})
    assert response.status_code == 200
    assert response.json()["sku"] == "1695B"
    assert response.json()["live_variant"]["available_quantity"] == 2
    assert "1695B" in {entry.sku for entry in db.get_watchlist()}

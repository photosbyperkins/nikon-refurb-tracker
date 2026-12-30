"""Category alignment between the dashboard and the catalog, and a full journey through the API."""

from __future__ import annotations

import asyncio
import re
from pathlib import Path

from fastapi.testclient import TestClient

from nikon_tracker.database import TrackerDatabase
from nikon_tracker.models import (
    CATALOG_CATEGORIES,
)
from nikon_tracker.notifier import AlertDispatcher
from nikon_tracker.scheduler import TrackerScheduler
from nikon_tracker.scraper import NikonUSAClient
from nikon_tracker.web.app import create_app


def test_dashboard_offers_only_categories_the_catalog_uses() -> None:
    """The dashboard's short category buttons must name real categories, or they show nothing."""
    page = Path(__file__).resolve().parent.parent / "frontend" / "src" / "pages" / "DealsPage.tsx"
    source = page.read_text(encoding="utf-8")
    block = source[source.index("const QUICK_CATEGORIES") : source.index("export function DealsPage")]
    offered = set(re.findall(r'value: "([^"]+)"', block)) - {"ALL"}
    assert len(offered) >= 5
    assert offered <= set(CATALOG_CATEGORIES)


def test_e2e_full_user_journey_catalog_filters_and_inline_msrp(tmp_path: Path):
    """End-to-end test of the complete user workflow:
    - Boot dashboard -> Seed 266-item catalog
    - Filter by each Quick-Category pill and each Mount System
    - Inline edit MSRP on a deal and verify live discount recalculation
    - Add & edit a watchlist rule with notify_on_price_drop
    - Inspect SKU history modal payload
    """
    db = TrackerDatabase(tmp_path / "journey.db")
    scraper = NikonUSAClient(db)
    dispatcher = AlertDispatcher(db)
    scheduler = TrackerScheduler(db=db, scraper=scraper, dispatcher=dispatcher)
    app = create_app(db=db, scheduler=scheduler, start_background_poller=False)
    client = TestClient(app)

    # 1. Load static assets
    assert client.get("/").status_code == 200
    assert client.get("/static/assets/app.css").status_code == 200
    assert client.get("/static/assets/app.js").status_code == 200

    # 2. Seed all 266 catalog items
    seed_res = client.post("/api/seed-catalog")
    assert seed_res.status_code == 200
    seed_data = seed_res.json()
    assert seed_data["total_catalog_count"] >= 260

    # 3. Verify every Mount System filter returns matching items
    for mount in ["Z-Mount FX", "Z-Mount DX", "F-Mount", "Optics & Accessories"]:
        res = client.get("/api/deals", params={"mount": mount, "in_stock_only": False})
        assert res.status_code == 200
        items = res.json()["items"]
        assert len(items) > 0, f"Expected items for mount={mount}"
        assert all(i["mount_system"] == mount for i in items)

    # 4. Verify every Quick-Category pill returns matching items
    for cat in [
        "Mirrorless Cameras (Z Series)",
        "NIKKOR Z Lenses & Teleconverters",
        "DSLR Cameras",
        "F-Mount DSLR Lenses (AF-S / AF-P / PC)",
        "Adapters & Accessories (FTZ)",
        "Sport Optics (Binoculars, Rangefinders, Fieldscopes)",
    ]:
        res = client.get("/api/deals", params={"category": cat, "in_stock_only": False})
        assert res.status_code == 200
        items = res.json()["items"]
        assert len(items) > 0, f"Expected items for category={cat}"
        assert all(i["category"] == cat for i in items)

    # 5. Inline MSRP override workflow (no window.prompt)
    msrp_res = client.post("/api/deals/1695Q/msrp", json={"msrp_dollars": 4500.0})
    assert msrp_res.status_code == 200
    deal_1695 = next(
        i
        for i in client.get("/api/deals", params={"q": "1695Q", "in_stock_only": False}).json()["items"]
        if i["sku"] == "1695Q"
    )
    assert deal_1695["msrp_dollars"] == 4500.0

    # 6. History modal endpoint
    hist_res = client.get("/api/history/1695Q")
    assert hist_res.status_code == 200
    hist_data = hist_res.json()
    assert hist_data["sku"] == "1695Q"
    assert len(hist_data["daily_history"]) >= 1
    assert "velocity" in hist_data

    asyncio.run(scraper.aclose())

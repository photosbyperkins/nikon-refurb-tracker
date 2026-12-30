"""Offline FastAPI server with seeded fixtures for browser e2e tests."""

from __future__ import annotations

import argparse
import shutil
import tempfile
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path

import uvicorn
from fastapi import FastAPI
from pydantic import BaseModel

from nikon_tracker.autostart import Autostart
from nikon_tracker.database import TrackerDatabase
from nikon_tracker.models import (
    AlertEvent,
    TrackerSettings,
    VariantSnapshot,
    WatchlistEntry,
    WatchRule,
    load_refurbished_catalog,
)
from nikon_tracker.notifier import AlertDispatcher
from nikon_tracker.scheduler import TrackerScheduler
from nikon_tracker.scraper import NIKON_BASE_URL, NikonUSAClient
from nikon_tracker.web.app import create_app


def _make_seeded_variants() -> list[VariantSnapshot]:
    items = _make_items()
    # Nikon's price today for the brand-new version of some of them.
    for sku, cents, availability in (
        ("1663B", 189995, "in_stock"),
        ("1695B", 339995, "in_stock"),
        ("1585B", 174995, "backorder"),
    ):
        item = next(v for v in items if v.sku == sku)
        item.new_retail_cents = cents
        item.new_availability = availability
        item.new_price_checked_at = datetime.now(timezone.utc).isoformat()
    return items


def _make_items() -> list[VariantSnapshot]:
    return [
        VariantSnapshot(
            sku="1663B",
            product_key="1659B",
            name="Nikon Z 6II + NIKKOR Z 24-70mm f/4 S Kit (Refurbished)",
            slug="z-6ii-refurbished",
            category="Mirrorless Cameras (Z Series)",
            product_type_key="pt-mirrorless-cameras",
            product_url=f"{NIKON_BASE_URL}/p/z-6ii-refurbished/1659B/overview",
            image_url="",
            refurb_reg_cents=149995,
            refurb_sale_cents=109995,
            new_retail_cents=234995,
            true_msrp_cents=234995,
            msrp_source="new_catalog",
            promo_message="Refurbished Flash Sale",
            is_on_stock=True,
            available_quantity=6,
            add_to_cart_status="AVAILABLE",
        ),
        VariantSnapshot(
            sku="1695B",
            product_key="1695Q",
            name="Nikon Z 8 Mirrorless Body (Refurbished)",
            slug="z-8-refurbished",
            category="Mirrorless Cameras (Z Series)",
            product_type_key="pt-mirrorless-cameras",
            product_url=f"{NIKON_BASE_URL}/p/z-8-refurbished/1695Q/overview",
            image_url="",
            refurb_reg_cents=299995,
            refurb_sale_cents=199995,
            new_retail_cents=399995,
            true_msrp_cents=399995,
            msrp_source="new_catalog",
            promo_message="Extra $1,000 off refurb",
            is_on_stock=True,
            available_quantity=2,
            add_to_cart_status="AVAILABLE",
        ),
        VariantSnapshot(
            sku="1632B",
            product_key="1632Q",
            name="Nikon Z 50 Mirrorless Body (Refurbished)",
            slug="z-50-refurbished",
            category="Mirrorless Cameras (Z Series)",
            product_type_key="pt-mirrorless-cameras",
            product_url=f"{NIKON_BASE_URL}/p/z-50-refurbished/1632Q/overview",
            image_url="",
            refurb_reg_cents=59995,
            refurb_sale_cents=49995,
            new_retail_cents=85995,
            true_msrp_cents=85995,
            msrp_source="new_catalog",
            promo_message="Weekend refurb special",
            is_on_stock=True,
            available_quantity=14,
            add_to_cart_status="AVAILABLE",
        ),
        VariantSnapshot(
            sku="20121B",
            product_key="20121Q",
            name="NIKKOR Z DX 24mm f/1.7 (Refurbished)",
            slug="nikkor-z-dx-24mm-f1-7-refurbished",
            category="NIKKOR Z Lenses & Teleconverters",
            product_type_key="pt-lenses",
            product_url=f"{NIKON_BASE_URL}/p/nikkor-z-dx-24mm-f1-7-refurbished/20121Q/overview",
            image_url="",
            refurb_reg_cents=21995,
            refurb_sale_cents=21995,
            new_retail_cents=27995,
            true_msrp_cents=27995,
            msrp_source="new_catalog",
            promo_message="",
            is_on_stock=True,
            available_quantity=19,
            add_to_cart_status="AVAILABLE",
        ),
        VariantSnapshot(
            sku="1585B",
            product_key="1585Q",
            name="Nikon D850 DSLR Body (Refurbished)",
            slug="d850-refurbished",
            category="DSLR Cameras",
            product_type_key="pt-dslr-cameras",
            product_url=f"{NIKON_BASE_URL}/p/d850-refurbished/1585Q/overview",
            image_url="",
            refurb_reg_cents=179995,
            refurb_sale_cents=179995,
            new_retail_cents=299995,
            true_msrp_cents=299995,
            msrp_source="new_catalog",
            promo_message="",
            is_on_stock=True,
            available_quantity=3,
            add_to_cart_status="AVAILABLE",
        ),
        VariantSnapshot(
            sku="16768B",
            product_key="16768Q",
            name="MONARCH M7 8x42 Binoculars (Refurbished)",
            slug="monarch-m7-8x42-refurbished",
            category="Sport Optics (Binoculars, Rangefinders, Fieldscopes)",
            product_type_key="pt-binoculars",
            product_url=f"{NIKON_BASE_URL}/p/monarch-m7-8x42-refurbished/16768Q/overview",
            image_url="",
            refurb_reg_cents=34995,
            refurb_sale_cents=34995,
            new_retail_cents=None,
            true_msrp_cents=None,
            msrp_source="unknown",
            promo_message="",
            is_on_stock=True,
            available_quantity=8,
            add_to_cart_status="AVAILABLE",
        ),
        VariantSnapshot(
            sku="1761Q",
            product_key="1761Q",
            name="Nikon Z f Mirrorless Body (Refurbished)",
            slug="z-f-refurbished",
            category="Mirrorless Cameras (Z Series)",
            product_type_key="pt-mirrorless-cameras",
            product_url=f"{NIKON_BASE_URL}/p/z-f-refurbished/1761Q/overview",
            image_url="",
            refurb_reg_cents=149995,
            refurb_sale_cents=149995,
            new_retail_cents=199995,
            true_msrp_cents=199995,
            msrp_source="new_catalog",
            promo_message="",
            is_on_stock=False,
            available_quantity=0,
            add_to_cart_status="OUT_OF_STOCK",
        ),
        VariantSnapshot(
            sku="20082B",
            product_key="20082Q",
            name="AF-S NIKKOR 500mm f/5.6E PF ED VR (Refurbished)",
            slug="af-s-nikkor-500mm-f5-6e-pf-ed-vr-refurbished",
            category="F-Mount DSLR Lenses (AF-S / AF-P / PC)",
            product_type_key="pt-lenses",
            product_url=f"{NIKON_BASE_URL}/p/af-s-nikkor-500mm-f5-6e-pf-ed-vr-refurbished/20082Q/overview",
            image_url="",
            refurb_reg_cents=239995,
            refurb_sale_cents=239995,
            new_retail_cents=359995,
            true_msrp_cents=359995,
            msrp_source="new_catalog",
            promo_message="",
            is_on_stock=False,
            available_quantity=0,
            add_to_cart_status="OUT_OF_STOCK",
        ),
    ]


def _make_discovered_oos_variants() -> list[VariantSnapshot]:
    return [
        VariantSnapshot(
            sku="1890Q",
            product_key="1890Q",
            name="Nikon Z6III Mirrorless Body (Refurbished)",
            slug="z6iii-refurbished",
            category="Mirrorless Cameras (Z Series)",
            product_type_key="pt-mirrorless-cameras",
            product_url=f"{NIKON_BASE_URL}/p/z6iii-refurbished/1890Q/overview",
            image_url="",
            refurb_reg_cents=199995,
            refurb_sale_cents=199995,
            new_retail_cents=249995,
            true_msrp_cents=249995,
            msrp_source="new_catalog",
            promo_message="",
            is_on_stock=False,
            available_quantity=0,
            add_to_cart_status="OUT_OF_STOCK",
        ),
    ]


class StubScraper(NikonUSAClient):
    """Offline replacement for NikonUSAClient returning fixed data."""

    def __init__(self, db: TrackerDatabase) -> None:
        super().__init__(db=db)
        self.should_fail: bool = False
        self._seeded = _make_seeded_variants()
        self._discovered = _make_discovered_oos_variants()

    def _check_fail(self) -> None:
        if self.should_fail:
            raise RuntimeError("Nikon is not responding")

    async def aclose(self) -> None:
        return None

    async def fetch_refurbished_catalog(self) -> list[VariantSnapshot]:
        self._check_fail()
        return [v.model_copy(deep=True) for v in self._seeded if v.is_on_stock]

    async def fetch_watchlist_items(
        self, watchlist: list[WatchlistEntry], catalog_skus: set[str]
    ) -> tuple[list[VariantSnapshot], set[str]]:
        self._check_fail()
        known = {v.sku.upper(): v for v in self._seeded + self._discovered}
        results: list[VariantSnapshot] = []
        for entry in watchlist:
            sku = entry.sku.upper()
            if not entry.enabled or sku in catalog_skus:
                continue
            if sku in known:
                results.append(known[sku].model_copy(deep=True))
        return results, set()

    async def fetch_product_by_url_or_slug(
        self, slug: str, product_key: str
    ) -> list[VariantSnapshot]:
        self._check_fail()
        key_upper = product_key.strip().upper()
        for variant in self._seeded + self._discovered:
            if variant.product_key.upper() == key_upper or variant.sku.upper() == key_upper:
                return [variant.model_copy(deep=True)]

        for item in load_refurbished_catalog():
            if (
                str(item.get("product_key", "")).upper() == key_upper
                or str(item.get("sku", "")).upper() == key_upper
            ):
                refurb_cents = int(round(float(item.get("refurb_dollars") or 999.95) * 100))
                msrp_raw = item.get("msrp_dollars")
                msrp_cents = int(round(float(msrp_raw) * 100)) if msrp_raw else None
                item_slug = str(item.get("slug") or slug)
                item_key = str(item.get("product_key") or key_upper)
                return [
                    VariantSnapshot(
                        sku=str(item.get("sku") or key_upper),
                        product_key=item_key,
                        name=str(item.get("label") or f"Nikon Refurbished {key_upper}"),
                        slug=item_slug,
                        category=str(item.get("category") or "Refurbished Gear"),
                        product_url=f"{NIKON_BASE_URL}/p/{item_slug}/{item_key}/overview",
                        image_url="",
                        refurb_reg_cents=refurb_cents,
                        refurb_sale_cents=refurb_cents,
                        new_retail_cents=msrp_cents,
                        true_msrp_cents=msrp_cents,
                        msrp_source="new_catalog" if msrp_cents else "unknown",
                        is_on_stock=False,
                        available_quantity=0,
                        add_to_cart_status="OUT_OF_STOCK",
                    )
                ]

        return [
            VariantSnapshot(
                sku=key_upper,
                product_key=key_upper,
                name=f"Nikon Refurbished {key_upper}",
                slug=slug,
                category="Refurbished Gear",
                product_url=f"{NIKON_BASE_URL}/p/{slug}/{key_upper}/overview",
                image_url="",
                refurb_reg_cents=99995,
                refurb_sale_cents=99995,
                new_retail_cents=149995,
                true_msrp_cents=149995,
                msrp_source="new_catalog",
                is_on_stock=False,
                available_quantity=0,
                add_to_cart_status="OUT_OF_STOCK",
            )
        ]

    async def discover_all_refurbished_from_sitemap(self) -> list[VariantSnapshot]:
        self._check_fail()
        return [v.model_copy(deep=True) for v in self._seeded + self._discovered]


class StubDispatcher(AlertDispatcher):
    """Records alerts as sent through desktop without notifications, sound, browser, or HTTP."""

    def _record(self, alert: AlertEvent) -> AlertEvent:
        alert.channels_sent = ["desktop"]
        if self.db is not None:
            self.db.log_alert(alert)
        return alert

    async def dispatch(self, alert: AlertEvent, settings: TrackerSettings) -> AlertEvent:
        return self._record(alert)

    async def dispatch_batch(
        self, alerts: list[AlertEvent], settings: TrackerSettings
    ) -> list[AlertEvent]:
        return [self._record(ev) for ev in alerts]

    async def dispatch_channel(
        self, alert: AlertEvent, settings: TrackerSettings, channel: str = "all"
    ) -> AlertEvent:
        return self._record(alert)


def seed_database(
    db: TrackerDatabase,
    scheduler: TrackerScheduler,
    scraper: StubScraper,
    dispatcher: StubDispatcher,
) -> None:
    """Clear all state and load the fixed seeded dataset."""
    now = datetime.now(timezone.utc)
    today_start = now.replace(hour=0, minute=0, second=0, microsecond=0)

    with db._connect() as conn:
        conn.execute("DELETE FROM products_variants")
        conn.execute("DELETE FROM price_stock_history")
        conn.execute("DELETE FROM watchlist")
        conn.execute("DELETE FROM alerts_log")
        conn.execute("DELETE FROM settings")
        conn.execute("DELETE FROM watch_rules")
        conn.execute("DELETE FROM snoozes")
        conn.execute("DELETE FROM check_gaps")
    db._invalidate_cache()

    db.save_settings(TrackerSettings())
    db.upsert_variants_batch(_make_seeded_variants())

    # Replace 1663B history with 6 distinct UTC days showing price drops, sales, and restocks.
    t_today_end = now
    t_today_start = max(today_start, now - timedelta(hours=6))
    t_today_mid = t_today_start + (t_today_end - t_today_start) / 2

    history_rows = [
        (today_start - timedelta(days=5) + timedelta(hours=12), 149995, 149995, 234995, 1, 14),
        (today_start - timedelta(days=4) + timedelta(hours=12), 149995, 149995, 234995, 1, 10),
        (today_start - timedelta(days=3) + timedelta(hours=12), 139995, 149995, 234995, 1, 5),
        (today_start - timedelta(days=2) + timedelta(hours=12), 139995, 149995, 234995, 1, 12),
        (today_start - timedelta(days=1) + timedelta(hours=12), 119995, 149995, 234995, 1, 10),
        (t_today_start, 109995, 149995, 234995, 1, 10),
        (t_today_mid, 109995, 149995, 234995, 1, 12),
        (t_today_end, 109995, 149995, 234995, 1, 6),
    ]
    with db._connect() as conn:
        conn.execute("DELETE FROM price_stock_history WHERE sku = ?", ("1663B",))
        conn.executemany(
            """
            INSERT INTO price_stock_history
            (sku, refurb_sale_cents, refurb_reg_cents, true_msrp_cents, is_on_stock, available_quantity, recorded_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            [
                ("1663B", sale, reg, msrp, stock, qty, ts.isoformat())
                for ts, sale, reg, msrp, stock, qty in history_rows
            ],
        )
        conn.execute(
            """
            UPDATE products_variants
            SET lowest_seen_cents = ?, highest_seen_cents = ?
            WHERE sku = ?
            """,
            (109995, 149995, "1663B"),
        )
    db._invalidate_cache()

    db.upsert_watchlist(
        WatchlistEntry(
            sku="1761Q",
            slug="z-f-refurbished",
            product_key="1761Q",
            label="Nikon Z f Mirrorless Body (Refurbished)",
            max_price_dollars=1400.0,
            min_discount_pct_msrp=30.0,
            notify_on_restock=True,
            notify_on_price_drop=True,
            auto_open_browser=False,
            created_at=(now - timedelta(days=3)).isoformat(),
        )
    )
    db.upsert_watchlist(
        WatchlistEntry(
            sku="1695B",
            slug="z-8-refurbished",
            product_key="1695Q",
            label="Nikon Z 8 Mirrorless Body (Refurbished)",
            max_price_dollars=2200.0,
            min_discount_pct_msrp=50.0,
            notify_on_restock=True,
            notify_on_price_drop=True,
            auto_open_browser=True,
            created_at=(now - timedelta(days=1)).isoformat(),
        )
    )

    db.save_watch_rule(
        WatchRule(category="NIKKOR Z Lenses & Teleconverters", max_price_dollars=500)
    )
    _seed_restocks(db, now)

    db.log_alert(
        AlertEvent(
            event_type="SUB_50_MSRP",
            sku="1663B",
            name="Nikon Z 6II + NIKKOR Z 24-70mm f/4 S Kit (Refurbished)",
            title="53% off MSRP: Nikon Z 6II Kit ($1,099.95)",
            message="Refurb sale $1,099.95 vs $2,349.95 MSRP (6 in stock).",
            product_url=f"{NIKON_BASE_URL}/p/z-6ii-refurbished/1659B/overview",
            image_url="",
            effective_price_dollars=1099.95,
            msrp_dollars=2349.95,
            discount_pct_vs_msrp=53.2,
            available_quantity=6,
            channels_sent=["desktop"],
            triggered_at=(now - timedelta(hours=2)).isoformat(),
        )
    )
    db.log_alert(
        AlertEvent(
            event_type="WATCHLIST_PRICE",
            sku="1695B",
            name="Nikon Z 8 Mirrorless Body (Refurbished)",
            title="Watchlist deal: Nikon Z 8 Mirrorless Body ($1,999.95)",
            message="Matched watchlist target at $1,999.95 vs $3,999.95 MSRP (2 left).",
            product_url=f"{NIKON_BASE_URL}/p/z-8-refurbished/1695Q/overview",
            image_url="",
            effective_price_dollars=1999.95,
            msrp_dollars=3999.95,
            discount_pct_vs_msrp=50.0,
            available_quantity=2,
            channels_sent=["desktop"],
            triggered_at=(now - timedelta(minutes=15)).isoformat(),
        )
    )

    scraper.should_fail = False
    dispatcher.mute_desktop = False
    scheduler.is_paused = False
    scheduler.is_polling_now = False
    scheduler.last_error = None
    scheduler.last_changed_skus = []
    scheduler.last_triggered_alerts = []
    scheduler.total_polls = 1
    scheduler.last_poll_at = now.isoformat()
    scheduler.last_poll_duration_ms = 42
    scheduler.next_poll_at = None


def _seed_restocks(db: TrackerDatabase, now: datetime) -> None:
    """Twelve restocks of two items that sold out, all around 10 AM and mostly on Tuesdays."""
    ten = now.astimezone().replace(hour=10, minute=20, second=0, microsecond=0)
    last_tuesday = ten - timedelta(days=(ten.weekday() - 1) % 7 or 7)
    rows: list[tuple[str, int, datetime]] = []
    for week in range(6):
        day = last_tuesday - timedelta(weeks=week)
        for sku, back, hours in (
            ("1761Q", day, 5),
            ("20082B", day - timedelta(days=5 if week % 2 else 0), 30),
        ):
            rows.append((sku, 0, back - timedelta(hours=2)))
            rows.append((sku, 1, back))
            rows.append((sku, 0, back + timedelta(hours=hours)))
    with db._connect() as conn:
        for sku in ("1761Q", "20082B"):
            conn.execute("DELETE FROM price_stock_history WHERE sku = ?", (sku,))
        conn.executemany(
            """
            INSERT INTO price_stock_history
            (sku, refurb_sale_cents, refurb_reg_cents, true_msrp_cents, is_on_stock, available_quantity, recorded_at)
            VALUES (?, 149995, 149995, 199995, ?, ?, ?)
            """,
            [
                (sku, stock, 3 * stock, at.astimezone(timezone.utc).isoformat())
                for sku, stock, at in rows
            ],
        )


class StubAutostart(Autostart):
    """Remembers the choice instead of changing the computer."""

    def __init__(self) -> None:
        super().__init__(["tracker"])
        self.on = False

    def is_on(self) -> bool:
        return self.on

    def set(self, on: bool) -> None:
        self.on = on


class FailRequest(BaseModel):
    fail: bool = True


def build_app(db_path: Path) -> FastAPI:
    """Create the e2e FastAPI application backed by an isolated SQLite database."""
    db = TrackerDatabase(db_path)
    scraper = StubScraper(db=db)
    dispatcher = StubDispatcher(db=db)
    scheduler = TrackerScheduler(db=db, scraper=scraper, dispatcher=dispatcher)
    seed_database(db, scheduler, scraper, dispatcher)

    autostart = StubAutostart()
    app = create_app(
        db=db, scheduler=scheduler, start_background_poller=False, autostart=autostart
    )

    @app.post("/__test__/reset")
    async def test_reset() -> dict[str, object]:
        autostart.on = False
        seed_database(db, scheduler, scraper, dispatcher)
        status = scheduler.get_status()
        scheduler.broadcast_event("status_updated", status)
        return {"ok": True, "status": status}

    @app.post("/__test__/fail")
    async def test_fail(body: FailRequest) -> dict[str, bool]:
        scraper.should_fail = body.fail
        return {"fail": scraper.should_fail}

    return app


def main() -> None:
    parser = argparse.ArgumentParser(description="Run offline e2e server for dashboard tests.")
    parser.add_argument("--port", type=int, default=8479, help="TCP port on 127.0.0.1")
    args = parser.parse_args()

    tmp_dir = Path(tempfile.mkdtemp(prefix="nikon-tracker-e2e-"))
    app = build_app(tmp_dir / "e2e.db")

    # Uvicorn re-raises SIGTERM after ASGI shutdown before returning, so remove tmp_dir in lifespan.
    base_lifespan = app.router.lifespan_context

    @asynccontextmanager
    async def cleanup_lifespan(target: FastAPI) -> AsyncIterator[None]:
        async with base_lifespan(target):
            try:
                yield
            finally:
                shutil.rmtree(tmp_dir, ignore_errors=True)

    app.router.lifespan_context = cleanup_lifespan
    try:
        uvicorn.run(app, host="127.0.0.1", port=args.port, log_level="info")
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)


if __name__ == "__main__":
    main()

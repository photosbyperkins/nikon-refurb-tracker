"""Watch rules, new arrivals, restocks and the comparison with the price new."""

from __future__ import annotations

import csv
import io
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

import pytest
import respx
from fastapi.testclient import TestClient
from pydantic import ValidationError

from nikon_tracker.database import TrackerDatabase
from nikon_tracker.models import TrackerSettings, VariantSnapshot, WatchlistEntry, WatchRule
from nikon_tracker.notifier import evaluate_variant_alerts
from nikon_tracker.scheduler import TrackerScheduler
from nikon_tracker.scraper import NIKON_BASE_URL, NikonUSAClient
from nikon_tracker.web.app import create_app

Z_LENSES = "NIKKOR Z Lenses & Teleconverters"
NOW = datetime.now(timezone.utc)


def _item(sku: str = "20126Q", price: int = 45000, **changes: Any) -> VariantSnapshot:
    return VariantSnapshot(
        **{
            "sku": sku,
            "product_key": sku,
            "name": "NIKKOR Z 35mm f/1.4",
            "slug": "nikkor-z-35mm-f14-refurbished",
            "category": Z_LENSES,
            "product_type_key": "pt-lenses",
            "product_url": f"{NIKON_BASE_URL}/p/nikkor-z-35mm-f14-refurbished/{sku}/overview",
            "refurb_reg_cents": price,
            "refurb_sale_cents": price,
            "true_msrp_cents": 67995,
            "is_on_stock": True,
            "available_quantity": 4,
            **changes,
        }
    )


@pytest.fixture
def db(tmp_path: Path) -> TrackerDatabase:
    db = TrackerDatabase(tmp_path / "tracker.db")
    db.save_settings(TrackerSettings(desktop_notifications_enabled=False))
    return db


@pytest.fixture
def client(db: TrackerDatabase) -> TestClient:
    return TestClient(create_app(db=db, start_background_poller=False))


class Listed:
    def __init__(self, *items: VariantSnapshot) -> None:
        self.items = list(items)

    async def fetch_refurbished_catalog(self) -> list[VariantSnapshot]:
        return [item.model_copy() for item in self.items]

    async def fetch_watchlist_items(self, *_: object) -> tuple[list[VariantSnapshot], set[str]]:
        return [], set()


# --- Watch rules ---


@pytest.mark.parametrize(
    ("rule", "fits"),
    [
        ({"category": Z_LENSES, "max_price_dollars": 500}, True),
        ({"category": Z_LENSES, "max_price_dollars": 449.99}, False),
        ({"category": "DSLR Cameras", "max_price_dollars": 500}, False),
        ({"mount": "Z-Mount FX"}, True),
        ({"mount": "Z-Mount DX"}, False),
        ({"search": "35MM nikkor"}, True),
        ({"search": "35mm 1.8"}, False),
        ({"search": "20126"}, True),
        ({"min_discount_pct_msrp": 33}, True),
        ({"min_discount_pct_msrp": 34}, False),
    ],
)
def test_every_condition_must_hold(rule: dict[str, Any], fits: bool) -> None:
    assert WatchRule(**rule).matches(_item()) is fits
    assert not WatchRule(**rule).matches(_item(is_on_stock=False))


def test_unknown_discount_never_fits_a_discount_rule() -> None:
    assert not WatchRule(min_discount_pct_msrp=5).matches(_item(true_msrp_cents=None))


@pytest.mark.parametrize(
    ("rule", "title"),
    [
        ({"name": " Fast primes ", "search": "f/1.4"}, "Fast primes"),
        ({"category": Z_LENSES, "max_price_dollars": 500}, "NIKKOR Z Lenses & Teleconverters, up to $500"),
        ({"search": "Z 8", "min_discount_pct_msrp": 32.5}, "“Z 8”, 32.5% off or more"),
        ({"max_price_dollars": 99.5}, "Anything up to $99.50"),
    ],
)
def test_a_rule_without_a_name_describes_itself(rule: dict[str, Any], title: str) -> None:
    assert WatchRule(**rule).title == title


@pytest.mark.parametrize(
    "rule",
    [
        {},
        {"name": "Everything"},
        {"search": "  "},
        {"max_price_dollars": 0},
        {"min_discount_pct_msrp": 100},
    ],
)
def test_a_rule_needs_a_real_condition(client: TestClient, rule: dict[str, Any]) -> None:
    with pytest.raises(ValidationError):
        WatchRule(**rule)
    assert client.post("/api/watch-rules", json=rule).status_code == 422


def test_rules_api_and_backup(client: TestClient, db: TrackerDatabase, tmp_path: Path) -> None:
    db.upsert_variants_batch([_item(), _item("1695Q", 300000, category="Mirrorless")])
    added = client.post("/api/watch-rules", json={"search": "35mm", "max_price_dollars": 500}).json()
    assert (added["title"], added["matching_now"]) == ("“35mm”, up to $500", 1)
    path = f"/api/watch-rules/{added['id']}"
    changed = client.put(path, json={"max_price_dollars": 5000}).json()
    assert (changed["id"], changed["matching_now"]) == (added["id"], 2)
    assert client.get("/api/watch-rules").json()["items"] == [changed]

    backup = client.get("/api/backup").json()
    assert client.delete(path).status_code == 200
    assert client.delete(path).status_code == 404
    assert client.put(path, json={"search": "x"}).status_code == 404
    for _ in range(2):  # Twice, and there's still one.
        assert client.post("/api/backup", json=backup).json()["rules_restored"] == 1
    [restored] = client.get("/api/watch-rules").json()["items"]
    assert restored["title"] == "Anything up to $5,000"
    # A backup from before rules, and one with a broken rule.
    assert client.post("/api/backup", json={"watchlist": []}).json()["rules_restored"] == 0
    assert client.post("/api/backup", json={"watch_rules": [{}, 3]}).json()["rules_restored"] == 0


@pytest.mark.asyncio
async def test_a_rule_alerts_once_per_deal(db: TrackerDatabase) -> None:
    db.save_watch_rule(WatchRule(category=Z_LENSES, max_price_dollars=500))
    db.save_watch_rule(WatchRule(name="Any 35mm", search="35mm"))
    db.save_watch_rule(WatchRule(name="Off", search="35mm", enabled=False))
    shop = Listed(_item(), _item("1695Q", 300000, name="Z 8", category="Mirrorless"))
    checks = TrackerScheduler(db=db, scraper=shop)  # type: ignore[arg-type]
    _, [alert] = await checks.run_once()
    assert (alert.event_type, alert.sku) == ("RULE_MATCH", "20126Q")
    assert "up to $500; Any 35mm." in alert.message
    assert (await checks.run_once())[1] == []


def test_an_item_on_the_watchlist_is_not_reported_twice() -> None:
    watch = WatchlistEntry(sku="20126Q", slug="x", product_key="20126Q", label="35", max_price_dollars=500)
    rule = WatchRule(search="35mm")
    for watchlist, expected in (({"20126Q": watch}, "WATCHLIST_PRICE"), ({}, "RULE_MATCH")):
        [event] = evaluate_variant_alerts(
            None, _item(price=30000), TrackerSettings(), watchlist, rules=[rule]
        )
        assert event.event_type == expected


# --- New arrivals ---


@pytest.mark.asyncio
async def test_new_arrivals(db: TrackerDatabase) -> None:
    shop = Listed(_item())
    checks = TrackerScheduler(db=db, scraper=shop)  # type: ignore[arg-type]
    assert (await checks.run_once())[1] == []  # At the first check, everything is new.

    shop.items += [
        _item("99991Q", name="Z 99"),
        _item("20126B"),  # The same lens under Nikon's other ending.
        _item("1695Q", 390000, name="Z 8", true_msrp_cents=399995),  # In the bundled catalog.
    ]
    _, [alert] = await checks.run_once()
    assert (alert.event_type, alert.sku) == ("NEW_ARRIVAL", "99991Q")
    assert (await checks.run_once())[1] == []

    db.save_settings(db.get_settings().model_copy(update={"alert_on_new_arrivals": False}))
    shop.items.append(_item("99992Q"))
    assert (await checks.run_once())[1] == []


@pytest.mark.asyncio
async def test_a_new_arrival_at_half_price_is_a_hot_deal(db: TrackerDatabase) -> None:
    shop = Listed(_item())
    checks = TrackerScheduler(db=db, scraper=shop)  # type: ignore[arg-type]
    await checks.run_once()
    shop.items.append(_item("99991Q", 20000))
    _, [alert] = await checks.run_once()
    assert alert.event_type == "SUB_50_MSRP"


# --- Restocks ---


def _history(db: TrackerDatabase, sku: str, *points: tuple[float, bool]) -> None:
    """Replace an item's history with (days ago, in stock) points."""
    db.upsert_variants_batch([_item(sku)])
    with db._connect() as conn:
        conn.execute("DELETE FROM price_stock_history WHERE sku = ?", (sku,))
        for days_ago, in_stock in points:
            conn.execute(
                """INSERT INTO price_stock_history (sku, refurb_sale_cents, refurb_reg_cents,
                is_on_stock, available_quantity, recorded_at) VALUES (?, 1, 1, ?, ?, ?)""",
                (sku, in_stock, int(in_stock), (NOW - timedelta(days=days_ago)).isoformat()),
            )


def test_restocks(client: TestClient, db: TrackerDatabase) -> None:
    _history(
        db,
        "20126Q",
        (200, True),
        (100, False),  # Sold out before the period, back within it.
        (30, True),
        (29.5, True),  # The daily entry of an item that stays in stock.
        (29, False),
        (10, True),
        (9.75, False),
        (1, True),
    )
    _history(db, "1695Q", (40, True), (5, False), (4, True))
    _history(db, "1761Q", (3, True))  # Always in stock, as far as anyone knows.

    mine = client.get("/api/history/20126q").json()["restocks"]
    assert [r["hours_in_stock"] for r in mine] == [None, 6.0, 24.0]
    assert [r["sold_out_at"] is None for r in mine] == [True, False, False]
    everything = client.get("/api/restocks").json()["items"]
    assert [r["sku"] for r in everything] == ["20126Q", "1695Q", "20126Q", "20126Q"]
    assert everything[0]["name"] == "NIKKOR Z 35mm f/1.4"
    assert all(r["time_is_known"] for r in everything)


def test_a_restock_while_the_tracker_was_off_has_no_known_time(db: TrackerDatabase) -> None:
    usual = timedelta(minutes=15)
    assert not db.has_checked_before()
    assert db.record_check(NOW - timedelta(days=12), usual) is False
    assert db.record_check(NOW - timedelta(days=9.9), usual) is True
    for minutes in (0, 10, 20):
        db.record_check(NOW - timedelta(days=9.9) + timedelta(minutes=minutes), usual)
    _history(db, "20126Q", (20, False), (15, True), (10, False), (9.95, True), (9.8, False))
    late, seen = db.get_restocks("20126Q")
    assert (late.time_is_known, late.hours_in_stock) == (False, None)
    # This one's return was seen, but not its end.
    assert (seen.time_is_known, seen.hours_in_stock) == (True, None)


# --- Against the price new ---


@pytest.mark.parametrize(
    ("changes", "savings"),
    [
        ({}, 129.95),
        ({"new_retail_cents": 44000}, -10.0),
        ({"new_availability": "backorder"}, 129.95),
        ({"new_availability": "unavailable"}, None),
        ({"new_availability": "unknown"}, None),
        ({"new_price_checked_at": (NOW - timedelta(hours=25)).isoformat()}, None),
        ({"new_price_checked_at": None}, None),
        ({"new_retail_cents": None}, None),
    ],
)
def test_savings_against_new_need_a_price_you_can_buy_at(
    changes: dict[str, Any], savings: float | None
) -> None:
    today = {
        "new_retail_cents": 57995,
        "new_availability": "in_stock",
        "new_price_checked_at": NOW.isoformat(),
    }
    assert _item(**{**today, **changes}).savings_vs_new_dollars == savings


@pytest.mark.parametrize(
    ("new_cents", "availability", "ending"),
    [
        (57995, "in_stock", "4 in stock."),
        (44000, "in_stock", "Buying it new costs less: $440.00."),
        (45000, "backorder", "Buying it new costs the same: $450.00, on back order."),
    ],
)
def test_alerts_say_when_new_is_no_dearer(new_cents: int, availability: str, ending: str) -> None:
    item = _item(
        new_retail_cents=new_cents,
        new_availability=availability,
        new_price_checked_at=NOW.isoformat(),
    )
    settings = TrackerSettings(global_discount_threshold_pct=30)
    [event] = evaluate_variant_alerts(None, item, settings, {})
    assert event.message.endswith(ending)


def test_filter_and_export(client: TestClient, db: TrackerDatabase) -> None:
    today = {"new_availability": "in_stock", "new_price_checked_at": NOW.isoformat()}
    db.upsert_variants_batch(
        [
            _item("A1B", new_retail_cents=57995, **today),
            _item("A2B", new_retail_cents=45000, **today),
            _item("A3B"),
        ]
    )
    deals = client.get("/api/deals?cheaper_than_new_only=true").json()["items"]
    assert {d["sku"] for d in deals} == {"A1B", "A3B"}
    rows = list(csv.DictReader(io.StringIO(client.get("/api/deals/export.csv").text)))
    exported = {r["SKU"]: (r["New Price Today ($)"], r["Savings vs New Today ($)"]) for r in rows}
    assert exported == {"A1B": ("579.95", "129.95"), "A2B": ("450.00", "0.00"), "A3B": ("", "")}


def _new_page(price: int, status: str, on_stock: bool) -> dict[str, Any]:
    variant = {
        "sku": "20126",
        "price": {"centAmount": price, "custom": {"fields": {"basePrice": {"centAmount": 67995}}}},
        "isOnStock": on_stock,
        "addToCartStatus": status,
    }
    product = {"product": {"key": "20126", "variants": [variant]}}
    return {"pageProps": {"data": {"data": {"dataSources": {"p": product}}}}}


@pytest.mark.asyncio
async def test_the_price_new_is_read_again_later(db: TrackerDatabase) -> None:
    page_url = f"{NIKON_BASE_URL}/_next/data/b1/en-US/p/nikkor-z-35mm-f14/20126/overview.json"

    async def resolve(client: NikonUSAClient) -> VariantSnapshot:
        item = _item(true_msrp_cents=None)
        await client._resolve_msrps_batch(await client._get_client(), [item])
        return db.upsert_variant(item)[1]

    def age(client: NikonUSAClient, **amount: float) -> None:
        """As if the last reading was that long ago, in memory and in the database."""
        client._new_prices.clear()
        client._look_again_at.clear()
        with db._connect() as conn:
            conn.execute(
                "UPDATE products_variants SET new_price_checked_at = ?",
                ((datetime.now(timezone.utc) - timedelta(**amount)).isoformat(),),
            )
        db._invalidate_cache()

    client = NikonUSAClient(db)
    client.build_id = "b1"
    with respx.mock as http:
        page = http.get(page_url).respond(200, json=_new_page(57995, "ADD_TO_CART", True))
        item = await resolve(client)
        assert (item.new_retail_dollars, item.new_availability) == (579.95, "in_stock")
        assert (item.msrp_dollars, item.savings_vs_new_dollars) == (679.95, 129.95)

        # Known for some hours, also after a restart.
        page.respond(200, json=_new_page(43995, "BACKORDER", False))
        await resolve(client)
        age(client, hours=5)
        await resolve(client)
        assert page.call_count == 1

        age(client, hours=7)
        item = await resolve(client)
        assert (item.savings_vs_new_dollars, item.new_availability) == (-10.05, "backorder")

        # A page that fails isn't asked for with every check, and yesterday's price isn't today's.
        page.respond(503)
        age(client, hours=23)
        assert (await resolve(client)).savings_vs_new_dollars == -10.05
        await resolve(client)
        assert page.call_count == 3
        age(client, hours=25)
        item = await resolve(client)
        assert (item.savings_vs_new_dollars, item.msrp_dollars) == (None, 679.95)

        # Nor does a failed page let the lower base price on the refurbished list replace the MSRP.
        listed = _item(true_msrp_cents=50000, msrp_source="refurb_base")
        age(client, hours=100)
        with db._connect() as conn:
            conn.execute("UPDATE products_variants SET msrp_updated_at = '2026-01-01T00:00:00+00:00'")
        await client._resolve_msrps_batch(await client._get_client(), [listed])
        assert (listed.msrp_dollars, listed.msrp_source) == (679.95, "new_catalog")

        # An MSRP you typed in stays, while Nikon's price is still followed.
        db.set_manual_msrp("20126Q", 700)
        page.respond(200, json=_new_page(57995, "OUT_OF_STOCK", False))
        age(client, hours=7)
        item = await resolve(client)
        assert (item.msrp_dollars, item.msrp_source) == (700, "manual")
        assert (item.new_retail_dollars, item.new_availability) == (579.95, "unavailable")
    await client.aclose()

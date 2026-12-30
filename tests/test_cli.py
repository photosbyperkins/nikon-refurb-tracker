"""Command output and SQLite state for the offline CLI commands."""

from __future__ import annotations

from functools import partial
from pathlib import Path
from unittest.mock import AsyncMock

import pytest
from rich.console import Console

from nikon_tracker import cli, scheduler
from nikon_tracker.database import TrackerDatabase
from nikon_tracker.models import TrackerSettings, VariantSnapshot
from nikon_tracker.scraper import NikonUSAClient


@pytest.fixture
def db(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> TrackerDatabase:
    path = tmp_path / "cli.db"
    monkeypatch.setenv("NIKON_TRACKER_DB", str(path))
    # The same borders on every system: a Windows console gets simpler ones, which _table_rows
    # can't tell from the header's.
    plain = partial(Console, width=160, force_terminal=False, legacy_windows=False)
    monkeypatch.setattr(cli, "Console", plain)
    catalog = [
        {
            "sku": "1781Q",
            "product_key": "1737Q",
            "slug": "z-30-refurbished",
            "label": "Z 30 Kit",
            "category": "Mirrorless",
            "refurb_dollars": 449.95,
            "msrp_dollars": 999.95,
            "discount_pct_vs_msrp": 55.0,
            "is_on_stock": True,
            "qty": 2,
        },
        {"sku": "1695Q", "label": "Z 8 Body", "category": "Mirrorless"},
        {"sku": "20089B", "label": "Lens Kit", "category": "Lenses"},
    ]
    monkeypatch.setattr(cli, "load_refurbished_catalog", lambda: catalog)
    database = TrackerDatabase(path)
    database.save_settings(
        TrackerSettings(desktop_notifications_enabled=False, desktop_sound_enabled=False)
    )
    return database


def _table_rows(output: str) -> list[list[str]]:
    return [
        [cell.strip() for cell in line.split("│")[1:-1]]
        for line in output.splitlines()
        if line.startswith("│")
    ]


def test_catalog_filters_by_category_and_search(
    db: TrackerDatabase, capsys: pytest.CaptureFixture[str]
) -> None:
    assert cli.main(["catalog", "--search", "KIT", "--category", "mirror"]) == 0
    output = capsys.readouterr()
    assert output.err == ""
    assert "NikonUSA Refurbished & Out-of-Stock Catalog (1 / 3 SKUs)" in output.out
    assert _table_rows(output.out) == [
        ["1781Q", "Mirrorless", "Z 30 Kit", "2 in stock", "$449.95", "$999.95", "* 55.0% OFF"]
    ]
    assert db.get_all_variants() == []


def _snapshot(sku: str, name: str, price: int, quantity: int) -> VariantSnapshot:
    return VariantSnapshot(
        sku=sku,
        product_key=sku,
        name=name,
        slug="camera-refurbished",
        product_url=f"https://www.nikonusa.com/p/camera-refurbished/{sku}/overview",
        refurb_reg_cents=80000,
        refurb_sale_cents=price,
        true_msrp_cents=100000,
        msrp_source="new_catalog",
        is_on_stock=quantity > 0,
        available_quantity=quantity,
    )


@pytest.mark.parametrize("sub50", [False, True])
def test_check_filters_display_but_stores_all_snapshots(
    db: TrackerDatabase,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
    sub50: bool,
) -> None:
    client = AsyncMock(spec=NikonUSAClient)
    client.fetch_refurbished_catalog.return_value = [
        _snapshot("1659B", "Z 6II", 75000, 2),
        _snapshot("1695Q", "Z 8", 50000, 1),
    ]
    client.fetch_watchlist_items.return_value = ([_snapshot("1761Q", "Z f", 45000, 0)], set())
    monkeypatch.setattr(scheduler, "NikonUSAClient", lambda db: client)

    assert cli.main(["check", "--sub50"] if sub50 else ["check"]) == 0
    output = capsys.readouterr()
    assert output.err == ""
    expected = [
        ["1695Q", "Z 8", "1 in stock", "$500.00", "$800.00", "$1,000.00", "* 50.0% OFF (50.0%)"]
    ]
    if not sub50:
        expected.append(
            ["1659B", "Z 6II", "2 in stock", "$750.00", "$800.00", "$1,000.00", "25.0% off"]
        )
    assert _table_rows(output.out) == expected
    assert f"NikonUSA Refurbished Deals ({len(expected)} shown" in output.out
    assert "Triggered 1 new alert(s) during this scan!" in output.out
    assert {v.sku: (v.refurb_sale_cents, v.available_quantity) for v in db.get_all_variants()} == {
        "1695Q": (50000, 1),
        "1659B": (75000, 2),
        "1761Q": (45000, 0),
    }
    assert [(a.sku, a.event_type, a.channels_sent) for a in db.get_recent_alerts()] == [
        ("1695Q", "SUB_50_MSRP", [])
    ]


def test_watch_catalog_sku(db: TrackerDatabase, capsys: pytest.CaptureFixture[str]) -> None:
    assert cli.main(["watch", "1781q", "--max-price", "425.99", "--min-discount", "55"]) == 0
    output = capsys.readouterr()
    assert output.out == "Added Z 30 Kit [1781Q] to watchlist!\n"
    assert output.err == ""
    watch = {w.sku: w for w in db.get_watchlist()}
    assert set(watch) == {"1761Q", "1781Q"}
    item = watch["1781Q"]
    assert item.product_key == "1737Q"
    assert item.slug == "z-30-refurbished"
    assert item.label == "Z 30 Kit"
    assert item.max_price_dollars == 425.99
    assert item.min_discount_pct_msrp == 55.0


def test_watch_product_url(db: TrackerDatabase, capsys: pytest.CaptureFixture[str]) -> None:
    url = "https://www.nikonusa.com/p/z-8-refurbished/1695q/overview"
    assert cli.main(["watch", url]) == 0
    output = capsys.readouterr()
    assert output.out == "Added Nikon Refurbished 1695Q (z-8-refurbished) [1695Q] to watchlist!\n"
    assert output.err == ""
    item = next(w for w in db.get_watchlist() if w.sku == "1695Q")
    assert item.product_key == "1695Q"
    assert item.slug == "z-8-refurbished"
    assert item.max_price_dollars is None
    assert item.min_discount_pct_msrp == 50.0


def test_watch_unknown_sku(db: TrackerDatabase, capsys: pytest.CaptureFixture[str]) -> None:
    before = db.get_watchlist()
    assert cli.main(["watch", "UNKNOWN"]) == 1
    output = capsys.readouterr()
    assert output.out == ""
    assert output.err == (
        "Error: Please provide a valid NikonUSA /p/<slug>/<sku> URL or known catalog SKU.\n"
    )
    assert db.get_watchlist() == before


def test_watch_invalid_price(db: TrackerDatabase, capsys: pytest.CaptureFixture[str]) -> None:
    before = db.get_watchlist()
    with pytest.raises(SystemExit) as exc:
        cli.main(["watch", "1781Q", "--max-price", "cheap"])
    assert exc.value.code == 2
    output = capsys.readouterr()
    assert output.out == ""
    assert output.err.splitlines()[-1] == (
        "nikon-tracker watch: error: argument --max-price: invalid float value: 'cheap'"
    )
    assert db.get_watchlist() == before

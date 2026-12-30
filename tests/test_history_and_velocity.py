"""UTC daily rollups and sellout forecasts from timestamped stock observations."""

from __future__ import annotations

import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from unittest.mock import Mock

import pytest

from nikon_tracker import database
from nikon_tracker.database import TrackerDatabase
from nikon_tracker.models import VariantSnapshot


@pytest.fixture
def db(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> TrackerDatabase:
    clock = Mock(wraps=datetime)
    clock.now.return_value = datetime(2025, 3, 10, 12, tzinfo=timezone.utc)
    monkeypatch.setattr(database, "datetime", clock)
    return TrackerDatabase(tmp_path / "history.db")


def _insert_history(db: TrackerDatabase, rows: list[tuple[str, int, int]]) -> None:
    with sqlite3.connect(db.db_path) as conn:
        conn.executemany(
            """
            INSERT INTO price_stock_history
                (sku, recorded_at, refurb_sale_cents, refurb_reg_cents, true_msrp_cents,
                 available_quantity, is_on_stock)
            VALUES ('1695Q', ?, ?, 250000, 400000, ?, ?)
            """,
            [(timestamp, price, qty, qty > 0) for timestamp, price, qty in rows],
        )


def test_daily_history_across_utc_midnight(db: TrackerDatabase) -> None:
    # Out of insertion order. The first sale after midnight uses the previous close.
    _insert_history(
        db,
        [
            ("2025-03-02T12:00:00+00:00", 179999, 2),
            ("2025-03-01T23:59:59+00:00", 200000, 8),
            ("2025-03-02T00:00:00+00:00", 199995, 6),
            ("2025-03-02T06:00:00+00:00", 210050, 10),
            ("2025-03-02T23:59:59+00:00", 190025, 5),
            ("2025-03-03T00:00:00+00:00", 190025, 0),
        ],
    )
    first, second, third = db.get_daily_history("1695q")
    assert first["date"] == "2025-03-01"
    assert first["open_quantity"] == first["close_quantity"] == 8
    assert first["units_sold_est"] == first["units_restocked"] == 0
    assert second == {
        "date": "2025-03-02",
        "effective_price_dollars": 1900.25,
        "low_price_dollars": 1799.99,
        "high_price_dollars": 2100.50,
        "refurb_reg_dollars": 2500.0,
        "msrp_dollars": 4000.0,
        "is_on_stock": True,
        "open_quantity": 8,
        "close_quantity": 5,
        "available_quantity": 5,
        "high_quantity": 10,
        "low_quantity": 2,
        "net_quantity_change": -3,
        "units_sold_est": 10,
        "units_restocked": 7,
        "snapshots_count": 4,
        "recorded_at": "2025-03-02T23:59:59+00:00",
    }
    assert third["date"] == "2025-03-03"
    assert third["is_on_stock"] is False
    assert third["open_quantity"] == third["units_sold_est"] == 5
    assert third["close_quantity"] == 0
    assert db.get_daily_history("1695Q", limit_days=2) == [second, third]
    assert db.get_daily_history("OTHER") == []


def _variant(quantity: int) -> VariantSnapshot:
    return VariantSnapshot(
        sku="1695Q",
        product_key="1695Q",
        name="Z 8",
        slug="z-8-refurbished",
        product_url="https://www.nikonusa.com/p/z-8-refurbished/1695Q/overview",
        refurb_reg_cents=250000,
        refurb_sale_cents=190025,
        is_on_stock=quantity > 0,
        available_quantity=quantity,
    )


@pytest.mark.parametrize(
    ("quantity", "hours", "risk", "today", "forecast"),
    [
        (0, None, "out_of_stock", False, "Out of Stock"),
        (1, 0.5, "critical", True, "⚡ Sells out in < 1h"),
        (2, 1.0, "critical", True, "⚡ Sells out in ~1.0h"),
        (12, 6.0, "critical", True, "⚡ Sells out in ~6.0h"),
        (13, 6.5, "high", True, "🔥 Sells out today (~6h left)"),
        (48, 24.0, "high", True, "🔥 Sells out today (~24h left)"),
        (49, 24.5, "moderate", False, "⏳ ~1.0d supply left"),
        (144, 72.0, "moderate", False, "⏳ ~3.0d supply left"),
        (145, 72.5, "low", False, "~3d supply"),
    ],
)
def test_sellout_risk_boundaries(
    db: TrackerDatabase,
    quantity: int,
    hours: float | None,
    risk: str,
    today: bool,
    forecast: str,
) -> None:
    # Eight units sold in four hours, with a separate three-unit restock.
    _insert_history(
        db,
        [
            ("2025-03-10T08:00:00+00:00", 190025, quantity + 5),
            ("2025-03-10T09:00:00+00:00", 190025, quantity + 8),
            ("2025-03-10T12:00:00+00:00", 190025, quantity),
        ],
    )
    velocity = db.get_velocity_map([_variant(quantity)])
    assert velocity["1695Q"] == {
        "units_sold_24h": 8,
        "units_restocked_24h": 3,
        "units_sold_7d": 8,
        "net_change_24h": -5,
        "burn_rate_per_hour": 2.0,
        "burn_rate_per_day": 48.0,
        "estimated_hours_left": hours,
        "sellout_today_likely": today,
        "sellout_risk": risk,
        "sellout_forecast": forecast,
    }


@pytest.mark.parametrize(
    ("quantity", "risk", "forecast"),
    [(3, "low_stock", "⚠️ Low stock (3 left)"), (4, "low", "Stable stock")],
)
def test_no_sales(db: TrackerDatabase, quantity: int, risk: str, forecast: str) -> None:
    _insert_history(
        db,
        [
            ("2025-03-10T08:00:00+00:00", 190025, quantity),
            ("2025-03-10T12:00:00+00:00", 190025, quantity),
        ],
    )
    velocity = db.get_velocity_map([_variant(quantity)])["1695Q"]
    assert velocity["units_sold_24h"] == velocity["units_sold_7d"] == 0
    assert velocity["burn_rate_per_hour"] == 0.0
    assert velocity["estimated_hours_left"] is None
    assert velocity["sellout_today_likely"] is False
    assert velocity["sellout_risk"] == risk
    assert velocity["sellout_forecast"] == forecast


def test_weekly_rate_when_no_sales_in_last_day(db: TrackerDatabase) -> None:
    _insert_history(
        db,
        [
            ("2025-03-03T11:59:58+00:00", 190025, 100),
            ("2025-03-03T11:59:59+00:00", 190025, 45),
            ("2025-03-03T12:00:00+00:00", 190025, 24),
            ("2025-03-09T11:59:59+00:00", 190025, 3),
            ("2025-03-10T12:00:00+00:00", 190025, 3),
        ],
    )
    velocity = db.get_velocity_map([_variant(3)])["1695Q"]
    assert velocity["units_sold_24h"] == 0
    assert velocity["units_sold_7d"] == 42
    assert velocity["burn_rate_per_hour"] == 0.25
    assert velocity["burn_rate_per_day"] == 6.0
    assert velocity["estimated_hours_left"] == 12.0
    assert velocity["sellout_risk"] == "high"

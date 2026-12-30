"""Quiet hours, snoozes, and one summary when many alerts come at once."""

from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import parse_qs

import httpx
import pytest
import respx
from fastapi.testclient import TestClient
from pydantic import ValidationError

from nikon_tracker.database import TrackerDatabase
from nikon_tracker.models import AlertEvent, AlertType, TrackerSettings, VariantSnapshot
from nikon_tracker.notifier import AlertDispatcher
from nikon_tracker.scheduler import TrackerScheduler
from nikon_tracker.web.app import create_app

PUSH_URL = "https://push.example.test/cameras"


@pytest.fixture
def settings() -> TrackerSettings:
    return TrackerSettings(
        desktop_notifications_enabled=False,
        ntfy_enabled=True,
        ntfy_server_url="https://push.example.test",
        ntfy_topic="cameras",
    )


@pytest.fixture
def db(tmp_path: Path, settings: TrackerSettings) -> TrackerDatabase:
    db = TrackerDatabase(tmp_path / "tracker.db")
    db.save_settings(settings)
    return db


@pytest.mark.parametrize(
    ("start", "end", "clock", "until"),
    [
        ("22:00", "07:00", "21:59", None),
        ("22:00", "07:00", "22:00", "2026-12-31 07:00"),
        ("22:00", "07:00", "06:59", "2026-12-30 07:00"),
        ("22:00", "07:00", "07:00", None),
        ("09:00", "17:30", "12:00", "2026-12-30 17:30"),
        ("09:00", "17:30", "17:30", None),
        ("08:00", "08:00", "08:00", None),
    ],
)
def test_quiet_hours(start: str, end: str, clock: str, until: str | None) -> None:
    settings = TrackerSettings(
        quiet_hours_enabled=True, quiet_hours_start=start, quiet_hours_end=end
    )
    now = datetime.fromisoformat(f"2026-12-30 {clock}:20").replace(tzinfo=timezone.utc)
    ends = settings.quiet_until(now)
    assert (ends and ends.strftime("%Y-%m-%d %H:%M")) == until
    assert settings.model_copy(update={"quiet_hours_enabled": False}).quiet_until(now) is None


@pytest.mark.parametrize("time", ["24:00", "7:00", "07:60", "", "noon"])
def test_quiet_hours_need_a_time(time: str) -> None:
    with pytest.raises(ValidationError):
        TrackerSettings(quiet_hours_start=time)


class Listed:
    def __init__(self) -> None:
        self.prices: dict[str, int] = {}

    async def fetch_refurbished_catalog(self) -> list[VariantSnapshot]:
        return [
            VariantSnapshot(
                sku=sku,
                product_key=sku,
                name=f"Item {sku}",
                slug="item-refurbished",
                product_url=f"https://www.nikonusa.com/p/item-refurbished/{sku}/overview",
                refurb_reg_cents=price,
                refurb_sale_cents=price,
                true_msrp_cents=100000,
                is_on_stock=True,
                available_quantity=2,
            )
            for sku, price in self.prices.items()
        ]

    async def fetch_watchlist_items(self, *_: object) -> tuple[list[VariantSnapshot], set[str]]:
        return [], set()


def _quiet(db: TrackerDatabase, on: bool) -> None:
    now = datetime.now().astimezone()
    db.save_settings(
        db.get_settings().model_copy(
            update={
                "quiet_hours_enabled": on,
                "quiet_hours_start": (now - timedelta(hours=1)).strftime("%H:%M"),
                "quiet_hours_end": (now + timedelta(hours=1)).strftime("%H:%M"),
            }
        )
    )


@pytest.mark.asyncio
async def test_alerts_wait_for_quiet_hours_to_end(
    db: TrackerDatabase, monkeypatch: pytest.MonkeyPatch
) -> None:
    opened: list[str] = []
    monkeypatch.setattr("webbrowser.open", opened.append)
    db.save_settings(db.get_settings().model_copy(update={"auto_open_browser_on_sub50": True}))
    shop = Listed()
    checks = TrackerScheduler(db=db, scraper=shop)  # type: ignore[arg-type]
    _quiet(db, True)
    assert checks.get_status()["quiet_until"]
    shop.prices = {"A1B": 40000, "A2B": 45000}
    with respx.mock as http:
        push = http.post(PUSH_URL).respond(200)
        await checks.run_once()
        await checks.run_once()
        assert push.call_count == 0
        assert opened == []
        assert [a.channels_waiting for a in db.get_recent_alerts()] == [["ntfy"], ["ntfy"]]

        # One sold out meanwhile, so only the other is still worth hearing about.
        del shop.prices["A1B"]
        _quiet(db, False)
        await checks.run_once()
        assert push.call_count == 1
        assert b"A2B" in push.calls.last.request.content
    assert checks.get_status()["quiet_until"] is None
    assert {a.sku: a.channels_sent for a in db.get_recent_alerts()} == {"A1B": [], "A2B": ["ntfy"]}


@pytest.mark.asyncio
async def test_only_the_last_price_is_sent_after_quiet_hours(db: TrackerDatabase) -> None:
    shop = Listed()
    checks = TrackerScheduler(db=db, scraper=shop)  # type: ignore[arg-type]
    _quiet(db, True)
    with respx.mock as http:
        push = http.post(PUSH_URL).respond(200)
        for price in (45000, 42000, 40000):
            shop.prices = {"A1B": price}
            await checks.run_once()
        _quiet(db, False)
        await checks.run_once()
        assert push.call_count == 1
        assert b"$400.00" in push.calls.last.request.content
        assert b"$450.00" not in push.calls.last.request.content


@pytest.mark.asyncio
async def test_a_snoozed_item_is_silent_until_it_ends(db: TrackerDatabase) -> None:
    client = TestClient(create_app(db=db, start_background_poller=False))
    shop = Listed()
    checks = TrackerScheduler(db=db, scraper=shop)  # type: ignore[arg-type]
    shop.prices = {"A1B": 40000}
    with respx.mock as http:
        push = http.post(PUSH_URL).respond(500)
        await checks.run_once()
        # Snoozing also drops an alert that was still waiting to be sent.
        assert client.put("/api/snoozes/a1b", json={"days": 7}).status_code == 200
        shop.prices = {"A1B": 35000}
        _, alerts = await checks.run_once()
        assert alerts == []
        assert push.call_count == 1
        [snooze] = client.get("/api/alerts").json()["snoozes"]
        assert (snooze["sku"], snooze["name"]) == ("A1B", "Item A1B")
        ends = datetime.fromisoformat(snooze["until"]) - datetime.now(timezone.utc)
        assert timedelta(days=6, hours=23) < ends <= timedelta(days=7)

        push.respond(200)
        assert client.delete("/api/snoozes/A1B").json() == {"ended": True}
        _, [alert] = await checks.run_once()
        assert alert.channels_sent == ["ntfy"]
    assert client.get("/api/alerts").json()["snoozes"] == []
    assert client.put("/api/snoozes/A1B", json={"days": 0}).status_code == 422
    db.snooze("A1B", datetime.now(timezone.utc) - timedelta(seconds=1))
    assert db.get_snoozes() == {}


def _alert(number: int, event_type: AlertType = "SUB_50_MSRP", off: float = 50.0) -> AlertEvent:
    return AlertEvent(
        event_type=event_type,
        sku=f"A{number}B",
        name=f"Item {number}",
        title=f"Item {number}",
        message=f"Item {number} is a deal",
        product_url=f"https://www.nikonusa.com/p/item-refurbished/A{number}B/overview",
        image_url="https://images.example.test/item.png",
        effective_price_dollars=1000 + number,
        msrp_dollars=2000,
        discount_pct_vs_msrp=off,
    )


@pytest.mark.asyncio
async def test_many_alerts_become_one_message_per_channel(tmp_path: Path) -> None:
    db = TrackerDatabase(tmp_path / "tracker.db")
    settings = TrackerSettings(
        desktop_notifications_enabled=False,
        ntfy_enabled=True,
        ntfy_server_url="https://push.example.test",
        ntfy_topic="cameras",
        discord_enabled=True,
        discord_webhook_url="https://discord.com/api/webhooks/1/x",
        telegram_enabled=True,
        telegram_bot_token="1:x",
        telegram_chat_id="2",
        pushover_enabled=True,
        pushover_user_key="u",
        pushover_api_token="t",
    )
    alerts = [_alert(n, off=50 + n) for n in range(1, 13)] + [_alert(13, "WATCHLIST_RESTOCK", 10)]
    with respx.mock as http:
        ntfy = http.post(PUSH_URL).respond(200)
        discord = http.post("https://discord.com/api/webhooks/1/x").respond(200)
        telegram = http.post("https://api.telegram.org/bot1:x/sendMessage").respond(200)
        pushover = http.post("https://api.pushover.net/1/messages.json").respond(200)
        await AlertDispatcher(db).dispatch_batch(alerts, settings)
        assert [r.call_count for r in (ntfy, discord, telegram, pushover)] == [1, 1, 1, 1]

    lines = ntfy.calls.last.request.content.decode().split("\n")
    assert lines[0] == "• Item 13: $1,013.00, 10% off MSRP"  # What you watch comes first.
    assert lines[1] == "• Item 12: $1,012.00, 62% off MSRP"
    assert lines[10:] == ["…and 3 more on the dashboard."]
    assert "13 Nikon Refurbished Deals" in ntfy.calls.last.request.headers["Title"]
    embed = json.loads(discord.calls.last.request.content)["embeds"][0]
    assert (embed["fields"], "thumbnail" in embed) == ([], False)
    assert embed["url"] == "https://www.nikonusa.com/refurbished-cameras"
    assert len(parse_qs(pushover.calls.last.request.content.decode())["message"][0]) <= 1024
    stored = db.get_recent_alerts()
    assert len(stored) == 13
    assert all(a.channels_sent == ["ntfy", "discord", "telegram", "pushover"] for a in stored)


@pytest.mark.asyncio
async def test_a_failed_summary_is_sent_again_as_one(
    db: TrackerDatabase, settings: TrackerSettings
) -> None:
    shop = Listed()
    checks = TrackerScheduler(db=db, scraper=shop)  # type: ignore[arg-type]
    shop.prices = {"A1B": 40000, "A2B": 41000, "A3B": 42000}
    with respx.mock as http:
        push = http.post(PUSH_URL).mock(side_effect=[httpx.Response(500), httpx.Response(200)])
        await checks.run_once()
        await checks.run_once()
        assert push.call_count == 2
    assert all(a.channels_sent == ["ntfy"] for a in db.get_recent_alerts())

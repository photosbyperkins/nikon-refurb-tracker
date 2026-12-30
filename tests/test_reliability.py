"""What must not go wrong: false sellouts, lost alerts, repeated alerts and popups nobody saw."""

from __future__ import annotations

import asyncio
import subprocess
import threading
from datetime import datetime, timedelta
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from typing import Any

import httpx
import pytest
import respx

from nikon_tracker.database import TrackerDatabase
from nikon_tracker.models import AlertEvent, TrackerSettings, VariantSnapshot, WatchlistEntry
from nikon_tracker.notifier import AlertDispatcher
from nikon_tracker.scheduler import TrackerScheduler
from nikon_tracker.scraper import NIKON_BASE_URL, NikonPageError, NikonUSAClient

LIST_JSON = f"{NIKON_BASE_URL}/_next/data/b1/en-US/refurbished-cameras.json"
LIST_HTML = f"{NIKON_BASE_URL}/refurbished-cameras"
Z8_JSON = f"{NIKON_BASE_URL}/_next/data/b1/en-US/p/z-8-refurbished/1695Q/overview.json"
PUSH_URL = "https://push.example.test/cameras"


def _product(sku: str, price: int, stock: int = 5) -> dict[str, Any]:
    return {
        "key": sku,
        "name": f"Item {sku}",
        "slug": "item-refurbished",
        "variants": [
            {
                "sku": sku,
                "attributes": {"isRefurbished": True},
                "price": {
                    "centAmount": price,
                    "custom": {"fields": {"basePrice": {"centAmount": 100000}}},
                },
                "isOnStock": stock > 0,
                "availableQuantity": stock,
            }
        ],
    }


def _page(source: dict[str, Any] | None) -> dict[str, Any]:
    sources = {"x": {"slug": "/refurbished-cameras", **source}} if source is not None else {}
    return {"pageProps": {"data": {"data": {"dataSources": sources}}}}


def _other_pages_are_missing(http: respx.Router) -> None:
    """Call it last: the first route that matches wins."""
    http.get(url__startswith=f"{NIKON_BASE_URL}/_next/data/b1/en-US/p/").respond(404)


def _html(page: dict[str, Any]) -> str:
    body = httpx.Response(200, json={"buildId": "b1", "props": page}).text
    return f'<script id="__NEXT_DATA__" type="application/json">{body}</script>'


@pytest.fixture
def db(tmp_path: Path) -> TrackerDatabase:
    db = TrackerDatabase(tmp_path / "tracker.db")
    for entry in db.get_watchlist():
        db.delete_watchlist(entry.sku)
    db.save_settings(TrackerSettings(desktop_notifications_enabled=False))
    return db


@pytest.fixture
def scheduler(db: TrackerDatabase) -> TrackerScheduler:
    scraper = NikonUSAClient(db)
    scraper.build_id = "b1"
    return TrackerScheduler(db=db, scraper=scraper)


def _watch_z8(db: TrackerDatabase) -> None:
    db.upsert_watchlist(
        WatchlistEntry(
            sku="1695Q",
            slug="z-8-refurbished",
            product_key="1695Q",
            label="Z 8",
            min_discount_pct_msrp=None,
        )
    )


def _in_stock(db: TrackerDatabase) -> set[str]:
    return {v.sku for v in db.get_all_variants() if v.is_on_stock}


def _pass_time(db: TrackerDatabase, **amount: float) -> None:
    """Make everything stored so far older."""
    columns = {
        "alerts_log": "triggered_at",
        "price_stock_history": "recorded_at",
        "waiting_deliveries": "next_try_at",
    }
    with db._connect() as conn:
        for table, column in columns.items():
            for row in conn.execute(f"SELECT rowid AS row, {column} AS at FROM {table}").fetchall():
                at = datetime.fromisoformat(row["at"]) - timedelta(**amount)
                conn.execute(
                    f"UPDATE {table} SET {column} = ? WHERE rowid = ?",
                    (at.isoformat(), row["row"]),
                )


# --- False sellouts ---


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("source", "problem"),
    [
        (None, "no product list"),
        ({"items": [], "total": 0}, "came back empty"),
        ({"items": [], "total": 2}, "only 0 of its 2"),
        ({"items": [{"key": "A1B", "variants": [{"sku": "A1B"}]}], "total": 1}, "came back empty"),
    ],
)
async def test_an_unreadable_list_is_an_error_not_a_sellout(
    db: TrackerDatabase, scheduler: TrackerScheduler, source: dict[str, Any] | None, problem: str
) -> None:
    _watch_z8(db)
    with respx.mock(assert_all_called=False) as http:
        http.get(Z8_JSON).respond(200, json=_page({"product": _product("1695Q", 80000)}))
        http.get(LIST_HTML).respond(200, text=_html(_page(source)))
        listing = http.get(LIST_JSON)
        _other_pages_are_missing(http)

        listing.respond(
            200, json=_page({"items": [_product("A1B", 80000), _product("A2B", 80000)], "total": 2})
        )
        await scheduler.run_once()
        assert _in_stock(db) == {"A1B", "A2B", "1695Q"}

        listing.respond(200, json=_page(source))
        with pytest.raises(NikonPageError, match=problem):
            await scheduler.run_once()
    assert _in_stock(db) == {"A1B", "A2B", "1695Q"}
    assert problem in str(scheduler.last_error)


@pytest.mark.asyncio
async def test_the_web_page_stands_in_for_an_unreadable_list(scheduler: TrackerScheduler) -> None:
    with respx.mock(assert_all_called=False) as http:
        http.get(LIST_JSON).respond(200, json=_page(None))
        http.get(LIST_HTML).respond(
            200, text=_html(_page({"items": [_product("A1B", 80000)], "total": 1}))
        )
        _other_pages_are_missing(http)
        snapshots, _ = await scheduler.run_once()
    assert [s.sku for s in snapshots] == ["A1B"]


@pytest.mark.asyncio
@pytest.mark.parametrize("status", [403, 500, 200])
async def test_a_watched_page_that_fails_once_causes_no_false_restock(
    db: TrackerDatabase, scheduler: TrackerScheduler, status: int
) -> None:
    _watch_z8(db)
    with respx.mock(assert_all_called=False) as http:
        http.get(LIST_JSON).respond(200, json=_page({"items": [_product("A1B", 80000)], "total": 1}))
        page = http.get(Z8_JSON)
        _other_pages_are_missing(http)
        for response in (
            httpx.Response(200, json=_page({"product": _product("1695Q", 80000)})),
            httpx.Response(status, json=_page(None)),
            httpx.Response(200, json=_page({"product": _product("1695Q", 80000)})),
        ):
            page.mock(return_value=response)
            _, alerts = await scheduler.run_once()
            assert alerts == []
            assert "1695Q" in _in_stock(db)


@pytest.mark.asyncio
async def test_a_watched_page_that_is_gone_has_sold_out(
    db: TrackerDatabase, scheduler: TrackerScheduler
) -> None:
    _watch_z8(db)
    with respx.mock(assert_all_called=False) as http:
        http.get(LIST_HTML).respond(200, text=_html(_page(None)))
        http.get(LIST_JSON).respond(200, json=_page({"items": [_product("A1B", 80000)], "total": 1}))
        page = http.get(Z8_JSON).respond(200, json=_page({"product": _product("1695Q", 80000)}))
        _other_pages_are_missing(http)
        await scheduler.run_once()
        page.respond(404)
        await scheduler.run_once()
    assert _in_stock(db) == {"A1B"}


# --- Repeated and lost alerts ---


class ListedItems:
    """Stands in for the scraper with whatever items the test lists."""

    def __init__(self) -> None:
        self.items: list[VariantSnapshot] = []

    def show(self, price: int, stock: int = 5) -> None:
        item = VariantSnapshot(
            sku="1695Q",
            product_key="1695Q",
            name="Z 8",
            slug="z-8-refurbished",
            product_url=f"{NIKON_BASE_URL}/p/z-8-refurbished/1695Q/overview",
            refurb_reg_cents=price,
            refurb_sale_cents=price,
            true_msrp_cents=100000,
            is_on_stock=stock > 0,
            available_quantity=stock,
        )
        self.items = [item]

    async def fetch_refurbished_catalog(self) -> list[VariantSnapshot]:
        return [item.model_copy() for item in self.items]

    async def fetch_watchlist_items(self, *_: object) -> tuple[list[VariantSnapshot], set[str]]:
        return [], set()


@pytest.fixture
def shop() -> ListedItems:
    return ListedItems()


@pytest.fixture
def checks(db: TrackerDatabase, shop: ListedItems) -> TrackerScheduler:
    return TrackerScheduler(db=db, scraper=shop)  # type: ignore[arg-type]


@pytest.mark.asyncio
async def test_an_unchanged_deal_alerts_once(
    db: TrackerDatabase, shop: ListedItems, checks: TrackerScheduler
) -> None:
    async def alerts_over_a_day() -> int:
        count = 0
        for _ in range(24):
            count += len((await checks.run_once())[1])
            _pass_time(db, hours=1)
        return count

    shop.show(40000)
    assert [await alerts_over_a_day() for _ in range(3)] == [1, 0, 0]
    # The same deal is news again once it has been away.
    shop.show(40000, stock=0)
    await checks.run_once()
    shop.show(40000)
    assert await alerts_over_a_day() == 1
    shop.show(90000)
    await checks.run_once()
    shop.show(40000)
    assert await alerts_over_a_day() == 1


@pytest.mark.asyncio
async def test_a_deal_that_flickers_waits_for_the_repeat_setting(
    db: TrackerDatabase, shop: ListedItems, checks: TrackerScheduler
) -> None:
    async def alerts_after_a_sellout() -> int:
        shop.show(40000, stock=0)
        await checks.run_once()
        shop.show(40000)
        return len((await checks.run_once())[1])

    shop.show(40000)
    assert len((await checks.run_once())[1]) == 1
    _pass_time(db, minutes=350)
    assert await alerts_after_a_sellout() == 0
    _pass_time(db, minutes=11)
    assert await alerts_after_a_sellout() == 1


def _push_on(db: TrackerDatabase) -> None:
    db.save_settings(
        TrackerSettings(
            desktop_notifications_enabled=False,
            ntfy_enabled=True,
            ntfy_server_url="https://push.example.test",
            ntfy_topic="cameras",
        )
    )


@pytest.mark.asyncio
async def test_a_failed_push_is_sent_with_a_later_check(
    db: TrackerDatabase, shop: ListedItems, checks: TrackerScheduler
) -> None:
    _push_on(db)
    shop.show(40000)
    with respx.mock as http:
        push = http.post(PUSH_URL).mock(side_effect=httpx.ConnectError("offline"))
        _, [alert] = await checks.run_once()
        assert (alert.channels_sent, alert.channels_waiting) == ([], ["ntfy"])
        assert db.get_recent_alerts()[0].channels_waiting == ["ntfy"]

        # The next check tries again. After that the wait grows.
        await checks.run_once()
        assert push.call_count == 2
        await checks.run_once()
        assert push.call_count == 2
        _pass_time(db, minutes=2)
        push.mock(side_effect=None, return_value=httpx.Response(200))
        _, new_alerts = await checks.run_once()
        assert new_alerts == []
        assert push.call_count == 3

        _pass_time(db, minutes=60)
        await checks.run_once()
        assert push.call_count == 3
    stored = db.get_recent_alerts()[0]
    assert (stored.channels_sent, stored.channels_waiting) == (["ntfy"], [])


@pytest.mark.asyncio
@pytest.mark.parametrize("change", ["sold out", "dearer", "channel off", "a day old"])
async def test_a_failed_push_is_dropped_once_it_would_be_wrong(
    db: TrackerDatabase, shop: ListedItems, checks: TrackerScheduler, change: str
) -> None:
    _push_on(db)
    shop.show(40000)
    with respx.mock as http:
        push = http.post(PUSH_URL).respond(500)
        await checks.run_once()
        if change == "sold out":
            shop.show(40000, stock=0)
        elif change == "dearer":
            shop.show(90000)
        elif change == "channel off":
            db.save_settings(TrackerSettings(desktop_notifications_enabled=False))
        else:
            _pass_time(db, hours=25)
        await checks.run_once()
        assert push.call_count == 1
        assert db.get_recent_alerts()[0].channels_waiting == []
        if change == "a day old":  # Nobody heard of a deal that still stands, so it starts over.
            push.respond(200)
            _, [again] = await checks.run_once()
            assert again.channels_sent == ["ntfy"]


@pytest.mark.asyncio
async def test_a_failed_push_still_goes_out_if_the_price_fell_further(
    db: TrackerDatabase, shop: ListedItems, checks: TrackerScheduler
) -> None:
    _push_on(db)
    shop.show(40000)
    with respx.mock as http:
        push = http.post(PUSH_URL).respond(500)
        await checks.run_once()
        shop.show(39000)
        push.respond(200)
        await checks.run_once()
        assert push.call_count == 2
    # Only the newest price is worth hearing about.
    assert [a.channels_sent for a in db.get_recent_alerts()] == [["ntfy"], []]


@pytest.mark.asyncio
async def test_an_alert_nobody_got_does_not_silence_the_next_restock(
    db: TrackerDatabase, shop: ListedItems, checks: TrackerScheduler
) -> None:
    _push_on(db)
    _watch_z8(db)
    shop.show(80000, stock=0)
    with respx.mock as http:
        push = http.post(PUSH_URL).respond(500)
        await checks.run_once()
        shop.show(80000)
        _, [missed] = await checks.run_once()
        shop.show(80000, stock=0)
        await checks.run_once()
        push.respond(200)
        shop.show(80000)  # Well within the time that a repeat waits.
        _, [alert] = await checks.run_once()
    assert (missed.event_type, alert.event_type) == ("WATCHLIST_RESTOCK", "WATCHLIST_RESTOCK")
    assert alert.channels_sent == ["ntfy"]


@pytest.mark.asyncio
async def test_deals_from_before_a_channel_was_set_up_are_sent_once_it_is(
    db: TrackerDatabase, shop: ListedItems, checks: TrackerScheduler
) -> None:
    shop.show(40000)
    assert [len((await checks.run_once())[1]) for _ in range(3)] == [1, 0, 0]  # Listed once.
    _push_on(db)
    with respx.mock as http:
        push = http.post(PUSH_URL).respond(200)
        for _ in range(3):
            await checks.run_once()
        assert push.call_count == 1


@pytest.mark.asyncio
async def test_stopping_while_an_alert_is_sent_does_not_lose_it(
    db: TrackerDatabase,
    shop: ListedItems,
    checks: TrackerScheduler,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    async def stop(*_: object) -> None:
        raise asyncio.CancelledError

    _push_on(db)
    shop.show(40000)
    with monkeypatch.context() as patch:
        patch.setattr(checks.dispatcher, "_send_ntfy", stop)
        with pytest.raises(asyncio.CancelledError):
            await checks.run_once()
    with respx.mock as http:
        http.post(PUSH_URL).respond(200)
        await checks.run_once()
    assert [a.channels_sent for a in db.get_recent_alerts()] == [["ntfy"]]


@pytest.mark.asyncio
async def test_an_item_read_twice_in_one_check_alerts_once(
    db: TrackerDatabase, scheduler: TrackerScheduler
) -> None:
    """Both endings of one SKU are watched, and Nikon's page for either shows the same item."""
    _watch_z8(db)
    db.upsert_watchlist(
        WatchlistEntry(sku="1695B", slug="z-8-refurbished", product_key="1695B", label="Z 8")
    )
    db.save_settings(
        db.get_settings().model_copy(update={"global_discount_threshold_pct": 50})
    )
    with respx.mock(assert_all_called=False) as http:
        http.get(LIST_JSON).respond(200, json=_page({"items": [_product("1695Q", 40000)], "total": 1}))
        http.get(Z8_JSON).respond(200, json=_page({"product": _product("1695Q", 40000)}))
        _other_pages_are_missing(http)
        _, alerts = await scheduler.run_once()
    assert [a.sku for a in alerts] == ["1695Q"]


@pytest.mark.asyncio
async def test_one_price_drop_is_one_alert(
    db: TrackerDatabase, shop: ListedItems, checks: TrackerScheduler
) -> None:
    _watch_z8(db)
    shop.show(90000)
    await checks.run_once()
    shop.show(80000)
    _, alerts = await checks.run_once()
    assert [a.event_type for a in alerts] == ["WATCHLIST_PRICE_DROP"]


@pytest.mark.asyncio
async def test_ntfy_takes_what_is_sent_to_it() -> None:
    """Over a real connection, because a stand-in accepts headers that no server would get."""
    received: list[tuple[str, str]] = []

    class Handler(BaseHTTPRequestHandler):
        def do_POST(self) -> None:
            body = self.rfile.read(int(self.headers["Content-Length"])).decode()
            received.append((self.headers["Title"], body))
            self.send_response(200)
            self.end_headers()

        def log_message(self, *_: object) -> None:
            return None

    server = HTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    settings = TrackerSettings(
        desktop_notifications_enabled=False,
        ntfy_enabled=True,
        ntfy_server_url=f"http://127.0.0.1:{server.server_port}",
        ntfy_topic="cameras",
    )
    alerts = [
        _alert().model_copy(update={"title": title, "message": "Back • in stock"})
        for title in ("🚨 RESTOCK: Z 8 — Kit", "🔥")
    ]
    try:
        await AlertDispatcher().dispatch_batch(alerts, settings)
        await AlertDispatcher().dispatch_batch(alerts + [_alert()], settings)
    finally:
        server.shutdown()
        server.server_close()
    assert [title for title, _ in received] == [
        "RESTOCK: Z 8  Kit",
        "NikonUSA Refurb Deal",
        "3 Nikon Refurbished Deals Found!",
    ]
    assert received[0][1] == "Back • in stock"


# --- Desktop popups ---


@pytest.mark.asyncio
async def test_a_popup_that_fails_is_tried_a_few_times_at_most(
    db: TrackerDatabase,
    shop: ListedItems,
    checks: TrackerScheduler,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    tries: list[object] = []

    def run(command: object, **_: object) -> None:
        tries.append(command)
        raise subprocess.CalledProcessError(1, "popup")

    monkeypatch.setattr("sys.platform", "darwin")
    monkeypatch.setattr(subprocess, "run", run)
    db.save_settings(TrackerSettings())
    shop.show(40000)
    for _ in range(12):
        await checks.run_once()
        _pass_time(db, hours=1)
    assert len(tries) == 3
    assert len(db.get_recent_alerts()) == 1


def test_a_server_without_popups_has_none_to_send(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr("sys.platform", "linux")
    monkeypatch.setattr("shutil.which", lambda _name: None)
    assert AlertDispatcher().targets(TrackerSettings()) == []
    monkeypatch.setattr("shutil.which", lambda name: f"/usr/bin/{name}")
    assert AlertDispatcher().targets(TrackerSettings()) == ["desktop"]


def _alert() -> AlertEvent:
    return AlertEvent(
        event_type="TEST_ALERT",
        sku="1695Q",
        name="Z 8",
        title="-50% <now>",
        message="Z 8 & 24-120mm <kit>",
        product_url=f"{NIKON_BASE_URL}/p/z-8-refurbished/1695Q/overview",
        effective_price_dollars=1999.95,
    )


@pytest.mark.asyncio
async def test_linux_popup(monkeypatch: pytest.MonkeyPatch) -> None:
    commands: list[list[str]] = []

    def run(command: list[str], **options: object) -> None:
        assert options["check"] is True
        commands.append(command)

    monkeypatch.setattr("sys.platform", "linux")
    monkeypatch.setattr(subprocess, "run", run)
    sent = await AlertDispatcher().dispatch_channel(_alert(), TrackerSettings(), "desktop")
    assert sent.channels_sent == ["desktop"]
    [command] = commands
    assert command[0] == "notify-send"
    assert "--hint=string:sound-name:message-new-instant" in command
    # Only the body holds markup, and a title can't be mistaken for an option.
    assert command[-3:] == ["--", "-50% <now>", "Z 8 &amp; 24-120mm &lt;kit&gt;"]


@pytest.mark.asyncio
@pytest.mark.parametrize("platform", ["win32", "darwin", "linux"])
@pytest.mark.parametrize(
    "error", [FileNotFoundError("missing"), subprocess.CalledProcessError(1, "popup")]
)
async def test_a_popup_that_failed_is_not_called_sent(
    monkeypatch: pytest.MonkeyPatch, platform: str, error: Exception
) -> None:
    def run(*_: object, **__: object) -> None:
        raise error

    monkeypatch.setattr("sys.platform", platform)
    monkeypatch.setattr(subprocess, "run", run)
    settings = TrackerSettings(desktop_sound_enabled=False)
    sent = await AlertDispatcher().dispatch_channel(_alert(), settings, "desktop")
    assert sent.channels_sent == []

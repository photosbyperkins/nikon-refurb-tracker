"""Check remote alert delivery, failure isolation and the persisted delivery log."""

from __future__ import annotations

import json
from pathlib import Path
from urllib.parse import parse_qs

import httpx
import pytest
import respx

from nikon_tracker.database import TrackerDatabase
from nikon_tracker.models import AlertEvent, TrackerSettings
from nikon_tracker.notifier import AlertDispatcher

URLS = {
    "ntfy": "https://push.example.test/cameras",
    "discord": "https://discord.com/api/webhooks/123/webhook-secret",
    "telegram": "https://api.telegram.org/bot123:bot-secret/sendMessage",
    "pushover": "https://api.pushover.net/1/messages.json",
}


@pytest.fixture
def settings() -> TrackerSettings:
    return TrackerSettings(
        desktop_notifications_enabled=False,
        desktop_sound_enabled=False,
        ntfy_enabled=True,
        ntfy_server_url="https://push.example.test/",
        ntfy_topic="/cameras",
        ntfy_token="push-secret",
        discord_enabled=True,
        discord_webhook_url=URLS["discord"],
        telegram_enabled=True,
        telegram_bot_token="123:bot-secret",
        telegram_chat_id="-456",
        pushover_enabled=True,
        pushover_user_key="user-key",
        pushover_api_token="app-token",
    )


def _alert(sku: str = "1695Q") -> AlertEvent:
    return AlertEvent(
        event_type="SUB_50_MSRP",
        sku=sku,
        name="Z 8",
        title='Z 8🔥 <Body> & "Kit"',
        message=f"{sku} • $1,800.00 < $2,000 & ready",
        product_url=f"https://www.nikonusa.com/p/z-8-refurbished/{sku}/overview?a=1&b=2",
        image_url="https://images.example.test/z8.png",
        effective_price_dollars=1800.0,
        msrp_dollars=4000.0,
        discount_pct_vs_msrp=55.0,
        available_quantity=3,
    )


def _check_request(request: httpx.Request, channel: str, sku: str) -> None:
    assert request.method == "POST"
    assert str(request.url) == URLS[channel]
    title = 'Z 8🔥 <Body> & "Kit"'
    message = f"{sku} • $1,800.00 < $2,000 & ready"
    link = f"https://www.nikonusa.com/p/z-8-refurbished/{sku}/overview?a=1&b=2"
    if channel == "ntfy":
        assert request.headers["Authorization"] == "Bearer push-secret"
        assert request.headers["Title"] == 'Z 8 <Body> & "Kit"'
        assert request.headers["Priority"] == "high"
        assert request.headers["Tags"] == "camera,fire"
        assert request.headers["Click"] == link
        assert request.headers["Actions"] == f"view, Open on NikonUSA, {link}"
        assert request.content.decode() == message
        return

    assert "Authorization" not in request.headers
    if channel == "pushover":
        assert request.headers["Content-Type"] == "application/x-www-form-urlencoded"
        assert parse_qs(request.content.decode(), keep_blank_values=True) == {
            "token": ["app-token"],
            "user": ["user-key"],
            "title": [title],
            "message": [message],
            "url": [link],
            "url_title": ["View on NikonUSA"],
            "priority": ["1"],
        }
        return

    assert request.headers["Content-Type"] == "application/json"
    payload = json.loads(request.content)
    if channel == "telegram":
        assert payload == {
            "chat_id": "-456",
            "parse_mode": "HTML",
            "disable_web_page_preview": False,
            "text": (
                "<b>Z 8🔥 &lt;Body&gt; &amp; &quot;Kit&quot;</b>\n\n"
                f"{sku} • $1,800.00 &lt; $2,000 &amp; ready\n\n"
                '🔗 <a href="https://www.nikonusa.com/p/z-8-refurbished/'
                f'{sku}/overview?a=1&amp;b=2">'
                "View on NikonUSA.com</a>"
            ),
        }
    else:
        assert channel == "discord"
        (embed,) = payload["embeds"]
        assert embed["title"] == title
        assert embed["description"] == message
        assert embed["url"] == link
        assert embed["thumbnail"] == {"url": "https://images.example.test/z8.png"}
        assert {field["name"]: field["value"] for field in embed["fields"]} == {
            "Refurb Price": "**$1,800.00**",
            "Official New MSRP": "$4,000.00",
            "Discount vs MSRP": "**55.0% OFF**",
            "SKU": f"`{sku}`",
            "Stock Quantity": "3 units",
        }


@pytest.mark.asyncio
@pytest.mark.parametrize("channel", URLS)
async def test_dispatch_channel_sends_only_selected_request(
    settings: TrackerSettings, channel: str
) -> None:
    with respx.mock as http:
        http.route().respond(200)
        result = await AlertDispatcher().dispatch_channel(_alert(), settings, channel)
        (call,) = http.calls
        _check_request(call.request, channel, "1695Q")
    assert result.channels_sent == [channel]


@pytest.mark.asyncio
@pytest.mark.parametrize("failed", URLS)
@pytest.mark.parametrize("failure", ["500", "connection"])
async def test_failed_channel_does_not_block_other_channels(
    tmp_path: Path, settings: TrackerSettings, failed: str, failure: str
) -> None:
    db = TrackerDatabase(tmp_path / "alerts.db")
    dispatcher = AlertDispatcher(db)
    with respx.mock as http:
        routes = {name: http.post(url) for name, url in URLS.items()}
        for name, route in routes.items():
            if name != failed:
                route.respond(200)
            elif failure == "500":
                route.respond(500)
            else:
                route.mock(side_effect=httpx.ConnectError("offline"))

        targeted = await dispatcher.dispatch_channel(_alert("1659B"), settings, failed)
        assert targeted.channels_sent == []
        assert http.calls.call_count == 1
        result = await dispatcher.dispatch(_alert(), settings)
        for name, route in routes.items():
            assert route.call_count == (2 if name == failed else 1)
            _check_request(route.calls.last.request, name, "1695Q")

    expected = [name for name in URLS if name != failed]
    assert result.channels_sent == expected
    assert {a.sku: a.channels_sent for a in db.get_recent_alerts()} == {
        "1659B": [],
        "1695Q": expected,
    }


@pytest.mark.asyncio
@pytest.mark.parametrize("count", [2, 3])
async def test_batch_delivers_and_logs_each_deal(
    tmp_path: Path, settings: TrackerSettings, count: int
) -> None:
    db = TrackerDatabase(tmp_path / "batch.db")
    skus = ["1695Q", "1659B", "1761Q"][:count]
    with respx.mock as http:
        routes = {name: http.post(url).respond(200) for name, url in URLS.items()}
        routes["discord"].mock(side_effect=[httpx.Response(code) for code in (200, 500, 200)])
        results = await AlertDispatcher(db).dispatch_batch([_alert(s) for s in skus], settings)
        for name, route in routes.items():
            for call, sku in zip(route.calls, skus, strict=True):
                _check_request(call.request, name, sku)

    expected = {sku: list(URLS) for sku in skus}
    expected["1659B"] = ["ntfy", "telegram", "pushover"]
    assert [a.sku for a in results] == skus
    assert {a.sku: a.channels_sent for a in results} == expected
    assert {a.sku: a.channels_sent for a in db.get_recent_alerts()} == expected


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("channel", "credential"),
    [
        ("ntfy", "ntfy_topic"),
        ("discord", "discord_webhook_url"),
        ("telegram", "telegram_bot_token"),
        ("telegram", "telegram_chat_id"),
        ("pushover", "pushover_user_key"),
        ("pushover", "pushover_api_token"),
    ],
)
async def test_disabled_or_missing_credentials_send_nothing(
    settings: TrackerSettings, channel: str, credential: str
) -> None:
    dispatcher = AlertDispatcher()
    disabled = settings.model_copy(update={f"{name}_enabled": False for name in URLS})
    incomplete = disabled.model_copy(update={f"{channel}_enabled": True, credential: " "})
    with respx.mock(assert_all_called=False) as http:
        http.route().respond(200)
        target = await dispatcher.dispatch_channel(_alert(), incomplete, channel)
        assert target.channels_sent == []
        for config in (disabled, incomplete):
            result = await dispatcher.dispatch(_alert(), config)
            assert result.channels_sent == []
            batch = await dispatcher.dispatch_batch([_alert(s) for s in ("A", "B", "C")], config)
            assert [a.channels_sent for a in batch] == [[], [], []]
        assert http.calls.call_count == 0

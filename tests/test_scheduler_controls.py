"""Scheduler controls, poll status and recovery after a scraper error."""

from __future__ import annotations

import asyncio
from pathlib import Path
from unittest.mock import AsyncMock

import httpx
import pytest

from nikon_tracker.database import TrackerDatabase
from nikon_tracker.models import AlertEvent, VariantSnapshot
from nikon_tracker.scheduler import TrackerScheduler
from nikon_tracker.scraper import NikonUSAClient
from nikon_tracker.web.app import create_app


@pytest.fixture
def scraper() -> AsyncMock:
    client = AsyncMock(spec=NikonUSAClient)
    client.fetch_refurbished_catalog.return_value = []
    client.fetch_watchlist_items.return_value = ([], set())
    return client


@pytest.fixture
def scheduler(tmp_path: Path, scraper: AsyncMock) -> TrackerScheduler:
    return TrackerScheduler(db=TrackerDatabase(tmp_path / "scheduler.db"), scraper=scraper)


@pytest.mark.asyncio
async def test_paused_loop_waits_for_resume_then_trigger_now_polls_again(
    scheduler: TrackerScheduler, scraper: AsyncMock
) -> None:
    initial = scheduler.get_status()
    assert initial["is_running"] is False
    assert initial["is_paused"] is False
    assert initial["is_polling_now"] is False
    assert initial["last_poll_at"] is None
    assert initial["next_poll_at"] is None
    assert initial["total_polls"] == 0

    scheduler.pause()
    scheduler.start()
    try:
        # Queue a checkpoint behind the newly scheduled loop's first turn.
        checkpoint = asyncio.Event()
        asyncio.get_running_loop().call_soon(checkpoint.set)
        await checkpoint.wait()
        paused = scheduler.get_status()
        assert paused["is_running"] is True
        assert paused["is_paused"] is True
        assert paused["is_polling_now"] is False
        assert paused["next_poll_at"] is None
        assert paused["total_polls"] == 0
        scraper.fetch_refurbished_catalog.assert_not_awaited()

        events = scheduler.subscribe_sse()
        scheduler.resume()
        resumed = scheduler.get_status()
        assert resumed["is_paused"] is False
        assert resumed["is_running"] is True
        assert events.get_nowait()["data"] == resumed

        for count in (1, 2):
            if count == 2:
                scheduler.trigger_now()
            started = await asyncio.wait_for(events.get(), timeout=2)
            completed = await asyncio.wait_for(events.get(), timeout=2)
            assert started["event"] == "poll_started"
            assert completed["event"] == "poll_completed"
            assert completed["data"]["total_polls"] == count
            status = scheduler.get_status()
            assert status["total_polls"] == count
            assert status["is_polling_now"] is False
            assert status["next_poll_at"] > status["last_poll_at"]
            assert scraper.fetch_refurbished_catalog.await_count == count

        scheduler.pause()
        assert scheduler.get_status()["next_poll_at"] is None
        scheduler.unsubscribe_sse(events)
    finally:
        await scheduler.stop()
    assert scheduler.get_status()["is_running"] is False
    assert scheduler.get_status()["total_polls"] == 2


@pytest.mark.asyncio
async def test_poll_error_clears_on_next_success(
    scheduler: TrackerScheduler, scraper: AsyncMock
) -> None:
    snapshot = VariantSnapshot(
        sku="1695Q",
        product_key="1695Q",
        name="Z 8",
        slug="z-8-refurbished",
        product_url="https://www.nikonusa.com/p/z-8-refurbished/1695Q/overview",
        refurb_reg_cents=239995,
        refurb_sale_cents=239995,
        is_on_stock=True,
        available_quantity=4,
    )

    async def fail_poll() -> None:
        assert scheduler.get_status()["is_polling_now"] is True
        raise RuntimeError("catalog offline")

    scraper.fetch_refurbished_catalog.side_effect = fail_poll
    with pytest.raises(RuntimeError, match="^catalog offline$"):
        await scheduler.run_once()
    failed = scheduler.get_status()
    assert failed["last_error"] == "catalog offline"
    assert failed["is_polling_now"] is False
    assert failed["total_polls"] == 0
    assert failed["last_poll_at"] is None
    assert failed["total_tracked_skus"] == 0

    scraper.fetch_refurbished_catalog.side_effect = None
    scraper.fetch_refurbished_catalog.return_value = [snapshot]
    snapshots, alerts = await scheduler.run_once()
    assert [s.sku for s in snapshots] == ["1695Q"]
    assert alerts == []
    recovered = scheduler.get_status()
    assert recovered["last_error"] is None
    assert recovered["is_polling_now"] is False
    assert recovered["last_poll_at"] is not None
    assert recovered["total_polls"] == 1
    assert recovered["total_tracked_skus"] == 1
    assert recovered["in_stock_count"] == 1


@pytest.mark.asyncio
async def test_failed_poll_does_not_repeat_the_last_ones_news(
    scheduler: TrackerScheduler, scraper: AsyncMock
) -> None:
    scheduler.last_changed_skus = ["1695Q"]
    scheduler.last_triggered_alerts = [
        AlertEvent(
            event_type="SUB_50_MSRP",
            sku="1695Q",
            name="Z 8",
            title="Z 8",
            message="Half price",
            product_url="https://www.nikonusa.com/p/z-8-refurbished/1695Q/overview",
            effective_price_dollars=1999.95,
        )
    ]
    events = scheduler.subscribe_sse()
    scraper.fetch_refurbished_catalog.side_effect = RuntimeError("catalog offline")
    with pytest.raises(RuntimeError):
        await scheduler.run_once()
    assert events.get_nowait()["event"] == "poll_started"
    completed = events.get_nowait()
    assert completed["event"] == "poll_completed"
    assert completed["data"]["changed_skus"] == []
    assert completed["data"]["triggered_alerts"] == []
    assert completed["data"]["last_error"] == "catalog offline"


@pytest.mark.asyncio
async def test_pause_resume_api(scheduler: TrackerScheduler) -> None:
    app = create_app(db=scheduler.db, scheduler=scheduler, start_background_poller=False)
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
        initial = scheduler.get_status()
        assert initial["is_paused"] is False
        for path, paused in [("/api/pause", True), ("/api/resume", False)]:
            response = await client.post(path)
            assert response.status_code == 200
            assert response.json() == {**initial, "is_paused": paused}
            assert scheduler.get_status() == response.json()
            assert (await client.get("/api/status")).json()["is_paused"] is paused

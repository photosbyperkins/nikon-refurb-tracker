"""The notice about a newer version."""

from __future__ import annotations

from pathlib import Path

import httpx
import pytest
import respx

from nikon_tracker.database import TrackerDatabase
from nikon_tracker.updates import LATEST_RELEASE, UpdateChecker


@pytest.fixture
def db(tmp_path: Path) -> TrackerDatabase:
    return TrackerDatabase(tmp_path / "tracker.db")


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("latest", "newer"),
    [
        ("v1.10.0", "1.10.0"),
        ("v2.0.0", "2.0.0"),
        ("v1.9.2", None),
        ("v1.9.1", None),
        ("v1.10.0-beta", None),
        ("../../evil", None),
        ("", None),
    ],
)
async def test_only_a_newer_version_is_news(
    db: TrackerDatabase, latest: str, newer: str | None
) -> None:
    updates = UpdateChecker(db, current="1.9.2")
    with respx.mock as http:
        http.get(LATEST_RELEASE).respond(200, json={"tag_name": latest})
        await updates.look()
    notice = updates.notice()
    assert (notice and notice["version"]) == newer
    if notice:
        assert notice["url"].endswith(f"/releases/tag/v{newer}")


@pytest.mark.asyncio
async def test_no_answer_keeps_what_is_known_and_off_hides_it(db: TrackerDatabase) -> None:
    updates = UpdateChecker(db, current="1.0.0")
    with respx.mock as http:
        release = http.get(LATEST_RELEASE).respond(200, json={"tag_name": "v1.1.0"})
        await updates.look()
        release.mock(side_effect=httpx.ConnectError("offline"))
        await updates.look()
    assert updates.notice() is not None
    db.save_settings(db.get_settings().model_copy(update={"check_for_updates": False}))
    assert updates.notice() is None

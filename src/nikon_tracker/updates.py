"""Look on GitHub for a newer version of the tracker."""

from __future__ import annotations

import asyncio
import logging
import re

import httpx

from nikon_tracker import __version__
from nikon_tracker.database import TrackerDatabase

logger = logging.getLogger(__name__)

LATEST_RELEASE = "https://api.github.com/repos/photosbyperkins/nikon-refurb-tracker/releases/latest"
RELEASE_PAGE = "https://github.com/photosbyperkins/nikon-refurb-tracker/releases/tag"
FIRST_LOOK_SECONDS = 20
LOOK_EVERY_SECONDS = 24 * 60 * 60


def _parse(version: str) -> tuple[int, int, int] | None:
    match = re.fullmatch(r"v?(\d+)\.(\d+)\.(\d+)", version.strip())
    return (int(match[1]), int(match[2]), int(match[3])) if match else None


class UpdateChecker:
    """Remembers whether a newer version is out. Looks once a day, unless that's turned off."""

    def __init__(self, db: TrackerDatabase, current: str = __version__) -> None:
        self.db = db
        self.current = current
        self._newer: str | None = None

    def notice(self) -> dict[str, str] | None:
        """The newer version and its page, for the dashboard."""
        if self._newer is None or not self.db.get_settings().check_for_updates:
            return None
        return {"version": self._newer, "url": f"{RELEASE_PAGE}/v{self._newer}"}

    async def look(self) -> None:
        """Ask GitHub for the latest version. Without an answer, what was known stays."""
        try:
            async with httpx.AsyncClient(timeout=10.0, follow_redirects=True) as client:
                response = await client.get(
                    LATEST_RELEASE, headers={"Accept": "application/vnd.github+json"}
                )
                response.raise_for_status()
                latest = _parse(str(response.json().get("tag_name", "")))
        except Exception as exc:
            logger.info("Could not look for a newer version: %s", exc)
            return
        current = _parse(self.current)
        if latest and current:
            self._newer = ".".join(map(str, latest)) if latest > current else None

    async def run(self) -> None:
        """Keep looking until cancelled."""
        await asyncio.sleep(FIRST_LOOK_SECONDS)
        while True:
            if self.db.get_settings().check_for_updates:
                await self.look()
            await asyncio.sleep(LOOK_EVERY_SECONDS)

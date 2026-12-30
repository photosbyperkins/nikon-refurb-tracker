"""The built dashboard is served completely, with types and caching that browsers handle well."""

from __future__ import annotations

import mimetypes
import re
from collections.abc import Iterator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from nikon_tracker import __version__
from nikon_tracker.database import TrackerDatabase
from nikon_tracker.scheduler import TrackerScheduler
from nikon_tracker.web.app import STATIC_DIR, create_app


@pytest.fixture
def client(tmp_path: Path) -> Iterator[TestClient]:
    db = TrackerDatabase(tmp_path / "static.db")
    app = create_app(db=db, scheduler=TrackerScheduler(db=db), start_background_poller=False)
    with TestClient(app) as test_client:
        yield test_client


def _linked_files(client: TestClient) -> set[str]:
    page = client.get("/").text
    linked = set(re.findall(r'(?:src|href)="(/static/[^"]+)"', page))
    for sheet in [url for url in linked if url.endswith(".css")]:
        linked |= set(re.findall(r"url\((/static/[^)]+)\)", client.get(sheet).text))
    return linked


def test_every_linked_file_is_served(client: TestClient) -> None:
    linked = _linked_files(client)
    assert {Path(url).suffix for url in linked} == {".js", ".css", ".svg", ".woff2"}
    for url in linked:
        assert client.get(url).status_code == 200, url


def test_types_do_not_depend_on_the_computer(client: TestClient) -> None:
    # Windows can register .js as text/plain, and browsers then refuse to run a module script.
    assert mimetypes.guess_type("app.js")[0] == "text/javascript"
    expected = {".js": "text/javascript", ".css": "text/css", ".woff2": "font/woff2"}
    for url in _linked_files(client):
        wanted = expected.get(Path(url).suffix)
        if wanted:
            assert client.get(url).headers["content-type"].split(";")[0] == wanted, url


def test_browsers_check_for_a_newer_build(client: TestClient) -> None:
    for url in ["/", *_linked_files(client)]:
        response = client.get(url)
        assert response.headers["cache-control"] == "no-cache", url
        unchanged = client.get(url, headers={"If-None-Match": response.headers["etag"]})
        if url != "/":
            assert unchanged.status_code == 304, url
            assert unchanged.headers["cache-control"] == "no-cache", url


def test_fonts_ship_with_their_licenses() -> None:
    for name in ("barlow-condensed", "outfit"):
        text = (STATIC_DIR / "licenses" / f"{name}.txt").read_text(encoding="utf-8")
        assert "SIL Open Font License" in text


def test_status_reports_the_version(client: TestClient) -> None:
    assert client.get("/api/status").json()["version"] == __version__

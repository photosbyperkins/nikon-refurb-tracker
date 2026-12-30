"""The password, requests from other websites, and refusing to be open to a network without one."""

from __future__ import annotations

from collections.abc import Iterator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from nikon_tracker import cli
from nikon_tracker.database import TrackerDatabase
from nikon_tracker.web import access
from nikon_tracker.web.app import create_app


def _client(tmp_path: Path, password: str) -> TestClient:
    db = TrackerDatabase(tmp_path / "tracker.db")
    return TestClient(create_app(db=db, start_background_poller=False, password=password))


@pytest.fixture
def locked(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Iterator[TestClient]:
    monkeypatch.setattr(access, "WRONG_PASSWORD_WAIT_SECONDS", 0)
    with _client(tmp_path, "pässword: 1") as client:
        yield client


@pytest.fixture
def unlocked(tmp_path: Path) -> Iterator[TestClient]:
    with _client(tmp_path, "") as client:
        yield client


@pytest.mark.parametrize("path", ["/", "/api/settings", "/static/assets/app.js", "/docs", "/nope"])
def test_everything_needs_the_password(locked: TestClient, path: str) -> None:
    answer = locked.get(path)
    assert answer.status_code == 401
    assert answer.headers["www-authenticate"].startswith("Basic ")
    assert locked.get(path, headers=access.basic_auth("pässword: 1")).status_code != 401


@pytest.mark.parametrize(
    "header",
    [
        access.basic_auth("wrong")["Authorization"],
        access.basic_auth("pässword")["Authorization"],
        "Basic",
        "Basic ???",
        "Basic dHJhY2tlcg==",  # A name without a password.
        access.basic_auth("pässword: 1")["Authorization"].replace("Basic", "Bearer"),
    ],
)
def test_wrong_passwords(locked: TestClient, header: str) -> None:
    assert locked.get("/", headers={"Authorization": header}).status_code == 401


def test_health_check_needs_no_password_and_says_nothing(locked: TestClient) -> None:
    answer = locked.get("/healthz")
    assert (answer.status_code, answer.text) == (200, "ok")


@pytest.mark.parametrize(
    ("headers", "status"),
    [
        ({}, 200),  # The tray menu and scripts.
        ({"Sec-Fetch-Site": "same-origin", "Origin": "http://testserver"}, 200),
        ({"Origin": "http://testserver"}, 200),
        ({"Origin": "https://home.example", "X-Forwarded-Host": "home.example"}, 200),
        ({"Sec-Fetch-Site": "cross-site", "Origin": "https://evil.example"}, 403),
        ({"Sec-Fetch-Site": "same-site"}, 403),
        ({"Origin": "https://evil.example"}, 403),
        ({"Origin": "null"}, 403),
    ],
)
def test_other_websites_cannot_change_anything(
    unlocked: TestClient, headers: dict[str, str], status: int
) -> None:
    assert unlocked.post("/api/pause", headers=headers).status_code == status
    assert unlocked.get("/api/status").json()["is_paused"] is (status == 200)
    assert unlocked.get("/api/status", headers=headers).status_code == 200


@pytest.mark.parametrize(
    ("host", "status"),
    [
        ("127.0.0.1:8470", 200),
        ("localhost:8470", 200),
        ("[::1]:8470", 200),
        ("evil.example", 403),
        ("127.0.0.1.evil.example:8470", 403),
        ("192.168.1.20:8470", 403),
        ("[::1", 403),
    ],
)
def test_without_a_password_only_this_computer_is_answered(
    tmp_path: Path, host: str, status: int
) -> None:
    """A website whose name points here would otherwise be able to read the settings."""
    db = TrackerDatabase(tmp_path / "tracker.db")
    app = create_app(db=db, start_background_poller=False, only_this_computer=True)
    headers = {"Host": host, "Origin": f"http://{host}"}
    with TestClient(app) as client:
        assert client.get("/api/settings", headers=headers).status_code == status
        assert client.post("/api/pause", headers=headers).status_code == status


@pytest.mark.parametrize(
    ("host", "local"),
    [
        ("127.0.0.1", True),
        ("::1", True),
        ("localhost", True),
        ("0.0.0.0", False),
        ("::", False),
        ("192.168.1.20", False),
        ("nas.local", False),
    ],
)
def test_other_devices_need_a_password(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
    capsys: pytest.CaptureFixture[str],
    host: str,
    local: bool,
) -> None:
    started: list[str] = []
    monkeypatch.setenv("NIKON_TRACKER_DB", str(tmp_path / "tracker.db"))
    monkeypatch.setattr(cli.uvicorn, "run", lambda _app, host, **_: started.append(host))
    start = ["start", "--headless", "--host", host]

    monkeypatch.delenv("NIKON_TRACKER_PASSWORD", raising=False)
    assert cli.main(start) == (0 if local else 2)
    assert started == ([host] if local else [])
    assert ("NIKON_TRACKER_PASSWORD" in capsys.readouterr().err) is not local

    monkeypatch.setenv("NIKON_TRACKER_PASSWORD", "long enough")
    assert cli.main(start) == 0
    assert started[-1] == host

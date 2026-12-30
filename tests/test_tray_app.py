"""Starting the tray app: a second start, the menu, and the options of the packaged app."""

from __future__ import annotations

import io
import sys
import urllib.error
from collections.abc import Callable
from email.message import Message
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import pytest

from nikon_tracker import tray
from nikon_tracker.autostart import Autostart


class FakeItem:
    """Takes what pystray.MenuItem takes."""

    def __init__(
        self,
        text: str | Callable[[Any], str],
        action: Callable[[Any, Any], None],
        checked: Callable[[Any], bool] | None = None,
        radio: bool = False,
        default: bool = False,
        visible: bool = True,
        enabled: bool = True,
    ) -> None:
        self.text, self.action, self.checked, self.visible = text, action, checked, visible


class FakeIcon:
    menu: tuple[Any, ...] = ()
    messages: list[str] = []

    def __init__(self, _name: str, _image: object, _title: str, menu: tuple[Any, ...]) -> None:
        FakeIcon.menu = menu
        FakeIcon.messages = []

    def run(self) -> None:
        return None

    def notify(self, message: str) -> None:
        FakeIcon.messages.append(message)


@pytest.fixture
def started(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> list[str]:
    """Runs the app without a server, a tray, a browser or changes to this computer."""
    pages: list[str] = []
    fake = SimpleNamespace(
        Menu=type("Menu", (), {"SEPARATOR": None, "__new__": lambda _cls, *items: items}),
        MenuItem=FakeItem,
        Icon=FakeIcon,
    )
    monkeypatch.setitem(sys.modules, "pystray", fake)
    monkeypatch.setattr(tray.webbrowser, "open", pages.append)
    monkeypatch.setattr(tray.uvicorn.Server, "run", lambda _self: None)
    monkeypatch.setattr(Path, "home", lambda: tmp_path)
    monkeypatch.setattr("sys.platform", "linux")
    monkeypatch.delenv("XDG_CONFIG_HOME", raising=False)
    monkeypatch.setenv("NIKON_TRACKER_DB", str(tmp_path / "tracker.db"))
    FakeIcon.menu = ()
    return pages


def _answer(monkeypatch: pytest.MonkeyPatch, status: int | None) -> list[str]:
    asked: list[str] = []

    def urlopen(url: str, timeout: float) -> Any:
        asked.append(url)
        if status is None:
            raise urllib.error.URLError("nothing there")
        response = io.BytesIO()
        response.status = status  # type: ignore[attr-defined]
        return response

    monkeypatch.setattr(tray.urllib.request, "urlopen", urlopen)
    return asked


def test_a_second_start_only_opens_the_dashboard(
    started: list[str], monkeypatch: pytest.MonkeyPatch
) -> None:
    asked = _answer(monkeypatch, 200)
    tray.run_tray_app(host="0.0.0.0", port=9000, password="x")
    assert asked == ["http://127.0.0.1:9000/healthz"]
    assert started == ["http://127.0.0.1:9000"]
    assert FakeIcon.menu == ()

    tray.run_tray_app(port=9000, open_browser=False)
    assert len(started) == 1


def test_a_second_start_notices_an_older_version(monkeypatch: pytest.MonkeyPatch) -> None:
    def urlopen(url: str, timeout: float) -> Any:
        if url.endswith("/healthz"):
            raise urllib.error.HTTPError(url, 404, "", Message(), io.BytesIO())
        response = io.BytesIO()
        response.status = 200  # type: ignore[attr-defined]
        return response

    monkeypatch.setattr(tray.urllib.request, "urlopen", urlopen)
    assert tray._is_running("http://127.0.0.1:8470")


def test_start_at_login_from_the_menu(
    started: list[str], monkeypatch: pytest.MonkeyPatch
) -> None:
    _answer(monkeypatch, None)
    tray.run_tray_app(open_browser=False)
    [item] = [i for i in FakeIcon.menu if i and i.text == "Start at Login"]
    icon = FakeIcon("", None, "", FakeIcon.menu)
    assert item.visible and not item.checked(item)
    item.action(icon, item)
    assert item.checked(item)

    def refuse(_self: Autostart) -> None:
        raise PermissionError("no")

    monkeypatch.setattr(Autostart, "_remove", refuse)
    item.action(icon, item)
    assert item.checked(item)
    assert "didn’t allow" in FakeIcon.messages[0]


def test_start_at_login_is_not_offered_with_a_password(
    started: list[str], monkeypatch: pytest.MonkeyPatch
) -> None:
    _answer(monkeypatch, None)
    tray.run_tray_app(open_browser=False, password="x")
    [item] = [i for i in FakeIcon.menu if i and i.text == "Start at Login"]
    assert not item.visible


def test_the_packaged_app_takes_its_own_options(monkeypatch: pytest.MonkeyPatch) -> None:
    calls: list[dict[str, Any]] = []
    monkeypatch.setattr(tray, "run_tray_app", lambda **options: calls.append(options))
    monkeypatch.setattr(sys, "argv", ["app", "-psn_0_1234", "--no-browser", "--port", "9000"])
    tray.main()
    monkeypatch.setattr(sys, "argv", ["app"])
    tray.main()
    assert calls == [{"port": 9000, "open_browser": False}, {"port": 8470, "open_browser": True}]

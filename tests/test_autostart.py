"""Starting at login, on each system."""

from __future__ import annotations

import plistlib
import re
import sys
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import pytest
from fastapi.testclient import TestClient

from nikon_tracker.autostart import MAC_LABEL, Autostart, AutostartError, launch_command
from nikon_tracker.database import TrackerDatabase
from nikon_tracker.web.app import create_app

COMMAND = ["/opt/My Apps/100% $new \"tracker\"/run", "--no-browser", "--port", "8470"]


class FakeRegistry:
    """The few parts of winreg the tracker uses, for one key."""

    HKEY_CURRENT_USER = "HKCU"
    REG_SZ = 1

    def __init__(self) -> None:
        self.values: dict[str, str] = {}

    def __enter__(self) -> FakeRegistry:
        return self

    def __exit__(self, *_: object) -> None:
        return None

    def OpenKey(self, *_: object) -> FakeRegistry:
        return self

    CreateKey = OpenKey

    def QueryValueEx(self, _key: object, name: str) -> tuple[str, int]:
        if name not in self.values:
            raise FileNotFoundError(name)
        return self.values[name], self.REG_SZ

    def SetValueEx(self, _key: object, name: str, _reserved: int, _kind: int, value: str) -> None:
        self.values[name] = value

    def DeleteValue(self, _key: object, name: str) -> None:
        del self.values[name]


@pytest.fixture(params=["win32", "darwin", "linux"])
def system(
    request: pytest.FixtureRequest, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> SimpleNamespace:
    registry = FakeRegistry()
    monkeypatch.setitem(sys.modules, "winreg", registry)  # type: ignore[arg-type]
    monkeypatch.setattr("sys.platform", request.param)
    monkeypatch.setattr(Path, "home", lambda: tmp_path)
    monkeypatch.delenv("XDG_CONFIG_HOME", raising=False)
    return SimpleNamespace(name=request.param, registry=registry, home=tmp_path)


def test_on_and_off(system: SimpleNamespace) -> None:
    autostart = Autostart(COMMAND)
    assert not autostart.is_on()
    autostart.set(False)
    autostart.set(True)
    assert autostart.is_on()
    autostart.set(True)
    autostart.set(False)
    assert not autostart.is_on()


def test_the_entry_starts_this_copy(system: SimpleNamespace) -> None:
    Autostart(COMMAND).set(True)
    if system.name == "win32":
        [entry] = system.registry.values.values()
        assert entry == '"/opt/My Apps/100% $new \\"tracker\\"/run" --no-browser --port 8470'
    elif system.name == "darwin":
        file = system.home / "Library" / "LaunchAgents" / f"{MAC_LABEL}.plist"
        agent: dict[str, Any] = plistlib.loads(file.read_bytes())
        assert agent["ProgramArguments"] == COMMAND
        assert agent["RunAtLoad"] is True
    else:
        text = (system.home / ".config/autostart/NikonRefurbTracker.desktop").read_text()
        [line] = [line for line in text.splitlines() if line.startswith("Exec=")]
        # Undo the file's escapes, then its quotes, as a desktop does.
        quoted = line[len("Exec=") :].replace("\\\\", "\\")
        words = re.findall(r'"((?:\\.|[^"\\])*)"', quoted)
        assert [re.sub(r"\\(.)", r"\1", word).replace("%%", "%") for word in words] == COMMAND


def test_an_update_takes_over_the_entry(system: SimpleNamespace) -> None:
    old, new = Autostart(["/old/app"]), Autostart(["/new/app"])
    new.keep_current()
    assert not new.is_on()
    old.set(True)
    new.keep_current()
    assert new._stored() == new._entry() != old._entry()


def test_mac_app_that_was_not_moved_yet(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    monkeypatch.setattr("sys.platform", "darwin")
    monkeypatch.setattr(Path, "home", lambda: tmp_path)
    autostart = Autostart(["/private/var/folders/x/AppTranslocation/1/d/App.app/Contents/MacOS/App"])
    with pytest.raises(AutostartError, match="Applications folder"):
        autostart.set(True)
    assert not autostart.is_on()


def test_launch_command(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    monkeypatch.setattr("sys.platform", "linux")
    db = (tmp_path / "tracker.db").resolve()
    assert launch_command(db, 9000) == [
        *(sys.executable, "-m", "nikon_tracker.cli", "start"),
        *("--no-browser", "--port", "9000", "--db", str(db)),
    ]
    # On Windows, the Python that comes without a console window.
    (tmp_path / "pythonw.exe").touch()
    with monkeypatch.context() as patch:
        patch.setattr("sys.platform", "win32")
        patch.setattr(sys, "executable", str(tmp_path / "python.exe"))
        assert launch_command(db, 9000)[0] == str(tmp_path / "pythonw.exe")
    monkeypatch.setattr("sys.frozen", True, raising=False)
    assert launch_command(db, 9000) == [sys.executable, "--no-browser", "--port", "9000"]


def test_api(system: SimpleNamespace, tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    db = TrackerDatabase(tmp_path / "tracker.db")
    app = create_app(db=db, start_background_poller=False, autostart=Autostart(COMMAND))
    client = TestClient(app)
    assert client.get("/api/this-computer").json() == {"starts_at_login": False, "update": None}
    assert client.put("/api/autostart", json={"enabled": True}).json() == {"starts_at_login": True}
    assert client.get("/api/this-computer").json()["starts_at_login"] is True

    def refuse(*_: object) -> None:
        raise PermissionError("no")

    monkeypatch.setattr(Autostart, "_remove", refuse)
    answer = client.put("/api/autostart", json={"enabled": False})
    assert answer.status_code == 409
    assert "didn’t allow" in answer.json()["detail"]

    # In Docker, or with a password, there's nothing to offer.
    client = TestClient(create_app(db=db, start_background_poller=False))
    assert client.get("/api/this-computer").json()["starts_at_login"] is None
    assert client.put("/api/autostart", json={"enabled": True}).status_code == 409

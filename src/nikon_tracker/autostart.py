"""Start the tracker at login: a Run entry on Windows, a LaunchAgent on macOS, a desktop entry on Linux."""

from __future__ import annotations

import os
import plistlib
import subprocess
import sys
from pathlib import Path

NAME = "NikonRefurbTracker"
MAC_LABEL = "com.github.photosbyperkins.nikon-refurb-tracker"
WINDOWS_RUN_KEY = r"Software\Microsoft\Windows\CurrentVersion\Run"


class AutostartError(RuntimeError):
    """Starting at login couldn't be changed. The message is for the user."""


def launch_command(db_path: Path, port: int) -> list[str]:
    """How to start this copy of the tracker again, without opening the dashboard."""
    options = ["--no-browser", "--port", str(port)]
    if getattr(sys, "frozen", False):
        return [sys.executable, *options]
    python = Path(sys.executable)
    if sys.platform == "win32" and python.with_name("pythonw.exe").exists():
        python = python.with_name("pythonw.exe")  # The same Python, without a console window.
    # Run from source, the database is found through the current folder, which differs at login.
    return [str(python), "-m", "nikon_tracker.cli", "start", *options, "--db", str(db_path.resolve())]


class Autostart:
    """Whether this computer starts the tracker at login."""

    def __init__(self, command: list[str]) -> None:
        self.command = command

    def is_on(self) -> bool:
        return self._stored() is not None

    def set(self, on: bool) -> None:
        try:
            if on:
                self._store()
            elif self.is_on():
                self._remove()
        except OSError as exc:
            raise AutostartError(f"This computer didn’t allow the change: {exc}") from exc

    def keep_current(self) -> None:
        """Point an existing entry at this copy, since an update can have another name or folder."""
        if self._stored() not in (None, self._entry()):
            self.set(True)

    # --- One entry per system ---

    def _entry(self) -> str:
        if sys.platform == "win32":
            return subprocess.list2cmdline(self.command)
        if sys.platform == "darwin":
            agent = {
                "Label": MAC_LABEL,
                "ProgramArguments": self.command,
                "RunAtLoad": True,
                "ProcessType": "Interactive",
            }
            return plistlib.dumps(agent).decode("utf-8")
        words = " ".join(_quote_for_desktop_entry(word) for word in self.command)
        return (
            "[Desktop Entry]\n"
            "Type=Application\n"
            "Name=Nikon Refurb Tracker\n"
            "Comment=Alerts for refurbished Nikon gear\n"
            f"Exec={words}\n"
        )

    @staticmethod
    def _file() -> Path:
        if sys.platform == "darwin":
            return Path.home() / "Library" / "LaunchAgents" / f"{MAC_LABEL}.plist"
        config = os.environ.get("XDG_CONFIG_HOME")
        return (Path(config) if config else Path.home() / ".config") / "autostart" / f"{NAME}.desktop"

    def _stored(self) -> str | None:
        if sys.platform == "win32":
            import winreg

            try:
                with winreg.OpenKey(winreg.HKEY_CURRENT_USER, WINDOWS_RUN_KEY) as key:
                    return str(winreg.QueryValueEx(key, NAME)[0])
            except FileNotFoundError:
                return None
        try:
            return self._file().read_text(encoding="utf-8")
        except FileNotFoundError:
            return None

    def _store(self) -> None:
        if sys.platform == "win32":
            import winreg

            with winreg.CreateKey(winreg.HKEY_CURRENT_USER, WINDOWS_RUN_KEY) as key:
                winreg.SetValueEx(key, NAME, 0, winreg.REG_SZ, self._entry())
            return
        if sys.platform == "darwin" and "/AppTranslocation/" in self.command[0]:
            # macOS runs a freshly downloaded app from a temporary copy until it is moved.
            raise AutostartError("Move the app to your Applications folder first, then open it again.")
        self._file().parent.mkdir(parents=True, exist_ok=True)
        self._file().write_text(self._entry(), encoding="utf-8")

    def _remove(self) -> None:
        if sys.platform == "win32":
            import winreg

            with winreg.CreateKey(winreg.HKEY_CURRENT_USER, WINDOWS_RUN_KEY) as key:
                winreg.DeleteValue(key, NAME)
            return
        self._file().unlink()


def _quote_for_desktop_entry(word: str) -> str:
    """Quote one word of an Exec line. A backslash is doubled twice: for the quotes and for the file."""
    for character in '\\"`$':
        word = word.replace(character, "\\" + character)
    return '"' + word.replace("\\", "\\\\").replace("%", "%%") + '"'

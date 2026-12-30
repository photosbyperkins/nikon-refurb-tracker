"""Compatibility with existing watchlists and platform-specific database paths."""

from __future__ import annotations

import sqlite3
from pathlib import Path
from types import SimpleNamespace

import pytest

from nikon_tracker import database
from nikon_tracker.database import TrackerDatabase, get_default_db_path


def test_migrate_legacy_watchlist_and_reopen(tmp_path: Path) -> None:
    path = tmp_path / "legacy.db"
    with sqlite3.connect(path) as conn:
        conn.executescript(
            """
            CREATE TABLE watchlist (
                id INTEGER PRIMARY KEY,
                sku TEXT NOT NULL UNIQUE,
                slug TEXT NOT NULL,
                product_key TEXT NOT NULL,
                label TEXT NOT NULL,
                max_price_dollars REAL,
                min_discount_pct_msrp REAL,
                notify_on_restock INTEGER NOT NULL,
                auto_open_browser INTEGER NOT NULL,
                enabled INTEGER NOT NULL,
                created_at TEXT NOT NULL
            );
            INSERT INTO watchlist VALUES
                (7, '1781Q', 'z-30-refurbished', '1737Q', 'Z 30 Kit', 450.25, 40,
                 0, 1, 1, '2025-03-01T00:00:00+00:00'),
                (9, '1695Q', 'z-8-refurbished', '1695Q', 'Z 8', NULL, 55,
                 1, 0, 0, '2025-03-02T00:00:00+00:00');
            """
        )

    db = TrackerDatabase(path)
    entries = db.get_watchlist()
    assert [(e.id, e.sku, e.label, e.notify_on_price_drop) for e in entries] == [
        (9, "1695Q", "Z 8", True),
        (7, "1781Q", "Z 30 Kit", True),
    ]
    camera, kit = entries
    assert camera.enabled is False
    assert camera.max_price_dollars is None
    assert camera.min_discount_pct_msrp == 55.0
    assert kit.product_key == "1737Q"
    assert kit.max_price_dollars == 450.25
    assert kit.notify_on_restock is False
    assert kit.auto_open_browser is True
    assert kit.created_at == "2025-03-01T00:00:00+00:00"

    # Reading legacy rows alone could pass via a fallback even without a migration.
    kit.notify_on_price_drop = False
    db.upsert_watchlist(kit)
    assert TrackerDatabase(path).get_watchlist() == [camera, kit]


def test_database_environment_override(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    custom = tmp_path / "nested" / "custom.sqlite"
    monkeypatch.setenv("NIKON_TRACKER_DB", str(custom))
    assert get_default_db_path() == custom
    assert custom.parent.is_dir()


def test_unfrozen_database_path(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("NIKON_TRACKER_DB", raising=False)
    monkeypatch.chdir(tmp_path)
    monkeypatch.setattr(database, "sys", SimpleNamespace(frozen=False))
    assert get_default_db_path() == tmp_path / "data" / "tracker.db"
    assert (tmp_path / "data").is_dir()


@pytest.mark.parametrize(
    ("platform", "override", "directory"),
    [
        ("win32", "LOCALAPPDATA", "custom/NikonRefurbTracker"),
        ("win32", None, "AppData/Local/NikonRefurbTracker"),
        ("darwin", None, "Library/Application Support/NikonRefurbTracker"),
        ("linux", "XDG_DATA_HOME", "custom/NikonRefurbTracker"),
        ("linux", None, ".local/share/NikonRefurbTracker"),
    ],
)
def test_frozen_database_path(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    platform: str,
    override: str | None,
    directory: str,
) -> None:
    monkeypatch.delenv("NIKON_TRACKER_DB", raising=False)
    monkeypatch.delenv("LOCALAPPDATA", raising=False)
    monkeypatch.delenv("XDG_DATA_HOME", raising=False)
    if override:
        monkeypatch.setenv(override, str(tmp_path / "custom"))
    monkeypatch.setattr(Path, "home", classmethod(lambda cls: tmp_path))
    runtime = SimpleNamespace(frozen=True, platform=platform, executable=str(tmp_path / "app"))
    monkeypatch.setattr(database, "sys", runtime)
    path = get_default_db_path()
    assert path == tmp_path / directory / "tracker.db"
    assert path.parent.is_dir()


def test_portable_windows_path(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("NIKON_TRACKER_DB", raising=False)
    monkeypatch.setenv("LOCALAPPDATA", str(tmp_path / "appdata"))
    runtime = SimpleNamespace(frozen=True, platform="win32", executable=str(tmp_path / "app.exe"))
    monkeypatch.setattr(database, "sys", runtime)
    (tmp_path / "data").mkdir()
    assert get_default_db_path() == tmp_path.resolve() / "data" / "tracker.db"

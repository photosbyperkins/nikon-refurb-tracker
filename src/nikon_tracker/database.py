"""SQLite persistence layer for NikonUSA Refurbished Tracker."""

from __future__ import annotations

import json
import os
import sqlite3
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

from pydantic import ValidationError

from nikon_tracker.models import (
    AlertEvent,
    Restock,
    TrackerSettings,
    VariantSnapshot,
    WatchlistEntry,
    WatchRule,
)


def get_default_db_path() -> Path:
    """Return the default SQLite database path (env override, OS app-data when frozen, or ./data/tracker.db)."""
    env_path = os.environ.get("NIKON_TRACKER_DB")
    if env_path:
        p = Path(env_path)
        p.parent.mkdir(parents=True, exist_ok=True)
        return p

    if getattr(sys, "frozen", False):
        # Support portable mode on Windows if a 'data' folder exists next to the .exe
        exe_dir = Path(sys.executable).resolve().parent
        portable_dir = exe_dir / "data"
        if sys.platform == "win32" and portable_dir.is_dir():
            return portable_dir / "tracker.db"

        if sys.platform == "win32":
            appdata = os.environ.get("LOCALAPPDATA")
            base_dir = (
                Path(appdata) / "NikonRefurbTracker"
                if appdata
                else Path.home() / "AppData" / "Local" / "NikonRefurbTracker"
            )
        elif sys.platform == "darwin":
            base_dir = Path.home() / "Library" / "Application Support" / "NikonRefurbTracker"
        else:
            xdg = os.environ.get("XDG_DATA_HOME")
            base_dir = (
                Path(xdg) / "NikonRefurbTracker"
                if xdg
                else Path.home() / ".local" / "share" / "NikonRefurbTracker"
            )
        base_dir.mkdir(parents=True, exist_ok=True)
        return base_dir / "tracker.db"

    base_dir = Path.cwd() / "data"
    base_dir.mkdir(parents=True, exist_ok=True)
    return base_dir / "tracker.db"


class TrackerDatabase:
    """Thread-safe SQLite database manager for NikonUSA Refurbished Tracker."""

    def __init__(self, db_path: Path | str | None = None) -> None:
        self.db_path = Path(db_path) if db_path else get_default_db_path()
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._cached_variants: list[VariantSnapshot] | None = None
        self._cached_velocity_map: dict[str, dict[str, object]] | None = None
        self._init_db()

    def _invalidate_cache(self) -> None:
        self._cached_variants = None
        self._cached_velocity_map = None

    def _connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(str(self.db_path), timeout=15.0, check_same_thread=False)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA journal_mode=WAL;")
        conn.execute("PRAGMA synchronous=NORMAL;")
        conn.execute("PRAGMA foreign_keys=ON;")
        return conn

    def _init_db(self) -> None:
        with self._connect() as conn:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS products_variants (
                    sku TEXT PRIMARY KEY,
                    new_sku TEXT NOT NULL,
                    product_key TEXT NOT NULL,
                    new_product_key TEXT NOT NULL,
                    name TEXT NOT NULL,
                    variant_label TEXT NOT NULL DEFAULT '',
                    slug TEXT NOT NULL,
                    new_slug TEXT NOT NULL,
                    category TEXT NOT NULL DEFAULT 'Refurbished',
                    product_type_key TEXT NOT NULL DEFAULT '',
                    product_url TEXT NOT NULL,
                    image_url TEXT NOT NULL DEFAULT '',
                    refurb_reg_cents INTEGER NOT NULL,
                    refurb_sale_cents INTEGER NOT NULL,
                    new_retail_cents INTEGER,
                    new_availability TEXT NOT NULL DEFAULT 'unknown',
                    new_price_checked_at TEXT,
                    true_msrp_cents INTEGER,
                    msrp_source TEXT NOT NULL DEFAULT 'unknown',
                    msrp_updated_at TEXT,
                    promo_message TEXT NOT NULL DEFAULT '',
                    is_on_stock INTEGER NOT NULL DEFAULT 0,
                    available_quantity INTEGER NOT NULL DEFAULT 0,
                    add_to_cart_status TEXT NOT NULL DEFAULT 'OUT_OF_STOCK',
                    lowest_seen_cents INTEGER,
                    highest_seen_cents INTEGER,
                    last_in_stock_at TEXT,
                    updated_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS price_stock_history (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    sku TEXT NOT NULL,
                    refurb_sale_cents INTEGER NOT NULL,
                    refurb_reg_cents INTEGER NOT NULL,
                    true_msrp_cents INTEGER,
                    is_on_stock INTEGER NOT NULL,
                    available_quantity INTEGER NOT NULL,
                    recorded_at TEXT NOT NULL
                );
                CREATE INDEX IF NOT EXISTS idx_history_sku_time
                    ON price_stock_history(sku, recorded_at);
                CREATE INDEX IF NOT EXISTS idx_history_recorded_at
                    ON price_stock_history(recorded_at);

                CREATE TABLE IF NOT EXISTS watchlist (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    sku TEXT NOT NULL UNIQUE,
                    slug TEXT NOT NULL,
                    product_key TEXT NOT NULL,
                    label TEXT NOT NULL,
                    max_price_dollars REAL,
                    min_discount_pct_msrp REAL DEFAULT 50.0,
                    notify_on_restock INTEGER NOT NULL DEFAULT 1,
                    notify_on_price_drop INTEGER NOT NULL DEFAULT 1,
                    auto_open_browser INTEGER NOT NULL DEFAULT 0,
                    enabled INTEGER NOT NULL DEFAULT 1,
                    created_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS alerts_log (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    event_type TEXT NOT NULL,
                    sku TEXT NOT NULL,
                    name TEXT NOT NULL,
                    title TEXT NOT NULL,
                    message TEXT NOT NULL,
                    product_url TEXT NOT NULL,
                    image_url TEXT NOT NULL DEFAULT '',
                    effective_price_dollars REAL NOT NULL,
                    msrp_dollars REAL,
                    discount_pct_vs_msrp REAL,
                    available_quantity INTEGER NOT NULL DEFAULT 0,
                    previous_price_dollars REAL,
                    channels_sent TEXT NOT NULL DEFAULT '[]',
                    -- 0 when it was dropped, or had nowhere to go: then it may be sent again.
                    heard INTEGER NOT NULL DEFAULT 1,
                    triggered_at TEXT NOT NULL
                );
                CREATE INDEX IF NOT EXISTS idx_alerts_sku_time
                    ON alerts_log(sku, event_type, triggered_at);

                -- Alerts a channel hasn't received yet, and when to try next.
                CREATE TABLE IF NOT EXISTS waiting_deliveries (
                    alert_id INTEGER NOT NULL REFERENCES alerts_log(id) ON DELETE CASCADE,
                    channel TEXT NOT NULL,
                    attempts INTEGER NOT NULL DEFAULT 1,
                    next_try_at TEXT NOT NULL,
                    PRIMARY KEY (alert_id, channel)
                );

                CREATE TABLE IF NOT EXISTS watch_rules (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    rule TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS snoozes (
                    sku TEXT PRIMARY KEY,
                    until TEXT NOT NULL
                );

                -- Times the tracker wasn't checking. Stock that changed then did so at an unknown time.
                CREATE TABLE IF NOT EXISTS check_gaps (
                    started_at TEXT NOT NULL,
                    ended_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS settings (
                    key TEXT PRIMARY KEY,
                    value TEXT NOT NULL
                );
                """
            )
            # Add the columns that databases from older versions don't have
            for column in (
                "watchlist ADD COLUMN notify_on_price_drop INTEGER NOT NULL DEFAULT 1",
                "products_variants ADD COLUMN new_availability TEXT NOT NULL DEFAULT 'unknown'",
                "products_variants ADD COLUMN new_price_checked_at TEXT",
            ):
                try:
                    conn.execute(f"ALTER TABLE {column}")
                except sqlite3.OperationalError:
                    pass

            try:
                conn.execute("ALTER TABLE alerts_log ADD COLUMN heard INTEGER NOT NULL DEFAULT 1")
                # Versions up to 1.1.1 gave up on an alert that a channel didn't take.
                conn.execute("UPDATE alerts_log SET heard = 0 WHERE channels_sent = '[]'")
            except sqlite3.OperationalError:
                pass

            # Seed default watchlist entry if table is completely empty
            cur = conn.execute("SELECT COUNT(*) AS cnt FROM watchlist")
            if cur.fetchone()["cnt"] == 0:
                now = datetime.now(timezone.utc).isoformat()
                conn.execute(
                    """
                    INSERT OR IGNORE INTO watchlist
                    (sku, slug, product_key, label, max_price_dollars, min_discount_pct_msrp, notify_on_restock, notify_on_price_drop, auto_open_browser, enabled, created_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        "1761Q",
                        "z-f-refurbished",
                        "1761Q",
                        "Nikon Z f Mirrorless Body (Refurbished)",
                        1400.0,
                        30.0,
                        1,
                        1,
                        0,
                        1,
                        now,
                    ),
                )

    def get_variant(self, sku: str) -> VariantSnapshot | None:
        clean_sku = sku.strip().upper()
        with self._connect() as conn:
            row = conn.execute(
                "SELECT * FROM products_variants WHERE sku = ?", (clean_sku,)
            ).fetchone()
            return self._row_to_variant(row) if row else None

    def get_all_variants(self) -> list[VariantSnapshot]:
        if self._cached_variants is not None:
            return list(self._cached_variants)
        with self._connect() as conn:
            rows = conn.execute(
                "SELECT * FROM products_variants ORDER BY is_on_stock DESC, refurb_sale_cents ASC"
            ).fetchall()
            variants = [self._row_to_variant(r) for r in rows]
        self._cached_variants = variants
        return list(variants)

    def get_cached_msrp(
        self, sku: str, max_age_hours: int = 24
    ) -> tuple[int, int | None, str] | None:
        """Return (true_msrp_cents, new_retail_cents, msrp_source) if cached, positive, and fresh."""
        clean_sku = sku.strip().upper()
        with self._connect() as conn:
            row = conn.execute(
                "SELECT true_msrp_cents, new_retail_cents, msrp_source, msrp_updated_at FROM products_variants WHERE sku = ?",
                (clean_sku,),
            ).fetchone()
            if row:
                msrp_cents = row["true_msrp_cents"]
                if isinstance(msrp_cents, int) and msrp_cents > 0:
                    source = row["msrp_source"] or "unknown"
                    if source == "manual":
                        return (msrp_cents, row["new_retail_cents"], "manual")
                    if row["msrp_updated_at"]:
                        try:
                            updated = datetime.fromisoformat(row["msrp_updated_at"])
                            if datetime.now(timezone.utc) - updated < timedelta(hours=max_age_hours):
                                return (msrp_cents, row["new_retail_cents"], source)
                        except ValueError:
                            pass
            # Also check persistent manual_msrps store in settings table
            kv_row = conn.execute(
                "SELECT value FROM settings WHERE key = 'manual_msrps'"
            ).fetchone()
            if kv_row:
                try:
                    kv_map = json.loads(kv_row["value"])
                    if isinstance(kv_map, dict) and clean_sku in kv_map:
                        dollars = float(kv_map[clean_sku])
                        if dollars > 0:
                            cents = int(round(dollars * 100))
                            return (cents, None, "manual")
                except Exception:
                    pass
            return None

    def set_manual_msrp(self, sku: str, msrp_dollars: float) -> VariantSnapshot | None:
        """Allow user to manually set or override the New MSRP for a SKU."""
        clean_sku = sku.strip().upper()
        msrp_cents = int(round(msrp_dollars * 100))
        now = datetime.now(timezone.utc).isoformat()
        with self._connect() as conn:
            conn.execute(
                """
                UPDATE products_variants
                SET true_msrp_cents = ?, msrp_source = 'manual', msrp_updated_at = ?, updated_at = ?
                WHERE sku = ?
                """,
                (msrp_cents, now, now, clean_sku),
            )
            kv_row = conn.execute(
                "SELECT value FROM settings WHERE key = 'manual_msrps'"
            ).fetchone()
            kv_map: dict[str, float] = {}
            if kv_row:
                try:
                    loaded = json.loads(kv_row["value"])
                    if isinstance(loaded, dict):
                        kv_map = {str(k).upper(): float(v) for k, v in loaded.items()}
                except Exception:
                    pass
            kv_map[clean_sku] = round(float(msrp_dollars), 2)
            conn.execute(
                """
                INSERT INTO settings (key, value) VALUES ('manual_msrps', ?)
                ON CONFLICT(key) DO UPDATE SET value = excluded.value
                """,
                (json.dumps(kv_map),),
            )
        self._invalidate_cache()
        return self.get_variant(clean_sku)

    def get_manual_msrps(self) -> dict[str, float]:
        """Return a mapping of {sku: msrp_dollars} for all manually overridden MSRPs."""
        merged: dict[str, float] = {}
        with self._connect() as conn:
            kv_row = conn.execute(
                "SELECT value FROM settings WHERE key = 'manual_msrps'"
            ).fetchone()
            if kv_row:
                try:
                    loaded = json.loads(kv_row["value"])
                    if isinstance(loaded, dict):
                        for k, v in loaded.items():
                            if isinstance(v, (int, float)) and float(v) > 0:
                                merged[str(k).upper()] = round(float(v), 2)
                except Exception:
                    pass
            rows = conn.execute(
                "SELECT sku, true_msrp_cents FROM products_variants WHERE msrp_source = 'manual' AND true_msrp_cents > 0"
            ).fetchall()
            for r in rows:
                merged[str(r["sku"]).upper()] = round(int(r["true_msrp_cents"]) / 100.0, 2)
        return merged

    def upsert_variant(
        self, snapshot: VariantSnapshot
    ) -> tuple[VariantSnapshot | None, VariantSnapshot]:
        """Insert or update a single variant snapshot and record price/stock history if changed."""
        return self.upsert_variants_batch([snapshot])[0]

    def upsert_variants_batch(
        self, snapshots: list[VariantSnapshot]
    ) -> list[tuple[VariantSnapshot | None, VariantSnapshot]]:
        """Insert or update a batch of variant snapshots inside a single SQLite transaction."""
        if not snapshots:
            return []

        now = datetime.now(timezone.utc).isoformat()
        results: list[tuple[VariantSnapshot | None, VariantSnapshot]] = []
        manual_msrp_map = self.get_manual_msrps()

        with self._connect() as conn:
            existing_rows = conn.execute("SELECT * FROM products_variants").fetchall()
            existing_map: dict[str, VariantSnapshot] = {
                str(r["sku"]).upper(): self._row_to_variant(r) for r in existing_rows
            }
            hist_day_rows = conn.execute(
                "SELECT sku, substr(MAX(recorded_at), 1, 10) AS last_day FROM price_stock_history GROUP BY sku"
            ).fetchall()
            last_hist_day_map: dict[str, str] = {
                str(r["sku"]).upper(): str(r["last_day"] or "") for r in hist_day_rows
            }

            for snapshot in snapshots:
                clean_sku = snapshot.sku.strip().upper()
                snapshot.sku = clean_sku
                previous = existing_map.get(clean_sku)
                snapshot.updated_at = now

                if clean_sku in manual_msrp_map:
                    snapshot.true_msrp_cents = int(round(manual_msrp_map[clean_sku] * 100))
                    snapshot.msrp_source = "manual"

                msrp_updated_at: str | None = (
                    now if (snapshot.true_msrp_cents and snapshot.true_msrp_cents > 0) else None
                )
                if previous:
                    if previous.msrp_source == "manual" and previous.true_msrp_cents:
                        snapshot.true_msrp_cents = previous.true_msrp_cents
                        snapshot.msrp_source = "manual"
                        msrp_updated_at = None
                    elif not snapshot.true_msrp_cents and previous.true_msrp_cents:
                        snapshot.true_msrp_cents = previous.true_msrp_cents
                        snapshot.msrp_source = previous.msrp_source
                        msrp_updated_at = None
                    elif (
                        snapshot.true_msrp_cents == previous.true_msrp_cents
                        and snapshot.msrp_source == previous.msrp_source
                    ):
                        msrp_updated_at = None

                    if not snapshot.new_price_checked_at:
                        # Not read this time. How old the last reading is says whether it still counts.
                        snapshot.new_retail_cents = (
                            previous.new_retail_cents or snapshot.new_retail_cents
                        )
                        snapshot.new_availability = previous.new_availability
                        snapshot.new_price_checked_at = previous.new_price_checked_at

                    lows = [
                        c
                        for c in [previous.lowest_seen_cents, snapshot.refurb_sale_cents]
                        if c and c > 0
                    ]
                    highs = [
                        c
                        for c in [previous.highest_seen_cents, snapshot.refurb_sale_cents]
                        if c and c > 0
                    ]
                    snapshot.lowest_seen_cents = (
                        min(lows) if lows else snapshot.refurb_sale_cents
                    )
                    snapshot.highest_seen_cents = (
                        max(highs) if highs else snapshot.refurb_sale_cents
                    )
                    if snapshot.is_on_stock:
                        snapshot.last_in_stock_at = now
                    else:
                        snapshot.last_in_stock_at = previous.last_in_stock_at
                else:
                    snapshot.lowest_seen_cents = snapshot.refurb_sale_cents
                    snapshot.highest_seen_cents = snapshot.refurb_sale_cents
                    snapshot.last_in_stock_at = now if snapshot.is_on_stock else None

                conn.execute(
                    """
                    INSERT INTO products_variants (
                        sku, new_sku, product_key, new_product_key, name, variant_label,
                        slug, new_slug, category, product_type_key, product_url, image_url,
                        refurb_reg_cents, refurb_sale_cents, new_retail_cents, new_availability,
                        new_price_checked_at, true_msrp_cents,
                        msrp_source, msrp_updated_at, promo_message, is_on_stock,
                        available_quantity, add_to_cart_status, lowest_seen_cents,
                        highest_seen_cents, last_in_stock_at, updated_at
                    ) VALUES (
                        ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
                    )
                    ON CONFLICT(sku) DO UPDATE SET
                        new_sku = excluded.new_sku,
                        product_key = excluded.product_key,
                        new_product_key = excluded.new_product_key,
                        name = excluded.name,
                        variant_label = excluded.variant_label,
                        slug = excluded.slug,
                        new_slug = excluded.new_slug,
                        category = excluded.category,
                        product_type_key = excluded.product_type_key,
                        product_url = excluded.product_url,
                        image_url = CASE WHEN excluded.image_url != '' THEN excluded.image_url ELSE products_variants.image_url END,
                        refurb_reg_cents = excluded.refurb_reg_cents,
                        refurb_sale_cents = excluded.refurb_sale_cents,
                        new_retail_cents = COALESCE(excluded.new_retail_cents, products_variants.new_retail_cents),
                        new_availability = excluded.new_availability,
                        new_price_checked_at = excluded.new_price_checked_at,
                        true_msrp_cents = COALESCE(excluded.true_msrp_cents, products_variants.true_msrp_cents),
                        msrp_source = excluded.msrp_source,
                        msrp_updated_at = COALESCE(excluded.msrp_updated_at, products_variants.msrp_updated_at),
                        promo_message = excluded.promo_message,
                        is_on_stock = excluded.is_on_stock,
                        available_quantity = excluded.available_quantity,
                        add_to_cart_status = excluded.add_to_cart_status,
                        lowest_seen_cents = excluded.lowest_seen_cents,
                        highest_seen_cents = excluded.highest_seen_cents,
                        last_in_stock_at = excluded.last_in_stock_at,
                        updated_at = excluded.updated_at
                    """,
                    (
                        snapshot.sku,
                        snapshot.new_sku,
                        snapshot.product_key,
                        snapshot.new_product_key,
                        snapshot.name,
                        snapshot.variant_label,
                        snapshot.slug,
                        snapshot.new_slug,
                        snapshot.category,
                        snapshot.product_type_key,
                        snapshot.product_url,
                        snapshot.image_url,
                        snapshot.refurb_reg_cents,
                        snapshot.refurb_sale_cents,
                        snapshot.new_retail_cents,
                        snapshot.new_availability,
                        snapshot.new_price_checked_at,
                        snapshot.true_msrp_cents,
                        snapshot.msrp_source,
                        msrp_updated_at,
                        snapshot.promo_message,
                        1 if snapshot.is_on_stock else 0,
                        snapshot.available_quantity,
                        snapshot.add_to_cart_status,
                        snapshot.lowest_seen_cents,
                        snapshot.highest_seen_cents,
                        snapshot.last_in_stock_at,
                        snapshot.updated_at,
                    ),
                )

                last_hist_day = last_hist_day_map.get(clean_sku, "")
                should_record = (
                    previous is None
                    or last_hist_day != now[:10]
                    or previous.refurb_sale_cents != snapshot.refurb_sale_cents
                    or previous.refurb_reg_cents != snapshot.refurb_reg_cents
                    or previous.is_on_stock != snapshot.is_on_stock
                    or previous.available_quantity != snapshot.available_quantity
                )
                if should_record:
                    conn.execute(
                        """
                        INSERT INTO price_stock_history
                        (sku, refurb_sale_cents, refurb_reg_cents, true_msrp_cents, is_on_stock, available_quantity, recorded_at)
                        VALUES (?, ?, ?, ?, ?, ?, ?)
                        """,
                        (
                            snapshot.sku,
                            snapshot.refurb_sale_cents,
                            snapshot.refurb_reg_cents,
                            snapshot.true_msrp_cents,
                            1 if snapshot.is_on_stock else 0,
                            snapshot.available_quantity,
                            now,
                        ),
                    )
                    last_hist_day_map[clean_sku] = now[:10]

                existing_map[clean_sku] = snapshot
                results.append((previous, snapshot))

        self._invalidate_cache()
        return results

    def mark_missing_catalog_items_out_of_stock(self, seen_skus: set[str]) -> None:
        """Mark previously in-stock SKUs that disappeared from the catalog as out of stock."""
        if not seen_skus:
            return
        now = datetime.now(timezone.utc).isoformat()
        mutated = False
        with self._connect() as conn:
            rows = conn.execute(
                "SELECT sku, refurb_sale_cents, refurb_reg_cents, true_msrp_cents FROM products_variants WHERE is_on_stock = 1"
            ).fetchall()
            for r in rows:
                sku = r["sku"]
                if sku not in seen_skus:
                    mutated = True
                    conn.execute(
                        """
                        UPDATE products_variants
                        SET is_on_stock = 0, available_quantity = 0, add_to_cart_status = 'OUT_OF_STOCK', updated_at = ?
                        WHERE sku = ?
                        """,
                        (now, sku),
                    )
                    conn.execute(
                        """
                        INSERT INTO price_stock_history
                        (sku, refurb_sale_cents, refurb_reg_cents, true_msrp_cents, is_on_stock, available_quantity, recorded_at)
                        VALUES (?, ?, ?, ?, 0, 0, ?)
                        """,
                        (
                            sku,
                            r["refurb_sale_cents"],
                            r["refurb_reg_cents"],
                            r["true_msrp_cents"],
                            now,
                        ),
                    )
        if mutated:
            self._invalidate_cache()

    def get_history(self, sku: str, limit: int = 200) -> list[dict[str, object]]:
        clean_sku = sku.strip().upper()
        with self._connect() as conn:
            rows = conn.execute(
                """
                SELECT refurb_sale_cents, refurb_reg_cents, true_msrp_cents, is_on_stock, available_quantity, recorded_at
                FROM price_stock_history
                WHERE sku = ?
                ORDER BY recorded_at DESC
                LIMIT ?
                """,
                (clean_sku, limit),
            ).fetchall()
            points = [
                {
                    "effective_price_dollars": round(r["refurb_sale_cents"] / 100.0, 2),
                    "refurb_reg_dollars": round(r["refurb_reg_cents"] / 100.0, 2),
                    "msrp_dollars": round(r["true_msrp_cents"] / 100.0, 2)
                    if r["true_msrp_cents"]
                    else None,
                    "is_on_stock": bool(r["is_on_stock"]),
                    "available_quantity": r["available_quantity"],
                    "recorded_at": r["recorded_at"],
                }
                for r in reversed(rows)
            ]
            return points

    def get_daily_history(self, sku: str, limit_days: int = 90) -> list[dict[str, object]]:
        """Aggregate price_stock_history into a day-by-day rollup with stock velocity metrics."""
        clean_sku = sku.strip().upper()
        with self._connect() as conn:
            rows = conn.execute(
                """
                SELECT refurb_sale_cents, refurb_reg_cents, true_msrp_cents,
                       is_on_stock, available_quantity, recorded_at
                FROM price_stock_history
                WHERE sku = ?
                ORDER BY recorded_at ASC
                """,
                (clean_sku,),
            ).fetchall()

        if not rows:
            return []

        daily_buckets: dict[str, list[sqlite3.Row]] = {}
        for r in rows:
            day_key = str(r["recorded_at"])[:10]
            daily_buckets.setdefault(day_key, []).append(r)

        rollups: list[dict[str, object]] = []
        prev_close_qty: int | None = None

        for day_key in sorted(daily_buckets.keys()):
            day_rows = daily_buckets[day_key]
            sale_prices = [round(r["refurb_sale_cents"] / 100.0, 2) for r in day_rows]
            reg_prices = [round(r["refurb_reg_cents"] / 100.0, 2) for r in day_rows]
            msrps = [
                round(r["true_msrp_cents"] / 100.0, 2)
                for r in day_rows
                if r["true_msrp_cents"]
            ]
            qtys = [int(r["available_quantity"] or 0) for r in day_rows]

            open_qty = prev_close_qty if prev_close_qty is not None else qtys[0]
            close_qty = qtys[-1]
            high_qty = max(qtys)
            low_qty = min(qtys)

            units_sold = 0
            units_restocked = 0
            seq = ([prev_close_qty] + qtys) if prev_close_qty is not None else qtys
            for i in range(1, len(seq)):
                delta = seq[i] - seq[i - 1]
                if delta < 0:
                    units_sold += abs(delta)
                elif delta > 0:
                    units_restocked += delta

            net_change = close_qty - open_qty
            prev_close_qty = close_qty

            last_row = day_rows[-1]
            rollups.append(
                {
                    "date": day_key,
                    "effective_price_dollars": sale_prices[-1],
                    "low_price_dollars": min(sale_prices),
                    "high_price_dollars": max(sale_prices),
                    "refurb_reg_dollars": reg_prices[-1],
                    "msrp_dollars": msrps[-1] if msrps else None,
                    "is_on_stock": bool(last_row["is_on_stock"]),
                    "open_quantity": open_qty,
                    "close_quantity": close_qty,
                    "available_quantity": close_qty,
                    "high_quantity": high_qty,
                    "low_quantity": low_qty,
                    "net_quantity_change": net_change,
                    "units_sold_est": units_sold,
                    "units_restocked": units_restocked,
                    "snapshots_count": len(day_rows),
                    "recorded_at": last_row["recorded_at"],
                }
            )

        return rollups[-limit_days:]

    def get_velocity_map(self, variants: list[VariantSnapshot] | None = None) -> dict[str, dict[str, object]]:
        """Compute 24h/7d unit velocity, burn rate, and sellout predictions for all tracked SKUs."""
        is_full_query = variants is None
        if variants is None:
            variants = self.get_all_variants()
        elif (
            self._cached_variants is not None
            and len(variants) == len(self._cached_variants)
        ):
            is_full_query = True

        if is_full_query and self._cached_velocity_map is not None:
            return self._cached_velocity_map

        variants_by_sku = {v.sku.upper(): v for v in variants}
        if not variants_by_sku:
            return {}

        now_dt = datetime.now(timezone.utc)
        cutoff_8d = (now_dt - timedelta(days=8)).isoformat()
        cutoff_7d = (now_dt - timedelta(days=7)).isoformat()
        cutoff_24h = (now_dt - timedelta(hours=24)).isoformat()

        with self._connect() as conn:
            rows = conn.execute(
                """
                SELECT sku, available_quantity, is_on_stock, recorded_at
                FROM price_stock_history
                WHERE recorded_at >= ?
                ORDER BY sku ASC, recorded_at ASC
                """,
                (cutoff_8d,),
            ).fetchall()

        rows_by_sku: dict[str, list[sqlite3.Row]] = {}
        for r in rows:
            sku_key = str(r["sku"]).upper()
            rows_by_sku.setdefault(sku_key, []).append(r)

        result: dict[str, dict[str, object]] = {}
        for sku_key, v in variants_by_sku.items():
            sku_rows = rows_by_sku.get(sku_key, [])
            current_qty = int(v.available_quantity or 0) if v.is_on_stock else 0

            sold_24h = 0
            restocked_24h = 0
            sold_7d = 0
            first_24h_ts: str | None = None
            first_7d_ts: str | None = None
            start_qty_24h: int = current_qty

            for idx, r in enumerate(sku_rows):
                rec_at = str(r["recorded_at"])
                qty = int(r["available_quantity"] or 0)
                if rec_at >= cutoff_7d and first_7d_ts is None:
                    first_7d_ts = cutoff_7d if idx > 0 else rec_at
                if rec_at >= cutoff_24h and first_24h_ts is None:
                    if idx > 0:
                        first_24h_ts = cutoff_24h
                        start_qty_24h = int(sku_rows[idx - 1]["available_quantity"] or 0)
                    else:
                        first_24h_ts = rec_at
                        start_qty_24h = qty

                if idx > 0:
                    prev_qty = int(sku_rows[idx - 1]["available_quantity"] or 0)
                    delta = qty - prev_qty
                    if delta < 0:
                        if rec_at >= cutoff_7d:
                            sold_7d += abs(delta)
                        if rec_at >= cutoff_24h:
                            sold_24h += abs(delta)
                    elif delta > 0 and rec_at >= cutoff_24h:
                        restocked_24h += delta

            burn_rate_per_hour = 0.0
            if sold_24h > 0 and first_24h_ts:
                try:
                    start_dt = datetime.fromisoformat(first_24h_ts)
                    elapsed_h = max(1.0, min(24.0, (now_dt - start_dt).total_seconds() / 3600.0))
                    burn_rate_per_hour = sold_24h / elapsed_h
                except ValueError:
                    burn_rate_per_hour = sold_24h / 24.0
            elif sold_7d > 0 and first_7d_ts:
                try:
                    start_dt = datetime.fromisoformat(first_7d_ts)
                    elapsed_h = max(24.0, min(168.0, (now_dt - start_dt).total_seconds() / 3600.0))
                    burn_rate_per_hour = sold_7d / elapsed_h
                except ValueError:
                    burn_rate_per_hour = sold_7d / 168.0

            burn_rate_per_day = round(burn_rate_per_hour * 24.0, 1)
            est_hours_left: float | None = None
            if v.is_on_stock and current_qty > 0 and burn_rate_per_hour > 0:
                est_hours_left = round(current_qty / burn_rate_per_hour, 1)

            sellout_today_likely = bool(
                v.is_on_stock
                and current_qty > 0
                and est_hours_left is not None
                and est_hours_left <= 24.0
            )

            if not v.is_on_stock or current_qty <= 0:
                sellout_risk = "out_of_stock"
                sellout_forecast = "Out of Stock"
            elif est_hours_left is not None:
                if est_hours_left < 1.0:
                    sellout_risk = "critical"
                    sellout_forecast = "⚡ Sells out in < 1h"
                elif est_hours_left <= 6.0:
                    sellout_risk = "critical"
                    sellout_forecast = f"⚡ Sells out in ~{est_hours_left:.1f}h"
                elif est_hours_left <= 24.0:
                    sellout_risk = "high"
                    sellout_forecast = f"🔥 Sells out today (~{round(est_hours_left)}h left)"
                elif est_hours_left <= 72.0:
                    sellout_risk = "moderate"
                    sellout_forecast = f"⏳ ~{est_hours_left / 24.0:.1f}d supply left"
                else:
                    sellout_risk = "low"
                    sellout_forecast = f"~{round(est_hours_left / 24.0)}d supply"
            elif current_qty <= 3:
                sellout_risk = "low_stock"
                sellout_forecast = f"⚠️ Low stock ({current_qty} left)"
            else:
                sellout_risk = "low"
                sellout_forecast = "Stable stock"

            result[sku_key] = {
                "units_sold_24h": sold_24h,
                "units_restocked_24h": restocked_24h,
                "units_sold_7d": sold_7d,
                "net_change_24h": current_qty - start_qty_24h,
                "burn_rate_per_hour": round(burn_rate_per_hour, 2),
                "burn_rate_per_day": burn_rate_per_day,
                "estimated_hours_left": est_hours_left,
                "sellout_today_likely": sellout_today_likely,
                "sellout_risk": sellout_risk,
                "sellout_forecast": sellout_forecast,
            }

        if is_full_query:
            self._cached_velocity_map = result
        return result

    # --- Watchlist CRUD ---
    def get_watchlist(self) -> list[WatchlistEntry]:
        with self._connect() as conn:
            rows = conn.execute(
                "SELECT * FROM watchlist ORDER BY created_at DESC"
            ).fetchall()
            return [
                WatchlistEntry(
                    id=r["id"],
                    sku=r["sku"],
                    slug=r["slug"],
                    product_key=r["product_key"],
                    label=r["label"],
                    max_price_dollars=r["max_price_dollars"],
                    min_discount_pct_msrp=r["min_discount_pct_msrp"],
                    notify_on_restock=bool(r["notify_on_restock"]),
                    notify_on_price_drop=bool(
                        r["notify_on_price_drop"] if "notify_on_price_drop" in r.keys() else 1
                    ),
                    auto_open_browser=bool(r["auto_open_browser"]),
                    enabled=bool(r["enabled"]),
                    created_at=r["created_at"],
                )
                for r in rows
            ]

    def upsert_watchlist(self, entry: WatchlistEntry) -> WatchlistEntry:
        now = datetime.now(timezone.utc).isoformat()
        with self._connect() as conn:
            conn.execute(
                """
                INSERT INTO watchlist
                (sku, slug, product_key, label, max_price_dollars, min_discount_pct_msrp, notify_on_restock, notify_on_price_drop, auto_open_browser, enabled, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(sku) DO UPDATE SET
                    slug = excluded.slug,
                    product_key = excluded.product_key,
                    label = excluded.label,
                    max_price_dollars = excluded.max_price_dollars,
                    min_discount_pct_msrp = excluded.min_discount_pct_msrp,
                    notify_on_restock = excluded.notify_on_restock,
                    notify_on_price_drop = excluded.notify_on_price_drop,
                    auto_open_browser = excluded.auto_open_browser,
                    enabled = excluded.enabled
                """,
                (
                    entry.sku.strip().upper(),
                    entry.slug.strip(),
                    entry.product_key.strip().upper(),
                    entry.label.strip(),
                    entry.max_price_dollars,
                    entry.min_discount_pct_msrp,
                    1 if entry.notify_on_restock else 0,
                    1 if entry.notify_on_price_drop else 0,
                    1 if entry.auto_open_browser else 0,
                    1 if entry.enabled else 0,
                    entry.created_at or now,
                ),
            )
            row = conn.execute(
                "SELECT * FROM watchlist WHERE sku = ?", (entry.sku.strip().upper(),)
            ).fetchone()
            return WatchlistEntry(
                id=row["id"],
                sku=row["sku"],
                slug=row["slug"],
                product_key=row["product_key"],
                label=row["label"],
                max_price_dollars=row["max_price_dollars"],
                min_discount_pct_msrp=row["min_discount_pct_msrp"],
                notify_on_restock=bool(row["notify_on_restock"]),
                notify_on_price_drop=bool(
                    row["notify_on_price_drop"] if "notify_on_price_drop" in row.keys() else 1
                ),
                auto_open_browser=bool(row["auto_open_browser"]),
                enabled=bool(row["enabled"]),
                created_at=row["created_at"],
            )

    def delete_watchlist(self, sku: str) -> bool:
        with self._connect() as conn:
            cur = conn.execute("DELETE FROM watchlist WHERE sku = ?", (sku.strip().upper(),))
            return cur.rowcount > 0

    # --- Backup & Restore ---
    # --- Watch rules ---
    def get_watch_rules(self) -> list[WatchRule]:
        with self._connect() as conn:
            rows = conn.execute("SELECT id, rule FROM watch_rules ORDER BY id").fetchall()
        return [WatchRule(**{**json.loads(r["rule"]), "id": r["id"]}) for r in rows]

    def save_watch_rule(self, rule: WatchRule) -> WatchRule | None:
        """Add a rule, or change the one with the same id. None if there's no such rule."""
        text = rule.model_dump_json(exclude={"id", "title"})
        with self._connect() as conn:
            if rule.id is None:
                cur = conn.execute("INSERT INTO watch_rules (rule) VALUES (?)", (text,))
                return rule.model_copy(update={"id": cur.lastrowid})
            cur = conn.execute("UPDATE watch_rules SET rule = ? WHERE id = ?", (text, rule.id))
            return rule if cur.rowcount else None

    def delete_watch_rule(self, rule_id: int) -> bool:
        with self._connect() as conn:
            return conn.execute("DELETE FROM watch_rules WHERE id = ?", (rule_id,)).rowcount > 0

    # --- Snoozes ---
    def snooze(self, sku: str, until: datetime) -> None:
        with self._connect() as conn:
            conn.execute(
                "INSERT OR REPLACE INTO snoozes (sku, until) VALUES (?, ?)",
                (sku.strip().upper(), until.isoformat()),
            )

    def end_snooze(self, sku: str) -> bool:
        with self._connect() as conn:
            return (
                conn.execute("DELETE FROM snoozes WHERE sku = ?", (sku.strip().upper(),)).rowcount > 0
            )

    def get_snoozes(self) -> dict[str, str]:
        """Each snoozed SKU and when its snooze ends."""
        now = datetime.now(timezone.utc).isoformat()
        with self._connect() as conn:
            rows = conn.execute(
                "SELECT sku, until FROM snoozes WHERE until > ? ORDER BY until", (now,)
            ).fetchall()
        return {r["sku"]: r["until"] for r in rows}

    # --- Restocks ---
    def record_check(self, now: datetime, longest_gap: timedelta) -> bool:
        """Note that a check just finished. Returns whether there had been one before.

        After a longer break than `longest_gap`, remember it: what changed then did so unseen.
        """
        with self._connect() as conn:
            row = conn.execute("SELECT value FROM settings WHERE key = 'last_check_at'").fetchone()
            if row and now - datetime.fromisoformat(row["value"]) > longest_gap:
                conn.execute(
                    "INSERT INTO check_gaps (started_at, ended_at) VALUES (?, ?)",
                    (row["value"], now.isoformat()),
                )
            conn.execute(
                "INSERT OR REPLACE INTO settings (key, value) VALUES ('last_check_at', ?)",
                (now.isoformat(),),
            )
        return row is not None

    def has_checked_before(self) -> bool:
        with self._connect() as conn:
            return (
                conn.execute("SELECT 1 FROM settings WHERE key = 'last_check_at'").fetchone()
                is not None
            )

    def get_restocks(self, sku: str | None = None, days: int = 90) -> list[Restock]:
        """Each time an item came back in stock lately, newest first."""
        cutoff = (datetime.now(timezone.utc) - timedelta(days=days)).isoformat()
        with self._connect() as conn:
            rows = conn.execute(
                """
                SELECT h.sku, p.name, h.recorded_at, h.is_on_stock
                FROM price_stock_history h JOIN products_variants p ON p.sku = h.sku
                WHERE (? IS NULL OR h.sku = ?) AND (
                    h.recorded_at >= ?
                    -- The state each item was in when the period began.
                    OR h.id IN (
                        SELECT MAX(id) FROM price_stock_history WHERE recorded_at < ? GROUP BY sku
                    )
                )
                ORDER BY h.sku, h.recorded_at, h.id
                """,
                (sku, sku, cutoff, cutoff),
            ).fetchall()
            gaps = conn.execute(
                "SELECT started_at, ended_at FROM check_gaps WHERE ended_at >= ?", (cutoff,)
            ).fetchall()

        def was_seen(at: str) -> bool:
            return not any(g["started_at"] < at <= g["ended_at"] for g in gaps)

        restocks: list[Restock] = []
        current: Restock | None = None
        before: sqlite3.Row | None = None
        for row in rows:
            if before is None or before["sku"] != row["sku"]:
                current = None
            elif row["is_on_stock"] and not before["is_on_stock"]:
                at = row["recorded_at"]
                current = Restock(sku=row["sku"], name=row["name"], at=at, time_is_known=was_seen(at))
                restocks.append(current)
            elif current and not row["is_on_stock"]:
                current.sold_out_at = row["recorded_at"]
                if current.time_is_known and was_seen(row["recorded_at"]):
                    lasted = datetime.fromisoformat(row["recorded_at"]) - datetime.fromisoformat(
                        current.at
                    )
                    current.hours_in_stock = round(lasted.total_seconds() / 3600, 2)
                current = None
            before = row
        return sorted(restocks, key=lambda r: r.at, reverse=True)

    def export_backup(self) -> dict[str, object]:
        """Export portable JSON backup of settings, watchlist rules, and manual MSRP overrides."""
        return {
            "version": "1.0.0",
            "exported_at": datetime.now(timezone.utc).isoformat(),
            "settings": self.get_settings().model_dump(),
            "watchlist": [w.model_dump() for w in self.get_watchlist()],
            "watch_rules": [r.model_dump(exclude={"id", "title"}) for r in self.get_watch_rules()],
            "manual_msrps": self.get_manual_msrps(),
        }

    def import_backup(self, payload: dict[str, object]) -> dict[str, int]:
        """Restore settings, watchlist rules, and manual MSRP overrides from a backup dictionary."""
        settings_restored = 0
        watchlist_restored = 0
        rules_restored = 0
        manual_msrps_restored = 0

        raw_settings = payload.get("settings")
        if isinstance(raw_settings, dict):
            self.save_settings(TrackerSettings(**raw_settings))
            settings_restored = 1

        raw_watchlist = payload.get("watchlist")
        if isinstance(raw_watchlist, list):
            for item in raw_watchlist:
                if isinstance(item, dict) and item.get("sku") and item.get("slug"):
                    entry = WatchlistEntry(
                        sku=str(item["sku"]),
                        slug=str(item["slug"]),
                        product_key=str(item.get("product_key") or item["sku"]),
                        label=str(item.get("label") or item["sku"]),
                        max_price_dollars=item.get("max_price_dollars"),
                        min_discount_pct_msrp=item.get("min_discount_pct_msrp", 50.0),
                        notify_on_restock=bool(item.get("notify_on_restock", True)),
                        notify_on_price_drop=bool(item.get("notify_on_price_drop", True)),
                        auto_open_browser=bool(item.get("auto_open_browser", False)),
                        enabled=bool(item.get("enabled", True)),
                    )
                    self.upsert_watchlist(entry)
                    watchlist_restored += 1

        raw_rules = payload.get("watch_rules")
        if isinstance(raw_rules, list):
            there = [r.model_dump(exclude={"id", "created_at"}) for r in self.get_watch_rules()]
            for item in raw_rules:
                try:
                    rule = WatchRule.model_validate(item)
                except ValidationError:
                    continue
                rule.id = None
                # Restoring the same backup twice must not double the rules.
                if rule.model_dump(exclude={"id", "created_at"}) not in there:
                    self.save_watch_rule(rule)
                rules_restored += 1

        raw_msrps = payload.get("manual_msrps")
        if isinstance(raw_msrps, dict):
            for sku, dollars in raw_msrps.items():
                if isinstance(dollars, (int, float)) and float(dollars) > 0:
                    self.set_manual_msrp(str(sku), float(dollars))
                    manual_msrps_restored += 1

        self._invalidate_cache()
        return {
            "settings_restored": settings_restored,
            "watchlist_restored": watchlist_restored,
            "rules_restored": rules_restored,
            "manual_msrps_restored": manual_msrps_restored,
        }

    # --- Alerts Log & Cooldown ---
    def already_alerted(
        self,
        sku: str,
        event_type: str,
        effective_price_dollars: float,
        cooldown_minutes: int,
        include_unheard: bool = False,
    ) -> bool:
        """True if this alert is recent, or is old but the item has neither sold out nor changed price since.

        One that never got anywhere doesn't count, unless `include_unheard`.
        """
        clean_sku = sku.strip().upper()
        cutoff = (datetime.now(timezone.utc) - timedelta(minutes=cooldown_minutes)).isoformat()
        with self._connect() as conn:
            last = conn.execute(
                """
                SELECT MAX(triggered_at) AS at FROM alerts_log
                WHERE sku = ? AND event_type = ? AND ABS(effective_price_dollars - ?) < 0.05
                    AND (heard = 1 OR ?)
                """,
                (clean_sku, event_type, effective_price_dollars, include_unheard),
            ).fetchone()["at"]
            if last is None:
                return False
            if last >= cutoff:
                return True
            change = conn.execute(
                """
                SELECT 1 FROM price_stock_history
                WHERE sku = ? AND recorded_at > ? AND (is_on_stock = 0 OR refurb_sale_cents != ?)
                LIMIT 1
                """,
                (clean_sku, last, round(effective_price_dollars * 100)),
            ).fetchone()
            return change is None

    def log_alert(self, alert: AlertEvent, heard: bool = True) -> AlertEvent:
        """Add an alert to the list, and queue it for each channel in `channels_waiting`."""
        with self._connect() as conn:
            cur = conn.execute(
                """
                INSERT INTO alerts_log (
                    event_type, sku, name, title, message, product_url, image_url,
                    effective_price_dollars, msrp_dollars, discount_pct_vs_msrp,
                    available_quantity, previous_price_dollars, channels_sent, heard, triggered_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    alert.event_type,
                    alert.sku,
                    alert.name,
                    alert.title,
                    alert.message,
                    alert.product_url,
                    alert.image_url,
                    alert.effective_price_dollars,
                    alert.msrp_dollars,
                    alert.discount_pct_vs_msrp,
                    alert.available_quantity,
                    alert.previous_price_dollars,
                    json.dumps(alert.channels_sent),
                    heard,
                    alert.triggered_at,
                ),
            )
            alert.id = cur.lastrowid
            conn.executemany(
                "INSERT INTO waiting_deliveries (alert_id, channel, next_try_at) VALUES (?, ?, ?)",
                [(alert.id, channel, alert.triggered_at) for channel in alert.channels_waiting],
            )
            return alert

    def get_recent_alerts(self, limit: int = 50) -> list[AlertEvent]:
        with self._connect() as conn:
            rows = conn.execute(
                """
                SELECT alerts_log.*, (
                    SELECT group_concat(channel) FROM waiting_deliveries WHERE alert_id = alerts_log.id
                ) AS channels_waiting
                FROM alerts_log ORDER BY triggered_at DESC LIMIT ?
                """,
                (limit,),
            ).fetchall()
            return [self._row_to_alert(r) for r in rows]

    @staticmethod
    def _row_to_alert(r: sqlite3.Row) -> AlertEvent:
        return AlertEvent(
            id=r["id"],
            event_type=r["event_type"],
            sku=r["sku"],
            name=r["name"],
            title=r["title"],
            message=r["message"],
            product_url=r["product_url"],
            image_url=r["image_url"] or "",
            effective_price_dollars=r["effective_price_dollars"],
            msrp_dollars=r["msrp_dollars"],
            discount_pct_vs_msrp=r["discount_pct_vs_msrp"],
            available_quantity=r["available_quantity"],
            previous_price_dollars=r["previous_price_dollars"],
            channels_sent=json.loads(r["channels_sent"] or "[]"),
            channels_waiting=sorted((r["channels_waiting"] or "").split(",")) if r["channels_waiting"] else [],
            triggered_at=r["triggered_at"],
        )

    # --- Deliveries ---
    def due_deliveries(self, now: datetime) -> list[tuple[AlertEvent, str, int]]:
        """Return each waiting (alert, channel, attempts so far) whose next try is due, oldest alert first."""
        with self._connect() as conn:
            rows = conn.execute(
                """
                SELECT alerts_log.*, w.channel AS channels_waiting, w.attempts
                FROM waiting_deliveries w JOIN alerts_log ON alerts_log.id = w.alert_id
                WHERE w.next_try_at <= ? ORDER BY alerts_log.id
                """,
                (now.isoformat(),),
            ).fetchall()
            return [(self._row_to_alert(r), r["channels_waiting"], r["attempts"]) for r in rows]

    def postpone_delivery(self, alert_id: int, channel: str, next_try_at: datetime) -> None:
        with self._connect() as conn:
            conn.execute(
                """
                UPDATE waiting_deliveries SET attempts = attempts + 1, next_try_at = ?
                WHERE alert_id = ? AND channel = ?
                """,
                (next_try_at.isoformat(), alert_id, channel),
            )

    def record_delivery(self, alert_id: int, channel: str) -> None:
        """Note that an alert reached a channel."""
        with self._connect() as conn:
            self._stop_waiting(conn, alert_id, channel)
            row = conn.execute(
                "SELECT channels_sent FROM alerts_log WHERE id = ?", (alert_id,)
            ).fetchone()
            conn.execute(
                "UPDATE alerts_log SET channels_sent = ? WHERE id = ?",
                (json.dumps([*json.loads(row["channels_sent"]), channel]), alert_id),
            )

    def drop_delivery(self, alert_id: int, channel: str) -> None:
        """Give up on a channel. An alert that got nowhere at all may be sent again when it's news."""
        with self._connect() as conn:
            self._stop_waiting(conn, alert_id, channel)
            conn.execute(
                """
                UPDATE alerts_log SET heard = 0 WHERE id = ? AND channels_sent = '[]'
                AND NOT EXISTS (SELECT 1 FROM waiting_deliveries WHERE alert_id = alerts_log.id)
                """,
                (alert_id,),
            )

    def record_failed_popup(self, alert_id: int) -> None:
        """Stop trying to show a popup. It still counts as told, or it would start over forever."""
        with self._connect() as conn:
            self._stop_waiting(conn, alert_id, "desktop")

    @staticmethod
    def _stop_waiting(conn: sqlite3.Connection, alert_id: int, channel: str) -> None:
        conn.execute(
            "DELETE FROM waiting_deliveries WHERE alert_id = ? AND channel = ?", (alert_id, channel)
        )

    def latest_alert_price(self, sku: str) -> float | None:
        """The price in the newest alert about an item."""
        with self._connect() as conn:
            row = conn.execute(
                """
                SELECT effective_price_dollars AS price FROM alerts_log
                WHERE sku = ? AND event_type != 'TEST_ALERT' ORDER BY id DESC LIMIT 1
                """,
                (sku.strip().upper(),),
            ).fetchone()
        return float(row["price"]) if row else None

    # --- Settings ---
    def get_settings(self) -> TrackerSettings:
        with self._connect() as conn:
            row = conn.execute(
                "SELECT value FROM settings WHERE key = 'tracker_settings'"
            ).fetchone()
            if not row:
                default_settings = TrackerSettings()
                self.save_settings(default_settings)
                return default_settings
            try:
                data = json.loads(row["value"])
                return TrackerSettings(**data)
            except Exception:
                return TrackerSettings()

    def save_settings(self, settings: TrackerSettings) -> TrackerSettings:
        with self._connect() as conn:
            conn.execute(
                """
                INSERT INTO settings (key, value) VALUES ('tracker_settings', ?)
                ON CONFLICT(key) DO UPDATE SET value = excluded.value
                """,
                (settings.model_dump_json(),),
            )
        return settings

    @staticmethod
    def _row_to_variant(row: sqlite3.Row) -> VariantSnapshot:
        return VariantSnapshot(
            sku=row["sku"],
            new_sku=row["new_sku"],
            product_key=row["product_key"],
            new_product_key=row["new_product_key"],
            name=row["name"],
            variant_label=row["variant_label"] or "",
            slug=row["slug"],
            new_slug=row["new_slug"],
            category=row["category"] or "Refurbished",
            product_type_key=row["product_type_key"] or "",
            product_url=row["product_url"],
            image_url=row["image_url"] or "",
            refurb_reg_cents=row["refurb_reg_cents"],
            refurb_sale_cents=row["refurb_sale_cents"],
            new_retail_cents=row["new_retail_cents"],
            new_availability=row["new_availability"],
            new_price_checked_at=row["new_price_checked_at"],
            true_msrp_cents=row["true_msrp_cents"],
            msrp_source=row["msrp_source"] or "unknown",
            promo_message=row["promo_message"] or "",
            is_on_stock=bool(row["is_on_stock"]),
            available_quantity=row["available_quantity"] or 0,
            add_to_cart_status=row["add_to_cart_status"] or "OUT_OF_STOCK",
            lowest_seen_cents=row["lowest_seen_cents"],
            highest_seen_cents=row["highest_seen_cents"],
            last_in_stock_at=row["last_in_stock_at"],
            updated_at=row["updated_at"],
        )

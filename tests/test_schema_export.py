"""The dashboard's generated files must match the Python models they come from."""

from __future__ import annotations

import importlib.util
from pathlib import Path
from types import ModuleType

import pytest

from nikon_tracker.models import MOUNT_SYSTEMS, classify_nikon_mount, load_refurbished_catalog

SCRIPT = Path(__file__).resolve().parent.parent / "scripts" / "export_schema.py"


@pytest.fixture(scope="module")
def export_schema() -> ModuleType:
    spec = importlib.util.spec_from_file_location("export_schema", SCRIPT)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


@pytest.mark.parametrize("name", ["schema.json", "constants.json"])
def test_generated_file_is_current(export_schema: ModuleType, name: str) -> None:
    committed = (export_schema.GENERATED_DIR / name).read_text(encoding="utf-8")
    assert committed == export_schema.render_files()[name], (
        f"{name} is out of date: run scripts/export_schema.py, then npm run types in frontend/"
    )


def test_schema_marks_computed_and_defaulted_fields_as_present(export_schema: ModuleType) -> None:
    variant = export_schema.build_schema()["$defs"]["VariantSnapshot"]
    assert {"discount_pct_vs_msrp", "is_all_time_low", "promo_message"} <= set(variant["required"])


def test_every_catalog_item_has_a_mount_the_dashboard_offers() -> None:
    used = {
        classify_nikon_mount("", str(item["slug"]), str(item["label"]))
        for item in load_refurbished_catalog()
    }
    assert used == set(MOUNT_SYSTEMS)

"""Export the API models and shared constants that the dashboard's TypeScript is generated from.

Run this after changing a model in ``nikon_tracker.models``, then ``npm run types`` in ``frontend/``.
``tests/test_schema_export.py`` fails when the committed files are out of date.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from pydantic import BaseModel
from pydantic.json_schema import GenerateJsonSchema, models_json_schema

from nikon_tracker.models import (
    CATALOG_CATEGORIES,
    MOUNT_SYSTEMS,
    AlertEvent,
    Restock,
    TrackerSettings,
    VariantSnapshot,
    WatchlistEntry,
    WatchRule,
)

GENERATED_DIR = Path(__file__).resolve().parent.parent / "frontend" / "src" / "api" / "generated"


class _ResponseSchema(GenerateJsonSchema):
    """Mark every field as present: ``model_dump()`` always writes fields that have a default."""

    def field_is_required(self, field: Any, total: bool) -> bool:
        return True


def build_schema() -> dict[str, Any]:
    """Return one JSON schema that holds every model the API responds with."""
    models: list[type[BaseModel]] = [
        VariantSnapshot,
        WatchlistEntry,
        WatchRule,
        Restock,
        AlertEvent,
        TrackerSettings,
    ]
    _, schema = models_json_schema(
        [(model, "serialization") for model in models],
        title="TrackerModels",
        schema_generator=_ResponseSchema,
    )
    return schema


def build_constants() -> dict[str, list[str]]:
    """Return the category and mount names the dashboard's filters offer."""
    return {"categories": CATALOG_CATEGORIES, "mounts": MOUNT_SYSTEMS}


def render_files() -> dict[str, str]:
    """Return each generated file's name and content."""
    return {
        "schema.json": json.dumps(build_schema(), indent=2, ensure_ascii=False) + "\n",
        "constants.json": json.dumps(build_constants(), indent=2, ensure_ascii=False) + "\n",
    }


def main() -> None:
    GENERATED_DIR.mkdir(parents=True, exist_ok=True)
    for name, content in render_files().items():
        (GENERATED_DIR / name).write_text(content, encoding="utf-8", newline="\n")
        print(f"Wrote {GENERATED_DIR / name}")


if __name__ == "__main__":
    main()

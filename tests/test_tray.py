"""Render tray icons in memory without starting a desktop tray."""

from __future__ import annotations

from typing import Any

import pytest
from PIL import Image, ImageFont

from nikon_tracker.tray import create_nikon_tray_icon


def _check_icon(icon: Image.Image, size: int) -> None:
    assert icon.size == (size, size)
    assert icon.mode == "RGBA"
    for x in (0, size - 1):
        for y in (0, size - 1):
            assert icon.getpixel((x, y)) == (0, 0, 0, 0)
    assert icon.getpixel((size // 2, 6)) == (246, 211, 0, 255)
    # Look for the dark letter inside the background, away from the border.
    center = icon.crop((size // 4, size // 4, 3 * size // 4, 3 * size // 4))
    assert center.getchannel("R").getextrema()[0] < 100


@pytest.mark.parametrize("size", [32, 48, 64, 128])
def test_tray_icon(size: int) -> None:
    _check_icon(create_nikon_tray_icon(size), size)


def test_tray_icon_without_arial(monkeypatch: pytest.MonkeyPatch) -> None:
    truetype = ImageFont.truetype

    def without_arial(font: Any, *args: Any, **kwargs: Any) -> ImageFont.FreeTypeFont:
        if font == "arialbd.ttf":
            raise OSError("Arial unavailable")
        # Pillow may load its own default font from an in-memory stream.
        return truetype(font, *args, **kwargs)

    monkeypatch.setattr(ImageFont, "truetype", without_arial)
    _check_icon(create_nikon_tray_icon(), 64)

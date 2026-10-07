"""Shared helpers for the imaging pipeline tests: tiny images in temporary folders."""
from __future__ import annotations

from pathlib import Path

import numpy as np
import pytest
from PIL import Image


def noise_image(path: Path, seed: int, size: tuple[int, int] = (32, 32)) -> Path:
    """A PNG of random pixels; different seeds give images no hash confuses."""
    rng = np.random.default_rng(seed)
    arr = rng.integers(0, 256, size=(size[1], size[0], 3), dtype=np.uint8)
    path.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(arr).save(path, format="PNG")
    return path


def solid_image(path: Path, size: tuple[int, int] = (32, 32), value: int = 128) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    Image.new("RGB", size, (value, value, value)).save(path, format="PNG")
    return path


@pytest.fixture
def make_noise_tree():
    """Build <root>/<slug>/{positive,negative} with `per_class` distinct noise images each."""

    def build(root: Path, slug: str, per_class: int, seed_base: int) -> list[Path]:
        paths: list[Path] = []
        for c, cls in enumerate(("negative", "positive")):
            for i in range(per_class):
                paths.append(noise_image(root / slug / cls / f"{cls}_{i:03d}.png", seed_base + c * 1000 + i))
        return paths

    return build

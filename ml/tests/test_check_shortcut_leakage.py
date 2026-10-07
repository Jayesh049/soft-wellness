"""check_shortcut_leakage --gate: exit 1 on suspect (or a check that cannot run), 0 on ok or bytes-signal."""
from __future__ import annotations

import check_shortcut_leakage as shortcut
from conftest import noise_image, solid_image

SLUG = "demo"


def _gate(root):
    return shortcut.main(["--slug", SLUG, "--data-root", str(root), "--gate", "--json"])


def test_geometry_that_predicts_the_class_is_suspect_and_fails(tmp_path):
    for i in range(15):
        solid_image(tmp_path / SLUG / "positive" / f"p{i}.png", size=(64, 48))
        solid_image(tmp_path / SLUG / "negative" / f"n{i}.png", size=(32, 32))
    assert shortcut.check(SLUG, tmp_path, 600)["status"] == "suspect"
    assert _gate(tmp_path) == 1


def test_identical_files_are_ok_and_pass(tmp_path):
    for i in range(15):
        solid_image(tmp_path / SLUG / "positive" / f"p{i}.png")
        solid_image(tmp_path / SLUG / "negative" / f"n{i}.png")
    assert shortcut.check(SLUG, tmp_path, 600)["status"] == "ok"
    assert _gate(tmp_path) == 0


def test_bytes_only_signal_passes(tmp_path):
    # Same dimensions; only the compressed size differs (noise compresses badly).
    for i in range(15):
        noise_image(tmp_path / SLUG / "positive" / f"p{i}.png", seed=i)
        solid_image(tmp_path / SLUG / "negative" / f"n{i}.png")
    assert shortcut.check(SLUG, tmp_path, 600)["status"] == "bytes-signal"
    assert _gate(tmp_path) == 0


def test_too_few_images_fails_closed(tmp_path):
    for i in range(3):
        solid_image(tmp_path / SLUG / "positive" / f"p{i}.png")
        solid_image(tmp_path / SLUG / "negative" / f"n{i}.png")
    assert _gate(tmp_path) == 1


def test_download_caches_are_not_slugs(tmp_path):
    # data/imaging holds ".hf_cache" and "_zip_cache" next to the slugs. Counted as a slug,
    # a cache reads "insufficient data" and fails --gate for every run over all slugs.
    for i in range(15):
        solid_image(tmp_path / SLUG / "positive" / f"p{i}.png")
        solid_image(tmp_path / SLUG / "negative" / f"n{i}.png")
    solid_image(tmp_path / ".hf_cache" / "positive" / "x.png")
    solid_image(tmp_path / "_zip_cache" / "positive" / "x.png")
    assert shortcut.main(["--data-root", str(tmp_path), "--gate", "--json"]) == 0


def test_without_gate_the_exit_code_stays_zero(tmp_path):
    for i in range(15):
        solid_image(tmp_path / SLUG / "positive" / f"p{i}.png", size=(64, 48))
        solid_image(tmp_path / SLUG / "negative" / f"n{i}.png", size=(32, 32))
    assert shortcut.main(["--slug", SLUG, "--data-root", str(tmp_path), "--json"]) == 0

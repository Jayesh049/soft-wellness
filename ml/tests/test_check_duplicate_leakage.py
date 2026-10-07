"""check_duplicate_leakage: exact SHA-256 copies across the split, duplicates.json, --gate."""
from __future__ import annotations

import json
import shutil

import check_duplicate_leakage as dup
import pytest
from imaging_metrics import folder_manifest

SLUG = "demo"


def _run(train, test, *extra):
    return dup.main(["--slug", SLUG, "--train-root", str(train), "--test-root", str(test), *extra])


def _report(test):
    return json.loads((test / SLUG / "duplicates.json").read_text(encoding="utf-8"))


def test_clean_split_is_ok_and_passes_the_gate(tmp_path, make_noise_tree):
    train, test = tmp_path / "train", tmp_path / "test"
    make_noise_tree(train, SLUG, per_class=10, seed_base=1)
    make_noise_tree(test, SLUG, per_class=15, seed_base=50_000)

    assert _run(train, test, "--gate") == 0
    r = _report(test)
    assert r["verdict"] == "ok"
    assert r["exactCrossSplit"] == 0
    assert r["crossRate"] == 0.0 and r["baseRate"] == 0.0
    assert r["maxDistance"] == 5 and r["hashBits"] == 256
    assert r["testManifestSha256"] == folder_manifest(test, SLUG)[0]
    assert r["trainManifestSha256"] == folder_manifest(train, SLUG)[0]
    assert "checkedAt" in r and "method" in r


def test_one_byte_identical_copy_is_leaking_and_fails_the_gate(tmp_path, make_noise_tree):
    train, test = tmp_path / "train", tmp_path / "test"
    make_noise_tree(train, SLUG, per_class=10, seed_base=1)
    held = make_noise_tree(test, SLUG, per_class=15, seed_base=50_000)
    # One hold-out image also sits in the training tree under another name. 1 of 30 is
    # below the near-duplicate excess threshold, so only the exact rule can catch it.
    shutil.copyfile(held[0], train / SLUG / "negative" / "renamed_copy.png")

    assert _run(train, test, "--gate") == 1
    r = _report(test)
    assert r["exactCrossSplit"] == 1
    assert r["verdict"] == "leaking"
    assert r["excessRate"] < dup.LEAK_EXCESS_FRAC
    assert r["exactExamples"] == [{"holdout": "negative/negative_000.png", "train": "negative/renamed_copy.png"}]
    # Without --gate the check reports but does not fail the shell.
    assert _run(train, test) == 0


def test_missing_training_tree_is_not_run_and_writes_nothing(tmp_path, make_noise_tree):
    train, test = tmp_path / "train", tmp_path / "test"
    make_noise_tree(test, SLUG, per_class=5, seed_base=7)
    assert _run(train, test, "--gate") == 1
    assert not (test / SLUG / "duplicates.json").exists()
    assert dup.check(SLUG, train, test, 5)["verdict"] == "not-run"


def test_too_few_holdout_images_is_inconclusive(tmp_path, make_noise_tree):
    train, test = tmp_path / "train", tmp_path / "test"
    make_noise_tree(train, SLUG, per_class=5, seed_base=1)
    make_noise_tree(test, SLUG, per_class=1, seed_base=900)
    assert _run(train, test, "--gate") == 1
    assert _report(test)["verdict"] == "inconclusive"


def test_max_distance_is_checked_against_the_256_bit_hash(tmp_path):
    with pytest.raises(SystemExit):
        _run(tmp_path, tmp_path, "--max-distance", "257")

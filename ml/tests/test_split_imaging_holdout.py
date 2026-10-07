"""split_imaging_holdout: moves the requested fraction, never leaves a file on both sides."""
from __future__ import annotations

from split_imaging_holdout import split_slug

SLUG = "demo"


def _names(folder):
    return sorted(p.name for p in folder.iterdir() if p.is_file()) if folder.is_dir() else []


def _fill(root, per_class):
    for cls in ("positive", "negative"):
        d = root / SLUG / cls
        d.mkdir(parents=True, exist_ok=True)
        for i in range(per_class):
            (d / f"{cls}_{i:02d}.png").write_bytes(f"{cls}-{i}".encode())


def test_moves_the_requested_fraction_and_nothing_is_on_both_sides(tmp_path):
    src, dst = tmp_path / "train", tmp_path / "test"
    _fill(src, 20)
    counts = split_slug(SLUG, src, dst, 0.2)
    assert counts == {"positive": 4, "negative": 4}
    for cls in ("positive", "negative"):
        train, held = _names(src / SLUG / cls), _names(dst / SLUG / cls)
        assert len(train) == 16 and len(held) == 4
        assert not set(train) & set(held)
        assert sorted(train + held) == [f"{cls}_{i:02d}.png" for i in range(20)]
        # The last names by sort order are held out, so the split is deterministic.
        assert held == [f"{cls}_{i:02d}.png" for i in range(16, 20)]


def test_rerun_is_stable(tmp_path):
    src, dst = tmp_path / "train", tmp_path / "test"
    _fill(src, 20)
    split_slug(SLUG, src, dst, 0.2)
    before = (_names(src / SLUG / "positive"), _names(dst / SLUG / "positive"))
    split_slug(SLUG, src, dst, 0.2)
    assert (_names(src / SLUG / "positive"), _names(dst / SLUG / "positive")) == before


def test_a_held_out_name_put_back_in_training_is_removed_from_training(tmp_path):
    src, dst = tmp_path / "train", tmp_path / "test"
    _fill(src, 20)
    split_slug(SLUG, src, dst, 0.2)
    # A re-download restores a file that is already held out, and the fraction is lowered
    # so that name is no longer among the ones chosen this time.
    (src / SLUG / "positive" / "positive_16.png").write_bytes(b"positive-16")
    split_slug(SLUG, src, dst, 0.1)
    train, held = _names(src / SLUG / "positive"), _names(dst / SLUG / "positive")
    assert "positive_16.png" in held and "positive_16.png" not in train
    assert not set(train) & set(held)


def test_small_classes_are_not_split(tmp_path):
    src, dst = tmp_path / "train", tmp_path / "test"
    _fill(src, 5)
    assert split_slug(SLUG, src, dst, 0.2) == {"positive": 0, "negative": 0}
    assert len(_names(src / SLUG / "positive")) == 5

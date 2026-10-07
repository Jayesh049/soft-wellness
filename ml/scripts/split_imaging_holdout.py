#!/usr/bin/env python3
"""
Move a held-out slice from data/imaging into data/imaging-test.

Takes the last 15% of each class (sorted by filename) so the split is
deterministic and does not depend on a random seed leaking into train.

Files are MOVED, not copied. train_imaging_transfer.py globs everything remaining
under data/imaging/<slug>/<label>, so a copied holdout would still be trained on and
the resulting "held-out" accuracy would be measured on images the model had seen.
A training file whose name is already in the hold-out tree (for example one a new
download put back) is removed from the training side, so no file name is ever on
both sides. Identical bytes under different names are a separate problem, caught
by check_duplicate_leakage.py.
"""
from __future__ import annotations

import argparse
import shutil
from pathlib import Path

from imaging_common import IMAGE_EXTS, REPO, load_config


def _images(folder: Path) -> list[Path]:
    if not folder.is_dir():
        return []
    return sorted(p for p in folder.rglob("*") if p.is_file() and p.suffix.lower() in IMAGE_EXTS)


def split_slug(slug: str, src_root: Path, dst_root: Path, frac: float) -> dict[str, int]:
    counts = {"positive": 0, "negative": 0}
    for label in ("positive", "negative"):
        src = src_root / slug / label
        dst = dst_root / slug / label
        train = _images(src)
        held = _images(dst)
        if not train and not held:
            continue

        # Choose the holdout over train + existing holdout so re-running after a new
        # download keeps the same split instead of carving off another slice each time.
        held_names = {p.name for p in held}
        all_names = sorted({p.name for p in train} | held_names)
        total = len(all_names)
        n_hold = max(1, int(total * frac)) if total >= 8 else 0
        if n_hold == 0 and not held_names:
            continue
        hold_names = set(all_names[-n_hold:]) if n_hold else set()

        dst.mkdir(parents=True, exist_ok=True)
        for p in train:
            if p.name not in hold_names and p.name not in held_names:
                continue
            dest = dst / p.name
            if dest.exists():
                p.unlink()  # already held out; drop the trainable copy so it cannot leak
            else:
                shutil.move(str(p), str(dest))
        counts[label] = len(_images(dst))
    return counts


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--slug", default="")
    ap.add_argument("--frac", type=float, default=0.15)
    args = ap.parse_args()
    cfg = load_config()
    src_root = REPO / cfg.get("dataRoot", "data/imaging")
    dst_root = REPO / cfg.get("testRoot", "data/imaging-test")
    slugs = [args.slug] if args.slug else [d["slug"] for d in cfg["diseases"]]
    for slug in slugs:
        c = split_slug(slug, src_root, dst_root, args.frac)
        print(f"{slug:22} holdout pos={c['positive']} neg={c['negative']}")


if __name__ == "__main__":
    main()

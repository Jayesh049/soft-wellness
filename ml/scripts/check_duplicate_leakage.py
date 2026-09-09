#!/usr/bin/env python3
"""Detect near-duplicate images shared between the train tree and the held-out tree.

A filename-ordered split separates files, not *content*. Several public medical sets are
expanded from a few hundred originals by rotation/flip/crop augmentation, so the holdout
can contain transformed copies of training images. The split then looks clean while the
model is effectively being tested on what it memorised.

Each image is reduced to an average hash (NxN greyscale, thresholded at the mean), which
is invariant to rescaling and mild compression. Flips and rotations are covered by
hashing those variants too.

The raw "holdout image has a close match in train" rate is NOT usable on its own. Images
of one modality share gross anatomy, so on fundus photos and chest X-rays plenty of
genuinely distinct images land within a few bits of each other and the raw rate reads
near 100%. The check therefore also measures the same rate from each holdout image to the
*rest of the holdout* — files that are known to be distinct — and uses that as the null
base rate. Only the excess over that base rate is evidence of duplication, and when the
hash cannot separate distinct images at all the result is reported as inconclusive rather
than as a leak.

Usage:
  python ml/scripts/check_duplicate_leakage.py --slug lung-cancer
  python ml/scripts/check_duplicate_leakage.py            # every slug with both trees
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path

import numpy as np
from PIL import Image

REPO = Path(__file__).resolve().parents[2]
IMAGE_EXTS = {".jpg", ".jpeg", ".png", ".bmp", ".tif", ".tiff", ".webp"}
HASH_SIDE = 16  # 256 bits; 8x8 cannot separate distinct images of one modality
# How far the cross-split match rate must exceed the within-holdout base rate to count.
LEAK_EXCESS_FRAC = 0.05
# If distinct holdout images match each other more often than this, the hash has no
# discriminative power on this modality and no duplication verdict can be given.
HASH_USELESS_BASE_FRAC = 0.25


def ahash_variants(path: Path, augmented: bool, side: int = HASH_SIDE) -> list[int] | None:
    """Average hash of an image, plus its flips/rotations when `augmented`."""
    try:
        with Image.open(path) as im:
            grey = im.convert("L").resize((side, side), Image.BILINEAR)
            base = np.asarray(grey, dtype=np.float32)
    except Exception:  # noqa: BLE001
        return None

    mats = [base]
    if augmented:
        mats = [
            base,
            np.fliplr(base),
            np.flipud(base),
            np.rot90(base, 1),
            np.rot90(base, 2),
            np.rot90(base, 3),
            np.fliplr(np.rot90(base, 1)),
            np.fliplr(np.rot90(base, 3)),
        ]
    # Packed bits rather than a Python int: 16x16 is 256 bits, too wide for uint64.
    return [np.packbits((m > m.mean()).flatten()) for m in mats]


def images(folder: Path) -> list[Path]:
    if not folder.is_dir():
        return []
    return sorted(p for p in folder.rglob("*") if p.is_file() and p.suffix.lower() in IMAGE_EXTS)


def _min_distances(
    queries: np.ndarray,
    corpus: np.ndarray,
    corpus_owner: np.ndarray | None = None,
) -> np.ndarray:
    """Smallest Hamming distance from each query hash to any corpus hash.

    `corpus_owner[j]` is the index of the query image that produced corpus row j. When
    given, a query never matches rows derived from itself — necessary because the corpus
    holds each image's own flips and rotations, which would otherwise all match at 0.
    """
    out = np.empty(len(queries), dtype=np.int32)
    for i, q in enumerate(queries):
        dist = np.unpackbits(np.bitwise_xor(corpus, q), axis=1).sum(axis=1)
        if corpus_owner is not None:
            dist = dist[corpus_owner != i]
        out[i] = dist.min() if dist.size else np.iinfo(np.int32).max
    return out


def check(slug: str, train_root: Path, test_root: Path, max_distance: int) -> dict:
    train_hashes: list[np.ndarray] = []
    n_train = 0
    for cls in ("positive", "negative"):
        for p in images(train_root / slug / cls):
            hs = ahash_variants(p, augmented=True)
            if hs:
                train_hashes.extend(hs)
                n_train += 1

    hold_variants: list[np.ndarray] = []
    hold_owner: list[int] = []
    hold_single: list[np.ndarray] = []
    for cls in ("positive", "negative"):
        for p in images(test_root / slug / cls):
            hs = ahash_variants(p, augmented=True)
            if hs:
                idx = len(hold_single)
                hold_single.append(hs[0])
                hold_variants.extend(hs)
                hold_owner.extend([idx] * len(hs))

    if not train_hashes or len(hold_single) < 3:
        return {"slug": slug, "status": "insufficient-data", "train": n_train, "holdout": len(hold_single)}

    train_arr = np.unique(np.array(train_hashes), axis=0)
    hold_arr = np.array(hold_variants)
    query = np.array(hold_single)

    cross = _min_distances(query, train_arr)
    # Same measurement against the rest of the holdout: those files are distinct by
    # construction, so this is the false-match rate of the hash on this modality.
    base = _min_distances(query, hold_arr, np.array(hold_owner))

    cross_frac = float((cross <= max_distance).mean())
    base_frac = float((base <= max_distance).mean())
    excess = cross_frac - base_frac

    if base_frac > HASH_USELESS_BASE_FRAC:
        status = "inconclusive"
        verdict = (
            f"{base_frac*100:.0f}% of distinct holdout images already match each other "
            "within this distance, so the hash cannot distinguish duplicates from "
            "look-alikes for this modality; no duplication verdict"
        )
    elif excess > LEAK_EXCESS_FRAC:
        status = "leaking"
        verdict = (
            f"{cross_frac*100:.1f}% of the holdout matches a training image against a "
            f"{base_frac*100:.1f}% false-match base rate; the held-out score is inflated "
            "by memorised images and needs a split grouped by source case"
        )
    else:
        status = "ok"
        verdict = "cross-split match rate is within the hash's false-match base rate"

    return {
        "slug": slug,
        "status": status,
        "trainImages": n_train,
        "holdoutImages": len(hold_single),
        "crossMatchFraction": round(cross_frac, 4),
        "baseMatchFraction": round(base_frac, 4),
        "excessFraction": round(excess, 4),
        "medianCrossDistance": int(np.median(cross)),
        "medianBaseDistance": int(np.median(base)),
        "maxDistance": max_distance,
        "hashBits": HASH_SIDE * HASH_SIDE,
        "verdict": verdict,
    }


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--slug", default="")
    ap.add_argument("--train-root", default="data/imaging")
    ap.add_argument("--test-root", default="data/imaging-test")
    ap.add_argument("--max-distance", type=int, default=5, help="Hamming bits (0-64)")
    ap.add_argument("--json", action="store_true")
    args = ap.parse_args()

    train_root = REPO / args.train_root
    test_root = REPO / args.test_root
    if args.slug:
        slugs = [args.slug]
    else:
        slugs = sorted(d.name for d in test_root.iterdir() if d.is_dir() and not d.name.startswith("_"))

    results = [check(s, train_root, test_root, args.max_distance) for s in slugs]
    if args.json:
        print(json.dumps(results, indent=2))
        return

    print(
        f"\nTrain/holdout near-duplicate overlap "
        f"(<= {args.max_distance} of {HASH_SIDE * HASH_SIDE} bits)"
    )
    print(f"{'disease':22} {'cross':>7} {'base':>7} {'excess':>7} {'holdout':>8}  status")
    print("-" * 70)
    for r in results:
        if r["status"] == "insufficient-data":
            print(f"{r['slug']:22} {'—':>7} {'—':>7} {'—':>7} {r.get('holdout', 0):8}  insufficient data")
            continue
        flag = {"leaking": "LEAKING", "inconclusive": "inconclusive"}.get(r["status"], "ok")
        print(
            f"{r['slug']:22} {r['crossMatchFraction']*100:6.1f}% "
            f"{r['baseMatchFraction']*100:6.1f}% {r['excessFraction']*100:6.1f}% "
            f"{r['holdoutImages']:8}  {flag}"
        )
    print(
        "\ncross  = holdout images with a close match in train.\n"
        "base   = same rate against other holdout images, which are distinct by\n"
        "         construction, so it is the hash's false-match rate on this modality.\n"
        "LEAKING means cross exceeds base: the holdout holds transformed copies of\n"
        "training images and its accuracy partly measures memorisation. inconclusive\n"
        "means the hash cannot tell duplicates from look-alikes here."
    )


if __name__ == "__main__":
    main()

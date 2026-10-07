#!/usr/bin/env python3
"""Detect images shared between the train tree and the held-out tree.

Two checks, both written to data/imaging-test/<slug>/duplicates.json, which
build_metrics_summary.py reads (a model is served only when the verdict is "ok"):

1. Exact copies. Every image in data/imaging/<slug> and data/imaging-test/<slug> is
   hashed with SHA-256. A hold-out image whose bytes equal a training image is a
   test the model has already seen. Any such image makes the verdict "leaking".

2. Near-duplicates. A filename-ordered split separates files, not content. Several
   public medical sets are expanded from a few hundred originals by rotation, flip
   and crop augmentation, so the holdout can contain transformed copies of training
   images. Each image is reduced to an average hash (16x16 greyscale thresholded at
   its mean, 256 bits), which is invariant to rescaling and mild compression; flips
   and 90-degree rotations are covered by hashing those variants too.

   Known gap: only flips and multiples of 90 degrees are hashed, so a copy rotated by
   an arbitrary angle (the 8-degree affine of many augmentation pipelines) or
   cropped hard is missed. Phase 4b replaces this hash with a rotation-robust one.

   The raw "holdout image has a close match in train" rate is NOT usable on its own.
   Images of one modality share gross anatomy, so on fundus photos and chest X-rays
   plenty of genuinely distinct images land within a few bits of each other and the
   raw rate reads near 100%. The check therefore also measures the same rate from each
   holdout image to the rest of the holdout (files that are known to be distinct) and
   uses that as the null base rate. Only the excess over that base rate is evidence of
   duplication, and when the hash cannot separate distinct images at all the result is
   reported as inconclusive rather than as a leak.

Verdicts: "leaking" (any exact copy, or near-duplicates above the base rate), "ok",
"inconclusive" (the hash cannot tell look-alikes apart, too few hold-out images, or
an image could not be decoded), "not-run" (one of the trees is empty; no file is
written). --gate exits 1 unless every checked slug is "ok".

Usage:
  python ml/scripts/check_duplicate_leakage.py --slug lung-cancer
  python ml/scripts/check_duplicate_leakage.py            # every slug with a hold-out tree
  python ml/scripts/check_duplicate_leakage.py --gate     # exit 1 unless every verdict is ok
"""
from __future__ import annotations

import argparse
import json
import sys
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
from imaging_metrics import file_sha256, list_labelled, manifest_sha256  # noqa: E402

REPO = Path(__file__).resolve().parents[2]
HASH_SIDE = 16  # 256 bits; 8x8 cannot separate distinct images of one modality
HASH_BITS = HASH_SIDE * HASH_SIDE
# How far the cross-split match rate must exceed the within-holdout base rate to count.
LEAK_EXCESS_FRAC = 0.05
# If distinct holdout images match each other more often than this, the hash has no
# discriminative power on this modality and no duplication verdict can be given.
HASH_USELESS_BASE_FRAC = 0.25
EXAMPLES = 20
METHOD = (
    "SHA-256 exact match across splits, plus a 16x16 average hash (with flips and "
    "90-degree rotations) within maxDistance bits, judged against the within-holdout base rate"
)


def ahash_variants(path: Path, augmented: bool, side: int = HASH_SIDE) -> list[np.ndarray] | None:
    """Average hash of an image, plus its flips/rotations when `augmented`."""
    try:
        with Image.open(path) as im:
            grey = im.convert("L").resize((side, side), Image.Resampling.BILINEAR)
            base = np.asarray(grey, dtype=np.float32)
    except Exception:  # noqa: BLE001 - counted as unreadable by the caller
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


def _min_distances(
    queries: np.ndarray,
    corpus: np.ndarray,
    corpus_owner: np.ndarray | None = None,
) -> np.ndarray:
    """Smallest Hamming distance from each query hash to any corpus hash.

    `corpus_owner[j]` is the index of the query image that produced corpus row j. When
    given, a query never matches rows derived from itself, which is necessary because
    the corpus holds each image's own flips and rotations, which would otherwise all
    match at 0.
    """
    out = np.empty(len(queries), dtype=np.int32)
    for i, q in enumerate(queries):
        dist = np.unpackbits(np.bitwise_xor(corpus, q), axis=1).sum(axis=1)
        if corpus_owner is not None:
            dist = dist[corpus_owner != i]
        out[i] = dist.min() if dist.size else np.iinfo(np.int32).max
    return out


def check(slug: str, train_root: Path, test_root: Path, max_distance: int) -> dict:
    train = list_labelled(train_root, slug)
    hold = list_labelled(test_root, slug)
    if not train or not hold:
        return {
            "slug": slug,
            "verdict": "not-run",
            "reason": f"no images under {train_root / slug if not train else test_root / slug}",
            "trainImages": len(train),
            "holdoutImages": len(hold),
        }

    # 1. Exact copies across the split.
    train_entries = [(rel, file_sha256(p), label) for p, rel, label in train]
    hold_entries = [(rel, file_sha256(p), label) for p, rel, label in hold]
    train_by_sha: dict[str, str] = {}
    for rel, sha, _ in train_entries:
        train_by_sha.setdefault(sha, rel)
    exact = [(rel, train_by_sha[sha]) for rel, sha, _ in hold_entries if sha in train_by_sha]

    # 2. Near-duplicates against the within-holdout base rate.
    unreadable: list[str] = []
    train_hashes: list[np.ndarray] = []
    for p, rel, _ in train:
        hs = ahash_variants(p, augmented=True)
        if hs:
            train_hashes.extend(hs)
        else:
            unreadable.append(f"train/{rel}")
    hold_variants: list[np.ndarray] = []
    hold_owner: list[int] = []
    hold_single: list[np.ndarray] = []
    for p, rel, _ in hold:
        hs = ahash_variants(p, augmented=True)
        if not hs:
            unreadable.append(f"holdout/{rel}")
            continue
        idx = len(hold_single)
        hold_single.append(hs[0])
        hold_variants.extend(hs)
        hold_owner.extend([idx] * len(hs))

    result: dict = {
        "slug": slug,
        "verdict": "ok",
        "exactCrossSplit": len(exact),
        "crossRate": None,
        "baseRate": None,
        "excessRate": None,
        "method": METHOD,
        "maxDistance": max_distance,
        "hashBits": HASH_BITS,
        "trainImages": len(train),
        "holdoutImages": len(hold),
        "unreadableImages": len(unreadable),
        "testManifestSha256": manifest_sha256(hold_entries),
        "trainManifestSha256": manifest_sha256(train_entries),
        "exactExamples": [{"holdout": h, "train": t} for h, t in exact[:EXAMPLES]],
        "unreadableExamples": unreadable[:EXAMPLES],
    }

    near_status = "insufficient-data"
    if train_hashes and len(hold_single) >= 3:
        train_arr = np.unique(np.array(train_hashes), axis=0)
        cross = _min_distances(np.array(hold_single), train_arr)
        # Same measurement against the rest of the holdout: those files are distinct by
        # construction, so this is the false-match rate of the hash on this modality.
        base = _min_distances(np.array(hold_single), np.array(hold_variants), np.array(hold_owner))
        cross_frac = float((cross <= max_distance).mean())
        base_frac = float((base <= max_distance).mean())
        excess = cross_frac - base_frac
        result.update(
            {
                "crossRate": round(cross_frac, 4),
                "baseRate": round(base_frac, 4),
                "excessRate": round(excess, 4),
                "medianCrossDistance": int(np.median(cross)),
                "medianBaseDistance": int(np.median(base)),
            }
        )
        if base_frac > HASH_USELESS_BASE_FRAC:
            near_status = "inconclusive"
        elif excess > LEAK_EXCESS_FRAC:
            near_status = "leaking"
        else:
            near_status = "ok"

    if exact:
        result["verdict"] = "leaking"
        result["note"] = (
            f"{len(exact)} hold-out image(s) are byte-identical to training images; the held-out "
            "score partly measures images the model was trained on"
        )
    elif near_status == "leaking":
        result["verdict"] = "leaking"
        result["note"] = (
            f"{result['crossRate'] * 100:.1f}% of the holdout matches a training image against a "
            f"{result['baseRate'] * 100:.1f}% false-match base rate; the held-out score is inflated "
            "by memorised images and needs a split grouped by source case"
        )
    elif near_status == "inconclusive":
        result["verdict"] = "inconclusive"
        result["note"] = (
            f"{result['baseRate'] * 100:.0f}% of distinct holdout images already match each other "
            "within this distance, so the hash cannot distinguish duplicates from look-alikes for "
            "this modality; no duplication verdict"
        )
    elif near_status == "insufficient-data":
        result["verdict"] = "inconclusive"
        result["note"] = "fewer than 3 readable hold-out images, so the near-duplicate rate cannot be measured"
    elif unreadable:
        result["verdict"] = "inconclusive"
        result["note"] = f"{len(unreadable)} image(s) could not be decoded, so they were not checked for near-duplicates"
    else:
        result["note"] = "no exact copies; cross-split match rate is within the hash's false-match base rate"
    return result


def write_result(result: dict, test_root: Path) -> Path | None:
    """Write duplicates.json next to the hold-out images. A check that did not run writes nothing."""
    if result.get("verdict") == "not-run":
        return None
    out = test_root / result["slug"] / "duplicates.json"
    data = {**result, "checkedAt": datetime.now(tz=timezone.utc).isoformat(timespec="seconds")}
    tmp = out.with_name(out.name + ".tmp")
    with tmp.open("w", encoding="utf-8", newline="\n") as f:
        f.write(json.dumps(data, indent=2) + "\n")
    tmp.replace(out)
    return out


def _pct(x: object) -> str:
    return f"{x * 100:6.1f}%" if isinstance(x, (int, float)) else f"{'-':>7}"


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--slug", default="")
    ap.add_argument("--train-root", default="data/imaging")
    ap.add_argument("--test-root", default="data/imaging-test")
    ap.add_argument(
        "--max-distance",
        type=int,
        default=5,
        help=f"near-duplicate threshold in Hamming bits of the {HASH_BITS}-bit hash (0-{HASH_BITS})",
    )
    ap.add_argument("--json", action="store_true")
    ap.add_argument("--gate", action="store_true", help="exit 1 unless every checked slug's verdict is ok")
    args = ap.parse_args(argv)
    if not 0 <= args.max_distance <= HASH_BITS:
        ap.error(f"--max-distance must be between 0 and {HASH_BITS}")

    train_root = REPO / args.train_root
    test_root = REPO / args.test_root
    if args.slug:
        slugs = [args.slug]
    else:
        # Download caches ("_zip_cache", ".hf_cache") are not slugs.
        slugs = sorted(d.name for d in test_root.iterdir() if d.is_dir() and not d.name.startswith(("_", "."))) if test_root.is_dir() else []

    results = []
    for s in slugs:
        r = check(s, train_root, test_root, args.max_distance)
        write_result(r, test_root)
        results.append(r)

    if args.json:
        print(json.dumps(results, indent=2))
    else:
        print(f"\nTrain/holdout duplicates (exact SHA-256, and near: <= {args.max_distance} of {HASH_BITS} bits)")
        print(f"{'disease':22} {'exact':>6} {'cross':>7} {'base':>7} {'excess':>7} {'holdout':>8}  verdict")
        print("-" * 78)
        for r in results:
            if r["verdict"] == "not-run":
                print(f"{r['slug']:22} {'-':>6} {'-':>7} {'-':>7} {'-':>7} {r.get('holdoutImages', 0):8}  not run ({r['reason']})")
                continue
            print(
                f"{r['slug']:22} {r['exactCrossSplit']:6} {_pct(r['crossRate'])} {_pct(r['baseRate'])} "
                f"{_pct(r['excessRate'])} {r['holdoutImages']:8}  {r['verdict'].upper() if r['verdict'] == 'leaking' else r['verdict']}"
            )
        print(
            "\nexact  = hold-out images byte-identical to a training image (any one means LEAKING).\n"
            "cross  = holdout images with a close match in train.\n"
            "base   = same rate against other holdout images, which are distinct by\n"
            "         construction, so it is the hash's false-match rate on this modality.\n"
            "LEAKING means an exact copy, or cross exceeds base: the holdout holds copies of\n"
            "training images and its accuracy partly measures memorisation. inconclusive\n"
            "means the hash cannot tell duplicates from look-alikes here.\n"
            "Each checked slug writes data/imaging-test/<slug>/duplicates.json."
        )

    if args.gate:
        failing = [r["slug"] for r in results if r["verdict"] != "ok"]
        if failing or not results:
            print(f"duplicate gate FAILED: {', '.join(failing) or 'no slug checked'}", file=sys.stderr)
            return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())

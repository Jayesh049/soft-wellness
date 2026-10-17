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

Split layout (--layout split, see imaging_common): train is the "train" rows of
<root>/imaging/<slug>/split.csv and the hold-out its "holdout" rows; both checks
above run unchanged on them, with paths named relative to the data root. Three more
checks bind the verdict to the rebuilt data:
  - the DCT pHash of manifest.csv (8 rotations and mirror images): any hold-out image
    within the split's own near-duplicate distance of a training image
    (phashCrossSplit > 0) is "leaking", because split_grouped.py promised none;
  - every file's SHA-256 must equal its manifest row, and split.csv must have been
    made from this manifest (split-report.json), or the verdict is "inconclusive";
  - "external" rows (an external test set) are compared with training the same way
    and reported under "external";
  - checks/same-frame.json (check_same_frame.py: one frame re-cropped, rescaled or
    marked with calipers, which no hash above can see) is bound to split.csv: a pair
    on both sides is "leaking", a pair in two clusters, a file made from another
    manifest, or a missing file when the dataset config says "sameFrameCheck":
    {"required": true} is "inconclusive". "coverage" lists what was checked and
    "notCovered" what was not, so an "ok" never claims more than the checks did.
The verdict goes to <root>/imaging/<slug>/checks/duplicates.json, not to
data/imaging-test, which belongs to the served models until a slug is configured
"dataLayout": "split" (then data/imaging-test/<slug>/duplicates.json, as before).

Usage:
  python ml/scripts/check_duplicate_leakage.py --slug lung-cancer
  python ml/scripts/check_duplicate_leakage.py            # every slug with a hold-out tree
  python ml/scripts/check_duplicate_leakage.py --gate     # exit 1 unless every verdict is ok
  python ml/scripts/check_duplicate_leakage.py --layout split --slug skin-cancer
"""
from __future__ import annotations

import argparse
import hashlib
import json
import sys
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
from imaging_common import (  # noqa: E402
    TRACKED_TEST_ROOT,
    DataRootError,
    checks_dir,
    configured_layout,
    imaging_data_root,
    load_dataset_config,
    manifest_csv_path,
    read_split,
    resolve_layout,
    split_labelled,
    split_report_path,
    split_slugs,
)
from imaging_metrics import file_sha256, list_labelled, manifest_sha256  # noqa: E402

DEFAULT_PHASH_DISTANCE = 6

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
SPLIT_COVERAGE = [
    "exact copies (SHA-256)",
    "same-geometry near copies in any 90-degree turn or mirror image (16x16 average hash; DCT pHash of manifest.csv)",
]
SAME_FRAME_COVERAGE = "re-cropped, rescaled or caliper-marked copies of one frame (check_same_frame.py, checks/same-frame.json)"
NOT_COVERED = "re-cropped or rescaled copies of one frame: no current checks/same-frame.json for this slug"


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


def _hashed(entries: list[tuple[Path, str, int]]) -> list[tuple[Path, str, int, str]]:
    return [(p, rel, label, file_sha256(p)) for p, rel, label in entries]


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
    return check_entries(slug, _hashed(train), _hashed(hold), max_distance)


def check_entries(
    slug: str,
    train_h: list[tuple[Path, str, int, str]],
    hold_h: list[tuple[Path, str, int, str]],
    max_distance: int,
) -> dict:
    """Both checks on hashed (path, relative_path, label, sha256) entries of either layout."""
    train = [(p, rel, label) for p, rel, label, _ in train_h]
    hold = [(p, rel, label) for p, rel, label, _ in hold_h]

    # 1. Exact copies across the split.
    train_entries = [(rel, sha, label) for _, rel, label, sha in train_h]
    hold_entries = [(rel, sha, label) for _, rel, label, sha in hold_h]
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


def _phash_cross(manifest_by_path: dict, queries: list[str], corpus: list[str], distance: int) -> list[dict]:
    """Query images within `distance` bits of a corpus image, in either direction (manifest pHash)."""
    from imaging_process import near_pairs  # noqa: PLC0415

    def mats(paths: list[str]) -> tuple[np.ndarray, np.ndarray]:
        allv = []
        for p in paths:
            row = manifest_by_path[p]
            hexes = row["extra"].get("phash8") or [row["phash"]]
            allv.append([int(h, 16) for h in hexes] + [int(hexes[0], 16)] * (8 - len(hexes)))
        arr = np.array(allv, dtype=np.uint64).reshape(len(paths), 8)
        return arr[:, 0].copy(), arr

    if not queries or not corpus:
        return []
    q_id, q_all = mats(queries)
    c_id, c_all = mats(corpus)
    best: dict[int, tuple[int, int]] = {}
    for qi, ci, d in near_pairs(q_id, c_all, distance):
        if qi not in best or d < best[qi][1]:
            best[qi] = (ci, d)
    for ci, qi, d in near_pairs(c_id, q_all, distance):
        if qi not in best or d < best[qi][1]:
            best[qi] = (ci, d)
    return [{"holdout": queries[qi], "train": corpus[ci], "distance": d} for qi, (ci, d) in sorted(best.items())]


def same_frame_binding(slug: str, root: str | Path | None, manifest_sha: str) -> dict:
    """checks/same-frame.json bound to the current split.csv, or why it cannot be (no OpenCV needed)."""
    from check_same_frame import OUTPUT_NAME, bind_to_split  # noqa: PLC0415

    required = bool(((load_dataset_config(slug) or {}).get("sameFrameCheck") or {}).get("required"))
    path = checks_dir(slug, root) / OUTPUT_NAME
    base = {"required": required, "file": f"imaging/{slug}/checks/{OUTPUT_NAME}"}
    if not path.exists():
        return {**base, "status": "missing" if required else "absent"}
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        pairs = list(data["pairs"])
    except (json.JSONDecodeError, KeyError, TypeError):
        return {**base, "status": "unreadable"}
    if data.get("manifestSha256") != manifest_sha:
        return {**base, "status": "stale"}
    binding = bind_to_split(pairs, read_split(slug, root))
    return {
        **base,
        "status": "checked",
        "pairs": len(pairs),
        "checkedAt": data.get("checkedAt"),
        "minCorrelation": (data.get("settings") or {}).get("minCorrelation"),
        **binding,
    }


def check_split(slug: str, max_distance: int, *, root: str | Path | None = None) -> dict:
    """check_entries() on the train and holdout rows of split.csv, plus the pHash, manifest and split bindings."""
    from imaging_process import read_manifest  # noqa: PLC0415

    try:
        train = split_labelled(slug, "train", root)
        hold = split_labelled(slug, "holdout", root)
        external = split_labelled(slug, "external", root)
    except DataRootError as exc:
        return {"slug": slug, "verdict": "not-run", "layout": "split", "reason": str(exc), "trainImages": 0, "holdoutImages": 0}
    if not train or not hold:
        return {
            "slug": slug,
            "verdict": "not-run",
            "layout": "split",
            "reason": "split.csv has no train rows" if not train else "split.csv has no holdout rows",
            "trainImages": len(train),
            "holdoutImages": len(hold),
        }
    prefix = f"imaging/{slug}/"
    mpath = manifest_csv_path(slug, root)
    manifest_bytes = mpath.read_bytes() if mpath.exists() else b""
    by_path = {prefix + r["path"]: r for r in read_manifest(mpath)} if manifest_bytes else {}
    train_h, hold_h, ext_h = _hashed(train), _hashed(hold), _hashed(external)
    mismatched = [rel for _, rel, label, sha in train_h + hold_h + ext_h if by_path.get(rel, {}).get("sha256") != sha or by_path[rel]["label"] != label]

    result = check_entries(slug, train_h, hold_h, max_distance)
    result["layout"] = "split"
    result["splitFile"] = f"{prefix}split.csv"

    report = {}
    rpath = split_report_path(slug, root)
    if rpath.exists():
        try:
            report = json.loads(rpath.read_text(encoding="utf-8"))
        except json.JSONDecodeError:
            report = {}
    distance = int((report.get("settings") or {}).get("max_distance", DEFAULT_PHASH_DISTANCE))
    stale_split = report.get("manifestSha256") != hashlib.sha256(manifest_bytes).hexdigest()

    readable = not mismatched
    cross = _phash_cross(by_path, [e[1] for e in hold_h], [e[1] for e in train_h], distance) if readable else []
    result.update(
        {
            "phashMaxDistance": distance,
            "phashCrossSplit": len(cross) if readable else None,
            "phashExamples": cross[:EXAMPLES],
            "manifestMismatches": len(mismatched),
            "manifestMismatchExamples": mismatched[:EXAMPLES],
            "splitMatchesManifest": not stale_split,
        }
    )
    if ext_h:
        train_sha = {sha for *_, sha in train_h}
        ext_cross = _phash_cross(by_path, [e[1] for e in ext_h], [e[1] for e in train_h], distance) if readable else []
        ext_exact = sum(1 for *_, sha in ext_h if sha in train_sha)
        result["external"] = {
            "images": len(ext_h),
            "exactCrossSplit": ext_exact,
            "phashCrossSplit": len(ext_cross) if readable else None,
            "verdict": "leaking" if (ext_exact or ext_cross) else ("ok" if readable else "inconclusive"),
            "testManifestSha256": manifest_sha256((rel, sha, label) for _, rel, label, sha in ext_h),
        }

    if result["verdict"] != "leaking" and cross:
        result["verdict"] = "leaking"
        result["note"] = (
            f"{len(cross)} hold-out image(s) are within {distance} bits (pHash, any rotation or mirror image) of a "
            "training image, which split_grouped.py keeps on one side; split.csv no longer matches its own rule"
        )
    elif result["verdict"] != "leaking" and (mismatched or stale_split):
        result["verdict"] = "inconclusive"
        result["note"] = (
            f"{len(mismatched)} file(s) differ from manifest.csv" if mismatched else "split.csv was made from another manifest.csv"
        ) + "; re-run the ingest and split_grouped.py before trusting this check"

    same = same_frame_binding(slug, root, hashlib.sha256(manifest_bytes).hexdigest())
    result["sameFrame"] = same
    result["coverage"] = SPLIT_COVERAGE + ([SAME_FRAME_COVERAGE] if same["status"] == "checked" else [])
    if same["status"] != "checked":
        result["notCovered"] = NOT_COVERED
    if result["verdict"] != "leaking" and same.get("crossSplit"):
        result["verdict"] = "leaking"
        result["note"] = (
            f"{same['crossSplit']} pair(s) of images are one frame re-cropped or rescaled ({same['file']}) and sit on both "
            "sides of the split; join their groups in split.mergeGroups and re-run split_grouped.py"
        )
    elif result["verdict"] == "ok" and (same["status"] in ("missing", "stale", "unreadable") or same.get("unmerged") or same.get("notInSplit")):
        result["verdict"] = "inconclusive"
        result["note"] = {
            "missing": "the dataset config requires the same-frame check (re-cropped copies the hashes miss) and it has not run; run check_same_frame.py",
            "stale": f"{same['file']} was made from another manifest.csv; re-run check_same_frame.py",
            "unreadable": f"{same['file']} could not be read; re-run check_same_frame.py",
        }.get(
            same["status"],
            f"{same.get('unmerged', 0) + same.get('notInSplit', 0)} same-frame pair(s) are not inside one split.csv cluster, so the "
            "trainer's validation can separate them; join their groups in split.mergeGroups and re-run split_grouped.py",
        )
    return result


def write_result_to(result: dict, out: Path) -> Path | None:
    """Write duplicates.json to `out`. A check that did not run writes nothing."""
    if result.get("verdict") == "not-run":
        return None
    out.parent.mkdir(parents=True, exist_ok=True)
    data = {**result, "checkedAt": datetime.now(tz=timezone.utc).isoformat(timespec="seconds")}
    tmp = out.with_name(out.name + ".tmp")
    with tmp.open("w", encoding="utf-8", newline="\n") as f:
        f.write(json.dumps(data, indent=2) + "\n")
    tmp.replace(out)
    return out


def write_result(result: dict, test_root: Path) -> Path | None:
    """Write duplicates.json next to the hold-out images. A check that did not run writes nothing."""
    return write_result_to(result, test_root / result["slug"] / "duplicates.json")


def output_path(slug: str, layout: str, test_root: Path, out_root: Path | None, data_root: str | Path | None) -> Path:
    """Where a slug's duplicates.json goes.

    --out-root wins. The folder layout writes next to its hold-out tree, as always. The
    split layout writes to <root>/imaging/<slug>/checks/ unless the slug is configured
    "dataLayout": "split", in which case its tracked file in data/imaging-test is the
    one the summary reads.
    """
    if out_root is not None:
        return out_root / slug / "duplicates.json"
    if layout == "folders":
        return test_root / slug / "duplicates.json"
    if configured_layout(slug) == "split":
        return TRACKED_TEST_ROOT / slug / "duplicates.json"
    return checks_dir(slug, data_root) / "duplicates.json"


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
    ap.add_argument(
        "--layout",
        choices=("auto", "folders", "split"),
        default="auto",
        help="auto: the slug's dataLayout in imaging_disease_config.json (folders unless it says split)",
    )
    ap.add_argument("--data-root", default=None, help="split layout: IMAGING_DATA_ROOT (default C:\\SoftWellnessData)")
    ap.add_argument("--out-root", default=None, help="write <out-root>/<slug>/duplicates.json instead of the default place")
    args = ap.parse_args(argv)
    if not 0 <= args.max_distance <= HASH_BITS:
        ap.error(f"--max-distance must be between 0 and {HASH_BITS}")

    train_root = REPO / args.train_root
    test_root = REPO / args.test_root
    out_root = (REPO / args.out_root) if args.out_root else None
    if args.slug:
        slugs = [args.slug]
    elif args.layout == "split":
        slugs = split_slugs(args.data_root)
    else:
        # Download caches ("_zip_cache", ".hf_cache") are not slugs.
        slugs = sorted(d.name for d in test_root.iterdir() if d.is_dir() and not d.name.startswith(("_", "."))) if test_root.is_dir() else []
    if args.layout == "split" or args.data_root:
        imaging_data_root(args.data_root)

    results = []
    extra_lines: list[str] = []
    for s in slugs:
        layout = resolve_layout(s, args.layout)
        if layout == "split":
            r = check_split(s, args.max_distance, root=args.data_root)
        else:
            r = check(s, train_root, test_root, args.max_distance)
        written = write_result_to(r, output_path(s, layout, test_root, out_root, args.data_root))
        if layout == "split":
            extra_lines.append(
                f"  {s}: split layout, pHash cross-split {r.get('phashCrossSplit')} (<= {r.get('phashMaxDistance')} bits), "
                f"manifest mismatches {r.get('manifestMismatches')}, same-frame {(r.get('sameFrame') or {}).get('status')} "
                f"(cross-split {(r.get('sameFrame') or {}).get('crossSplit')}), written to {written or 'nothing (not run)'}"
            )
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
            "Each checked slug writes data/imaging-test/<slug>/duplicates.json (split layout:\n"
            "<data root>/imaging/<slug>/checks/duplicates.json until the slug is configured split)."
        )
        for line in extra_lines:
            print(line)

    if args.gate:
        failing = [r["slug"] for r in results if r["verdict"] != "ok"]
        if failing or not results:
            print(f"duplicate gate FAILED: {', '.join(failing) or 'no slug checked'}", file=sys.stderr)
            return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())

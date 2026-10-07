#!/usr/bin/env python3
"""Flag imaging slugs whose classes are separable without looking at pathology.

Many public "disease vs normal" collections are merges of separate source datasets:
positives from one archive, normals from another. A CNN then scores near-perfectly by
recognising resolution, colour mode, or file size — the accuracy is real but it is not
disease detection, and it collapses on clinical images.

This trains decision trees on metadata ONLY, with no pixel content, and separates two
kinds of signal that mean very different things:

  geometryOnlyAccuracy  width, height, aspect, greyscale flag.
                        These describe how a file was produced, not what is in it. If
                        they predict the class, the classes came from different archives
                        and any model score is a provenance artifact. This is the flag
                        that matters.

  metadataOnlyAccuracy  the above plus compressed byte size. Byte size is NOT
                        necessarily a leak: JPEG size tracks texture complexity, and
                        pathology genuinely changes texture (heterogeneous tumour tissue
                        compresses worse than uniform healthy tissue). A byte-size-only
                        signal on a single-source dataset is weak evidence of real
                        content, so it is reported rather than condemned.

Statuses: "suspect" (geometry separates the classes — do not trust the model score),
"bytes-signal" (only byte size separates them; plausible content signal, verify the
source is single-archive), "ok" (metadata carries little class signal).

Usage:
  python ml/scripts/check_shortcut_leakage.py                 # every slug with data
  python ml/scripts/check_shortcut_leakage.py --slug cataract
  python ml/scripts/check_shortcut_leakage.py --slug cataract --gate   # exit 1 unless ok or bytes-signal
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from sklearn.model_selection import cross_val_score
from sklearn.tree import DecisionTreeClassifier

sys.path.insert(0, str(Path(__file__).resolve().parent))
from imaging_metrics import IMAGE_EXTS  # noqa: E402

REPO = Path(__file__).resolve().parents[2]
# Verdicts a served model may carry. "suspect" (and "invalid", which the summary
# builder derives when metadata alone reaches the model's accuracy) never pass, and
# neither does a check that could not run.
GATE_PASS = ("ok", "bytes-signal")
# Accuracy this far above the majority-class rate counts as a real signal rather than
# noise from the cross-validation folds.
SUSPECT_MARGIN = 0.10
# Columns of the feature matrix. Geometry describes how the file was produced; bytes can
# describe what is inside it, so the two are scored separately.
GEOMETRY_COLS = 4  # width, height, aspect, greyscale


def features(path: Path) -> list[float] | None:
    try:
        with Image.open(path) as im:
            w, h = im.size
            grey = 1.0 if im.mode in ("L", "1", "I;16") else 0.0
    except Exception:  # noqa: BLE001
        return None
    return [float(w), float(h), w / h if h else 0.0, grey, float(path.stat().st_size)]


def collect(slug: str, root: Path, limit: int) -> tuple[np.ndarray, np.ndarray]:
    rows: list[list[float]] = []
    labels: list[int] = []
    for cls, y in (("negative", 0), ("positive", 1)):
        folder = root / slug / cls
        if not folder.is_dir():
            continue
        paths = sorted(p for p in folder.rglob("*") if p.is_file() and p.suffix.lower() in IMAGE_EXTS)
        for p in paths[:limit]:
            f = features(p)
            if f is not None:
                rows.append(f)
                labels.append(y)
    return np.array(rows, dtype=np.float64), np.array(labels)


def _cv_accuracy(X: np.ndarray, y: np.ndarray) -> float:
    clf = DecisionTreeClassifier(max_depth=4, random_state=0)
    return float(cross_val_score(clf, X, y, cv=5, scoring="accuracy").mean())


def check(slug: str, root: Path, limit: int) -> dict:
    X, y = collect(slug, root, limit)
    if len(y) < 20 or len(set(y.tolist())) < 2:
        return {"slug": slug, "status": "insufficient-data", "samples": int(len(y))}

    majority = float(max((y == 0).mean(), (y == 1).mean()))
    geometry_acc = _cv_accuracy(X[:, :GEOMETRY_COLS], y)
    all_acc = _cv_accuracy(X, y)

    if geometry_acc > majority + SUSPECT_MARGIN:
        status = "suspect"
        verdict = (
            "image geometry alone predicts the class, so the classes came from different "
            "archives; the model score is a provenance artifact, not disease detection"
        )
    elif all_acc > majority + SUSPECT_MARGIN:
        status = "bytes-signal"
        verdict = (
            "geometry is uninformative but compressed size predicts the class; on a "
            "single-source dataset this is plausibly real texture signal, so confirm the "
            "source is one archive and treat the margin over this baseline as the gain"
        )
    else:
        status = "ok"
        verdict = "metadata carries little class signal"

    return {
        "slug": slug,
        "status": status,
        "samples": int(len(y)),
        "majorityClassRate": round(majority, 4),
        "geometryOnlyAccuracy": round(geometry_acc, 4),
        "metadataOnlyAccuracy": round(all_acc, 4),
        "verdict": verdict,
    }


def gate_failures(results: list[dict]) -> list[str]:
    """Slugs whose verdict may not be served: suspect, invalid, or a check that did not run."""
    return [f"{r['slug']} ({r['status']})" for r in results if r.get("status") not in GATE_PASS]


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--slug", default="")
    ap.add_argument("--data-root", default="data/imaging")
    ap.add_argument("--limit", type=int, default=600, help="max images per class")
    ap.add_argument("--json", action="store_true", help="emit JSON only")
    ap.add_argument(
        "--gate",
        action="store_true",
        help="exit 1 unless every checked slug is ok or bytes-signal (suspect, invalid or insufficient data fail)",
    )
    args = ap.parse_args(argv)

    root = REPO / args.data_root
    if args.slug:
        slugs = [args.slug]
    else:
        # "_zip_cache" and ".hf_cache" are download caches, not slugs: a cache counted as a
        # slug reads "insufficient data" and would fail --gate on every run.
        slugs = sorted(d.name for d in root.iterdir() if d.is_dir() and not d.name.startswith(("_", "."))) if root.is_dir() else []

    results = [check(s, root, args.limit) for s in slugs]
    exit_code = 0
    if args.gate:
        failing = gate_failures(results)
        if failing or not results:
            print(f"shortcut-leakage gate FAILED: {', '.join(failing) or 'no slug checked'}", file=sys.stderr)
            exit_code = 1
    if args.json:
        print(json.dumps(results, indent=2))
        return exit_code

    print(f"\nMetadata-only separability ({root})")
    print(f"{'disease':22} {'geometry':>9} {'+bytes':>9} {'majority':>9} {'n':>6}  status")
    print("-" * 78)
    for r in results:
        if r["status"] == "insufficient-data":
            print(f"{r['slug']:22} {'—':>9} {'—':>9} {'—':>9} {r['samples']:6}  insufficient data")
            continue
        flag = {"suspect": "SUSPECT", "bytes-signal": "bytes-signal"}.get(r["status"], "ok")
        print(
            f"{r['slug']:22} {r['geometryOnlyAccuracy']*100:8.1f}% "
            f"{r['metadataOnlyAccuracy']*100:8.1f}% "
            f"{r['majorityClassRate']*100:8.1f}% {r['samples']:6}  {flag}"
        )
    print(
        "\nSUSPECT: image geometry (width/height/greyscale) predicts the class, so the two\n"
        "classes came from different archives and the model score is a provenance artifact.\n"
        "bytes-signal: geometry is uninformative but compressed size predicts the class —\n"
        "on a single-source dataset that is plausibly real texture signal, not a leak."
    )
    return exit_code


if __name__ == "__main__":
    sys.exit(main())

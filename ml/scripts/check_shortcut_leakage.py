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

Split layout (--layout split, see imaging_common): the same trees run on the saved
files of the "train" rows and, separately, of the "holdout" rows of split.csv (at
most --limit per class, a seeded sample). Every saved image has the same longest
side, so geometry there is little more than the aspect ratio; the manifest also
records each image's SOURCE geometry (width, height, bit depth, colour) before
processing, and a tree on those is reported as sourceGeometryOnlyAccuracy. A source
geometry that predicts the class (sourceGeometrySignal) means the classes came from
different scanners or archives; it does not change the status, which describes what
the model can see, but it must be reported with any score. Both verdicts go to
<root>/imaging/<slug>/checks/shortcut.json.

Usage:
  python ml/scripts/check_shortcut_leakage.py                 # every slug with data
  python ml/scripts/check_shortcut_leakage.py --slug cataract
  python ml/scripts/check_shortcut_leakage.py --slug cataract --gate   # exit 1 unless ok or bytes-signal
  python ml/scripts/check_shortcut_leakage.py --layout split --slug skin-cancer
"""
from __future__ import annotations

import argparse
import json
import random
import sys
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
from PIL import Image
from sklearn.model_selection import cross_val_score
from sklearn.tree import DecisionTreeClassifier

sys.path.insert(0, str(Path(__file__).resolve().parent))
from imaging_common import (  # noqa: E402
    DataRootError,
    checks_dir,
    imaging_data_root,
    manifest_csv_path,
    resolve_layout,
    split_labelled,
    split_slugs,
)
from imaging_metrics import IMAGE_EXTS  # noqa: E402

SAMPLE_SEED = 20261007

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


def collect_items(items: list[tuple[Path, int]]) -> tuple[np.ndarray, np.ndarray]:
    rows: list[list[float]] = []
    labels: list[int] = []
    for p, y in items:
        f = features(p)
        if f is not None:
            rows.append(f)
            labels.append(y)
    return np.array(rows, dtype=np.float64), np.array(labels)


def collect(slug: str, root: Path, limit: int) -> tuple[np.ndarray, np.ndarray]:
    items: list[tuple[Path, int]] = []
    for cls, y in (("negative", 0), ("positive", 1)):
        folder = root / slug / cls
        if not folder.is_dir():
            continue
        paths = sorted(p for p in folder.rglob("*") if p.is_file() and p.suffix.lower() in IMAGE_EXTS)
        items.extend((p, y) for p in paths[:limit])
    return collect_items(items)


def _cv_accuracy(X: np.ndarray, y: np.ndarray) -> float:
    clf = DecisionTreeClassifier(max_depth=4, random_state=0)
    return float(cross_val_score(clf, X, y, cv=5, scoring="accuracy").mean())


def check(slug: str, root: Path, limit: int) -> dict:
    X, y = collect(slug, root, limit)
    return check_xy(slug, X, y)


def check_xy(slug: str, X: np.ndarray, y: np.ndarray) -> dict:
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


COLOUR_MODES = ("RGB", "RGBA", "RGBa", "P", "PA", "CMYK", "YCbCr", "LAB", "HSV", "DICOM:RGB")


def _source_features(extra: dict) -> list[float] | None:
    try:
        w, h = float(extra["source_width"]), float(extra["source_height"])
        bits = float(extra["source_bits"])
    except (KeyError, TypeError, ValueError):
        return None
    colour = 1.0 if str(extra.get("source_mode", "")) in COLOUR_MODES else 0.0
    return [w, h, w / h if h else 0.0, bits, colour]


def check_split(slug: str, part: str, *, root: str | Path | None = None, limit: int = 600) -> dict:
    """check() on the saved files of one split.csv part, plus the source-geometry tree from the manifest."""
    from imaging_process import read_manifest  # noqa: PLC0415

    try:
        entries = split_labelled(slug, part, root)
    except DataRootError as exc:
        return {"slug": slug, "part": part, "layout": "split", "status": "insufficient-data", "samples": 0, "error": str(exc)}
    picked: list[tuple[Path, str, int]] = []
    for y in (0, 1):
        cls = [e for e in entries if e[2] == y]
        if len(cls) > limit:
            cls = sorted(random.Random(f"{SAMPLE_SEED}:{slug}:{part}:{y}").sample(cls, limit), key=lambda e: e[1])
        picked.extend(cls)
    X, y_arr = collect_items([(p, label) for p, _, label in picked])
    result = {**check_xy(slug, X, y_arr), "part": part, "layout": "split", "limitPerClass": limit}

    prefix = f"imaging/{slug}/"
    mpath = manifest_csv_path(slug, root)
    by_path = {prefix + r["path"]: r for r in read_manifest(mpath)} if mpath.exists() else {}
    feats, ys = [], []
    for _, rel, label in picked:
        f = _source_features((by_path.get(rel) or {}).get("extra") or {})
        if f is not None:
            feats.append(f)
            ys.append(label)
    src_acc = None
    if len(ys) >= 20 and len(set(ys)) == 2 and len(ys) == len(picked):
        Xs, yv = np.array(feats, dtype=np.float64), np.array(ys)
        src_acc = _cv_accuracy(Xs, yv)
        majority = float(max((yv == 0).mean(), (yv == 1).mean()))
        result["sourceGeometrySignal"] = bool(src_acc > majority + SUSPECT_MARGIN)
    else:
        result["sourceGeometrySignal"] = None
    result["sourceGeometryOnlyAccuracy"] = round(src_acc, 4) if src_acc is not None else None
    if result["sourceGeometrySignal"]:
        result["sourceGeometryNote"] = (
            "the source width, height, bit depth or colour predicts the class: the classes came from different "
            "scanners or archives. Resizing hides the size from the model, not the provenance; report this with any score."
        )
    return result


def write_split_verdicts(slug: str, results: list[dict], root: str | Path | None = None) -> Path:
    out = checks_dir(slug, root) / "shortcut.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    data = {
        "slug": slug,
        "checkedAt": datetime.now(tz=timezone.utc).isoformat(timespec="seconds"),
        **{r["part"]: r for r in results},
    }
    tmp = out.with_name(out.name + ".tmp")
    with tmp.open("w", encoding="utf-8", newline="\n") as f:
        f.write(json.dumps(data, indent=2) + "\n")
    tmp.replace(out)
    return out


def gate_failures(results: list[dict]) -> list[str]:
    """Slugs whose verdict may not be served: suspect, invalid, or a check that did not run."""
    return [f"{r['slug']} ({r['status']})" for r in results if r.get("status") not in GATE_PASS]


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--slug", default="")
    ap.add_argument(
        "--data-root",
        default=None,
        help="folders layout: the training tree (default data/imaging); split layout: IMAGING_DATA_ROOT (default C:\\SoftWellnessData)",
    )
    ap.add_argument("--limit", type=int, default=600, help="max images per class")
    ap.add_argument("--json", action="store_true", help="emit JSON only")
    ap.add_argument(
        "--gate",
        action="store_true",
        help="exit 1 unless every checked slug is ok or bytes-signal (suspect, invalid or insufficient data fail)",
    )
    ap.add_argument(
        "--layout",
        choices=("auto", "folders", "split"),
        default="auto",
        help="auto: the slug's dataLayout in imaging_disease_config.json (folders unless it says split)",
    )
    args = ap.parse_args(argv)

    root = REPO / (args.data_root or "data/imaging")
    split_root = args.data_root if args.layout == "split" else None
    if args.layout == "split":
        imaging_data_root(split_root)
        root = imaging_data_root(split_root)
    if args.slug:
        slugs = [args.slug]
    elif args.layout == "split":
        slugs = split_slugs(split_root)
    else:
        # "_zip_cache" and ".hf_cache" are download caches, not slugs: a cache counted as a
        # slug reads "insufficient data" and would fail --gate on every run.
        slugs = sorted(d.name for d in root.iterdir() if d.is_dir() and not d.name.startswith(("_", "."))) if root.is_dir() else []

    results: list[dict] = []
    for s in slugs:
        if resolve_layout(s, args.layout) == "split":
            parts = [check_split(s, part, root=split_root, limit=args.limit) for part in ("train", "holdout")]
            written = write_split_verdicts(s, parts, split_root)
            for r in parts:
                results.append({**r, "slug": f"{s}:{r['part']}"})
            if not args.json:
                print(f"  {s}: split-layout verdicts written to {written}")
        else:
            results.append(check(s, root, args.limit))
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
        if r.get("layout") == "split" and r.get("sourceGeometryOnlyAccuracy") is not None:
            flag += f"  source geometry {r['sourceGeometryOnlyAccuracy'] * 100:.1f}%" + (" SOURCE-SIGNAL" if r.get("sourceGeometrySignal") else "")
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

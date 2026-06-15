#!/usr/bin/env python3
"""
Per-disease imaging accuracy harness.

Runs the trained sklearn pipeline for each imaging disease against labeled
images and reports accuracy + confusion matrix. Writes metrics to
data/imaging/<slug>/metrics.json.

IMPORTANT — honest expectations:
  These are lightweight HOG+histogram classifiers. Accuracy is *measured*, not
  guaranteed; medical-image AI cannot reach 100%. Evaluate on a HELD-OUT set
  (--test-root) for an honest number — evaluating on data/imaging (the training
  data) gives an optimistic in-sample score.

Usage:
  python ml/scripts/eval_imaging.py                      # all slugs, in-sample
  python ml/scripts/eval_imaging.py --slug pneumonia
  python ml/scripts/eval_imaging.py --test-root data/imaging-test
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import joblib
import numpy as np

REPO = Path(__file__).resolve().parents[2]
ART_ROOT = REPO / "ml" / "artifacts" / "imaging"
sys.path.insert(0, str(Path(__file__).resolve().parent))
from imaging_common import build_matrix  # noqa: E402


def discover_slugs(data_root: Path) -> list[str]:
    if not data_root.is_dir():
        return []
    return sorted(d.name for d in data_root.iterdir() if d.is_dir())


def evaluate(slug: str, data_root: Path) -> dict | None:
    art = ART_ROOT / slug / "pipeline.joblib"
    if not art.exists():
        return {"slug": slug, "status": "no-model", "hint": "run npm run train:imaging"}

    bundle = joblib.load(art)
    pipe = bundle["pipeline"]
    size = int(bundle.get("imageSize", 128))

    X, y, _paths = build_matrix(slug, data_root, size=size)
    if X.size == 0:
        return {"slug": slug, "status": "no-data", "hint": f"no images under {data_root / slug}"}

    preds = pipe.predict(X)
    acc = float((preds == y).mean())
    # 2x2 confusion: rows = actual (neg, pos), cols = predicted (neg, pos)
    tn = int(((y == 0) & (preds == 0)).sum())
    fp = int(((y == 0) & (preds == 1)).sum())
    fn = int(((y == 1) & (preds == 0)).sum())
    tp = int(((y == 1) & (preds == 1)).sum())
    precision = tp / (tp + fp) if (tp + fp) else 0.0
    recall = tp / (tp + fn) if (tp + fn) else 0.0

    metrics = {
        "slug": slug,
        "status": "ok",
        "samples": int(len(y)),
        "accuracy": round(acc, 4),
        "precision": round(precision, 4),
        "recall": round(recall, 4),
        "confusion": {"tn": tn, "fp": fp, "fn": fn, "tp": tp},
        "note": "in-sample" if data_root == (REPO / "data" / "imaging") else "held-out",
    }
    out_path = REPO / "data" / "imaging" / slug / "metrics.json"
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(metrics, indent=2), encoding="utf-8")
    return metrics


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--slug", default="")
    ap.add_argument("--test-root", default="data/imaging")
    args = ap.parse_args()

    data_root = (REPO / args.test_root) if not Path(args.test_root).is_absolute() else Path(args.test_root)
    slugs = [args.slug] if args.slug else discover_slugs(data_root)
    if not slugs:
        print(f"No imaging data found under {data_root}", file=sys.stderr)
        sys.exit(1)

    print(f"\nImaging accuracy ({data_root})")
    print(f"{'disease':22} {'acc':>7} {'prec':>7} {'recall':>7} {'n':>5}  status")
    print("-" * 64)
    rows = []
    for slug in slugs:
        m = evaluate(slug, data_root)
        if not m:
            continue
        rows.append(m)
        if m.get("status") == "ok":
            print(f"{slug:22} {m['accuracy']*100:6.1f}% {m['precision']*100:6.1f}% {m['recall']*100:6.1f}% {m['samples']:5}  {m['note']}")
        else:
            print(f"{slug:22} {'—':>7} {'—':>7} {'—':>7} {'—':>5}  {m['status']}")

    ok = [r for r in rows if r.get("status") == "ok"]
    if ok:
        mean_acc = float(np.mean([r["accuracy"] for r in ok]))
        print("-" * 64)
        print(f"mean accuracy across {len(ok)} trained model(s): {mean_acc*100:.1f}%")
    print("\nReminder: imaging ML is measured, not 100%. Use --test-root with held-out data for an honest score.")


if __name__ == "__main__":
    main()

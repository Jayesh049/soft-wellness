#!/usr/bin/env python3
"""
Per-disease imaging accuracy harness.

Scores each imaging disease against labeled images and reports accuracy +
confusion matrix. Writes metrics to data/imaging/<slug>/metrics.json.

Prefers the TorchScript model from train_imaging_transfer.py and falls back to the
legacy HOG+sklearn pipeline only when no TorchScript export exists. The reported
`model` field says which one produced the numbers.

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


def predict_torchscript(slug: str, data_root: Path) -> tuple[np.ndarray, np.ndarray, str] | None:
    """Score the TorchScript model from train_imaging_transfer.py, if one exists.

    Preferred over the legacy HOG+sklearn pipeline: the transfer trainer is what the
    pipeline actually trains, so evaluating the sklearn artifact would report a stale
    model's accuracy instead of the current one.
    """
    art_dir = ART_ROOT / slug
    ts_path = art_dir / "model.torchscript"
    meta_path = art_dir / "torch-meta.json"
    if not ts_path.exists() or not meta_path.exists():
        return None

    import torch  # noqa: PLC0415
    from PIL import Image  # noqa: PLC0415

    meta = json.loads(meta_path.read_text(encoding="utf-8"))
    size = int(meta.get("imageSize", 224))
    mean = np.array(meta.get("mean", [0.485, 0.456, 0.406]), dtype=np.float32)
    std = np.array(meta.get("std", [0.229, 0.224, 0.225]), dtype=np.float32)
    threshold = float(meta.get("threshold", 0.5))

    model = torch.jit.load(str(ts_path), map_location="cpu")
    model.eval()

    paths: list[Path] = []
    labels: list[int] = []
    for label, y in (("negative", 0), ("positive", 1)):
        folder = data_root / slug / label
        if not folder.is_dir():
            continue
        for p in sorted(folder.rglob("*")):
            if p.is_file() and p.suffix.lower() in {".jpg", ".jpeg", ".png", ".bmp", ".tif", ".tiff", ".webp"}:
                paths.append(p)
                labels.append(y)
    if not paths:
        return None

    probs: list[float] = []
    kept: list[int] = []
    with torch.no_grad():
        for p, y in zip(paths, labels):
            try:
                img = Image.open(p).convert("RGB").resize((size, size), Image.BILINEAR)
            except Exception:  # noqa: BLE001
                continue
            arr = (np.asarray(img, dtype=np.float32) / 255.0 - mean) / std
            tensor = torch.from_numpy(arr.transpose(2, 0, 1)).unsqueeze(0)
            logit = model(tensor).reshape(-1)[0].item()
            probs.append(1.0 / (1.0 + np.exp(-logit)))
            kept.append(y)

    if not kept:
        return None
    preds = (np.array(probs) >= threshold).astype(int)
    return preds, np.array(kept), f"torchscript:{meta.get('backbone', 'unknown')}"


def evaluate(slug: str, data_root: Path) -> dict | None:
    torch_result = predict_torchscript(slug, data_root)
    if torch_result is not None:
        preds, y, model_kind = torch_result
    else:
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
        model_kind = "sklearn:hog"

    acc = float((preds == y).mean())
    # 2x2 confusion: rows = actual (neg, pos), cols = predicted (neg, pos)
    tn = int(((y == 0) & (preds == 0)).sum())
    fp = int(((y == 0) & (preds == 1)).sum())
    fn = int(((y == 1) & (preds == 0)).sum())
    tp = int(((y == 1) & (preds == 1)).sum())
    precision = tp / (tp + fp) if (tp + fp) else 0.0
    recall = tp / (tp + fn) if (tp + fn) else 0.0

    # A metadata-only baseline travels with every score. When resolution/byte-size alone
    # separates the classes, a high accuracy reflects a source fingerprint rather than
    # pathology, and the number must not be quoted on its own.
    from check_shortcut_leakage import check as leakage_check  # noqa: PLC0415

    leak = leakage_check(slug, data_root, limit=2000)
    meta_acc = leak.get("metadataOnlyAccuracy")

    metrics = {
        "slug": slug,
        "status": "ok",
        "model": model_kind,
        "samples": int(len(y)),
        "accuracy": round(acc, 4),
        "metadataOnlyAccuracy": meta_acc,
        "sourceFingerprintRisk": leak.get("status"),
        "precision": round(precision, 4),
        "recall": round(recall, 4),
        "confusion": {"tn": tn, "fp": fp, "fn": fn, "tp": tp},
        "note": "in-sample" if data_root == (REPO / "data" / "imaging") else "held-out",
    }
    out_path = data_root / slug / "metrics.json"
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(metrics, indent=2), encoding="utf-8")
    # Always publish a copy under data/imaging/<slug> so CI artifacts have a stable path.
    published = REPO / "data" / "imaging" / slug / "metrics.json"
    published.parent.mkdir(parents=True, exist_ok=True)
    published.write_text(json.dumps(metrics, indent=2), encoding="utf-8")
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
    print(f"{'disease':22} {'acc':>7} {'prec':>7} {'recall':>7} {'n':>5} {'meta':>7}  status")
    print("-" * 78)
    rows = []
    for slug in slugs:
        m = evaluate(slug, data_root)
        if not m:
            continue
        rows.append(m)
        if m.get("status") == "ok":
            meta = m.get("metadataOnlyAccuracy")
            meta_txt = f"{meta*100:6.1f}%" if isinstance(meta, (int, float)) else f"{'—':>7}"
            note = m["note"]
            if m.get("sourceFingerprintRisk") == "suspect":
                note += " SUSPECT"
            print(
                f"{slug:22} {m['accuracy']*100:6.1f}% {m['precision']*100:6.1f}% "
                f"{m['recall']*100:6.1f}% {m['samples']:5} {meta_txt}  {note}"
            )
        else:
            print(f"{slug:22} {'—':>7} {'—':>7} {'—':>7} {'—':>5} {'—':>7}  {m['status']}")

    ok = [r for r in rows if r.get("status") == "ok"]
    if ok:
        mean_acc = float(np.mean([r["accuracy"] for r in ok]))
        print("-" * 78)
        print(f"mean accuracy across {len(ok)} trained model(s): {mean_acc*100:.1f}%")
    print(
        "\nReminder: imaging ML is measured, not 100%. The 'meta' column is the accuracy\n"
        "reachable from image metadata alone (size, greyscale, bytes). When it is close to\n"
        "the model's accuracy the model is likely separating data sources, not pathology —\n"
        "those rows are marked SUSPECT and must not be quoted as disease-detection rates."
    )


if __name__ == "__main__":
    main()

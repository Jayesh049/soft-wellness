#!/usr/bin/env python3
"""
Per-disease imaging accuracy harness.

Scores each TorchScript model (from train_imaging_transfer.py) against the
held-out images and writes, per slug:

  data/imaging-test/<slug>/predictions.csv   relative_path, file_sha256, label, probability
  data/imaging-test/<slug>/metrics.json      the numbers below, and what produced them

metrics.json records accuracy and its Wilson 95% interval, AUROC (Mann-Whitney,
ties counted one half) with a stratified bootstrap 95% interval (2000 resamples,
numpy default_rng(20261007)), sensitivity and specificity with Wilson intervals
from the exact counts, the Brier score, the expected calibration error (10
equal-width bins), the decision threshold from torch-meta.json, the
metadata-only leakage baseline, and three hashes:

  artifactSha256      the model.torchscript bytes that were scored
  metaSha256          the torch-meta.json that was used (CRLF read as LF)
  testManifestSha256  the hold-out images and labels that were scored

build_metrics_summary.py only accepts a metrics.json whose hashes match the files
on disk, and recomputes the numbers from predictions.csv in --check mode, so a
retrained model never inherits an old number and a hand-edited metrics.json fails.
The definitions live in imaging_metrics.py.

An image that cannot be opened is a hard failure: the slug gets no metrics, the
files are listed, and the run exits 1. Nothing is skipped silently.

IMPORTANT, honest expectations:
  Accuracy is measured, not guaranteed; medical-image AI cannot reach 100%.
  Evaluate on the HELD-OUT set (--test-root data/imaging-test). A run on
  data/imaging (the training images) is in-sample: it is printed but nothing is
  written, so no in-sample file ends up next to the training images.

Usage:
  python ml/scripts/eval_imaging.py --test-root data/imaging-test            # all slugs
  python ml/scripts/eval_imaging.py --test-root data/imaging-test --slug pneumonia
"""
from __future__ import annotations

import argparse
import io
import json
import math
import sys
from datetime import datetime, timezone
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
ART_ROOT = REPO / "ml" / "artifacts" / "imaging"
TRAIN_ROOT = REPO / "data" / "imaging"
sys.path.insert(0, str(Path(__file__).resolve().parent))

from imaging_metrics import (  # noqa: E402
    BOOTSTRAP_RESAMPLES,
    BOOTSTRAP_SEED,
    ECE_BINS,
    PROBABILITY_DECIMALS,
    bootstrap_auroc_ci,
    bytes_sha256,
    compute_metrics,
    file_sha256,
    list_labelled,
    manifest_sha256,
    meta_bytes_sha256,
    round_probability,
    write_predictions,
)


class UnreadableImages(Exception):
    """Hold-out images that could not be opened; the slug is not evaluated."""

    def __init__(self, slug: str, failures: list[str]):
        super().__init__(f"{slug}: {len(failures)} image(s) could not be opened")
        self.slug = slug
        self.failures = failures


def discover_slugs(data_root: Path) -> list[str]:
    if not data_root.is_dir():
        return []
    # Download caches ("_zip_cache", ".hf_cache") are not slugs.
    return sorted(d.name for d in data_root.iterdir() if d.is_dir() and not d.name.startswith(("_", ".")))


def _positive_probability(model, tensor) -> float:
    """Same reading of the model output as ml/serve_imaging/app.py."""
    import torch  # noqa: PLC0415

    logits = model(tensor)
    if logits.shape[-1] == 1:
        return float(torch.sigmoid(logits).flatten()[0].item())
    return float(torch.softmax(logits, dim=-1).flatten()[1].item())


def predict_torchscript(slug: str, data_root: Path) -> dict | None:
    """Score every hold-out image. None when there is no model or no image.

    The model and torch-meta.json are read into memory once and hashed from those
    bytes, so the recorded hashes are exactly what was scored.
    """
    art_dir = ART_ROOT / slug
    ts_path = art_dir / "model.torchscript"
    meta_path = art_dir / "torch-meta.json"
    if not ts_path.exists() or not meta_path.exists():
        return None
    entries = list_labelled(data_root, slug)
    if not entries:
        return None

    import numpy as np  # noqa: PLC0415
    import torch  # noqa: PLC0415
    from PIL import Image  # noqa: PLC0415

    model_bytes = ts_path.read_bytes()
    meta_bytes = meta_path.read_bytes()
    meta = json.loads(meta_bytes.decode("utf-8"))
    size = int(meta.get("imageSize", 224))
    mean = np.array(meta.get("mean", [0.485, 0.456, 0.406]), dtype=np.float32)
    std = np.array(meta.get("std", [0.229, 0.224, 0.225]), dtype=np.float32)
    threshold = float(meta.get("threshold", 0.5))

    model = torch.jit.load(io.BytesIO(model_bytes), map_location="cpu")
    model.eval()

    rows: list[tuple[str, str, int, float]] = []
    failures: list[str] = []
    with torch.no_grad():
        for path, rel, label in entries:
            sha = file_sha256(path)
            try:
                with Image.open(path) as im:
                    img = im.convert("RGB").resize((size, size), Image.Resampling.BILINEAR)
            except Exception as exc:  # noqa: BLE001 - listed and fatal below, never skipped
                failures.append(f"{rel}: {type(exc).__name__}: {exc}")
                continue
            arr = (np.asarray(img, dtype=np.float32) / 255.0 - mean) / std
            tensor = torch.from_numpy(arr.transpose(2, 0, 1)).unsqueeze(0)
            prob = _positive_probability(model, tensor)
            if not math.isfinite(prob):
                failures.append(f"{rel}: the model returned a non-finite probability")
                continue
            rows.append((rel, sha, label, round_probability(prob)))

    if failures:
        raise UnreadableImages(slug, failures)
    return {
        "rows": rows,
        "meta": meta,
        "threshold": threshold,
        "artifactSha256": bytes_sha256(model_bytes),
        "metaSha256": meta_bytes_sha256(meta_bytes),
    }


def _write_json(path: Path, data: dict) -> None:
    tmp = path.with_name(path.name + ".tmp")
    with tmp.open("w", encoding="utf-8", newline="\n") as f:
        f.write(json.dumps(data, indent=2) + "\n")
    tmp.replace(path)


def evaluate(slug: str, data_root: Path) -> dict:
    art_dir = ART_ROOT / slug
    ts_path = art_dir / "model.torchscript"
    if not ts_path.exists():
        return {"slug": slug, "status": "no-model", "hint": "run npm run imaging:train:transfer"}
    if not (art_dir / "torch-meta.json").exists():
        return {"slug": slug, "status": "no-model", "hint": f"{art_dir / 'torch-meta.json'} is missing"}
    if not (data_root / slug).is_dir():
        return {"slug": slug, "status": "no-data", "hint": f"no images under {data_root / slug}"}

    scored = predict_torchscript(slug, data_root)
    if scored is None:
        return {"slug": slug, "status": "no-data", "hint": f"no images under {data_root / slug}"}

    rows = scored["rows"]
    meta = scored["meta"]
    labels = [r[2] for r in rows]
    probs = [r[3] for r in rows]
    numbers = compute_metrics(labels, probs, scored["threshold"])
    in_sample = data_root.resolve() == TRAIN_ROOT.resolve()

    # A metadata-only baseline travels with every score. When resolution/byte-size alone
    # separates the classes, a high accuracy reflects a source fingerprint rather than
    # pathology, and the number must not be quoted on its own.
    from check_shortcut_leakage import check as leakage_check  # noqa: PLC0415

    leak = leakage_check(slug, data_root, limit=2000)

    metrics = {
        "slug": slug,
        "status": "ok",
        "model": f"torchscript:{meta.get('backbone', 'unknown')}",
        # What produced these numbers. The summary builder refuses a metrics.json
        # whose hashes are not the files on disk.
        "artifactSha256": scored["artifactSha256"],
        "metaSha256": scored["metaSha256"],
        "testManifestSha256": manifest_sha256((r[0], r[1], r[2]) for r in rows),
        "evaluatedAt": datetime.now(tz=timezone.utc).isoformat(timespec="seconds"),
        "samples": numbers["samples"],
        "threshold": numbers["threshold"],
        "thresholdSource": "torch-meta.json threshold, chosen on the validation split of the training tree",
        "accuracy": numbers["accuracy"],
        "accuracyCi95": numbers["accuracyCi95"],
        "sensitivity": numbers["sensitivity"],
        "sensitivityCi95": numbers["sensitivityCi95"],
        "specificity": numbers["specificity"],
        "specificityCi95": numbers["specificityCi95"],
        "auroc": numbers["auroc"],
        "aurocCi95": bootstrap_auroc_ci(labels, probs),
        "aurocBootstrap": {
            "resamples": BOOTSTRAP_RESAMPLES,
            "seed": BOOTSTRAP_SEED,
            "method": "stratified (positives then negatives, with replacement), percentile 2.5-97.5",
        },
        "brier": numbers["brier"],
        "ece": numbers["ece"],
        "eceBins": ECE_BINS,
        "precision": numbers["precision"],
        "recall": numbers["recall"],
        "confusion": numbers["confusion"],
        "metadataOnlyAccuracy": leak.get("metadataOnlyAccuracy"),
        "sourceFingerprintRisk": leak.get("status"),
        "predictionsFile": "predictions.csv",
        "probabilityDecimals": PROBABILITY_DECIMALS,
        "note": "in-sample" if in_sample else "held-out",
    }
    if in_sample:
        # Never write next to the training images: an in-sample file there is only a
        # stale number waiting to be mistaken for a held-out one.
        metrics["written"] = False
        return metrics
    out_dir = data_root / slug
    write_predictions(out_dir / "predictions.csv", rows)
    _write_json(out_dir / "metrics.json", metrics)
    metrics["written"] = True
    return metrics


def _pct(x: object) -> str:
    return f"{x * 100:6.1f}%" if isinstance(x, (int, float)) else f"{'-':>7}"


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--slug", default="")
    ap.add_argument("--test-root", default="data/imaging-test")
    args = ap.parse_args(argv)

    data_root = (REPO / args.test_root) if not Path(args.test_root).is_absolute() else Path(args.test_root)
    slugs = [args.slug] if args.slug else discover_slugs(data_root)
    if not slugs:
        print(f"No imaging data found under {data_root}", file=sys.stderr)
        return 1

    print(f"\nImaging accuracy ({data_root})")
    print(f"{'disease':22} {'acc':>7} {'auroc':>7} {'sens':>7} {'spec':>7} {'n':>5} {'meta':>7}  status")
    print("-" * 86)
    failed: list[UnreadableImages] = []
    for slug in slugs:
        try:
            m = evaluate(slug, data_root)
        except UnreadableImages as exc:
            failed.append(exc)
            print(f"{slug:22} {'-':>7} {'-':>7} {'-':>7} {'-':>7} {'-':>5} {'-':>7}  FAILED: {exc}")
            continue
        if m.get("status") == "ok":
            note = m["note"]
            if m.get("sourceFingerprintRisk") == "suspect":
                note += " SUSPECT"
            if not m.get("written"):
                note += " (not written)"
            auc = f"{m['auroc']:7.3f}" if isinstance(m.get("auroc"), (int, float)) else f"{'-':>7}"
            print(
                f"{slug:22} {_pct(m['accuracy'])} {auc} {_pct(m['sensitivity'])} "
                f"{_pct(m['specificity'])} {m['samples']:5} {_pct(m.get('metadataOnlyAccuracy'))}  {note}"
            )
        else:
            print(f"{slug:22} {'-':>7} {'-':>7} {'-':>7} {'-':>7} {'-':>5} {'-':>7}  {m['status']}")

    print(
        "\nReminder: imaging ML is measured, not 100%. The 'meta' column is the accuracy\n"
        "reachable from image metadata alone (size, greyscale, bytes). When it is close to\n"
        "the model's accuracy the model is likely separating data sources, not pathology;\n"
        "those rows are marked SUSPECT and must not be quoted as disease-detection rates.\n"
        "Next: python ml/scripts/check_duplicate_leakage.py, then python ml/scripts/build_metrics_summary.py"
    )
    if failed:
        print("\nEvaluation FAILED: these images could not be opened, so no metrics were written for their slug:", file=sys.stderr)
        for exc in failed:
            for line in exc.failures:
                print(f"  {exc.slug}/{line}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())

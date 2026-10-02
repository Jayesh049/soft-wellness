#!/usr/bin/env python3
"""
Build data/imaging-test/metrics-summary.json from measured numbers only.

Inputs, per disease slug:
  data/imaging-test/<slug>/metrics.json        written by eval_imaging.py --test-root data/imaging-test
  ml/artifacts/imaging/<slug>/model.torchscript  the artifact that was evaluated (hashed here)
  ml/artifacts/imaging/<slug>/torch-meta.json    backbone, training date, training-set leakage check
  ml/scripts/imaging_disease_config.json         which public dataset the images came from

The summary is what the API shows as accuracy and what the sidecar uses to decide
which models it may serve. Nothing in it is typed in by hand; re-run this script
after every evaluation. A model is "servable" only when:
  - metrics.json was produced by the artifact on disk (its artifactSha256 matches), and
  - neither the training set nor the held-out set is separable by image metadata
    (the worse of the two leakage verdicts is the one that counts).

Usage:
  python ml/scripts/build_metrics_summary.py            # write the summary
  python ml/scripts/build_metrics_summary.py --check    # exit 1 if the file on disk is stale
"""
from __future__ import annotations

import argparse
import hashlib
import json
import math
import sys
from datetime import datetime, timezone
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
ART_ROOT = REPO / "ml" / "artifacts" / "imaging"
TEST_ROOT = REPO / "data" / "imaging-test"
CONFIG = REPO / "ml" / "scripts" / "imaging_disease_config.json"
OUT = TEST_ROOT / "metrics-summary.json"

# Imaging slugs the API knows about. A slug with no artifact is reported as "no-model".
SLUGS = [
    "alzheimers",
    "bone-fracture",
    "brain-tumor",
    "breast-cancer",
    "cataract",
    "covid-19",
    "diabetic-retinopathy",
    "glaucoma",
    "lung-cancer",
    "pneumonia",
    "skin-cancer",
    "tuberculosis",
]

# When metadata alone gets within this margin of the model, the model has learned
# nothing beyond the source archive and must not be served.
INVALID_MARGIN = 0.02

# Leakage verdicts from best to worst. "unknown" is treated as worse than
# "suspect" because an unchecked model must not be served either.
LEAKAGE_ORDER = ["ok", "bytes-signal", "suspect", "unknown", "invalid"]
SERVABLE_LEAKAGE = ("ok", "bytes-signal")


def sha256_of(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def wilson(p: float, n: int, z: float = 1.96) -> list[float]:
    """Wilson score interval for a proportion."""
    if n <= 0:
        return [0.0, 1.0]
    denom = 1 + z * z / n
    centre = (p + z * z / (2 * n)) / denom
    half = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / denom
    return [round(max(0.0, centre - half), 4), round(min(1.0, centre + half), 4)]


def dataset_names() -> dict[str, str]:
    """slug -> comma-separated public dataset ids, from the download config."""
    try:
        cfg = json.loads(CONFIG.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return {}
    diseases = cfg.get("diseases", cfg) if isinstance(cfg, dict) else cfg
    if isinstance(diseases, dict):
        diseases = [{"slug": k, **v} for k, v in diseases.items() if isinstance(v, dict)]
    out: dict[str, str] = {}
    for d in diseases or []:
        slug = d.get("slug")
        names = [s.get("dataset") for s in d.get("sources", []) if isinstance(s, dict) and s.get("dataset")]
        if slug and names:
            out[slug] = ", ".join(dict.fromkeys(names))
    return out


def normalise_verdict(raw: object) -> str:
    return raw if raw in ("ok", "bytes-signal", "suspect") else "unknown"


def worse(a: str, b: str) -> str:
    return a if LEAKAGE_ORDER.index(a) >= LEAKAGE_ORDER.index(b) else b


def leakage_status(metrics: dict, meta: dict) -> tuple[str, str, str]:
    """(combined, heldOut, training) leakage verdicts.

    The held-out verdict comes from eval_imaging.py, the training verdict from the
    trainer's own check on the training tree. Both splits are drawn from the same
    archives, so a provenance confound found in either one applies to the model,
    and the worse verdict wins. A model that does not beat the metadata baseline
    by INVALID_MARGIN on the held-out set is invalid outright.
    """
    held_out = normalise_verdict(metrics.get("sourceFingerprintRisk"))
    training = normalise_verdict(meta.get("sourceFingerprintRisk"))
    acc = metrics.get("accuracy")
    meta_acc = metrics.get("metadataOnlyAccuracy")
    if isinstance(acc, (int, float)) and isinstance(meta_acc, (int, float)) and meta_acc >= acc - INVALID_MARGIN:
        return "invalid", held_out, training
    return worse(held_out, training), held_out, training


def build_row(slug: str, datasets: dict[str, str]) -> dict:
    art_dir = ART_ROOT / slug
    model_path = art_dir / "model.torchscript"
    meta_path = art_dir / "torch-meta.json"
    metrics_path = TEST_ROOT / slug / "metrics.json"

    if not model_path.exists():
        return {"status": "no-model", "dataset": datasets.get(slug), "note": "No transfer-learned model artifact exists."}

    meta: dict = {}
    if meta_path.exists():
        try:
            meta = json.loads(meta_path.read_text(encoding="utf-8"))
        except json.JSONDecodeError:
            meta = {}

    artifact_sha = sha256_of(model_path)
    row: dict = {
        "status": "no-holdout",
        "model": f"torchscript:{meta.get('backbone', 'unknown')}",
        "artifactSha256": artifact_sha,
        "trainedAt": meta.get("trainedAt"),
        "dataset": datasets.get(slug),
        "servable": False,
    }

    if not metrics_path.exists():
        row["note"] = "Trained, but not evaluated on a held-out set (run npm run imaging:eval:holdout)."
        return row

    try:
        metrics = json.loads(metrics_path.read_text(encoding="utf-8"))
    except json.JSONDecodeError:
        row["note"] = "metrics.json is not valid JSON."
        return row

    if metrics.get("status") != "ok" or not isinstance(metrics.get("accuracy"), (int, float)):
        row["note"] = f"Evaluation did not complete: {metrics.get('status')}."
        return row

    if metrics.get("note") == "in-sample":
        row["note"] = "metrics.json is an in-sample run on the training images; re-run the evaluation with --test-root data/imaging-test."
        return row

    evaluated_sha = metrics.get("artifactSha256")
    if not isinstance(evaluated_sha, str) or not evaluated_sha:
        row["note"] = "metrics.json does not record which artifact it scored; re-run the evaluation."
        return row
    if evaluated_sha != artifact_sha:
        row["note"] = (
            f"metrics.json scored artifact {evaluated_sha[:12]} but the artifact on disk is {artifact_sha[:12]}; "
            "the model changed since it was evaluated. Re-run the evaluation."
        )
        return row

    n = int(metrics.get("samples") or 0)
    acc = float(metrics["accuracy"])
    leakage, held_out_leakage, training_leakage = leakage_status(metrics, meta)
    notes: list[str] = []
    if leakage not in SERVABLE_LEAKAGE:
        if leakage == "invalid":
            notes.append("Image metadata alone reaches the model's accuracy, so the score is a provenance artifact.")
        elif training_leakage == "suspect" and held_out_leakage != "suspect":
            notes.append(
                "The training-set check found the classes separable by image geometry "
                f"(metadata alone {meta.get('metadataOnlyAccuracy')}); the held-out verdict '{held_out_leakage}' "
                "does not remove that confound."
            )
        elif leakage == "unknown":
            notes.append("The metadata leakage check did not run; an unchecked model is not served.")
    row.update(
        {
            "status": "measured",
            "evaluatedModel": metrics.get("model"),
            "evaluatedAt": metrics.get("evaluatedAt"),
            "samples": n,
            "accuracy": round(acc, 4),
            "ci95": wilson(acc, n),
            "precision": metrics.get("precision"),
            "recall": metrics.get("recall"),
            "confusion": metrics.get("confusion"),
            "metadataOnlyAccuracy": metrics.get("metadataOnlyAccuracy"),
            "trainingMetadataOnlyAccuracy": meta.get("metadataOnlyAccuracy"),
            "leakage": leakage,
            "leakageHeldOut": held_out_leakage,
            "leakageTraining": training_leakage,
            # Only a measured model whose accuracy is not a metadata artifact may answer.
            "servable": leakage in SERVABLE_LEAKAGE,
            "note": " ".join(notes) if notes else None,
        }
    )
    if metrics.get("model") and metrics.get("model") != row["model"]:
        row["note"] = f"metrics.json was produced by {metrics.get('model')}, not by the current artifact ({row['model']}); re-run the evaluation."
        row["servable"] = False
    return row


def build() -> dict:
    datasets = dataset_names()
    return {
        "generatedAt": datetime.now(tz=timezone.utc).isoformat(timespec="seconds"),
        "generator": "ml/scripts/build_metrics_summary.py",
        "readThisFirst": (
            "Every number comes from eval_imaging.py on data/imaging-test (held-out images never used for "
            "training), and only from a run whose artifactSha256 equals the model file on disk. ci95 is a "
            "Wilson interval. metadataOnlyAccuracy is what a decision tree reaches from file size and "
            "dimensions alone; 'leakage' is the worse of the training-set and held-out verdicts. Only "
            "'servable' models answer predictions."
        ),
        "diseases": {slug: build_row(slug, datasets) for slug in SLUGS},
    }


def stable(summary: dict) -> str:
    """The summary without its own write time, for change detection.

    evaluatedAt stays in: it is read from metrics.json, so it changes only when
    the evaluation is re-run, never on checkout or copy.
    """
    copy = dict(summary)
    copy.pop("generatedAt", None)
    return json.dumps(copy, sort_keys=True)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--check", action="store_true", help="exit 1 if the summary on disk differs from a fresh build")
    args = ap.parse_args()

    fresh = build()
    if args.check:
        try:
            on_disk = json.loads(OUT.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            print(f"{OUT} is missing or unreadable", file=sys.stderr)
            sys.exit(1)
        if stable(on_disk) != stable(fresh):
            print(f"{OUT} is stale: run python ml/scripts/build_metrics_summary.py", file=sys.stderr)
            sys.exit(1)
        print("metrics-summary.json is up to date")
        return

    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(fresh, indent=2) + "\n", encoding="utf-8")
    print(f"wrote {OUT.relative_to(REPO)}")
    print(f"{'disease':22} {'status':12} {'acc':>7} {'n':>5} {'leakage':>13}  servable")
    for slug, row in fresh["diseases"].items():
        acc = row.get("accuracy")
        print(
            f"{slug:22} {row.get('status', ''):12} "
            f"{(f'{acc * 100:6.1f}%' if isinstance(acc, (int, float)) else '      —'):>7} "
            f"{row.get('samples', '—'):>5} {row.get('leakage', '—'):>13}  {row.get('servable', False)}"
        )


if __name__ == "__main__":
    main()

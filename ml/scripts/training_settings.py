#!/usr/bin/env python3
"""The fixed Phase 4c training settings: ml/datasets/training-settings.json.

The settings were written down before any Phase 4c model was trained, one block per
imaging modality, referenced by each slug. resolve(slug) merges them in this order:

  common  ->  modalities[<modality of the slug>]  ->  slugs[<slug>].overrides

and returns one flat dict that the trainer uses as is and records in torch-meta.json
(trainingSettings, with its canonical SHA-256 as trainingSettingsSha256). The gate
(check_staged_gate.py) resolves the slug again from the file on disk and refuses a
staged model whose recorded settings differ, so a setting cannot be changed after
a hold-out number was seen without the gate noticing.

Rules enforced here, whatever the file says:
  - no vertical flip and no 90-degree rotation for chest X-rays or wrist radiographs
    (a rotation by 180 degrees is a vertical flip), nor for any modality that lists
    them under "forbidden";
  - only the augmentations the trainer knows (AUGMENTATIONS) are accepted;
  - the validation split comes from the train rows only (validation.from).

The run ledger, ml/datasets/training-runs.jsonl, holds one JSON line per event of a
split-layout training run (started, finished, failed). The trainer refuses a second
run of a slug that already finished one in this phase unless it is given a reason,
which is then shown in the model card (one training run per slug).

CPU time: estimate(slug) uses the per-image speeds measured on this laptop (the
"timing.benchmark" block) and the train rows of split.csv (or, before the slug has
a split.csv, the plan's expected count recorded in its slug block).

Usage:
  python ml/scripts/training_settings.py --slug breast-cancer      # resolved settings and time estimate
  python ml/scripts/training_settings.py --all                     # estimate for every slug
"""
from __future__ import annotations

import argparse
import copy
import hashlib
import json
import sys
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parent))
from imaging_common import REPO, DataRootError, read_split  # noqa: E402

SETTINGS_PATH = REPO / "ml" / "datasets" / "training-settings.json"
LEDGER_PATH = REPO / "ml" / "datasets" / "training-runs.jsonl"
TASK_WORDING_PATH = REPO / "ml" / "datasets" / "task-wording.json"

AUGMENTATIONS = ("horizontalFlip", "verticalFlip", "rot90", "affine", "colorJitter")
# The user's rule: never a vertical flip for chest X-rays or wrist radiographs.
NEVER_FLIP_VERTICALLY = ("chest-xray", "wrist-radiograph")
REQUIRED_KEYS = (
    "backbone",
    "weights",
    "pretrained",
    "inputSize",
    "batchSize",
    "optimiser",
    "schedule",
    "maxEpochs",
    "earlyStopping",
    "loss",
    "classWeighting",
    "validation",
    "seed",
    "threshold",
    "augmentation",
    "normalisation",
)


class SettingsError(ValueError):
    """The settings file is missing, malformed, or breaks one of the fixed rules."""


def load(path: str | Path | None = None) -> dict:
    p = Path(path or SETTINGS_PATH)
    try:
        data = json.loads(p.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise SettingsError(f"{p}: {exc}") from exc
    if not isinstance(data, dict) or data.get("schemaVersion") != 1:
        raise SettingsError(f"{p}: schemaVersion must be 1")
    for key in ("fixedAt", "common", "modalities", "slugs"):
        if key not in data:
            raise SettingsError(f"{p}: missing {key!r}")
    return data


def file_sha256(path: str | Path | None = None) -> str:
    return hashlib.sha256(Path(path or SETTINGS_PATH).read_bytes()).hexdigest()


def canonical_sha256(obj: Any) -> str:
    """SHA-256 of the JSON with sorted keys and no spaces: the same dict always hashes the same."""
    return hashlib.sha256(json.dumps(obj, sort_keys=True, separators=(",", ":")).encode("utf-8")).hexdigest()


def _merge(base: dict, over: dict) -> dict:
    out = copy.deepcopy(base)
    for k, v in over.items():
        if isinstance(v, dict) and isinstance(out.get(k), dict):
            out[k] = _merge(out[k], v)
        else:
            out[k] = copy.deepcopy(v)
    return out


def validate(resolved: dict) -> dict:
    """SettingsError unless the resolved settings keep the fixed rules (see the module docstring)."""
    slug, modality = resolved.get("slug"), resolved.get("modality")
    missing = [k for k in REQUIRED_KEYS if k not in resolved]
    if missing:
        raise SettingsError(f"{slug}: settings lack {missing}")
    aug = resolved["augmentation"]
    if not isinstance(aug, dict):
        raise SettingsError(f"{slug}: augmentation must be an object")
    unknown = [k for k in aug if k not in AUGMENTATIONS]
    if unknown:
        raise SettingsError(f"{slug}: unknown augmentation {unknown}; known: {list(AUGMENTATIONS)}")
    forbidden = set(resolved.get("forbidden") or [])
    if modality in NEVER_FLIP_VERTICALLY:
        forbidden |= {"verticalFlip", "rot90"}
    used = {k for k, v in aug.items() if v not in (None, False, 0, 0.0, {})}
    if used & forbidden:
        raise SettingsError(f"{slug}: {sorted(used & forbidden)} is forbidden for {modality} images")
    val = resolved["validation"]
    if val.get("from") != "train rows of split.csv only" or not 0 < float(val.get("fraction", 0)) < 0.5:
        raise SettingsError(f"{slug}: validation must come from the train rows of split.csv only, with 0 < fraction < 0.5")
    if resolved["threshold"].get("rule") != "youden-j-on-validation":
        raise SettingsError(f"{slug}: the threshold rule must be youden-j-on-validation")
    es = resolved["earlyStopping"]
    if es.get("metric") != "validation AUROC" or int(es.get("patience", 0)) < 1:
        raise SettingsError(f"{slug}: early stopping must watch validation AUROC with patience >= 1")
    sched = resolved["schedule"]
    if not 0 <= int(sched.get("frozenWarmupEpochs", 0)) < int(resolved["maxEpochs"]):
        raise SettingsError(f"{slug}: frozenWarmupEpochs must be below maxEpochs")
    return resolved


def resolve(slug: str, data: dict | None = None, *, path: str | Path | None = None) -> dict:
    """The flat settings of one slug (common, then its modality, then its overrides), validated."""
    data = data if data is not None else load(path)
    block = (data.get("slugs") or {}).get(slug)
    if not isinstance(block, dict):
        raise SettingsError(f"{slug}: no block in the training settings")
    modality = block.get("modality")
    mod = (data.get("modalities") or {}).get(modality)
    if not isinstance(mod, dict):
        raise SettingsError(f"{slug}: unknown modality {modality!r}")
    resolved = _merge(data["common"], {k: v for k, v in mod.items() if k not in ("why", "slugs")})
    resolved = _merge(resolved, block.get("overrides") or {})
    resolved["slug"] = slug
    resolved["modality"] = modality
    resolved["train"] = bool(block.get("train", True))
    if not resolved["train"]:
        resolved["notTrainedBecause"] = block.get("why", "")
        return resolved
    return validate(resolved)


def gate_minimum(slug: str, data: dict | None = None, *, path: str | Path | None = None) -> dict | None:
    """The fixed minimum hold-out size for a slug (gate.slugs[<slug>]), or None."""
    data = data if data is not None else load(path)
    gate = data.get("gate") or {}
    entry = (gate.get("slugs") or {}).get(slug)
    if entry is None:
        return None
    floor = int(gate.get("perClassFloor", 0))
    out = dict(entry)
    for key in ("minPositive", "minNegative"):
        out[key] = max(int(out.get(key, 0)), floor)
    return out


def load_task_wording(path: str | Path | None = None) -> dict:
    p = Path(path or TASK_WORDING_PATH)
    if not p.exists():
        return {}
    data = json.loads(p.read_text(encoding="utf-8"))
    return data.get("slugs") or {}


# ── the run ledger ──────────────────────────────────────────────────────


def read_ledger(path: str | Path | None = None) -> list[dict]:
    p = Path(path or LEDGER_PATH)
    if not p.exists():
        return []
    out = []
    for i, line in enumerate(p.read_text(encoding="utf-8").splitlines(), start=1):
        if not line.strip():
            continue
        try:
            out.append(json.loads(line))
        except json.JSONDecodeError as exc:
            raise SettingsError(f"{p}:{i}: not JSON ({exc})") from exc
    return out


def append_ledger(event: dict, path: str | Path | None = None) -> None:
    p = Path(path or LEDGER_PATH)
    p.parent.mkdir(parents=True, exist_ok=True)
    with p.open("a", encoding="utf-8", newline="\n") as f:
        f.write(json.dumps(event, sort_keys=True) + "\n")


def runs_of(slug: str, path: str | Path | None = None) -> dict[str, dict]:
    """runId -> {"started": event, "finished": event | None, "failed": event | None} for one slug."""
    runs: dict[str, dict] = {}
    for e in read_ledger(path):
        if e.get("slug") != slug or not e.get("runId"):
            continue
        r = runs.setdefault(e["runId"], {"started": None, "finished": None, "failed": None})
        if e.get("event") in r:
            r[e["event"]] = e
    return runs


def start_decision(slug: str, *, resume: bool, rerun_reason: str | None, path: str | Path | None = None) -> tuple[str, str, str | None]:
    """("start" | "resume" | "refuse", why, runId to resume or None).

    One finished run per slug: another needs a reason. A run that started and never
    finished or failed is resumed with --resume (same run), or replaced only with a reason.
    """
    runs = runs_of(slug, path)
    finished = [rid for rid, r in runs.items() if r["finished"]]
    open_runs = [rid for rid, r in runs.items() if r["started"] and not r["finished"] and not r["failed"]]
    if resume and open_runs:
        return "resume", f"continuing run {open_runs[-1]}", open_runs[-1]
    if finished and not rerun_reason:
        return "refuse", (
            f"{slug} already finished training run {finished[-1]} in this phase. One training run per slug: a second "
            "one needs --rerun-reason, which the model card shows, and never to improve a hold-out number."
        ), None
    if open_runs and not rerun_reason:
        return "refuse", (
            f"run {open_runs[-1]} of {slug} started but did not finish; continue it with --resume, or give --rerun-reason"
        ), None
    return "start", "first run" if not runs else f"another run, because: {rerun_reason}", None


# ── CPU time estimate ───────────────────────────────────────────────────


def split_train_rows(slug: str, root: str | Path | None = None) -> int | None:
    """Train rows of the slug's split.csv, or None when it has none yet."""
    try:
        return sum(1 for r in read_split(slug, root) if r.split == "train")
    except DataRootError:
        return None


def estimate(slug: str, data: dict | None = None, *, train_rows: int | None = None, root: str | Path | None = None) -> dict:
    """Expected CPU time of one training run, from the measured per-image speeds.

    Per epoch: the training part (train rows minus the validation fraction) passes
    through augmentation and a training step, the validation part through one
    forward pass. Frozen-backbone epochs use the frozen step time. The worst case runs
    every epoch up to maxEpochs; early stopping usually ends sooner.
    """
    data = data if data is not None else load()
    resolved = resolve(slug, data)
    block = data["slugs"][slug]
    if not resolved["train"]:
        return {"slug": slug, "train": False, "why": resolved.get("notTrainedBecause")}
    basis = "split.csv"
    rows = train_rows if train_rows is not None else split_train_rows(slug, root)
    if rows is None:
        rows = int((block.get("expectedTrainRows") or {}).get("rows", 0))
        basis = "plan estimate: " + str((block.get("expectedTrainRows") or {}).get("source", "unknown"))
    bench = data["timing"]["benchmark"]
    per = bench["secondsPerImage"]
    frac = float(resolved["validation"]["fraction"])
    n_val = round(rows * frac)
    n_train = rows - n_val
    val_s = n_val * (per["eval"] + per["load"])
    unfrozen = n_train * (per["unfrozenTrain"] + per["loadAugment"]) + val_s
    frozen = n_train * (per["frozenTrain"] + per["loadAugment"]) + val_s
    warm = int(resolved["schedule"]["frozenWarmupEpochs"])
    max_epochs = int(resolved["maxEpochs"])
    fixed = float(data["timing"].get("fixedOverheadSeconds", 0))
    worst = warm * frozen + (max_epochs - warm) * unfrozen + val_s + fixed
    margin = float(data["timing"].get("contentionMargin", 1.0))
    return {
        "slug": slug,
        "train": True,
        "trainRows": rows,
        "basis": basis,
        "trainPart": n_train,
        "validationPart": n_val,
        "maxEpochs": max_epochs,
        "secondsPerFrozenEpoch": round(frozen),
        "secondsPerEpoch": round(unfrozen),
        "worstCaseMinutes": round(worst / 60),
        "worstCaseMinutesWithMargin": round(worst * margin / 60),
    }


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Resolved Phase 4c training settings and CPU time estimates")
    ap.add_argument("--slug", default="")
    ap.add_argument("--all", action="store_true")
    ap.add_argument("--settings", default=None, help="default ml/datasets/training-settings.json")
    ap.add_argument("--data-root", default=None)
    args = ap.parse_args(argv)
    try:
        data = load(args.settings)
        if args.slug:
            print(json.dumps(resolve(args.slug, data), indent=2))
            print(json.dumps(estimate(args.slug, data, root=args.data_root), indent=2))
            return 0
        slugs = sorted(data["slugs"]) if args.all else []
        if not slugs:
            ap.error("give --slug or --all")
        print(f"{'slug':22} {'rows':>6} {'epoch s':>8} {'worst min':>10} {'with margin':>12}  basis")
        for s in slugs:
            e = estimate(s, data, root=args.data_root)
            if not e["train"]:
                print(f"{s:22} {'-':>6} {'-':>8} {'-':>10} {'-':>12}  not trained: {e['why']}")
                continue
            print(
                f"{s:22} {e['trainRows']:6} {e['secondsPerEpoch']:8} {e['worstCaseMinutes']:10} "
                f"{e['worstCaseMinutesWithMargin']:12}  {e['basis']}"
            )
    except SettingsError as exc:
        print(f"training settings error: {exc}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())

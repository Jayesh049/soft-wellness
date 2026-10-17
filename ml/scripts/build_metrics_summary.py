#!/usr/bin/env python3
"""
Build data/imaging-test/metrics-summary.json from measured numbers only.

Inputs, per disease slug:
  data/imaging-test/<slug>/metrics.json        written by eval_imaging.py --test-root data/imaging-test
  data/imaging-test/<slug>/predictions.csv     the per-image probabilities those numbers come from
  data/imaging-test/<slug>/duplicates.json     written by check_duplicate_leakage.py
  ml/artifacts/imaging/<slug>/model.torchscript  the artifact that was evaluated (hashed here)
  ml/artifacts/imaging/<slug>/torch-meta.json    threshold, preprocessing, training-set leakage check (hashed here)
  ml/scripts/imaging_disease_config.json         public dataset names, models withdrawn by decision, and
                                                 the pinned training-tree manifest of models trained
                                                 before torch-meta.json recorded one (legacyTrainingManifest)

The summary is what the API shows and what the sidecar uses to decide which
models it may serve. Nothing in it is typed in by hand; re-run this script after
every evaluation. A model is servable only when ALL of these hold:
  - it was measured on its hold-out (metrics.json is a held-out run with status ok),
  - the model.torchscript AND the torch-meta.json on disk are the ones evaluated
    (artifactSha256 and metaSha256 match), metrics.json used that torch-meta.json's
    threshold (the one the sidecar decides with), and predictions.csv is the
    evaluated hold-out (its manifest hash equals testManifestSha256),
  - it is not withdrawn in imaging_disease_config.json,
  - the shortcut-leakage verdict is ok or bytes-signal (the worse of the training-set
    and held-out verdicts; "invalid" when metadata alone reaches the model's accuracy),
  - the duplicate check passed on the same hold-out AND against the training images
    this model was trained on (torch-meta.json trainingManifestSha256, or the config's
    legacyTrainingManifest pin for an older model): verdict "ok" and zero
    byte-identical images across train and test.

Each row carries status ("measured", "no-model", "stale", "withdrawn"), servable,
and notServedReason (null, or "withdrawn", "leakage", "duplicates", "stale",
"not-evaluated", "no-model"). "stale" means a file changed after it was evaluated;
an evaluation that is missing, incomplete or in the format from before the hash
binding is "not-evaluated", and a duplicate check that could not decide
(inconclusive) is "not-evaluated" too, because "duplicates" tells users copies
were found. A model whose torch-meta.json already records a "suspect" training-set
check is reported as "leakage" even before it is evaluated. A withdrawn row keeps
its measured fields for audit; the app shows no number for any row that is not
servable.

Accuracy, the Wilson intervals, sensitivity, specificity, precision, recall,
AUROC, Brier, ECE and the confusion counts are recomputed from predictions.csv on
every run, at the evaluated torch-meta.json's threshold, and a metrics.json that
disagrees with its predictions.csv or with that threshold stops the build (exit 1),
so a hand-edited number can neither be written into the summary nor pass --check.
The AUROC bootstrap interval is re-checked as well when numpy is installed. The
leakage inputs (metadataOnlyAccuracy and the held-out sourceFingerprintRisk) cannot
be recomputed without the hold-out images, which are not in git: they are taken
from the evaluation run as written, and the training-set verdict from the hashed
torch-meta.json still applies. Standard library only: CI runs --check with the
system python3.

A slug promoted from its rebuilt dataset (promote_staged_model.py; "dataLayout":
"split" and "rebuilt" in imaging_disease_config.json) is checked the same way. Its
predictions.csv names each image relative to the data root
("imaging/<slug>/images/..."); those images are not in git and are never opened
here, so --check recomputes every number from predictions.csv alone, in CI too. Its
row also carries "task" (the task wording, dataset, licence and split level the app
shows) and "dataset" is the rebuilt dataset's name. A model.torchscript that is a
Git LFS pointer (a checkout without git lfs pull) stops the build with that message.

Two more rules apply to every model evaluated on its rebuilt dataset (the user's
decisions of 2026-10-08; the older folder-layout models keep the rules above). A row
is on rebuilt data when imaging_disease_config.json has a "rebuilt" record for it, or
when its own evidence says so: metrics.json or the hash-bound torch-meta.json records
"dataLayout": "split", or predictions.csv (checked against metrics.json) names its
images under imaging/<slug>/ (evaluated_on_rebuilt_data). Such a row without the
"rebuilt" record is "not-evaluated": the rules must not hang on a config field that one
edit can remove.
  - Non-disease baselines (rule 1): data/imaging-test/<slug>/baselines.json (a copy
    of <data root>/imaging/<slug>/checks/baselines.json, compute_baselines.py) must
    describe the evaluated hold-out (holdoutManifestSha256 = testManifestSha256) and
    list every standard set, computed and counted toward the strongest baseline, or
    (a set read from manifest.csv only) "not-applicable" with compute_baselines.py's
    own reason (NOT_APPLICABLE_REASON); the pixel sets always apply and always count,
    and any other entry that is not counted must say why (notCountedReason). Only
    features the model can see count toward the bar (the user's decision of
    2026-10-08): a set that holds a feature of the source file, of the photographer's
    framing or of the manifest, which the sidecar never receives, is still computed
    and recorded as a known data quirk but stays out of the bar; compute_baselines.py
    marks it "visibleToModel": false with a notCountedReason that begins
    UNSEEN_REASON_PREFIX (any other words cannot drop a standard set from the bar),
    and no counted entry may hold such a feature. The LOWER bound of the
    model's hold-out AUROC 95% interval must be above the strongest baseline's hold-out
    AUROC. The lower bound is the lower of metrics.json aurocCi95 (stratified image
    bootstrap) and clusterBootstrap.aurocCi95 (whole clusters), so the rule holds under
    either interval, and an evaluation on rebuilt data must record the cluster interval
    (check_staged_gate.py recomputes it from predictions.csv and the split.csv clusters;
    CI has no split.csv, so here it is required, not recomputed). A missing file or
    interval, or a file that breaks these conditions: "not-evaluated"; the model does
    not clear the bar: "leakage" (the app's text for it says the score can be explained
    by image or file details). The row carries "baselineRule" with the strongest
    baseline, the bound and the margin.
  - Content duplicate check (rule 2): where the 256-bit average hash cannot judge
    (duplicates.json "inconclusive", e.g. fundus photographs, template-registered
    MRI), the row is accepted only when ml/datasets/<slug>.json names a content check
    ("duplicateContentCheck": {"file": "checks/<name>.json"}) and its copy in
    data/imaging-test/<slug>/<name>.json has verdict ok (content_check_verdict). The
    row's duplicates verdict is then "ok" with "hashVerdict": "inconclusive" and
    "contentCheck" beside it; without both, "inconclusive" still fails. A content check
    the config names must be ok whatever the hash verdict. Images the content check
    itself cannot judge (content_check_coverage, e.g. same-eye.json lowStructureImages)
    are reported in contentCheck.imagesNotJudged: the user's rule accepts the check on
    its verdict, so they do not block, but they are never hidden.
promote_staged_model.py copies those files next to metrics.json; without them a
promoted rebuilt slug fails closed here.

Usage:
  python ml/scripts/build_metrics_summary.py            # write the summary
  python ml/scripts/build_metrics_summary.py --check    # exit 1 if the summary is stale or a metrics.json disagrees
"""
from __future__ import annotations

import argparse
import json
import sys
from dataclasses import dataclass
from datetime import date, datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from imaging_metrics import (  # noqa: E402
    compute_metrics,
    file_sha256,
    manifest_sha256,
    meta_sha256,
    read_predictions,
    wilson,
)

REPO = Path(__file__).resolve().parents[2]
DATASETS_DIR = REPO / "ml" / "datasets"


@dataclass(frozen=True)
class Paths:
    art_root: Path
    test_root: Path
    config: Path
    out: Path
    datasets: Path = DATASETS_DIR  # ml/datasets/<slug>.json (names a rebuilt slug's content duplicate check)


DEFAULT_PATHS = Paths(
    art_root=REPO / "ml" / "artifacts" / "imaging",
    test_root=REPO / "data" / "imaging-test",
    config=REPO / "ml" / "scripts" / "imaging_disease_config.json",
    out=REPO / "data" / "imaging-test" / "metrics-summary.json",
)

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
DUPLICATE_VERDICTS = ("ok", "leaking", "inconclusive", "not-run")

# Measured fields of a row. They are null until a bound evaluation exists. A row
# that is not servable keeps them for audit only; the app never shows them.
MEASURED_KEYS = (
    "evaluatedModel",
    "evaluatedAt",
    "samples",
    "accuracy",
    "ci95",
    "precision",
    "recall",
    "confusion",
    "auroc",
    "aurocCi95",
    "sensitivity",
    "sensitivityCi95",
    "specificity",
    "specificityCi95",
    "brier",
    "ece",
    "threshold",
    "metadataOnlyAccuracy",
    "leakageHeldOut",
)

# Metric fields every row carries (null without a bound evaluation), so the
# schema does not depend on the status.
CONTRACT_METRIC_KEYS = (
    "auroc",
    "aurocCi95",
    "sensitivity",
    "sensitivityCi95",
    "specificity",
    "specificityCi95",
    "brier",
    "ece",
    "threshold",
)

# Fields recomputed from predictions.csv and compared with metrics.json.
RECOMPUTED_KEYS = (
    "samples",
    "accuracy",
    "accuracyCi95",
    "sensitivity",
    "sensitivityCi95",
    "specificity",
    "specificityCi95",
    "precision",
    "recall",
    "auroc",
    "brier",
    "ece",
    "confusion",
)


class ConfigError(Exception):
    pass


# ── inputs ──────────────────────────────────────────────────────────────


def _config_diseases(config_path: Path) -> list[dict]:
    try:
        cfg = json.loads(config_path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise ConfigError(f"{config_path} is missing or not valid JSON: {exc}") from exc
    diseases = cfg.get("diseases", cfg) if isinstance(cfg, dict) else cfg
    if isinstance(diseases, dict):
        diseases = [{"slug": k, **v} for k, v in diseases.items() if isinstance(v, dict)]
    return [d for d in diseases or [] if isinstance(d, dict) and d.get("slug")]


def dataset_names(diseases: list[dict]) -> dict[str, str]:
    """slug -> the public dataset name: the rebuilt dataset of a promoted slug, else the download config's ids."""
    out: dict[str, str] = {}
    for d in diseases:
        rebuilt = d.get("rebuilt") if d.get("dataLayout") == "split" else None
        if isinstance(rebuilt, dict) and isinstance(rebuilt.get("dataset"), str) and rebuilt["dataset"].strip():
            out[d["slug"]] = rebuilt["dataset"].strip()
            continue
        names = [s.get("dataset") for s in d.get("sources", []) if isinstance(s, dict) and s.get("dataset")]
        if names:
            out[d["slug"]] = ", ".join(dict.fromkeys(names))
    return out


# What a promoted slug's row says about its task (promote_staged_model.py writes them
# into imaging_disease_config.json "rebuilt"). Text only, never a number, so a row
# that is not served can carry it.
TASK_KEYS = ("name", "task", "dataset", "datasetUrl", "licence", "splitLevel", "splitNote", "modelCard", "positiveLabel", "negativeLabel")


def task_wording(diseases: list[dict]) -> dict[str, dict]:
    """slug -> the task wording of a slug whose served model comes from its rebuilt dataset.

    Only for an entry configured "dataLayout": "split" with a "rebuilt" object; every
    other slug keeps the app's old wording. A rebuilt object without a name or task is
    an error: it would show a promoted model under the old, wrong task.
    """
    out: dict[str, dict] = {}
    for d in diseases:
        rebuilt = d.get("rebuilt")
        if d.get("dataLayout") != "split" or rebuilt is None:
            continue
        if not isinstance(rebuilt, dict) or not all(isinstance(rebuilt.get(k), str) and rebuilt[k].strip() for k in ("name", "task", "dataset")):
            raise ConfigError(f"{d['slug']}: 'rebuilt' must name the task (name, task, dataset) of the promoted model")
        out[d["slug"]] = {k: (rebuilt[k].strip() if isinstance(rebuilt.get(k), str) and rebuilt[k].strip() else None) for k in TASK_KEYS}
    return out


LFS_POINTER_PREFIX = b"version https://git-lfs.github.com/spec/v1"


def is_lfs_pointer(path: Path) -> bool:
    """True when the file is a Git LFS pointer (checked out without git lfs pull), not the model."""
    try:
        if path.stat().st_size > 1024:
            return False
        return path.read_bytes().startswith(LFS_POINTER_PREFIX)
    except OSError:
        return False


def withdrawn_models(diseases: list[dict]) -> dict[str, dict]:
    """slug -> {"reason", "since"} for every model withdrawn by decision.

    A malformed entry is an error rather than ignored: a withdrawal that silently
    failed to parse would put the model back in service.
    """
    out: dict[str, dict] = {}
    for d in diseases:
        w = d.get("withdrawn")
        if w is None:
            continue
        slug = d["slug"]
        if not isinstance(w, dict) or not isinstance(w.get("reason"), str) or not w["reason"].strip():
            raise ConfigError(f"{slug}: 'withdrawn' must be an object with a non-empty 'reason'")
        since = w.get("since")
        try:
            valid_since = isinstance(since, str) and len(since) == 10 and bool(date.fromisoformat(since))
        except ValueError:
            valid_since = False
        if not valid_since:
            raise ConfigError(f"{slug}: 'withdrawn.since' must be a YYYY-MM-DD date")
        out[slug] = {"reason": w["reason"].strip(), "since": since}
    return out


def _is_sha256(value: object) -> bool:
    return isinstance(value, str) and len(value) == 64 and all(c in "0123456789abcdef" for c in value)


def legacy_training_manifests(diseases: list[dict]) -> dict[str, str]:
    """slug -> pinned manifest hash of the training tree, for models whose torch-meta.json has none.

    A malformed pin is an error: ignoring it would leave the duplicate gate with
    nothing to compare and the model unservable for a reason nobody can see.
    """
    out: dict[str, str] = {}
    for d in diseases:
        pin = d.get("legacyTrainingManifest")
        if pin is None:
            continue
        sha = pin.get("sha256") if isinstance(pin, dict) else None
        if not _is_sha256(sha):
            raise ConfigError(f"{d['slug']}: 'legacyTrainingManifest.sha256' must be a lowercase SHA-256 hex digest")
        out[d["slug"]] = sha
    return out


def _read_json(path: Path) -> dict | None:
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return None
    return data if isinstance(data, dict) else None


def duplicates_status(
    test_root: Path,
    slug: str,
    test_manifest: str | None,
    meta: dict,
    legacy_manifest: str | None = None,
) -> tuple[dict, str | None]:
    """The duplicate check as the gate sees it: (summary object, note).

    A duplicates.json counts only for the hold-out that was evaluated (same manifest
    hash) and for the training images this model was trained on: torch-meta.json's
    trainingManifestSha256, or for an older model the legacyTrainingManifest pin in
    the config. check_duplicate_leakage.py compares the hold-out with data/imaging
    as it is now, so without that binding a changed training tree or a re-carved
    split (training images moved into the hold-out) would pass with 0 exact copies.
    Otherwise the check did not look at this evaluation: "not-run". With no record
    of the training images at all, it fails closed the same way.
    """
    not_run = {"verdict": "not-run", "exactCrossSplit": None, "crossRate": None, "baseRate": None}
    path = test_root / slug / "duplicates.json"
    if not path.exists():
        return not_run, "The duplicate check has not been run on this hold-out (run check_duplicate_leakage.py)."
    d = _read_json(path)
    if d is None:
        return not_run, "duplicates.json is not valid JSON."
    verdict = d.get("verdict")
    exact = d.get("exactCrossSplit")
    if verdict not in DUPLICATE_VERDICTS or not isinstance(exact, int):
        return not_run, "duplicates.json does not record a verdict and an exact cross-split count."
    obj = {
        "verdict": verdict,
        "exactCrossSplit": exact,
        "crossRate": d.get("crossRate") if isinstance(d.get("crossRate"), (int, float)) else None,
        "baseRate": d.get("baseRate") if isinstance(d.get("baseRate"), (int, float)) else None,
    }
    if test_manifest is not None and d.get("testManifestSha256") != test_manifest:
        return not_run, (
            "duplicates.json was produced on a different hold-out than the one evaluated; re-run check_duplicate_leakage.py."
        )
    trained_on = meta.get("trainingManifestSha256")
    if not isinstance(trained_on, str):
        trained_on = legacy_manifest
    if trained_on is None:
        return not_run, (
            "Neither torch-meta.json nor imaging_disease_config.json records the training images of this model, "
            "so the duplicate check cannot be tied to them."
        )
    if d.get("trainManifestSha256") != trained_on:
        return not_run, (
            "duplicates.json compared a different training tree than the one this model was trained on; "
            "re-run check_duplicate_leakage.py on that tree, or retrain."
        )
    return obj, None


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


# ── rules for models trained on rebuilt data (the user's decisions of 2026-10-08) ──
# Shared with check_staged_gate.py, so the gate before promotion and the summary after it
# apply the same rule. Standard library only (CI).

BASELINES_FILE = "baselines.json"
# The standard sets of compute_baselines.py. Each must be in baselines.json, computed or
# "not-applicable" with a reason, so a file that left one out cannot lower the bar.
REQUIRED_BASELINE_SETS = ("metadata", "size-mode", "file-size", "brightness-contrast", "sharpness", "border-framing", "slice-position")
# Lists in a content check that must be empty: pairs nobody has looked at yet.
CONTENT_CHECK_OPEN_LISTS = ("unreviewed", "notYetReviewed", "sameEyeNotMerged")
# The template-registered MRI volume check (ingest/brain-tumor.py --volumes) writes its
# verdict as a sentence; it counts as ok only when every suspect pair has a review saying
# "different patients".
VOLUME_CHECK_OK_PREFIX = "no duplicate volume"
CONTENT_CHECK_NAME = "duplicateContentCheck"
# compute_baselines.py's reason for a standard set the manifest has no field for. Only these
# words make a set "not applicable": a file cannot drop a set from the bar with any reason.
NOT_APPLICABLE_REASON = "the manifest records none of these fields for this slug"
# Sets measured on the pixels: every image has pixels, so they always apply, and the model sees
# them, so they always count.
PIXEL_BASELINE_SETS = ("brightness-contrast", "sharpness", "border-framing")
# The user's decision of 2026-10-08: only features the model can see count toward the bar. A
# standard set may stay out of it only when compute_baselines.py marks it "visibleToModel":
# false and its notCountedReason begins with these words (the set holds a feature of the source
# file, of the photographer's framing or of the manifest, which the sidecar never receives).
UNSEEN_REASON_PREFIX = "features the model never sees"


def _ci_lower(value: object) -> float | None:
    """The lower bound of a [low, high] interval, or None when it is not one."""
    if isinstance(value, list) and len(value) == 2 and isinstance(value[0], (int, float)) and not isinstance(value[0], bool):
        return float(value[0])
    return None


def evaluated_on_rebuilt_data(slug: str, metrics: dict, meta: dict, predictions_path: Path) -> bool:
    """True when the row's own evidence says it was evaluated on the rebuilt dataset (split layout).

    metrics.json or the hash-bound torch-meta.json records "dataLayout": "split", or
    predictions.csv names its images relative to the data root (imaging/<slug>/...). Any
    one is enough, so removing one field cannot take a model out of the rules for rebuilt
    data.
    """
    if metrics.get("dataLayout") == "split" or meta.get("dataLayout") == "split":
        return True
    try:
        rows = read_predictions(predictions_path)
    except (OSError, ValueError):
        return False
    prefix = f"imaging/{slug}/"
    return any(r[0].startswith(prefix) for r in rows)


def model_auroc_lower_bound(metrics: dict) -> tuple[float | None, str | None]:
    """(lower bound, where from) of the model's hold-out AUROC 95% interval for the baseline rule.

    The lower of metrics.json aurocCi95 (stratified image bootstrap) and
    clusterBootstrap.aurocCi95 (whole split.csv clusters): images of one patient are not
    independent, so the rule must hold under the cluster interval too.
    """
    found: list[tuple[float, str]] = []
    for value, where in (
        (metrics.get("aurocCi95"), "metrics.json aurocCi95 (stratified image bootstrap)"),
        ((metrics.get("clusterBootstrap") or {}).get("aurocCi95"), "metrics.json clusterBootstrap.aurocCi95 (whole clusters)"),
    ):
        if isinstance(value, list) and len(value) == 2 and isinstance(value[0], (int, float)) and not isinstance(value[0], bool):
            found.append((float(value[0]), where))
    if not found:
        return None, None
    return min(found)


def strongest_baseline(baselines: dict) -> dict | None:
    """The counted baseline with the highest hold-out AUROC, recomputed from the entries (not read from 'strongest')."""
    counted = [
        b
        for b in baselines.get("baselines") or []
        if isinstance(b, dict)
        and b.get("countsTowardStrongest") is True
        and isinstance((b.get("holdout") or {}).get("auroc"), (int, float))
    ]
    if not counted:
        return None
    best = max(counted, key=lambda b: float(b["holdout"]["auroc"]))
    return {"id": best.get("id"), "name": best.get("name"), "holdoutAuroc": float(best["holdout"]["auroc"]), "learner": best.get("learner")}


def unseen_reason(entry: dict) -> bool:
    """True when the entry stays out of the bar for the one reason the rule accepts for a standard set:
    compute_baselines.py found a feature in it that the model never sees (visibleToModel false, and the
    notCountedReason begins UNSEEN_REASON_PREFIX)."""
    reason = entry.get("notCountedReason")
    return entry.get("visibleToModel") is False and isinstance(reason, str) and reason.startswith(UNSEEN_REASON_PREFIX)


def baseline_rule(metrics: dict, baselines: dict | None, slug: str, *, split_layout: bool | None = None) -> dict:
    """Rule 1: the model's hold-out AUROC lower bound must be above the strongest non-disease baseline.

    Returns {"passed", "missing", "problems", "strongest", "modelLowerBound",
    "lowerBoundFrom", "margin", "detail"}. "problems" lists why the file cannot be used
    (another slug or hold-out, a standard set left out, not counted or marked not
    applicable without compute_baselines.py's reason, an uncounted entry without a reason,
    a counted entry that holds a feature the model never sees, a 'strongest' that disagrees
    with the entries, an evaluation on rebuilt data without the cluster interval); any
    problem fails the rule. split_layout: the evaluation was on rebuilt data (default:
    metrics.json says "dataLayout": "split").
    """
    out: dict = {"passed": False, "missing": baselines is None, "problems": [], "strongest": None, "modelLowerBound": None, "lowerBoundFrom": None, "margin": None}
    if baselines is None:
        out["detail"] = "no baselines.json (run ml/scripts/compute_baselines.py --slug " + slug + ")"
        return out
    if split_layout is None:
        split_layout = metrics.get("dataLayout") == "split"
    problems: list[str] = []
    if baselines.get("slug") != slug:
        problems.append(f"baselines.json is for {baselines.get('slug')!r}")
    data = baselines.get("data") or {}
    if data.get("holdoutManifestSha256") != metrics.get("testManifestSha256"):
        problems.append("baselines.json scored another hold-out than metrics.json (holdoutManifestSha256 differs from testManifestSha256)")
    entries = {b.get("id"): b for b in baselines.get("baselines") or [] if isinstance(b, dict)}
    for set_id in REQUIRED_BASELINE_SETS:
        b = entries.get(set_id)
        if b is None:
            problems.append(f"standard set {set_id!r} is missing")
        elif b.get("status") == "not-applicable":
            if set_id in PIXEL_BASELINE_SETS:
                problems.append(f"standard set {set_id!r} is measured on the pixels and always applies, but is marked not applicable")
            elif b.get("reason") != NOT_APPLICABLE_REASON:
                problems.append(f"standard set {set_id!r} is not applicable without compute_baselines.py's reason ({NOT_APPLICABLE_REASON!r})")
        elif b.get("status") != "computed" or not isinstance((b.get("holdout") or {}).get("auroc"), (int, float)):
            problems.append(f"standard set {set_id!r} has no hold-out AUROC")
        elif b.get("countsTowardStrongest") is not True:
            if set_id in PIXEL_BASELINE_SETS:
                problems.append(f"standard set {set_id!r} is measured on the pixels the model sees, but does not count toward the strongest baseline")
            elif not unseen_reason(b):
                problems.append(
                    f"standard set {set_id!r} does not count toward the strongest baseline (only a set with features the model never "
                    f"sees may stay out, marked visibleToModel false with compute_baselines.py's reason {UNSEEN_REASON_PREFIX!r})"
                )
    for b in baselines.get("baselines") or []:
        if not isinstance(b, dict) or b.get("status") == "not-applicable":
            continue
        if b.get("countsTowardStrongest") is True and b.get("visibleToModel") is False:
            problems.append(f"baseline {b.get('id')!r} counts toward the strongest baseline although it holds features the model never sees")
        if b.get("id") in REQUIRED_BASELINE_SETS:
            continue
        if b.get("countsTowardStrongest") is not True and not (isinstance(b.get("notCountedReason"), str) and b["notCountedReason"].strip()):
            problems.append(f"baseline {b.get('id')!r} does not count toward the strongest baseline and gives no reason (notCountedReason)")
    strongest = strongest_baseline(baselines)
    recorded = baselines.get("strongest") or {}
    if strongest is None:
        problems.append("no baseline has a hold-out AUROC")
    elif recorded.get("id") != strongest["id"] or recorded.get("holdoutAuroc") != strongest["holdoutAuroc"]:
        problems.append("baselines.json 'strongest' does not match its own entries")
    if split_layout and _ci_lower((metrics.get("clusterBootstrap") or {}).get("aurocCi95")) is None:
        problems.append("metrics.json of an evaluation on rebuilt data records no clusterBootstrap.aurocCi95 (the whole-cluster interval the rule uses)")
    lower, where = model_auroc_lower_bound(metrics)
    if lower is None:
        problems.append("metrics.json records no AUROC 95% interval")
    margin = round(lower - strongest["holdoutAuroc"], 4) if lower is not None and strongest is not None else None
    passed = not problems and lower is not None and strongest is not None and lower > strongest["holdoutAuroc"]
    out.update(passed=passed, problems=problems, strongest=strongest, modelLowerBound=lower, lowerBoundFrom=where, margin=margin)
    if problems:
        out["detail"] = "; ".join(problems)
    else:
        out["detail"] = (
            f"model AUROC lower bound {lower} ({where}) {'is above' if passed else 'is NOT above'} the strongest non-disease "
            f"baseline, {strongest['name']} at hold-out AUROC {strongest['holdoutAuroc']} (margin {margin:+.4f})"
        )
    return out


def content_check_file(dataset_config: dict | None) -> str | None:
    """The content duplicate check a slug config names: "checks/<name>.json" -> "<name>.json"; None when none or malformed."""
    named = (dataset_config or {}).get(CONTENT_CHECK_NAME)
    path = named.get("file") if isinstance(named, dict) else None
    if not isinstance(path, str) or not path.startswith("checks/") or not path.endswith(".json"):
        return None
    name = path[len("checks/") :]
    if not name or "/" in name or "\\" in name or ".." in name or name in ("duplicates.json", BASELINES_FILE):
        return None
    return name


def content_check_verdict(data: dict | None, slug: str) -> tuple[bool, str]:
    """(ok, how) for a slug-specific content duplicate check file (rule 2).

    ok when its verdict is "ok", or, for the registered-MRI volume check, when the verdict
    begins "no duplicate volume" and every duplicateSuspects pair has a review that says
    "different patients"; and no list of pairs still waiting for a look is non-empty.
    Binding to a split or manifest is checked by the caller where those files exist.
    """
    if data is None:
        return False, "missing or not valid JSON"
    if data.get("slug") not in (None, slug):
        return False, f"written for {data.get('slug')!r}"
    verdict = data.get("verdict")
    ok, how = verdict == "ok", f"verdict {verdict!r}"
    if not ok and isinstance(verdict, str) and verdict.startswith(VOLUME_CHECK_OK_PREFIX):
        suspects = [s for s in data.get("duplicateSuspects") or [] if isinstance(s, dict)]
        reviewed = {
            frozenset((r.get("a"), r.get("b"))): r.get("verdict") for r in data.get("reviewed") or [] if isinstance(r, dict)
        }
        unresolved = [s for s in suspects if reviewed.get(frozenset((s.get("a"), s.get("b")))) != "different patients"]
        ok = not unresolved
        how = (
            f"volume check: {len(suspects)} suspect pair(s), every one reviewed as different patients"
            if ok
            else f"volume check: {len(unresolved)} suspect pair(s) without a 'different patients' review"
        )
    open_items = {k: len(data[k]) for k in CONTENT_CHECK_OPEN_LISTS if isinstance(data.get(k), list) and data[k]}
    if open_items:
        ok = False
        how += f"; pairs still to review {open_items}"
    return ok, how


def content_check_coverage(data: dict | None) -> dict | None:
    """Images a content check itself says it cannot judge, or None when it judges every image.

    The same-eye search for fundus photographs records them as lowStructureImages: no vessel
    is visible, so its search cannot tell a copy from a look-alike, and only the SHA-256 and
    pHash checks of duplicates.json cover them. The user's rule 2 accepts a named check on
    its verdict, so they do not block; the gate, the summary row and the model card report
    them, so the gap is never hidden.
    """
    low = (data or {}).get("lowStructureImages")
    count = low.get("count") if isinstance(low, dict) else None
    if not isinstance(count, int) or isinstance(count, bool) or count <= 0:
        return None
    return {"field": "lowStructureImages", "imagesNotJudged": count, "byLabelCode": low.get("byLabelCode"), "note": low.get("note")}


# ── predictions.csv against metrics.json ───────────────────────────────


def _numpy_available() -> bool:
    try:
        import numpy  # noqa: F401, PLC0415
    except ImportError:
        return False
    return True


def verify_predictions(slug: str, metrics: dict, predictions_path: Path, *, bootstrap: bool) -> list[str]:
    """Problems found when metrics.json is recomputed from its predictions.csv (empty when it agrees)."""
    where = f"{slug}: "
    if not predictions_path.exists():
        return [where + f"{predictions_path.name} is missing; metrics.json cannot be checked against it"]
    try:
        rows = read_predictions(predictions_path)
    except (OSError, ValueError) as exc:
        return [where + f"predictions.csv is unreadable: {exc}"]
    problems: list[str] = []
    manifest = manifest_sha256((r[0], r[1], r[2]) for r in rows)
    if manifest != metrics.get("testManifestSha256"):
        problems.append(where + "predictions.csv lists different images or labels than metrics.json's testManifestSha256")
    threshold = metrics.get("threshold")
    if not isinstance(threshold, (int, float)):
        return problems + [where + "metrics.json does not record the decision threshold"]
    labels = [r[2] for r in rows]
    probs = [r[3] for r in rows]
    fresh = compute_metrics(labels, probs, float(threshold))
    for key in RECOMPUTED_KEYS:
        if metrics.get(key) != fresh[key]:
            problems.append(where + f"metrics.json {key}={metrics.get(key)!r} but predictions.csv gives {fresh[key]!r}")
    if bootstrap:
        from imaging_metrics import bootstrap_auroc_ci  # noqa: PLC0415

        ci = bootstrap_auroc_ci(labels, probs)
        if metrics.get("aurocCi95") != ci:
            problems.append(where + f"metrics.json aurocCi95={metrics.get('aurocCi95')!r} but predictions.csv gives {ci!r}")
    return problems


# ── rows ────────────────────────────────────────────────────────────────


def _empty_measured() -> dict:
    return {k: None for k in MEASURED_KEYS}


def meta_threshold(meta: dict) -> float | None:
    """The decision threshold the sidecar and eval_imaging.py read from torch-meta.json (default 0.5)."""
    raw = meta.get("threshold", 0.5)
    if isinstance(raw, bool):
        return None
    try:
        value = float(raw)
    except (TypeError, ValueError):
        return None
    return value if 0.0 <= value <= 1.0 else None


TRAINING_SUSPECT_NOTE = (
    "The training-set check recorded in torch-meta.json found the classes separable by image geometry, "
    "so this model is not served whatever its held-out score."
)


def build_row(
    slug: str,
    datasets: dict[str, str],
    withdrawn: dict[str, dict],
    paths: Paths,
    *,
    bootstrap: bool,
    legacy_manifests: dict[str, str] | None = None,
    tasks: dict[str, dict] | None = None,
) -> tuple[dict, list[str]]:
    """(row, integrity problems). A problem means a metrics.json disagrees with its own evidence."""
    art_dir = paths.art_root / slug
    model_path = art_dir / "model.torchscript"
    meta_path = art_dir / "torch-meta.json"
    metrics_path = paths.test_root / slug / "metrics.json"
    w = withdrawn.get(slug)

    def finish(row: dict, reason: str | None, note: str | None) -> dict:
        if w is not None:
            row["status"] = "withdrawn"
            row["withdrawn"] = dict(w)
            reason = "withdrawn"
            note = f"Withdrawn on {w['since']}: {w['reason']}" + (f" {note}" if note else "")
        row["servable"] = reason is None
        row["notServedReason"] = reason
        row["note"] = note
        if tasks and slug in tasks:
            # The promoted model's task, in words; the app shows it instead of its old wording.
            row["task"] = dict(tasks[slug])
        return row

    if not model_path.exists():
        row = {
            "status": "no-model",
            "dataset": datasets.get(slug),
            "metaSha256": None,
            "testManifestSha256": None,
            "duplicates": {"verdict": "not-run", "exactCrossSplit": None, "crossRate": None, "baseRate": None},
            **{k: None for k in CONTRACT_METRIC_KEYS},
        }
        return finish(row, "no-model", "No transfer-learned model artifact exists."), []

    meta: dict = {}
    on_disk_meta_sha = None
    if meta_path.exists():
        on_disk_meta_sha = meta_sha256(meta_path)
        meta = _read_json(meta_path) or {}

    row: dict = {
        "status": "stale",
        "model": f"torchscript:{meta.get('backbone', 'unknown')}",
        "artifactSha256": file_sha256(model_path),
        "metaSha256": None,
        "testManifestSha256": None,
        "trainedAt": meta.get("trainedAt"),
        "dataset": datasets.get(slug),
        "duplicates": {"verdict": "not-run", "exactCrossSplit": None, "crossRate": None, "baseRate": None},
        **_empty_measured(),
        "trainingMetadataOnlyAccuracy": None,
        "leakage": None,
        "leakageTraining": normalise_verdict(meta.get("sourceFingerprintRisk")),
    }

    if is_lfs_pointer(model_path):
        # A checkout without git lfs pull: the hash is the pointer's, not the model's. Stop
        # the build with a clear message instead of reporting the model as changed.
        return finish(row, "not-evaluated", "The model file here is a Git LFS pointer, not the model (run git lfs pull)."), [
            f"{slug}: {model_path} is a Git LFS pointer, not the model; run git lfs pull (CI: actions/checkout with lfs: true)"
        ]
    if not meta_path.exists() or not meta:
        return finish(row, "not-evaluated", "torch-meta.json is missing or unreadable, so the model cannot be evaluated or served."), []

    def unbound(reason: str, note: str) -> dict:
        """A row with no evaluation bound to the files on disk.

        The training-set verdict is in the torch-meta.json on disk, which is the file
        the sidecar would serve with, so a model it already flags as leaking is
        reported as "leakage" rather than as merely unevaluated or stale.
        """
        if row["leakageTraining"] == "suspect":
            return finish(row, "leakage", f"{TRAINING_SUSPECT_NOTE} {note}")
        return finish(row, reason, note)

    if not metrics_path.exists():
        return unbound("not-evaluated", "Trained, but not evaluated on a held-out set (run npm run imaging:eval:holdout)."), []
    metrics = _read_json(metrics_path)
    if metrics is None:
        return unbound("not-evaluated", "metrics.json is not valid JSON."), []
    if metrics.get("status") != "ok" or not isinstance(metrics.get("accuracy"), (int, float)):
        return unbound("not-evaluated", f"Evaluation did not complete: {metrics.get('status')}."), []
    if metrics.get("note") != "held-out":
        return unbound("not-evaluated", "metrics.json is not a held-out run; re-run the evaluation with --test-root data/imaging-test."), []

    evaluated_sha = metrics.get("artifactSha256")
    evaluated_meta = metrics.get("metaSha256")
    test_manifest = metrics.get("testManifestSha256")
    row["metaSha256"] = evaluated_meta if isinstance(evaluated_meta, str) else None
    row["testManifestSha256"] = test_manifest if isinstance(test_manifest, str) else None
    if not isinstance(evaluated_sha, str) or not isinstance(evaluated_meta, str) or not isinstance(test_manifest, str):
        # Nothing on disk changed: the evaluation is in the format from before the hash
        # binding, so it cannot be tied to these files. That is "not evaluated", not
        # "the model changed after it was evaluated".
        return unbound(
            "not-evaluated",
            "metrics.json does not record the artifact, torch-meta.json and hold-out hashes it was produced with "
            "(it predates that binding); re-run the evaluation.",
        ), []
    if evaluated_sha != row["artifactSha256"]:
        return unbound(
            "stale",
            f"metrics.json scored artifact {evaluated_sha[:12]} but the artifact on disk is {row['artifactSha256'][:12]}; "
            "the model changed since it was evaluated. Re-run the evaluation.",
        ), []
    if evaluated_meta != on_disk_meta_sha:
        return unbound(
            "stale",
            f"metrics.json used torch-meta.json {evaluated_meta[:12]} but the file on disk is {on_disk_meta_sha[:12]}; "
            "the threshold or preprocessing may have changed since it was evaluated. Re-run the evaluation.",
        ), []
    if metrics.get("model") and metrics.get("model") != row["model"]:
        return unbound(
            "stale",
            f"metrics.json was produced by {metrics.get('model')}, not by the current artifact ({row['model']}); re-run the evaluation.",
        ), []

    # The sidecar decides with torch-meta.json's threshold, and eval_imaging.py records
    # exactly that one. A metrics.json at any other cutoff (picked on the hold-out, or
    # edited) recomputes cleanly from predictions.csv but describes a model that is not
    # the one served, so it is refused like any other disagreement.
    served_threshold = meta_threshold(meta)
    if served_threshold is None or metrics.get("threshold") != served_threshold:
        problem = (
            f"{slug}: metrics.json threshold={metrics.get('threshold')!r} but the evaluated torch-meta.json "
            f"threshold is {meta.get('threshold', 0.5)!r}; the numbers must be measured at the threshold the model is served with"
        )
        return finish(row, "stale", "metrics.json was not measured at the torch-meta.json threshold; re-run the evaluation."), [problem]

    problems = verify_predictions(slug, metrics, paths.test_root / slug / "predictions.csv", bootstrap=bootstrap)
    if problems:
        return finish(row, "stale", "metrics.json disagrees with its predictions.csv; re-run the evaluation."), problems

    confusion = metrics.get("confusion") or {}
    n = int(metrics.get("samples") or 0)
    correct = int(confusion.get("tp", 0)) + int(confusion.get("tn", 0))
    leakage, held_out_leakage, training_leakage = leakage_status(metrics, meta)
    duplicates, dup_note = duplicates_status(
        paths.test_root, slug, test_manifest, meta, (legacy_manifests or {}).get(slug)
    )
    row.update(
        {
            "status": "measured",
            "duplicates": duplicates,
            "evaluatedModel": metrics.get("model"),
            "evaluatedAt": metrics.get("evaluatedAt"),
            "samples": n,
            "accuracy": metrics["accuracy"],
            # Wilson interval from the exact count of correct images, not from the rounded accuracy.
            "ci95": wilson(correct, n),
            "precision": metrics.get("precision"),
            "recall": metrics.get("recall"),
            "confusion": confusion,
            "auroc": metrics.get("auroc"),
            "aurocCi95": metrics.get("aurocCi95"),
            "sensitivity": metrics.get("sensitivity"),
            "sensitivityCi95": metrics.get("sensitivityCi95"),
            "specificity": metrics.get("specificity"),
            "specificityCi95": metrics.get("specificityCi95"),
            "brier": metrics.get("brier"),
            "ece": metrics.get("ece"),
            "threshold": metrics.get("threshold"),
            "metadataOnlyAccuracy": metrics.get("metadataOnlyAccuracy"),
            "trainingMetadataOnlyAccuracy": meta.get("metadataOnlyAccuracy"),
            "leakage": leakage,
            "leakageHeldOut": held_out_leakage,
            "leakageTraining": training_leakage,
        }
    )

    if leakage == "unknown" and "suspect" not in (held_out_leakage, training_leakage):
        # A check that did not run is "not evaluated"; when the other one already found
        # a leak, the known leak is the reason given (the branch below).
        return finish(row, "not-evaluated", "The metadata leakage check did not run; an unchecked model is not served."), []
    if leakage not in SERVABLE_LEAKAGE:
        if leakage == "invalid":
            note = "Image metadata alone reaches the model's accuracy, so the score is a provenance artifact."
        elif training_leakage == "suspect" and held_out_leakage != "suspect":
            # No number in a note: notes can reach a user, and this row is not servable.
            note = (
                "The training-set check found the classes separable by image geometry; the held-out verdict "
                f"'{held_out_leakage}' does not remove that confound."
            )
        else:
            note = "Image geometry alone separates the classes, so the score reflects the source archive, not the disease."
        return finish(row, "leakage", note), []
    if duplicates["verdict"] == "not-run":
        return finish(row, "not-evaluated", dup_note or "The duplicate check has not been run on this hold-out."), []
    if duplicates["exactCrossSplit"] != 0 or duplicates["verdict"] == "leaking":
        if duplicates["exactCrossSplit"]:
            note = f"{duplicates['exactCrossSplit']} hold-out image(s) are byte-identical to training images."
        else:
            note = "Hold-out images are near-duplicates of training images above the hash's base rate."
        return finish(row, "duplicates", note), []
    rebuilt = bool(tasks) and slug in tasks
    on_rebuilt_data = rebuilt or evaluated_on_rebuilt_data(slug, metrics, meta, paths.test_root / slug / "predictions.csv")
    if on_rebuilt_data and not rebuilt:
        # Fail closed: the rules for rebuilt data must not hang on a config field one edit can remove.
        return finish(
            row,
            "not-evaluated",
            "This model was evaluated on its rebuilt dataset, but imaging_disease_config.json has no 'rebuilt' record for it "
            "(promote_staged_model.py writes one), so the rules for rebuilt data were not applied and it is not served.",
        ), []
    if on_rebuilt_data:
        # Rule 2: a content check named in the slug's config, copied next to metrics.json, must be
        # ok whatever the hash says; where the hash cannot judge (inconclusive) it decides instead.
        name = content_check_file(_read_json(paths.datasets / f"{slug}.json"))
        if name is not None:
            content = _read_json(paths.test_root / slug / name)
            ok, how = content_check_verdict(content, slug)
            if not ok:
                return finish(
                    row,
                    "not-evaluated",
                    "The content duplicate check named for this dataset is missing here or not ok, so the evaluation is incomplete.",
                ), []
            check: dict = {"file": name, "verdict": "ok", "how": how}
            coverage = content_check_coverage(content)
            if coverage is not None:
                check["imagesNotJudged"] = coverage["imagesNotJudged"]
            if duplicates["verdict"] == "inconclusive":
                duplicates = {**duplicates, "verdict": "ok", "hashVerdict": "inconclusive", "contentCheck": check}
            else:
                duplicates = {**duplicates, "contentCheck": check}
            row["duplicates"] = duplicates
    if duplicates["verdict"] != "ok":
        # Inconclusive: the check found no copy but could not rule copies out. The
        # "duplicates" text tells users copies were found, which is not true here, so
        # the evaluation counts as incomplete instead.
        return finish(
            row,
            "not-evaluated",
            "The duplicate check could not rule out copies of training images in the hold-out (inconclusive), "
            "so the evaluation is incomplete.",
        ), []
    if on_rebuilt_data:
        # Rule 1: a model trained on rebuilt data must clear the strongest non-disease baseline.
        rule = baseline_rule(metrics, _read_json(paths.test_root / slug / BASELINES_FILE), slug, split_layout=True)
        row["baselineRule"] = {k: rule[k] for k in ("passed", "strongest", "modelLowerBound", "lowerBoundFrom", "margin", "problems")}
        if rule["missing"] or rule["problems"]:
            # No number in a note: notes can reach a user, and this row is not servable.
            return finish(
                row,
                "not-evaluated",
                "The non-disease baselines were not recorded for this hold-out (baselines.json), so the evaluation is incomplete.",
            ), []
        if not rule["passed"]:
            return finish(
                row,
                "leakage",
                f"Its hold-out AUROC interval does not clear the strongest non-disease baseline ({rule['strongest']['name']}), "
                "so the score may come from image or file properties rather than the disease.",
            ), []
    return finish(row, None, None), []


def build(paths: Paths = DEFAULT_PATHS, *, bootstrap: bool | None = None) -> tuple[dict, list[str]]:
    """(summary, integrity problems)."""
    if bootstrap is None:
        bootstrap = _numpy_available()
    diseases = _config_diseases(paths.config)
    datasets = dataset_names(diseases)
    withdrawn = withdrawn_models(diseases)
    legacy = legacy_training_manifests(diseases)
    tasks = task_wording(diseases)
    rows: dict[str, dict] = {}
    problems: list[str] = []
    for slug in SLUGS:
        row, row_problems = build_row(slug, datasets, withdrawn, paths, bootstrap=bootstrap, legacy_manifests=legacy, tasks=tasks)
        rows[slug] = row
        problems.extend(row_problems)
    summary = {
        "generatedAt": datetime.now(tz=timezone.utc).isoformat(timespec="seconds"),
        "generator": "ml/scripts/build_metrics_summary.py",
        "readThisFirst": (
            "Every number comes from eval_imaging.py on data/imaging-test (held-out images never used for "
            "training). accuracy, the Wilson intervals, sensitivity, specificity, precision, recall, auroc, "
            "brier, ece and the confusion counts are recomputed here from that run's predictions.csv at the "
            "threshold of the evaluated torch-meta.json (the one the sidecar decides with), and aurocCi95 too "
            "when numpy is installed. metadataOnlyAccuracy and the held-out leakage verdict need the hold-out "
            "images, which are not in git, so they are taken from the evaluation run as written. A row is "
            "servable only when it was measured on its hold-out, the model.torchscript and torch-meta.json on "
            "disk are the ones evaluated (artifactSha256, metaSha256), it is not withdrawn, the leakage verdict "
            "is ok or bytes-signal, and the duplicate check, run against the training images the model was "
            "trained on, is ok with zero byte-identical images across train and test. notServedReason says "
            "which condition failed. ci95, sensitivityCi95 and specificityCi95 are Wilson intervals from exact "
            "counts; aurocCi95 is a stratified bootstrap (2000 resamples, seed 20261007); ece uses 10 "
            "equal-width bins. metadataOnlyAccuracy is what a decision tree reaches from file size and "
            "dimensions alone; 'leakage' is the worse of the training-set and held-out verdicts. Rows that are "
            "not servable keep their numbers for audit only; the app shows none of them."
        ),
        "diseases": rows,
    }
    return summary, problems


def stable(summary: dict) -> str:
    """The summary without its own write time, for change detection.

    evaluatedAt stays in: it is read from metrics.json, so it changes only when
    the evaluation is re-run, never on checkout or copy.
    """
    copy = dict(summary)
    copy.pop("generatedAt", None)
    return json.dumps(copy, sort_keys=True)


def _paths_from_args(args: argparse.Namespace) -> Paths:
    def resolve(value: str | None, default: Path) -> Path:
        if not value:
            return default
        p = Path(value)
        return p if p.is_absolute() else REPO / p

    test_root = resolve(args.test_root, DEFAULT_PATHS.test_root)
    return Paths(
        art_root=resolve(args.art_root, DEFAULT_PATHS.art_root),
        test_root=test_root,
        config=resolve(args.config, DEFAULT_PATHS.config),
        out=resolve(args.out, test_root / "metrics-summary.json" if args.test_root else DEFAULT_PATHS.out),
    )


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument(
        "--check",
        action="store_true",
        help="exit 1 if the summary on disk differs from a fresh build or a metrics.json disagrees with its predictions.csv",
    )
    ap.add_argument("--art-root", default=None, help="artifact root (default ml/artifacts/imaging)")
    ap.add_argument("--test-root", default=None, help="hold-out root (default data/imaging-test)")
    ap.add_argument("--config", default=None, help="disease config (default ml/scripts/imaging_disease_config.json)")
    ap.add_argument("--out", default=None, help="summary path (default <test-root>/metrics-summary.json)")
    args = ap.parse_args(argv)
    paths = _paths_from_args(args)

    try:
        fresh, problems = build(paths)
    except ConfigError as exc:
        print(f"imaging config error: {exc}", file=sys.stderr)
        return 1
    if problems:
        print("metrics.json disagrees with predictions.csv (re-run eval_imaging.py for these slugs):", file=sys.stderr)
        for p in problems:
            print(f"  {p}", file=sys.stderr)
        if not args.check:
            print(f"{paths.out} was NOT written.", file=sys.stderr)
        return 1

    if args.check:
        try:
            on_disk = json.loads(paths.out.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            print(f"{paths.out} is missing or unreadable", file=sys.stderr)
            return 1
        if stable(on_disk) != stable(fresh):
            print(f"{paths.out} is stale: run python ml/scripts/build_metrics_summary.py", file=sys.stderr)
            return 1
        bootstrap = (
            "including the AUROC bootstrap interval"
            if _numpy_available()
            else "the AUROC bootstrap interval was not rechecked: numpy is not installed"
        )
        print(f"metrics-summary.json is up to date; every metrics.json matches its predictions.csv ({bootstrap})")
        return 0

    paths.out.parent.mkdir(parents=True, exist_ok=True)
    tmp = paths.out.with_name(paths.out.name + ".tmp")
    with tmp.open("w", encoding="utf-8", newline="\n") as f:
        f.write(json.dumps(fresh, indent=2) + "\n")
    tmp.replace(paths.out)
    try:
        shown = paths.out.relative_to(REPO)
    except ValueError:
        shown = paths.out
    print(f"wrote {shown}")
    print(f"{'disease':22} {'status':10} {'acc':>7} {'auroc':>7} {'n':>5} {'leakage':>13} {'duplicates':>12}  servable / reason")
    for slug, row in fresh["diseases"].items():
        acc = row.get("accuracy")
        auc = row.get("auroc")
        n = row.get("samples")
        print(
            f"{slug:22} {row.get('status', ''):10} "
            f"{(f'{acc * 100:6.1f}%' if isinstance(acc, (int, float)) else '      -'):>7} "
            f"{(f'{auc:.3f}' if isinstance(auc, (int, float)) else '-'):>7} "
            f"{(n if isinstance(n, int) else '-'):>5} {str(row.get('leakage') or '-'):>13} "
            f"{row['duplicates']['verdict']:>12}  {row['servable']} / {row['notServedReason']}"
        )
    return 0


if __name__ == "__main__":
    sys.exit(main())

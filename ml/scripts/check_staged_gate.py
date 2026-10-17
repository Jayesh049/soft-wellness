#!/usr/bin/env python3
"""The Phase 4c serving gate for a staged model: may ml/artifacts/imaging-staging/<slug>/ be promoted?

Prints every condition with its evidence (PASS, FAIL, or INFO for facts that never
block) and exits 0 only when every gate condition passes. promote_staged_model.py
runs the same function and refuses to promote on any failure. The result is also
written to ml/artifacts/imaging-staging/<slug>/gate.json (git-ignored), which the
model card cites.

Conditions (all must pass):
  slug             not a slug that stays without a model (covid-19), and its
                   ml/datasets/<slug>.json is past "planned" / "waiting-for-access"
  staged files     model.torchscript, torch-meta.json, eval/metrics.json, eval/predictions.csv
  split            torch-meta.json was trained on this split.csv (SHA-256), and
                   split-report.json says split.csv was made from this manifest.csv
  settings         torch-meta.json trainingSettings equals the slug's block resolved
                   from ml/datasets/training-settings.json now, the file was fixed before
                   the run started, and nothing was passed on the command line
  one run          ml/datasets/training-runs.jsonl holds one finished run for the slug,
                   or several of which every run after the first was started with a
                   recorded --rerun-reason (the trainer refuses a second run without
                   one, and the model card shows the reason); the latest finished run
                   is the run named in torch-meta.json, and the staged model.torchscript
                   and torch-meta.json are the files that run recorded. A superseded
                   run never counts: its files are not the staged ones
  hold-out         metrics.json is a held-out, split-layout evaluation of this split.csv
  hash binding     metrics.json scored exactly the staged model.torchscript and
                   torch-meta.json (SHA-256), at the torch-meta.json threshold
  recompute        every number in metrics.json recomputes from predictions.csv
                   (build_metrics_summary.verify_predictions, with the AUROC bootstrap),
                   and clusterBootstrap recomputes from predictions.csv and the split.csv
                   hold-out clusters (imaging_metrics.cluster_bootstrap_ci): its AUROC lower
                   bound can decide rule 1, and CI cannot recompute it without split.csv
  re-score         the staged model re-scores a fixed sample of hold-out images to the
                   probabilities in predictions.csv (needs torch)
  hold-out files   the hold-out images on disk hash to testManifestSha256, and
                   predictions.csv lists exactly the hold-out rows of split.csv
  hold-out size    at least the minimum fixed in training-settings.json "gate"
                   (80% of the plan's expected hold-out, and a per-class floor). One
                   exception: ml/datasets/<slug>.json "holdoutMinimumException", a
                   one-off decision by the user with its date, reason, the numbers and
                   the recorded merge that caused the shortfall (holdout_minimum_exception),
                   is honoured only when it names this split.csv and these numbers, the
                   merge it names is on record (group.groupMerges with its date,
                   split.mergeGroups, split-report.json settings.merge_groups) with every
                   group on the training side, and the shortfall is at most the images
                   that merge moved to the training side (its groups not pinned to
                   training, counted from split.csv). The condition then passes with
                   EXCEPTION in its detail, an INFO line states it, gate.json records it
                   under facts.holdoutMinimumException, and the model card prints it
  duplicates       <data root>/imaging/<slug>/checks/duplicates.json: verdict ok, no
                   exact or pHash copy across the split, files equal manifest.csv,
                   same-frame check done where required, bound to this hold-out and to
                   the training images in torch-meta.json. Content check (the user's
                   rule 2 of 2026-10-08): where the 256-bit average hash cannot judge
                   (verdict "inconclusive": unrelated fundus photographs or
                   template-registered MRI slices look alike to it), the verdict is
                   accepted only when ml/datasets/<slug>.json names a slug-specific
                   content check ("duplicateContentCheck": {"file": "checks/<name>.json"},
                   e.g. checks/same-eye.json for fundus, checks/volume-duplicates.json for
                   registered MRI, where the patient key and SHA-256 cover the rest), that
                   file's verdict is ok (build_metrics_summary.content_check_verdict), and
                   it describes this data (its manifestSha256 / splitSha256 when it records
                   them; a volume check must cover every patient group of split.csv, be no
                   older than manifest.csv, and the split must be grouped by patient).
                   Otherwise "inconclusive" still fails. A content check the slug config
                   names must be ok and bound whatever the hash verdict. Images the content
                   check itself cannot judge (build_metrics_summary.content_check_coverage,
                   e.g. same-eye.json lowStructureImages: no vessel visible) do not block,
                   because the user's rule accepts the check on its verdict, but the detail
                   and an INFO line state how many there are and that only the SHA-256 and
                   pHash checks cover them.
  shortcut         checks/shortcut.json train and holdout verdicts, the held-out and
                   training verdicts in metrics.json and torch-meta.json, all ok or
                   bytes-signal; the model beats the metadata-only accuracy by more
                   than build_metrics_summary.INVALID_MARGIN; shortcut.json is newer
                   than the split
  better than      the hold-out AUROC 95% interval (metrics.json aurocCi95) lies above
  chance           0.5, when training-settings.json gate.requireAurocAboveChance is true
                   (fixed before training): a model no better than chance is not served
  non-disease      the user's rule 1 of 2026-10-08: checks/baselines.json
  baselines        (compute_baselines.py) was computed on this split.csv, manifest.csv,
                   hold-out and training images, lists every standard feature set
                   (computed and counted, except a set of facts the model never sees,
                   which stays out of the bar only with compute_baselines.py's own reason,
                   build_metrics_summary.UNSEEN_REASON_PREFIX, by the user's decision of
                   2026-10-08 that only features the model can see count; a set marked
                   not applicable must really have no field in manifest.csv,
                   compute_baselines.manifest_set_columns), no counted entry holds a
                   feature the model never sees, and the LOWER bound of the model's
                   hold-out AUROC 95% interval (the lower of aurocCi95 and
                   clusterBootstrap.aurocCi95) is above the hold-out AUROC of the
                   strongest counted baseline (build_metrics_summary.baseline_rule)
INFO lines (never block): source-geometry signals, cluster-bootstrap intervals,
failed earlier runs, images a content check cannot judge.

Usage:
  python ml/scripts/check_staged_gate.py --slug breast-cancer
  python ml/scripts/check_staged_gate.py --slug breast-cancer --json
"""
from __future__ import annotations

import argparse
import hashlib
import json
import sys
from dataclasses import asdict, dataclass
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import training_settings as ts  # noqa: E402
from build_metrics_summary import (  # noqa: E402
    BASELINES_FILE,
    INVALID_MARGIN,
    REQUIRED_BASELINE_SETS,
    SERVABLE_LEAKAGE,
    baseline_rule,
    content_check_coverage,
    content_check_file,
    content_check_verdict,
    meta_threshold,
    verify_predictions,
)
from imaging_common import (  # noqa: E402
    REPO,
    DataRootError,
    checks_dir,
    data_relative,
    imaging_data_root,
    load_dataset_config,
    manifest_csv_path,
    read_split,
    split_csv_path,
    split_labelled,
    split_report_path,
)
from imaging_metrics import cluster_bootstrap_ci, file_sha256, manifest_sha256, meta_sha256, read_predictions  # noqa: E402

STAGING_ROOT = REPO / "ml" / "artifacts" / "imaging-staging"
NO_MODEL_SLUGS = {"covid-19": "COVID-19 stays no model in this phase (the user's decision)"}
NOT_READY = ("planned", "waiting-for-access", "no-acceptable-dataset")
GATE_FILE = "gate.json"
RESCORE_SAMPLE = 24
# The hold-out minimum keys of training-settings.json gate.slugs and the split.csv counts they bound.
HOLDOUT_MINIMUM_FIELDS = (
    ("minImages", "images"),
    ("minPositive", "positive"),
    ("minNegative", "negative"),
    ("minGroups", "groups"),
    ("minPositiveGroups", "positiveGroups"),
)
# A per-slug, one-off exception to one hold-out minimum, decided by the user (ml/datasets/<slug>.json).
EXCEPTION_KEY = "holdoutMinimumException"


@dataclass
class Check:
    name: str
    passed: bool
    detail: str
    level: str = "gate"  # "gate" blocks promotion; "info" never does


class Gate:
    def __init__(self, slug: str):
        self.slug = slug
        self.checks: list[Check] = []
        self.facts: dict = {"slug": slug}

    def add(self, name: str, passed: bool, detail: str) -> bool:
        self.checks.append(Check(name, bool(passed), detail))
        return bool(passed)

    def info(self, name: str, detail: str) -> None:
        self.checks.append(Check(name, True, detail, "info"))

    @property
    def passed(self) -> bool:
        return all(c.passed for c in self.checks if c.level == "gate") and any(c.level == "gate" for c in self.checks)

    def result(self) -> dict:
        return {
            "slug": self.slug,
            "passed": self.passed,
            "checkedAt": datetime.now(tz=timezone.utc).isoformat(timespec="seconds"),
            "checks": [asdict(c) for c in self.checks],
            "facts": self.facts,
        }


def _json(path: Path) -> dict | None:
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return None
    return data if isinstance(data, dict) else None


def _sha(path: Path) -> str | None:
    return hashlib.sha256(path.read_bytes()).hexdigest() if path.exists() else None


def _when(value: object) -> datetime | None:
    if not isinstance(value, str):
        return None
    try:
        dt = datetime.fromisoformat(value)
    except ValueError:
        return None
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def _shown(path: Path) -> str:
    """A path for gate.json and the model card: relative to the repository when inside it (no user folder names)."""
    try:
        return path.resolve().relative_to(REPO.resolve()).as_posix()
    except ValueError:
        return path.name


def _rescore(slug: str, staging_root: Path, hold: list, predictions: dict[str, float]) -> tuple[bool, str]:
    """Re-score a fixed sample of the hold-out with the staged model; it must give predictions.csv's numbers."""
    try:
        import eval_imaging  # noqa: PLC0415 (imports torch lazily)
        import torch  # noqa: F401, PLC0415
    except ImportError:
        return False, "torch is not installed here, so the staged model could not re-score the hold-out sample"
    step = max(1, len(hold) // RESCORE_SAMPLE)
    sample = hold[::step][:RESCORE_SAMPLE]
    try:
        scored = eval_imaging.predict_torchscript(slug, Path("."), entries=sample, art_root=staging_root)
    except eval_imaging.UnreadableImages as exc:
        return False, f"hold-out images could not be opened: {exc.failures[:3]}"
    if scored is None:
        return False, "the staged model could not be loaded"
    diffs = [rel for rel, _, _, prob in scored["rows"] if predictions.get(rel) != prob]
    if diffs:
        return False, f"{len(diffs)} of {len(sample)} re-scored images differ from predictions.csv (first: {diffs[0]})"
    return True, f"{len(sample)} hold-out images re-scored by the staged model give exactly the probabilities in predictions.csv"


def content_check_problems(
    slug: str, dcfg: dict | None, cdir: Path, rows: list, split_sha: str | None, manifest_sha: str | None, manifest_path: Path
) -> tuple[list[str], str, str | None]:
    """Rule 2 for an "inconclusive" hash verdict: (problems, how, file name). No problem means accepted."""
    name = content_check_file(dcfg)
    if name is None:
        return [f"ml/datasets/{slug}.json names no content check (duplicateContentCheck.file 'checks/<name>.json'), so 'inconclusive' fails"], "", None
    data = _json(cdir / name)
    ok, how = content_check_verdict(data, slug)
    problems = [] if ok else [f"content check checks/{name}: {how}"]
    if data is None:
        return problems, how, name
    bound = False
    if "manifestSha256" in data:
        bound = True
        if data.get("manifestSha256") != manifest_sha:
            problems.append(f"checks/{name} was made from another manifest.csv")
    if "splitSha256" in data:
        bound = True
        if data.get("splitSha256") != split_sha:
            problems.append(f"checks/{name} was made against another split.csv")
    if isinstance(data.get("patients"), int):
        groups = len({r.group for r in rows})
        if data["patients"] != groups:
            problems.append(f"checks/{name} covers {data['patients']} patients, split.csv has {groups} groups")
        if ((dcfg or {}).get("group") or {}).get("level") != "patient":
            problems.append(f"a volume check needs a split grouped by patient (ml/datasets/{slug}.json group.level)")
        when = _when(data.get("checkedAt") or data.get("createdAt"))
        made = datetime.fromtimestamp(manifest_path.stat().st_mtime, tz=timezone.utc) if manifest_path.exists() else None
        if when is None or made is None or when < made:
            problems.append(f"checks/{name} ({data.get('checkedAt')}) is older than manifest.csv")
        bound = True
    if not bound:
        problems.append(f"checks/{name} records neither the manifest nor the split it checked, so it cannot be tied to this data")
    return problems, how, name


# The fields of metrics.json clusterBootstrap that must equal a recomputation.
CLUSTER_BOOTSTRAP_KEYS = (
    "clusters",
    "clustersByStratum",
    "resamples",
    "seed",
    "threshold",
    "accuracyCi95",
    "sensitivityCi95",
    "specificityCi95",
    "aurocCi95",
    "resamplesUsed",
)


def cluster_bootstrap_problems(slug: str, metrics: dict, predictions_path: Path, cluster_of: dict[str, str]) -> list[str]:
    """metrics.json clusterBootstrap against a recomputation from predictions.csv and the split.csv hold-out clusters.

    Its AUROC lower bound can decide rule 1 (the lower of the two bounds counts), and CI cannot
    recompute it without split.csv, so the gate does, before any promotion.
    """
    recorded = metrics.get("clusterBootstrap")
    if not isinstance(recorded, dict) or not recorded.get("aurocCi95"):
        return [f"{slug}: metrics.json records no clusterBootstrap.aurocCi95 (an evaluation on rebuilt data must; rule 1 uses its lower bound)"]
    threshold = metrics.get("threshold")
    if not isinstance(threshold, (int, float)) or isinstance(threshold, bool):
        return [f"{slug}: metrics.json records no threshold to recompute clusterBootstrap at"]
    try:
        rows = read_predictions(predictions_path)
    except (OSError, ValueError) as exc:
        return [f"{slug}: predictions.csv unreadable, so clusterBootstrap cannot be recomputed: {exc}"]
    missing = [r[0] for r in rows if r[0] not in cluster_of]
    if missing:
        return [f"{slug}: {len(missing)} predictions.csv row(s) have no split.csv hold-out cluster (first {missing[0]})"]
    fresh = cluster_bootstrap_ci([r[2] for r in rows], [r[3] for r in rows], [cluster_of[r[0]] for r in rows], float(threshold))
    fresh = json.loads(json.dumps(fresh)) if fresh is not None else {}
    differ = [k for k in CLUSTER_BOOTSTRAP_KEYS if recorded.get(k) != fresh.get(k)]
    if differ:
        shown = "; ".join(f"{k} {recorded.get(k)!r} but recomputed {fresh.get(k)!r}" for k in differ[:3])
        return [f"{slug}: metrics.json clusterBootstrap disagrees with predictions.csv and the split.csv clusters ({shown})"]
    return []


def not_applicable_problems(slug: str, root: Path, baselines: dict | None) -> list[str]:
    """A standard set that baselines.json marks not applicable must really have no field in manifest.csv."""
    if baselines is None:
        return []
    marked = [
        b.get("id")
        for b in baselines.get("baselines") or []
        if isinstance(b, dict) and b.get("id") in REQUIRED_BASELINE_SETS and b.get("status") == "not-applicable"
    ]
    if not marked:
        return []
    try:
        import compute_baselines  # noqa: PLC0415 (numpy and Pillow; only needed here)

        present = compute_baselines.manifest_set_columns(slug, root)
    except Exception as exc:  # noqa: BLE001 - any failure means the claim is unverified, so the rule fails
        return [f"the set(s) marked not applicable ({', '.join(map(str, marked))}) could not be checked against manifest.csv: {exc}"]
    return [
        f"baselines.json marks {set_id!r} not applicable, but manifest.csv has {', '.join(present[set_id])} for the training rows"
        for set_id in marked
        if present.get(set_id)
    ]


def _same_groups(listed: object, want: set[str]) -> bool:
    return isinstance(listed, list) and {str(g) for g in listed} == want


def holdout_minimum_exception(dcfg: dict | None, counts: dict, minimum: dict, rows: list, split_sha: str | None, report: dict) -> dict | None:
    """The one-off exception ml/datasets/<slug>.json records for a hold-out below a fixed minimum, checked.

    None when the config records none. Otherwise a dict for gate.json: the record (key, fixedMinimum,
    actual, shortfall, merge, imagesMovedToTraining, decidedOn, decidedBy, reason), "honoured" (True only
    when every check holds) and "problems". The checks:
      - key is one of the fixed minimum keys, and decidedOn, decidedBy and reason are given;
      - the record's numbers are these numbers: fixedMinimum equals the fixed minimum of that key and
        actual equals the count in split.csv now (a decision taken on other numbers does not carry
        over), shortfall when recorded equals fixed minus actual, and splitSha256 when recorded is
        this split.csv;
      - the merge it names (causedBy.merge) is a decided merge in group.groupMerges (with decidedOn),
        is configured in split.mergeGroups, was used by this split (split-report.json
        settings.merge_groups), and every group of it sits on the training side of split.csv;
      - the shortfall is positive and at most the images the merge moved to the training side: the
        images of its groups that are not pinned to training (split.fixedTrainGroups), counted from
        split.csv; causedBy.imagesMovedToTraining when recorded must equal that count.
    """
    entry = (dcfg or {}).get(EXCEPTION_KEY)
    if not isinstance(entry, dict):
        return None
    problems: list[str] = []
    key = entry.get("key")
    field = dict(HOLDOUT_MINIMUM_FIELDS).get(key)
    if field is None:
        problems.append(f"key {key!r} is not a hold-out minimum ({', '.join(k for k, _ in HOLDOUT_MINIMUM_FIELDS)})")
    for name in ("decidedOn", "decidedBy", "reason"):
        if not str(entry.get(name) or "").strip():
            problems.append(f"no {name} recorded")
    fixed = int(minimum.get(key, 0)) if field else None
    actual = counts.get(field) if field else None
    shortfall = fixed - actual if field and isinstance(actual, int) else None
    if field and entry.get("fixedMinimum") != fixed:
        problems.append(f"fixedMinimum {entry.get('fixedMinimum')!r} is not the fixed {key} {fixed} of training-settings.json")
    if field and entry.get("actual") != actual:
        problems.append(f"actual {entry.get('actual')!r} is not the hold-out {field} count {actual} of split.csv now")
    if entry.get("shortfall") is not None and entry.get("shortfall") != shortfall:
        problems.append(f"shortfall {entry.get('shortfall')!r} is not {fixed} - {actual}")
    if entry.get("splitSha256") and entry.get("splitSha256") != split_sha:
        problems.append("decided for another split.csv (splitSha256)")
    caused = entry.get("causedBy") if isinstance(entry.get("causedBy"), dict) else {}
    groups = caused.get("merge") if isinstance(caused.get("merge"), list) else []
    moved = None
    if not groups:
        problems.append("names no merge that caused the shortfall (causedBy.merge)")
    else:
        want = {str(g) for g in groups}
        shown = sorted(want)
        decided = [m for m in ((dcfg.get("group") or {}).get("groupMerges") or []) if isinstance(m, dict) and _same_groups(m.get("groups"), want)]
        if not decided or not str(decided[0].get("decidedOn") or "").strip():
            problems.append(f"merge {shown} is not a decided merge in group.groupMerges (with decidedOn)")
        if not any(isinstance(m, dict) and _same_groups(m.get("groups"), want) for m in (dcfg.get("split") or {}).get("mergeGroups") or []):
            problems.append(f"merge {shown} is not configured in split.mergeGroups")
        if not any(_same_groups(m, want) for m in (report.get("settings") or {}).get("merge_groups") or []):
            problems.append(f"split-report.json settings.merge_groups does not list the merge {shown}, so this split.csv was not made with it")
        sides = sorted({r.split for r in rows if r.group in want})
        if sides != ["train"]:
            problems.append(f"the merged groups {shown} sit on the {sides or 'no'} side(s) of split.csv, not all on the training side")
        pinned = {str(g) for g in (dcfg.get("split") or {}).get("fixedTrainGroups") or []}
        moved = sum(1 for r in rows if r.group in want and r.split == "train" and r.group not in pinned)
        if caused.get("imagesMovedToTraining") is not None and caused.get("imagesMovedToTraining") != moved:
            problems.append(
                f"imagesMovedToTraining {caused.get('imagesMovedToTraining')!r} is not the {moved} images of the merge's unpinned group(s) "
                "on the training side of split.csv"
            )
        if shortfall is None or shortfall <= 0:
            problems.append("no shortfall to except")
        elif shortfall > moved:
            problems.append(f"the shortfall {shortfall} is more than the {moved} images the merge moved to the training side")
    return {
        "key": key,
        "fixedMinimum": fixed,
        "actual": actual,
        "shortfall": shortfall,
        "merge": groups,
        "imagesMovedToTraining": moved,
        "decidedOn": entry.get("decidedOn"),
        "decidedBy": entry.get("decidedBy"),
        "reason": entry.get("reason"),
        "honoured": not problems,
        "problems": problems,
    }


def run_gate(
    slug: str,
    *,
    data_root: str | Path | None = None,
    staging_root: str | Path | None = None,
    settings_path: str | Path | None = None,
    ledger_path: str | Path | None = None,
    dataset_config: dict | None = None,
    rescore: bool = True,
    write: bool = True,
) -> dict:
    """Every gate condition for one staged slug; see the module docstring. Writes gate.json unless write=False."""
    g = Gate(slug)
    staging = Path(staging_root or STAGING_ROOT)
    staged = staging / slug

    def done() -> dict:
        result = g.result()
        if write and staged.is_dir():
            out = staged / GATE_FILE
            tmp = out.with_name(out.name + ".tmp")
            tmp.write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8", newline="\n")
            tmp.replace(out)
        return result

    # slug
    if slug in NO_MODEL_SLUGS:
        g.add("slug", False, NO_MODEL_SLUGS[slug])
        return done()
    dcfg = dataset_config if dataset_config is not None else load_dataset_config(slug)
    status = (dcfg or {}).get("status")
    if not g.add("slug", dcfg is not None and status not in NOT_READY, f"ml/datasets/{slug}.json status {status!r}"):
        return done()

    # staged files
    model_path, meta_path = staged / "model.torchscript", staged / "torch-meta.json"
    metrics_path, predictions_path = staged / "eval" / "metrics.json", staged / "eval" / "predictions.csv"
    missing = [p.relative_to(staging).as_posix() for p in (model_path, meta_path, metrics_path, predictions_path) if not p.exists()]
    if not g.add("staged files", not missing, "missing: " + ", ".join(missing) if missing else f"all four under {_shown(staged)}"):
        return done()
    meta, metrics = _json(meta_path) or {}, _json(metrics_path) or {}
    model_sha, meta_hash = file_sha256(model_path), meta_sha256(meta_path)
    g.facts["files"] = {
        "model.torchscript": model_sha,
        "torch-meta.json": meta_hash,
        "eval/metrics.json": _sha(metrics_path),
        "eval/predictions.csv": _sha(predictions_path),
    }

    # split
    try:
        root = imaging_data_root(data_root)
        rows = read_split(slug, root)
    except DataRootError as exc:
        g.add("split", False, str(exc))
        return done()
    split_sha = _sha(split_csv_path(slug, root))
    manifest_sha = _sha(manifest_csv_path(slug, root))
    report = _json(split_report_path(slug, root)) or {}
    trained_on = (meta.get("split") or {}).get("sha256")
    g.add(
        "split",
        meta.get("dataLayout") == "split" and trained_on == split_sha and report.get("splitSha256") == split_sha and report.get("manifestSha256") == manifest_sha,
        f"split.csv {str(split_sha)[:12]}; torch-meta.json trained on {str(trained_on)[:12]}; split-report.json split "
        f"{str(report.get('splitSha256'))[:12]} from manifest {str(report.get('manifestSha256'))[:12]} (manifest.csv now {str(manifest_sha)[:12]})",
    )
    g.facts["data"] = {"split.csv": split_sha, "manifest.csv": manifest_sha, "split-report.json": _sha(split_report_path(slug, root))}

    # settings
    try:
        resolved = ts.resolve(slug, path=settings_path)
        settings_file = ts.load(settings_path)
    except ts.SettingsError as exc:
        g.add("settings", False, str(exc))
        resolved, settings_file = None, {}
    if resolved is not None:
        recorded = meta.get("trainingSettings")
        same = recorded == resolved and meta.get("trainingSettingsSha256") == ts.canonical_sha256(resolved)
        fixed_at = _when(settings_file.get("fixedAt"))
        started = _when((meta.get("run") or {}).get("startedAt"))
        before = fixed_at is not None and started is not None and fixed_at <= started
        g.add(
            "settings",
            same and before,
            ("recorded settings equal ml/datasets/training-settings.json" if same else "torch-meta.json trainingSettings differ from the file now")
            + f"; fixed {settings_file.get('fixedAt')}, run started {(meta.get('run') or {}).get('startedAt')}",
        )
        g.facts["settingsSha256"] = ts.canonical_sha256(resolved)

    # one run
    try:
        runs = ts.runs_of(slug, ledger_path)
    except ts.SettingsError as exc:
        runs = {}
        g.add("one run", False, str(exc))
    else:
        finished = [rid for rid, r in runs.items() if r["finished"]]
        failed = [rid for rid, r in runs.items() if r["failed"]]
        run_id = (meta.get("run") or {}).get("id")
        # The ledger is append-only, so the last finished run in it is the latest. Every run after the
        # first must carry the --rerun-reason the trainer recorded when it was started; then the latest
        # supersedes the earlier ones (never the other way round) and is the only run that can count.
        latest = finished[-1] if finished else None
        event = runs[latest]["finished"] if latest else {}
        same_files = event.get("artifactSha256") == model_sha and event.get("metaSha256") == meta_hash
        reasons = {rid: str((runs[rid]["started"] or {}).get("rerunReason") or "").strip() for rid in finished[1:]}
        unreasoned = [rid for rid, why in reasons.items() if not why]
        superseded = finished[:-1]
        detail = f"{len(finished)} finished run(s) {finished} in ml/datasets/training-runs.jsonl"
        if superseded and not unreasoned:
            detail += f"; the latest, {latest}, supersedes {superseded}: each later run was started with a recorded --rerun-reason {reasons}"
        if unreasoned:
            detail += f"; {unreasoned} finished without a recorded --rerun-reason on its started line, so no run can count"
        detail += f"; torch-meta.json run {run_id}" + ("" if latest == run_id else f" is not the latest finished run {latest}")
        detail += "; " + ("the staged files are the ones that run wrote" if same_files else "the staged files are NOT the ones the latest finished run recorded")
        g.add("one run", bool(finished) and not unreasoned and latest == run_id and same_files, detail)
        if failed:
            g.info("earlier runs", f"{len(failed)} run(s) failed before finishing: {failed}")
        g.facts["runs"] = {"finished": finished, "failed": failed, "runId": run_id, "latest": latest, "superseded": superseded, "rerunReasons": reasons}

    # hold-out evaluation
    g.add(
        "hold-out",
        metrics.get("status") == "ok"
        and metrics.get("note") == "held-out"
        and metrics.get("dataLayout") == "split"
        and metrics.get("holdoutFile") == f"imaging/{slug}/split.csv",
        f"status {metrics.get('status')!r}, note {metrics.get('note')!r}, layout {metrics.get('dataLayout')!r}, hold-out {metrics.get('holdoutFile')!r}",
    )

    # hash binding
    served_threshold = meta_threshold(meta)
    g.add(
        "hash binding",
        metrics.get("artifactSha256") == model_sha
        and metrics.get("metaSha256") == meta_hash
        and served_threshold is not None
        and metrics.get("threshold") == served_threshold
        and metrics.get("model") == f"torchscript:{meta.get('backbone')}",
        f"model {model_sha[:12]} (metrics.json {str(metrics.get('artifactSha256'))[:12]}), torch-meta {meta_hash[:12]} "
        f"(metrics.json {str(metrics.get('metaSha256'))[:12]}), threshold {metrics.get('threshold')} (torch-meta {served_threshold})",
    )

    # recompute
    problems = verify_predictions(slug, metrics, predictions_path, bootstrap=True)
    problems += cluster_bootstrap_problems(
        slug, metrics, predictions_path, {data_relative(slug, r.path): r.cluster for r in rows if r.split == "holdout"}
    )
    g.add(
        "recompute",
        not problems,
        "; ".join(problems)
        if problems
        else "every number recomputes from predictions.csv, AUROC bootstrap included, and clusterBootstrap from predictions.csv and the split.csv clusters",
    )

    # hold-out files
    hold = split_labelled(slug, "holdout", root)
    hold_manifest = manifest_sha256((rel, file_sha256(p), label) for p, rel, label in hold)
    try:
        pred_rows = read_predictions(predictions_path)
    except (OSError, ValueError) as exc:
        pred_rows = []
        g.add("hold-out files", False, f"predictions.csv unreadable: {exc}")
    else:
        same_rows = {r[0] for r in pred_rows} == {rel for _, rel, _ in hold} and len(pred_rows) == len(hold)
        g.add(
            "hold-out files",
            hold_manifest == metrics.get("testManifestSha256") and same_rows,
            f"{len(hold)} hold-out rows on disk hash to {hold_manifest[:12]} (metrics.json {str(metrics.get('testManifestSha256'))[:12]}); "
            + ("predictions.csv lists exactly them" if same_rows else "predictions.csv lists other rows"),
        )

    # re-score
    if rescore and pred_rows and hold:
        ok, detail = _rescore(slug, staging, hold, {r[0]: r[3] for r in pred_rows})
        g.add("re-score", ok, detail)
    elif rescore:
        g.add("re-score", False, "no hold-out rows or predictions to re-score")

    # hold-out size
    hold_rows = [r for r in rows if r.split == "holdout"]
    counts = {
        "images": len(hold_rows),
        "positive": sum(1 for r in hold_rows if r.label == 1),
        "negative": sum(1 for r in hold_rows if r.label == 0),
        "groups": len({r.group for r in hold_rows}),
        "positiveGroups": len({r.group for r in hold_rows if r.label == 1}),
        "negativeGroups": len({r.group for r in hold_rows if r.label == 0}),
        "clusters": len({r.cluster for r in hold_rows}),
    }
    g.facts["holdout"] = counts
    minimum = ts.gate_minimum(slug, path=settings_path)
    if minimum is None:
        g.add("hold-out size", False, "no minimum is fixed for this slug in training-settings.json gate.slugs")
    else:
        short = {key: (counts[field], int(minimum.get(key, 0))) for key, field in HOLDOUT_MINIMUM_FIELDS if int(minimum.get(key, 0)) > counts[field]}
        # The user's one-off exception (ml/datasets/<slug>.json) is looked at only when something is short.
        exception = holdout_minimum_exception(dcfg, counts, minimum, rows, split_sha, report) if short else None
        excepted = exception["key"] if exception and exception["honoured"] and exception["key"] in short else None
        remaining = [f"{key} {n} < {m}" for key, (n, m) in short.items() if key != excepted]
        if exception is not None:
            g.facts[EXCEPTION_KEY] = exception
        tail = (
            f" (images {counts['images']}, positive {counts['positive']}, negative {counts['negative']}, groups {counts['groups']}; "
            f"minimum {json.dumps({k: v for k, v in minimum.items() if k.startswith('min')})}; {minimum.get('source')})"
        )
        if remaining:
            head = ", ".join(remaining)
            if exception is not None and not exception["honoured"]:
                head += f"; the exception on record in ml/datasets/{slug}.json ({EXCEPTION_KEY}) does not cover it: " + "; ".join(exception["problems"])
        elif excepted:
            n, m = short[excepted]
            head = (
                f"EXCEPTION: {excepted} {n} < {m}, accepted as a one-off by {exception['decidedBy']} on {exception['decidedOn']} "
                f"(ml/datasets/{slug}.json {EXCEPTION_KEY}): the shortfall of {exception['shortfall']} is at most the "
                f"{exception['imagesMovedToTraining']} images the recorded merge of {exception['merge']} moved to the training side "
                f"(counted from split.csv); the fixed minimum itself is unchanged. Reason on record: {exception['reason']}"
            )
        else:
            head = "at least the fixed minimum"
        g.add("hold-out size", not remaining, head + tail)
        if excepted:
            g.info(
                "hold-out size exception",
                f"{excepted} {short[excepted][0]} < {short[excepted][1]} is accepted by the user's one-off exception of {exception['decidedOn']} "
                f"(ml/datasets/{slug}.json {EXCEPTION_KEY}; gate.json facts.{EXCEPTION_KEY}); the hold-out size condition passes with it and would fail without it",
            )

    # duplicates
    cdir = checks_dir(slug, root)
    dup = _json(cdir / "duplicates.json")
    named = content_check_file(dcfg)
    g.facts["checks"] = {
        name: _sha(cdir / name)
        for name in dict.fromkeys(("duplicates.json", "shortcut.json", "same-frame.json", "metadata-probe.json", BASELINES_FILE) + ((named,) if named else ()))
    }
    if dup is None:
        g.add("duplicates", False, f"no checks/duplicates.json; run check_duplicate_leakage.py --layout split --slug {slug}")
    else:
        same_frame = dup.get("sameFrame") or {}
        sf_ok = same_frame.get("status") == "checked" or (same_frame.get("status") == "absent" and not same_frame.get("required"))
        problems = []
        if dup.get("exactCrossSplit") != 0:
            problems.append(f"exactCrossSplit {dup.get('exactCrossSplit')}")
        if dup.get("phashCrossSplit") != 0:
            problems.append(f"phashCrossSplit {dup.get('phashCrossSplit')}")
        if dup.get("manifestMismatches") != 0 or dup.get("splitMatchesManifest") is not True:
            problems.append("files or split.csv do not match manifest.csv")
        if not sf_ok:
            problems.append(f"same-frame check {same_frame.get('status')!r} (required {same_frame.get('required')})")
        if dup.get("testManifestSha256") != metrics.get("testManifestSha256"):
            problems.append("checked another hold-out than the one evaluated")
        if dup.get("trainManifestSha256") != meta.get("trainingManifestSha256"):
            problems.append("checked other training images than torch-meta.json trainingManifestSha256")
        accepted_by = None
        content_problems: list[str] = []
        how, name, coverage = "", None, None
        if named is not None or dup.get("verdict") == "inconclusive":
            # Rule 2: a named content check must be ok and bound whatever the hash says, and it
            # alone can stand in for an inconclusive hash.
            content_problems, how, name = content_check_problems(
                slug, dcfg, cdir, rows, split_sha, manifest_sha, manifest_csv_path(slug, root)
            )
            coverage = content_check_coverage(_json(cdir / name)) if name else None
        if dup.get("verdict") == "inconclusive":
            if content_problems:
                problems.append(f"verdict 'inconclusive': {dup.get('note')}")
                problems.extend(content_problems)
            else:
                accepted_by = f"checks/{name} ({how})"
        elif dup.get("verdict") != "ok":
            problems.append(f"verdict {dup.get('verdict')!r}: {dup.get('note')}")
            problems.extend(content_problems)
        else:
            problems.extend(content_problems)
        if name and not content_problems:
            g.facts["contentCheck"] = {"file": f"checks/{name}", "verdict": "ok", "how": how}
            if coverage:
                g.facts["contentCheck"]["imagesNotJudged"] = coverage["imagesNotJudged"]
                g.facts["contentCheck"]["imagesNotJudgedByLabelCode"] = coverage.get("byLabelCode")
        gap = ""
        if coverage and not content_problems:
            gap = (
                f"; PARTIAL COVERAGE: checks/{name} cannot judge {coverage['imagesNotJudged']} image(s) ({coverage['field']}, by label code "
                f"{coverage.get('byLabelCode')}); for them only the SHA-256 check and the pHash check (within {dup.get('phashMaxDistance')} "
                "bits) rule out copies"
            )
        if accepted_by and not problems:
            detail = (
                f"hash verdict inconclusive (aHash base rate {dup.get('baseRate')}: the hash cannot judge these images), accepted on the "
                f"content check named in ml/datasets/{slug}.json: {accepted_by}; 0 exact, 0 pHash copies across the split, "
                f"same-frame {same_frame.get('status')}, bound to this hold-out and training set" + gap
            )
        elif problems:
            detail = "; ".join(problems)
        else:
            detail = (
                f"ok: 0 exact, 0 pHash copies across the split, same-frame {same_frame.get('status')}, bound to this hold-out and training set"
                + (f"; the content check named in ml/datasets/{slug}.json is ok too: checks/{name} ({how})" if name else "")
                + gap
            )
        g.add("duplicates", not problems, detail)
        if coverage and not content_problems:
            g.info(
                "content check coverage",
                f"checks/{name} cannot judge {coverage['imagesNotJudged']} image(s) (by label code {coverage.get('byLabelCode')}): "
                f"{coverage.get('note')}. The user's rule 2 accepts the check on its verdict, so this does not block; it is reported "
                "so that the gap is not hidden.",
            )

    # shortcut
    sc = _json(cdir / "shortcut.json")
    if sc is None:
        g.add("shortcut", False, f"no checks/shortcut.json; run check_shortcut_leakage.py --layout split --slug {slug}")
    else:
        verdicts = {
            "shortcut.json train": (sc.get("train") or {}).get("status"),
            "shortcut.json holdout": (sc.get("holdout") or {}).get("status"),
            "metrics.json held-out": metrics.get("sourceFingerprintRisk"),
            "torch-meta.json training": meta.get("sourceFingerprintRisk"),
        }
        bad = {k: v for k, v in verdicts.items() if v not in SERVABLE_LEAKAGE}
        acc, meta_acc = metrics.get("accuracy"), metrics.get("metadataOnlyAccuracy")
        invalid = isinstance(acc, (int, float)) and isinstance(meta_acc, (int, float)) and meta_acc >= acc - INVALID_MARGIN
        fresh = (_when(sc.get("checkedAt")) or datetime.min.replace(tzinfo=timezone.utc)) >= (
            _when(report.get("createdAt")) or datetime.max.replace(tzinfo=timezone.utc)
        )
        detail = ", ".join(f"{k} {v}" for k, v in verdicts.items())
        if invalid:
            detail += f"; metadata alone reaches {meta_acc} against the model's {acc} (invalid)"
        if not fresh:
            detail += f"; shortcut.json ({sc.get('checkedAt')}) is older than the split ({report.get('createdAt')})"
        g.add("shortcut", not bad and not invalid and fresh, detail)
        signals = {
            "train": (sc.get("train") or {}).get("sourceGeometrySignal"),
            "holdout": (sc.get("holdout") or {}).get("sourceGeometrySignal"),
        }
        g.info("source geometry", f"source-geometry signal (report with any score): {signals}")

    auc_ci = metrics.get("aurocCi95")
    above = isinstance(auc_ci, list) and len(auc_ci) == 2 and isinstance(auc_ci[0], (int, float)) and auc_ci[0] > 0.5
    detail = f"AUROC 95% interval {auc_ci} {'lies above' if above else 'does NOT lie above'} 0.5 (metrics.json aurocCi95)"
    if (settings_file.get("gate") or {}).get("requireAurocAboveChance"):
        g.add("better than chance", above, detail)
    else:
        g.info("better than chance", detail + "; not a gate condition in training-settings.json")

    # non-disease baselines (rule 1)
    baselines = _json(cdir / BASELINES_FILE)
    rule = baseline_rule(metrics, baselines, slug, split_layout=True)
    binding = not_applicable_problems(slug, root, baselines)
    if baselines is not None:
        data = baselines.get("data") or {}
        for key, want, what in (
            ("splitSha256", split_sha, "split.csv"),
            ("manifestSha256", manifest_sha, "manifest.csv"),
            ("holdoutManifestSha256", hold_manifest, "the hold-out images on disk"),
            ("trainManifestSha256", meta.get("trainingManifestSha256"), "the training images in torch-meta.json"),
        ):
            if data.get(key) != want:
                binding.append(f"baselines.json was computed on other data than {what} ({key})")
    g.add("non-disease baselines", rule["passed"] and not binding, "; ".join(binding + [rule["detail"]]) if binding else rule["detail"])
    g.facts["baselines"] = {k: rule[k] for k in ("strongest", "modelLowerBound", "lowerBoundFrom", "margin", "problems")} | {"binding": binding}

    cb = metrics.get("clusterBootstrap") or {}
    if cb:
        g.info("cluster bootstrap", f"{cb.get('clusters')} clusters: AUROC {cb.get('aurocCi95')}, accuracy {cb.get('accuracyCi95')}")
    return done()


def print_result(result: dict) -> None:
    print(f"\nPhase 4c gate for the staged {result['slug']} model")
    for c in result["checks"]:
        tag = "INFO" if c["level"] == "info" else ("PASS" if c["passed"] else "FAIL")
        print(f"  {tag:4}  {c['name']}: {c['detail']}")
    failing = [c["name"] for c in result["checks"] if c["level"] == "gate" and not c["passed"]]
    print(f"\nGATE {'PASSED' if result['passed'] else 'FAILED'} for {result['slug']}" + (f": {', '.join(failing)}" if failing else ""))


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Phase 4c gate for a staged imaging model")
    ap.add_argument("--slug", required=True)
    ap.add_argument("--data-root", default=None, help="IMAGING_DATA_ROOT (default C:\\SoftWellnessData)")
    ap.add_argument("--json", action="store_true")
    args = ap.parse_args(argv)
    result = run_gate(args.slug, data_root=args.data_root)
    if args.json:
        print(json.dumps(result, indent=2))
    else:
        print_result(result)
    return 0 if result["passed"] else 1


if __name__ == "__main__":
    sys.exit(main())

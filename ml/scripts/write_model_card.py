#!/usr/bin/env python3
"""Write docs/model-cards/<slug>.md for a Phase 4c model, and docs/model-cards/README.md.

Every number in a card is copied from a file and names it: the hold-out numbers from
metrics.json (data/imaging-test/<slug>/ once promoted, else the staged
ml/artifacts/imaging-staging/<slug>/eval/), the validation numbers and settings from
torch-meta.json, the split counts from split-report.json, the leakage and duplicate
results from <data root>/imaging/<slug>/checks/, the gate from gate.json, and the
dataset facts from ml/datasets/<slug>.json. The Sources section lists each file with
its SHA-256. Nothing is typed in by hand.

The "Non-disease baselines" section (the user's rule 1 of 2026-10-08) lists every
baseline in checks/baselines.json (compute_baselines.py), the strongest one, the
model's AUROC lower bound, the margin and the verdict, computed with the same
function as the gate and the summary (build_metrics_summary.baseline_rule), and says
for each baseline whether the model can see its features and whether it counts toward
the bar (and why not, when it does not). Baselines built from features the model never
sees (the source file, the photographer's framing, the dataset's fields; the user's
decision of 2026-10-08) are listed as known data quirks beside the bar, with the
strongest of them, so that nothing the data give away is hidden.
Where the duplicate hash is inconclusive, or the slug config names a content check, the
card states rule 2: the content check the slug config names, whether its verdict is ok,
and how many images that check itself cannot judge (build_metrics_summary.
content_check_coverage).

A slug whose config has a "preCrop" block (every image was cut the same way before Phase
4b resized it, for example to the optic disc of a fundus photograph) gets an "Input crop
before the model" section: the rule and what it means at serving, and, when the config
records a look at the crops (preCrop.locatorReview), every crop that misses its target by
name, how many of them sit in the hold-out, and what was decided about them.

Under the hold-out table the card counts specificity per hold-out group of the negative
class (for example per normal-tissue patient) from predictions.csv and the split.csv
hold-out rows, so that a specificity resting on a few groups shows which group gives it
and no reader takes the pooled number for more than it is.

Where ml/scripts/holdout_subsets.py has written holdout-subsets.json next to metrics.json for
exactly this model and these predictions (its binding), the card adds "Subsets of the same
hold-out" (for brain-tumor: the z-matched AUROC, the numbers without the edge negatives, per
cohort and sensitivity by tumour size) and names that file in Sources. The split line says
when the pHash merge of near copies was off, and the duplicate line says when the pHash or
average-hash part of the check could not rule out a near copy.

The Training section names every finished run of the slug in the ledger and which one the card's
model is: a later run started with a --rerun-reason supersedes the earlier one, and the reason is
copied from the ledger. The Gate section prints the user's one-off exception to a hold-out minimum
(ml/datasets/<slug>.json holdoutMinimumException) when there is one, with the gate's verdict on it,
and Known limits restate the smaller hold-out. The Task section says where a page title differs
from the task wording on purpose (task-wording.json titleNote). A baselines.json from before
feature visibility was recorded says so under its table (no set is set aside as unseen there).
A run continued with --resume is timed from the ledger's started and finished lines, and the card
says what a resume resets (torch-meta.json run.startedAt is then the last resume); the slug config
may add trainingRunNote (the stops of that run), notIntendedNote (appended to Not intended) and
servingNote (how the sidecar turns an upload in the dataset's own format into the model's input).

A model is "served" only when it was promoted (imaging_disease_config.json "rebuilt"
names this artifact) and data/imaging-test/metrics-summary.json marks that same
artifact servable. Otherwise the card says plainly, at the top, that the model is
not served, and its numbers appear only in an Audit section. The README index shows
no number at all.

A model the user decided to keep not served (ml/datasets/<slug>.json servedDecision
{served: false, reason, decidedOn, decidedBy}) says so at the top, in words and without a
number (a reason with a digit is refused). When no evaluation of it is on record either, its
hold-out was never measured, so the card prints no number scored on the hold-out at all (not
the model's, not a baseline's, not the shortcut check's; those files are named under Sources),
labels the validation numbers as coming from the training groups only, and the Gate section
gives the hold-out size against the fixed minimum, counted from split.csv as the gate counts it.

The slug config may also add knownLimitNotes (each {note, source}, printed under Known limits),
baselineCaveats (each {note, decidedOn, decidedBy, source}, printed under the baselines verdict
beside the caveats of baselines.json) and sources[].citationCheck (how a citation was confirmed,
printed under that citation).

Usage:
  python ml/scripts/write_model_card.py --slug breast-cancer
  python ml/scripts/write_model_card.py --all        # every slug with a staged or promoted model, and the index
"""
from __future__ import annotations

import argparse
import hashlib
import json
import statistics
import sys
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import training_settings as ts  # noqa: E402
from build_metrics_summary import (  # noqa: E402
    BASELINES_FILE,
    baseline_rule,
    content_check_coverage,
    content_check_file,
    content_check_verdict,
)
from imaging_common import (  # noqa: E402
    DATASETS_DIR,
    REPO,
    DataRootError,
    checks_dir,
    data_relative,
    imaging_data_root,
    read_split,
    split_csv_path,
    split_report_path,
)
from imaging_metrics import read_predictions, wilson  # noqa: E402

# The last condition check_staged_gate.py adds. When a failed gate.json lacks it, the gate
# stopped at an early condition (slug, staged files or split) and checked nothing after it.
LAST_GATE_CONDITION = "non-disease baselines"

# Per-group specificity: every negative-class hold-out group is listed up to this many; a
# larger negative side lists the largest ones and counts the rest.
PER_GROUP_LIST_LIMIT = 12

# An epoch longer than this many times the median epoch is named in the run-time line: the
# process was paused or slowed during it, so the wall-clock time overstates the compute time.
LONG_EPOCH_FACTOR = 3

# torch-meta.json run.startedAt later than the ledger's started line by more than this many
# seconds means the run was continued with --resume (they are equal for a run never resumed).
RESUME_GAP_SECONDS = 60

# Written by ml/scripts/holdout_subsets.py next to metrics.json (staged eval/ folder, or
# data/imaging-test/<slug>/ once promoted): the hold-out subsets a slug's config asks for.
SUBSETS_FILE = "holdout-subsets.json"

class CardInputError(ValueError):
    """A card input the writer refuses to print as it stands (for example a servedDecision.reason with a number)."""


SLUGS = (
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
)


@dataclass
class CardPaths:
    staging_root: Path = REPO / "ml" / "artifacts" / "imaging-staging"
    art_root: Path = REPO / "ml" / "artifacts" / "imaging"
    test_root: Path = REPO / "data" / "imaging-test"
    config: Path = REPO / "ml" / "scripts" / "imaging_disease_config.json"
    cards_dir: Path = REPO / "docs" / "model-cards"
    datasets_dir: Path = DATASETS_DIR
    settings: Path = ts.SETTINGS_PATH
    ledger: Path = ts.LEDGER_PATH
    data_root: Path | None = None

    @property
    def summary(self) -> Path:
        return self.test_root / "metrics-summary.json"


def _json(path: Path | None) -> dict | None:
    if path is None:
        return None
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return None
    return data if isinstance(data, dict) else None


def _sha(path: Path) -> str | None:
    try:
        return hashlib.sha256(path.read_bytes()).hexdigest()
    except OSError:
        return None


def _show(path: Path) -> str:
    """A path for the card: relative to the repository, or to the data root."""
    p = path.resolve()
    try:
        return p.relative_to(REPO.resolve()).as_posix()
    except ValueError:
        pass
    for marker in ("imaging",):
        parts = p.parts
        if marker in parts:
            i = len(parts) - 1 - parts[::-1].index(marker)
            return "<data root>/" + "/".join(parts[i:])
    return p.as_posix()


def _v(x: object) -> str:
    if x is None:
        return "not recorded"
    if isinstance(x, list):
        return "[" + ", ".join(_v(i) for i in x) + "]"
    return str(x)


def _sentence(text: str | None) -> str:
    if not text:
        return ""
    t = text.strip()
    t = t[0].upper() + t[1:]
    return t if t.endswith(".") else t + "."


def _scrub(text: str) -> str:
    """Copied text (gate details) without this machine's folders: the repository path becomes relative.

    A card is meant to be committed and read by others, so no user or organisation folder name may
    appear in it, whatever an older gate.json recorded.
    """
    repo = REPO.resolve()
    for form in (str(repo), repo.as_posix()):
        for sep in ("\\", "/"):
            text = text.replace(form + sep, "")
        text = text.replace(form, ".")
    return text


def _processed(ds: dict, slug: str) -> str:
    """How the training and hold-out images were prepared, from ml/datasets/<slug>.json processing."""
    proc = ds.get("processing") or {}
    side = proc.get("longestSide")
    if not side:
        return "the dataset's images resized to 224 x 224 without keeping the aspect ratio"
    how = f", {proc['resample']}" if proc.get("resample") else ""
    return (
        f"images that Phase 4b had first processed to a longest side of {side} px{how} (ml/datasets/{slug}.json processing), "
        "then resized to 224 x 224 without keeping the aspect ratio"
    )


def _resumed_text(run: dict, run_events: dict | None) -> str | None:
    """The wall-clock time of a run that was stopped and continued with --resume, from the ledger, and what a resume resets.

    train_imaging_transfer.py sets torch-meta.json run.startedAt (and so run.durationSeconds and the ledger's
    durationSeconds) when its process starts, so after a --resume they count from the last resume only. The ledger's
    started line keeps the first start: when run.startedAt is later than it, the run was resumed at least once. None
    for a run that was never resumed (run.startedAt equals the ledger's started time for every such run).
    """
    started = ((run_events or {}).get("started") or {}).get("at")
    finished = ((run_events or {}).get("finished") or {}).get("at")
    last = run.get("startedAt")
    try:
        first_start, finish, last_start = (datetime.fromisoformat(str(x)) for x in (started, finished, last))
        gap = (last_start - first_start).total_seconds()
        span = int(round((finish - first_start).total_seconds()))
    except (TypeError, ValueError):
        return None
    if gap <= RESUME_GAP_SECONDS:
        return None
    return (
        f"{span} s of wall-clock time from the ledger's started line ({started}) to its finished line ({finished}) "
        "(ml/datasets/training-runs.jsonl), the time the run stood stopped included. The run was stopped and continued with "
        f"--resume at least once: torch-meta.json run.startedAt ({last}, also the run start quoted by the Gate section's settings "
        f"line) is the start of the last resume, so run.durationSeconds ({_v(run.get('durationSeconds'))} s, the ledger's "
        "durationSeconds too) counts from it only. At each resume train_imaging_transfer.py restarts from the last saved epoch "
        "with the AdamW optimiser state reset to zero and the DataLoader shuffle generator (seed + 2) starting again from its "
        "first draw (its checkpoint keeps the weights, the best state, the history and the python, numpy and torch random states, "
        "not those two), so the epochs after a resume are not bit-identical to an uninterrupted run and the seed alone does not "
        "reproduce these weights"
    )


def _duration(meta: dict, run_events: dict | None = None) -> str:
    """The run's wall-clock time, and every epoch far longer than the median epoch (the process was paused or slowed then).

    run_events is the ledger's {"started", "finished"} of this run (training_settings.runs_of); with it a resumed run is
    timed from the ledger and says so (_resumed_text).
    """
    run = meta.get("run") or {}
    text = _resumed_text(run, run_events) or (
        f"{_v(run.get('durationSeconds'))} s of wall-clock time from start to finish (torch-meta.json run.durationSeconds)"
    )
    secs =[(e.get("epoch"), e.get("seconds")) for e in meta.get("history") or [] if isinstance(e.get("seconds"), (int, float))]
    if len(secs) >= 3:
        median = round(statistics.median(s for _, s in secs), 2)
        long = [(e, s) for e, s in secs if median > 0 and s > LONG_EPOCH_FACTOR * median]
        if long:
            listed = ", ".join(f"epoch {e} took {s} s" for e, s in long)
            text += (
                f"; {listed}, against a median epoch of {median} s (torch-meta.json history), so the process was paused or slowed "
                f"during {'that epoch' if len(long) == 1 else 'those epochs'} (for example while the computer slept, while a disk-space "
                "guard suspended it, or while other jobs shared the CPU) and the wall-clock time overstates the compute time"
            )
    return text


def _strata_line(report: dict, report_path: Path | None, reported: str | None = None) -> str | None:
    """Hold-out clusters per stratum value (for example per scanner) from split-report.json strata.

    `reported` names where results per stratum are (the hold-out subsets file); without it the
    line says that no result per stratum is reported.
    """
    per: dict[str, int] = {}
    for key, parts in (report.get("strata") or {}).items():
        if "|" not in key or not isinstance(parts, dict):
            continue
        value = key.split("|", 1)[1]
        per[value] = per.get(value, 0) + int(parts.get("holdout") or 0)
    if len(per) < 2:
        return None
    src = _show(report_path) if report_path else "split-report.json"
    listed = ", ".join(f"{k} {n}" for k, n in sorted(per.items(), key=lambda kv: -kv[1]))
    head = f"Results per stratum are under Subsets of the same hold-out ({reported})." if reported else "No result per stratum is reported."
    # split_grouped.py counts clusters (groups after duplicate merging) per stratum, not images.
    return (
        f"- {head} Hold-out clusters per stratum ({src} strata; a cluster is one group after duplicate merging, "
        f"and split-report.json counts gives the images): {listed}. "
        "The hold-out numbers mostly describe the largest strata; a stratum with a handful of clusters says little on its own."
    )


def load_subsets(path: Path, model_sha: str | None, metrics_path: Path, predictions_path: Path) -> dict | None:
    """The hold-out subsets file (holdout_subsets.py) when it re-cuts exactly this model's metrics.json and predictions.csv."""
    data = _json(path)
    if data is None:
        return None
    bind = data.get("binding") or {}
    inputs = bind.get("inputs") or {}
    if (
        not model_sha
        or bind.get("artifactSha256") != model_sha
        or inputs.get("metrics.json") != _sha(metrics_path)
        or inputs.get("predictions.csv") != _sha(predictions_path)
    ):
        return None  # a re-cut of another evaluation says nothing about this one
    return data


def _subset_row(label: str, key: str, s: dict, src: str) -> str:
    zm = s.get("zMatched") or {}
    cb = s.get("clusterBootstrap") or {}
    return (
        f"| {label} | {_v(s.get('samples'))} ({_v(s.get('positive'))} / {_v(s.get('negative'))}) | {_v(s.get('groups'))} | {_v(s.get('auroc'))} | "
        f"{_v(cb.get('aurocCi95'))} | {_v(zm.get('auroc')) if zm else ''} | {_v(zm.get('clusterBootstrapCi95')) if zm else ''} | "
        f"{_v(s.get('sensitivity'))} {_v(s.get('sensitivityCi95'))} | {_v(s.get('specificity'))} {_v(s.get('specificityCi95'))} | "
        f"{_v(cb.get('sensitivityCi95'))} / {_v(cb.get('specificityCi95'))} | {src} {key} |"
    )


def _subsets_section(sub: dict, src: str) -> list[str]:
    """The hold-out subsets a slug's config asks for (z-matched AUROC, without edge negatives, per stratum, by lesion size)."""
    a = sub.get("allHoldout") or {}
    fields = sub.get("fields") or {}
    lines = [
        "",
        "### Subsets of the same hold-out",
        "",
        f"Re-cut from the same predictions.csv at the same threshold by ml/scripts/holdout_subsets.py ({src}); nothing was scored "
        "again and nothing was chosen on these numbers. Asked for by: " + "; ".join(sub.get("askedBy") or ["not recorded"]) + ".",
    ]
    zm = a.get("zMatched")
    if zm:
        lines += [
            "",
            f"- z-matched AUROC: {_v(zm.get('auroc'))}, patient-cluster bootstrap 95% {_v(zm.get('clusterBootstrapCi95'))}, over "
            f"{_v(zm.get('levels'))} levels and {_v(zm.get('pairs'))} positive / negative pairs ({src} allHoldout.zMatched). It compares "
            f"positive and negative images of the same level only ({fields.get('levelMeaning') or fields.get('levelField')}), where "
            f"anything that merely follows the slice position scores 0.5; the all-image AUROC is {_v(a.get('auroc'))}.",
        ]
    rows = [("All hold-out images", "allHoldout", a)]
    if isinstance(sub.get("withoutEdgeNegatives"), dict):
        rows.append(("Without the edge negatives", "withoutEdgeNegatives", sub["withoutEdgeNegatives"]))
    for value, s in (sub.get("byStratum") or {}).items():
        rows.append((f"{fields.get('strataField', 'stratum')} {value}", f"byStratum.{value}", s))
    lines += [
        "",
        "| Subset | Images (positive / negative) | Groups | AUROC | AUROC, cluster bootstrap 95% | z-matched AUROC | z-matched, cluster bootstrap 95% | "
        "Sensitivity, Wilson 95% | Specificity, Wilson 95% | Sensitivity / specificity, cluster bootstrap 95% | From |",
        "|---|---|---|---|---|---|---|---|---|---|---|",
    ]
    lines += [_subset_row(label, key, s, src) for label, key, s in rows]
    edge = sub.get("edgeNegatives")
    if isinstance(edge, dict):
        calls = "; ".join(
            f"{k} {v.get('calledPositive')} of {v.get('of')}" for k, v in (edge.get("calledPositive") or {}).items()
        )
        other = edge.get("otherNegativesCalledPositive") or {}
        lines += [
            "",
            f"- Edge negatives ({edge.get('from')}; see Known limits, label quality): {_v(edge.get('inHoldout'))} in the hold-out. Called "
            f"positive at the threshold: {calls or 'none listed'}; every other negative: {_v(other.get('calledPositive'))} of {_v(other.get('of'))} "
            f"(rate {_v(other.get('rate'))}, Wilson 95% {_v(other.get('wilson'))}) ({src} edgeNegatives).",
        ]
    size = sub.get("sizeBands")
    if isinstance(size, dict) and size.get("bands"):
        lines += [
            "",
            f"Sensitivity by lesion size ({fields.get('sizeMeaning') or size.get('field')}):",
            "",
            "| Size band | Positive images | Found | Sensitivity | Wilson 95% | Cluster bootstrap 95% | Groups | From |",
            "|---|---|---|---|---|---|---|---|",
        ]
        for i, b in enumerate(size["bands"]):
            lines.append(
                f"| {b.get('band')} | {_v(b.get('positives'))} | {_v(b.get('found'))} | {_v(b.get('sensitivity'))} | {_v(b.get('sensitivityCi95'))} | "
                f"{_v(b.get('clusterBootstrapSensitivityCi95'))} | {_v(b.get('groups'))} | {src} sizeBands.bands[{i}] |"
            )
        lines += [
            "",
            f"Missed positives: {_v(size.get('missedPositives'))}, in {_v(size.get('groupsWithAMissedPositive'))} groups; median size of a missed "
            f"positive {_v(size.get('medianSizeOfMissedPositives'))} against {_v(size.get('medianSizeOfAllPositives'))} for all positives ({src} sizeBands).",
        ]
    lines += [
        "",
        "The Wilson intervals treat images as independent and are optimistic; the cluster-bootstrap intervals resample whole patients "
        f"(groups) with the resamples of the hold-out table above ({src} intervals).",
    ]
    return lines


def _size_limit_line(sub: dict | None, src: str, overall_sensitivity: object) -> str | None:
    """Known limits: how sensitivity depends on lesion size, from the subsets file."""
    size = (sub or {}).get("sizeBands") or {}
    bands = [b for b in size.get("bands") or [] if b.get("positives")]
    if len(bands) < 2:
        return None
    parts = "; ".join(f"{b.get('band')}: {_v(b.get('sensitivity'))} ({b.get('found')} of {b.get('positives')})" for b in bands)
    meaning = ((sub or {}).get("fields") or {}).get("sizeMeaning") or size.get("field")
    text = f"- Sensitivity depends on lesion size ({meaning}): {parts} ({src} sizeBands)."
    first = bands[0].get("sensitivity")
    if isinstance(first, (int, float)) and isinstance(overall_sensitivity, (int, float)) and first < overall_sensitivity - 0.2:
        text += (
            f" Small lesions are missed far more often than the overall sensitivity of {overall_sensitivity} suggests, which mostly "
            "describes the larger ones."
        )
    return text


def gate_failures(gate: dict | None) -> list[str]:
    """Names of the gate conditions that failed in gate.json (info lines never fail)."""
    return [str(c.get("name")) for c in (gate or {}).get("checks") or [] if c.get("level") != "info" and not c.get("passed")]


def not_promoted_why(gate: dict | None, model_sha: str | None) -> str:
    """Why a staged model that was not promoted is not served, in words and without a number.

    The gate's own evidence (with its numbers) stays in the card's Gate section; this line only
    names the failed conditions, so a reader sees at the top that the model failed the gate.
    """
    tail = "so it was not promoted (promote_staged_model.py refuses a model that fails the gate) and the app does not use it"
    if not gate:
        return "the gate has not been run on it (check_staged_gate.py), so it has not been promoted and the app does not use it"
    gated = ((gate.get("facts") or {}).get("files") or {}).get("model.torchscript")
    if gated and model_sha and gated != model_sha:
        return "the gate on record (gate.json) was run on another model file, so this file has not passed the gate and the app does not use it"
    if gate.get("passed") is True:
        return "it passed the gate but has not been promoted (promote_staged_model.py), so the app does not use it"
    failed = gate_failures(gate)
    names = ", ".join(failed) if failed else "a condition that gate.json does not name"
    text = f"it FAILED the gate (check_staged_gate.py on {gate.get('checkedAt')}; failed: {names}), {tail}"
    if not any(c.get("name") == LAST_GATE_CONDITION for c in gate.get("checks") or []):
        text += ". The gate stopped at that condition, so the conditions after it have not been checked yet"
    return f"{text}. The Gate section below gives the evidence"


def decided_not_served(ds: dict | None) -> dict | None:
    """The recorded decision to keep a model not served (ml/datasets/<slug>.json servedDecision), or None.

    Only an entry with served false and a reason counts; without one the card keeps the gate's own
    account of why the model is not served (not_promoted_why).
    """
    entry = (ds or {}).get("servedDecision")
    if isinstance(entry, dict) and entry.get("served") is False and str(entry.get("reason") or "").strip():
        return entry
    return None


def _decider(decision: dict) -> str:
    by = str(decision.get("decidedBy") or "").strip()
    return "the user" if by == "user" else (by or "a decider not recorded")


def decided_not_served_why(decision: dict, slug: str) -> str:
    """Why a model is not served when a recorded decision keeps it so, in words and without a number.

    The top of a card carries no number, and the hold-out of such a model may never have been
    evaluated, so a reason holding a digit is refused instead of printed: counts belong lower down,
    where the card names the file each one comes from.
    """
    reason = str(decision.get("reason") or "").strip().rstrip(".")
    if any(ch.isdigit() for ch in reason):
        raise CardInputError(f"ml/datasets/{slug}.json servedDecision.reason must be words without a number, found {reason!r}")
    return (
        f"{_decider(decision)} decided on {_v(decision.get('decidedOn'))} to keep it not served "
        f"(ml/datasets/{slug}.json servedDecision): {reason}. It has not been promoted (promote_staged_model.py) "
        "and the app does not use it"
    )


def _plural(level: str) -> str:
    """patient -> patients, study -> studies: the group level of a dataset config, counted."""
    return level[:-1] + "ies" if level.endswith("y") else level + "s"


def _holdout_size_line(slug: str, root: Path | None, settings_path: Path | None) -> str | None:
    """The hold-out size against the fixed minimum, for a model the gate never checked.

    Counted from the split.csv hold-out rows as check_staged_gate.py counts them (images, each class,
    groups, groups with a positive image), against ml/datasets/training-settings.json gate.slugs
    with the per-class floor (training_settings.gate_minimum). None when either cannot be read.
    """
    if root is None:
        return None
    try:
        rows = [r for r in read_split(slug, root) if r.split == "holdout"]
        minimum = ts.gate_minimum(slug, path=settings_path)
    except (DataRootError, OSError, ValueError):
        return None
    if not rows or not minimum:
        return None
    counts = {
        "images": len(rows),
        "positive": sum(1 for r in rows if r.label == 1),
        "negative": sum(1 for r in rows if r.label == 0),
        "groups": len({r.group for r in rows}),
        "positiveGroups": len({r.group for r in rows if r.label == 1}),
    }
    parts = []
    for key, field in (("minImages", "images"), ("minPositive", "positive"), ("minNegative", "negative"), ("minGroups", "groups"), ("minPositiveGroups", "positiveGroups")):
        need = int(minimum.get(key) or 0)
        if need > 0:
            have = counts[field]
            parts.append(f"{field} {have} against {key} {need}" + (f" (short by {need - have})" if have < need else ""))
    if not parts:
        return None
    short = any("short by" in p for p in parts)
    return (
        f"Hold-out size against the fixed minimum (counted from {_show(split_csv_path(slug, root))} hold-out rows as "
        f"check_staged_gate.py counts them; minimum from ml/datasets/training-settings.json gate.slugs.{slug} with gate.perClassFloor): "
        f"{'; '.join(parts)}. "
        + ("The hold-out size condition of the gate would fail on these counts. " if short else "")
        + f"Where the minimum comes from: {_v(minimum.get('source'))} (gate.slugs.{slug}.source)."
    )


def _known_limit_lines(ds: dict, slug: str) -> list[str]:
    """Limits the slug config records for the card (ml/datasets/<slug>.json knownLimitNotes, each {note, source})."""
    lines = []
    for i, entry in enumerate(ds.get("knownLimitNotes") or []):
        if isinstance(entry, dict) and str(entry.get("note") or "").strip():
            where = f"; source {entry['source']}" if entry.get("source") else ""
            lines.append(f"- {_sentence(str(entry['note']))} (ml/datasets/{slug}.json knownLimitNotes[{i}]{where})")
    return lines


def _baseline_caveat_lines(ds: dict, slug: str) -> list[str]:
    """Caveats to the baseline bar that a recorded decision adds (ml/datasets/<slug>.json baselineCaveats).

    Each entry is {note, decidedOn, decidedBy, source}. They sit beside the caveats of baselines.json
    and change no number and no verdict: they say what the counted bar leaves out.
    """
    lines = []
    for i, entry in enumerate(ds.get("baselineCaveats") or []):
        if isinstance(entry, dict) and str(entry.get("note") or "").strip():
            who = f"; decided by {_decider(entry)} on {_v(entry.get('decidedOn'))}" if entry.get("decidedOn") else ""
            where = f"; source {entry['source']}" if entry.get("source") else ""
            lines.append(f"- Caveat: {_sentence(str(entry['note']))} (ml/datasets/{slug}.json baselineCaveats[{i}]{who}{where})")
    return lines


def _title_line(wording: dict) -> str | None:
    """Where a page title differs from the task wording on purpose (task-wording.json titleNote), the card says so."""
    if not wording.get("titleNote"):
        return None
    return f"- Page title: {wording.get('name')} (ml/datasets/task-wording.json name). {_sentence(wording['titleNote'])} (ml/datasets/task-wording.json titleNote)"


def _run_note_line(ds: dict, slug: str, run_id: object) -> str | None:
    """What the record says about this run's stops and resumes (ml/datasets/<slug>.json trainingRunNote), for its own run id only."""
    note = ds.get("trainingRunNote")
    if not isinstance(note, dict) or not note.get("note") or note.get("runId") != run_id:
        return None
    where = f"; source {note['source']}" if note.get("source") else ""
    return f"- Stops and resumes of this run (ml/datasets/{slug}.json trainingRunNote{where}): {_sentence(str(note['note']))}"


def _not_intended_extra(ds: dict, slug: str) -> str:
    """Images or patients the data left out or barely cover (ml/datasets/<slug>.json notIntendedNote), appended to Not intended."""
    note = str(ds.get("notIntendedNote") or "").strip().rstrip(".")
    return f" Also not intended: {note} (ml/datasets/{slug}.json notIntendedNote)." if note else ""


def _serving_line(ds: dict, slug: str) -> str | None:
    """How the sidecar turns an upload in the dataset's own format into the model's input (ml/datasets/<slug>.json servingNote)."""
    note = str(ds.get("servingNote") or "").strip()
    return f"- Serving: {_sentence(note)} (ml/datasets/{slug}.json servingNote)" if note else None


def _runs_line(runs: dict, run_id: object) -> str:
    """The slug's training runs in the ledger, and which of them the card's model is.

    More than one finished run is allowed only when every later run was started with a
    --rerun-reason (the trainer records it on the started line); the latest finished run then
    supersedes the earlier ones, and only it can be the model on the card (check_staged_gate.py
    condition "one run"). The reasons are copied from the ledger, run by run.
    """
    finished = [rid for rid, r in runs.items() if r.get("finished")]
    failed = [rid for rid, r in runs.items() if r.get("failed")]
    text = f"- Training runs of this slug in Phase 4c (ml/datasets/training-runs.jsonl): {len(finished)} finished, {len(failed)} failed"
    if len(finished) > 1:
        later = "; ".join(
            f"{rid} started with the reason {((runs[rid].get('started') or {}).get('rerunReason') or 'NONE recorded')!r}" for rid in finished[1:]
        )
        which = "is the latest finished run" if run_id == finished[-1] else f"is NOT the latest finished run ({finished[-1]}), which the gate refuses"
        text += (
            f". The run on this card, {run_id}, {which}; it supersedes {finished[:-1]} ({later}; training-runs.jsonl rerunReason). "
            "A superseded run is not the model on this card and is not served"
        )
    return text + "."


def _visibility_note(b: dict) -> str | None:
    """A baselines.json written before feature visibility was recorded says so under its table.

    Such a file (schema 1 or 2) sets no baseline aside as unseen, so every computed standard set
    counts toward the bar: a stricter reading of the rule, never a looser one, and the table's
    "Seen by the model" column reads not recorded rather than pretending to know.
    """
    entries = [e for e in b.get("baselines") or [] if isinstance(e, dict) and e.get("status") in ("computed", "recorded")]
    if not entries or any(isinstance(e.get("featureVisibility"), dict) or isinstance(e.get("visibleToModel"), bool) for e in entries):
        return None
    return (
        f"Seen by the model is not recorded in this {BASELINES_FILE} (schemaVersion {_v(b.get('schemaVersion'))}, written before "
        "compute_baselines.py recorded which features the model can see, on 2026-10-08), so no baseline here is set aside as unseen: "
        "every computed standard set counts toward the bar, which can only raise the bar, never lower it. The rule above was applied "
        "with that stricter reading; the known-data-quirks paragraph of a newer file does not apply to this one."
    )


def _holdout_exception_lines(ds: dict, gate: dict | None, slug: str) -> list[str]:
    """The user's one-off exception to a hold-out minimum (ml/datasets/<slug>.json holdoutMinimumException), and
    whether the gate on record honoured it (gate.json facts.holdoutMinimumException, check_staged_gate.py)."""
    entry = ds.get("holdoutMinimumException")
    if not isinstance(entry, dict):
        return []
    src = f"ml/datasets/{slug}.json holdoutMinimumException"
    caused = entry.get("causedBy") if isinstance(entry.get("causedBy"), dict) else {}
    lines = [
        "",
        f"Exception on record ({src}): the fixed hold-out minimum {entry.get('key')} is {_v(entry.get('fixedMinimum'))} "
        f"(ml/datasets/training-settings.json gate, unchanged) and this hold-out has {_v(entry.get('actual'))}, a shortfall of "
        f"{_v(entry.get('shortfall'))}, caused by the recorded merge of {_v(caused.get('merge'))}, which moved "
        f"{_v(caused.get('imagesMovedToTraining'))} images to the training side. Decided by {entry.get('decidedBy')} on "
        f"{entry.get('decidedOn')} as a one-off for this split. Reason on record: {_sentence(str(entry.get('reason') or ''))}",
    ]
    fact = ((gate or {}).get("facts") or {}).get("holdoutMinimumException")
    if not isinstance(fact, dict):
        lines.append("The gate on record did not evaluate this exception (the hold-out was not short, or gate.json predates the entry).")
    elif fact.get("honoured"):
        lines.append(
            f"The gate honoured it (gate.json facts.holdoutMinimumException): the shortfall {_v(fact.get('shortfall'))} is at most the "
            f"{_v(fact.get('imagesMovedToTraining'))} images the merge moved to the training side, counted from split.csv, and the merge is on "
            "record in the dataset config and in split-report.json. Without the exception the hold-out size condition would fail."
        )
    else:
        lines.append(f"The gate did NOT honour it (gate.json facts.holdoutMinimumException): {'; '.join(str(p) for p in fact.get('problems') or [])}.")
    return lines


def _band_line(predictions_path: Path, threshold: float | None) -> str | None:
    """How often each of the app's risk bands held a positive image on the hold-out, from predictions.csv.

    The bands are the app's (src/diseases/predictors/predictImaging.ts imagingBands): low below the
    threshold, high from the midpoint between the threshold and 1, medium in between. A mean score
    far from the observed rate shows in which direction the score misleads for this model.
    """
    if threshold is None:
        return None
    try:
        rows = read_predictions(predictions_path)
    except (OSError, ValueError):
        return None
    if not rows:
        return None
    t = float(threshold)
    high_from = round((t + 1) / 2, 6)
    parts = []
    for band, rng, inside in (
        ("low", f"score below {t}", lambda p: p < t),
        ("medium", f"{t} to below {high_from}", lambda p: t <= p < high_from),
        ("high", f"{high_from} or above", lambda p: p >= high_from),
    ):
        picked = [(y, p) for _, _, y, p in rows if inside(p)]
        n = len(picked)
        if n == 0:
            parts.append(f"{band} band ({rng}): no hold-out image")
            continue
        k = sum(y for y, _ in picked)
        mean = round(sum(p for _, p in picked) / n, 4)
        parts.append(
            f"{band} band ({rng}): {k} of {n} images positive (rate {round(k / n, 4)}, Wilson 95% {_v(wilson(k, n))}), mean score {mean}"
        )
    return (
        f"- How often each risk band of the app held a positive image on the hold-out ({_show(predictions_path)}, counted by "
        "write_model_card.py; bands as in src/diseases/predictors/predictImaging.ts imagingBands): "
        + "; ".join(parts)
        + ". Where the mean score is far from the observed rate, the score overstates or understates how often the condition "
        "was present in that band; the rate also depends on how common the condition is in this hold-out."
    )


def _per_group_negative_line(predictions_path: Path, slug: str, root: Path | None, threshold: float | None) -> str | None:
    """Specificity per hold-out group of the negative class (for example per normal-tissue patient).

    Counted from predictions.csv and the split.csv hold-out rows at the recorded threshold, so
    that a specificity resting on a few groups shows which group gives it. Images of one group
    are not independent, so the Wilson intervals here are optimistic; the cluster-bootstrap
    interval in the hold-out table is the honest one. None when the split or the predictions
    cannot be read, or when a negative row is not a hold-out row of this split.csv (the gate
    reports that case itself).
    """
    if threshold is None or root is None:
        return None
    try:
        rows = read_split(slug, root)
        preds = read_predictions(predictions_path)
    except (DataRootError, OSError, ValueError):
        return None
    group_of = {data_relative(slug, r.path): r.group for r in rows if r.split == "holdout"}
    per: dict[str, list[int]] = {}
    t = float(threshold)
    for rel, _, y, p in preds:
        if y != 0:
            continue
        group = group_of.get(rel)
        if group is None:
            return None
        n_tn = per.setdefault(group, [0, 0])
        n_tn[0] += 1
        n_tn[1] += int(p < t)
    if not per:
        return None
    total = sum(n for n, _ in per.values())
    ordered = sorted(per.items(), key=lambda kv: (-kv[1][0], kv[0]))
    parts = [
        f"{g} {tn} of {n} true negatives (specificity {round(tn / n, 4)}, Wilson 95% {_v(wilson(tn, n))})"
        for g, (n, tn) in ordered[:PER_GROUP_LIST_LIMIT]
    ]
    rest = ordered[PER_GROUP_LIST_LIMIT:]
    if rest:
        parts.append(f"and {len(rest)} more groups with {sum(n for _, (n, _) in rest)} negative images")
    largest, (n_largest, _) = ordered[0]
    share = round(n_largest / total, 4)
    tail = f"The negative side rests on {len(per)} group(s) and {total} images; the largest, {largest}, gives {n_largest} of them ({share})"
    if share >= 0.4:
        tail += ", so the pooled specificity leans on that one group"
    return (
        f"Specificity per hold-out group of the negative class ({_show(predictions_path)} and {_show(split_csv_path(slug, root))}, counted "
        f"by write_model_card.py at the threshold {t}; images of one group are not independent, so these Wilson intervals are optimistic "
        f"and the cluster-bootstrap specificity interval above is the honest one): {'; '.join(parts)}. {tail}."
    )


def served_state(slug: str, paths: CardPaths, model_sha: str | None, dataset: dict | None = None) -> tuple[bool, str]:
    """(served, why) for the model whose model.torchscript hashes to model_sha.

    A model that was not promoted is explained by the recorded decision to keep it not served
    (dataset servedDecision) when there is one, else by its gate (not_promoted_why).
    """
    cfg = _json(paths.config) or {}
    entry = next((d for d in cfg.get("diseases", []) if isinstance(d, dict) and d.get("slug") == slug), {}) or {}
    rebuilt = entry.get("rebuilt") if entry.get("dataLayout") == "split" else None
    if not isinstance(rebuilt, dict) or rebuilt.get("artifactSha256") != model_sha:
        decision = decided_not_served(dataset)
        if decision:
            return False, decided_not_served_why(decision, slug)
        return False, not_promoted_why(_json(paths.staging_root / slug / "gate.json"), model_sha)
    row = ((_json(paths.summary) or {}).get("diseases") or {}).get(slug) or {}
    if row.get("servable") is not True or row.get("artifactSha256") != model_sha:
        return False, f"it was promoted, but metrics-summary.json does not mark it servable (reason: {row.get('notServedReason')})"
    return True, f"promoted on {rebuilt.get('promotedAt')}; metrics-summary.json marks this exact file servable"


def gather(slug: str, paths: CardPaths) -> dict | None:
    """Every input of a card, or None when the slug has no staged or promoted Phase 4c model."""
    staged = paths.staging_root / slug
    meta_path = staged / "torch-meta.json"
    meta = _json(meta_path)
    if meta is None or meta.get("dataLayout") != "split":
        return None
    model_path = staged / "model.torchscript"
    model_sha = _sha(model_path)
    dataset_path = paths.datasets_dir / f"{slug}.json"
    dataset = _json(dataset_path) or {}
    served, why = served_state(slug, paths, model_sha, dataset)
    metrics_path = (paths.test_root / slug / "metrics.json") if served else (staged / "eval" / "metrics.json")
    predictions_path = metrics_path.with_name("predictions.csv")
    metrics = _json(metrics_path)
    if metrics is not None and metrics.get("artifactSha256") != model_sha:
        metrics = None  # an evaluation of another file says nothing about this model
    try:
        root = imaging_data_root(paths.data_root)
        cdir = checks_dir(slug, root)
        report_path = split_report_path(slug, root)
        split_path = split_csv_path(slug, root)
    except DataRootError:
        root, cdir, report_path, split_path = None, None, None, None
    wording = ts.load_task_wording(paths.datasets_dir / "task-wording.json").get(slug) or {}
    try:
        runs = ts.runs_of(slug, paths.ledger)
    except ts.SettingsError:
        runs = {}
    gate_path = staged / "gate.json"
    content_name = content_check_file(dataset)
    decision = None if served else decided_not_served(dataset)
    # The data root copy; once promoted, the tracked copy next to metrics.json when the data root is absent.
    baselines_path = cdir / BASELINES_FILE if cdir else None
    if served and (baselines_path is None or not baselines_path.exists()):
        baselines_path = paths.test_root / slug / BASELINES_FILE
    subsets_path = metrics_path.with_name(SUBSETS_FILE)
    subsets = load_subsets(subsets_path, model_sha, metrics_path, predictions_path) if metrics is not None else None
    return {
        "slug": slug,
        "served": served,
        "servedWhy": why,
        "decision": decision,
        # Kept not served by a recorded decision and never evaluated: the hold-out was not measured,
        # so the card prints no number scored on it (render and _baseline_section).
        "unevaluated": decision is not None and metrics is None,
        "model": {"path": model_path, "sha256": model_sha},
        "meta": meta,
        "metaPath": meta_path,
        "metrics": metrics,
        "metricsPath": metrics_path,
        "predictionsPath": predictions_path,
        "gate": _json(gate_path),
        "gatePath": gate_path,
        "dataset": dataset,
        "datasetPath": dataset_path,
        "wording": wording,
        "duplicates": _json(cdir / "duplicates.json") if cdir else None,
        "shortcut": _json(cdir / "shortcut.json") if cdir else None,
        "baselines": _json(baselines_path),
        "baselinesPath": baselines_path,
        "contentCheckName": content_name,
        "contentCheck": _json(cdir / content_name) if cdir and content_name else None,
        "checksDir": cdir,
        "dataRoot": root,
        "splitPath": split_path if split_path is not None and split_path.exists() else None,
        "report": _json(report_path),
        "reportPath": report_path,
        "runs": runs,
        "subsets": subsets,
        "subsetsPath": subsets_path if subsets is not None else None,
    }


def _metric_rows(m: dict, src: str) -> list[str]:
    cb = m.get("clusterBootstrap") or {}
    rows = [
        "| Measure | Value | 95% interval | Interval method | From |",
        "|---|---|---|---|---|",
        f"| Hold-out images | {_v(m.get('samples'))} | | | {src} samples |",
        f"| Accuracy | {_v(m.get('accuracy'))} | {_v(m.get('accuracyCi95'))} | Wilson (images) | {src} accuracy, accuracyCi95 |",
        f"| AUROC | {_v(m.get('auroc'))} | {_v(m.get('aurocCi95'))} | stratified image bootstrap, {_v(m.get('aurocBootstrap', {}).get('resamples'))} resamples | {src} auroc, aurocCi95 |",
        f"| Sensitivity | {_v(m.get('sensitivity'))} | {_v(m.get('sensitivityCi95'))} | Wilson (images) | {src} sensitivity, sensitivityCi95 |",
        f"| Specificity | {_v(m.get('specificity'))} | {_v(m.get('specificityCi95'))} | Wilson (images) | {src} specificity, specificityCi95 |",
        f"| Brier score | {_v(m.get('brier'))} | | | {src} brier |",
        f"| Expected calibration error | {_v(m.get('ece'))} | | {_v(m.get('eceBins'))} equal-width bins | {src} ece |",
        f"| Threshold | {_v(m.get('threshold'))} | | | {src} threshold |",
    ]
    if cb:
        rows += [
            f"| Accuracy, cluster bootstrap | | {_v(cb.get('accuracyCi95'))} | {_v(cb.get('clusters'))} clusters, {_v(cb.get('resamples'))} resamples | {src} clusterBootstrap.accuracyCi95 |",
            f"| AUROC, cluster bootstrap | | {_v(cb.get('aurocCi95'))} | {_v(cb.get('clusters'))} clusters | {src} clusterBootstrap.aurocCi95 |",
            f"| Sensitivity, cluster bootstrap | | {_v(cb.get('sensitivityCi95'))} | {_v(cb.get('clusters'))} clusters | {src} clusterBootstrap.sensitivityCi95 |",
            f"| Specificity, cluster bootstrap | | {_v(cb.get('specificityCi95'))} | {_v(cb.get('clusters'))} clusters | {src} clusterBootstrap.specificityCi95 |",
        ]
    c = m.get("confusion") or {}
    rows += [
        "",
        f"Confusion counts at the threshold ({src} confusion): true positives {_v(c.get('tp'))}, false negatives {_v(c.get('fn'))}, "
        f"true negatives {_v(c.get('tn'))}, false positives {_v(c.get('fp'))}.",
        "",
        "The Wilson and image-bootstrap intervals treat every image as independent. Images of one patient, case, lesion or "
        "subject are not, so the cluster-bootstrap intervals (whole split.csv clusters resampled) are the more honest ones "
        "where a cluster holds several images.",
    ]
    return rows


def _content_check_line(info: dict) -> str:
    """Rule 2 in words: an inconclusive hash verdict counts only with a named content check whose verdict is ok;
    a named check must be ok whatever the hash says; the images it cannot judge itself are stated."""
    slug, name = info["slug"], info.get("contentCheckName")
    dup = info.get("duplicates") or {}
    rule = (
        "Content duplicate check (the user's rule 2 of 2026-10-08): where the 256-bit average hash cannot judge the images "
        "(unrelated images already look alike to it), its verdict is inconclusive, and the gate accepts that only when "
        f"ml/datasets/{slug}.json names a slug-specific content check and that check's verdict is ok; otherwise inconclusive fails. "
        f"A content check the config names must be ok whatever the hash verdict. Hash verdict here: {dup.get('verdict')}."
    )
    if not name:
        return rule + f" ml/datasets/{slug}.json names none (duplicateContentCheck), so the duplicate condition fails."
    data = info.get("contentCheck")
    ok, how = content_check_verdict(data, slug)
    where = _show(info["checksDir"] / name) if info.get("checksDir") else f"checks/{name}"
    text = rule + f" Named check: {where}; {how}; {'accepted' if ok else 'NOT accepted'}."
    coverage = content_check_coverage(data) if ok else None
    if coverage:
        text += (
            f" Partial coverage: the check itself cannot judge {coverage['imagesNotJudged']} image(s) ({coverage['field']}, by label code "
            f"{_v(coverage.get('byLabelCode'))}): {coverage.get('note')}. For those images only the SHA-256 check and the pHash check "
            f"(within {_v(dup.get('phashMaxDistance'))} bits) rule out copies across the split. The rule accepts the check on its "
            "verdict, so this does not block; it is stated here so that it is not hidden."
        )
    return text


def _seen_by_model(entry: dict) -> str:
    """What the model can see of a baseline's features (compute_baselines.py featureVisibility), in words."""
    if entry.get("status") == "not-applicable":
        return ""
    vis = entry.get("featureVisibility")
    if not isinstance(vis, dict) or not vis:
        return "yes" if entry.get("visibleToModel") is True else ("no" if entry.get("visibleToModel") is False else "not recorded (older baselines.json)")
    unseen = sorted(k for k, v in vis.items() if not v)
    if not unseen:
        return "all features"
    if len(unseen) == len(vis):
        return "none of the features"
    return f"not {', '.join(unseen)}"


def _precrop_section(ds: dict, slug: str) -> list[str]:
    """The crop every image got before the model saw it (ml/datasets/<slug>.json preCrop), and its review.

    A slug whose config has no preCrop block gets no section. Where the crop rests on a locator
    (for example the optic disc of a fundus photograph) and the config records a look at the
    crops (preCrop.locatorReview), the card lists every crop that misses its target by name, how
    many of them are in the hold-out, and what the config decided about them, so that a reader
    sees which hold-out images the model scored on something other than the intended region.
    """
    pre = ds.get("preCrop")
    if not isinstance(pre, dict) or not pre.get("rule"):
        return []
    src = f"ml/datasets/{slug}.json preCrop"

    def _period(text: object) -> str:
        # Copied text, as written, with a final full stop; never capitalised, because a note
        # may start with a file path or an image name.
        t = str(text).strip()
        return t if t.endswith(".") else t + "."

    lines = [
        "",
        "## Input crop before the model",
        "",
        f"Every training and hold-out image was cut the same way before Phase 4b resized it, by the rule {pre['rule']!r} ({src}.rule). "
        "An upload must get the same crop before the model scores it; the model has never seen an uncropped image.",
        "",
    ]
    for key, label in (("decision", "Decision"), ("why", "Why"), ("how", "How"), ("limits", "Limits"), ("serving", "At serving")):
        if pre.get(key):
            lines.append(f"- {label}: {_period(pre[key])} ({src}.{key})")
    review = pre.get("locatorReview")
    if not isinstance(review, dict):
        return lines
    rsrc = f"{src}.locatorReview"
    lines += ["", f"Review of the crops ({rsrc}):", ""]
    if review.get("looked") is not None:
        lines.append(f"- Crops looked at on their source photograph: {_v(review.get('looked'))} ({rsrc}.looked). {_period(review['how']) if review.get('how') else ''}".rstrip())
    if review.get("missRate"):
        lines.append(f"- Miss rate: {_period(review['missRate'])} ({rsrc}.missRate)")
    wrong = review.get("wrongCrops")
    if isinstance(wrong, dict):
        total = review.get("wrongCount", sum(len(v) for v in wrong.values() if isinstance(v, list)))
        lines.append(f"- Crops that miss their target, {_v(total)} in all ({rsrc}.wrongCrops, {rsrc}.wrongCount):")
        for cls, names in wrong.items():
            if isinstance(names, list):
                lines.append(f"  - {cls} ({len(names)}): {', '.join(str(n) for n in names) if names else 'none'}")
    by_split = review.get("wrongBySplit")
    if isinstance(by_split, dict):
        parts = []
        for part in ("train", "holdout"):
            counts = by_split.get(part)
            if isinstance(counts, dict):
                parts.append(f"{part} " + ", ".join(f"{k} {v}" for k, v in counts.items()))
        hold_images = by_split.get("holdoutImages")
        text = f"- By split: {'; '.join(parts) if parts else 'not recorded'} ({rsrc}.wrongBySplit)."
        if isinstance(hold_images, list):
            text += (
                f" In the hold-out: {', '.join(str(n) for n in hold_images) if hold_images else 'none'} ({rsrc}.wrongBySplit.holdoutImages); "
                "the hold-out numbers below include these images as scored, on a crop that misses the intended region."
            )
        lines.append(text)
    for key, label in (("borderline", "Borderline"), ("offCentreButInside", "Off centre but inside"), ("labelSkew", "Label skew"), ("decision", "Decision")):
        if review.get(key):
            lines.append(f"- {label}: {_period(review[key])} ({rsrc}.{key})")
    why = review.get("why")
    if isinstance(why, dict) and why:
        lines.append(f"- Why the locator missed ({rsrc}.why):")
        for cause, text in why.items():
            lines.append(f"  - {cause}: {_period(text)}")
    return lines


def _baseline_verdict(rule: dict, tie: dict | None, strongest_name: object, slug: str) -> str:
    """The verdict sentence for the Non-disease baselines section.

    Normally: CLEARS, or does NOT clear and is not served. When the model is served and the config
    records a tie exception (tie is that record), the miss is named as a tie within noise, the kind of
    baseline that matches it is named, and the recorded user decision to keep it served is stated. The
    numbers (strongest baseline, model lower bound, margin) are printed by the caller either way.
    """
    if tie and not rule["problems"]:
        return (
            "the model does NOT clear the strongest non-disease baseline on its own, but the miss is a tie "
            f"within noise (margin {_v(rule['margin'])}); a baseline of this kind ({_v(strongest_name)}) reaches about the "
            "same score, so that cue may explain much of the model's output. The model is kept SERVED by the user's "
            f"recorded decision of {_v(tie.get('decidedOn'))} with this disclosure (ml/datasets/" + slug + ".json colourBarTie, userDecisions)"
        )
    if rule["passed"]:
        return "the model CLEARS the strongest non-disease baseline"
    return "the model does NOT clear the strongest non-disease baseline, so it is not served"


def _baseline_section(info: dict, metrics: dict | None, mpath: str) -> list[str]:
    """Rule 1 in the card: every non-disease baseline, the strongest, the model's lower bound, the margin and the verdict."""
    slug, b = info["slug"], info.get("baselines")
    src = _show(info["baselinesPath"]) if info.get("baselinesPath") else f"checks/{BASELINES_FILE}"
    lines = [
        "",
        "## Non-disease baselines",
        "",
        "Rule (the user's decision of 2026-10-08): a model trained on rebuilt data is served only when the lower bound of its "
        "hold-out AUROC 95% interval is above the hold-out AUROC of the strongest non-disease baseline. A baseline knows nothing "
        "about the disease: a logistic regression or a depth-3 decision tree trained on the training split on one set of image "
        f"or file facts, scored on the same hold-out ({src}, written by ml/scripts/compute_baselines.py). Only features the model "
        "can see count toward the bar (the user's decision of 2026-10-08): the sidecar receives one image and nothing else, so a "
        "baseline built from facts of the source file, of the photographer's framing or of the dataset's fields is computed and "
        "listed below as a known data quirk, but stays out of the bar.",
        "",
    ]
    if b is None:
        return lines + [f"No baselines are on record (python ml/scripts/compute_baselines.py --slug {slug}), so the model does not meet the rule."]
    if info.get("unevaluated"):
        # The hold-out was never measured for this model (servedDecision, no evaluation on record), so
        # no number scored on it is printed, a baseline's included; the file is named and hashed under Sources.
        return lines + [
            "Not applied: the rule compares the model's hold-out AUROC with the baselines, and this model was never evaluated on "
            f"the hold-out (ml/datasets/{slug}.json servedDecision). compute_baselines.py did score its baselines on this split's "
            f"hold-out ({src}); because this card gives no number measured on the hold-out, their numbers are not repeated here. "
            "They describe the data, not this model, and the file is listed with its SHA-256 under Sources."
        ]
    lines += [
        "| Baseline | Status | Learner | Hold-out AUROC | 95% interval | Hold-out accuracy | Seen by the model | Counts toward the bar | From |",
        "|---|---|---|---|---|---|---|---|---|",
    ]
    for e in b.get("baselines") or []:
        h = e.get("holdout") or {}
        if e.get("status") == "not-applicable":
            counted = f"not applicable: {e.get('reason')}"
        elif e.get("countsTowardStrongest") is True:
            counted = "yes" + (f": {e['countedReason']}" if e.get("countedReason") else "")
        else:
            counted = f"no: {e.get('notCountedReason') or 'no reason given (the rule refuses this)'}"
        lines.append(
            f"| {e.get('name')} | {e.get('status')} | {_v(e.get('learner')) if e.get('status') == 'computed' else ''} | {_v(h.get('auroc')) if h else ''} | "
            f"{_v(h.get('aurocCi95')) if h.get('aurocCi95') else ''} | {_v(h.get('accuracy')) if h else ''} | {_seen_by_model(e)} | {counted} | {BASELINES_FILE} baselines[{e.get('id')}] |"
        )
    lines.append("")
    lines.append(f"Hold-out majority-class rate {_v((b.get('data') or {}).get('holdout', {}).get('majorityRate'))} ({BASELINES_FILE} data.holdout.majorityRate). Features and method per baseline: {BASELINES_FILE} baselines[].features, howComputed and method; a recorded Phase 4b probe lists every probe family it read in baselines[].families.")
    if _visibility_note(b):
        lines += ["", _visibility_note(b)]
    quirks = [e for e in b.get("baselines") or [] if e.get("visibleToModel") is False and isinstance((e.get("holdout") or {}).get("auroc"), (int, float))]
    if quirks:
        strongest_unseen = b.get("strongestUnseen") or {}
        listed = "; ".join(f"{e.get('name')} {_v(e['holdout'].get('auroc'))} ({BASELINES_FILE} baselines[{e.get('id')}])" for e in sorted(quirks, key=lambda e: -float(e["holdout"]["auroc"])))
        lines.append("")
        lines.append(
            "Known data quirks (baselines built from features the model never sees; recorded, not counted toward the bar): "
            f"{listed}. Strongest of them: {_v(strongest_unseen.get('name'))} at hold-out AUROC {_v(strongest_unseen.get('holdoutAuroc'))} "
            f"({BASELINES_FILE} strongestUnseen). These numbers say how much the source files, the framing or the dataset's fields give "
            "away about the label in this dataset; the model cannot use them, so they do not set its bar, but an archive-level cue of "
            "this size means the hold-out numbers describe this archive, not the disease in general."
        )
    if metrics is None:
        lines.append("No evaluation of this model is on record, so the rule cannot be applied.")
        return lines
    rule = baseline_rule(metrics, b, slug, split_layout=True)
    s = rule["strongest"] or {}
    # A served model whose config records a tie exception (the strongest counted baseline ties the
    # model within noise and the user chose to keep it served with this disclosure): the verdict names
    # the tie, the recorded decision and that a baseline of this kind matches the model, instead of the
    # bare "not served" line. The numbers above are unchanged; nothing is hidden. See the dataset config.
    tie = (info.get("dataset") or {}).get("colourBarTie") if not rule["passed"] and info.get("served") else None
    verdict = _baseline_verdict(rule, tie, s.get("name"), slug)
    lines += [
        "",
        f"- Strongest non-disease baseline: {_v(s.get('name'))}, hold-out AUROC {_v(s.get('holdoutAuroc'))} ({BASELINES_FILE}).",
        f"- Model: lower bound of the hold-out AUROC 95% interval {_v(rule['modelLowerBound'])} ({rule['lowerBoundFrom'] or mpath}; the lower of the image and cluster bootstrap bounds).",
        f"- Margin (model lower bound minus the strongest baseline): {_v(rule['margin'])}.",
        f"- Verdict: {verdict}"
        + (f" ({'; '.join(rule['problems'])})" if rule["problems"] else "")
        + ".",
    ]
    for c in b.get("caveats") or []:
        lines.append(f"- Caveat: {c} ({BASELINES_FILE} caveats)")
    lines += _baseline_caveat_lines(info.get("dataset") or {}, slug)
    return lines


def render(info: dict, settings_path: Path | None = None) -> str:
    slug = info["slug"]
    meta, metrics, ds, wording = info["meta"], info["metrics"], info["dataset"], info["wording"]
    settings = meta.get("trainingSettings") or {}
    served = info["served"]
    unevaluated = bool(info.get("unevaluated"))
    group = ds.get("group") or {}
    # Whose images the validation part holds, for a card with no hold-out number (patient -> "training patients").
    training_groups = f"training {_plural(str(group.get('level') or 'group'))}"
    name = wording.get("name") or slug
    mpath = _show(info["metricsPath"])
    lines: list[str] = [f"# Model card: {name} ({slug})", ""]
    if served:
        lines += [
            f"**Served.** {info['servedWhy']}. The app answers with exactly this model.torchscript "
            f"(SHA-256 {info['model']['sha256']}).",
            "",
        ]
    elif unevaluated:
        lines += [
            f"**NOT SERVED.** This model is not served: {info['servedWhy']}. The app shows no number for it and gives no "
            "answer from it. Its hold-out was never evaluated, so this card gives no number measured on it (the Gate section gives "
            f"only its size); the only scores below are validation numbers, from the validation part of the {training_groups}.",
            "",
        ]
    else:
        lines += [
            f"**NOT SERVED.** This model is not served: {info['servedWhy']}. The app shows no number for it and gives no "
            "answer from it. Its hold-out numbers are recorded below under Audit only, so that nothing about the run is hidden.",
            "",
        ]
    lines += [
        f"Written by ml/scripts/write_model_card.py on {datetime.now(tz=timezone.utc).date().isoformat()}. Every number below names the file it was copied from; the Sources section lists those files with their SHA-256.",
        "",
        "## Task",
        "",
        f"- Task: {_sentence(ds.get('task') or meta.get('task'))} (ml/datasets/{slug}.json task)",
    ]
    if _title_line(wording):
        lines.append(_title_line(wording))
    if ds.get("taskNote"):
        lines.append(f"- About the task: {ds['taskNote']} (ml/datasets/{slug}.json taskNote)")
    lines += [
        f"- Modality: {ds.get('modality', 'not recorded')}",
        f"- Answers: {meta.get('positiveLabel')} when the model score is at or above the threshold, else {meta.get('negativeLabel')} (torch-meta.json)",
        "",
        "## Intended use and not intended use",
        "",
        f"- Intended: education and portfolio demonstration of {'an' if unevaluated else 'an honestly evaluated'} image classifier for this task, on {ds.get('modality', 'images')} "
        "like those of the dataset below. Its answer is a triage signal for learning, never a diagnosis."
        + (" This model was never evaluated on its hold-out and is not served, so the app gives no answer from it." if unevaluated else ""),
        "- Not intended: diagnosis, screening or any clinical decision; images of another modality, view or body part; images "
        f"processed differently from the dataset (the model saw {_processed(ds, slug)}); patients or devices unlike "
        "the dataset's (see Known limits)." + _not_intended_extra(ds, slug),
        "",
        "## Data",
        "",
    ]
    for i, s in enumerate(ds.get("sources") or []):
        lines += [
            f"- Source: {s.get('name')} ({s.get('role')}), {s.get('landingUrl')}",
            f"  - Licence: {s.get('licence')} ({s.get('licenceUrl')})",
            f"  - Citation: {s.get('citation')}" + ("" if s.get("citationVerified") else " (citation not verified against the source)"),
        ]
        if str(s.get("citationCheck") or "").strip():
            lines.append(f"  - Citation check: {_sentence(str(s['citationCheck']))} (ml/datasets/{slug}.json sources[{i}].citationCheck)")
        lines.append(
            f"  - May be shown: {'never (neverShow): no image of it appears in the app or in git' if s.get('neverShow') else 'yes, with attribution (Validation Lab samples come from the hold-out)'}"
        )
    labels = ds.get("labels") or {}
    if labels:
        lines += [
            f"- Positive: {', '.join(labels.get('positive', {}).get('values', []))}: {labels.get('positive', {}).get('meaning')}",
            f"- Negative: {', '.join(labels.get('negative', {}).get('values', []))}: {labels.get('negative', {}).get('meaning')}",
            f"- Labels read from: {labels.get('source')}",
        ]
    group = ds.get("group") or {}
    split_cfg = ds.get("split") or {}
    report = info.get("report") or {}
    # The pHash distance the split really used (split-report.json settings), else the config's.
    near = (report.get("settings") or {}).get("max_distance", split_cfg.get("nearDuplicateMaxDistance"))
    if isinstance(near, (int, float)) and near < 0:
        merged = (
            "byte-identical copies (SHA-256) are merged into one cluster and kept on one side (split_grouped.py); the pHash merge of "
            f"near copies was OFF for this split (max distance {near}, split-report.json settings.max_distance; why: ml/datasets/{slug}.json "
            "split.nearDuplicateNote), so near copies are kept apart only by the group key and judged by the checks under Leakage and duplicate checks"
        )
    elif isinstance(near, (int, float)):
        merged = (
            f"byte-identical copies (SHA-256) and near copies (pHash within {near} bits, split-report.json settings.max_distance) are merged "
            "into one cluster and kept on one side (split_grouped.py)"
        )
    else:
        merged = "exact and near-duplicate copies are merged into one cluster and kept on one side (split_grouped.py)"
    lines += [
        f"- Split: grouped by {group.get('level', 'group')} ({group.get('key')}), {_v(split_cfg.get('holdoutFraction'))} of the groups held out, "
        f"seed {_v(split_cfg.get('seed'))}; {merged}.",
    ]
    if wording.get("splitNote"):
        lines.append(f"- {wording['splitNote']}")
    counts = report.get("counts") or {}
    if counts:
        lines += ["", "| Part | Negative images | Positive images | Groups | Clusters | From |", "|---|---|---|---|---|---|"]
        for part, c in counts.items():
            lines.append(
                f"| {part} | {_v((c.get('images') or {}).get('0'))} | {_v((c.get('images') or {}).get('1'))} | {_v(c.get('groups'))} | {_v(c.get('clusters'))} | split-report.json counts.{part} |"
            )
    lines += _precrop_section(ds, slug)
    tv = meta.get("validation") or {}
    lines += [
        "",
        "## Training",
        "",
        f"- Settings fixed before training in ml/datasets/training-settings.json (fixed {(meta.get('trainingSettingsFile') or {}).get('fixedAt')}); resolved block SHA-256 {meta.get('trainingSettingsSha256')} (torch-meta.json).",
        f"- Model: {settings.get('backbone')} with {((settings.get('weights') or {}).get('name'))} weights, a one-unit head, input {_v(settings.get('inputSize'))} x {_v(settings.get('inputSize'))}.",
        f"- Optimiser: {(settings.get('optimiser') or {}).get('name')}, weight decay {_v((settings.get('optimiser') or {}).get('weightDecay'))}; head only for {_v((settings.get('schedule') or {}).get('frozenWarmupEpochs'))} epochs at {_v((settings.get('schedule') or {}).get('warmupLr'))}, then the whole network at {_v((settings.get('schedule') or {}).get('fineTuneLr'))}; batch {_v(settings.get('batchSize'))}.",
        f"- Epochs: at most {_v(settings.get('maxEpochs'))}, early stopping on validation AUROC with patience {_v((settings.get('earlyStopping') or {}).get('patience'))}; this run trained {_v(meta.get('epochsRun'))} epochs (stopped early: {meta.get('stoppedEarly')}).",
        f"- Class weighting: {(settings.get('classWeighting') or {}).get('rule')}; pos_weight {_v((meta.get('hyperparameters') or {}).get('posWeight'))}.",
        f"- Augmentation ({settings.get('modality')}): {json.dumps(settings.get('augmentation'))}",
        f"- Validation: {_v((settings.get('validation') or {}).get('fraction'))} of the train rows, {(settings.get('validation') or {}).get('grouping')}; "
        f"{_v((tv.get('samples') or {}).get('val'))} images in {_v((tv.get('samples') or {}).get('valClusters'))} clusters. The hold-out was never used for training, early stopping, the threshold or any training setting.",
        f"- Threshold: {_v(meta.get('threshold'))}, {meta.get('thresholdRule')}",
        f"- Validation numbers at that threshold ({f'from the validation part of the {training_groups} only; not hold-out numbers, as the hold-out was never evaluated' if unevaluated else 'not hold-out numbers'}): AUROC {_v((tv.get('atThreshold') or {}).get('auroc'))}, sensitivity {_v((tv.get('atThreshold') or {}).get('sensitivity'))}, specificity {_v((tv.get('atThreshold') or {}).get('specificity'))}, Youden J {_v((tv.get('atThreshold') or {}).get('youdenJ'))} (torch-meta.json validation.atThreshold).",
        f"- Seed {_v(settings.get('seed'))}; versions {json.dumps(meta.get('versions'))}; run {(meta.get('run') or {}).get('id')}, "
        f"{_duration(meta, (info.get('runs') or {}).get((meta.get('run') or {}).get('id')))}.",
    ]
    run_note = _run_note_line(ds, slug, (meta.get("run") or {}).get("id"))
    if run_note:
        lines.append(run_note)
    recorded = (meta.get("dataset") or {}).get("configSha256")
    if recorded:
        now_sha = _sha(info["datasetPath"])
        lines.append(
            f"- Dataset config: torch-meta.json dataset.configSha256 {recorded} is ml/datasets/{slug}.json as it was when the run finished "
            "(train_imaging_transfer.py reads the config at the start of the run but hashes the file when it writes torch-meta.json); "
            f"the file now hashes to {now_sha}"
            + (
                " (unchanged since)."
                if now_sha == recorded
                else (
                    " (changed since; see the config changes on record)."
                    if ds.get("configHistory")
                    else f" (changed since; ml/datasets/{slug}.json keeps no configHistory, so the changes are not itemised on this card)."
                )
            )
        )
    for i, h in enumerate(ds.get("configHistory") or []):
        if isinstance(h, dict):
            lines.append(
                f"- Config change on record (ml/datasets/{slug}.json configHistory[{i}]): {h.get('at')}, by {h.get('by')}: {h.get('change')}. "
                f"SHA-256 before {h.get('sha256Before')}, after {h.get('sha256After')}. {h.get('evidence') or ''}".rstrip()
            )
    history = (_json(Path(settings_path or ts.SETTINGS_PATH)) or {}).get("fixedHistory")
    if history:
        # Disclosed on every card: a hold-out read before any training (a dry run of the
        # gate with a stand-in model) is part of the record even though no setting changed.
        lines.append(f"- How the settings were fixed (ml/datasets/training-settings.json fixedHistory): {history}")
    lines.append(_runs_line(info.get("runs") or {}, (meta.get("run") or {}).get("id")))

    decision = info.get("decision") or {}
    if unevaluated:
        lines += [
            "",
            "## Hold-out results: not evaluated",
            "",
            f"No hold-out number of this model exists: {_decider(decision)} decided on {_v(decision.get('decidedOn'))} to keep it not served "
            f"without evaluating the hold-out (ml/datasets/{slug}.json servedDecision), and no evaluation of it is on record (no "
            f"{_show(info['metricsPath'])}). The Gate section gives the hold-out size against the fixed minimum.",
        ]
    else:
        heading = "## Hold-out results" if served else "## Audit: hold-out results of a model that is NOT served"
        lines += ["", heading, ""]
        if not served:
            lines += ["These numbers are recorded for audit. The model is not served and the app shows none of them.", ""]
    if unevaluated:
        pass  # said above; nothing scored on the hold-out exists
    elif metrics is None:
        lines.append("No evaluation of this exact model is on record (run eval_imaging.py --staged).")
    else:
        lines += _metric_rows(metrics, mpath)
        per_group = _per_group_negative_line(info["predictionsPath"], slug, info.get("dataRoot"), metrics.get("threshold"))
        if per_group:
            lines += ["", per_group]
        if info.get("subsets"):
            lines += _subsets_section(info["subsets"], _show(info["subsetsPath"]))

    lines += ["", "## Leakage and duplicate checks", ""]
    dup = info.get("duplicates")
    if dup:
        sf = dup.get("sameFrame") or {}
        covered = f"- Covered: {'; '.join(dup.get('coverage') or [])}." + (f" Not covered: {dup.get('notCovered')}." if dup.get("notCovered") else "")
        limits = []
        pdist = dup.get("phashMaxDistance")
        if isinstance(pdist, (int, float)) and pdist < 0:
            limits.append(
                f"its pHash part ran at {pdist} bits, which compares nothing, so its {_v(dup.get('phashCrossSplit'))} pHash near copies across the "
                "split hold by construction"
            )
        if dup.get("verdict") == "inconclusive":
            limits.append("its average-hash part is inconclusive (the verdict above), so it rules out no near copy either")
        if limits:
            covered += (
                " In this check " + "; ".join(limits) + ". Copies across the split are ruled out here by the group key "
                f"({group.get('level', 'group')}: no {group.get('level', 'group')} on both sides), the SHA-256 check"
                + (" and the content check named below (rule 2)" if info.get("contentCheckName") else "")
                + "."
            )
        lines += [
            f"- Duplicates ({_show(info['checksDir'] / 'duplicates.json')}): verdict {dup.get('verdict')}; byte-identical images across the split {_v(dup.get('exactCrossSplit'))}; "
            f"pHash near copies across the split {_v(dup.get('phashCrossSplit'))} (within {_v(dup.get('phashMaxDistance'))} bits); files differing from manifest.csv {_v(dup.get('manifestMismatches'))}; "
            f"same-frame check {sf.get('status')} ({_v(sf.get('pairs'))} pairs, {_v(sf.get('crossSplit'))} across the split).",
            covered,
        ]
    else:
        lines.append("- No duplicate check on record.")
    sc = info.get("shortcut")
    if sc:
        for part in ("train", "holdout"):
            r = sc.get(part) or {}
            if part == "holdout" and unevaluated:
                lines.append(
                    f"- Shortcut check, {part} ({_show(info['checksDir'] / 'shortcut.json')}): {r.get('status')}; its accuracies are scored on "
                    "the hold-out and are not repeated here, because this card gives no number measured on the hold-out."
                )
                continue
            lines.append(
                f"- Shortcut check, {part} ({_show(info['checksDir'] / 'shortcut.json')}): {r.get('status')}; geometry-only accuracy {_v(r.get('geometryOnlyAccuracy'))}, "
                f"metadata-only accuracy {_v(r.get('metadataOnlyAccuracy'))}, majority class {_v(r.get('majorityClassRate'))}, source-geometry signal {r.get('sourceGeometrySignal')}."
            )
    if metrics:
        lines.append(
            f"- Held-out metadata-only accuracy {_v(metrics.get('metadataOnlyAccuracy'))} against the model's accuracy {_v(metrics.get('accuracy'))} ({mpath})."
        )
    if dup and (dup.get("verdict") == "inconclusive" or info.get("contentCheckName")):
        lines.append("- " + _content_check_line(info))
    lines += _baseline_section(info, metrics, mpath)
    gate = info.get("gate")
    lines += ["", "## Gate", ""]
    if gate:
        lines.append(f"check_staged_gate.py on {gate.get('checkedAt')}: {'PASSED' if gate.get('passed') else 'FAILED'} ({_show(info['gatePath'])}).")
        lines.append("")
        for c in gate.get("checks") or []:
            tag = "info" if c.get("level") == "info" else ("pass" if c.get("passed") else "FAIL")
            lines.append(f"- {tag}: {c.get('name')}: {_scrub(str(c.get('detail')))}")
    elif unevaluated:
        lines.append(
            "The gate has not been run on this model: it needs a hold-out evaluation, and none was made "
            f"({_decider(decision)}'s decision of {_v(decision.get('decidedOn'))}, ml/datasets/{slug}.json servedDecision)."
        )
        size = _holdout_size_line(slug, info.get("dataRoot"), Path(settings_path or ts.SETTINGS_PATH))
        if size:
            lines += ["", size]
    else:
        lines.append("The gate has not been run on this model (python ml/scripts/check_staged_gate.py --slug " + slug + ").")
    lines += _holdout_exception_lines(ds, gate, slug)

    lines += ["", "## Known limits", ""]
    for key, where in (("taskNote", "taskNote"), ("splitNote", "splitNote")):
        if ds.get(key):
            lines.append(f"- {ds[key]} (ml/datasets/{slug}.json {where})")
    if group.get("levelNote"):
        lines.append(f"- {group['levelNote']} (ml/datasets/{slug}.json group.levelNote)")
    elif group.get("note"):
        lines.append(f"- {group['note']} (ml/datasets/{slug}.json group.note)")
    caveats = ds.get("labelQualityCaveats")
    if isinstance(caveats, dict) and caveats.get("note"):
        lines.append(f"- Label quality: {caveats['note']} (ml/datasets/{slug}.json labelQualityCaveats.note)")
    if ds.get("provenanceNote"):
        lines.append(f"- Provenance: {ds['provenanceNote']} (ml/datasets/{slug}.json provenanceNote)")
    lines += _known_limit_lines(ds, slug)
    exception = ds.get("holdoutMinimumException")
    if isinstance(exception, dict):
        lines.append(
            f"- The hold-out has {_v(exception.get('actual'))} images against the fixed minimum of {_v(exception.get('fixedMinimum'))} "
            f"({exception.get('key')}), accepted as a one-off exception by {exception.get('decidedBy')} on {exception.get('decidedOn')} "
            f"(ml/datasets/{slug}.json holdoutMinimumException; the Gate section states whether the gate honoured it and why). "
            "A smaller hold-out gives wider intervals; the intervals above are the ones that hold for it."
        )
    lines.append(
        "- The hold-out comes from the same dataset as the training images. No external test set was used, so the numbers say nothing about other hospitals, devices or populations."
    )
    sub = info.get("subsets")
    sub_src = _show(info["subsetsPath"]) if sub else None
    strata = _strata_line(report, info.get("reportPath"), reported=f"{sub_src} byStratum" if sub and sub.get("byStratum") else None)
    if strata:
        lines.append(strata)
    size_line = _size_limit_line(sub, sub_src, (metrics or {}).get("sensitivity")) if sub else None
    if size_line:
        lines.append(size_line)
    if isinstance(ds.get("preCrop"), dict) and (ds["preCrop"].get("rule")):
        lines.append(
            f"- Every image was cropped by the rule {ds['preCrop']['rule']!r} before the model saw it (section Input crop before the model); "
            "an upload that is not cropped the same way, or on which the crop's locator fails, is out of distribution, and the crops the "
            "review found to miss their target are listed there by name."
        )
    lines.append(
        f"- The model saw {_processed(ds, slug)}, one image at a time. The sidecar resizes an upload straight to 224 x 224 "
        "without keeping the aspect ratio, so an image prepared differently from the dataset (another size, crop or compression) can score differently."
    )
    serving = _serving_line(ds, slug)
    if serving:
        lines.append(serving)
    lines += [
        "- The score is not a calibrated probability: no calibration step follows training, and the threshold is chosen on validation images"
        + (
            f"; the hold-out expected calibration error is {_v(metrics.get('ece'))} ({mpath} ece)"
            if metrics and metrics.get("ece") is not None
            else ""
        )
        + "."
        + ("" if unevaluated else " The app shows the score from 0 to 1 with its risk band and the hold-out sensitivity, never a percentage confidence."),
    ]
    if unevaluated:
        val = meta.get("validation") or {}
        lines.append(
            f"- The validation numbers under Training come from {_v((val.get('samples') or {}).get('val'))} images in "
            f"{_v((val.get('samples') or {}).get('valClusters'))} clusters carved from the {training_groups} (torch-meta.json validation.samples). "
            "They chose the epoch and the threshold, so they are optimistic, and they are not a measure of how the model does on new "
            f"{_plural(str(group.get('level') or 'group'))}."
        )
    bands = _band_line(info["predictionsPath"], metrics.get("threshold")) if metrics else None
    if bands:
        lines.append(bands)
    lines += [
        "- An answer comes from one trained model's score, not a diagnosis; it can be confidently wrong.",
        "",
        "## Sources",
        "",
        "| File | SHA-256 |",
        "|---|---|",
    ]
    files = [
        info["model"]["path"],
        info["metaPath"],
        info["metricsPath"],
        info["predictionsPath"],
        info["gatePath"],
        info["datasetPath"],
        Path(settings_path or ts.SETTINGS_PATH),
    ]
    if info.get("subsetsPath"):
        files.append(info["subsetsPath"])
    if info.get("reportPath"):
        files.append(info["reportPath"])
    if info.get("splitPath"):
        files.append(info["splitPath"])
    if info.get("checksDir"):
        names = ("duplicates.json", "shortcut.json", "same-frame.json", "metadata-probe.json") + ((info["contentCheckName"],) if info.get("contentCheckName") else ())
        files += [info["checksDir"] / n for n in dict.fromkeys(names)]
    if info.get("baselinesPath"):
        files.append(info["baselinesPath"])
    for f in files:
        sha = _sha(f)
        if sha:
            lines.append(f"| {_show(f)} | {sha} |")
    return "\n".join(lines).replace("\u2014", "-") + "\n"


def write_card(slug: str, paths: CardPaths | None = None) -> Path | None:
    paths = paths or CardPaths()
    info = gather(slug, paths)
    if info is None:
        return None
    paths.cards_dir.mkdir(parents=True, exist_ok=True)
    out = paths.cards_dir / f"{slug}.md"
    out.write_text(render(info, paths.settings), encoding="utf-8", newline="\n")
    return out


def write_index(paths: CardPaths | None = None) -> Path:
    """docs/model-cards/README.md: one line per slug, its status and card, and no number."""
    paths = paths or CardPaths()
    wording = ts.load_task_wording(paths.datasets_dir / "task-wording.json")
    lines = [
        "# Model cards (Phase 4c)",
        "",
        "One card per imaging model trained on a rebuilt dataset. A card is written by ml/scripts/write_model_card.py from the "
        "evaluation, checks and settings files; every number in it names its file. This index shows no number: a model that "
        "is not served has its numbers only in its own card's Audit section, under a plain NOT SERVED notice (and none at all "
        "when its hold-out was never evaluated).",
        "",
        "| Slug | Task | Status | Card |",
        "|---|---|---|---|",
    ]
    rows = (_json(paths.summary) or {}).get("diseases") or {}
    for slug in SLUGS:
        info = gather(slug, paths)
        task = (wording.get(slug) or {}).get("name") or slug
        if info is None:
            status = "no model in this phase" if slug == "covid-19" else "no rebuilt model trained yet"
            if (rows.get(slug) or {}).get("servable") is True:
                # The older folder-layout model keeps its Phase 4a gate until its data is rebuilt.
                status += (
                    "; an older model from before Phase 4c is still served under the Phase 4a gate; the non-disease "
                    "baseline rule of 2026-10-08 applies when its replacement arrives"
                )
            lines.append(f"| {slug} | {task} | {status} | none |")
            continue
        status = "served" if info["served"] else "trained, NOT served"
        gate = info.get("gate") or {}
        decision = info.get("decision")
        if decision:
            # Words only, like every row: who kept it not served and when, and whether its hold-out was measured.
            status += f": kept not served by {_decider(decision)}'s decision of {_v(decision.get('decidedOn'))}"
            status += "; hold-out not evaluated" if info.get("unevaluated") else ""
        elif not info["served"] and gate.get("passed") is False and gate_failures(gate):
            status += f": failed the gate ({', '.join(gate_failures(gate))})"
        lines.append(f"| {slug} | {task} | {status} | [{slug}.md]({slug}.md) |")
    lines += [
        "",
        "## How a model gets here",
        "",
        "Per slug, after Phase 4b has written its split.csv and checks under the data root (C:\\SoftWellnessData):",
        "",
        "```",
        "python ml/scripts/training_settings.py --slug <slug>            # the fixed settings and the CPU time estimate",
        "python ml/scripts/train_imaging_transfer.py --slug <slug> --layout split   # one run; writes ml/artifacts/imaging-staging/<slug>/",
        "python ml/scripts/eval_imaging.py --staged --slug <slug>        # hold-out, into the staging folder only",
        "python ml/scripts/check_staged_gate.py --slug <slug>            # every gate condition; exit 0 only when all pass",
        "python ml/scripts/write_model_card.py --slug <slug>             # this card (NOT SERVED until promoted)",
        "python ml/scripts/promote_staged_model.py <slug>                # refuses unless the gate passes; then serves it",
        "```",
        "",
    ]
    paths.cards_dir.mkdir(parents=True, exist_ok=True)
    out = paths.cards_dir / "README.md"
    out.write_text("\n".join(lines), encoding="utf-8", newline="\n")
    return out


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Write the Phase 4c model cards")
    ap.add_argument("--slug", default="")
    ap.add_argument("--all", action="store_true")
    ap.add_argument("--data-root", default=None)
    args = ap.parse_args(argv)
    paths = CardPaths(data_root=Path(args.data_root) if args.data_root else None)
    slugs = SLUGS if args.all else ([args.slug] if args.slug else [])
    if not slugs:
        ap.error("give --slug or --all")
    try:
        for slug in slugs:
            out = write_card(slug, paths)
            if out:
                print(f"wrote {_show(out)}")
            elif not args.all:
                print(f"{slug}: no staged or promoted Phase 4c model, so no card", file=sys.stderr)
        print(f"wrote {_show(write_index(paths))}")
    except CardInputError as exc:  # for example a servedDecision.reason with a number: nothing more is written
        print(f"error: {exc}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())

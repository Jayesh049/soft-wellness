#!/usr/bin/env python3
"""Ingest LungHist700 (marlygotti/lunghist700 on Hugging Face) into <root>/imaging/lung-cancer/.

Task: carcinoma (1) vs non-tumour lung tissue (0) on an H&E histology image.

What this script reads, and why:
  * the repository listing at the commit pinned in ml/datasets/lung-cancer.json
    (sources[0].revision): file names, sizes and the LFS SHA-256 of every image, so
    each download is size- and hash-checked;
  * metadata.csv (12,208 bytes): the dataset's own label and patient table;
  * the 691 class-folder JPEGs, one file at a time into <root>/_tmp/lung-cancer/,
    each deleted as soon as it is processed (never the whole snapshot at once). The
    figshare original is a .rar file, which this pipeline cannot read.

Labels and groups come from metadata.csv (columns superclass, subclass, resolution,
image_id, patient_id), joined to each file on (superclass, subclass, resolution,
image_id) together; image_id alone is not unique:
  * label: superclass "aca" or "scc" with subclass bd, md or pd -> 1 (carcinoma);
    superclass "nor" with an empty subclass -> 0 (normal lung, "areas where the tumor
    has not spread", per the paper). Any other value stops the ingest (MetadataError).
  * group: patient_id, as "lh700-pNN". The paper splits patient-wise and says the csv
    "links each image to the associated patient ID".
  * every file must join exactly one row and every row one file; the folder must equal
    the class; anything in the repository other than the 691 images, metadata.csv,
    README.md and .gitattributes stops the ingest (no masks or extra sources).
  * the saved name carries no label: images/lh700-pNN/<magnification>_<12 hex of the
    SHA-1 of the source path>.jpg; the source path is kept in source_member.

The hold-out choice for the thin normal class (plan section 8) is made by
normal_holdout_choice() below from the metadata alone, with seed 20261007, and is
written into split.fixedHoldoutGroups and split.fixedTrainGroups of the config; this
script stops if the config and the rule disagree.

Images listed in group.dropImages of the config are not ingested: the pixels contradict
their patient_id and no overlapping field ties them to the right patient, so neither a
merge nor a re-filing is justified. Each entry names the source file and the metadata row
it must still join (the ingest stops otherwise); the drop is counted in source.json with
its reason. On --resume a row already in manifest.csv is taken out of it and its
processed file is moved to <slug folder>/dropped/ (kept for inspection, never read by a
check or the trainer). The other way to handle such an image is the user's decision to
join the two patients: group.groupMerges records each such decision (groups, reason,
decidedOn) and the split applies it through split.mergeGroups; this script stops
(MetadataError) when a groupMerges entry is not covered by a split.mergeGroups entry, names
a patient the metadata does not hold, or would join a pinned hold-out patient with a pinned
training patient. The list is copied into source.json.

    python ml/scripts/ingest/lung-cancer.py            # fresh ingest
    python ml/scripts/ingest/lung-cancer.py --resume   # continue after an error, or apply a new dropImages entry
    python ml/scripts/ingest/lung-cancer.py --choose   # print the rule's hold-out choice only (metadata only)
    python ml/scripts/check_same_frame.py --slug lung-cancer   # look at each pair; list it in split.mergeGroups
    python ml/scripts/split_grouped.py --slug lung-cancer
    python ml/scripts/check_same_frame.py --slug lung-cancer   # again, bound to split.csv
    python ml/scripts/check_duplicate_leakage.py --layout split --slug lung-cancer
    python ml/scripts/check_shortcut_leakage.py --layout split --slug lung-cancer
    python ml/scripts/ingest/lung-cancer.py --probe   # metadata-only probe: checks/metadata-probe.json

Four fields are filed under two patient_id values: check_same_frame.py found p05+p06,
p07+p31 and p36+p40; review:lung-cancer found p20+p21 (a 2x zoom overlapping 9.5% of
the 40x image, below the check's minOverlap). split.mergeGroups in the config joins all
four (see group.levelNote and sameFrameCheck.note), and a fifth pair by the user's
decision of 2026-10-08: p14+p16 (group.groupMerges), because aca_md/aca_md_20x_9.jpg is
filed under p16 but belongs with p14 by stain and image_id run.

The --probe output (checks/metadata-probe.json) records the split.csv and manifest.csv
SHA-256 it was measured on, and a "probes" view (one family per feature set, with the
hold-out AUROC and accuracy) that compute_baselines.py reads as a recorded baseline.
"""
from __future__ import annotations

import argparse
import csv
import hashlib
import io
import itertools
import json
import random
import re
import sys
import threading
import time
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from fetch_remote import free_bytes, hf_download, hf_list, hf_revision, make_session  # noqa: E402
from imaging_common import load_dataset_config, manifest_csv_path  # noqa: E402
from imaging_ingest import Ingest  # noqa: E402
from imaging_process import read_manifest  # noqa: E402

SLUG = "lung-cancer"
LOG_LABEL = "ingest:lung-cancer"
SOURCE_ID = "lunghist700"
REPO_ID = "marlygotti/lunghist700"
METADATA = "metadata.csv"
OTHER_FILES = {".gitattributes", "README.md", METADATA}
SEED = 20261007
PREFETCH = 4  # downloads in flight while the main thread processes; at most about 8 MB in _tmp

POSITIVE = {("aca", "bd"), ("aca", "md"), ("aca", "pd"), ("scc", "bd"), ("scc", "md"), ("scc", "pd")}
NEGATIVE = {("nor", "")}
MAGNIFICATIONS = ("20x", "40x")
REQUIRED_COLUMNS = ("superclass", "subclass", "resolution", "image_id", "patient_id")
FILE_RE = re.compile(r"(?P<folder>[a-z]+(?:_[a-z]+)?)/(?P<sup>[a-z]+)(?:_(?P<sub>[a-z]+))?_(?P<res>\d+x)_(?P<id>\d+)\.jpg")


class MetadataError(RuntimeError):
    """The dataset's own metadata contradicts what the plan and the config expect: stop, do not work around it."""


def group_of(patient_id: str | int) -> str:
    return f"lh700-p{int(patient_id):02d}"


def class_name(superclass: str, subclass: str) -> str:
    return f"{superclass}_{subclass}" if subclass else superclass


def label_of(superclass: str, subclass: str) -> int:
    """1 for adenocarcinoma or squamous cell carcinoma (any differentiation), 0 for normal tissue; else MetadataError."""
    key = (superclass, subclass)
    if key in POSITIVE:
        return 1
    if key in NEGATIVE:
        return 0
    raise MetadataError(f"class {class_name(superclass, subclass)!r} is neither carcinoma (aca/scc with bd, md or pd) nor normal (nor)")


def parse_metadata(text: str) -> dict[tuple[str, str, str, int], dict[str, Any]]:
    """metadata.csv -> {(superclass, subclass, resolution, image_id): {"label", "group", "extra"}}.

    Raises MetadataError on a missing column, an unknown class or magnification, a
    non-numeric image_id or patient_id, or a repeated (class, magnification, image_id).
    """
    reader = csv.DictReader(io.StringIO(text.lstrip("\ufeff")))
    missing = [c for c in REQUIRED_COLUMNS if c not in (reader.fieldnames or [])]
    if missing:
        raise MetadataError(f"{METADATA} lacks the columns {missing}; found {reader.fieldnames}")
    out: dict[tuple[str, str, str, int], dict[str, Any]] = {}
    for n, r in enumerate(reader, start=2):
        sup = (r["superclass"] or "").strip().lower()
        sub = (r["subclass"] or "").strip().lower()
        res = (r["resolution"] or "").strip().lower()
        image_id = (r["image_id"] or "").strip()
        patient = (r["patient_id"] or "").strip()
        try:
            label = label_of(sup, sub)
        except MetadataError as exc:
            raise MetadataError(f"{METADATA}:{n}: {exc}") from None
        if res not in MAGNIFICATIONS:
            raise MetadataError(f"{METADATA}:{n}: resolution {r['resolution']!r} is not 20x or 40x")
        if not image_id.isdigit() or not patient.isdigit():
            raise MetadataError(f"{METADATA}:{n}: image_id {image_id!r} or patient_id {patient!r} is not a number")
        key = (sup, sub, res, int(image_id))
        if key in out:
            raise MetadataError(f"{METADATA}:{n}: {class_name(sup, sub)} {res} image_id {image_id} appears twice")
        out[key] = {
            "label": label,
            "group": group_of(patient),
            "extra": {
                "patientId": int(patient),
                "tissueClass": class_name(sup, sub),
                "carcinomaType": sup if label else None,
                "differentiation": sub or None,
                "magnification": res,
                "imageId": int(image_id),
            },
        }
    return out


def parse_image_path(path: str) -> tuple[str, str, str, int]:
    """'aca_bd/aca_bd_20x_0.jpg' -> ('aca', 'bd', '20x', 0); MetadataError unless the folder equals the class."""
    m = FILE_RE.fullmatch(path)
    if not m:
        raise MetadataError(f"{path}: not <class folder>/<class>_<magnification>_<id>.jpg")
    sup, sub = m.group("sup"), m.group("sub") or ""
    if m.group("folder") != class_name(sup, sub):
        raise MetadataError(f"{path}: the folder {m.group('folder')!r} differs from the file's class {class_name(sup, sub)!r}")
    return sup, sub, m.group("res"), int(m.group("id"))


def join_files(paths: list[str], meta: dict[tuple[str, str, str, int], dict[str, Any]]) -> dict[str, tuple[str, str, str, int]]:
    """{repository path: metadata key} for every image; MetadataError on an extra file, an unjoined file or row, or a repeat."""
    joined: dict[str, tuple[str, str, str, int]] = {}
    seen: dict[tuple[str, str, str, int], str] = {}
    unexpected = []
    for p in sorted(paths):
        if p in OTHER_FILES:
            continue
        if not p.endswith(".jpg"):
            unexpected.append(p)
            continue
        key = parse_image_path(p)
        if key in seen:
            raise MetadataError(f"{p} and {seen[key]} name the same metadata row")
        if key not in meta:
            raise MetadataError(f"{p} has no row in {METADATA}")
        seen[key] = p
        joined[p] = key
    if unexpected:
        raise MetadataError(f"files other than the class-folder JPEGs and the metadata: {unexpected[:10]} ({len(unexpected)})")
    rows_without = [k for k in meta if k not in seen]
    if rows_without:
        raise MetadataError(f"{len(rows_without)} {METADATA} rows have no image, e.g. {rows_without[:5]}")
    return joined


def saved_name(path: str, rec: dict[str, Any]) -> str:
    """A label-free saved name: <group>/<magnification>_<12 hex of the SHA-1 of the source path>.jpg."""
    digest = hashlib.sha1(path.encode("utf-8")).hexdigest()[:12]
    return f"{rec['group']}/{rec['extra']['magnification']}_{digest}.jpg"


def summarise(meta: dict[tuple[str, str, str, int], dict[str, Any]]) -> dict[str, Any]:
    """Counts by label, class, magnification and patient, from the metadata alone."""
    by_group: dict[str, Counter] = defaultdict(Counter)
    for rec in meta.values():
        by_group[rec["group"]][rec["label"]] += 1
    normal = sorted(g for g, c in by_group.items() if c[0])
    mixed = [g for g in normal if by_group[g][1]]
    return {
        "images": {str(y): sum(1 for r in meta.values() if r["label"] == y) for y in (0, 1)},
        "patients": len(by_group),
        "patientsWithLabel": {str(y): sum(1 for c in by_group.values() if c[y]) for y in (0, 1)},
        "normalTissuePatients": normal,
        "normalAndCarcinomaPatients": mixed,
        "normalOnlyPatients": [g for g in normal if g not in mixed],
        "imagesByClass": dict(sorted(Counter(r["extra"]["tissueClass"] for r in meta.values()).items())),
        "imagesByMagnificationAndLabel": {
            f"{m}|{y}": n for (m, y), n in sorted(Counter((r["extra"]["magnification"], r["label"]) for r in meta.values()).items())
        },
        "imagesPerPatient": {g: {str(y): c[y] for y in (0, 1) if c[y]} for g, c in sorted(by_group.items())},
    }


def check_expected(summary: dict[str, Any], expected: dict[str, Any]) -> None:
    """Stop when the metadata no longer holds the images and patients counted on 2026-10-08."""
    got = {
        "images": summary["images"]["0"] + summary["images"]["1"],
        "positiveImages": summary["images"]["1"],
        "negativeImages": summary["images"]["0"],
        "patients": summary["patients"],
        "normalTissuePatients": len(summary["normalTissuePatients"]),
        "normalAndCarcinomaPatients": len(summary["normalAndCarcinomaPatients"]),
    }
    wrong = {k: (got[k], expected[k]) for k in got if k in expected and got[k] != expected[k]}
    if wrong:
        raise MetadataError(f"counts differ from ml/datasets/{SLUG}.json expected (got, expected): {wrong}")


def _round_half_up(x: float) -> int:
    return int(x + 0.5)


def normal_holdout_choice(
    meta: dict[tuple[str, str, str, int], dict[str, Any]],
    *,
    fraction: float,
    seed: int = SEED,
    tolerance: int = 5,
    min_magnification_share: float = 1 / 3,
) -> dict[str, Any]:
    """The normal-tissue patients to hold out, chosen from the metadata alone (no pixels, no model).

    Rule (plan section 8: about 4 normal-tissue patients and about 45 normal images):
      1. Normal-tissue patients are those with any "nor" image. They form two strata,
         as in split_grouped.py: "mixed" (normal and carcinoma images) and "negative"
         (normal only).
      2. From each stratum hold out round-half-up(fraction x patients) (at least one
         when it has two or more), the number split_grouped.assign() would draw.
      3. A combination is acceptable when its held-out normal images are within
         `tolerance` of round-half-up(fraction x all normal images) and each
         magnification (20x, 40x) holds at least `min_magnification_share` of them.
      4. The acceptable combinations, as sorted tuples of group keys, are sorted, and
         random.Random("<seed>:lung-cancer:normal-holdout").choice() picks one.
    The other normal-tissue patients are pinned to training, so the split cannot add more.
    """
    normal_by_group: dict[str, Counter] = defaultdict(Counter)
    carcinoma: Counter = Counter()
    for rec in meta.values():
        if rec["label"] == 0:
            normal_by_group[rec["group"]][rec["extra"]["magnification"]] += 1
        else:
            carcinoma[rec["group"]] += 1
    mixed = sorted(g for g in normal_by_group if carcinoma[g])
    only = sorted(g for g in normal_by_group if not carcinoma[g])

    def take(n: int) -> int:
        k = _round_half_up(fraction * n) if n >= 2 else 0
        return max(1, k) if n >= 2 and fraction > 0 else k

    k_mixed, k_only = take(len(mixed)), take(len(only))
    total_normal = sum(sum(c.values()) for c in normal_by_group.values())
    target = _round_half_up(fraction * total_normal)
    acceptable = []
    combos = 0
    for a in itertools.combinations(mixed, k_mixed):
        for b in itertools.combinations(only, k_only):
            combos += 1
            chosen = tuple(sorted(a + b))
            n = sum(sum(normal_by_group[g].values()) for g in chosen)
            by_mag = {m: sum(normal_by_group[g][m] for g in chosen) for m in MAGNIFICATIONS}
            if abs(n - target) <= tolerance and n and all(v >= min_magnification_share * n for v in by_mag.values()):
                acceptable.append(chosen)
    if not acceptable:
        raise MetadataError(f"no combination of {k_mixed} mixed and {k_only} normal-only patients meets the rule (target {target} +/- {tolerance})")
    acceptable.sort()
    chosen = random.Random(f"{seed}:lung-cancer:normal-holdout").choice(acceptable)
    held = sum(sum(normal_by_group[g].values()) for g in chosen)
    return {
        "holdout": list(chosen),
        "train": sorted(g for g in normal_by_group if g not in chosen),
        "mixedPatients": mixed,
        "normalOnlyPatients": only,
        "heldOutPerStratum": {"mixed": k_mixed, "negative": k_only},
        "targetNormalImages": target,
        "tolerance": tolerance,
        "minMagnificationShare": round(min_magnification_share, 4),
        "combinations": combos,
        "acceptableCombinations": len(acceptable),
        "heldOutNormalImages": held,
        "heldOutNormalByMagnification": {m: sum(normal_by_group[g][m] for g in chosen) for m in MAGNIFICATIONS},
        "heldOutCarcinomaImagesFromTheseNormalPatients": sum(carcinoma[g] for g in chosen),
        "seedString": f"{seed}:lung-cancer:normal-holdout",
    }


def source_geometry(rows: list[dict[str, Any]]) -> Counter:
    """Counter of (source width, source height, source mode, label) over manifest rows."""
    return Counter((r["extra"]["source_width"], r["extra"]["source_height"], r["extra"]["source_mode"], r["label"]) for r in rows)


MODE_CODES = {"L": 0, "RGB": 1, "RGBA": 2, "P": 3, "CMYK": 4, "I;16": 5, "I": 6, "F": 7}
PROBE_FEATURES: dict[str, Any] = {
    # file properties a model could pick up without looking at the tissue
    "sourceFileBytes": lambda r: [r["extra"]["sourceFileBytes"]],
    "savedFileBytes": lambda r: [r["bytes"]],
    "sourceSizeAndMode": lambda r: [r["extra"]["source_width"], r["extra"]["source_height"], MODE_CODES.get(r["extra"]["source_mode"], -1)],
    "savedSize": lambda r: [r["width"], r["height"]],
    "allFileProperties": lambda r: [
        r["extra"]["sourceFileBytes"], r["bytes"], r["extra"]["source_width"], r["extra"]["source_height"],
        MODE_CODES.get(r["extra"]["source_mode"], -1), r["width"], r["height"],
    ],
    # a metadata column, not a file property: shown for reference
    "magnification": lambda r: [20 if r["extra"]["magnification"] == "20x" else 40],
}


def metadata_probe(rows: list[dict[str, Any]], sides: dict[str, tuple[str, str]], *, depth: int = 2, folds: int = 5) -> dict[str, Any]:
    """Can file size, image size or mode predict the label without the pixels?

    `rows` are manifest rows, `sides` maps each path to (split, cluster) from split.csv.
    For each feature set: a depth-limited decision tree fitted on the training rows only
    and scored on the hold-out (accuracy against the hold-out majority rate, balanced
    accuracy, AUROC of its probability), the single-feature AUROC on the hold-out with
    the direction taken from training, and a cluster-grouped cross-validation accuracy
    on training against the training majority rate.
    """
    from sklearn.model_selection import GroupKFold, cross_val_predict  # noqa: PLC0415
    from sklearn.tree import DecisionTreeClassifier  # noqa: PLC0415

    from imaging_metrics import auroc  # noqa: PLC0415

    train = [r for r in rows if sides[r["path"]][0] == "train"]
    hold = [r for r in rows if sides[r["path"]][0] == "holdout"]
    ytr = [int(r["label"]) for r in train]
    yho = [int(r["label"]) for r in hold]
    groups = [sides[r["path"]][1] for r in train]

    def majority(y: list[int]) -> float:
        p = sum(y) / len(y)
        return max(p, 1 - p)

    def balanced(y: list[int], pred: list[int]) -> float:
        pos = [p for t, p in zip(y, pred) if t == 1]
        neg = [p for t, p in zip(y, pred) if t == 0]
        return (sum(pos) / len(pos) + sum(1 - p for p in neg) / len(neg)) / 2

    out: dict[str, Any] = {
        "method": f"DecisionTreeClassifier(max_depth={depth}) fitted on train only; hold-out scored once; GroupKFold({folds}) by split.csv cluster on train",
        "trainImages": len(train),
        "holdoutImages": len(hold),
        "trainMajorityRate": round(majority(ytr), 4),
        "holdoutMajorityRate": round(majority(yho), 4),
        "features": {},
    }
    for name, fn in PROBE_FEATURES.items():
        xtr = [fn(r) for r in train]
        xho = [fn(r) for r in hold]
        clf = DecisionTreeClassifier(max_depth=depth, random_state=0).fit(xtr, ytr)
        pred = [int(p) for p in clf.predict(xho)]
        prob = [float(p) for p in clf.predict_proba(xho)[:, list(clf.classes_).index(1)]] if 1 in clf.classes_ else [0.0] * len(hold)
        cv = [int(p) for p in cross_val_predict(DecisionTreeClassifier(max_depth=depth, random_state=0), xtr, ytr, groups=groups, cv=GroupKFold(folds))]
        rec: dict[str, Any] = {
            "distinctValues": len({tuple(v) for v in xtr + xho}),
            "holdoutAccuracy": round(sum(p == y for p, y in zip(pred, yho)) / len(yho), 4),
            "holdoutBalancedAccuracy": round(balanced(yho, pred), 4),
            "holdoutTreeAuroc": round(auroc(yho, prob), 4),
            "trainGroupedCvAccuracy": round(sum(p == y for p, y in zip(cv, ytr)) / len(ytr), 4),
            "trainGroupedCvBalancedAccuracy": round(balanced(ytr, cv), 4),
        }
        if len(xtr[0]) == 1:
            tr_auc = auroc(ytr, [v[0] for v in xtr])
            sign = 1.0 if tr_auc is None or tr_auc >= 0.5 else -1.0
            rec["trainAuroc"] = round(tr_auc, 4) if tr_auc is not None else None
            rec["holdoutAurocDirectionFromTrain"] = round(auroc(yho, [sign * v[0] for v in xho]), 4)
            for part, xs, ys in (("train", xtr, ytr), ("holdout", xho, yho)):
                for y in (0, 1):
                    vals = sorted(v[0] for v, t in zip(xs, ys) if t == y)
                    rec[f"{part}Median|{y}"] = vals[len(vals) // 2] if vals else None
        rec["holdoutAboveMajority"] = rec["holdoutAccuracy"] > out["holdoutMajorityRate"]
        rec["trainCvAboveMajority"] = rec["trainGroupedCvAccuracy"] > out["trainMajorityRate"]
        out["features"][name] = rec
    return out


# -- broad same-field search (--field-search) ---------------------------------------------
#
# check_same_frame.py keeps the candidatesPerImage best-voted partners of each image and
# asks for minOverlap (0.25 here) and minInliers (20). LungHist700 has a field filed under
# two patients where a 40x image overlaps only 9.5% of itself with a 20x image (p20
# aca_pd_20x_304 ~ p21 aca_pd_40x_306), which that rule cannot see, and which a full
# pairwise SIFT match with 1,500 features misses too (its few true matches lose the RANSAC
# vote to degenerate ones). This search uses the microscope's own geometry instead: one
# field captured twice is a shift at scale 1 (same magnification) or 2 (20x to 40x),
# without rotation.
#  1. SIFT on the 2x-upsampled grey image, so 20x texture meets 40x texture.
#  2. Candidates. Every descriptor's `knn` nearest neighbours among all images (FLANN).
#     The correspondences between two images of different patient_id values vote for the
#     shift t = p_b - s * p_a at s = 0.5, 1 and 2 (bins of voteBin px, four offset grids);
#     a pair with at least minVotes votes in one bin is a candidate, with the mean shift
#     of that bin (vote_candidates).
#  3. Each candidate is scored at its voted transform: the Pearson r of high-pass texture
#     over the overlap rectangle (the lower magnification is always the one enlarged).
#     From r >= refineFromR on, the shift is refined over +-refinePx px and the same r is
#     taken with the shift moved by nullShiftPx (the null). A true field scores far above
#     refineFromR at its voted shift (p20~p21: 0.68; unrelated pairs: about 0.0 to 0.05).
#  4. One field (is_field_match): an overlap of minOverlapPixels, r >= minR and r above the
#     null by minRAboveNull. Every match is then fitted freely (3000 SIFT features, ratio
#     test, RANSAC similarity) to show its scale and rotation without the assumption.
# Known gaps: a rotated or mirrored re-capture; a pair whose true correspondences reach
# fewer than minVotes among the global neighbours.

FIELD_SEARCH: dict[str, Any] = {
    "features": 1500,
    "upsample": 2.0,
    "knn": 8,
    "flannChecks": 64,
    "voteScales": [0.5, 1.0, 2.0],
    "voteBin": 6.0,
    "minVotes": 3,
    "refineFromR": 0.15,
    "refinePx": 1,
    "nullShiftPx": 40,
    "highPassSigma": 2.0,
    "edgeMarginPx": 3,
    "freeFitFeatures": 3000,
    "rule": {"minOverlapPixels": 3000, "minR": 0.4, "minRAboveNull": 0.3},
}


def is_field_match(rec: dict[str, Any], rule: dict[str, Any]) -> bool:
    """One field: enough overlap, and high-pass texture that agrees well and far above its shifted null."""
    if rec.get("r") is None or rec.get("overlapPixels", 0) < rule["minOverlapPixels"]:
        return False
    null = max(rec.get("rNull") or [0.0])
    return rec["r"] >= rule["minR"] and rec["r"] - null >= rule["minRAboveNull"]


def vote_candidates(pa: Any, pb: Any, pair: Any, *, scales: list[float], bin_px: float, min_votes: int) -> dict[int, tuple[int, float, float, float]]:
    """{pair id: (most votes in one shift bin, its scale, mean shift x, mean shift y)} for the pairs with min_votes or more.

    pa, pb: (n, 2) matched keypoint coordinates in image a and image b; pair: (n,) pair id
    of each correspondence. A correspondence votes for the shift t = pb - s * pa at each
    scale s; four grids offset by half a bin keep a cluster from being cut by a bin edge.
    """
    import numpy as np  # noqa: PLC0415

    best: dict[int, tuple[int, float, float, float]] = {}
    pair = np.asarray(pair, np.int64)
    if not len(pair):
        return best
    for scale in scales:
        t = np.asarray(pb, np.float64) - scale * np.asarray(pa, np.float64)
        for ox in (0.0, bin_px / 2):
            for oy in (0.0, bin_px / 2):
                tx = np.floor((t[:, 0] + ox) / bin_px).astype(np.int64) + 4096
                ty = np.floor((t[:, 1] + oy) / bin_px).astype(np.int64) + 4096
                key = (pair * 8192 + tx) * 8192 + ty
                uk, inv, cnt = np.unique(key, return_inverse=True, return_counts=True)
                sx = np.bincount(inv, weights=t[:, 0], minlength=len(uk))
                sy = np.bincount(inv, weights=t[:, 1], minlength=len(uk))
                strong = np.flatnonzero(cnt >= min_votes)
                for u in strong[np.argsort(-cnt[strong], kind="stable")]:
                    p = int(uk[u] // (8192 * 8192))
                    if cnt[u] > best.get(p, (0,))[0]:
                        best[p] = (int(cnt[u]), float(scale), float(sx[u] / cnt[u]), float(sy[u] / cnt[u]))
    return best


def texture_r(ga: Any, gb: Any, scale: float, tx: float, ty: float, *, sigma: float = 2.0, margin: int = 3) -> tuple[float | None, int]:
    """(Pearson r of high-pass texture, overlap pixels) of A mapped onto B by p_b = scale * p_a + t, over the overlap rectangle.

    The image with the lower magnification is enlarged: scale < 1 is turned around and B
    is mapped onto A. Only the overlap rectangle (shrunk by `margin` px) is warped.
    """
    import cv2  # noqa: PLC0415
    import numpy as np  # noqa: PLC0415

    if scale < 1:
        ga, gb, scale, tx, ty = gb, ga, 1.0 / scale, -tx / scale, -ty / scale
    hb, wb = gb.shape
    ha, wa = ga.shape
    x0, y0 = max(0.0, tx) + margin, max(0.0, ty) + margin
    x1, y1 = min(float(wb), tx + scale * wa) - margin, min(float(hb), ty + scale * ha) - margin
    x0, y0, x1, y1 = int(np.ceil(x0)), int(np.ceil(y0)), int(np.floor(x1)), int(np.floor(y1))
    if x1 - x0 < 8 or y1 - y0 < 8:
        return None, 0
    m = np.float32([[scale, 0.0, tx - x0], [0.0, scale, ty - y0]])
    warped = cv2.warpAffine(ga, m, (x1 - x0, y1 - y0), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REFLECT)
    crop = gb[y0:y1, x0:x1]
    a = warped - cv2.GaussianBlur(warped, (0, 0), sigma)
    b = crop - cv2.GaussianBlur(crop, (0, 0), sigma)
    if a.std() < 1e-3 or b.std() < 1e-3:
        return None, int(a.size)
    return float(np.corrcoef(a.ravel(), b.ravel())[0, 1]), int(a.size)


def _free_fit(ga8: Any, gb8: Any, features: int, up: float) -> dict[str, Any]:
    """Unconstrained check of a match: SIFT on both upsampled images, ratio test, RANSAC similarity."""
    import cv2  # noqa: PLC0415
    import numpy as np  # noqa: PLC0415

    cv2.setRNGSeed(SEED)
    sift = cv2.SIFT_create(nfeatures=features)
    kps = []
    for g in (ga8, gb8):
        kp, d = sift.detectAndCompute(cv2.resize(g, None, fx=up, fy=up, interpolation=cv2.INTER_CUBIC), None)
        kps.append((np.float32([k.pt for k in kp]).reshape(-1, 2) / up, d))
    (pa, da), (pb, db) = kps
    if da is None or db is None or len(da) < 2 or len(db) < 2:
        return {"matches": 0}
    good = [m[0] for m in cv2.BFMatcher(cv2.NORM_L2).knnMatch(da, db, k=2) if len(m) == 2 and m[0].distance < 0.8 * m[1].distance]
    if len(good) < 6:
        return {"matches": len(good)}
    m, inl = cv2.estimateAffinePartial2D(pa[[g.queryIdx for g in good]], pb[[g.trainIdx for g in good]],
                                         method=cv2.RANSAC, ransacReprojThreshold=4.0, maxIters=5000, confidence=0.999)
    if m is None:
        return {"matches": len(good)}
    return {
        "matches": len(good), "inliers": int(inl.sum()), "scale": round(float(np.hypot(m[0, 0], m[1, 0])), 4),
        "rotationDeg": round(float(np.degrees(np.arctan2(m[1, 0], m[0, 0]))), 2),
    }


def field_search(*, root: str | Path | None = None, settings: dict[str, Any] | None = None) -> dict[str, Any]:
    """Cross-patient same-field pairs of the manifest images, the groups they join, and where they sit in split.csv."""
    import cv2  # noqa: PLC0415
    import numpy as np  # noqa: PLC0415

    from imaging_common import read_split, slug_data_dir  # noqa: PLC0415
    from split_grouped import split_settings  # noqa: PLC0415

    s = {**FIELD_SEARCH, **(settings or {})}
    t0 = time.time()
    mpath = manifest_csv_path(SLUG, root)
    manifest_sha = hashlib.sha256(mpath.read_bytes()).hexdigest()
    rows = sorted(read_manifest(mpath), key=lambda r: r["path"])
    base = slug_data_dir(SLUG, root)
    n = len(rows)
    gid = {g: k for k, g in enumerate(sorted({r["group"] for r in rows}))}
    group_of_img = np.array([gid[r["group"]] for r in rows], np.int64)
    grey = [cv2.imread(str(base / r["path"]), cv2.IMREAD_GRAYSCALE) for r in rows]

    # 1. features
    sift = cv2.SIFT_create(nfeatures=int(s["features"]))
    up = float(s["upsample"])
    pts, desc = [], []
    for g in grey:
        kp, d = sift.detectAndCompute(cv2.resize(g, None, fx=up, fy=up, interpolation=cv2.INTER_CUBIC), None)
        pts.append(np.float32([k.pt for k in kp]).reshape(-1, 2) / up)
        desc.append(np.clip(np.rint(d), 0, 255).astype(np.uint8) if d is not None else np.zeros((0, 128), np.uint8))  # SIFT values are 0..255
    sizes = np.array([len(d) for d in desc], np.int64)
    owner = np.repeat(np.arange(n, dtype=np.int64), sizes)
    all_pts = np.concatenate(pts)
    flat = np.concatenate(desc).astype(np.float32)
    del pts, desc
    print(f"  {int(sizes.sum()):,} keypoints of {n} images in {time.time() - t0:.0f} s", flush=True)

    # 2. candidates from the global neighbours
    index = cv2.flann.Index(flat, dict(algorithm=1, trees=4))
    k = int(s["knn"])
    nbr = np.empty((len(flat), k), np.int64)
    for start in range(0, len(flat), 100_000):
        idx, _ = index.knnSearch(flat[start: start + 100_000], k, params=dict(checks=int(s["flannChecks"])))
        nbr[start: start + 100_000] = idx
    del index, flat
    q = np.repeat(np.arange(len(nbr), dtype=np.int64), k)
    nb = nbr.reshape(-1)
    del nbr
    ia, ib = owner[q], owner[nb]
    keep = group_of_img[ia] != group_of_img[ib]
    q, nb, ia, ib = q[keep], nb[keep], ia[keep], ib[keep]
    _, first = np.unique(q * n + ib, return_index=True)  # the nearest neighbour per (query, other image)
    q, nb, ia, ib = q[first], nb[first], ia[first], ib[first]
    swap = ia > ib  # orient each correspondence as (lower image index, higher)
    pa = np.where(swap[:, None], all_pts[nb], all_pts[q])
    pb = np.where(swap[:, None], all_pts[q], all_pts[nb])
    pair = np.where(swap, ib, ia) * n + np.where(swap, ia, ib)
    correspondences = int(len(pair))
    pairs_with_any = int(len(np.unique(pair)))
    cand = vote_candidates(pa, pb, pair, scales=list(s["voteScales"]), bin_px=float(s["voteBin"]), min_votes=int(s["minVotes"]))
    del q, nb, ia, ib, pa, pb, pair, all_pts, owner
    print(f"  {len(cand):,} candidate pairs of {pairs_with_any:,} with any correspondence ({time.time() - t0:.0f} s)", flush=True)

    # 3. texture r at the voted transform, refined over +-refinePx
    sig, mar, rp, shift = float(s["highPassSigma"]), int(s["edgeMarginPx"]), int(s["refinePx"]), float(s["nullShiftPx"])
    grey_f = [g.astype(np.float32) for g in grey]
    scored: list[dict[str, Any]] = []
    r_at_vote: list[tuple[int, int, float]] = []  # (i, j, r at the voted shift) of every candidate with an overlap
    for c, (p, (votes, scale, tx, ty)) in enumerate(sorted(cand.items())):
        i, j = divmod(p, n)
        if c and c % 5000 == 0:
            print(f"  {c:,} of {len(cand):,} candidates scored ({time.time() - t0:.0f} s)", flush=True)
        r0, n0 = texture_r(grey_f[i], grey_f[j], scale, tx, ty, sigma=sig, margin=mar)
        if r0 is None:
            continue
        r_at_vote.append((i, j, r0))
        if r0 < float(s["refineFromR"]):  # texture unrelated at the voted shift: no refinement, no null
            continue
        best_r, best_n, best_t = r0, n0, (tx, ty)
        for dx in range(-rp, rp + 1):
            for dy in range(-rp, rp + 1):
                r, n_ok = texture_r(grey_f[i], grey_f[j], scale, tx + dx, ty + dy, sigma=sig, margin=mar)
                if r is not None and r > best_r:
                    best_r, best_n, best_t = r, n_ok, (tx + dx, ty + dy)
        nulls = []
        for ddx, ddy in ((shift, 0), (-shift, 0), (0, shift), (0, -shift)):
            v, _ = texture_r(grey_f[i], grey_f[j], scale, best_t[0] + ddx, best_t[1] + ddy, sigma=sig, margin=mar)
            if v is not None:
                nulls.append(round(v, 4))
        a, b = rows[i], rows[j]
        area_a, area_b = a["width"] * a["height"], b["width"] * b["height"]
        smaller = min(scale * scale * area_a, area_b) if scale >= 1 else min(area_b / (scale * scale), area_a)  # in the enlarged frame
        rec = {
            "votes": votes, "scale": scale, "shift": [round(best_t[0], 2), round(best_t[1], 2)],
            "r": round(best_r, 4), "rNull": nulls, "overlapPixels": best_n, "overlapOfSmaller": round(best_n / smaller, 4),
            "a": a["path"], "b": b["path"], "sourceA": a["source_member"].split(":", 1)[-1], "sourceB": b["source_member"].split(":", 1)[-1],
            "groupA": a["group"], "groupB": b["group"], "labelA": a["label"], "labelB": b["label"],
        }
        rec["sameField"] = is_field_match(rec, s["rule"])
        scored.append(rec)
    same = sorted((r for r in scored if r["sameField"]), key=lambda x: (x["groupA"], x["groupB"], x["a"], x["b"]))
    for rec in same:  # 4. the free fit, without the microscope assumption
        i = next(k for k, r in enumerate(rows) if r["path"] == rec["a"])
        j = next(k for k, r in enumerate(rows) if r["path"] == rec["b"])
        rec["freeFit"] = _free_fit(grey[i], grey[j], int(s["freeFitFeatures"]), up)
    others = sorted((r for r in scored if not r["sameField"]), key=lambda x: -x["r"])
    same_pairs = {(r["a"], r["b"]) for r in same}
    best_other = {(r["a"], r["b"]): r["r"] for r in others}  # refined r where refined, else r at the voted shift
    r_other = np.array([best_other.get((rows[i]["path"], rows[j]["path"]), v) for i, j, v in r_at_vote if (rows[i]["path"], rows[j]["path"]) not in same_pairs] or [0.0])

    joined: dict[str, str] = {}
    for gs in split_settings(SLUG)["merge_groups"]:
        for g in gs:
            joined[g] = gs[0]
    unjoined = [p for p in same if joined.get(p["groupA"], p["groupA"]) != joined.get(p["groupB"], p["groupB"])]
    where = {sr.path: (sr.split, sr.cluster) for sr in read_split(SLUG, root)}
    cross = [p for p in same if where[p["a"]][0] != where[p["b"]][0]]
    unmerged = [p for p in same if where[p["a"]][0] == where[p["b"]][0] and where[p["a"]][1] != where[p["b"]][1]]
    verdict = "leaking" if cross else ("unmerged" if unmerged or unjoined else "ok")
    return {
        "slug": SLUG,
        "verdict": verdict,
        "method": (
            "SIFT on the 2x-upsampled grey image; global FLANN neighbours between images of two patient_id values vote for "
            "the shift at scales 0.5, 1 and 2 (no rotation); every pair with minVotes in one bin is scored at its voted "
            "transform by high-pass texture r over the overlap rectangle; from refineFromR on, the shift is refined over "
            "+-refinePx and compared with the shift moved by nullShiftPx; sameField = is_field_match(rule); each match is "
            "then fitted freely (freeFit)"
        ),
        "settings": s,
        "manifestSha256": manifest_sha,
        "images": n,
        "crossPatientPairs": int(sum(1 for i in range(n) for j in range(i + 1, n) if group_of_img[i] != group_of_img[j])),
        "correspondences": correspondences,
        "pairsWithAnyCorrespondence": pairs_with_any,
        "candidatePairs": len(cand),
        "scoredPairs": len(r_at_vote),
        "refinedPairs": len(scored),
        "notSameFieldR": {
            "max": round(float(r_other.max()), 4), "p99": round(float(np.percentile(r_other, 99)), 4),
            "p50": round(float(np.median(r_other)), 4), "n": int(len(r_other)),
            "note": "r of every scored candidate that is not a same-field pair (refined r where it was refined)",
        },
        "sameFieldPairs": same,
        "groupPairsJoined": [list(t) for t in sorted({tuple(sorted((p["groupA"], p["groupB"]))) for p in same})],
        "notInMergeGroups": [{"a": p["a"], "b": p["b"], "groups": [p["groupA"], p["groupB"]]} for p in unjoined],
        "split": {"crossSplit": len(cross), "unmerged": len(unmerged), "examples": [{"a": p["a"], "b": p["b"]} for p in cross + unmerged][:20]},
        "closestNotSameField": others[:20],
        "elapsedSeconds": round(time.time() - t0, 1),
    }


def probe_document(result: dict[str, Any], *, split_sha: str, manifest_sha: str, checked_at: str) -> dict[str, Any]:
    """The probe result bound to its split.csv and manifest.csv, with a `probes` view compute_baselines.py reads.

    Each feature set becomes one probe family: `holdout.auroc` and `holdout.accuracy` are
    the fitted depth-2 tree's hold-out numbers, and `trainToHoldout.auroc` the single-feature
    hold-out AUROC in the direction training chose (where the set has one feature).
    compute_baselines.probe_families() takes the higher AUROC of a family, which can only
    raise the bar a model must clear, never lower it.
    """
    probes: dict[str, dict[str, Any]] = {}
    for name, rec in result["features"].items():
        fam: dict[str, Any] = {"holdout": {"auroc": rec["holdoutTreeAuroc"], "accuracy": rec["holdoutAccuracy"]}}
        if rec.get("holdoutAurocDirectionFromTrain") is not None:
            fam["trainToHoldout"] = {"auroc": rec["holdoutAurocDirectionFromTrain"]}
        probes[name] = fam
    return {
        **result,
        "checkedAt": checked_at,
        "splitSha256": split_sha,
        "manifestSha256": manifest_sha,
        "probes": probes,
        "probesNote": (
            "one family per feature set, for compute_baselines.py (recorded there, not refitted): holdout = the depth-2 tree's "
            "hold-out AUROC and accuracy, trainToHoldout = the single-feature hold-out AUROC with the direction taken from training"
        ),
    }


# -- the user's group merges (group.groupMerges) --------------------------------------------

GROUP_RE = re.compile(r"lh700-p\d{2}")


def group_merges(group_cfg: dict[str, Any]) -> list[dict[str, Any]]:
    """group.groupMerges entries (the user's decisions to join patients), validated; groups sorted and without repeats.

    MetadataError on an entry without two or more distinct groups, a reason or a decidedOn
    date, or with a group that is not an lh700-pNN key.
    """
    out: list[dict[str, Any]] = []
    for k, entry in enumerate(group_cfg.get("groupMerges") or []):
        groups = sorted({str(g) for g in (entry.get("groups") or [])})
        if len(groups) < 2 or not str(entry.get("reason") or "").strip() or not str(entry.get("decidedOn") or "").strip():
            raise MetadataError(f"group.groupMerges entry {k} needs two or more groups, a reason and a decidedOn date")
        bad = [g for g in groups if not GROUP_RE.fullmatch(g)]
        if bad:
            raise MetadataError(f"group.groupMerges entry {k}: {bad} are not lh700-pNN group keys")
        out.append({**entry, "groups": groups})
    return out


def check_group_merges(merges: list[dict[str, Any]], split_cfg: dict[str, Any], known_groups: set[str] | None = None) -> None:
    """Every groupMerges entry must be applied by the split: its groups inside one split.mergeGroups entry.

    Also refuses (MetadataError) an entry naming a patient the metadata does not hold, and
    one that would join a pinned hold-out patient with a pinned training patient (the split
    would refuse that too).
    """
    configured = [set(m["groups"] if isinstance(m, dict) else m) for m in split_cfg.get("mergeGroups") or []]
    hold, train = set(split_cfg.get("fixedHoldoutGroups") or []), set(split_cfg.get("fixedTrainGroups") or [])
    for entry in merges:
        gs = set(entry["groups"])
        if known_groups is not None and not gs <= known_groups:
            raise MetadataError(f"group.groupMerges {sorted(gs)}: {sorted(gs - known_groups)} are not patients of {METADATA}")
        if not any(gs <= c for c in configured):
            raise MetadataError(f"group.groupMerges {sorted(gs)} is not applied: list it in split.mergeGroups (split_grouped.py joins the groups there)")
        if gs & hold and gs & train:
            raise MetadataError(f"group.groupMerges {sorted(gs)} joins a pinned hold-out patient with a pinned training patient")


def check_config_choice(choice: dict[str, Any], split_cfg: dict[str, Any]) -> None:
    """The config's fixedHoldoutGroups and fixedTrainGroups must be exactly the rule's choice."""
    got_hold = sorted(split_cfg.get("fixedHoldoutGroups") or [])
    got_train = sorted(split_cfg.get("fixedTrainGroups") or [])
    if got_hold != choice["holdout"] or got_train != choice["train"]:
        raise MetadataError(
            f"ml/datasets/{SLUG}.json split pins differ from normal_holdout_choice(): config holdout {got_hold}, train {got_train}; "
            f"rule holdout {choice['holdout']}, train {choice['train']}"
        )


DROP_ROW_KEYS = ("superclass", "subclass", "resolution", "image_id", "patient_id")
DROP_REASON = "patient_id contradicted by the pixels, no overlapping field to merge on (group.dropImages)"


def drop_list(group_cfg: dict[str, Any]) -> dict[str, dict[str, Any]]:
    """{source path: entry} from group.dropImages; MetadataError on an entry without a member, a reason or the full metadata row."""
    out: dict[str, dict[str, Any]] = {}
    for k, entry in enumerate(group_cfg.get("dropImages") or []):
        member = str(entry.get("member") or "")
        row = entry.get("metadataRow") or {}
        if not member or not str(entry.get("reason") or "").strip() or any(c not in row for c in DROP_ROW_KEYS):
            raise MetadataError(f"group.dropImages entry {k} needs member, reason and metadataRow with {list(DROP_ROW_KEYS)}")
        if member in out:
            raise MetadataError(f"group.dropImages lists {member} twice")
        out[member] = entry
    return out


def _row_key(row: dict[str, Any]) -> tuple[str, str, str, int]:
    return str(row["superclass"]), str(row["subclass"] or ""), str(row["resolution"]), int(row["image_id"])


def check_drop_list(drops: dict[str, dict[str, Any]], joined: dict[str, tuple[str, str, str, int]], meta: dict[tuple[str, str, str, int], dict[str, Any]]) -> None:
    """Every dropped file must still exist and join the metadata row (class, magnification, image_id, patient) the entry was written for."""
    for member, entry in drops.items():
        row = entry["metadataRow"]
        if member not in joined:
            raise MetadataError(f"group.dropImages: {member} is not an image of the pinned revision")
        if joined[member] != _row_key(row) or meta[joined[member]]["group"] != group_of(row["patient_id"]):
            raise MetadataError(
                f"group.dropImages: {member} now joins {joined[member]} of {meta[joined[member]]['group']}, "
                f"not the row the entry was written for ({row}); look at it again"
            )


def prune_dropped_rows(manifest: Path, drops: dict[str, dict[str, Any]]) -> list[dict[str, Any]]:
    """Take rows of dropped source files out of an existing manifest.csv; move their processed files to dropped/.

    Every other line is kept byte for byte. A row is matched by the source path after the
    ":" of source_member, and its extra must agree with the entry's metadataRow (class,
    magnification, image_id, patient); MetadataError otherwise, with nothing changed.
    Returns the removed rows as {"path", "member", "movedTo"}.
    """
    if not drops or not manifest.exists():
        return []
    text = manifest.read_text(encoding="utf-8")
    lines = text.split("\n")
    kept, removed = [lines[0]], []
    for line in lines[1:]:
        if not line:
            kept.append(line)
            continue
        rec = next(csv.reader([line]))
        member = rec[1].split(":", 1)[-1]
        if member not in drops:
            kept.append(line)
            continue
        row = drops[member]["metadataRow"]
        extra = json.loads(rec[-1]) if rec[-1] else {}
        want = {"tissueClass": class_name(row["superclass"], row["subclass"] or ""), "magnification": row["resolution"], "imageId": int(row["image_id"]), "patientId": int(row["patient_id"])}
        got = {k: extra.get(k) for k in want}
        if got != want or rec[2] != group_of(row["patient_id"]):
            raise MetadataError(f"{manifest.name}: the row of {member} has {got} in {rec[2]}, not the dropImages entry's {want}")
        removed.append({"path": rec[0], "member": member})
    if not removed:
        return []
    tmp = manifest.with_name(manifest.name + ".tmp")
    tmp.write_bytes("\n".join(kept).encode("utf-8"))
    tmp.replace(manifest)
    for r in removed:
        src = manifest.parent / r["path"]
        dest = manifest.parent / "dropped" / r["path"]
        if src.exists():
            dest.parent.mkdir(parents=True, exist_ok=True)
            src.replace(dest)
        r["movedTo"] = dest.relative_to(manifest.parent).as_posix()
    return removed


_local = threading.local()


def _session():
    s = getattr(_local, "session", None)
    if s is None:
        s = _local.session = make_session()
    return s


def _fetch(path: str, info: Any, revision: str, tmp: Path, log: Any) -> Path:
    dest = tmp / path.replace("/", "__")
    return hf_download(REPO_ID, path, dest, revision=revision, session=_session(), log=log, why=f"LungHist700 image {path}", info=info)


def read_metadata(job: Ingest, revision: str) -> tuple[str, Path]:
    p = job.hf_file(REPO_ID, METADATA, revision=revision, why="LungHist700 labels and patient_id (metadata.csv)")
    return p.read_text(encoding="utf-8"), p


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Ingest LungHist700 into the lung-cancer data folder")
    ap.add_argument("--resume", action="store_true", help="continue an earlier run's manifest")
    ap.add_argument("--data-root", default=None, help="default: IMAGING_DATA_ROOT or C:\\SoftWellnessData")
    ap.add_argument("--choose", action="store_true", help="print the hold-out choice of the normal-tissue patients and stop (reads metadata.csv only)")
    ap.add_argument("--probe", action="store_true", help="metadata-only probe on manifest.csv and split.csv; writes checks/metadata-probe.json")
    ap.add_argument("--field-search", action="store_true", help="broad cross-patient same-field search at the microscope's scales; writes checks/field-search.json (about 15 min)")
    ap.add_argument("--log-label", default=LOG_LABEL, help=f"Phase 4 log to append downloads to (default {LOG_LABEL})")
    args = ap.parse_args(argv)

    if args.field_search:
        from imaging_common import checks_dir  # noqa: PLC0415

        result = field_search(root=args.data_root)
        out = checks_dir(SLUG, args.data_root) / "field-search.json"
        out.parent.mkdir(parents=True, exist_ok=True)
        tmp_out = out.with_name(out.name + ".tmp")
        from datetime import datetime, timezone  # noqa: PLC0415

        checked = datetime.now(tz=timezone.utc).isoformat(timespec="seconds")
        tmp_out.write_text(json.dumps({**result, "checkedAt": checked}, indent=2) + "\n", encoding="utf-8", newline="\n")
        tmp_out.replace(out)
        print(
            f"{result['crossPatientPairs']:,} cross-patient pairs; {result['candidatePairs']:,} candidates; {result['scoredPairs']:,} scored; "
            f"{len(result['sameFieldPairs'])} same field; other pairs r max {result['notSameFieldR']['max']}, p99 {result['notSameFieldR']['p99']}"
        )
        for p in result["sameFieldPairs"]:
            print(f"  same field: {p['sourceA']} ({p['groupA']}) ~ {p['sourceB']} ({p['groupB']}): votes {p['votes']}, scale {p['scale']}, "
                  f"overlap {p['overlapOfSmaller']} ({p['overlapPixels']} px), r {p['r']} (null {p['rNull']}); free fit {p['freeFit']}")
        for p in result["closestNotSameField"][:8]:
            print(f"  closest below the rule: {p['sourceA']} ({p['groupA']}) ~ {p['sourceB']} ({p['groupB']}): votes {p['votes']}, "
                  f"scale {p['scale']}, overlap {p['overlapOfSmaller']} ({p['overlapPixels']} px), r {p['r']} (null {p['rNull']})")
        print(f"group pairs joined: {result['groupPairsJoined']}; not in mergeGroups: {result['notInMergeGroups']}; split: {result['split']}")
        print(f"verdict: {result['verdict']}; wrote {out}")
        return 0 if result["verdict"] == "ok" else 1

    if args.probe:
        from datetime import datetime, timezone  # noqa: PLC0415

        from imaging_common import checks_dir, read_split, split_csv_path  # noqa: PLC0415

        mpath, spath = manifest_csv_path(SLUG, args.data_root), split_csv_path(SLUG, args.data_root)
        rows = read_manifest(mpath)
        sides = {s.path: (s.split, s.cluster) for s in read_split(SLUG, args.data_root)}
        if set(sides) != {r["path"] for r in rows}:
            raise MetadataError("split.csv and manifest.csv list different images; run split_grouped.py again")
        result = probe_document(
            {"slug": SLUG, "manifestRows": len(rows), **metadata_probe(rows, sides)},
            split_sha=hashlib.sha256(spath.read_bytes()).hexdigest(),
            manifest_sha=hashlib.sha256(mpath.read_bytes()).hexdigest(),
            checked_at=datetime.now(tz=timezone.utc).isoformat(timespec="seconds"),
        )
        out = checks_dir(SLUG, args.data_root) / "metadata-probe.json"
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8", newline="\n")
        print(json.dumps(result, indent=2))
        print(f"wrote {out}")
        return 0

    t0 = time.time()
    cfg = load_dataset_config(SLUG) or {}
    split_cfg = cfg.get("split") or {}
    revision = next(s for s in cfg.get("sources") or [] if s.get("id") == SOURCE_ID)["revision"]

    if args.choose:
        from fetch_remote import hf_resolve_url  # noqa: PLC0415

        r = make_session().get(hf_resolve_url(REPO_ID, METADATA, revision), timeout=60)
        r.raise_for_status()
        meta = parse_metadata(r.content.decode("utf-8"))
        choice = normal_holdout_choice(meta, fraction=float(split_cfg.get("holdoutFraction", 0.3)), seed=int(split_cfg.get("seed", SEED)))
        print(json.dumps(choice, indent=2))
        return 0

    drops = drop_list(cfg.get("group") or {})
    merges = group_merges(cfg.get("group") or {})
    check_group_merges(merges, split_cfg)  # against the config alone; against the metadata's patients below
    # Before the manifest is opened for appending: a resumed run takes out rows of files
    # that the config now drops (checked against each row's own metadata first).
    pruned = prune_dropped_rows(manifest_csv_path(SLUG, args.data_root), drops) if args.resume else []

    with Ingest(SLUG, log_label=args.log_label, resume=args.resume, root=args.data_root) as job:
        for r in pruned:
            job.log.command(f"remove {r['path']} from manifest.csv; move it to {r['movedTo']}", "group.dropImages entry for " + r["member"], "done")
            job.note(f"group.dropImages: the row of {r['member']} ({r['path']}) was taken out of manifest.csv and its processed file moved to {r['movedTo']}")
        current = hf_revision(REPO_ID)
        job.revisions[REPO_ID] = revision
        if current != revision:
            job.note(f"the repository head is now {current}; this ingest reads the pinned revision {revision}")
        tree = {f.path: f for f in hf_list(REPO_ID, revision=revision)}
        job.log.command(f"huggingface_hub list_repo_tree {REPO_ID}@{revision}", "file names, sizes and LFS SHA-256", f"{len(tree)} files, {sum(f.size for f in tree.values()):,} bytes")

        text, mpath = read_metadata(job, revision)
        meta = parse_metadata(text)
        job.discard(mpath)
        joined = join_files(list(tree), meta)
        summary = summarise(meta)
        check_expected(summary, cfg.get("expected") or {})
        choice = normal_holdout_choice(meta, fraction=float(split_cfg.get("holdoutFraction", 0.3)), seed=int(split_cfg.get("seed", SEED)))
        check_config_choice(choice, split_cfg)
        check_group_merges(merges, split_cfg, {rec["group"] for rec in meta.values()})
        for m in merges:
            job.note(f"group.groupMerges: {' + '.join(m['groups'])} are one group by the user's decision of {m['decidedOn']} (applied by split.mergeGroups)")
        check_drop_list(drops, joined, meta)
        names = {p: saved_name(p, meta[k]) for p, k in joined.items()}
        if len(set(names.values())) != len(names):
            raise MetadataError("two source images map to one saved name")
        job.note(f"repository files not processed as images (metadata and card): {sorted(OTHER_FILES & set(tree))}")
        for p in sorted(drops):
            if job.has(names[p]):
                raise MetadataError(f"{names[p]} ({p}) is still in manifest.csv although group.dropImages drops it")
            job.drop(DROP_REASON, example=f"{p} (patient_id {drops[p]['metadataRow']['patient_id']}): {drops[p]['reason']}")
            kept_copy = job.writer.dir / "dropped" / job.writer.rel_path(names[p])
            if kept_copy.exists():
                job.note(f"group.dropImages: the processed copy of {p} from an earlier run is kept at {kept_copy.relative_to(job.writer.dir).as_posix()} (not in manifest.csv)")

        todo = [p for p in sorted(joined) if p not in drops and not job.has(names[p])]
        if args.resume:
            job.note(
                f"resumed run: {len(joined) - len(drops) - len(todo)} images were already in manifest.csv from an earlier run "
                f"({len(drops)} more dropped by group.dropImages); 'fetched' lists only the {len(todo)} images (plus metadata.csv) "
                "this run downloaded"
            )
        with ThreadPoolExecutor(max_workers=PREFETCH) as pool:
            futures = {}
            queue = iter(todo)
            for p in itertools.islice(queue, PREFETCH):
                futures[p] = pool.submit(_fetch, p, tree[p], revision, job.tmp, job.log)
            for i, p in enumerate(todo):
                dest = futures.pop(p).result()
                nxt = next(queue, None)
                if nxt is not None:
                    futures[nxt] = pool.submit(_fetch, nxt, tree[nxt], revision, job.tmp, job.log)
                rec = meta[joined[p]]
                job.fetched.append({"url": f"hf://{REPO_ID}@{revision}/{p}", "bytes": tree[p].size, "how": "whole file, LFS SHA-256 checked", "why": "image"})
                job.add_file(  # a mask or unreadable file is counted in job.dropped, not raised
                    names[p],
                    dest,
                    name=p,
                    source_member=f"{REPO_ID}@{revision[:12]}:{p}",
                    group=rec["group"],
                    label=rec["label"],
                    extra={**rec["extra"], "sourceFileBytes": tree[p].size},
                    source=SOURCE_ID,
                )
                job.discard(dest)
                if (i + 1) % 100 == 0:
                    print(f"  {i + 1} of {len(todo)} images ({time.time() - t0:.0f} s, {free_bytes():,} bytes free)", flush=True)

        # Source geometry over the whole manifest (rows of an earlier, resumed run included);
        # every row is flushed as it is written, so the open manifest reads complete.
        size_counts = source_geometry(read_manifest(job.writer.path))
        out = job.finish(
            verified={
                "labels": (
                    "metadata.csv columns superclass, subclass, resolution, image_id, patient_id (691 rows): superclass aca "
                    "(280) and scc (260) with subclass bd, md or pd -> 1; superclass nor (151) with an empty subclass -> 0; no "
                    "other value. Class folders and file names agree with superclass and subclass on every file. Table 1 of "
                    "the paper (PMC11455975) has the same counts; it defines normal as areas where the tumour has not spread."
                ),
                "group": (
                    "metadata.csv patient_id: 45 values; every file joins exactly one row on (superclass, subclass, "
                    "resolution, image_id); 13 patients have normal tissue (8 of them also carcinoma); the paper splits "
                    "patient-wise and says the csv links each image to its patient. image_id is not a field key: 27 of the "
                    "183 ids present at both magnifications belong to two different patients; whether any such pair shows "
                    "one field is for check_same_frame.py (checks/same-frame.json) to answer. Fields filed under two "
                    "patient_id values are joined in split.mergeGroups; images listed in group.dropImages (patient_id "
                    "contradicted by stain and image_id run, no overlapping field) are dropped and counted."
                ),
            },
            extra={
                "metadataSummary": summary,
                "normalHoldoutChoice": choice,
                "groupMerges": merges,
                "sourceGeometry": {f"{w}x{h}|{m}|{y}": n for (w, h, m, y), n in sorted(size_counts.items())},
                "sourceGeometryNote": "source width x height | mode | label, over every manifest row",
            },
        )
    print(f"source.json: {out}")
    print(f"kept: {dict(job.kept)} dropped: {dict(job.dropped)}")
    print(f"source geometry (width x height | mode | label): {dict(size_counts)}")
    print(f"normal hold-out choice: {choice['holdout']} ({choice['heldOutNormalImages']} normal images)")
    print(f"free bytes after: {free_bytes():,}; elapsed {time.time() - t0:.1f} s")
    return 0


if __name__ == "__main__":
    sys.exit(main())

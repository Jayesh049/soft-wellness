#!/usr/bin/env python3
"""Ingest DeepDRiD regular fundus images (github.com/deepdrdoc/DeepDRiD) into <root>/imaging/diabetic-retinopathy/.

Task: any diabetic retinopathy (ICDR grade 1 to 4) vs none (grade 0) on a colour
fundus photograph. Ultra-widefield images are not read.

What this script reads, and why (all pinned to commit 56d8af71319803150d0e7b90533e0918c7bf85ee,
the master head on 2026-10-08):
  * one GitHub tree API call (git/trees/<commit>?recursive=1): every path, size and git
    blob SHA-1 of the repository. Every file fetched below must match its size and
    blob SHA-1 from this listing.
  * the regular-fundus metadata from raw.githubusercontent.com, in memory:
      - regular-fundus-training/regular-fundus-training.csv (Set-A, 300 patients) and
        regular-fundus-validation/regular-fundus-validation.csv (Set-B, 100 patients):
        patient_id, image_id, image_path, Overall quality, left_eye_DR_Level,
        right_eye_DR_Level, patient_DR_Level, Clarity, Field definition, Artifact.
      - regular-fundus-source-*.csv: the source study of each image (Nicheng, Nation,
        Shanghai).
      - Online-Challenge1&2-Evaluation/Challenge1_labels.xlsx (Set-C grades,
        image_id and DR_Levels) and Challenge2_labels.xlsx (Set-C quality labels),
        read with openpyxl. Set-C has no released source-study file.
    The column meanings come from the Readme.docx of each folder: Overall quality
    0 = "Quality is not good enough for the diagnosis of retinal diseases", 1 = good
    enough; DR levels 0 to 4 are ICDR (0 no apparent retinopathy, 1 mild NPDR,
    2 moderate NPDR, 3 severe NPDR, 4 PDR) and 5 = "Image quality is low and cannot
    be diagnosed and graded".
  * the images of the kept rows only, one raw file each, in memory (the bytes are
    never written to disk; only the processed 384 px JPEG is saved).

Labels: the grade of the image's own eye (the l/r letter of image_id picks the
left_eye_DR_Level or right_eye_DR_Level column; Set-C gives one DR_Levels per image).
Grade 0 -> 0, grades 1 to 4 -> 1, grade 5 -> dropped as ungradable.
Groups: the patient (patient_id, the number before the underscore of image_id and the
image folder), as "deepdrid-p<NNN>". Patient numbers 1 to 500 are each in exactly one
official set; MetadataError otherwise.

Cleaning, in this order, each image counted under one reason:
  1. DR level 5 (ungradable): none on 2026-10-08.
  2. Overall quality 0 ("not good enough for the diagnosis"), the released quality
     label, the same rule for both classes.
  3. A grade in the other eye's column only (11 Set-A images of patients 56, 77, 164
     and 167): kept when every grade recorded for that patient gives one label, so the
     label does not depend on which eye the image shows (extra.sideConflict = true);
     dropped otherwise (patient 56, grades 0 and 1).
  4. One eye filed under two patient numbers in two official sets (found by the
     same-eye search, --same-eye, and reviewed by eye): the images listed in
     sameEyeCheck.crossSetDrops of the config are dropped, the other set's copy is kept.
     Patients are never moved between the official sets.
Anything else that contradicts the metadata (an unknown column, a grade outside 0 to
5, both or neither eye column filled, two grades for one eye, patient_DR_Level not the
highest eye grade, an image without a row or a row without an image) stops the ingest
with MetadataError rather than being worked around.

Fundus-circle mask (preCrop in the config), before imaging_process, for every image of
both classes: 142 source photographs carry burned-in text outside the fundus circle (a
name fragment and an age, or an eye code and a capture date on a white background), and
that text goes with the label. fundus_circle() fits the circle to the photograph and
disc_crop() cuts the square around it, black outside the circle, so neither the text nor
the background colour reaches the saved image. The file's own size stays in extra
(fileWidth, fileHeight) and so does what lay outside the circle (outsideDiscPx,
overlayOutsideDisc), measured on the source before the mask.

Split: the official sets, not a random split. Every Set-A patient is pinned to train
and every Set-B and Set-C patient to the hold-out by split.fixedTrainGroups and
split.fixedHoldoutGroups in ml/datasets/diabetic-retinopathy.json; the ingest stops
if those lists differ from the patients it keeps. The 64-bit pHash cannot tell copies
from look-alikes on these photographs (splitStatus in the config), so one eye under two
patient numbers is searched by content instead (--same-eye, checks/same-eye.json).

    python ml/scripts/ingest/diabetic-retinopathy.py --dry-run   # metadata only: counts, nothing written
    python ml/scripts/ingest/diabetic-retinopathy.py             # fresh ingest
    python ml/scripts/ingest/diabetic-retinopathy.py --resume    # continue after an error
    python ml/scripts/ingest/diabetic-retinopathy.py --same-eye  # one eye under two patient groups (before the split)
    python ml/scripts/split_grouped.py --slug diabetic-retinopathy
    python ml/scripts/ingest/diabetic-retinopathy.py --check-split   # every Set-A row train, every Set-B/C row hold-out
    python ml/scripts/check_duplicate_leakage.py --layout split --slug diabetic-retinopathy
    python ml/scripts/check_shortcut_leakage.py --layout split --slug diabetic-retinopathy
    python ml/scripts/ingest/diabetic-retinopathy.py --probe         # metadata and pixel-statistics baselines
"""
from __future__ import annotations

import argparse
import csv
import hashlib
import io
import json
import random
import re
import sys
import threading
import time
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Iterator
from urllib.parse import quote

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import numpy as np  # noqa: E402
import requests  # noqa: E402

from fetch_remote import RETRY_STATUS, TIMEOUT, FetchLog, ensure_free, free_bytes, make_session  # noqa: E402
from imaging_common import checks_dir, load_dataset_config, manifest_csv_path, split_csv_path  # noqa: E402
from imaging_ingest import Ingest  # noqa: E402
from imaging_process import MaskImage, SourcePixels, UnsupportedImage, load_pixels, read_manifest  # noqa: E402

SLUG = "diabetic-retinopathy"
LOG_LABEL = "ingest:diabetic-retinopathy"
SOURCE_ID = "deepdrid"
REPO_ID = "deepdrdoc/DeepDRiD"
TREE_API = "https://api.github.com/repos/deepdrdoc/DeepDRiD/git/trees/{commit}?recursive=1"
RAW = "https://raw.githubusercontent.com/deepdrdoc/DeepDRiD/{commit}/{path}"
BASE = "regular_fundus_images/"
WORKERS = 4
RETRIES = 6

SETS: dict[str, dict[str, Any]] = {
    "A": {
        "folder": "regular-fundus-training",
        "labels": "regular-fundus-training/regular-fundus-training.csv",
        "sources": "regular-fundus-training/regular-fundus-source-training.csv",
        "split": "train",
    },
    "B": {
        "folder": "regular-fundus-validation",
        "labels": "regular-fundus-validation/regular-fundus-validation.csv",
        "sources": "regular-fundus-validation/regular-fundus-source-validation.csv",
        "split": "holdout",
    },
    "C": {
        "folder": "Online-Challenge1&2-Evaluation",
        "grades": "Online-Challenge1&2-Evaluation/Challenge1_labels.xlsx",
        "quality": "Online-Challenge1&2-Evaluation/Challenge2_labels.xlsx",
        "split": "holdout",
    },
}
CSV_COLUMNS = (
    "patient_id",
    "image_id",
    "image_path",
    "Overall quality",
    "left_eye_DR_Level",
    "right_eye_DR_Level",
    "patient_DR_Level",
    "Clarity",
    "Field definition",
    "Artifact",
)
SOURCE_COLUMNS = ("patient_id", "image_id", "image_path", "Source")
GRADE_COLUMNS = ("image_id", "DR_Levels")
QUALITY_COLUMNS = ("image_id", "Overall quality", "Artifact", "Clarity", "Field definition")
STUDIES = ("Nicheng", "Nation", "Shanghai")
NO_STUDY = "not released"
UNGRADABLE = 5

DROP_UNGRADABLE = "DR level 5: image quality too low to grade (released label)"
DROP_QUALITY = "Overall quality 0: not good enough for the diagnosis of retinal diseases (released quality label)"
DROP_SIDE = "grade only in the other eye's column, and the patient's two eyes give different labels"
DROP_SAME_EYE = (
    "the same eye as a patient of another official set (same-eye search, reviewed; sameEyeCheck.crossSetDrops): "
    "this set's copy is dropped, the patients stay in their sets"
)
DROP_NO_FUNDUS = "no fundus circle found in the photograph"

IMAGE_ID = re.compile(r"(\d+)_([lr])(\d+)")
EYES = {"l": "left", "r": "right"}

# The fundus-circle mask (fundus_circle, disc_crop); ml/datasets/diabetic-retinopathy.json
# "preCrop" must state the same values (check_precrop).
FIT_SIDE = 512  # the circle is fitted on every n-th pixel, n = round(longest side / 512)
BLACK_OFFSET = 10.0  # black background: a fundus pixel's luma is above the background's by more than this
WHITE_OFFSET = 40.0  # white background (16 Set-A photographs): a fundus pixel's luma differs by more than this
OPENING_PX = 5  # square opening at the fit scale: removes text strokes before the largest component is taken
HULL_TRIM = 0.02  # refits keep the hull vertices within this share of the radius
CIRCLE_SHRINK = 0.97  # the kept disc's diameter, as a share of the fitted circle's (leaves the rim halo out)
OVERLAY_RADIUS = 1.04  # pixels beyond this share of the radius that differ from the background are "outside the disc"
OVERLAY_SHARE = 0.0001  # overlayOutsideDisc when such pixels exceed this share of the image area
MIN_FILL = 0.5  # below this share of fundus pixels inside the circle, the fit is not trusted
PRECROP = {
    "rule": "fundus-circle-fit",
    "fitLongestSide": FIT_SIDE,
    "blackOffset": BLACK_OFFSET,
    "whiteOffset": WHITE_OFFSET,
    "openingPx": OPENING_PX,
    "hullTrim": HULL_TRIM,
    "circleShrink": CIRCLE_SHRINK,
    "overlayRadius": OVERLAY_RADIUS,
    "overlayShare": OVERLAY_SHARE,
    "minFill": MIN_FILL,
}


class MetadataError(RuntimeError):
    """The dataset's own metadata contradicts what the plan and the config expect: stop, do not work around it."""


class TransferError(RuntimeError):
    """A file could not be fetched with the size and git blob SHA-1 of the tree listing."""


# -- small pure helpers --


def git_blob_sha1(data: bytes) -> str:
    """The git blob id of `data` (SHA-1 of "blob <size>\\0" + data), as the tree API lists it."""
    return hashlib.sha1(b"blob %d\0" % len(data) + data).hexdigest()


def raw_url(commit: str, path: str) -> str:
    return RAW.format(commit=commit, path=quote(path))


def group_of(patient: int) -> str:
    return f"deepdrid-p{int(patient):03d}"


def label_of(grade: int) -> int:
    if grade not in (0, 1, 2, 3, 4):
        raise ValueError(f"grade {grade!r} has no binary label")
    return 0 if grade == 0 else 1


def parse_image_id(image_id: str, where: str = "") -> tuple[int, str, int]:
    """'265_l1' -> (265, 'left', 1)."""
    m = IMAGE_ID.fullmatch(str(image_id).strip())
    if not m:
        raise MetadataError(f"{where}: image_id {image_id!r} is not <patient>_<l|r><n>")
    return int(m.group(1)), EYES[m.group(2)], int(m.group(3))


def _int(value: Any, where: str, *, allowed: tuple[int, ...], empty_ok: bool = False) -> int | None:
    text = "" if value is None else str(value).strip()
    if text == "":
        if empty_ok:
            return None
        raise MetadataError(f"{where}: empty value")
    try:
        number = int(float(text))
    except ValueError as exc:
        raise MetadataError(f"{where}: {text!r} is not a number") from exc
    if float(text) != number or number not in allowed:
        raise MetadataError(f"{where}: {text!r} is not one of {allowed}")
    return number


GRADES = (0, 1, 2, 3, 4, 5)
QUALITY = (0, 1)
ARTIFACT = (0, 1, 4, 6, 8, 10)
CLARITY = (1, 4, 6, 8, 10)
FIELD = (1, 4, 6, 8, 10)


# -- metadata parsing --


def parse_labelled_csv(text: str, set_name: str) -> list[dict[str, Any]]:
    """A Set-A or Set-B label CSV -> one record per image (both eye columns kept as read)."""
    reader = csv.DictReader(io.StringIO(text.lstrip("\ufeff")))
    fields = [f.strip() for f in reader.fieldnames or []]
    if tuple(sorted(fields)) != tuple(sorted(CSV_COLUMNS)):
        raise MetadataError(f"Set-{set_name} CSV columns are {fields}, expected {list(CSV_COLUMNS)}")
    out = []
    seen: set[str] = set()
    for n, raw in enumerate(reader, start=2):
        r = {k.strip(): (v or "").strip() for k, v in raw.items()}
        where = f"Set-{set_name} CSV line {n}"
        image_id = r["image_id"]
        patient, eye, shot = parse_image_id(image_id, where)
        if not r["patient_id"].isdigit() or int(r["patient_id"]) != patient:
            raise MetadataError(f"{where}: image_id {image_id} does not start with patient_id {r['patient_id']!r}")
        if image_id in seen:
            raise MetadataError(f"{where}: image_id {image_id} appears twice")
        seen.add(image_id)
        out.append(
            {
                "set": set_name,
                "image_id": image_id,
                "patient": patient,
                "eye": eye,
                "shot": shot,
                "left": _int(r["left_eye_DR_Level"], f"{where} left_eye_DR_Level", allowed=GRADES, empty_ok=True),
                "right": _int(r["right_eye_DR_Level"], f"{where} right_eye_DR_Level", allowed=GRADES, empty_ok=True),
                "patientGrade": _int(r["patient_DR_Level"], f"{where} patient_DR_Level", allowed=GRADES),
                "quality": _int(r["Overall quality"], f"{where} Overall quality", allowed=QUALITY),
                "clarity": _int(r["Clarity"], f"{where} Clarity", allowed=CLARITY),
                "fieldDefinition": _int(r["Field definition"], f"{where} Field definition", allowed=FIELD),
                "artifact": _int(r["Artifact"], f"{where} Artifact", allowed=ARTIFACT),
            }
        )
    return out


def parse_sources_csv(text: str, set_name: str) -> dict[str, str]:
    """A regular-fundus-source-*.csv -> {image_id: study}; the study must be constant per patient."""
    reader = csv.DictReader(io.StringIO(text.lstrip("\ufeff")))
    fields = [f.strip() for f in reader.fieldnames or []]
    if tuple(sorted(fields)) != tuple(sorted(SOURCE_COLUMNS)):
        raise MetadataError(f"Set-{set_name} source CSV columns are {fields}, expected {list(SOURCE_COLUMNS)}")
    out: dict[str, str] = {}
    per_patient: dict[int, set[str]] = defaultdict(set)
    for n, raw in enumerate(reader, start=2):
        r = {k.strip(): (v or "").strip() for k, v in raw.items()}
        where = f"Set-{set_name} source CSV line {n}"
        patient, _, _ = parse_image_id(r["image_id"], where)
        if r["Source"] not in STUDIES:
            raise MetadataError(f"{where}: Source {r['Source']!r} is not one of {STUDIES}")
        if r["image_id"] in out:
            raise MetadataError(f"{where}: image_id {r['image_id']} appears twice")
        out[r["image_id"]] = r["Source"]
        per_patient[patient].add(r["Source"])
    mixed = sorted(p for p, s in per_patient.items() if len(s) > 1)
    if mixed:
        raise MetadataError(f"Set-{set_name}: patients with more than one source study: {mixed[:10]}")
    return out


def _sheet(rows: list[tuple], columns: tuple[str, ...], name: str) -> list[dict[str, Any]]:
    if not rows:
        raise MetadataError(f"{name} is empty")
    head = [str(h).strip() if h is not None else "" for h in rows[0]]
    if tuple(sorted(h for h in head if h)) != tuple(sorted(columns)):
        raise MetadataError(f"{name} columns are {head}, expected {list(columns)}")
    out = []
    for r in rows[1:]:
        if all(v is None or str(v).strip() == "" for v in r):
            continue
        out.append({h: v for h, v in zip(head, r) if h})
    return out


def parse_challenge(grade_rows: list[tuple], quality_rows: list[tuple]) -> list[dict[str, Any]]:
    """Challenge1_labels.xlsx and Challenge2_labels.xlsx rows (header first) -> Set-C records.

    Set-C gives one DR_Levels per image, which is the image's own eye: it is stored in
    the left or right column by the image_id letter, so resolve() treats it like Set-A/B.
    Set-C has no patient_DR_Level; it is taken as the highest eye grade.
    """
    grades = _sheet(grade_rows, GRADE_COLUMNS, "Challenge1_labels.xlsx")
    quality = _sheet(quality_rows, QUALITY_COLUMNS, "Challenge2_labels.xlsx")
    q_by_id: dict[str, dict[str, Any]] = {}
    for n, r in enumerate(quality, start=2):
        image_id = str(r["image_id"]).strip()
        if image_id in q_by_id:
            raise MetadataError(f"Challenge2_labels.xlsx row {n}: image_id {image_id} appears twice")
        q_by_id[image_id] = r
    out = []
    seen: set[str] = set()
    for n, r in enumerate(grades, start=2):
        where = f"Challenge1_labels.xlsx row {n}"
        image_id = str(r["image_id"]).strip()
        patient, eye, shot = parse_image_id(image_id, where)
        if image_id in seen:
            raise MetadataError(f"{where}: image_id {image_id} appears twice")
        seen.add(image_id)
        if image_id not in q_by_id:
            raise MetadataError(f"{where}: {image_id} has no quality row in Challenge2_labels.xlsx")
        q = q_by_id[image_id]
        qw = f"Challenge2_labels.xlsx {image_id}"
        grade = _int(r["DR_Levels"], f"{where} DR_Levels", allowed=GRADES)
        out.append(
            {
                "set": "C",
                "image_id": image_id,
                "patient": patient,
                "eye": eye,
                "shot": shot,
                "left": grade if eye == "left" else None,
                "right": grade if eye == "right" else None,
                "patientGrade": None,
                "quality": _int(q["Overall quality"], f"{qw} Overall quality", allowed=QUALITY),
                "clarity": _int(q["Clarity"], f"{qw} Clarity", allowed=CLARITY),
                "fieldDefinition": _int(q["Field definition"], f"{qw} Field definition", allowed=FIELD),
                "artifact": _int(q["Artifact"], f"{qw} Artifact", allowed=ARTIFACT),
            }
        )
    extra_q = sorted(set(q_by_id) - seen)
    if extra_q:
        raise MetadataError(f"Challenge2_labels.xlsx has quality rows without a grade: {extra_q[:10]}")
    return out


def xlsx_rows(data: bytes) -> list[tuple]:
    """The first sheet of an xlsx file as rows of values (openpyxl, read-only)."""
    import openpyxl  # noqa: PLC0415

    wb = openpyxl.load_workbook(io.BytesIO(data), read_only=True, data_only=True)
    try:
        return [tuple(r) for r in wb.worksheets[0].iter_rows(values_only=True)]
    finally:
        wb.close()


# -- label, group and cleaning logic --


def check_sets_disjoint(records: list[dict[str, Any]]) -> dict[str, set[int]]:
    """{set: patients}; MetadataError if a patient number appears in two official sets."""
    by_set: dict[str, set[int]] = defaultdict(set)
    for r in records:
        by_set[r["set"]].add(r["patient"])
    names = sorted(by_set)
    for i, a in enumerate(names):
        for b in names[i + 1 :]:
            both = sorted(by_set[a] & by_set[b])
            if both:
                raise MetadataError(f"patients in both Set-{a} and Set-{b}: {both[:10]} ({len(both)})")
    return dict(by_set)


def cross_set_drops(entries: list[dict[str, Any]] | None) -> dict[str, str]:
    """{image_id: why} from sameEyeCheck.crossSetDrops; each entry names the images dropped and the copy kept."""
    out: dict[str, str] = {}
    for n, e in enumerate(entries or []):
        drop, keep = list(e.get("drop") or []), list(e.get("keep") or [])
        if not drop or not keep or not str(e.get("why") or "").strip():
            raise MetadataError(f"sameEyeCheck.crossSetDrops entry {n} needs drop, keep and why")
        if set(drop) & set(keep):
            raise MetadataError(f"sameEyeCheck.crossSetDrops entry {n} drops and keeps the same image")
        for i in drop:
            out[i] = f"same eye as {', '.join(keep)}: {e['why']}"
    return out


def _check_cross_set_drops(records: list[dict[str, Any]], drops: dict[str, str], kept_ids: set[str], entries: list[dict[str, Any]]) -> None:
    """MetadataError unless every dropped image exists and its kept copy is kept and in another official set."""
    rec = {r["image_id"]: r for r in records}
    for e in entries:
        for i in e["drop"]:
            if i not in rec:
                raise MetadataError(f"sameEyeCheck.crossSetDrops drops {i}, which no label row lists")
        for k in e["keep"]:
            if k not in kept_ids:
                raise MetadataError(f"sameEyeCheck.crossSetDrops keeps {k}, which the other rules drop or no row lists: nothing would be left of that eye")
            if any(SETS[rec[k]["set"]]["split"] == SETS[rec[i]["set"]]["split"] for i in e["drop"]):
                raise MetadataError(f"sameEyeCheck.crossSetDrops entry for {e['drop']}: the kept copy {k} is on the same side; join the groups in split.mergeGroups instead")


def resolve(
    records: list[dict[str, Any]],
    studies: dict[str, str] | None = None,
    same_eye: list[dict[str, Any]] | None = None,
) -> tuple[dict[str, dict[str, Any]], list[tuple[str, str]]]:
    """(kept {image_id: {"label", "group", "set", "extra"}}, dropped [(reason, image_id)]).

    The grade of an image is its own eye's column (by the image_id letter). A record
    with both columns or neither filled, an eye with two grades among the records whose
    letter and column agree, or a patient_DR_Level that is not the highest eye grade,
    raises MetadataError. `same_eye` is sameEyeCheck.crossSetDrops of the config.
    """
    studies = studies or {}
    drops = cross_set_drops(same_eye)
    by_patient: dict[int, list[dict[str, Any]]] = defaultdict(list)
    for r in records:
        by_patient[r["patient"]].append(r)

    # 1. the grade column of every record, and the conflicts between letter and column
    own: dict[str, int] = {}
    conflict: dict[str, int] = {}
    for r in records:
        mine, other = (r["left"], r["right"]) if r["eye"] == "left" else (r["right"], r["left"])
        if mine is not None and other is not None:
            raise MetadataError(f"{r['image_id']}: both eye columns are filled ({r['left']}, {r['right']})")
        if mine is None and other is None:
            raise MetadataError(f"{r['image_id']}: neither eye column is filled")
        if mine is not None:
            own[r["image_id"]] = mine
        else:
            conflict[r["image_id"]] = other

    # 2. one grade per eye (letter and column agreeing), and patient_DR_Level = highest eye grade
    eye_grades: dict[tuple[int, str], set[int]] = defaultdict(set)
    for r in records:
        if r["image_id"] in own:
            eye_grades[(r["patient"], r["eye"])].add(own[r["image_id"]])
    split_eyes = sorted(k for k, v in eye_grades.items() if len(v) > 1)
    if split_eyes:
        raise MetadataError(f"eyes with two different grades: {split_eyes[:10]}")
    patient_grades: dict[int, set[int]] = {}
    for p, rows in by_patient.items():
        grades = {own.get(r["image_id"], conflict.get(r["image_id"])) for r in rows}
        stated = {r["patientGrade"] for r in rows if r["patientGrade"] is not None}
        if len(stated) > 1:
            raise MetadataError(f"patient {p}: patient_DR_Level differs between rows: {sorted(stated)}")
        gradable = {g for g in grades if g != UNGRADABLE}
        if stated and gradable and UNGRADABLE not in stated and max(gradable) not in stated:
            raise MetadataError(f"patient {p}: patient_DR_Level {sorted(stated)} is not the highest eye grade {max(gradable)}")
        patient_grades[p] = grades | stated

    # 3. clean and label
    kept: dict[str, dict[str, Any]] = {}
    dropped: list[tuple[str, str]] = []
    for r in sorted(records, key=lambda r: (r["set"], r["patient"], r["image_id"])):
        image_id = r["image_id"]
        side_conflict = image_id in conflict
        grade = conflict[image_id] if side_conflict else own[image_id]
        if grade == UNGRADABLE:
            dropped.append((DROP_UNGRADABLE, image_id))
            continue
        if r["quality"] == 0:
            dropped.append((DROP_QUALITY, image_id))
            continue
        if side_conflict:
            gradable = {g for g in patient_grades[r["patient"]] if g != UNGRADABLE}
            if UNGRADABLE in patient_grades[r["patient"]] or len({label_of(g) for g in gradable}) != 1:
                dropped.append((DROP_SIDE, image_id))
                continue
        if image_id in drops:
            dropped.append((DROP_SAME_EYE, image_id))
            continue
        kept[image_id] = {
            "label": label_of(grade),
            "group": group_of(r["patient"]),
            "set": r["set"],
            "patient": r["patient"],
            "extra": {
                "set": r["set"],
                "officialSet": SETS[r["set"]]["folder"],
                "patient": r["patient"],
                "eye": r["eye"],
                "shot": r["shot"],
                "grade": grade,
                "patientGrade": r["patientGrade"],
                "overallQuality": r["quality"],
                "clarity": r["clarity"],
                "fieldDefinition": r["fieldDefinition"],
                "artifact": r["artifact"],
                "study": studies.get(image_id, NO_STUDY),
                "sideConflict": side_conflict,
            },
        }
    if same_eye:
        _check_cross_set_drops(records, drops, set(kept), list(same_eye))
    return kept, dropped


def tree_path(record_set: str, patient: int, image_id: str) -> str:
    return f"{BASE}{SETS[record_set]['folder']}/Images/{patient}/{image_id}.jpg"


def match_tree(records: list[dict[str, Any]], blobs: dict[str, dict[str, Any]]) -> dict[str, dict[str, Any]]:
    """{image_id: tree entry}; MetadataError unless every record has its image and every image a record."""
    out: dict[str, dict[str, Any]] = {}
    missing = []
    for r in records:
        p = tree_path(r["set"], r["patient"], r["image_id"])
        if p not in blobs:
            missing.append(p)
        else:
            out[r["image_id"]] = blobs[p]
    if missing:
        raise MetadataError(f"{len(missing)} labelled images are not in the repository tree, e.g. {missing[:5]}")
    prefixes = tuple(f"{BASE}{s['folder']}/Images/" for s in SETS.values())
    listed = {p for p in blobs if p.startswith(prefixes) and p.lower().endswith(".jpg")}
    labelled = {tree_path(x["set"], x["patient"], x["image_id"]) for x in records}
    unlabelled = sorted(listed - labelled)
    if unlabelled:
        raise MetadataError(f"{len(unlabelled)} images in the tree have no label row, e.g. {unlabelled[:5]}")
    return out


def pinned_groups(kept: dict[str, dict[str, Any]]) -> tuple[list[str], list[str]]:
    """(train groups, hold-out groups) of the kept images, by official set."""
    train = sorted({k["group"] for k in kept.values() if SETS[k["set"]]["split"] == "train"})
    hold = sorted({k["group"] for k in kept.values() if SETS[k["set"]]["split"] == "holdout"})
    return train, hold


def check_pins(kept: dict[str, dict[str, Any]], split_cfg: dict[str, Any]) -> None:
    """MetadataError unless the config's fixedTrainGroups / fixedHoldoutGroups equal the kept patients by set."""
    train, hold = pinned_groups(kept)
    cfg_train = sorted(split_cfg.get("fixedTrainGroups") or [])
    cfg_hold = sorted(split_cfg.get("fixedHoldoutGroups") or [])
    if cfg_train != train or cfg_hold != hold:
        raise MetadataError(
            f"the config pins {len(cfg_train)} train and {len(cfg_hold)} hold-out groups, the data keeps {len(train)} Set-A and "
            f"{len(hold)} Set-B/C patients; train only in config {sorted(set(cfg_train) - set(train))[:5]}, only in data "
            f"{sorted(set(train) - set(cfg_train))[:5]}; hold-out only in config {sorted(set(cfg_hold) - set(hold))[:5]}, only in data "
            f"{sorted(set(hold) - set(cfg_hold))[:5]}. Update split.fixedTrainGroups/fixedHoldoutGroups from --dry-run."
        )


def official_split_errors(rows: list[dict[str, Any]]) -> list[str]:
    """Rows (path, group, split, set): every Set-A row must be train, every Set-B/C row hold-out, no group in two sets."""
    errors = []
    sets_of: dict[str, set[str]] = defaultdict(set)
    for r in rows:
        sets_of[r["group"]].add(r["set"])
        want = SETS[r["set"]]["split"] if r["set"] in SETS else None
        if r["split"] != want:
            errors.append(f"{r['path']}: Set-{r['set']} row is in {r['split']}, expected {want}")
    for g, s in sorted(sets_of.items()):
        if len(s) > 1:
            errors.append(f"group {g} is in sets {sorted(s)}")
    return errors


def summarise(records: list[dict[str, Any]], kept: dict[str, dict[str, Any]], dropped: list[tuple[str, str]], studies: dict[str, str]) -> dict[str, Any]:
    """Counts from the metadata alone: per set and class before and after cleaning, drops, study and quality cross-tabs."""
    rec_by_id = {r["image_id"]: r for r in records}

    def grade_of(r: dict[str, Any]) -> int:
        return r["left"] if r["left"] is not None else r["right"]

    def cls(g: int) -> str:
        return "ungradable" if g == UNGRADABLE else ("positive" if g else "negative")

    out: dict[str, Any] = {"sets": {}, "dropped": {}, "droppedBySetAndClass": {}, "studyByClass": {}, "qualityByClass": {}, "gradeHistogram": {}}
    for s in sorted(SETS):
        rs = [r for r in records if r["set"] == s]
        ks = {k: v for k, v in kept.items() if v["set"] == s}
        out["sets"][s] = {
            "officialSet": SETS[s]["folder"],
            "split": SETS[s]["split"],
            "patientsListed": len({r["patient"] for r in rs}),
            "imagesListed": len(rs),
            "imagesListedByClass": dict(sorted(Counter(cls(grade_of(r)) for r in rs).items())),
            "keptImages": {"negative": sum(1 for v in ks.values() if v["label"] == 0), "positive": sum(1 for v in ks.values() if v["label"] == 1)},
            "keptPatients": len({v["patient"] for v in ks.values()}),
            "keptPatientsWithLabel": {
                "negative": len({v["patient"] for v in ks.values() if v["label"] == 0}),
                "positive": len({v["patient"] for v in ks.values() if v["label"] == 1}),
            },
        }
        out["gradeHistogram"][s] = {
            "listed": dict(sorted(Counter(str(grade_of(r)) for r in rs).items())),
            "kept": dict(sorted(Counter(str(v["extra"]["grade"]) for v in ks.values()).items())),
        }
        out["qualityByClass"][s] = {f"quality{q}|{c}": n for (q, c), n in sorted(Counter((r["quality"], cls(grade_of(r))) for r in rs).items())}
        out["studyByClass"][s] = {
            f"{st}|{c}": n
            for (st, c), n in sorted(Counter((studies.get(r["image_id"], NO_STUDY), cls(grade_of(r))) for r in rs).items())
        }
        out["studyByClass"][s + "kept"] = {
            f"{st}|{c}": n
            for (st, c), n in sorted(Counter((v["extra"]["study"], "positive" if v["label"] else "negative") for v in ks.values()).items())
        }
    out["dropped"] = dict(Counter(reason for reason, _ in dropped))
    collapsed: Counter = Counter()
    for reason, i in dropped:
        collapsed[f"{reason}|Set-{rec_by_id[i]['set']}|{cls(grade_of(rec_by_id[i]))}"] += 1
    out["droppedBySetAndClass"] = dict(sorted(collapsed.items()))
    out["sideConflictKept"] = sorted(k for k, v in kept.items() if v["extra"]["sideConflict"])
    out["sideConflictDropped"] = sorted(i for reason, i in dropped if reason == DROP_SIDE)
    out["sameEyeDropped"] = sorted(i for reason, i in dropped if reason == DROP_SAME_EYE)
    return out


def check_expected(summary: dict[str, Any], expected: dict[str, Any]) -> None:
    """Stop when the metadata no longer gives the counts recorded in the config's expected block."""
    got = {
        "trainPatients": summary["sets"]["A"]["keptPatients"],
        "trainImagesNegative": summary["sets"]["A"]["keptImages"]["negative"],
        "trainImagesPositive": summary["sets"]["A"]["keptImages"]["positive"],
        "holdoutPatients": summary["sets"]["B"]["keptPatients"] + summary["sets"]["C"]["keptPatients"],
        "holdoutImagesNegative": summary["sets"]["B"]["keptImages"]["negative"] + summary["sets"]["C"]["keptImages"]["negative"],
        "holdoutImagesPositive": summary["sets"]["B"]["keptImages"]["positive"] + summary["sets"]["C"]["keptImages"]["positive"],
        "listedImages": sum(v["imagesListed"] for v in summary["sets"].values()),
        "listedPatients": sum(v["patientsListed"] for v in summary["sets"].values()),
    }
    wrong = {k: (got[k], expected[k]) for k in got if k in expected and got[k] != expected[k]}
    if wrong:
        raise MetadataError(f"counts differ from ml/datasets/{SLUG}.json expected (got, expected): {wrong}")


# -- the fundus-circle mask (preCrop), the same rule for every image of both classes --


def _kasa(x: np.ndarray, y: np.ndarray) -> tuple[float, float, float]:
    """Algebraic least-squares circle (Kasa) through points (x, y): (cx, cy, r)."""
    a = np.c_[2 * x, 2 * y, np.ones_like(x)]
    (cx, cy, c), *_ = np.linalg.lstsq(a, x * x + y * y, rcond=None)
    return float(cx), float(cy), float(np.sqrt(max(0.0, c + cx * cx + cy * cy)))


def fundus_circle(arr: np.ndarray) -> dict[str, Any]:
    """The fundus circle of `arr` (H x W x 3 or H x W, 0..255) in source pixels, and what lies outside it.

    Label-free, one rule for every photograph. The background is the median luma of the
    four corners (white above 128, black otherwise). Fundus pixels differ from it (black:
    luma more than BLACK_OFFSET above it; white: more than WHITE_OFFSET away), measured on
    every n-th pixel (n = round(longest side / FIT_SIDE)). An OPENING_PX opening removes
    text strokes and the largest connected component is the fundus. The circle is a
    least-squares fit to the vertices of that component's convex hull, refitted twice on
    the vertices within HULL_TRIM of the radius: a dark periphery or the frame edge cuts
    a chord into the component, and a chord adds only two hull vertices.

    Returns cx, cy (pixel-edge coordinates: the image spans 0..W), r, the background,
    fitRms (px), fill (share of fundus pixels inside the kept disc, within the image),
    outsideDiscPx (source pixels beyond OVERLAY_RADIUS x r that differ from the background:
    burned-in text or a light frame) and overlayOutsideDisc. UnsupportedImage when no
    trustworthy circle is found.
    """
    from scipy import ndimage  # noqa: PLC0415
    from scipy.spatial import ConvexHull, QhullError  # noqa: PLC0415

    h, w = arr.shape[:2]
    luma = arr[..., 0] * 0.299 + arr[..., 1] * 0.587 + arr[..., 2] * 0.114 if arr.ndim == 3 else arr
    step = max(1, int(round(max(h, w) / FIT_SIDE)))
    small = np.asarray(luma[::step, ::step], dtype=np.float32)
    sh, sw = small.shape
    c = max(4, int(round(0.03 * min(sh, sw))))
    bg = float(np.median([np.median(small[:c, :c]), np.median(small[:c, -c:]), np.median(small[-c:, :c]), np.median(small[-c:, -c:])]))
    white = bg > 128
    differs = np.abs(small - bg) > WHITE_OFFSET if white else small > bg + BLACK_OFFSET
    fund = ndimage.binary_opening(differs, structure=np.ones((OPENING_PX, OPENING_PX), bool))
    lab, n = ndimage.label(fund)
    if n == 0:
        raise UnsupportedImage("no fundus: no pixel differs from the background")
    sizes = ndimage.sum(fund, lab, index=range(1, n + 1))
    comp = lab == (int(np.argmax(sizes)) + 1)
    edge = comp & ~ndimage.binary_erosion(comp)
    ys, xs = np.nonzero(edge)
    pts = np.c_[xs, ys].astype(np.float64)
    try:
        hull = pts[ConvexHull(pts).vertices]
    except (QhullError, ValueError) as exc:
        raise UnsupportedImage(f"no fundus: the component has no convex hull ({exc})") from exc
    cx, cy, r = _kasa(hull[:, 0], hull[:, 1])
    for _ in range(2):
        d = np.hypot(hull[:, 0] - cx, hull[:, 1] - cy)
        keep = np.abs(d - r) <= HULL_TRIM * r
        if keep.sum() < 8:
            break
        cx, cy, r = _kasa(hull[keep, 0], hull[keep, 1])
    d = np.hypot(hull[:, 0] - cx, hull[:, 1] - cy)
    near = np.abs(d - r) <= HULL_TRIM * r
    rms = float(np.sqrt(np.mean((d[near] - r) ** 2))) if near.any() else float("inf")
    yy, xx = np.mgrid[:sh, :sw]
    rr = np.hypot(xx - cx, yy - cy)
    inside = rr <= CIRCLE_SHRINK * r
    fill = float(comp[inside].mean()) if inside.any() else 0.0
    outside = int((np.abs(small - bg) > WHITE_OFFSET)[rr > OVERLAY_RADIUS * r].sum()) * step * step
    if not (0.2 * max(h, w) <= r * step <= 0.8 * max(h, w)) or fill < MIN_FILL:
        raise UnsupportedImage(f"no trustworthy fundus circle: radius {r * step:.0f} px of a {w}x{h} image, fill {fill:.2f}")
    return {
        # fit pixel j is source pixel j * step, whose centre lies at j * step + 0.5
        "cx": cx * step + 0.5,
        "cy": cy * step + 0.5,
        "r": r * step,
        "background": "white" if white else "black",
        "backgroundLuma": round(bg, 1),
        "fitStep": step,
        "fitRms": round(rms * step, 2),
        "fill": round(fill, 4),
        "outsideDiscPx": outside,
        "overlayOutsideDisc": outside > OVERLAY_SHARE * h * w,
    }


def disc_crop(arr: np.ndarray, circle: dict[str, Any], *, shrink: float = CIRCLE_SHRINK) -> tuple[np.ndarray, dict[str, Any]]:
    """The square around the fitted circle (padded with black where it leaves the image), black outside the circle.

    The circle's diameter is `shrink` times the fitted one. The label is not an argument:
    every image goes through the same rule (as glaucoma.py fundus_crop, with a fitted circle).
    """
    side = int(round(2 * circle["r"] * shrink))
    if side < 64:
        raise UnsupportedImage(f"fundus disc of {side} px is too small")
    left, top = int(round(circle["cx"] - side / 2)), int(round(circle["cy"] - side / 2))
    out = np.zeros((side, side) + arr.shape[2:], dtype=np.float32)
    sx0, sy0 = max(0, left), max(0, top)
    sx1, sy1 = min(arr.shape[1], left + side), min(arr.shape[0], top + side)
    if sx1 <= sx0 or sy1 <= sy0:
        raise UnsupportedImage("the fitted circle lies outside the image")
    out[sy0 - top : sy1 - top, sx0 - left : sx1 - left] = arr[sy0:sy1, sx0:sx1]
    yy, xx = np.ogrid[:side, :side]
    rad = side / 2
    out[(xx + 0.5 - rad) ** 2 + (yy + 0.5 - rad) ** 2 > rad * rad] = 0.0
    return out, {"discCentre": [round(circle["cx"], 1), round(circle["cy"], 1)], "discRadius": round(circle["r"], 1), "discSide": side, "discOrigin": [left, top]}


def check_precrop(config: dict[str, Any]) -> None:
    """The config must document the mask this script applies."""
    pre = config.get("preCrop") or {}
    if pre.get("rule") != PRECROP["rule"] or any(float(pre.get(k, -1)) != float(v) for k, v in PRECROP.items() if k != "rule"):
        raise MetadataError(f"ml/datasets/{SLUG}.json preCrop {pre} differs from the script's {PRECROP}")


# -- fetching (in memory, size and git blob SHA-1 checked) --

_local = threading.local()


def _session() -> requests.Session:
    if not hasattr(_local, "session"):
        _local.session = make_session()
    return _local.session


def fetch_blob(url: str, *, size: int, sha1: str, retries: int = RETRIES, backoff: float = 1.0, session: requests.Session | None = None) -> tuple[bytes, int]:
    """(bytes, attempts): the file must have the tree's size and blob SHA-1; retried, then TransferError.

    The bytes stay in memory; the disk guard still runs before each attempt, so a full
    disk stops the ingest before the next image is processed and saved.
    """
    s = session or _session()
    last = ""
    for attempt in range(retries + 1):
        ensure_free(size, step=f"fetch of {url}")
        try:
            r = s.get(url, timeout=TIMEOUT)
            if r.status_code in RETRY_STATUS:
                raise TransferError(f"HTTP {r.status_code}")
            if r.status_code != 200:
                raise TransferError(f"HTTP {r.status_code}")
            data = r.content
            if len(data) != size:
                raise TransferError(f"{len(data):,} bytes, expected {size:,}")
            if git_blob_sha1(data) != sha1:
                raise TransferError("git blob SHA-1 differs from the tree listing")
            return data, attempt + 1
        except (requests.RequestException, TransferError) as exc:
            last = str(exc)
            if attempt < retries:
                time.sleep(min(60.0, backoff * 2**attempt) + random.uniform(0, backoff))
    raise TransferError(f"{url}: failed after {retries + 1} attempts: {last}")


def fetch_many(items: list[tuple[str, str, int, str]], *, workers: int = WORKERS) -> Iterator[tuple[str, bytes, int]]:
    """(key, bytes, attempts) for each (key, url, size, sha1), in order, `workers` at a time."""
    with ThreadPoolExecutor(max_workers=workers) as pool:
        it = iter(items)
        futures = []
        for key, url, size, sha in it:
            futures.append((key, pool.submit(fetch_blob, url, size=size, sha1=sha)))
            if len(futures) >= workers * 2:
                break
        while futures:
            key, fut = futures.pop(0)
            data, attempts = fut.result()
            nxt = next(it, None)
            if nxt is not None:
                futures.append((nxt[0], pool.submit(fetch_blob, nxt[1], size=nxt[2], sha1=nxt[3])))
            yield key, data, attempts


def read_metadata(
    session: requests.Session,
    log: FetchLog,
    commit: str,
    fetched: list[dict[str, Any]] | None = None,
    same_eye: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """The tree listing and the regular-fundus metadata, parsed and checked (no images).

    `same_eye` is sameEyeCheck.crossSetDrops of the config (rule 4 of the cleaning).
    """
    url = TREE_API.format(commit=commit)
    r = session.get(url, headers={"Accept": "application/vnd.github+json"}, timeout=120)
    r.raise_for_status()
    tree = r.json()
    log.download(url, len(r.content), "the one recursive tree listing: paths, sizes and blob SHA-1 of every file", f"HTTP {r.status_code}, {len(tree.get('tree', []))} entries, truncated={tree.get('truncated')}")
    if tree.get("truncated"):
        raise MetadataError("the GitHub tree listing is truncated; it cannot vouch for every file")
    if fetched is not None:
        fetched.append({"url": url, "bytes": len(r.content), "how": "GitHub API, in memory", "why": "file list, sizes and blob SHA-1"})
    blobs = {e["path"]: e for e in tree["tree"] if e["type"] == "blob"}

    def get(rel: str, why: str) -> bytes:
        path = BASE + rel
        if path not in blobs:
            raise MetadataError(f"{path} is not in the repository tree at {commit}")
        e = blobs[path]
        u = raw_url(commit, path)
        data, attempts = fetch_blob(u, size=e["size"], sha1=e["sha"], session=session)
        log.download(u, len(data), why, f"ok, size and git blob SHA-1 verified ({attempts} attempt(s)), in memory only")
        if fetched is not None:
            fetched.append({"url": u, "bytes": len(data), "how": "whole file, in memory", "why": why})
        return data

    records: list[dict[str, Any]] = []
    studies: dict[str, str] = {}
    for s in ("A", "B"):
        records += parse_labelled_csv(get(SETS[s]["labels"], f"Set-{s} labels and quality").decode("utf-8-sig"), s)
        studies.update(parse_sources_csv(get(SETS[s]["sources"], f"Set-{s} source study").decode("utf-8-sig"), s))
    records += parse_challenge(
        xlsx_rows(get(SETS["C"]["grades"], "Set-C grades (Challenge1_labels.xlsx)")),
        xlsx_rows(get(SETS["C"]["quality"], "Set-C quality labels (Challenge2_labels.xlsx)")),
    )
    ids = {r["image_id"] for r in records}
    if set(studies) - ids:
        raise MetadataError(f"source-study rows without a label row: {sorted(set(studies) - ids)[:5]}")
    ab = {r["image_id"] for r in records if r["set"] in ("A", "B")}
    if ab - set(studies):
        raise MetadataError(f"Set-A/B images without a source study: {sorted(ab - set(studies))[:5]}")
    by_set = check_sets_disjoint(records)
    entries = match_tree(records, blobs)
    kept, dropped = resolve(records, studies, same_eye)
    summary = summarise(records, kept, dropped, studies)
    return {"tree": tree, "blobs": blobs, "records": records, "studies": studies, "bySet": by_set, "entries": entries, "kept": kept, "dropped": dropped, "summary": summary}


# -- modes --


def same_eye_entries(config: dict[str, Any] | None) -> list[dict[str, Any]]:
    return list(((config or {}).get("sameEyeCheck") or {}).get("crossSetDrops") or [])


def dry_run(commit: str) -> int:
    log = FetchLog.for_label(LOG_LABEL)
    meta = read_metadata(make_session(), log, commit, same_eye=same_eye_entries(load_dataset_config(SLUG)))
    train, hold = pinned_groups(meta["kept"])
    print(json.dumps(meta["summary"], indent=1))
    print(f"pinned train groups ({len(train)}):", json.dumps(train))
    print(f"pinned hold-out groups ({len(hold)}):", json.dumps(hold))
    kept_bytes = sum(meta["entries"][i]["size"] for i in meta["kept"])
    print(f"images to fetch: {len(meta['kept'])}, {kept_bytes:,} bytes; free now {free_bytes():,}")
    log.command("python ml/scripts/ingest/diabetic-retinopathy.py --dry-run", "metadata only: counts and pinned groups", f"kept {len(meta['kept'])} images to fetch ({kept_bytes:,} bytes), dropped {dict(Counter(r for r, _ in meta['dropped']))}")
    return 0


def ingest(args: argparse.Namespace) -> int:
    t0 = time.time()
    with Ingest(SLUG, log_label=LOG_LABEL, resume=args.resume, root=args.data_root) as job:
        src = job.source(SOURCE_ID)
        commit = src["commit"]
        check_precrop(job.config)
        meta = read_metadata(job.session, job.log, commit, job.fetched, same_eye=same_eye_entries(job.config))
        job.revisions[REPO_ID] = commit
        summary = meta["summary"]
        check_expected(summary, job.config.get("expected") or {})
        check_pins(meta["kept"], job.config.get("split") or {})
        for reason, image_id in meta["dropped"]:
            job.drop(reason, example=image_id)

        kept = meta["kept"]
        order = sorted(kept, key=lambda i: (kept[i]["set"], kept[i]["patient"], i))
        todo = [i for i in order if not job.has(f"{kept[i]['patient']}/{i}.jpg")]
        need = sum(meta["entries"][i]["size"] for i in todo)
        ensure_free(len(todo) * 150_000, step=f"saving {len(todo)} processed images of {SLUG}", path=job.root)
        job.note(f"{len(order)} images kept by the metadata, {len(order) - len(todo)} already in the manifest, {len(todo)} fetched in this run ({need:,} bytes)")
        items = [(i, raw_url(commit, meta["entries"][i]["path"]), meta["entries"][i]["size"], meta["entries"][i]["sha"]) for i in todo]
        per_set: dict[str, dict[str, int]] = defaultdict(lambda: {"files": 0, "bytes": 0, "retried": 0})
        overlays: Counter = Counter()
        backgrounds: Counter = Counter()
        for image_id, data, attempts in fetch_many(items):
            rec = kept[image_id]
            entry = meta["entries"][image_id]
            url = raw_url(commit, entry["path"])
            job.log.download(url, len(data), f"DeepDRiD Set-{rec['set']} image, patient {rec['patient']}", f"ok, size and git blob SHA-1 verified ({attempts} attempt(s)), processed in memory, source bytes not saved")
            per_set[rec["set"]]["files"] += 1
            per_set[rec["set"]]["bytes"] += len(data)
            per_set[rec["set"]]["retried"] += attempts > 1
            try:
                pixels = load_pixels(data, name=f"{image_id}.jpg")
                circle = fundus_circle(pixels.array)
                disc, crop = disc_crop(pixels.array, circle)
            except MaskImage as exc:
                job.drop("segmentation mask (two pixel values or fewer)", example=f"{entry['path']}: {exc}")
                continue
            except UnsupportedImage as exc:
                job.drop(DROP_NO_FUNDUS, example=f"{entry['path']}: {exc}")
                continue
            overlays[(rec["set"], rec["label"], circle["overlayOutsideDisc"], circle["background"])] += 1
            backgrounds[(f"{pixels.width}x{pixels.height}", circle["background"])] += 1
            job.add(
                f"{rec['patient']}/{image_id}.jpg",
                SourcePixels(disc, pixels.mode, pixels.bits, dict(pixels.info)),
                source_member=entry["path"],
                group=rec["group"],
                label=rec["label"],
                extra={
                    **rec["extra"],
                    "sourceBytes": entry["size"],
                    "fileWidth": pixels.width,
                    "fileHeight": pixels.height,
                    "background": circle["background"],
                    "discFitRms": circle["fitRms"],
                    "discFill": circle["fill"],
                    "outsideDiscPx": circle["outsideDiscPx"],
                    "overlayOutsideDisc": circle["overlayOutsideDisc"],
                    **crop,
                    "preCrop": PRECROP["rule"],
                },
                source=SOURCE_ID,
            )
        job.note(
            "what lay outside the fundus circle before the mask (set|label|overlayOutsideDisc|background): "
            + json.dumps({f"{s}|{y}|{o}|{b}": n for (s, y, o, b), n in sorted(overlays.items())})
        )
        job.note("source size and background: " + json.dumps({f"{sz}|{b}": n for (sz, b), n in sorted(backgrounds.items())}))
        for s, v in sorted(per_set.items()):
            job.fetched.append(
                {
                    "url": raw_url(commit, f"{BASE}{SETS[s]['folder']}/Images/") + "<patient>/<image_id>.jpg",
                    "bytes": v["bytes"],
                    "files": v["files"],
                    "filesRetried": v["retried"],
                    "how": "one GET per file from raw.githubusercontent.com, in memory, size and git blob SHA-1 checked",
                    "why": f"Set-{s} images kept by the metadata",
                }
            )
        out = job.finish(
            verified={
                "labels": (
                    "Readme.docx of regular-fundus-training and -validation: left_eye_DR_Level / right_eye_DR_Level are ICDR "
                    "0 (no apparent retinopathy) to 4 (PDR), 5 = cannot be graded; Overall quality 0 = not good enough for "
                    "diagnosis. Read from the data: Set-A/B CSV columns exactly as documented, each image's grade in its own "
                    "eye's column (11 Set-A images in the other column), grades 0 to 4 only (no 5), one grade per eye, "
                    "patient_DR_Level = highest eye grade for all 400 Set-A/B patients; Set-C Challenge1_labels.xlsx "
                    "(image_id, DR_Levels 0 to 4, both images of an eye agree) and Challenge2_labels.xlsx (same quality "
                    "scales). Label = grade >= 1."
                ),
                "group": (
                    "patient_id: the number before the underscore of every image_id equals patient_id and the image "
                    "folder; 500 patients (Set-A 300, Set-B 100, Set-C 100), numbers 1 to 500, none in two sets (asserted). "
                    "Each patient has 4 images (2 per eye); every labelled image is in the tree and every tree image is "
                    "labelled. No byte-identical source files (2,000 distinct blob SHA-1). A patient number is an "
                    "enrolment, not a person: the full same-eye search of 2026-10-08 (--same-eye, reviewed) found one left "
                    "eye under patients 222 (Set-A) and 486 (Set-C); the Set-A copies are dropped "
                    "(sameEyeCheck.crossSetDrops), so the official hold-out keeps every gradable Set-B/C image."
                ),
            },
            extra={
                "metadataSummary": summary,
                "commit": commit,
                "preCrop": PRECROP,
                "overlayOutsideDisc": {f"Set-{s}|label{y}|overlay={o}|{b}": n for (s, y, o, b), n in sorted(overlays.items())},
                "sameEyeCrossSetDrops": same_eye_entries(job.config),
                "elapsedSeconds": round(time.time() - t0, 1),
            },
        )
    print(f"source.json: {out}")
    print(f"kept: {dict(job.kept)} dropped: {dict(job.dropped)}")
    print(f"free bytes after: {free_bytes():,}; elapsed {time.time() - t0:.1f} s")
    return 0


def check_split(root: str | None) -> int:
    """Every Set-A row in train, every Set-B/C row in the hold-out; writes checks/official-split.json."""
    manifest = {r["path"]: r for r in read_manifest(manifest_csv_path(SLUG, root))}
    with split_csv_path(SLUG, root).open("r", encoding="utf-8", newline="") as f:
        split_rows = list(csv.DictReader(f))
    rows = []
    for s in split_rows:
        m = manifest.get(s["path"])
        if m is None:
            print(f"split.csv row {s['path']} is not in the manifest", file=sys.stderr)
            return 1
        rows.append({"path": s["path"], "group": s["group"], "split": s["split"], "set": m["extra"]["set"], "label": int(s["label"])})
    errors = official_split_errors(rows)
    if len(rows) != len(manifest):
        errors.append(f"split.csv has {len(rows)} rows, the manifest {len(manifest)}")
    counts = Counter((r["set"], r["split"], r["label"]) for r in rows)
    groups = defaultdict(set)
    for r in rows:
        groups[(r["set"], r["split"])].add(r["group"])
    result = {
        "slug": SLUG,
        "checkedAt": datetime.now(tz=timezone.utc).isoformat(timespec="seconds"),
        "verdict": "ok" if not errors else "wrong",
        "rule": "Set-A (regular-fundus-training) = train; Set-B (regular-fundus-validation) and Set-C (Online-Challenge1&2-Evaluation) = holdout; no patient group in two sets",
        "counts": {f"Set-{s}|{sp}|label{y}": n for (s, sp, y), n in sorted(counts.items())},
        "groups": {f"Set-{s}|{sp}": len(g) for (s, sp), g in sorted(groups.items())},
        "errors": errors[:50],
    }
    out = checks_dir(SLUG, root) / "official-split.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(result, indent=1))
    return 0 if not errors else 1


# -- one eye under two patient groups (before the split) --
#
# DeepDRiD numbers patients per enrolment, and the 64-bit pHash cannot tell copies from
# look-alikes on these photographs (splitStatus in the config). So one eye under two
# patient numbers is searched by its vessels, with glaucoma.py's machinery (SIFT on the
# CLAHE green channel inside 0.93 R, check_same_frame.candidates and verify_pair, Pearson
# r of the aligned vessel maps). The saved images are square fundus discs (preCrop), as
# glaucoma's are. The within-patient pairs of one eye measure the search's sensitivity.
SAME_EYE_CANDIDATES = 40  # FLANN vote candidates per image (glaucoma uses 30)
SAME_EYE_REVIEW = {"minR": 0.2, "minInliers": 15}  # an aligned cross-group pair reaching either needs a verdict
SAME_EYE_VERDICTS = ("different eyes", "same eye")


def _glaucoma_module() -> Any:
    import importlib.util  # noqa: PLC0415

    path = Path(__file__).resolve().parent / "glaucoma.py"
    spec = importlib.util.spec_from_file_location("ingest_glaucoma_for_dr", path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def _pair_key(a: str, b: str) -> tuple[str, str]:
    return (a, b) if a <= b else (b, a)


def reviewed_as(pair: dict[str, Any], reviewed: list[dict[str, Any]]) -> str | None:
    for r in reviewed:
        if _pair_key(r["a"], r["b"]) == _pair_key(pair["a"], pair["b"]):
            return r["verdict"]
    return None


def same_eye_verdict(
    to_review: list[dict[str, Any]], reviewed: list[dict[str, Any]], merge_groups: list[list[str]]
) -> tuple[str, list[dict[str, Any]], list[dict[str, Any]]]:
    """(verdict, pairs without a verdict, same-eye pairs left in two clusters or two sets).

    verdict: "review-needed" (a pair above the review bar has no verdict), "cross-set" (one
    eye in two official sets: drop one set's copies with sameEyeCheck.crossSetDrops),
    "label-conflict" (one eye with two labels), "unmerged" (one eye in two groups of one set
    that split.mergeGroups does not join), "ok".
    """
    for r in reviewed:
        if r.get("verdict") not in SAME_EYE_VERDICTS or not r.get("a") or not r.get("b"):
            raise MetadataError(f"sameEyeCheck.reviewed entry {r} needs a, b and a verdict in {SAME_EYE_VERDICTS}")
    parent: dict[str, str] = {}

    def find(g: str) -> str:
        parent.setdefault(g, g)
        while parent[g] != g:
            g = parent[g]
        return g

    for gs in merge_groups:
        for g in gs[1:]:
            parent[find(g)] = find(gs[0])
    pending = [p for p in to_review if reviewed_as(p, reviewed) is None]
    same = [p for p in to_review if reviewed_as(p, reviewed) == "same eye"]
    cross_set = [p for p in same if SETS[p["setA"]]["split"] != SETS[p["setB"]]["split"]]
    unmerged = [p for p in same if p not in cross_set and find(p["groupA"]) != find(p["groupB"])]
    if cross_set:
        return "cross-set", pending, cross_set + unmerged
    if any(p["labelA"] != p["labelB"] for p in same):
        return "label-conflict", pending, unmerged
    if pending:
        return "review-needed", pending, unmerged
    return ("unmerged" if unmerged else "ok"), pending, unmerged


def _quantiles(v: list[float]) -> dict[str, float] | None:
    if not v:
        return None
    return {f"p{int(q * 100):02d}": round(float(np.quantile(v, q)), 4) for q in (0.05, 0.1, 0.5, 0.9, 0.99, 1.0)} | {"n": len(v)}


def same_eye_search(root: str | None = None) -> dict[str, Any]:
    """Look for one eye under two patient groups in the saved images; writes checks/same-eye.json."""
    import cv2  # noqa: PLC0415
    from itertools import combinations  # noqa: PLC0415

    from check_same_frame import DEFAULTS, candidates, verify_pair  # noqa: PLC0415
    from imaging_common import slug_data_dir  # noqa: PLC0415
    from PIL import Image  # noqa: PLC0415

    gl = _glaucoma_module()
    t0 = time.time()
    s = {**DEFAULTS, **gl.SAME_EYE, "candidatesPerImage": SAME_EYE_CANDIDATES}
    cv2.setRNGSeed(20261007)
    mpath = manifest_csv_path(SLUG, root)
    manifest_sha = hashlib.sha256(mpath.read_bytes()).hexdigest()
    rows = sorted(read_manifest(mpath), key=lambda r: r["path"])
    base = slug_data_dir(SLUG, root)
    greens = []
    for r in rows:
        with Image.open(base / r["path"]) as im:
            rgb = np.asarray(im.convert("RGB"), dtype=np.float32)
        if rgb.shape[0] != rgb.shape[1]:
            raise MetadataError(f"{r['path']} is {rgb.shape[1]}x{rgb.shape[0]}: the search expects the square discs of preCrop; re-run the ingest")
        greens.append(gl.clahe_green(rgb))
    vessels = [gl.vessel_map(g) for g in greens]
    pts, descs = gl.fundus_sift(greens)
    cand = candidates(descs, s)
    groups = [r["group"] for r in rows]
    eye = [r["extra"]["eye"] for r in rows]
    conflict = [bool(r["extra"].get("sideConflict")) for r in rows]
    by_group: dict[str, list[int]] = defaultdict(list)
    for i, g in enumerate(groups):
        by_group[g].append(i)
    within = {(a, b) for idx in by_group.values() for a, b in combinations(idx, 2)}
    one_eye = {(a, b) for a, b in within if eye[a] == eye[b] and not conflict[a] and not conflict[b]}
    recall = sum(1 for p in one_eye if p in cand) / len(one_eye) if one_eye else None
    matcher = cv2.BFMatcher(cv2.NORM_L2)
    res: dict[tuple[int, int], dict[str, Any]] = {}
    for a, b in sorted(set(cand) | within):
        res[(a, b)] = verify_pair(vessels[a], pts[a], descs[a], vessels[b], pts[b], descs[b], s, matcher)
    cross = []
    for (a, b), v in res.items():
        if groups[a] == groups[b] or v["r"] is None:
            continue
        cross.append(
            {
                "a": rows[a]["path"],
                "b": rows[b]["path"],
                "groupA": groups[a],
                "groupB": groups[b],
                "setA": rows[a]["extra"]["set"],
                "setB": rows[b]["extra"]["set"],
                "labelA": rows[a]["label"],
                "labelB": rows[b]["label"],
                **v,
            }
        )
    cross.sort(key=lambda p: (-p["r"], p["a"], p["b"]))
    cfg = load_dataset_config(SLUG) or {}
    check_cfg = cfg.get("sameEyeCheck") or {}
    bar = {"minR": float(check_cfg.get("reviewMinR", SAME_EYE_REVIEW["minR"])), "minInliers": int(check_cfg.get("reviewMinInliers", SAME_EYE_REVIEW["minInliers"]))}
    to_review = [p for p in cross if p["r"] >= bar["minR"] or p["inliers"] >= bar["minInliers"]]
    merge_groups = [list(m["groups"] if isinstance(m, dict) else m) for m in (cfg.get("split") or {}).get("mergeGroups") or []]
    verdict, pending, unresolved = same_eye_verdict(to_review, list(check_cfg.get("reviewed") or []), merge_groups)
    fellow = within - one_eye
    result = {
        "slug": SLUG,
        "checkedAt": datetime.now(tz=timezone.utc).isoformat(timespec="seconds"),
        "method": (
            "glaucoma.py same-eye machinery on the saved square discs: SIFT (contrastThreshold 0.01, edgeThreshold 15, "
            f"strongest {gl.SAME_EYE_KEYPOINTS}) on the CLAHE green channel inside 0.93 R; check_same_frame.candidates "
            f"(FLANN votes, {SAME_EYE_CANDIDATES} per image) plus every within-patient pair; check_same_frame.verify_pair "
            "(RANSAC similarity transform, Pearson r of the aligned vessel maps). The score ranks, it does not decide: every "
            f"aligned cross-patient pair at or above the review bar is looked at and its verdict is recorded in "
            f"ml/datasets/{SLUG}.json sameEyeCheck.reviewed."
        ),
        "settings": {**s, "keypoints": gl.SAME_EYE_KEYPOINTS, "vesselFootprintPx": gl.SAME_EYE_VESSEL_PX},
        "reviewBar": bar,
        "manifestSha256": manifest_sha,
        "images": len(rows),
        "candidatePairs": len(cand),
        "calibration": {
            "oneEyeTwoCaptures": {
                "pairs": len(one_eye),
                "recallInVoteCandidates": round(recall, 4) if recall is not None else None,
                "unaligned": sum(res[p]["r"] is None for p in one_eye),
                "r": _quantiles([res[p]["r"] for p in one_eye if res[p]["r"] is not None]),
                "inliers": _quantiles([res[p]["inliers"] for p in one_eye]),
            },
            "fellowEyes": {"pairs": len(fellow), "aligned": sum(res[p]["r"] is not None for p in fellow)},
            "crossPatient": {
                "pairsScored": sum(1 for (a, b) in res if groups[a] != groups[b]),
                "aligned": len(cross),
                "r": _quantiles([p["r"] for p in cross]),
                "inliers": _quantiles([p["inliers"] for p in cross]),
            },
        },
        "crossGroupTop": cross[:20],
        "toReview": to_review,
        "notYetReviewed": pending,
        "sameEyeUnresolved": unresolved,
        "crossSetDropsApplied": same_eye_entries(cfg),
        "verdict": verdict,
        "elapsedSeconds": round(time.time() - t0, 1),
    }
    out = checks_dir(SLUG, root) / "same-eye.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
    return result


def _auroc(y: list[int], s: list[float]) -> float | None:
    from sklearn.metrics import roc_auc_score  # noqa: PLC0415

    return round(float(roc_auc_score(y, s)), 4) if len(set(y)) == 2 else None


PIXEL_FEATURES = ("fovMeanR", "fovMeanG", "fovMeanB", "fovMeanGrey", "fovGreySd", "fovFieldFraction")
PIXEL_FOV = 0.93  # share of the saved disc's radius R that the pixel statistics cover (the rim left out)


def pixel_statistics(rgb: np.ndarray) -> dict[str, float]:
    """Label-free colour and brightness of a saved square disc, inside PIXEL_FOV x R.

    fovFieldFraction is the share of that circle with grey above 10 (the frame chords of
    the white-background photographs, or a black periphery, lower it).
    """
    n = rgb.shape[0]
    yy, xx = np.mgrid[:n, :n]
    inside = np.hypot(xx + 0.5 - n / 2, yy + 0.5 - n / 2) <= PIXEL_FOV * n / 2
    grey = rgb[..., 0] * 0.299 + rgb[..., 1] * 0.587 + rgb[..., 2] * 0.114
    field = inside & (grey > 10)
    sel = field if field.any() else inside
    return {
        "fovMeanR": float(rgb[..., 0][sel].mean()),
        "fovMeanG": float(rgb[..., 1][sel].mean()),
        "fovMeanB": float(rgb[..., 2][sel].mean()),
        "fovMeanGrey": float(grey[sel].mean()),
        "fovGreySd": float(grey[sel].std()),
        "fovFieldFraction": float(field.sum() / inside.sum()),
    }


def outside_disc_max(rgb: np.ndarray) -> float:
    """The brightest grey value of a saved square disc outside 1.02 R: the mask leaves only JPEG ringing there."""
    n = rgb.shape[0]
    yy, xx = np.mgrid[:n, :n]
    outside = np.hypot(xx + 0.5 - n / 2, yy + 0.5 - n / 2) > 1.02 * n / 2
    grey = rgb[..., 0] * 0.299 + rgb[..., 1] * 0.587 + rgb[..., 2] * 0.114
    return float(grey[outside].max()) if outside.any() else 0.0


def _scores(y: np.ndarray, p: np.ndarray, majority: float | None = None) -> dict[str, Any]:
    pred = (p >= 0.5).astype(int)
    acc = float((pred == y).mean()) if len(y) else None
    sens = float(pred[y == 1].mean()) if (y == 1).any() else None
    spec = float(1 - pred[y == 0].mean()) if (y == 0).any() else None
    maj = majority if majority is not None else (max(float(y.mean()), 1 - float(y.mean())) if len(y) else None)
    return {
        "images": int(len(y)),
        "positive": int(y.sum()),
        "majorityRate": round(maj, 4) if maj is not None else None,
        "accuracy": round(acc, 4) if acc is not None else None,
        "balancedAccuracy": round((sens + spec) / 2, 4) if sens is not None and spec is not None else None,
        "auroc": _auroc(y.tolist(), p.tolist()),
    }


def probe(root: str | None) -> int:
    """Shortcut baselines on the split: metadata (checks/metadata-probe.json) and saved-pixel colour (checks/pixel-probe.json).

    Every model is fitted on the train rows (Set-A) and scored on the hold-out (Set-B and
    Set-C), against the hold-out majority rate. The metadata probe uses no pixels: the
    source file's bytes, the photograph's size (the camera) and mode, the fitted disc and
    the saved size. The pixel probe uses six label-free colour and brightness statistics of
    the saved disc (PIXEL_FEATURES); it knows nothing about lesions, so a model has to beat
    it before its score says anything about retinopathy.
    """
    from PIL import Image  # noqa: PLC0415
    from sklearn.linear_model import LogisticRegression  # noqa: PLC0415
    from sklearn.pipeline import make_pipeline  # noqa: PLC0415
    from sklearn.preprocessing import StandardScaler  # noqa: PLC0415
    from sklearn.tree import DecisionTreeClassifier  # noqa: PLC0415

    from imaging_common import slug_data_dir  # noqa: PLC0415

    manifest = {r["path"]: r for r in read_manifest(manifest_csv_path(SLUG, root))}
    with split_csv_path(SLUG, root).open("r", encoding="utf-8", newline="") as f:
        split_rows = list(csv.DictReader(f))
    missing = sorted({k for s in split_rows for k in ("fileWidth", "fileHeight", "discSide") if k not in manifest[s["path"]]["extra"]})
    if missing:
        raise MetadataError(f"manifest.csv lacks {missing}: it predates the fundus-circle mask; re-run the ingest")
    modes = sorted({manifest[s["path"]]["extra"].get("source_mode", "") for s in split_rows})
    sizes = sorted({(manifest[s["path"]]["extra"]["fileWidth"], manifest[s["path"]]["extra"]["fileHeight"]) for s in split_rows})

    def camera(e: dict[str, Any]) -> str:
        return f"{e['fileWidth']}x{e['fileHeight']}"

    def feats(m: dict[str, Any]) -> dict[str, float]:
        e = m["extra"]
        w, h = float(e["fileWidth"]), float(e["fileHeight"])
        return {
            "sourceFileBytes": float(e["sourceBytes"]),
            "sourceWidth": w,
            "sourceHeight": h,
            "sourcePixels": w * h,
            "sourceAspect": w / h,
            "sourceBytesPerPixel": float(e["sourceBytes"]) / (w * h),
            "sourceModeIndex": float(modes.index(e.get("source_mode", ""))),
            "discDiameter": float(e["discSide"]),
            "savedFileBytes": float(m["bytes"]),
        }

    parts: dict[str, dict[str, Any]] = {"train": {"X": [], "y": [], "rows": []}, "holdout": {"X": [], "y": [], "rows": []}}
    crosstab: Counter = Counter()
    for s in split_rows:
        m = manifest[s["path"]]
        if s["split"] not in parts:
            continue
        parts[s["split"]]["X"].append(feats(m))
        parts[s["split"]]["y"].append(int(s["label"]))
        parts[s["split"]]["rows"].append(m)
        e = m["extra"]
        crosstab[(s["split"], camera(e), e.get("source_mode", ""), int(s["label"]))] += 1
    names = list(parts["train"]["X"][0])
    Xtr = np.array([[x[n] for n in names] for x in parts["train"]["X"]])
    ytr = np.array(parts["train"]["y"])
    Xho = np.array([[x[n] for n in names] for x in parts["holdout"]["X"]])
    yho = np.array(parts["holdout"]["y"])
    majority = max(float(yho.mean()), 1 - float(yho.mean()))
    train_majority_class = int(ytr.mean() >= 0.5)

    def fitted(model: Any, cols: list[str]) -> dict[str, Any]:
        idx = [names.index(c) for c in cols]
        model.fit(Xtr[:, idx], ytr)
        p = model.predict_proba(Xho[:, idx])[:, 1]
        pred = (p >= 0.5).astype(int)
        acc = float((pred == yho).mean())
        sens = float(pred[yho == 1].mean()) if (yho == 1).any() else None
        spec = float(1 - pred[yho == 0].mean()) if (yho == 0).any() else None
        return {
            "features": cols,
            "holdoutAccuracy": round(acc, 4),
            "holdoutBalancedAccuracy": round((sens + spec) / 2, 4) if sens is not None and spec is not None else None,
            "holdoutAuroc": _auroc(yho.tolist(), p.tolist()),
            "aboveMajority": round(acc - majority, 4),
        }

    geometry = ["sourceWidth", "sourceHeight", "sourcePixels", "sourceAspect", "sourceModeIndex", "discDiameter"]
    sizes_only = ["sourceFileBytes", "savedFileBytes", "sourceBytesPerPixel"]
    result = {
        "slug": SLUG,
        "checkedAt": datetime.now(tz=timezone.utc).isoformat(timespec="seconds"),
        "method": (
            "No pixels. Features from manifest.csv only: the source JPEG's byte size (sourceBytes, from the GitHub tree), "
            "the photograph's pixel size and mode (fileWidth, fileHeight, source_mode: the camera), the fitted fundus "
            "disc's diameter (discSide) and the saved file's byte size. Models fitted on the train rows (official Set-A) "
            "and scored on the hold-out (Set-B and Set-C): a depth-3 decision tree and a standardised logistic regression. "
            "Per-feature AUROC on the hold-out is unfitted (positive = DR; below 0.5 means larger values go with no DR)."
        ),
        "train": {"images": int(len(ytr)), "positive": int(ytr.sum()), "majorityClass": train_majority_class},
        "holdout": {
            "images": int(len(yho)),
            "positive": int(yho.sum()),
            "majorityRate": round(majority, 4),
            "accuracyOfTrainMajorityClass": round(float((yho == train_majority_class).mean()), 4),
        },
        "sourceModes": modes,
        "sourceSizes": [f"{w}x{h}" for w, h in sizes],
        "featureAurocHoldout": {n: _auroc(yho.tolist(), Xho[:, i].tolist()) for i, n in enumerate(names)},
        "models": {
            "treeAll": fitted(DecisionTreeClassifier(max_depth=3, random_state=20261007), names),
            "logisticAll": fitted(make_pipeline(StandardScaler(), LogisticRegression(max_iter=1000)), names),
            "treeGeometryAndMode": fitted(DecisionTreeClassifier(max_depth=3, random_state=20261007), geometry),
            "treeFileSizes": fitted(DecisionTreeClassifier(max_depth=3, random_state=20261007), sizes_only),
            "logisticFileSizes": fitted(make_pipeline(StandardScaler(), LogisticRegression(max_iter=1000)), sizes_only),
        },
        "sizeModeByClass": {f"{sp}|{sz}|{md}|label{y}": n for (sp, sz, md, y), n in sorted(crosstab.items())},
    }
    out = checks_dir(SLUG, root) / "metadata-probe.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(result, indent=1))

    # -- the saved pixels: colour and brightness of the disc, no lesion knowledge --
    base = slug_data_dir(SLUG, root)
    stats: dict[str, list[list[float]]] = {"train": [], "holdout": []}
    outside_max: list[float] = []
    for part in ("train", "holdout"):
        for m in parts[part]["rows"]:
            with Image.open(base / m["path"]) as im:
                rgb = np.asarray(im.convert("RGB"), dtype=np.float32)
            if rgb.shape[0] != rgb.shape[1]:
                raise MetadataError(f"{m['path']} is not a square disc; re-run the ingest")
            st = pixel_statistics(rgb)
            stats[part].append([st[k] for k in PIXEL_FEATURES])
            outside_max.append(outside_disc_max(rgb))
    Ptr, Pho = np.array(stats["train"]), np.array(stats["holdout"])
    model = make_pipeline(StandardScaler(), LogisticRegression(max_iter=1000)).fit(Ptr, ytr)
    p_ho = model.predict_proba(Pho)[:, 1]
    ho_rows = parts["holdout"]["rows"]
    sets = np.array([m["extra"]["set"] for m in ho_rows])
    cams = np.array([camera(m["extra"]) for m in ho_rows])
    grades = np.array([int(m["extra"]["grade"]) for m in ho_rows])
    tr_cams = np.array([camera(m["extra"]) for m in parts["train"]["rows"]])

    def subset(mask: np.ndarray) -> dict[str, Any]:
        return _scores(yho[mask], p_ho[mask])

    per_camera = {}
    for cam in sorted(set(cams)):
        mask = cams == cam
        if mask.sum() >= 20 and len(set(yho[mask])) == 2:
            per_camera[cam] = subset(mask)
    g01 = (grades == 0) | (grades == 1)
    g01_cam = g01 & (cams == "1736x1824")
    # within one camera: fitted on that camera's train rows only, so the camera cannot carry the score
    within_cam = {}
    for cam in sorted(set(cams)):
        tr_mask, ho_mask = tr_cams == cam, cams == cam
        if tr_mask.sum() >= 40 and len(set(ytr[tr_mask])) == 2 and ho_mask.sum() >= 20 and len(set(yho[ho_mask])) == 2:
            mc = make_pipeline(StandardScaler(), LogisticRegression(max_iter=1000)).fit(Ptr[tr_mask], ytr[tr_mask])
            within_cam[cam] = _scores(yho[ho_mask], mc.predict_proba(Pho[ho_mask])[:, 1])
    overlay = Counter(
        (part, m["extra"]["set"], int(m["label"]), bool(m["extra"].get("overlayOutsideDisc")), m["extra"].get("background", ""))
        for part in ("train", "holdout")
        for m in parts[part]["rows"]
    )
    pixel = {
        "slug": SLUG,
        "checkedAt": result["checkedAt"],
        "method": (
            f"Six label-free statistics of each saved disc inside {PIXEL_FOV} R ({', '.join(PIXEL_FEATURES)}: mean red, green, "
            "blue and grey of the field, grey standard deviation, share of the circle that is field). A standardised "
            "logistic regression fitted on the train rows (Set-A), scored on the hold-out (Set-B and Set-C) at 0.5; also "
            "per set, per camera (fileWidth x fileHeight), on hold-out grade 0 vs grade 1 images only (microaneurysms "
            "only), and refitted within one camera. These features know nothing about lesions."
        ),
        "train": {"images": int(len(ytr)), "positive": int(ytr.sum())},
        "holdout": _scores(yho, p_ho, majority),
        "holdoutBySet": {f"Set-{s}": subset(sets == s) for s in sorted(set(sets))},
        "holdoutByCamera": per_camera,
        "holdoutGrade0VsGrade1": subset(g01),
        "holdoutGrade0VsGrade1Camera1736x1824": subset(g01_cam),
        "fittedWithinCamera": within_cam,
        "featureAurocHoldout": {k: _auroc(yho.tolist(), Pho[:, i].tolist()) for i, k in enumerate(PIXEL_FEATURES)},
        "featureMedianByGrade": {
            k: {
                f"{part}|grade{g}": round(float(np.median(arr[:, i][gr == g])), 1)
                for part, arr, gr in (("train", Ptr, np.array([int(m["extra"]["grade"]) for m in parts["train"]["rows"]])), ("holdout", Pho, grades))
                for g in range(5)
                if (gr == g).any()
            }
            for i, k in enumerate(PIXEL_FEATURES)
            if k in ("fovMeanR", "fovMeanGrey")
        },
        "maskCheck": {
            "outsideDiscMaxGrey": {"p99": round(float(np.quantile(outside_max, 0.99)), 1), "max": round(float(max(outside_max)), 1)},
            "note": "grey values of the saved discs beyond 1.02 R: the mask leaves black there, plus JPEG ringing at the rim",
        },
        "overlayOutsideDiscBeforeMask": {f"{pt}|Set-{s}|label{y}|overlay={o}|{b}": n for (pt, s, y, o, b), n in sorted(overlay.items())},
    }
    out = checks_dir(SLUG, root) / "pixel-probe.json"
    out.write_text(json.dumps(pixel, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({k: pixel[k] for k in ("holdout", "holdoutBySet", "holdoutByCamera", "holdoutGrade0VsGrade1", "fittedWithinCamera", "maskCheck")}, indent=1))
    return 0


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Ingest DeepDRiD regular fundus images into the diabetic-retinopathy data folder")
    ap.add_argument("--resume", action="store_true", help="continue an earlier run's manifest")
    ap.add_argument("--data-root", default=None, help="default: IMAGING_DATA_ROOT or C:\\SoftWellnessData")
    ap.add_argument("--dry-run", action="store_true", help="read the metadata only and print counts and pinned groups; nothing written")
    ap.add_argument("--check-split", action="store_true", help="check split.csv against the official sets")
    ap.add_argument("--probe", action="store_true", help="shortcut baselines on the split (checks/metadata-probe.json, checks/pixel-probe.json)")
    ap.add_argument("--same-eye", action="store_true", help="one eye under two patient groups (checks/same-eye.json); exit 1 unless the verdict is ok")
    args = ap.parse_args(argv)
    if args.check_split:
        return check_split(args.data_root)
    if args.probe:
        return probe(args.data_root)
    if args.same_eye:
        r = same_eye_search(args.data_root)
        print(json.dumps({k: r[k] for k in ("images", "candidatePairs", "calibration", "verdict", "elapsedSeconds")}, indent=1))
        for p in r["toReview"]:
            print(f"review: {p['a']} {p['b']} sets {p['setA']}/{p['setB']} labels {p['labelA']}/{p['labelB']} r {p['r']} inliers {p['inliers']} scale {p['scale']}")
        return 0 if r["verdict"] == "ok" else 1
    commit = ((load_dataset_config(SLUG) or {}).get("sources") or [{}])[0].get("commit")
    if not commit:
        raise MetadataError(f"ml/datasets/{SLUG}.json has no sources[0].commit to pin")
    if args.dry_run:
        return dry_run(commit)
    return ingest(args)


if __name__ == "__main__":
    sys.exit(main())

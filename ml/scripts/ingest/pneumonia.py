#!/usr/bin/env python3
"""Ingest the RSNA Pneumonia Detection Challenge 2018 (adjudicated Kaggle set) into <root>/imaging/pneumonia/.

Task: lung opacity suggestive of pneumonia (1) vs normal (0) on a frontal chest X-ray.
It is NOT confirmed pneumonia: the positive class is a radiologist's "Lung Opacity"
read, and "No Lung Opacity / Not Normal" images are left out entirely.

This builds replacement data only. Nothing here writes inside the repository except
the Phase 4 log; ml/artifacts and data/imaging-test are not touched.

What this script reads, and why (ml/datasets/pneumonia.json lists the URLs and sizes):
  * pneumonia-challenge-annotations-adjudicated-kaggle_2018.json (52 MB, whole, size
    checked, deleted after parsing): an MD.ai project export. Its label group
    "Calculated" holds the final class of every image: "Lung Opacity" (with boxes),
    "No Lung Opacity / Not Normal" or "Normal". The other groups (Team 1, Team 2,
    Adjudication, ...) are the individual reads; they are only counted, as the number
    of readers per image (extra.readers).
  * pneumonia-challenge-dataset-mappings_2018.json (17.6 MB, whole, deleted after
    parsing): one row per image, joining the DICOM SOPInstanceUID to the NIH file name
    (img_id) and to the Kaggle patientId (subset_img_id, which names an IMAGE).
  * data/Data_Entry_2017_v2020.csv from alkzar90/NIH-Chest-X-ray-dataset (9 MB, at a
    pinned revision, deleted after parsing): the NIH "Patient ID" of each NIH file,
    which is the group key, plus View Position, original size and pixel spacing.
  * pneumonia-challenge-dataset-adjudicated-kaggle_2018.zip (3.98 GB): never saved.
    Its central directory is read with HTTP Range requests, then only the members of
    kept images (Lung Opacity and Normal), adjacent members coalesced into requests of
    at most 64 MiB; each member is checked against its CRC-32 and size. The members are
    8-bit JPEG Baseline DICOMs, decoded with pydicom (Pillow does the JPEG).

Labels and groups (pure functions, tested in ml/tests/test_ingest_pneumonia.py):
  * label: Calculated "Lung Opacity" -> 1, "Normal" -> 0, "No Lung Opacity / Not
    Normal" dropped (never fetched). An image the mapping lists but the JSON gives no
    Calculated class is dropped and counted. An image with two Calculated classes, a
    Lung Opacity row without a box or a global row with one stops the ingest.
  * group: nih-<8-digit NIH Patient ID> from the Data_Entry CSV, joined through the
    mapping. A mapped image missing from the CSV, or a Patient ID that differs from the
    NIH file name's prefix, stops the ingest.
  * extra per image: view (DICOM ViewPosition, AP or PA; checked against the CSV's
    View Position, kept as view_csv), rsna_class, readers, kaggle_id, nih_image,
    nih_original_width / nih_original_height / nih_pixel_spacing (the NIH CSV), and
    source_bytes (the DICOM member's size), so the checks can report results per view
    and probe the metadata.

    python ml/scripts/ingest/pneumonia.py            # fresh ingest
    python ml/scripts/ingest/pneumonia.py --resume   # continue after an error
    python ml/scripts/split_grouped.py --slug pneumonia
    python ml/scripts/check_duplicate_leakage.py --layout split --slug pneumonia
    python ml/scripts/check_shortcut_leakage.py --layout split --slug pneumonia
    python ml/scripts/ingest/pneumonia.py --probe    # no ingest: metadata-only probe (checks/metadata-probe.json)
    python ml/scripts/ingest/pneumonia.py --pixel-probe   # no ingest: label-free pixel probe (checks/pixel-probe.json)
    python ml/scripts/ingest/pneumonia.py --audit   # no ingest: re-derive labels from the metadata (checks/metadata-audit.json)

Provenance (review of 2026-10-08): the ingest records the SHA-256 of every metadata
file it downloads whole (source.json "fetched") and writes every dropped image, with
its reason and RSNA class, to checks/drops.csv, so the labels and the drops can be
audited after the metadata files are deleted. The run of 2026-10-08 predates this:
it kept no checksum and only three examples per drop reason. --audit closes that gap
without re-ingesting: it downloads the three metadata files again (about 79 MB),
records their SHA-256 and ETag, re-derives every label, group and drop with the same
functions, checks every manifest.csv row against them and writes checks/drops.csv and
checks/metadata-audit.json; it reads no image and leaves manifest.csv, split.csv and
source.json as they are.

The pixel probe (review of 2026-10-08) measures what the saved image's pixels outside
the disease reach without any model: the mean grey of the outer bands and corners,
which lie outside the lungs, and the whole-image grey-level histogram (which includes
the lungs, so it measures part of the opacity too). It is fitted on the training rows
of split.csv and scored on the hold-out, pooled and within each view (AP, PA), because
the view alone is a strong confound and a model must be compared with these numbers
per view, not only with the view-only rate.
"""
from __future__ import annotations

import argparse
import csv
import hashlib
import io
import json
import math
import re
import shutil
import sys
import time
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from fetch_remote import free_bytes  # noqa: E402
from imaging_common import checks_dir, manifest_csv_path, read_split, slug_data_dir, split_csv_path  # noqa: E402
from imaging_ingest import Ingest  # noqa: E402
from imaging_process import MaskImage, UnsupportedImage, load_pixels, read_manifest  # noqa: E402

SLUG = "pneumonia"
LOG_LABEL = "ingest:pneumonia"
SOURCE_ID = "rsna-2018"
NIH_SOURCE_ID = "nih-data-entry"
ZIP_FILE = "pneumonia-challenge-dataset-adjudicated-kaggle_2018.zip"
ANNOTATIONS_FILE = "pneumonia-challenge-annotations-adjudicated-kaggle_2018.json"
MAPPING_FILE = "pneumonia-challenge-dataset-mappings_2018.json"
DATA_ENTRY_FILE = "data/Data_Entry_2017_v2020.csv"

CALCULATED_GROUP = "Calculated"
RSNA_CLASSES = frozenset({"Lung Opacity", "No Lung Opacity / Not Normal", "Normal"})
BOX_CLASS = "Lung Opacity"
BOX_KEYS = ("x", "y", "width", "height")
VIEWS = ("AP", "PA")
MAPPING_KEYS = ("img_id", "subset_img_id", "StudyInstanceUID", "SeriesInstanceUID", "SOPInstanceUID")
CSV_COLUMNS = ("Image Index", "Patient ID", "View Position", "OriginalImage[Width", "Height]", "OriginalImagePixelSpacing[x")
UID_RE = re.compile(r"\d+(?:\.\d+)+")
NIH_IMAGE_RE = re.compile(r"(\d{8})_(\d{3})\.png")
KAGGLE_ID_RE = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")
DROP_NOT_NORMAL = "RSNA class 'No Lung Opacity / Not Normal' (abnormal but not opacity): neither class per the plan, member never fetched"
DROP_UNLABELLED = "no 'Calculated' class in the adjudicated JSON (Exclude, Question or unresolved reads), member never fetched"
PROGRESS_EVERY = 500


class MetadataError(RuntimeError):
    """The dataset's own metadata contradicts what the plan and the config expect: stop, do not work around it."""


# ── labels and groups (pure functions) ─────────────────────────────────


def label_map(labels: dict[str, Any]) -> dict[str, int | None]:
    """RSNA class name -> 1, 0 or None (dropped), from the config's labels block.

    Every one of the three RSNA classes must be placed exactly once.
    """
    pos = list(labels["positive"]["values"])
    neg = list(labels["negative"]["values"])
    drop = [v for d in labels.get("drop") or [] for v in d["values"]]
    placed = pos + neg + drop
    repeated = sorted(c for c, n in Counter(placed).items() if n > 1)
    if repeated:
        raise MetadataError(f"the config places these classes more than once: {repeated}")
    if set(placed) != RSNA_CLASSES:
        raise MetadataError(
            f"the config must place every RSNA class once; missing {sorted(RSNA_CLASSES - set(placed))}, "
            f"unknown {sorted(set(placed) - RSNA_CLASSES)}"
        )
    return {**{c: 1 for c in pos}, **{c: 0 for c in neg}, **{c: None for c in drop}}


def calculated_labels(export: dict[str, Any], group_name: str = CALCULATED_GROUP) -> dict[str, dict[str, Any]]:
    """{SOPInstanceUID: {"cls", "boxes", "readers"}} from an MD.ai export's final label group.

    The group must exist once and hold exactly the three RSNA classes. Every image gets at
    most one class; Lung Opacity rows must carry a box and global rows must not. readers
    is the number of distinct annotators of that image outside the final group.
    """
    groups = [g for g in export.get("labelGroups") or [] if g.get("name") == group_name]
    if len(groups) != 1:
        raise MetadataError(f"expected one label group named {group_name!r}, found {len(groups)}")
    ids = {lab["id"]: str(lab["name"]).strip() for lab in groups[0].get("labels") or []}
    if sorted(ids.values()) != sorted(RSNA_CLASSES):
        raise MetadataError(f"label group {group_name!r} holds {sorted(ids.values())}, expected exactly {sorted(RSNA_CLASSES)}")
    classes: dict[str, set[str]] = defaultdict(set)
    boxes: Counter = Counter()
    annotators: dict[str, set[str]] = defaultdict(set)
    for ds in export.get("datasets") or []:
        for a in ds.get("annotations") or []:
            sop = a.get("SOPInstanceUID")
            if a.get("labelId") not in ids:
                if sop:
                    annotators[sop].add(str(a.get("createdById")))
                continue
            name = ids[a["labelId"]]
            if not sop:
                raise MetadataError(f"a {group_name} annotation ({a.get('id')}, {name}) has no SOPInstanceUID")
            data = a.get("data")
            if name == BOX_CLASS:
                if not isinstance(data, dict) or any(data.get(k) is None for k in BOX_KEYS):
                    raise MetadataError(f"{sop}: a {BOX_CLASS} annotation ({a.get('id')}) has no box: {data!r}")
                boxes[sop] += 1
            elif data:
                raise MetadataError(f"{sop}: the global class {name!r} ({a.get('id')}) carries box data {data!r}")
            classes[sop].add(name)
    two = sorted(s for s, c in classes.items() if len(c) > 1)
    if two:
        raise MetadataError(f"{len(two)} image(s) carry two {group_name} classes, e.g. {two[:3]}: {[sorted(classes[s]) for s in two[:3]]}")
    return {s: {"cls": next(iter(c)), "boxes": boxes[s], "readers": len(annotators.get(s, ()))} for s, c in classes.items()}


def parse_mapping(rows: list[dict[str, Any]]) -> dict[str, dict[str, Any]]:
    """The mapping JSON -> {SOPInstanceUID: row}; one row per image, every id unique and well formed."""
    out: dict[str, dict[str, Any]] = {}
    seen_img: set[str] = set()
    seen_kaggle: set[str] = set()
    for n, r in enumerate(rows):
        missing = [k for k in MAPPING_KEYS if not r.get(k)]
        if missing:
            raise MetadataError(f"mapping row {n} lacks {missing}")
        sop, img, kid = str(r["SOPInstanceUID"]), str(r["img_id"]), str(r["subset_img_id"])
        if not all(UID_RE.fullmatch(str(r[k])) for k in ("StudyInstanceUID", "SeriesInstanceUID", "SOPInstanceUID")):
            raise MetadataError(f"mapping row {n}: a DICOM UID is malformed: {r}")
        if not NIH_IMAGE_RE.fullmatch(img):
            raise MetadataError(f"mapping row {n}: img_id {img!r} is not an NIH file name (8 digits _ 3 digits .png)")
        if not KAGGLE_ID_RE.fullmatch(kid):
            raise MetadataError(f"mapping row {n}: subset_img_id {kid!r} is not a Kaggle patientId (a UUID)")
        if sop in out or img in seen_img or kid in seen_kaggle:
            raise MetadataError(f"mapping row {n}: SOPInstanceUID, img_id or subset_img_id repeats ({sop}, {img}, {kid})")
        out[sop] = {k: r[k] for k in r}
        seen_img.add(img)
        seen_kaggle.add(kid)
    return out


def parse_data_entry(text: str) -> dict[str, dict[str, Any]]:
    """Data_Entry_2017_v2020.csv -> {Image Index: {"patient", "view", "width", "height", "spacing"}}."""
    reader = csv.DictReader(io.StringIO(text.lstrip("\ufeff")))
    missing = [c for c in CSV_COLUMNS if c not in (reader.fieldnames or [])]
    if missing:
        raise MetadataError(f"the NIH Data_Entry CSV lacks the columns {missing}; found {reader.fieldnames}")
    out: dict[str, dict[str, Any]] = {}
    for n, r in enumerate(reader, start=2):
        image = (r["Image Index"] or "").strip()
        pid = (r["Patient ID"] or "").strip()
        if not pid.isdigit():
            raise MetadataError(f"Data_Entry:{n}: Patient ID {pid!r} is not a number")
        if image in out:
            raise MetadataError(f"Data_Entry:{n}: Image Index {image} appears twice")
        out[image] = {
            "patient": int(pid),
            "view": (r["View Position"] or "").strip().upper(),
            "width": int(float(r["OriginalImage[Width"])),
            "height": int(float(r["Height]"])),
            "spacing": round(float(r["OriginalImagePixelSpacing[x"]), 6),
        }
    return out


def group_key(patient: int) -> str:
    return f"nih-{int(patient):08d}"


def build_records(
    calc: dict[str, dict[str, Any]],
    mapping: dict[str, dict[str, Any]],
    entries: dict[str, dict[str, Any]],
    cmap: dict[str, int | None],
) -> tuple[dict[str, dict[str, Any]], dict[str, list[str]]]:
    """({SOP: {"label", "group", "rel", "cls", "extra"}} for kept images, {drop reason: [SOP, ...]}).

    Every mapped image must join to the NIH CSV with the Patient ID of its file name and
    an AP or PA view; every labelled image must be in the mapping.
    """
    unmapped = sorted(set(calc) - set(mapping))
    if unmapped:
        raise MetadataError(f"{len(unmapped)} labelled image(s) are not in the mapping JSON, e.g. {unmapped[:3]}")
    records: dict[str, dict[str, Any]] = {}
    drops: dict[str, list[str]] = defaultdict(list)
    for sop in sorted(mapping):
        m = mapping[sop]
        img = str(m["img_id"])
        e = entries.get(img)
        if e is None:
            raise MetadataError(f"{img} (SOP {sop}) is not in the NIH Data_Entry CSV, so it has no Patient ID")
        prefix = int(NIH_IMAGE_RE.fullmatch(img).group(1))
        if e["patient"] != prefix:
            raise MetadataError(f"{img}: the CSV's Patient ID {e['patient']} differs from the file name's {prefix}")
        if e["view"] not in VIEWS:
            raise MetadataError(f"{img}: View Position {e['view']!r} is not AP or PA")
        c = calc.get(sop)
        if c is None:
            drops[DROP_UNLABELLED].append(sop)
            continue
        if c["cls"] not in cmap:
            raise MetadataError(f"{sop}: class {c['cls']!r} is not placed by the config")
        label = cmap[c["cls"]]
        if label is None:
            drops[DROP_NOT_NORMAL].append(sop)
            continue
        records[sop] = {
            "label": label,
            "group": group_key(e["patient"]),
            "rel": f"{m['subset_img_id']}.dcm",
            "cls": c["cls"],
            "study": str(m["StudyInstanceUID"]),
            "series": str(m["SeriesInstanceUID"]),
            "extra": {
                "view_csv": e["view"],
                "rsna_class": c["cls"],
                "readers": int(c["readers"]),
                "kaggle_id": str(m["subset_img_id"]),
                "nih_image": img,
                "nih_original_width": e["width"],
                "nih_original_height": e["height"],
                "nih_pixel_spacing": e["spacing"],
            },
        }
    return records, dict(drops)


def summarise(
    calc: dict[str, dict[str, Any]],
    mapping: dict[str, dict[str, Any]],
    entries: dict[str, dict[str, Any]],
    records: dict[str, dict[str, Any]],
    drops: dict[str, list[str]],
) -> dict[str, Any]:
    """Counts from the metadata alone, before any image is read."""
    patient_of = {sop: group_key(entries[str(m["img_id"])]["patient"]) for sop, m in mapping.items()}
    by_patient: dict[str, set[int]] = defaultdict(set)
    for r in records.values():
        by_patient[r["group"]].add(r["label"])
    per_patient = Counter(r["group"] for r in records.values())
    calc_classes = Counter(c["cls"] for c in calc.values())
    view_by_label = Counter((r["label"], r["extra"]["view_csv"]) for r in records.values())
    readers_by_label = Counter((r["label"], "single" if r["extra"]["readers"] <= 1 else "several") for r in records.values())
    return {
        "mappingRows": len(mapping),
        "calculatedImages": len(calc),
        "calculatedClasses": dict(sorted(calc_classes.items())),
        "noCalculatedLabel": len(drops.get(DROP_UNLABELLED, [])),
        "droppedNotNormal": len(drops.get(DROP_NOT_NORMAL, [])),
        "positiveImages": sum(1 for r in records.values() if r["label"] == 1),
        "negativeImages": sum(1 for r in records.values() if r["label"] == 0),
        "patients": len(set(patient_of.values())),
        "keptPatients": len(by_patient),
        "keptPatientsWithLabel": {str(y): sum(1 for v in by_patient.values() if y in v) for y in (0, 1)},
        "keptPatientsWithBothClasses": sum(1 for v in by_patient.values() if len(v) == 2),
        "imagesPerKeptPatient": {"max": max(per_patient.values()) if per_patient else 0, "single": sum(1 for v in per_patient.values() if v == 1)},
        "viewByLabel": {f"{y}|{v}": n for (y, v), n in sorted(view_by_label.items())},
        "readersByLabel": {f"{y}|{k}": n for (y, k), n in sorted(readers_by_label.items())},
    }


def check_expected(summary: dict[str, Any], expected: dict[str, Any]) -> None:
    """Stop when the metadata no longer holds the counts recorded in the config on 2026-10-08."""
    keys = ("mappingRows", "calculatedImages", "noCalculatedLabel", "positiveImages", "negativeImages", "droppedNotNormal", "patients", "keptPatients")
    wrong = {k: (summary[k], expected[k]) for k in keys if k in expected and summary[k] != expected[k]}
    if wrong:
        raise MetadataError(f"counts differ from ml/datasets/{SLUG}.json expected (got, expected): {wrong}")


def member_index(names: list[str], mapping: dict[str, dict[str, Any]]) -> dict[str, str]:
    """{SOP: member name}. Every member must be <folder>/<StudyUID>/<SeriesUID>/<SOPUID>.dcm of one mapped image, and
    every mapped image must have exactly one member."""
    out: dict[str, str] = {}
    for name in names:
        if name.endswith("/"):
            continue
        parts = name.split("/")
        if len(parts) != 4 or not parts[3].endswith(".dcm"):
            raise MetadataError(f"archive member {name!r} is not <folder>/<study>/<series>/<sop>.dcm")
        sop = parts[3][: -len(".dcm")]
        m = mapping.get(sop)
        if m is None:
            raise MetadataError(f"archive member {name!r} is not in the mapping JSON")
        if parts[1] != m["StudyInstanceUID"] or parts[2] != m["SeriesInstanceUID"]:
            raise MetadataError(f"archive member {name!r}: its folders disagree with the mapping's Study/Series UIDs")
        if sop in out:
            raise MetadataError(f"{sop} is in the archive twice")
        out[sop] = name
    missing = sorted(set(mapping) - set(out))
    if missing:
        raise MetadataError(f"{len(missing)} mapped image(s) have no archive member, e.g. {missing[:3]}")
    return out


def dicom_view(info: dict[str, Any]) -> str:
    return str(info.get("ViewPosition") or "").strip().upper()


# ── provenance: checksums and the full drop list ────────────────────────

DROP_COLUMNS = ("reason", "sop_instance_uid", "kaggle_id", "nih_image", "rsna_class")


def record_sha256(fetched: list[dict[str, Any]], name: str, data: bytes) -> str:
    """Put the SHA-256 of a whole downloaded file on its "fetched" entry, which must be the last one and name the file."""
    if not fetched or not str(fetched[-1].get("url", "")).endswith(name):
        raise MetadataError(f"the last fetched entry is not {name}: {fetched[-1] if fetched else None}")
    sha = hashlib.sha256(data).hexdigest()
    fetched[-1]["sha256"] = sha
    return sha


def drop_rows(drops: dict[str, list[str]], mapping: dict[str, dict[str, Any]], calc: dict[str, dict[str, Any]]) -> list[dict[str, str]]:
    """One row per dropped image (DROP_COLUMNS), sorted by reason and SOPInstanceUID; rsna_class is empty when there is none."""
    out = []
    for reason in sorted(drops):
        for sop in sorted(drops[reason]):
            m = mapping[sop]
            out.append({
                "reason": reason,
                "sop_instance_uid": sop,
                "kaggle_id": str(m["subset_img_id"]),
                "nih_image": str(m["img_id"]),
                "rsna_class": str((calc.get(sop) or {}).get("cls") or ""),
            })
    return out


def write_drops(path: Path, rows: list[dict[str, str]]) -> str:
    """Write checks/drops.csv atomically; returns its SHA-256."""
    path.parent.mkdir(parents=True, exist_ok=True)
    buf = io.StringIO()
    w = csv.DictWriter(buf, fieldnames=DROP_COLUMNS, lineterminator="\n")
    w.writeheader()
    w.writerows(rows)
    data = buf.getvalue().encode("utf-8")
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_bytes(data)
    tmp.replace(path)
    return hashlib.sha256(data).hexdigest()


AUDIT_LOG_LABEL = "fix:pneumonia"
AUDIT_FIELDS = ("rsna_class", "readers", "kaggle_id", "nih_image", "view_csv", "nih_original_width", "nih_original_height", "nih_pixel_spacing")


def sop_of_member(source_member: str) -> str:
    """manifest source_member "<zip>:<folder>/<study>/<series>/<sop>.dcm" -> <sop>."""
    name = str(source_member).rsplit("/", 1)[-1]
    if not name.endswith(".dcm") or not UID_RE.fullmatch(name[: -len(".dcm")]):
        raise MetadataError(f"source_member {source_member!r} does not name a <SOPInstanceUID>.dcm member")
    return name[: -len(".dcm")]


def compare_with_manifest(records: dict[str, dict[str, Any]], rows: list[dict[str, Any]]) -> dict[str, Any]:
    """Each manifest row against the record re-derived from the source metadata.

    The kept image sets must be equal, and every row must carry the record's label, group,
    file name (the Kaggle id) and AUDIT_FIELDS. ok is True only when nothing differs.
    """
    mismatches: Counter = Counter()
    examples: list[str] = []
    seen: set[str] = set()

    def miss(kind: str, text: str) -> None:
        mismatches[kind] += 1
        if len(examples) < 20:
            examples.append(f"{kind}: {text}")

    for r in rows:
        sop = sop_of_member(r["source_member"])
        if sop in seen:
            miss("sopTwiceInManifest", sop)
            continue
        seen.add(sop)
        rec = records.get(sop)
        if rec is None:
            miss("notKeptBySourceMetadata", f"{r['path']} ({sop})")
            continue
        if int(r["label"]) != rec["label"]:
            miss("label", f"{r['path']}: manifest {r['label']}, source {rec['label']} ({rec['cls']})")
        if r["group"] != rec["group"]:
            miss("group", f"{r['path']}: manifest {r['group']}, source {rec['group']}")
        if Path(r["path"]).stem != rec["extra"]["kaggle_id"]:
            miss("path", f"{r['path']}: source Kaggle id {rec['extra']['kaggle_id']}")
        extra = r.get("extra") or {}
        for f in AUDIT_FIELDS:
            if extra.get(f) != rec["extra"][f]:
                miss(f"extra.{f}", f"{r['path']}: manifest {extra.get(f)!r}, source {rec['extra'][f]!r}")
    missing = sorted(set(records) - seen)
    for sop in missing[:5]:
        miss("keptButNotInManifest", sop)
    if len(missing) > 5:
        mismatches["keptButNotInManifest"] += len(missing) - 5
    return {
        "manifestRows": len(rows),
        "keptBySourceMetadata": len(records),
        "mismatches": dict(sorted(mismatches.items())),
        "examples": examples,
        "ok": not mismatches,
    }


def audit(root: str | Path | None = None, log_label: str = AUDIT_LOG_LABEL) -> dict[str, Any]:
    """Re-derive every label, group and drop from the source metadata and check manifest.csv against it.

    review:pneumonia finding 2 (2026-10-08): the ingest deleted the metadata files without a
    checksum, so its labels could not be audited. This downloads the annotations JSON and the
    mapping JSON (whole, size checked against the config, ETag recorded) and the Data_Entry
    CSV at the pinned revision into _tmp/pneumonia-audit, hashes them, deletes them at once,
    re-runs the same pure functions as the ingest and compares every manifest row. Writes
    checks/drops.csv (every dropped image) and checks/metadata-audit.json. Reads no image;
    manifest.csv, split.csv and source.json are not touched.
    """
    from fetch_remote import FetchLog, download_file, ensure_free, hf_download, make_session  # noqa: PLC0415
    from fetch_remote import probe as remote_probe  # noqa: PLC0415
    from imaging_common import load_dataset_config, tmp_root  # noqa: PLC0415

    cfg = load_dataset_config(SLUG)
    src = next(s for s in cfg["sources"] if s["id"] == SOURCE_ID)
    nih = next(s for s in cfg["sources"] if s["id"] == NIH_SOURCE_ID)
    files = {f["name"]: f for f in src["files"]}
    cf = nih["files"][0]
    total = int(files[ANNOTATIONS_FILE]["bytes"]) + int(files[MAPPING_FILE]["bytes"]) + int(cf["bytes"])
    free_before = ensure_free(total, step=f"the {SLUG} metadata audit downloads", path=tmp_root(root))
    log = FetchLog.for_label(log_label)
    session = make_session()
    tmp = tmp_root(root) / f"{SLUG}-audit"
    tmp.mkdir(parents=True, exist_ok=True)
    got: list[dict[str, Any]] = []

    def whole(name: str, why: str) -> bytes:
        f = files[name]
        info = remote_probe(f["url"], session=session)
        path = download_file(f["url"], tmp / name, expected_size=int(f["bytes"]), session=session, log=log, why=why)
        data = path.read_bytes()
        path.unlink()
        got.append({"name": name, "url": f["url"], "bytes": len(data), "sha256": hashlib.sha256(data).hexdigest(),
                    "etag": info.etag, "etagInConfig": f.get("etag"), "etagMatchesConfig": info.etag == f.get("etag"),
                    "lastModified": info.last_modified})
        return data

    try:
        raw = whole(ANNOTATIONS_FILE, "audit (finding 2): the Calculated class of every image, re-derived and hashed")
        export = json.loads(raw.decode("utf-8"))
        del raw
        calc = calculated_labels(export, cfg["labels"].get("labelGroup") or CALCULATED_GROUP)
        project = {k: export.get(k) for k in ("id", "name", "createdAt", "updatedAt")}
        del export
        raw = whole(MAPPING_FILE, "audit (finding 2): SOPInstanceUID to NIH file name and Kaggle id, re-derived and hashed")
        mapping = parse_mapping(json.loads(raw.decode("utf-8")))
        del raw
        cpath = hf_download(nih["repo"], DATA_ENTRY_FILE, tmp / "Data_Entry_2017_v2020.csv", revision=nih["revision"], session=session,
                            log=log, why="audit (finding 2): NIH Patient ID and View Position, re-derived and hashed")
        raw = cpath.read_bytes()
        cpath.unlink()
        if len(raw) != int(cf["bytes"]):
            raise MetadataError(f"{DATA_ENTRY_FILE} is {len(raw):,} bytes, the config says {int(cf['bytes']):,}")
        got.append({"name": DATA_ENTRY_FILE, "url": cf["url"], "revision": nih["revision"], "bytes": len(raw),
                    "sha256": hashlib.sha256(raw).hexdigest()})
        entries = parse_data_entry(raw.decode("utf-8"))
        del raw
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    records, drops = build_records(calc, mapping, entries, label_map(cfg["labels"]))
    summary = summarise(calc, mapping, entries, records, drops)
    check_expected(summary, cfg.get("expected") or {})
    manifest_path = manifest_csv_path(SLUG, root)
    comparison = compare_with_manifest(records, read_manifest(manifest_path))
    drops_path = checks_dir(SLUG, root) / "drops.csv"
    drops_sha = write_drops(drops_path, drop_rows(drops, mapping, calc))
    result = {
        "slug": SLUG,
        "checkedAt": datetime.now(tz=timezone.utc).isoformat(timespec="seconds"),
        "manifestSha256": _sha256_file(manifest_path),
        "freeBytesBefore": free_before,
        "files": got,
        "annotationsProject": project,
        "metadataSummary": summary,
        "manifestComparison": comparison,
        "drops": {"file": "checks/drops.csv", "sha256": drops_sha, "byReason": {k: len(v) for k, v in sorted(drops.items())}},
        "verdict": "ok" if comparison["ok"] else "mismatch",
        "answer": (
            f"Re-derived from the source metadata: {summary['positiveImages']:,} Lung Opacity and {summary['negativeImages']:,} Normal "
            f"images kept, {summary['droppedNotNormal']:,} Not Normal and {summary['noCalculatedLabel']} unlabelled dropped. manifest.csv "
            f"({comparison['manifestRows']:,} rows) "
            + ("agrees on every image, label, group and audited field." if comparison["ok"] else f"differs: {comparison['mismatches']}.")
        ),
    }
    result["written"] = str(_write_check("metadata-audit.json", result, root))
    log.command(f"python ml/scripts/ingest/{SLUG}.py --audit", "re-derive labels and drops from the source metadata (review finding 2)", result["answer"])
    return result


# ── ingest ──────────────────────────────────────────────────────────────


def ingest(args: argparse.Namespace) -> int:
    t0 = time.time()
    with Ingest(SLUG, log_label=LOG_LABEL, resume=args.resume, root=args.data_root) as job:
        src = job.source(SOURCE_ID)
        nih = job.source(NIH_SOURCE_ID)
        files = {f["name"]: f for f in src["files"]}
        cmap = label_map(job.config["labels"])
        group_name = job.config["labels"].get("labelGroup") or CALCULATED_GROUP

        # 1. The adjudicated annotations: the final class of every image.
        af = files[ANNOTATIONS_FILE]
        apath = job.download(af["url"], ANNOTATIONS_FILE, why="RSNA adjudicated annotations: the Calculated class of every image", expected_size=int(af["bytes"]))
        raw = apath.read_bytes()
        record_sha256(job.fetched, ANNOTATIONS_FILE, raw)
        export = json.loads(raw.decode("utf-8"))
        del raw
        job.discard(apath)
        calc = calculated_labels(export, group_name)
        project = {k: export.get(k) for k in ("id", "name", "createdAt", "updatedAt")}
        del export

        # 2. The mapping: SOPInstanceUID -> NIH file name and Kaggle id.
        mf = files[MAPPING_FILE]
        mpath = job.download(mf["url"], MAPPING_FILE, why="RSNA mapping: SOPInstanceUID to the NIH file name (img_id) and Kaggle id", expected_size=int(mf["bytes"]))
        raw = mpath.read_bytes()
        record_sha256(job.fetched, MAPPING_FILE, raw)
        mapping = parse_mapping(json.loads(raw.decode("utf-8")))
        del raw
        job.discard(mpath)

        # 3. The NIH Data_Entry CSV, at the pinned revision: the Patient ID.
        cf = nih["files"][0]
        cpath = job.hf_file(nih["repo"], DATA_ENTRY_FILE, revision=nih["revision"], why="NIH Data_Entry_2017_v2020.csv: Patient ID (group key), View Position, original size")
        if cpath.stat().st_size != int(cf["bytes"]):
            raise MetadataError(f"{DATA_ENTRY_FILE} is {cpath.stat().st_size:,} bytes, the config says {cf['bytes']:,}")
        raw = cpath.read_bytes()
        record_sha256(job.fetched, DATA_ENTRY_FILE, raw)
        entries = parse_data_entry(raw.decode("utf-8"))
        del raw
        job.discard(cpath)

        records, drops = build_records(calc, mapping, entries, cmap)
        summary = summarise(calc, mapping, entries, records, drops)
        check_expected(summary, job.config.get("expected") or {})
        drops_sha = write_drops(checks_dir(SLUG, args.data_root) / "drops.csv", drop_rows(drops, mapping, calc))
        summary["dropsCsvSha256"] = drops_sha
        print(f"metadata: {json.dumps(summary)}", flush=True)
        job.log.command(
            "parse the annotations, mapping and Data_Entry CSV (in ingest/pneumonia.py)",
            "labels and groups from the dataset's own metadata",
            f"{summary['positiveImages']} positive, {summary['negativeImages']} negative, {summary['droppedNotNormal']} Not Normal and "
            f"{summary['noCalculatedLabel']} unlabelled dropped; {summary['keptPatients']} patients kept of {summary['patients']}",
        )

        # 4. The archive listing (central directory only), then the kept members.
        zf = files[ZIP_FILE]
        rz = job.remote_zip(zf["url"], why=f"{ZIP_FILE}: kept images only (Lung Opacity and Normal), by Range requests", expected_size=int(zf["bytes"]))
        if int(rz.size) != int(zf["bytes"]):
            raise MetadataError(f"{ZIP_FILE} is {rz.size:,} bytes on the server, the config says {zf['bytes']:,}")
        n_members = len([m for m in rz.members if not m.is_dir])
        if n_members != int(zf["members"]):
            raise MetadataError(f"{ZIP_FILE} holds {n_members} members, the config says {zf['members']}")
        members = member_index(rz.namelist(), mapping)
        for reason, sops in sorted(drops.items()):
            job.drop(reason, n=len(sops), example=", ".join(str(mapping[s]["subset_img_id"]) for s in sops[:3]))

        view_mismatch: list[str] = []
        view_missing: list[str] = []
        done = 0
        wanted = sorted(members[s] for s, r in records.items() if not job.has(r["rel"]))
        print(f"{ZIP_FILE}: {len(wanted)} members to read; free {free_bytes():,} bytes", flush=True)
        for member, data in rz.iter_read(wanted):
            sop = member.name.rsplit("/", 1)[-1][: -len(".dcm")]
            rec = records[sop]
            try:
                pixels = load_pixels(data, name=member.name)
            except MaskImage as exc:
                job.drop("segmentation mask (two pixel values or fewer)", example=f"{member.name}: {exc}")
                continue
            except UnsupportedImage as exc:
                job.drop("unreadable or flat image", example=f"{member.name}: {exc}")
                continue
            view = dicom_view(pixels.info)
            if view not in VIEWS:
                view_missing.append(rec["extra"]["kaggle_id"])
                view = rec["extra"]["view_csv"]
            elif view != rec["extra"]["view_csv"]:
                view_mismatch.append(rec["extra"]["kaggle_id"])
            job.add(
                rec["rel"],
                pixels,
                source_member=f"{ZIP_FILE}:{member.name}",
                group=rec["group"],
                label=rec["label"],
                extra={**rec["extra"], "view": view, "source_bytes": member.file_size},
                source=SOURCE_ID,
            )
            done += 1
            if done % PROGRESS_EVERY == 0:
                rate = done / max(1e-6, time.time() - t0)
                print(f"  {done} images this run ({rate:.1f}/s); kept {dict(job.kept)}; free {free_bytes():,}", flush=True)
        job.note(f"DICOM ViewPosition differs from the NIH CSV View Position for {len(view_mismatch)} image(s) (the DICOM value is kept as view): {view_mismatch[:10]}")
        job.note(f"DICOM ViewPosition missing or not AP/PA for {len(view_missing)} image(s) (the CSV value is used): {view_missing[:10]}")

        # 5. What the saved images look like, by label (from the manifest, so a resumed run is complete).
        job.writer.close()
        rows = read_manifest(manifest_csv_path(SLUG, args.data_root))
        geometry = Counter(
            (r["label"], r["extra"].get("source_width"), r["extra"].get("source_height"), r["extra"].get("source_mode"), r["extra"].get("source_bits"))
            for r in rows
        )
        saved = Counter((r["label"], r["width"], r["height"], r["mode"]) for r in rows)
        rules = Counter((r["label"], r["extra"].get("window_rule")) for r in rows)
        views = Counter((r["label"], r["extra"].get("view")) for r in rows)
        geometry_by_label = {f"{k[0]}|{k[1]}x{k[2]}|{k[3]}|{k[4]}bit": n for k, n in sorted(geometry.items(), key=str)}
        saved_by_label = {f"{k[0]}|{k[1]}x{k[2]}|{k[3]}": n for k, n in sorted(saved.items(), key=str)}
        kept_rels = {r["source_member"].rsplit("/", 1)[-1][: -len(".dcm")] for r in rows}
        missing = sorted(records[s]["extra"]["kaggle_id"] for s in records if s not in kept_rels)
        job.note(f"kept images missing from the manifest after the run (dropped as unreadable, or not reached): {len(missing)} {missing[:10]}")

        s = summary
        out = job.finish(
            verified={
                "labels": (
                    f"{ANNOTATIONS_FILE} (MD.ai project {project['id']}, '{project['name']}'), label group '{group_name}': exactly the three "
                    f"classes {', '.join(f'{k} {v:,}' for k, v in s['calculatedClasses'].items())} over {s['calculatedImages']:,} images, one "
                    f"class per image; Lung Opacity -> 1 ({s['positiveImages']:,}), Normal -> 0 ({s['negativeImages']:,}), No Lung Opacity / "
                    f"Not Normal dropped ({s['droppedNotNormal']:,}); {s['noCalculatedLabel']} mapped images have no Calculated class and are "
                    "dropped. Every Lung Opacity row carries a box; no Normal or Not Normal row does. Class meanings: the plan's reading "
                    "of arXiv 2005.13899 Table 1 (Normal: no pathology found)."
                ),
                "group": (
                    f"{MAPPING_FILE}: one row per SOPInstanceUID with the NIH img_id; {DATA_ENTRY_FILE} (alkzar90@{nih['revision'][:12]}): "
                    f"'Patient ID' for every one of the {s['mappingRows']:,} img_ids, equal to the file name's 8-digit prefix in all; "
                    f"{s['patients']:,} patients overall, {s['keptPatients']:,} with kept images ({s['keptPatientsWithBothClasses']} with both "
                    f"classes, up to {s['imagesPerKeptPatient']['max']} images each). Group = nih-<Patient ID>, patient level."
                ),
            },
            extra={
                "metadataSummary": summary,
                "annotationsProject": project,
                "sourceGeometryByLabel": geometry_by_label,
                "savedGeometryByLabel": saved_by_label,
                "windowRuleByLabel": {f"{k[0]}|{k[1]}": n for k, n in sorted(rules.items(), key=str)},
                "viewByLabel": {f"{k[0]}|{k[1]}": n for k, n in sorted(views.items(), key=str)},
                "viewMismatchCount": len(view_mismatch),
                "viewMissingCount": len(view_missing),
            },
        )
    print(f"source.json: {out}")
    print(f"kept: {dict(job.kept)} dropped: {dict(job.dropped)}")
    print(f"source geometry by label: {geometry_by_label}")
    print(f"saved geometry by label: {saved_by_label}")
    print(f"view by label: {dict(views)}; view mismatches {len(view_mismatch)}, missing {len(view_missing)}")
    print(f"free bytes after: {free_bytes():,}; elapsed {time.time() - t0:.1f} s")
    return 0


# ── metadata-only probe ─────────────────────────────────────────────────

FILE_FEATURES = ("source_bytes", "source_width", "source_height", "source_aspect", "source_bits", "saved_bytes", "saved_width", "saved_height", "saved_grey")
GEOMETRY_FEATURES = ("source_width", "source_height", "source_aspect", "source_bits", "saved_width", "saved_height", "saved_grey")
SIZE_FEATURES = ("source_bytes", "saved_bytes")
VIEW_FEATURES = ("view_ap",)
ACQUISITION_FEATURES = ("view_ap", "dicom_pixel_spacing", "nih_original_width", "nih_original_height", "nih_pixel_spacing")
GATE_MARGIN = 0.10  # check_shortcut_leakage.SUSPECT_MARGIN


def _spacing(value: Any) -> float:
    """DICOM PixelSpacing as recorded ("[0.139, 0.139]" or a number) -> the first value; 0 when absent."""
    nums = re.findall(r"[0-9]*\.?[0-9]+(?:[eE][-+]?\d+)?", str(value or ""))
    return float(nums[0]) if nums else 0.0


def file_features(row: dict[str, Any]) -> dict[str, float]:
    """File, image and acquisition metadata of one manifest row: no pixel values, no label."""
    e = row["extra"]
    w, h = float(e["source_width"]), float(e["source_height"])
    return {
        "source_bytes": float(e["source_bytes"]),
        "source_width": w,
        "source_height": h,
        "source_aspect": w / h if h else 0.0,
        "source_bits": float(e["source_bits"]),
        "saved_bytes": float(row["bytes"]),
        "saved_width": float(row["width"]),
        "saved_height": float(row["height"]),
        "saved_grey": 1.0 if row["mode"] in ("L", "1", "I;16") else 0.0,
        "view_ap": 1.0 if e.get("view") == "AP" else 0.0,
        "dicom_pixel_spacing": _spacing(e.get("PixelSpacing")),
        "nih_original_width": float(e["nih_original_width"]),
        "nih_original_height": float(e["nih_original_height"]),
        "nih_pixel_spacing": float(e["nih_pixel_spacing"]),
    }


def _sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def _binding(root: str | Path | None) -> dict[str, str]:
    """When a probe ran and on which split.csv and manifest.csv (the fields compute_baselines.probe_binding reads)."""
    return {
        "checkedAt": datetime.now(tz=timezone.utc).isoformat(timespec="seconds"),
        "splitSha256": _sha256_file(split_csv_path(SLUG, root)),
        "manifestSha256": _sha256_file(manifest_csv_path(SLUG, root)),
    }


def _write_check(name: str, result: dict[str, Any], root: str | Path | None) -> Path:
    out = checks_dir(SLUG, root) / name
    out.parent.mkdir(parents=True, exist_ok=True)
    tmp = out.with_name(out.name + ".tmp")
    with tmp.open("w", encoding="utf-8", newline="\n") as f:
        f.write(json.dumps(result, indent=2) + "\n")
    tmp.replace(out)
    return out


def _auroc(y: Any, score: Any) -> float | None:
    from sklearn.metrics import roc_auc_score  # noqa: PLC0415

    return round(float(roc_auc_score(y, score)), 4) if len(set(y.tolist())) == 2 else None


def _tree_probe(X_tr: Any, y_tr: Any, g_tr: Any, X_ho: Any, y_ho: Any) -> dict[str, Any]:
    """A depth-4 tree fitted on the training rows only, scored on the hold-out; plus grouped 5-fold CV on training."""
    import numpy as np  # noqa: PLC0415
    from sklearn.model_selection import GroupKFold, cross_val_score  # noqa: PLC0415
    from sklearn.tree import DecisionTreeClassifier  # noqa: PLC0415

    clf = DecisionTreeClassifier(max_depth=4, random_state=0).fit(X_tr, y_tr)
    pred = clf.predict(X_ho)
    proba = clf.predict_proba(X_ho)[:, 1] if len(clf.classes_) == 2 else np.zeros(len(y_ho))
    majority = float(max((y_ho == 0).mean(), (y_ho == 1).mean()))
    acc = float((pred == y_ho).mean())
    tpr = float(((pred == 1) & (y_ho == 1)).sum() / max(1, (y_ho == 1).sum()))
    tnr = float(((pred == 0) & (y_ho == 0)).sum() / max(1, (y_ho == 0).sum()))
    cv = cross_val_score(DecisionTreeClassifier(max_depth=4, random_state=0), X_tr, y_tr, groups=g_tr, cv=GroupKFold(n_splits=5), scoring="accuracy")
    return {
        "holdoutAccuracy": round(acc, 4),
        "holdoutMajorityRate": round(majority, 4),
        "holdoutAboveMajority": bool(acc > majority),
        "holdoutAboveMajorityByGateMargin": bool(acc > majority + GATE_MARGIN),
        "holdoutBalancedAccuracy": round((tpr + tnr) / 2, 4),
        "holdoutAuroc": _auroc(y_ho, proba),
        "trainGroupedCvAccuracy": round(float(np.mean(cv)), 4),
        "trainMajorityRate": round(float(max((y_tr == 0).mean(), (y_tr == 1).mean())), 4),
    }


def probe(root: str | Path | None = None) -> dict[str, Any]:
    """Can file size, image size or mode predict the label above the majority rate? Writes checks/metadata-probe.json.

    Only metadata from manifest.csv (no pixel values). Trees are fitted on the training
    rows of split.csv and scored on the hold-out. The view (AP or PA) and the NIH
    acquisition metadata are probed separately: they are not file properties, but the
    model can see the view in the image, so a view-only baseline is the bar any model
    score must be compared with. File size is also probed within each view.
    """
    import numpy as np  # noqa: PLC0415

    rows = {r["path"]: r for r in read_manifest(manifest_csv_path(SLUG, root))}
    split = read_split(SLUG, root)
    if {s.path for s in split} != set(rows):
        raise MetadataError("split.csv and manifest.csv list different images; run split_grouped.py again")
    parts: dict[str, list[tuple[dict[str, Any], int, str]]] = defaultdict(list)
    for s in split:
        parts[s.split].append((rows[s.path], s.label, s.cluster))
    tr, ho = parts["train"], parts["holdout"]

    def matrix(items: list, names: tuple[str, ...]) -> Any:
        return np.array([[file_features(r)[n] for n in names] for r, _, _ in items], dtype=np.float64)

    def labels(items: list) -> Any:
        return np.array([y for _, y, _ in items])

    def groups(items: list) -> Any:
        return np.array([c for _, _, c in items])

    result: dict[str, Any] = {"slug": SLUG, **_binding(root), "trainImages": len(tr), "holdoutImages": len(ho)}
    for name, cols in (
        ("fileMetadata", FILE_FEATURES),
        ("geometryAndModeOnly", GEOMETRY_FEATURES),
        ("fileSizeOnly", SIZE_FEATURES),
        ("viewOnly", VIEW_FEATURES),
        ("acquisitionMetadata", ACQUISITION_FEATURES),
        ("fileMetadataPlusView", FILE_FEATURES + VIEW_FEATURES),
    ):
        result[name] = {"features": list(cols), **_tree_probe(matrix(tr, cols), labels(tr), groups(tr), matrix(ho, cols), labels(ho))}
    within: dict[str, Any] = {}
    for view in ("AP", "PA"):
        t = [x for x in tr if x[0]["extra"].get("view") == view]
        h = [x for x in ho if x[0]["extra"].get("view") == view]
        within[view] = {"trainImages": len(t), "holdoutImages": len(h), "fileSizeOnly": _tree_probe(matrix(t, SIZE_FEATURES), labels(t), groups(t), matrix(h, SIZE_FEATURES), labels(h))}
    result["fileSizeWithinView"] = within
    names = FILE_FEATURES + ACQUISITION_FEATURES
    result["singleFeatureHoldoutAuroc"] = {n: _auroc(labels(ho), matrix(ho, (n,))[:, 0]) for n in names if len(set(matrix(ho, (n,))[:, 0].tolist())) > 1}
    result["constantFeatures"] = [n for n in names if len(set(matrix(tr + ho, (n,))[:, 0].tolist())) == 1]
    composition: dict[str, Any] = {}
    for part, items in (("train", tr), ("holdout", ho)):
        c: Counter = Counter()
        for r, y, _ in items:
            c[f"{y}|view={r['extra'].get('view')}"] += 1
            c[f"{y}|readers={'single' if int(r['extra'].get('readers', 0)) <= 1 else 'several'}"] += 1
        composition[part] = dict(sorted(c.items()))
    result["composition"] = composition
    fm, vo = result["fileMetadata"], result["viewOnly"]
    result["answer"] = (
        f"file size, image size and mode together give a hold-out accuracy of {fm['holdoutAccuracy']:.4f} against a majority rate of "
        f"{fm['holdoutMajorityRate']:.4f} (AUROC {fm['holdoutAuroc']}); "
        + ("above the majority rate" if fm["holdoutAboveMajority"] else "not above the majority rate")
        + ("; beyond the 10-point gate margin" if fm["holdoutAboveMajorityByGateMargin"] else "; within the 10-point gate margin")
        + f". The view alone (AP or PA) gives {vo['holdoutAccuracy']:.4f} (AUROC {vo['holdoutAuroc']})"
        + ("; beyond the 10-point gate margin" if vo["holdoutAboveMajorityByGateMargin"] else "")
        + ". The view-only rate is a floor, not the bar: label-free pixel statistics outside the lungs reach more, pooled and "
        "within each view (python ml/scripts/ingest/pneumonia.py --pixel-probe, checks/pixel-probe.json)."
    )
    result["written"] = str(_write_check("metadata-probe.json", result, root))
    return result


# ── label-free pixel probe (review of 2026-10-08) ───────────────────────

BAND = 8  # outer band width in pixels (every saved image is 384 x 384)
CORNER = 32  # corner square side in pixels
DARK = 10  # grey level at or below which a pixel counts as black (compute_baselines.DARK)
WHITE = 245  # grey level at or above which a pixel counts as white (compute_baselines.WHITE)
BRIGHT_BAND = 200  # a side band this bright on average is a white collimation frame or burned-in edge
PROBE_SEED = 20261007
PROBE_FOLDS = 5
BORDER_FEATURES = (
    "bandTop", "bandBottom", "bandLeft", "bandRight",
    "cornerTopLeft", "cornerTopRight", "cornerBottomLeft", "cornerBottomRight",
)
HISTOGRAM_FEATURES = (
    "greyMean", "greyStd", "greyP01", "greyP05", "greyP25", "greyP50", "greyP75", "greyP95", "greyP99",
    "darkShare", "whiteShare", "greyLevels",
)
PIXEL_FAMILIES = (
    ("border", BORDER_FEATURES, "mean grey of the outer 8-pixel bands and the four 32 x 32 corners: outside the lungs"),
    ("histogram", HISTOGRAM_FEATURES, "whole-image grey-level statistics: includes the lungs, so part of it is the opacity itself"),
    ("borderAndHistogram", BORDER_FEATURES + HISTOGRAM_FEATURES, "both of the above"),
)


def pixel_features(grey: Any) -> dict[str, float]:
    """Label-free statistics of one saved image (a 2-D 8-bit grey array): border bands, corners and the grey-level histogram."""
    import numpy as np  # noqa: PLC0415

    a = np.asarray(grey)
    if a.ndim != 2 or min(a.shape) < 2 * CORNER:
        raise ValueError(f"expected a 2-D grey image of at least {2 * CORNER} pixels a side, got shape {a.shape}")
    a = a.astype(np.uint8, copy=False)
    g = a.astype(np.float64)
    c = CORNER
    p = np.percentile(g, [1, 5, 25, 50, 75, 95, 99])
    return {
        "bandTop": float(g[:BAND, :].mean()),
        "bandBottom": float(g[-BAND:, :].mean()),
        "bandLeft": float(g[:, :BAND].mean()),
        "bandRight": float(g[:, -BAND:].mean()),
        "cornerTopLeft": float(g[:c, :c].mean()),
        "cornerTopRight": float(g[:c, -c:].mean()),
        "cornerBottomLeft": float(g[-c:, :c].mean()),
        "cornerBottomRight": float(g[-c:, -c:].mean()),
        "greyMean": float(g.mean()),
        "greyStd": float(g.std()),
        **{f"greyP{q:02d}": float(v) for q, v in zip((1, 5, 25, 50, 75, 95, 99), p)},
        "darkShare": float((a <= DARK).mean()),
        "whiteShare": float((a >= WHITE).mean()),
        "greyLevels": float((np.bincount(a.ravel(), minlength=256) > 0).sum()),
    }


def best_accuracy_cut(y: Any, s: Any) -> float:
    """The cut (score >= cut is positive) with the best accuracy on these rows; ties take the lowest cut; inf = all negative."""
    import numpy as np  # noqa: PLC0415

    y, s = np.asarray(y), np.asarray(s, dtype=np.float64)
    order = np.argsort(s, kind="mergesort")
    ss, ys = s[order], y[order]
    n = len(ys)
    neg_below = np.concatenate([[0], np.cumsum(ys == 0)])
    pos_from = int((ys == 1).sum()) - np.concatenate([[0], np.cumsum(ys == 1)])
    acc = (neg_below + pos_from) / max(1, n)
    valid = np.concatenate([[True], ss[1:] != ss[:-1], [True]])
    i = int(np.argmax(np.where(valid, acc, -1.0)))
    return float(ss[i]) if i < n else math.inf


def _pixel_learners() -> dict[str, Any]:
    from sklearn.ensemble import HistGradientBoostingClassifier  # noqa: PLC0415
    from sklearn.linear_model import LogisticRegression  # noqa: PLC0415
    from sklearn.pipeline import make_pipeline  # noqa: PLC0415
    from sklearn.preprocessing import StandardScaler  # noqa: PLC0415

    return {
        "logistic regression": lambda: make_pipeline(StandardScaler(), LogisticRegression(max_iter=5000, class_weight="balanced")),
        "gradient boosting (depth 3)": lambda: HistGradientBoostingClassifier(
            max_depth=3, max_iter=200, learning_rate=0.1, early_stopping=False, random_state=PROBE_SEED
        ),
    }


def _score_part(y: Any, s: Any, cut: float) -> dict[str, Any]:
    import numpy as np  # noqa: PLC0415

    y, s = np.asarray(y), np.asarray(s)
    pred = s >= cut
    tpr = float(pred[y == 1].mean()) if (y == 1).any() else None
    tnr = float((~pred[y == 0]).mean()) if (y == 0).any() else None
    return {
        "images": int(len(y)),
        "positive": int((y == 1).sum()),
        "majorityRate": round(float(max((y == 1).mean(), (y == 0).mean())), 4),
        "auroc": _auroc(y, s),
        "accuracy": round(float((pred == (y == 1)).mean()), 4),
        "balancedAccuracy": round((tpr + tnr) / 2, 4) if tpr is not None and tnr is not None else None,
    }


def fit_pixel_family(Xt: Any, yt: Any, gt: Any, Xh: Any, yh: Any, views_h: Any) -> dict[str, Any]:
    """Both learners on one feature set: grouped CV on the training rows (by split.csv cluster), refit, score the hold-out once.

    The accuracy cut is the best accuracy on the out-of-fold training scores; the hold-out chooses nothing. The family's
    hold-out AUROC is the better learner's, which can only raise the bar. holdoutSubsets gives the same fitted model's
    scores on the AP and PA hold-out images.
    """
    import numpy as np  # noqa: PLC0415
    from sklearn.model_selection import StratifiedGroupKFold  # noqa: PLC0415

    folds = list(StratifiedGroupKFold(n_splits=PROBE_FOLDS, shuffle=True, random_state=PROBE_SEED).split(Xt, yt, gt))
    learners: dict[str, Any] = {}
    for name, make in _pixel_learners().items():
        oof = np.zeros(len(yt))
        for tr_idx, va_idx in folds:
            oof[va_idx] = make().fit(Xt[tr_idx], yt[tr_idx]).predict_proba(Xt[va_idx])[:, 1]
        model = make().fit(Xt, yt)
        hold = model.predict_proba(Xh)[:, 1]
        cut = best_accuracy_cut(yt, oof)
        subsets = {v: _score_part(yh[views_h == v], hold[views_h == v], cut) for v in VIEWS if (views_h == v).any()}
        learners[name] = {"trainCvAuroc": _auroc(yt, oof), "holdout": _score_part(yh, hold, cut), "holdoutSubsets": subsets}
    best = max(learners, key=lambda k: (learners[k]["holdout"]["auroc"] or 0.0, k == "logistic regression"))
    return {"learner": best, "holdout": learners[best]["holdout"], "holdoutSubsets": learners[best]["holdoutSubsets"], "learners": learners}


def _image_features(path: Path) -> dict[str, float]:
    import numpy as np  # noqa: PLC0415
    from PIL import Image  # noqa: PLC0415

    with Image.open(path) as im:
        im.load()
        if im.mode != "L":
            raise MetadataError(f"{path}: saved image mode {im.mode}, expected L")
        return pixel_features(np.asarray(im))


def pixel_probe(root: str | Path | None = None, workers: int = 8) -> dict[str, Any]:
    """Can label-free pixel statistics outside the disease predict the label? Writes checks/pixel-probe.json.

    Features (pixel_features) come from the saved PNG only. Each family is fitted on the
    training rows of split.csv and scored on the hold-out: pooled (alone and with the
    view), and fitted within each view (AP, PA), since the view alone is a strong
    confound. Nothing here knows about opacity, but the histogram family includes the
    lungs, so it measures part of the opacity itself; the border family does not.
    """
    from concurrent.futures import ThreadPoolExecutor  # noqa: PLC0415

    import numpy as np  # noqa: PLC0415

    t0 = time.time()
    binding = _binding(root)
    rows = {r["path"]: r for r in read_manifest(manifest_csv_path(SLUG, root))}
    split = sorted((s for s in read_split(SLUG, root) if s.split in ("train", "holdout")), key=lambda s: s.path)
    if {s.path for s in split} != set(rows):
        raise MetadataError("split.csv and manifest.csv list different images; run split_grouped.py again")
    base = slug_data_dir(SLUG, root)
    with ThreadPoolExecutor(max_workers=max(1, workers)) as pool:
        feats = list(pool.map(lambda s: _image_features(base / s.path), split, chunksize=64))
    seconds_features = round(time.time() - t0, 1)
    view = np.array([rows[s.path]["extra"].get("view") for s in split])
    y = np.array([s.label for s in split])
    cluster = np.array([s.cluster for s in split])
    is_tr = np.array([s.split == "train" for s in split])
    is_ho = ~is_tr

    def X(names: tuple[str, ...], with_view: bool = False) -> Any:
        m = np.array([[f[n] for n in names] for f in feats], dtype=np.float64)
        return np.column_stack([m, (view == "AP").astype(np.float64)]) if with_view else m

    result: dict[str, Any] = {
        "slug": SLUG,
        **binding,
        "trainImages": int(is_tr.sum()),
        "holdoutImages": int(is_ho.sum()),
        "method": (
            f"Label-free statistics of each saved 384 x 384 PNG: border = mean grey of the outer {BAND}-pixel bands (top, bottom, "
            f"left, right) and the four {CORNER} x {CORNER} corners, which lie outside the lungs; histogram = grey mean, standard "
            f"deviation, percentiles 1 to 99, black (<= {DARK}) and white (>= {WHITE}) shares and the number of grey levels of "
            "the whole image, lungs included. Two learners per family: standardised logistic regression (balanced weights) and "
            f"gradient boosting (depth 3, 200 rounds, no early stopping, seed {PROBE_SEED}). {PROBE_FOLDS}-fold StratifiedGroupKFold "
            "over the split.csv clusters of the training rows gives out-of-fold scores, which choose the accuracy cut; each "
            "learner is refitted on all training rows and scores the hold-out once; the family's number is the better learner's "
            "hold-out AUROC (it can only raise the bar). 'pooled' fits all training rows; '+view' adds the view (AP = 1) as a "
            "feature; 'withinView' fits and scores AP and PA separately; holdoutSubsets are a pooled model's scores on the AP "
            "and PA hold-out images."
        ),
        "featureSeconds": seconds_features,
    }
    pooled: dict[str, Any] = {}
    for name, cols, what in PIXEL_FAMILIES:
        for with_view in (False, True):
            key = f"{name}+view" if with_view else name
            Xa = X(cols, with_view)
            pooled[key] = {"what": what + ("; plus the view" if with_view else ""), "features": list(cols) + (["view_ap"] if with_view else []),
                           **fit_pixel_family(Xa[is_tr], y[is_tr], cluster[is_tr], Xa[is_ho], y[is_ho], view[is_ho])}
    Xv = (view == "AP").astype(np.float64)[:, None]
    pooled["viewOnly"] = {"what": "the view alone (AP = 1), the floor", "features": ["view_ap"],
                          **fit_pixel_family(Xv[is_tr], y[is_tr], cluster[is_tr], Xv[is_ho], y[is_ho], view[is_ho])}
    result["pooled"] = pooled
    within: dict[str, Any] = {}
    for v in VIEWS:
        tr_v, ho_v = is_tr & (view == v), is_ho & (view == v)
        fams: dict[str, Any] = {"trainImages": int(tr_v.sum()), "holdoutImages": int(ho_v.sum())}
        for name, cols, what in PIXEL_FAMILIES:
            Xa = X(cols)
            fams[name] = {"what": what, **fit_pixel_family(Xa[tr_v], y[tr_v], cluster[tr_v], Xa[ho_v], y[ho_v], view[ho_v])}
            fams[name].pop("holdoutSubsets", None)
        Xb = X(BORDER_FEATURES)
        fams["singleBorderFeatureHoldoutAuroc"] = {n: _auroc(y[ho_v], Xb[ho_v, k]) for k, n in enumerate(BORDER_FEATURES)}
        within[v] = fams
    result["withinView"] = within
    bright: Counter = Counter()
    totals: Counter = Counter()
    for f, lab, v in zip(feats, y.tolist(), view.tolist()):
        totals[f"{lab}|{v}"] += 1
        if max(f["bandLeft"], f["bandRight"]) >= BRIGHT_BAND:
            bright[f"{lab}|{v}"] += 1
    result["brightSideBand"] = {
        "rule": f"the brighter of the left and right {BAND}-pixel bands has a mean grey of {BRIGHT_BAND} or more (a white frame or burned-in edge)",
        "shareByLabelAndView": {k: round(bright[k] / totals[k], 4) for k in sorted(totals)},
        "imagesByLabelAndView": {k: totals[k] for k in sorted(totals)},
    }
    result["holdoutComposition"] = dict(sorted(Counter(f"{lab}|{v}" for lab, v, h in zip(y.tolist(), view.tolist(), is_ho.tolist()) if h).items()))

    def auc(node: dict[str, Any]) -> Any:
        return node["holdout"]["auroc"]

    b, bv, h, hv, a, av, vo = (auc(pooled[k]) for k in ("border", "border+view", "histogram", "histogram+view", "borderAndHistogram", "borderAndHistogram+view", "viewOnly"))
    result["answer"] = (
        f"On the hold-out ({int(is_ho.sum())} images), the view alone gives AUROC {vo}. Border bands and corners, which lie outside "
        f"the lungs, give {b} alone and {bv} with the view; within one view they give {auc(within['AP']['border'])} (AP) and "
        f"{auc(within['PA']['border'])} (PA). The whole-image histogram, which includes the lungs and so part of the opacity, "
        f"gives {h} ({hv} with the view; {auc(within['AP']['histogram'])} AP, {auc(within['PA']['histogram'])} PA); border and "
        f"histogram together {a} ({av} with the view; {auc(within['AP']['borderAndHistogram'])} AP, "
        f"{auc(within['PA']['borderAndHistogram'])} PA). A model's hold-out AUROC must be judged against these numbers, pooled "
        "and per view, not against the view-only rate."
    )
    result["seconds"] = round(time.time() - t0, 1)
    result["written"] = str(_write_check("pixel-probe.json", result, root))
    return result


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Ingest the RSNA Pneumonia Challenge 2018 into the pneumonia data folder")
    ap.add_argument("--resume", action="store_true", help="continue an earlier run's manifest")
    ap.add_argument("--data-root", default=None, help="default: IMAGING_DATA_ROOT or C:\\SoftWellnessData")
    ap.add_argument("--probe", action="store_true", help="no ingest: metadata-only probe on the split (checks/metadata-probe.json)")
    ap.add_argument("--pixel-probe", action="store_true", help="no ingest: label-free pixel probe on the split (checks/pixel-probe.json)")
    ap.add_argument("--workers", type=int, default=8, help="threads that read the saved images for --pixel-probe")
    ap.add_argument("--audit", action="store_true",
                    help="no ingest: download the metadata files again, re-derive labels and drops, check manifest.csv (checks/metadata-audit.json, checks/drops.csv)")
    args = ap.parse_args(argv)
    if args.audit:
        r = audit(args.data_root)
        print(json.dumps({k: r[k] for k in ("checkedAt", "files", "manifestComparison", "drops", "verdict", "answer", "written")}, indent=1))
        return 0 if r["verdict"] == "ok" else 1
    if args.probe or args.pixel_probe:
        if args.probe:
            print(json.dumps(probe(args.data_root), indent=1))
        if args.pixel_probe:
            r = pixel_probe(args.data_root, workers=args.workers)
            print(json.dumps({k: r[k] for k in ("checkedAt", "trainImages", "holdoutImages", "featureSeconds", "seconds", "answer", "written")}, indent=1))
        return 0
    return ingest(args)


if __name__ == "__main__":
    sys.exit(main())

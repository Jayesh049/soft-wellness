#!/usr/bin/env python3
"""Ingest BUS-BRA (Zenodo 10.5281/zenodo.8231412) into <root>/imaging/breast-cancer/.

Task: biopsy-proven malignant (1) vs benign (0) breast lesion on an ultrasound image.

What this script reads, and why:
  * https://zenodo.org/api/records/8231412: the record JSON, to confirm that the file
    name, size and md5 still match ml/datasets/breast-cancer.json before anything is
    downloaded.
  * BUSBRA.zip (133,917,740 bytes), downloaded whole into <root>/_tmp/breast-cancer/
    with its size and the published md5 checked. The 1,875 images are about 99% of
    the archive, so Range reads would save nothing, and only a whole download can be
    checked against the md5. The copy is deleted as soon as the images are processed.

Labels and groups come from the dataset's own BUSBRA/bus_data.csv (columns ID, Case,
Histology, Pathology, BIRADS, Device, Width, Height, Side, BBOX):
  * label: Pathology "malignant" -> 1, "benign" -> 0. Anything else stops the ingest.
    BI-RADS is ignored as a label (it is the radiologist's assessment, not the biopsy);
    it is kept in extra.birads for reporting only.
  * group: the Case column (1,064 values), as "bus-case-NNNN". The 4-digit number in
    each image ID must equal its Case, the ID suffix (l, r, s) must match Side (left,
    right, single), and every Case must carry one Pathology; any contradiction stops
    the ingest (MetadataError) rather than being worked around. Case is the dataset's
    case key, not a proven patient key: one frame can be filed under two Cases (a
    re-crop with calipers added). check_same_frame.py finds those, and
    split.mergeGroups in ml/datasets/breast-cancer.json joins them at split time
    (three pairs on 2026-10-07: 0044+0065, 0056+0091, 0341+0356).
  * the 1,875 segmentation masks under BUSBRA/Masks/ are not processed; they are
    counted as dropped.
  * the authors' 5-fold and 10-fold files are read only to check that they are
    Case-disjoint and to record each image's fold in extra; the split is made by
    split_grouped.py.

    python ml/scripts/ingest/breast-cancer.py            # fresh ingest
    python ml/scripts/ingest/breast-cancer.py --resume   # continue after an error
    python ml/scripts/check_same_frame.py --slug breast-cancer   # Cases that hold one frame
    python ml/scripts/split_grouped.py --slug breast-cancer
    python ml/scripts/check_same_frame.py --slug breast-cancer   # again: verdict ok on the new split
    python ml/scripts/check_duplicate_leakage.py --layout split --slug breast-cancer
    python ml/scripts/check_shortcut_leakage.py --layout split --slug breast-cancer
"""
from __future__ import annotations

import argparse
import csv
import io
import re
import sys
import time
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from fetch_remote import LocalZip, free_bytes  # noqa: E402
from imaging_ingest import Ingest  # noqa: E402

SLUG = "breast-cancer"
LOG_LABEL = "ingest:breast-cancer"
SOURCE_ID = "bus-bra"
ZIP_NAME = "BUSBRA.zip"
ROOT_DIR = "BUSBRA/"
IMAGES_DIR = "BUSBRA/Images/"
MASKS_DIR = "BUSBRA/Masks/"
DATA_CSV = "BUSBRA/bus_data.csv"
FOLD_CSVS = {"authorsFold5": "BUSBRA/5-fold-cv.csv", "authorsFold10": "BUSBRA/10-fold-cv.csv"}

LABELS = {"malignant": 1, "benign": 0}
SIDES = {"l": "left", "r": "right", "s": "single"}
ID_RE = re.compile(r"bus_(\d{4})-([lrs])")
IMAGE_RE = re.compile(r"BUSBRA/Images/(bus_\d{4}-[lrs])\.png")
MASK_RE = re.compile(r"BUSBRA/Masks/mask_\d{4}-[lrs]\.png")
REQUIRED_COLUMNS = ("ID", "Case", "Histology", "Pathology", "BIRADS", "Device", "Width", "Height", "Side")


class MetadataError(RuntimeError):
    """The dataset's own metadata contradicts what the plan and the config expect: stop, do not work around it."""


def group_of(case: str | int) -> str:
    return f"bus-case-{int(case):04d}"


def parse_bus_data(text: str) -> dict[str, dict[str, Any]]:
    """bus_data.csv -> {image ID: {"label", "group", "extra"}}.

    Raises MetadataError on a missing column, an unknown Pathology, an ID that does not
    match its Case or Side, an empty Histology, a repeated ID, or a Case with more than
    one Pathology.
    """
    reader = csv.DictReader(io.StringIO(text.lstrip("\ufeff")))
    missing = [c for c in REQUIRED_COLUMNS if c not in (reader.fieldnames or [])]
    if missing:
        raise MetadataError(f"bus_data.csv lacks the columns {missing}; found {reader.fieldnames}")
    out: dict[str, dict[str, Any]] = {}
    labels_by_group: dict[str, set[int]] = defaultdict(set)
    for n, r in enumerate(reader, start=2):
        image_id = (r["ID"] or "").strip()
        m = ID_RE.fullmatch(image_id)
        if not m:
            raise MetadataError(f"bus_data.csv:{n}: ID {image_id!r} is not bus_NNNN-l|r|s")
        case = (r["Case"] or "").strip()
        if not case.isdigit() or int(case) != int(m.group(1)):
            raise MetadataError(f"bus_data.csv:{n}: ID {image_id} does not match Case {case!r}")
        side = (r["Side"] or "").strip().lower()
        if SIDES[m.group(2)] != side:
            raise MetadataError(f"bus_data.csv:{n}: ID {image_id} has the suffix {m.group(2)} but Side {side!r}")
        pathology = (r["Pathology"] or "").strip().lower()
        if pathology not in LABELS:
            raise MetadataError(f"bus_data.csv:{n}: Pathology {r['Pathology']!r} is neither benign nor malignant")
        histology = (r["Histology"] or "").strip()
        if not histology:
            raise MetadataError(f"bus_data.csv:{n}: {image_id} has no Histology, so its label is not biopsy-backed")
        if image_id in out:
            raise MetadataError(f"bus_data.csv:{n}: ID {image_id} appears twice")
        group = group_of(case)
        label = LABELS[pathology]
        labels_by_group[group].add(label)
        out[image_id] = {
            "label": label,
            "group": group,
            "extra": {
                "case": int(case),
                "side": side,
                "device": (r["Device"] or "").strip(),
                "histology": histology,
                "birads": (r["BIRADS"] or "").strip(),
                "csvWidth": int(r["Width"]),
                "csvHeight": int(r["Height"]),
            },
        }
    mixed = sorted(g for g, ls in labels_by_group.items() if len(ls) > 1)
    if mixed:
        raise MetadataError(f"{len(mixed)} Case(s) carry both benign and malignant images, e.g. {mixed[:5]}")
    return out


def parse_folds(text: str, meta: dict[str, dict[str, Any]], *, name: str) -> dict[str, int]:
    """An authors' k-fold file -> {image ID: fold}. Raises MetadataError unless it is Case-disjoint and agrees on Pathology."""
    reader = csv.DictReader(io.StringIO(text.lstrip("\ufeff")))
    if not {"ID", "Pathology", "kFold"} <= set(reader.fieldnames or []):
        raise MetadataError(f"{name} lacks ID, Pathology or kFold; found {reader.fieldnames}")
    folds: dict[str, int] = {}
    folds_of_group: dict[str, set[int]] = defaultdict(set)
    for n, r in enumerate(reader, start=2):
        image_id = r["ID"].strip()
        if image_id not in meta:
            raise MetadataError(f"{name}:{n}: {image_id} is not in bus_data.csv")
        if LABELS.get(r["Pathology"].strip().lower()) != meta[image_id]["label"]:
            raise MetadataError(f"{name}:{n}: {image_id} has Pathology {r['Pathology']!r}, unlike bus_data.csv")
        folds[image_id] = int(r["kFold"])
        folds_of_group[meta[image_id]["group"]].add(folds[image_id])
    straddle = sorted(g for g, f in folds_of_group.items() if len(f) > 1)
    if straddle:
        raise MetadataError(f"{name} puts {len(straddle)} Case(s) in more than one fold, e.g. {straddle[:5]}")
    if set(folds) != set(meta):
        raise MetadataError(f"{name} covers {len(folds)} images, bus_data.csv {len(meta)}")
    return folds


def classify_members(names: list[str]) -> tuple[dict[str, str], list[str], list[str]]:
    """(image ID -> member name, mask members, other members) of the archive listing; directories are skipped."""
    images: dict[str, str] = {}
    masks: list[str] = []
    other: list[str] = []
    for name in names:
        if name.endswith("/"):
            continue
        m = IMAGE_RE.fullmatch(name)
        if m:
            images[m.group(1)] = name
        elif MASK_RE.fullmatch(name):
            masks.append(name)
        else:
            other.append(name)
    return images, masks, other


def summarise(meta: dict[str, dict[str, Any]]) -> dict[str, Any]:
    """Counts by label of images, Cases, devices and sides, from the metadata alone."""
    by_label: dict[int, set[str]] = defaultdict(set)
    for rec in meta.values():
        by_label[rec["label"]].add(rec["group"])
    return {
        "images": {str(y): sum(1 for r in meta.values() if r["label"] == y) for y in (0, 1)},
        "cases": {str(y): len(by_label[y]) for y in (0, 1)},
        "imagesByDevice": {
            f"{d}|{y}": n for (d, y), n in sorted(Counter((r["extra"]["device"], r["label"]) for r in meta.values()).items())
        },
        "imagesBySide": {f"{s}|{y}": n for (s, y), n in sorted(Counter((r["extra"]["side"], r["label"]) for r in meta.values()).items())},
    }


def check_expected(summary: dict[str, Any], expected: dict[str, Any]) -> None:
    """Stop when the archive no longer holds the images and patients counted on 2026-10-07."""
    got = {
        "images": summary["images"]["0"] + summary["images"]["1"],
        "patients": summary["cases"]["0"] + summary["cases"]["1"],
        "benignPatients": summary["cases"]["0"],
        "malignantPatients": summary["cases"]["1"],
    }
    wrong = {k: (got[k], expected[k]) for k in got if k in expected and got[k] != expected[k]}
    if wrong:
        raise MetadataError(f"counts differ from ml/datasets/{SLUG}.json expected (got, expected): {wrong}")


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Ingest BUS-BRA into the breast-cancer data folder")
    ap.add_argument("--resume", action="store_true", help="continue an earlier run's manifest")
    ap.add_argument("--data-root", default=None, help="default: IMAGING_DATA_ROOT or C:\\SoftWellnessData")
    args = ap.parse_args(argv)
    t0 = time.time()

    with Ingest(SLUG, log_label=LOG_LABEL, resume=args.resume, root=args.data_root) as job:
        src = job.source(SOURCE_ID)
        zfile = next(f for f in src["files"] if f["name"] == ZIP_NAME)

        # 1. The record must still publish the file this config describes.
        r = job.session.get(src["fileListUrl"], timeout=60)
        r.raise_for_status()
        record = r.json()
        job.log.download(src["fileListUrl"], len(r.content), "Zenodo record JSON: file name, size and md5", f"HTTP {r.status_code}")
        published = {f["key"]: f for f in record.get("files", [])}
        if ZIP_NAME not in published:
            raise MetadataError(f"the Zenodo record no longer lists {ZIP_NAME}: {sorted(published)}")
        pub = published[ZIP_NAME]
        if int(pub["size"]) != int(zfile["bytes"]) or pub.get("checksum") != f"md5:{zfile['md5']}":
            raise MetadataError(f"{ZIP_NAME} changed on Zenodo: {pub.get('size')} bytes, {pub.get('checksum')}; config says {zfile['bytes']}, md5:{zfile['md5']}")
        job.note(f"Zenodo record {record.get('id')} version {record.get('metadata', {}).get('version')}, licence {record.get('metadata', {}).get('license')}")

        # 2. The archive, whole, size and md5 checked.
        path = job.download(
            zfile["url"],
            ZIP_NAME,
            why="BUS-BRA images and metadata (whole archive: the images are about 99% of it, and the md5 can only be checked on the whole file)",
            expected_size=int(zfile["bytes"]),
            checksum=("md5", zfile["md5"]),
        )
        z = LocalZip(path, owned=True, log=job.log)
        try:
            images, masks, other = classify_members(z.namelist())
            meta = parse_bus_data(z.read(DATA_CSV).decode("utf-8"))
            folds = {key: parse_folds(z.read(name).decode("utf-8"), meta, name=name) for key, name in FOLD_CSVS.items()}
            if set(images) != set(meta):
                raise MetadataError(
                    f"images and bus_data.csv disagree: {len(set(images) - set(meta))} images without a row, "
                    f"{len(set(meta) - set(images))} rows without an image"
                )
            summary = summarise(meta)
            check_expected(summary, job.config.get("expected") or {})
            job.drop("segmentation mask file (BUSBRA/Masks/), not processed", n=len(masks), example=masks[0] if masks else None)
            job.note(f"archive members not processed as images (metadata): {sorted(other)}")

            size_mismatch = 0
            for image_id in sorted(images):
                rel = f"{image_id}.png"
                if job.has(rel):
                    continue
                rec = meta[image_id]
                extra = {**rec["extra"], **{k: v[image_id] for k, v in folds.items()}}
                row = job.add_file(
                    rel,
                    z.read(images[image_id]),
                    name=images[image_id],
                    source_member=f"{ZIP_NAME}:{images[image_id]}",
                    group=rec["group"],
                    label=rec["label"],
                    extra=extra,
                    source=SOURCE_ID,
                )
                if row and (row["extra"]["source_width"], row["extra"]["source_height"]) != (extra["csvWidth"], extra["csvHeight"]):
                    size_mismatch += 1
        finally:
            z.close()  # deletes the downloaded archive (owned copy)
        job.discard(path)
        job.note(f"images whose pixel size differs from the CSV Width/Height: {size_mismatch}")

        out = job.finish(
            verified={
                "labels": (
                    "bus_data.csv column Pathology: exactly 'benign' (1,268 images, 722 Cases) and 'malignant' (607 images, "
                    "342 Cases); every row has a Histology; Pathology is constant within each Case; BIRADS ignored. Zenodo "
                    "describes the cases as biopsy-proven."
                ),
                "group": (
                    "bus_data.csv column Case: 1,064 values, the patient count the Zenodo record states; the ID number "
                    "equals Case on every row; l/r images of a Case share it; the authors' 5- and 10-fold files are "
                    "Case-disjoint (checked, not used). Case is the dataset's case key, not a proven patient key: one "
                    "frame filed under two Cases is found by check_same_frame.py and joined by split.mergeGroups."
                ),
            },
            extra={"metadataSummary": summary, "sizeMismatchWithCsv": size_mismatch},
        )
    print(f"source.json: {out}")
    print(f"kept: {dict(job.kept)} dropped: {dict(job.dropped)}")
    print(f"summary: {summary}")
    print(f"size mismatches with the CSV: {size_mismatch}")
    print(f"free bytes after: {free_bytes():,}; elapsed {time.time() - t0:.1f} s")
    return 0


if __name__ == "__main__":
    sys.exit(main())

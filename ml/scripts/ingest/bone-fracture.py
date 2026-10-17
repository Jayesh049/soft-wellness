#!/usr/bin/env python3
"""Ingest GRAZPEDWRI-DX (figshare 14825193), images_part1.zip only, into <root>/imaging/bone-fracture/.

Task: a fracture is visible (1) or not (0) on a paediatric wrist radiograph.

What this script reads, and why:
  * https://api.figshare.com/v2/articles/14825193: the article JSON, to confirm that
    every file id, size and computed_md5 in ml/datasets/bone-fracture.json still holds
    before anything else is fetched.
  * dataset.csv (1,850,724 bytes), downloaded whole into <root>/_tmp/bone-fracture/
    with its md5 checked: one row per image (filestem, patient_id, study_number,
    projection, initial_exam, ao_classification, cast, diagnosis_uncertain, osteopenia,
    fracture_visible, metal, ...). Deleted once parsed.
  * folder_structure.zip (26 MB), read with HTTP Range requests: yolov5/meta.yaml (the
    class names) and the 20,327 yolov5/labels/<filestem>.txt files (about 10.9 MB).
    The other label formats (pascalvoc, supervisely) and the notebooks are not read.
  * images_part1.zip (4,046,496,654 bytes), read with HTTP Range requests: the central
    directory, then only the members that survive cleaning; adjacent kept members share
    one request, and a dropped member is never fetched. Nothing of the archive is
    stored; every member is checked against its CRC-32 and size.

Labels (verified against the data on 2026-10-08, see the config's labels.verifiedNote):
  * 1 when the image's yolov5 label file holds at least one class-3 "fracture" box,
    0 when it holds none. The set of images with a fracture box must equal the rows
    with dataset.csv fracture_visible = 1; any disagreement stops the ingest.
  * ao_classification is a study-level code (it differs between the views of one study
    in 116 of 10,699 studies), so a negative can carry a code: no fracture box on this
    view, while another view of the study usually has one (110 of the 120 kept such
    negatives of part 1). It stays 0: the label is "a fracture box is drawn on this
    image", and extra.aoClassification keeps the code so Phase 4c can report that subset.
  * Dropped, first matching reason: diagnosis_uncertain = 1, then cast = 1, then metal
    (dataset.csv metal = 1 or a class-4 "metal" box) on the image itself; then the same
    three flags on another view of the same wrist in the same study (patient, study
    number, laterality). The flags cover every view of almost every flagged wrist study,
    and where one view lacks the flag it can still show the cast (seen on 5 of the 7 such
    kept views of part 1 on 2026-10-08), so the wrist study is the unit of the rule.

Group: the 4-digit patient number at the start of the file name (graz-NNNN). It must
equal dataset.csv patient_id, and the study number, laterality, projection and sex in
the file name must equal their columns; any contradiction stops the ingest.

Window: one fixed window, 0..65535 -> 0..255, for every image (ml/datasets/
bone-fracture.json processing.window). The ingest counts images whose stored values do
not span 0..65535 (source.json valueRange).

Kept for offline review, next to source.json (metadata only, no images):
  * source-metadata/dataset.csv: the md5-checked dataset.csv, byte for byte.
  * decisions.csv: one row per images_part1.zip member with its dataset.csv flags, its
    fracture and metal box counts, the flags of its wrist study, and the decision.
  * --check-offline re-derives every decision from source-metadata/dataset.csv alone and
    compares it with decisions.csv, manifest.csv and split.csv (checks/labels-offline.json).
A resumed run takes manifest rows that its cleaning now drops out of manifest.csv and
moves their processed files to dropped/ (nothing is deleted).

    python ml/scripts/ingest/bone-fracture.py                  # fresh ingest
    python ml/scripts/ingest/bone-fracture.py --resume         # continue after an error, or apply a changed rule
    python ml/scripts/split_grouped.py --slug bone-fracture
    python ml/scripts/check_duplicate_leakage.py --layout split --slug bone-fracture
    python ml/scripts/check_shortcut_leakage.py --layout split --slug bone-fracture
    python ml/scripts/ingest/bone-fracture.py --probe          # metadata-only probe -> checks/metadata-probe.json
    python ml/scripts/ingest/bone-fracture.py --check-offline  # labels and drops from the kept dataset.csv -> checks/labels-offline.json
"""
from __future__ import annotations

import argparse
import csv
import hashlib
import io
import json
import re
import sys
import time
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from fetch_remote import free_bytes  # noqa: E402
from imaging_common import checks_dir, load_dataset_config, manifest_csv_path, read_split, slug_data_dir, split_csv_path  # noqa: E402
from imaging_ingest import Ingest  # noqa: E402
from imaging_process import ManifestWriter, MaskImage, UnsupportedImage, load_pixels, read_manifest  # noqa: E402

SLUG = "bone-fracture"
LOG_LABEL = "ingest:bone-fracture"
SOURCE_ID = "grazpedwri-dx"
CSV_NAME = "dataset.csv"
LABELS_ZIP = "folder_structure.zip"
IMAGES_ZIP = "images_part1.zip"
NOT_READ_ZIPS = ("images_part2.zip", "images_part3.zip", "images_part4.zip")
YOLO_META = "yolov5/meta.yaml"
YOLO_DIR = "yolov5/labels/"
FRACTURE_CLASS = "fracture"
METAL_CLASS = "metal"
FULL_RANGE = (0.0, 65535.0)
SEED = 20261007

STEM_RE = re.compile(r"(\d{4})_(\d+)_(\d{2})_WRI-([LR])([123])_([MFO])(\d{3})")
REQUIRED_COLUMNS = (
    "filestem", "patient_id", "study_number", "timehash", "gender", "age", "laterality", "projection", "initial_exam",
    "ao_classification", "cast", "diagnosis_uncertain", "osteopenia", "fracture_visible", "metal", "pixel_spacing",
    "device_manufacturer",
)
FLAG_COLUMNS = ("initial_exam", "cast", "diagnosis_uncertain", "osteopenia", "fracture_visible", "metal")
PROJECTIONS = {"1": "ap", "2": "lateral", "3": "oblique"}  # supervisely tags projection_ap / _lat / _oblique, checked 2026-10-08
DROP_FLAGS = ("diagnosis_uncertain", "cast", "metal")  # the order of the drop reasons
DROP_UNCERTAIN = "diagnosis_uncertain (dataset.csv diagnosis_uncertain = 1)"
DROP_CAST = "cast (dataset.csv cast = 1: a shortcut, 95.9% of cast images show a fracture)"
DROP_METAL = "metal (dataset.csv metal = 1 or a yolov5 'metal' box: implants)"
DROP_OWN = {"diagnosis_uncertain": DROP_UNCERTAIN, "cast": DROP_CAST, "metal": DROP_METAL}
DROP_WRIST = {
    "diagnosis_uncertain": "diagnosis_uncertain on another view of the same wrist in the same study",
    "cast": "cast on another view of the same wrist in the same study (such views can show the cast)",
    "metal": "metal on another view of the same wrist in the same study",
}
UNREADABLE = "unreadable, flat or mask image"
# decisions.csv reason_code for every drop reason, so an offline check can compare without the long texts.
REASON_CODES = {
    **{v: k for k, v in DROP_OWN.items()},
    **{v: f"wrist:{k}" for k, v in DROP_WRIST.items()},
    UNREADABLE: "unreadable",
}
DECISION_COLUMNS = (
    "member", "stem", "group", "study", "laterality", "projection", "initial_exam", "ao_classification", "fracture_visible",
    "fracture_boxes", "metal_boxes", "diagnosis_uncertain", "cast", "metal", "wrist_study_flags", "decision", "reason_code",
    "reason", "path",
)
METADATA_DIR = "source-metadata"
DECISIONS_CSV = "decisions.csv"


class MetadataError(RuntimeError):
    """The dataset's own metadata contradicts what the plan and the config expect: stop, do not work around it."""


# ── pure parsing (tested in ml/tests/test_ingest_bone_fracture.py) ──────────


def group_of(stem: str) -> str:
    """graz-NNNN from a file stem; the 4-digit patient prefix."""
    m = STEM_RE.fullmatch(stem)
    if not m:
        raise MetadataError(f"{stem!r} is not a GRAZPEDWRI-DX file stem (NNNN_<time>_NN_WRI-<L|R><1-3>_<M|F|O><age>)")
    return f"graz-{m.group(1)}"


def _flag(value: str, *, column: str, line: int) -> int:
    v = (value or "").strip()
    if v not in ("", "1"):
        raise MetadataError(f"dataset.csv:{line}: column {column} holds {value!r}; only '' and '1' are expected")
    return 1 if v == "1" else 0


def parse_dataset_csv(text: str) -> dict[str, dict[str, Any]]:
    """dataset.csv -> {filestem: record}.

    record: patient (4 digits), group, study, wrist (patient_study_laterality), flags
    (the six 0/1 columns), and extra (the per-image facts kept in manifest.csv). Raises MetadataError on a missing
    column, a repeated filestem, a stem that does not match the GRAZPEDWRI-DX pattern,
    a patient_id that is not the stem's prefix, a study number, laterality, projection
    or sex that differs from the stem, or a flag that is neither '' nor '1'.
    """
    reader = csv.DictReader(io.StringIO(text.lstrip("\ufeff")))
    missing = [c for c in REQUIRED_COLUMNS if c not in (reader.fieldnames or [])]
    if missing:
        raise MetadataError(f"dataset.csv lacks the columns {missing}; found {reader.fieldnames}")
    out: dict[str, dict[str, Any]] = {}
    for n, r in enumerate(reader, start=2):
        stem = (r["filestem"] or "").strip()
        m = STEM_RE.fullmatch(stem)
        if not m:
            raise MetadataError(f"dataset.csv:{n}: filestem {stem!r} does not match the GRAZPEDWRI-DX pattern")
        pid, _time, study, lat, proj, sex, _age = m.groups()
        if stem in out:
            raise MetadataError(f"dataset.csv:{n}: filestem {stem} appears twice")
        if not (r["patient_id"] or "").strip().isdigit() or int(r["patient_id"]) != int(pid):
            raise MetadataError(f"dataset.csv:{n}: patient_id {r['patient_id']!r} is not the file-name prefix {pid} of {stem}")
        if not (r["study_number"] or "").strip().isdigit() or int(r["study_number"]) != int(study):
            raise MetadataError(f"dataset.csv:{n}: study_number {r['study_number']!r} differs from the file name {stem}")
        if (r["laterality"] or "").strip() != lat or (r["projection"] or "").strip() != proj or (r["gender"] or "").strip() != sex:
            raise MetadataError(
                f"dataset.csv:{n}: laterality/projection/gender {r['laterality']!r}/{r['projection']!r}/{r['gender']!r} "
                f"differ from the file name {stem}"
            )
        flags = {c: _flag(r[c], column=c, line=n) for c in FLAG_COLUMNS}
        try:
            age = float(r["age"])
            spacing = float(r["pixel_spacing"]) if (r["pixel_spacing"] or "").strip() else None
        except ValueError as exc:
            raise MetadataError(f"dataset.csv:{n}: age {r['age']!r} or pixel_spacing {r['pixel_spacing']!r} is not a number") from exc
        out[stem] = {
            "patient": pid,
            "group": f"graz-{pid}",
            "study": f"{pid}_{study}",
            "wrist": f"{pid}_{study}_{lat}",
            "flags": flags,
            "extra": {
                "study": f"{pid}_{study}",
                "projection": PROJECTIONS[proj],
                "laterality": lat,
                "sex": sex,
                "age": age,
                "initialExam": flags["initial_exam"],
                "osteopenia": flags["osteopenia"],
                "aoClassification": (r["ao_classification"] or "").strip(),
                "device": (r["device_manufacturer"] or "").strip(),
                "pixelSpacing": spacing,
            },
        }
    return out


def parse_yolo_names(text: str) -> list[str]:
    """The class names of yolov5/meta.yaml ("names:" followed by "- name" lines), in order."""
    names: list[str] = []
    inside = False
    for line in text.splitlines():
        stripped = line.strip()
        if stripped.startswith("names:"):
            inside = True
            rest = stripped[len("names:") :].strip()
            if rest.startswith("["):  # inline list form
                return [x.strip().strip("'\"") for x in rest.strip("[]").split(",") if x.strip()]
            continue
        if inside:
            if stripped.startswith("- "):
                names.append(stripped[2:].strip().strip("'\""))
            elif stripped and not line.startswith((" ", "\t", "-")):
                break
    if not names:
        raise MetadataError("yolov5/meta.yaml lists no class names")
    return names


def class_ids(names: list[str]) -> tuple[int, int]:
    """(fracture id, metal id) from the yolov5 class names; stops if either is missing or repeated."""
    for cls in (FRACTURE_CLASS, METAL_CLASS):
        if names.count(cls) != 1:
            raise MetadataError(f"yolov5/meta.yaml must name '{cls}' exactly once; names are {names}")
    return names.index(FRACTURE_CLASS), names.index(METAL_CLASS)


def yolo_objects(text: str, *, name: str, n_classes: int) -> Counter:
    """Class id -> number of boxes in one yolov5 label file (class x y w h per line)."""
    counts: Counter = Counter()
    for i, line in enumerate(text.splitlines(), start=1):
        parts = line.split()
        if not parts:
            continue
        if len(parts) != 5 or not parts[0].isdigit() or int(parts[0]) >= n_classes:
            raise MetadataError(f"{name}:{i}: {line!r} is not 'class x y w h' with a class below {n_classes}")
        counts[int(parts[0])] += 1
    return counts


def own_flags(record: dict[str, Any], objects: Counter, *, metal_id: int) -> set[str]:
    """The drop flags of one image: diagnosis_uncertain, cast, metal (the CSV column or a yolov5 metal box)."""
    out = {c for c in ("diagnosis_uncertain", "cast") if record["flags"][c]}
    if record["flags"]["metal"] or objects.get(metal_id, 0) > 0:
        out.add("metal")
    return out


def wrist_flags(meta: dict[str, dict[str, Any]], objects: dict[str, Counter], *, metal_id: int) -> dict[str, set[str]]:
    """wrist study (patient_study_laterality) -> the drop flags found on any of its views."""
    out: dict[str, set[str]] = defaultdict(set)
    for s, r in meta.items():
        out[r["wrist"]] |= own_flags(r, objects.get(s, Counter()), metal_id=metal_id)
    return dict(out)


def decide(
    record: dict[str, Any], objects: Counter, *, fracture_id: int, metal_id: int, stem: str = "", wrist: set[str] | frozenset[str] = frozenset()
) -> tuple[int | None, str | None]:
    """(label, None) for a kept image, or (None, drop reason). Stops when the box and fracture_visible disagree.

    `wrist` holds the drop flags of every view of the image's wrist study (wrist_flags()):
    the image's own flags come first, then a flag found only on another view.
    """
    boxed = objects.get(fracture_id, 0) > 0
    if boxed != bool(record["flags"]["fracture_visible"]):
        raise MetadataError(
            f"{stem}: fracture boxes ({objects.get(fracture_id, 0)}) and dataset.csv fracture_visible "
            f"({record['flags']['fracture_visible']}) disagree"
        )
    own = own_flags(record, objects, metal_id=metal_id)
    for flag in DROP_FLAGS:
        if flag in own:
            return None, DROP_OWN[flag]
    for flag in DROP_FLAGS:
        if flag in wrist:
            return None, DROP_WRIST[flag]
    return (1 if boxed else 0), None


def label_all(
    meta: dict[str, dict[str, Any]], objects: dict[str, Counter], *, fracture_id: int, metal_id: int
) -> dict[str, tuple[int | None, str | None]]:
    """decide() for every row; a row without a label file (or a label file without a row) stops the ingest."""
    if set(meta) != set(objects):
        raise MetadataError(
            f"dataset.csv and the yolov5 label files disagree: {len(set(meta) - set(objects))} rows without a label file, "
            f"{len(set(objects) - set(meta))} label files without a row"
        )
    wf = wrist_flags(meta, objects, metal_id=metal_id)
    return {
        s: decide(meta[s], objects[s], fracture_id=fracture_id, metal_id=metal_id, stem=s, wrist=wf.get(meta[s]["wrist"], set()))
        for s in sorted(meta)
    }


def csv_decisions(meta: dict[str, dict[str, Any]]) -> dict[str, tuple[int | None, str]]:
    """The decisions from dataset.csv alone, for the offline check: (label or None, reason_code).

    label = fracture_visible; drops by the image's own diagnosis_uncertain, cast, metal
    columns, then by those of another view of its wrist study. It reads no yolov5 box,
    so it is a second derivation, not a copy of label_all(): on 2026-10-08 the fracture
    boxes were the same set as fracture_visible = 1 and every metal box sat on a row
    with metal = 1, so both must agree.
    """
    wr: dict[str, set[str]] = defaultdict(set)
    for r in meta.values():
        wr[r["wrist"]] |= {c for c in DROP_FLAGS if r["flags"][c]}
    out: dict[str, tuple[int | None, str]] = {}
    for s, r in meta.items():
        own = [c for c in DROP_FLAGS if r["flags"][c]]
        other = [c for c in DROP_FLAGS if c in wr[r["wrist"]]]
        out[s] = (None, own[0]) if own else (None, f"wrist:{other[0]}") if other else (r["flags"]["fracture_visible"], "")
    return out


def summarise(meta: dict[str, dict[str, Any]], objects: dict[str, Counter], decisions: dict[str, tuple[int | None, str | None]],
              *, fracture_id: int, metal_id: int, stems: set[str] | None = None) -> dict[str, Any]:
    """Counts over all rows and over `stems` (the images of the zip that is ingested)."""
    sel = stems if stems is not None else set(meta)
    kept = {s: decisions[s][0] for s in sel if decisions[s][0] is not None}
    flags = lambda col: sum(1 for s in meta if meta[s]["flags"][col])  # noqa: E731
    by_reason = Counter(decisions[s][1] for s in sel if decisions[s][1])
    patients_kept = {meta[s]["patient"] for s in kept}
    by_study: dict[str, list[str]] = defaultdict(list)
    by_wrist: dict[str, list[str]] = defaultdict(list)
    for s, r in meta.items():
        by_study[r["study"]].append(s)
        by_wrist[r["wrist"]].append(s)
    wrist_coverage = {}
    for flag in DROP_FLAGS:
        has = [w for w, ss in by_wrist.items() if any(flag in own_flags(meta[s], objects[s], metal_id=metal_id) for s in ss)]
        every = sum(1 for w in has if all(flag in own_flags(meta[s], objects[s], metal_id=metal_id) for s in by_wrist[w]))
        wrist_coverage[flag] = {"wristStudiesWithFlag": len(has), "everyViewFlagged": every, "someViewsUnflagged": len(has) - every}
    ao_negatives = [s for s, y in kept.items() if y == 0 and meta[s]["extra"]["aoClassification"]]
    return {
        "csvRows": len(meta),
        "patients": len({r["patient"] for r in meta.values()}),
        "fractureImages": sum(1 for s in meta if objects[s].get(fracture_id, 0) > 0),
        "noFractureImages": sum(1 for s in meta if objects[s].get(fracture_id, 0) == 0),
        "diagnosisUncertain": flags("diagnosis_uncertain"),
        "cast": flags("cast"),
        "metalCsv": flags("metal"),
        "metalBoxes": sum(1 for s in meta if objects[s].get(metal_id, 0) > 0),
        "selected": len(sel),
        "selectedPatients": len({meta[s]["patient"] for s in sel}),
        "kept": len(kept),
        "keptPositive": sum(1 for y in kept.values() if y == 1),
        "keptNegative": sum(1 for y in kept.values() if y == 0),
        "keptPatients": len(patients_kept),
        "droppedByFirstReason": dict(sorted(by_reason.items())),
        "droppedWristRule": sum(n for reason, n in by_reason.items() if reason in DROP_WRIST.values()),
        "droppedWristRuleByLabel": {
            str(y): sum(1 for s in sel if decisions[s][1] in DROP_WRIST.values() and meta[s]["flags"]["fracture_visible"] == y) for y in (0, 1)
        },
        "droppedByFirstReasonAllRows": dict(sorted(Counter(d[1] for d in decisions.values() if d[1]).items())),
        "wristStudyFlagCoverageAllRows": wrist_coverage,
        "aoCodeDiffersWithinStudy": sum(1 for ss in by_study.values() if len({meta[s]["extra"]["aoClassification"] for s in ss}) > 1),
        "studies": len(by_study),
        "keptAoNegativesWithBoxOnAnotherViewOfTheStudy": sum(
            1 for s in ao_negatives if any(objects[x].get(fracture_id, 0) > 0 for x in by_study[meta[s]["study"]] if x != s)
        ),
        "keptFollowUpByLabel":{str(y): sum(1 for s, yy in kept.items() if yy == y and not meta[s]["flags"]["initial_exam"]) for y in (0, 1)},
        "keptInitialByLabel": {str(y): sum(1 for s, yy in kept.items() if yy == y and meta[s]["flags"]["initial_exam"]) for y in (0, 1)},
        "keptNegativesWithAoCode": sum(1 for s, y in kept.items() if y == 0 and meta[s]["extra"]["aoClassification"]),
        "keptByDevice": {f"{d}|{y}": n for (d, y), n in sorted(Counter((meta[s]["extra"]["device"], y) for s, y in kept.items()).items())},
        "keptByProjection": {f"{p}|{y}": n for (p, y), n in sorted(Counter((meta[s]["extra"]["projection"], y) for s, y in kept.items()).items())},
        "keptOsteopeniaByLabel": {str(y): sum(1 for s, yy in kept.items() if yy == y and meta[s]["flags"]["osteopenia"]) for y in (0, 1)},
    }


EXPECTED_KEYS = {
    "csvRows": "csvRows", "patients": "patients", "fractureImages": "fractureImages", "noFractureImages": "noFractureImages",
    "diagnosisUncertain": "diagnosisUncertain", "cast": "cast", "metalCsv": "metalCsv", "metalBoxes": "metalBoxes",
    "selected": "part1Members", "selectedPatients": "part1Patients", "kept": "part1Kept", "keptPositive": "part1KeptPositive",
    "keptNegative": "part1KeptNegative", "keptPatients": "part1KeptPatients", "droppedWristRule": "part1DroppedWristRule",
}


def check_expected(summary: dict[str, Any], expected: dict[str, Any]) -> None:
    """Stop when the data no longer holds what was counted on 2026-10-08 (ml/datasets/bone-fracture.json expected)."""
    wrong = {k: (summary[k], expected[e]) for k, e in EXPECTED_KEYS.items() if e in expected and summary[k] != expected[e]}
    if wrong:
        raise MetadataError(f"counts differ from ml/datasets/{SLUG}.json expected (got, expected): {wrong}")


def verify_article(article: dict[str, Any], files: list[dict[str, Any]]) -> dict[str, Any]:
    """Every config file must still be on figshare with the same id, size and computed_md5."""
    published = {f["name"]: f for f in article.get("files", [])}
    for f in files:
        pub = published.get(f["name"])
        if not pub:
            raise MetadataError(f"figshare no longer lists {f['name']}: {sorted(published)}")
        got = (int(pub["id"]), int(pub["size"]), pub.get("computed_md5"))
        want = (int(f["figshareFileId"]), int(f["bytes"]), f["md5"])
        if got != want:
            raise MetadataError(f"{f['name']} changed on figshare: (id, bytes, md5) {got}, config {want}")
    lic = (article.get("license") or {}).get("name")
    if lic != "CC BY 4.0":
        raise MetadataError(f"figshare licence is {lic!r}, not CC BY 4.0")
    return {"version": article.get("version"), "modified": article.get("modified_date"), "licence": lic, "doi": article.get("doi")}


# ── provenance kept for offline review (tested) ───────────────────────────


def decision_rows(
    meta: dict[str, dict[str, Any]],
    objects: dict[str, Counter],
    decisions: dict[str, tuple[int | None, str | None]],
    members: dict[str, str],
    *,
    fracture_id: int,
    metal_id: int,
    in_manifest: set[str],
) -> list[dict[str, Any]]:
    """One decisions.csv row per zip member (members: stem -> member name), in stem order.

    A member decided as kept but missing from manifest.csv (in_manifest: rel paths) was
    unreadable, flat or a mask; it is written as a drop with reason_code 'unreadable'.
    """
    wf = wrist_flags(meta, objects, metal_id=metal_id)
    rows = []
    for stem in sorted(members):
        r, f = meta[stem], meta[stem]["flags"]
        label, reason = decisions[stem]
        path = f"images/{stem}.png"
        if label is not None and path not in in_manifest:
            label, reason = None, UNREADABLE
        rows.append({
            "member": members[stem],
            "stem": stem,
            "group": r["group"],
            "study": r["study"],
            "laterality": r["extra"]["laterality"],
            "projection": r["extra"]["projection"],
            "initial_exam": f["initial_exam"],
            "ao_classification": r["extra"]["aoClassification"],
            "fracture_visible": f["fracture_visible"],
            "fracture_boxes": objects[stem].get(fracture_id, 0),
            "metal_boxes": objects[stem].get(metal_id, 0),
            "diagnosis_uncertain": f["diagnosis_uncertain"],
            "cast": f["cast"],
            "metal": f["metal"],
            "wrist_study_flags": "+".join(c for c in DROP_FLAGS if c in wf.get(r["wrist"], set())),
            "decision": "drop" if label is None else str(label),
            "reason_code": REASON_CODES[reason] if reason else "",
            "reason": reason or "",
            "path": path if label is not None else "",
        })
    return rows


def write_rows(path: Path, columns: tuple[str, ...], rows: list[dict[str, Any]]) -> str:
    """Write a CSV atomically (LF line ends); returns its SHA-256."""
    buf = io.StringIO()
    w = csv.DictWriter(buf, fieldnames=list(columns), lineterminator="\n")
    w.writeheader()
    w.writerows(rows)
    data = buf.getvalue().encode("utf-8")
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_bytes(data)
    tmp.replace(path)
    return hashlib.sha256(data).hexdigest()


def prune_manifest_rows(manifest: Path, drops: dict[str, str], groups: dict[str, str]) -> list[dict[str, Any]]:
    """Take rows whose image stem is in `drops` (stem -> reason) out of manifest.csv; move their files to dropped/.

    For a resumed run whose cleaning rule changed. Every other line is kept byte for byte.
    A removed row's group must equal groups[stem] (the dataset.csv patient), else
    MetadataError with nothing changed. Returns {"path", "stem", "label", "reason", "movedTo"} per row.
    """
    if not drops or not manifest.exists():
        return []
    lines = manifest.read_text(encoding="utf-8").split("\n")
    kept, removed = [lines[0]], []
    for line in lines[1:]:
        if not line:
            kept.append(line)
            continue
        rec = next(csv.reader([line]))
        stem = Path(rec[0]).stem
        if stem not in drops:
            kept.append(line)
            continue
        if rec[2] != groups.get(stem):
            raise MetadataError(f"{manifest.name}: the row of {rec[0]} is in group {rec[2]}, but dataset.csv puts it in {groups.get(stem)}")
        removed.append({"path": rec[0], "stem": stem, "label": int(rec[3]), "reason": drops[stem]})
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


def offline_check(root: str | Path | None = None, *, csv_md5: str | None = None) -> dict[str, Any]:
    """Re-derive every decision from source-metadata/dataset.csv alone; compare decisions.csv, manifest.csv, split.csv.

    Writes checks/labels-offline.json. `problems` lists every disagreement (empty when all hold).
    """
    d = slug_data_dir(SLUG, root)
    raw = (d / METADATA_DIR / CSV_NAME).read_bytes()
    md5 = hashlib.md5(raw).hexdigest()  # noqa: S324 - figshare publishes md5
    problems: list[str] = []
    if csv_md5 and md5 != csv_md5:
        problems.append(f"{METADATA_DIR}/{CSV_NAME} md5 {md5} is not figshare's {csv_md5}")
    meta = parse_dataset_csv(raw.decode("utf-8-sig"))
    want = csv_decisions(meta)
    with (d / DECISIONS_CSV).open("r", encoding="utf-8", newline="") as fh:
        rows = list(csv.DictReader(fh))
    if rows and tuple(rows[0]) != DECISION_COLUMNS:
        problems.append(f"{DECISIONS_CSV} columns {tuple(rows[0])} are not {DECISION_COLUMNS}")
    kept_rows: dict[str, dict[str, Any]] = {}
    for row in rows:
        stem = row["stem"]
        m = meta.get(stem)
        if m is None:
            problems.append(f"{stem}: in {DECISIONS_CSV}, not in dataset.csv")
            continue
        f = m["flags"]
        same = {
            "group": m["group"], "study": m["study"], "laterality": m["extra"]["laterality"], "ao_classification": m["extra"]["aoClassification"],
            **{c: str(f[c]) for c in ("initial_exam", "fracture_visible", "diagnosis_uncertain", "cast", "metal")},
        }
        for k, v in same.items():
            if row[k] != v:
                problems.append(f"{stem}: {DECISIONS_CSV} {k} {row[k]!r}, dataset.csv {v!r}")
        if (int(row["fracture_boxes"]) > 0) != bool(f["fracture_visible"]):
            problems.append(f"{stem}: {row['fracture_boxes']} fracture boxes but fracture_visible {f['fracture_visible']}")
        if int(row["metal_boxes"]) > 0 and not f["metal"]:
            problems.append(f"{stem}: a metal box on a row with metal = 0 (the CSV-only derivation would keep it)")
        label, code = want[stem]
        got = (None if row["decision"] == "drop" else int(row["decision"]), row["reason_code"])
        if got != (label, code) and not (row["reason_code"] == "unreadable" and label is not None):
            problems.append(f"{stem}: {DECISIONS_CSV} says {got}, dataset.csv gives {(label, code)}")
        if row["decision"] != "drop":
            kept_rows[row["path"]] = row
    manifest = {r["path"]: r for r in read_manifest(d / "manifest.csv")}
    if set(manifest) != set(kept_rows):
        problems.append(
            f"manifest.csv and {DECISIONS_CSV} keep different images: {len(set(manifest) - set(kept_rows))} only in the manifest, "
            f"{len(set(kept_rows) - set(manifest))} only in {DECISIONS_CSV}"
        )
    for p in set(manifest) & set(kept_rows):
        if manifest[p]["label"] != int(kept_rows[p]["decision"]) or manifest[p]["group"] != kept_rows[p]["group"]:
            problems.append(f"{p}: manifest label/group {manifest[p]['label']}/{manifest[p]['group']}, {DECISIONS_CSV} {kept_rows[p]['decision']}/{kept_rows[p]['group']}")
    split_rows = read_split(SLUG, root) if (d / "split.csv").exists() else []
    if split_rows:
        sp = {s.path: s for s in split_rows}
        if set(sp) != set(manifest):
            problems.append("split.csv and manifest.csv list different images")
        problems += [f"{p}: split.csv label {sp[p].label}, manifest {manifest[p]['label']}" for p in set(sp) & set(manifest) if sp[p].label != manifest[p]["label"]]
    codes = Counter(r["reason_code"] or f"kept {r['decision']}" for r in rows)
    result = {
        "slug": SLUG,
        "checkedAt": datetime.now(tz=timezone.utc).isoformat(timespec="seconds"),
        "method": (
            f"labels and drops re-derived from {METADATA_DIR}/{CSV_NAME} alone (fracture_visible; diagnosis_uncertain, cast, metal on the "
            f"image, then on another view of its wrist study), compared row by row with {DECISIONS_CSV}, then with manifest.csv and split.csv"
        ),
        "datasetCsvMd5": md5,
        "datasetCsvSha256": hashlib.sha256(raw).hexdigest(),
        "decisionsSha256": hashlib.sha256((d / DECISIONS_CSV).read_bytes()).hexdigest(),
        "manifestSha256": hashlib.sha256((d / "manifest.csv").read_bytes()).hexdigest(),
        "splitSha256": hashlib.sha256((d / "split.csv").read_bytes()).hexdigest() if split_rows else None,
        "decisionRows": len(rows),
        "byReasonCode": dict(sorted(codes.items())),
        "manifestRows": len(manifest),
        "splitRows": len(split_rows),
        "problems": problems[:200],
        "problemCount": len(problems),
        "ok": not problems,
    }
    out = checks_dir(SLUG, root) / "labels-offline.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    tmp = out.with_name(out.name + ".tmp")
    with tmp.open("w", encoding="utf-8", newline="\n") as fh:
        fh.write(json.dumps(result, indent=2) + "\n")
    tmp.replace(out)
    result["written"] = str(out)
    return result


# ── ingest ────────────────────────────────────────────────────────────────


def _file(src: dict[str, Any], name: str) -> dict[str, Any]:
    return next(f for f in src["files"] if f["name"] == name)


def _earlier_run(root: str | Path | None) -> list[dict[str, Any]]:
    """What earlier runs' source.json recorded (fetched bytes, counts, value range), carried into a resumed run's source.json."""
    path = slug_data_dir(SLUG, root) / "source.json"
    if not path.exists():
        return []
    prev = json.loads(path.read_text(encoding="utf-8"))
    keep = ("startedAt", "writtenAt", "datasetConfigSha256", "fetched", "kept", "manifestRows", "dropped", "valueRange", "notes")
    return [*(prev.get("earlierRuns") or []), {k: prev.get(k) for k in keep}]


def ingest(args: argparse.Namespace) -> int:
    t0 = time.time()
    earlier = _earlier_run(args.data_root) if args.resume else []
    with Ingest(SLUG, log_label=args.log_label, resume=args.resume, root=args.data_root) as job:
        src = job.source(SOURCE_ID)

        # 1. The article must still publish the files this config describes.
        r = job.session.get(src["fileListUrl"], timeout=60)
        r.raise_for_status()
        job.log.download(src["fileListUrl"], len(r.content), "figshare article JSON: file ids, sizes, computed_md5, licence", f"HTTP {r.status_code}")
        article = verify_article(r.json(), src["files"])
        job.note(f"figshare article 14825193 version {article['version']}, modified {article['modified']}, licence {article['licence']}, doi {article['doi']}")

        # 2. dataset.csv, whole, md5 checked.
        f = _file(src, CSV_NAME)
        p = job.download(f["url"], CSV_NAME, why="GRAZPEDWRI-DX dataset.csv: patient ids, flags (cast, metal, uncertain, initial exam), fracture_visible",
                         expected_size=int(f["bytes"]), checksum=("md5", f["md5"]))
        csv_bytes = p.read_bytes()
        csv_text = csv_bytes.decode("utf-8-sig")
        csv_sha = hashlib.sha256(csv_bytes).hexdigest()
        meta = parse_dataset_csv(csv_text)
        # Kept byte for byte next to source.json (metadata only, CC BY 4.0), so the labels and
        # drops can be re-derived offline (--check-offline) without downloading it again.
        kept_csv = job.writer.dir / METADATA_DIR / CSV_NAME
        kept_csv.parent.mkdir(parents=True, exist_ok=True)
        tmp_csv = kept_csv.with_name(kept_csv.name + ".tmp")
        tmp_csv.write_bytes(csv_bytes)
        tmp_csv.replace(kept_csv)
        job.discard(p)
        job.log.command(f"copy dataset.csv ({len(csv_bytes):,} bytes, md5 {f['md5']}) to {kept_csv}", "keep the label source for offline review", "written")

        # 3. The yolov5 class names and label files, by Range.
        f = _file(src, LABELS_ZIP)
        lz = job.remote_zip(f["url"], why="folder_structure.zip: yolov5/meta.yaml and the 20,327 yolov5 label files", expected_size=int(f["bytes"]))
        if lz.size != int(f["bytes"]):
            raise MetadataError(f"{LABELS_ZIP} is {lz.size:,} bytes on the server, the config says {int(f['bytes']):,}")
        label_names = sorted(n for n in lz.namelist() if n.startswith(YOLO_DIR) and n.endswith(".txt"))
        names = parse_yolo_names(lz.read(YOLO_META).decode("utf-8"))
        fracture_id, metal_id = class_ids(names)
        objects: dict[str, Counter] = {}
        for m, data in lz.iter_read(label_names):
            objects[Path(m.name).stem] = yolo_objects(data.decode("utf-8"), name=m.name, n_classes=len(names))
        decisions = label_all(meta, objects, fracture_id=fracture_id, metal_id=metal_id)

        # 4. The images zip: central directory, then only the kept members.
        f = _file(src, IMAGES_ZIP)
        iz = job.remote_zip(f["url"], why="images_part1.zip: the PNG members that survive cleaning (Range reads, nothing stored)", expected_size=int(f["bytes"]))
        if iz.size != int(f["bytes"]):
            raise MetadataError(f"{IMAGES_ZIP} is {iz.size:,} bytes on the server, the config says {int(f['bytes']):,}")
        members = {}
        for m in iz.members:
            if m.is_dir:
                continue
            stem = Path(m.name).stem
            if not m.name.lower().endswith(".png") or "/" in m.name or stem not in meta:
                raise MetadataError(f"{IMAGES_ZIP} holds {m.name!r}, which is not a top-level PNG named after a dataset.csv row")
            members[stem] = m
        summary = summarise(meta, objects, decisions, fracture_id=fracture_id, metal_id=metal_id, stems=set(members))
        check_expected(summary, job.config.get("expected") or {})
        overlaps = Counter(
            "+".join(c for c in DROP_FLAGS if meta[s]["flags"][c]) or "none on the image (wrist-study rule)" for s in members if decisions[s][1]
        )
        for s in sorted(members):
            label, reason = decisions[s]
            if reason:
                job.drop(reason, example=f"{IMAGES_ZIP}:{members[s].name}")

        # A resumed run: rows already in manifest.csv must agree with this run's decisions;
        # rows that a changed rule now drops are taken out (files moved to dropped/).
        if job.writer.resumed_rows:
            stems_in = {Path(p).stem: p for p in job.writer.paths}
            unknown = sorted(s for s in stems_in if s not in members)
            if unknown:
                raise MetadataError(f"manifest.csv holds {len(unknown)} images that are not {IMAGES_ZIP} members, e.g. {unknown[:3]}")
            now_dropped = {s: decisions[s][1] for s in stems_in if decisions[s][0] is None}
            if now_dropped:
                job.writer.close()
                removed = prune_manifest_rows(job.writer.path, now_dropped, {s: meta[s]["group"] for s in now_dropped})
                job.writer = ManifestWriter(SLUG, job.spec, root=args.data_root, resume=True, source=SOURCE_ID)
                job.kept = Counter(job.writer.existing_labels)
                for r in removed:
                    job.log.command(f"remove {r['path']} (label {r['label']}) from manifest.csv; move it to {r['movedTo']}", r["reason"], "done")
                job.note(
                    f"resumed: {len(removed)} manifest rows of an earlier run are dropped by the current rule and were taken out of "
                    f"manifest.csv, their processed files moved to dropped/ (not in the manifest): "
                    + "; ".join(f"{r['path']} label {r['label']} ({REASON_CODES[r['reason']]})" for r in removed)
                )
            wrong = [
                p for p in read_manifest(job.writer.path)
                if p["label"] != decisions[Path(p["path"]).stem][0] or p["group"] != meta[Path(p["path"]).stem]["group"]
            ]
            if wrong:
                raise MetadataError(f"{len(wrong)} manifest rows of an earlier run disagree with this run's label or group, e.g. {wrong[0]['path']}")

        job.note(
            f"{', '.join(NOT_READ_ZIPS)} not read (plan question 9 unanswered): {summary['csvRows'] - summary['selected']:,} images of "
            f"{summary['patients'] - summary['selectedPatients']:,} other patients; the zips are cut by patient number, so no patient is split"
        )
        job.note(
            f"wrist-study rule: diagnosis_uncertain, cast or metal on one view of a wrist in a study drops every view of that wrist in "
            f"that study. Over all {summary['csvRows']:,} rows the flags cover every view of most flagged wrist studies "
            f"({summary['wristStudyFlagCoverageAllRows']}); in part 1 the rule drops {summary['droppedWristRule']} more images "
            f"(by label {summary['droppedWristRuleByLabel']}), each counted under its own reason in 'dropped'."
        )
        job.note(
            f"follow-up exams (initial_exam empty) kept: {summary['keptFollowUpByLabel']} by label; initial exams {summary['keptInitialByLabel']}. "
            "The plan makes 'keep only initial_exam images' optional; extra.initialExam lets Phase 4c report or restrict to initial exams."
        )
        job.note(
            f"kept negatives with an AO fracture code but no fracture box: {summary['keptNegativesWithAoCode']}, of which "
            f"{summary['keptAoNegativesWithBoxOnAnotherViewOfTheStudy']} have a fracture box on another view of the same study. The AO code "
            f"is study-level (it differs between the views of {summary['aoCodeDiffersWithinStudy']} of {summary['studies']:,} studies), the box "
            "is per image; label 0 kept, extra.aoClassification records the code"
        )

        todo = [s for s in sorted(members, key=lambda s: members[s].offset) if decisions[s][0] is not None and not job.has(f"{s}.png")]
        modes: Counter = Counter()
        not_full: list[str] = []
        not_full_by_label: Counter = Counter()
        done = 0
        for m, data in iz.iter_read([members[s].name for s in todo], max_gap=64 * 1024):
            stem = Path(m.name).stem
            label = decisions[stem][0]
            try:
                pixels = load_pixels(data, name=m.name)
            except MaskImage as exc:
                job.drop("segmentation mask (two pixel values or fewer)", example=f"{m.name}: {exc}")
                continue
            except UnsupportedImage as exc:
                job.drop("unreadable or flat image", example=f"{m.name}: {exc}")
                continue
            modes[f"{pixels.mode}|{pixels.bits}|{label}"] += 1
            lo, hi = float(pixels.array.min()), float(pixels.array.max())
            if (lo, hi) != FULL_RANGE:
                not_full_by_label[str(label)] += 1
                if len(not_full) < 20:
                    not_full.append(f"{stem}: {lo:.0f}..{hi:.0f} ({pixels.mode})")
            job.add(
                f"{stem}.png",
                pixels,
                source_member=f"{IMAGES_ZIP}:{m.name}",
                group=meta[stem]["group"],
                label=label,
                extra={**meta[stem]["extra"], "fileBytes": m.file_size},
                source=SOURCE_ID,
            )
            done += 1
            if done % 250 == 0:
                print(f"  {done:,} of {len(todo):,} images; {iz.bytes_fetched:,} bytes fetched; free {free_bytes():,}; {time.time() - t0:.0f} s", flush=True)

        rows = decision_rows(meta, objects, decisions, {s: m.name for s, m in members.items()}, fracture_id=fracture_id, metal_id=metal_id,
                             in_manifest=set(job.writer.paths))
        decisions_sha = write_rows(job.writer.dir / DECISIONS_CSV, DECISION_COLUMNS, rows)
        job.log.command(f"write {job.writer.dir / DECISIONS_CSV} ({len(rows):,} rows, sha256 {decisions_sha})", "per-member flags, boxes and decision for offline review", "written")
        value_range: dict[str, Any] = {
            "rule": "fixed window 0..65535 -> 0..255 (ml/datasets/bone-fracture.json processing.window)",
            "sourceModesBitsLabel": dict(sorted(modes.items())),
            "imagesNotSpanning0to65535ByLabel": dict(sorted(not_full_by_label.items())),
            "examples": not_full,
        }
        measured = next((e for e in reversed(earlier) if (e.get("valueRange") or {}).get("sourceModesBitsLabel")), None)
        if not done and measured:
            value_range = {
                **measured["valueRange"],
                "note": f"no image was read in this run; measured by the run written at {measured.get('writtenAt')} on the images then kept "
                f"({(measured.get('kept') or {}).get('total')}), a superset of manifest.csv",
            }
        out = job.finish(
            verified={
                "labels": (
                    "yolov5/meta.yaml names class 3 'fracture' and class 4 'metal'; the 13,550 images with at least one fracture box are "
                    "exactly the dataset.csv rows with fracture_visible = 1 (checked row by row, the paper's 13,550 as the plan quotes it), "
                    "6,777 have none; diagnosis_uncertain 537, cast 5,776, metal 708 in the CSV (707 metal boxes, all within the 708), as the "
                    "plan says. The tag meanings are the dataset.csv column names. The AO code is study-level and the box per image, so the "
                    "label means 'a fracture box is drawn on this image'. source-metadata/dataset.csv and decisions.csv let --check-offline "
                    "re-derive every decision."
                ),
                "group": (
                    "the 4-digit file-name prefix equals dataset.csv patient_id on all 20,327 rows (6,091 patients), and the study "
                    "number, laterality, projection and sex in each file name equal their columns; images_part1.zip holds patients "
                    "0001 to 1499 only and no patient is in two zips (central directories of all four read 2026-10-08)."
                ),
            },
            extra={
                "metadataSummary": summary,
                "dropFlagOverlapsInPart1": dict(sorted(overlaps.items())),
                "datasetCsvSha256": csv_sha,
                "provenance": {
                    "datasetCsv": {"path": f"{METADATA_DIR}/{CSV_NAME}", "bytes": len(csv_bytes), "md5": hashlib.md5(csv_bytes).hexdigest(), "sha256": csv_sha},  # noqa: S324
                    "decisionsCsv": {"path": DECISIONS_CSV, "rows": len(rows), "sha256": decisions_sha, "columns": list(DECISION_COLUMNS)},
                    "offlineCheck": "python ml/scripts/ingest/bone-fracture.py --check-offline -> checks/labels-offline.json",
                },
                "yoloClassNames": names,
                "valueRange": value_range,
                **({"earlierRuns": earlier} if earlier else {}),
            },
        )
    print(f"source.json: {out}")
    print(f"kept: {dict(job.kept)} dropped: {dict(job.dropped)}")
    print(f"summary: {json.dumps(summary)}")
    print(f"modes: {dict(modes)}; not spanning 0..65535: {dict(not_full_by_label)}")
    print(f"free bytes after: {free_bytes():,}; elapsed {time.time() - t0:.1f} s")
    return 0


# ── metadata-only probe ─────────────────────────────────────────────────


GATE_MARGIN = 0.10  # check_shortcut_leakage.SUSPECT_MARGIN
PROBE_FAMILIES: tuple[tuple[str, tuple[str, ...]], ...] = (
    ("sourceFileBytes", ("sourceFileBytes",)),
    ("sourceWidthHeightAspect", ("sourceWidth", "sourceHeight", "sourceAspect")),
    ("sourceModeBits", ("sourceModeI16", "sourceBits")),
    ("savedFileBytes", ("savedFileBytes",)),
    ("savedWidthHeight", ("savedWidth", "savedHeight")),
    ("fileSizeImageSizeMode (all of the above)", (
        "sourceFileBytes", "sourceWidth", "sourceHeight", "sourceAspect", "sourceModeI16", "sourceBits", "savedFileBytes", "savedWidth", "savedHeight",
    )),
    ("device and pixel spacing (scanner, metadata not pixels)", ("deviceAgfa", "pixelSpacing")),
    ("projection and laterality (acquisition, metadata not pixels)", ("projectionAp", "projectionLateral", "projectionOblique", "lateralityLeft")),
    ("age and sex (demographics; age also shows in the growth plates)", ("age", "sexMale", "sexFemale")),
)
# Clinical context that follows the diagnosis: reported, not offered as a non-disease baseline (reason in the file).
CONTEXT_FAMILIES: tuple[tuple[str, tuple[str, ...]], ...] = (
    ("initialExam (first trauma presentation vs follow-up)", ("initialExam",)),
    ("osteopenia (radiologist tag)", ("osteopenia",)),
)


def probe_features(row: dict[str, Any]) -> dict[str, float]:
    """Label-free numbers of one manifest row: file and image metadata, scanner, acquisition and demographics."""
    e = row["extra"]
    w, h = float(e["source_width"]), float(e["source_height"])
    return {
        "sourceFileBytes": float(e["fileBytes"]),
        "sourceWidth": w,
        "sourceHeight": h,
        "sourceAspect": w / h if h else 0.0,
        "sourceModeI16": 1.0 if str(e.get("source_mode", "")).startswith("I;16") else 0.0,
        "sourceBits": float(e.get("source_bits") or 0),
        "savedFileBytes": float(row["bytes"]),
        "savedWidth": float(row["width"]),
        "savedHeight": float(row["height"]),
        "deviceAgfa": 1.0 if e.get("device") == "Agfa" else 0.0,
        "pixelSpacing": float(e["pixelSpacing"]) if e.get("pixelSpacing") is not None else 0.0,
        "projectionAp": 1.0 if e.get("projection") == "ap" else 0.0,
        "projectionLateral": 1.0 if e.get("projection") == "lateral" else 0.0,
        "projectionOblique": 1.0 if e.get("projection") == "oblique" else 0.0,
        "lateralityLeft": 1.0 if e.get("laterality") == "L" else 0.0,
        "age": float(e["age"]),
        "sexMale": 1.0 if e.get("sex") == "M" else 0.0,
        "sexFemale": 1.0 if e.get("sex") == "F" else 0.0,
        "initialExam": float(e["initialExam"]),
        "osteopenia": float(e["osteopenia"]),
    }


def _scores(y: Any, score: Any, cut: float) -> dict[str, Any]:
    import numpy as np  # noqa: PLC0415
    from sklearn.metrics import roc_auc_score  # noqa: PLC0415

    pred = (score >= cut).astype(int)
    tpr = float(((pred == 1) & (y == 1)).sum() / max(1, (y == 1).sum()))
    tnr = float(((pred == 0) & (y == 0)).sum() / max(1, (y == 0).sum()))
    auc = float(roc_auc_score(y, score)) if len(np.unique(y)) == 2 and len(np.unique(score)) > 1 else 0.5
    return {"accuracy": round(float((pred == y).mean()), 4), "balancedAccuracy": round((tpr + tnr) / 2, 4), "auroc": round(auc, 4)}


def _best_cut(y: Any, score: Any) -> float:
    """The score cut with the best accuracy (ties: the lowest cut); 'never positive' and 'always positive' included."""
    import numpy as np  # noqa: PLC0415

    cuts = np.unique(np.concatenate([score, [np.inf]]))
    best, best_acc = float(cuts[-1]), -1.0
    for c in cuts:
        acc = float(((score >= c).astype(int) == y).mean())
        if acc > best_acc:
            best, best_acc = float(c), acc
    return best


def _learner(kind: str) -> Any:
    from sklearn.ensemble import RandomForestClassifier  # noqa: PLC0415
    from sklearn.tree import DecisionTreeClassifier  # noqa: PLC0415

    if kind == "tree4":
        return DecisionTreeClassifier(max_depth=4, min_samples_leaf=20, class_weight="balanced", random_state=SEED)
    return RandomForestClassifier(n_estimators=200, max_depth=6, min_samples_leaf=10, class_weight="balanced", random_state=SEED, n_jobs=1)


def fit_probe(X_tr: Any, y_tr: Any, g_tr: Any, X_ho: Any, y_ho: Any) -> dict[str, Any]:
    """Per learner: grouped 5-fold out-of-fold scores on training (which choose the accuracy cut), then train -> hold-out."""
    import numpy as np  # noqa: PLC0415
    from sklearn.model_selection import StratifiedGroupKFold  # noqa: PLC0415

    out: dict[str, Any] = {}
    majority = float(max((y_ho == 0).mean(), (y_ho == 1).mean()))
    above = False
    for kind in ("tree4", "forest"):
        oof = np.zeros(len(y_tr), dtype=np.float64)
        for tr_idx, va_idx in StratifiedGroupKFold(n_splits=5, shuffle=True, random_state=SEED).split(X_tr, y_tr, g_tr):
            oof[va_idx] = _learner(kind).fit(X_tr[tr_idx], y_tr[tr_idx]).predict_proba(X_tr[va_idx])[:, 1]
        # Scores rounded to 6 decimals: a learner that cannot split (a constant feature) gives the
        # same score in every fold and in the refit, so its cut cannot fall between float noise.
        oof = np.round(oof, 6)
        cut = _best_cut(y_tr, oof)
        ho = np.round(_learner(kind).fit(X_tr, y_tr).predict_proba(X_ho)[:, 1], 6)
        res = {"groupedCv5": _scores(y_tr, oof, cut), "accuracyCut": round(cut, 6), "trainToHoldout": _scores(y_ho, ho, cut)}
        # Compared unrounded: a learner that only predicts the majority class is not "above" it.
        acc = float(((ho >= cut).astype(int) == y_ho).mean())
        res["trainToHoldout"]["aboveMajority"] = bool(acc > majority)
        res["trainToHoldout"]["aboveMajorityByGateMargin"] = bool(acc > majority + GATE_MARGIN)
        res["trainToHoldout"]["pointsAboveMajority"] = round(100 * (acc - majority), 2)
        above = above or res["trainToHoldout"]["aboveMajority"]
        out[kind] = res
    out["aboveMajority"] = above
    return out


def probe(root: str | Path | None = None) -> dict[str, Any]:
    """Can file size, image size or mode (or scanner, projection, age and sex) predict the label above the majority rate?

    Manifest metadata only (no pixel values). Learners are fitted on the training rows of
    split.csv (grouped 5-fold CV by split.csv cluster chooses the accuracy cut) and scored
    on the hold-out, which chooses nothing. Writes checks/metadata-probe.json with the
    split.csv and manifest.csv SHA-256 it was measured on.
    """
    import numpy as np  # noqa: PLC0415

    man_path, split_path = manifest_csv_path(SLUG, root), split_csv_path(SLUG, root)
    rows = {r["path"]: r for r in read_manifest(man_path)}
    split = read_split(SLUG, root)
    if {s.path for s in split} != set(rows):
        raise MetadataError("split.csv and manifest.csv list different images; run split_grouped.py again")
    parts: dict[str, list[tuple[dict[str, Any], int, str]]] = defaultdict(list)
    for s in split:
        parts[s.split].append((rows[s.path], s.label, s.cluster))
    tr, ho = parts["train"], parts["holdout"]
    feats = {r["path"]: probe_features(r) for r in rows.values()}

    def matrix(items: list, names: tuple[str, ...]) -> Any:
        return np.array([[feats[r["path"]][n] for n in names] for r, _, _ in items], dtype=np.float64)

    y_tr = np.array([y for _, y, _ in tr])
    y_ho = np.array([y for _, y, _ in ho])
    g_tr = np.array([c for _, _, c in tr])
    majority_ho = float(max((y_ho == 0).mean(), (y_ho == 1).mean()))
    result: dict[str, Any] = {
        "slug": SLUG,
        "checkedAt": datetime.now(tz=timezone.utc).isoformat(timespec="seconds"),
        "splitSha256": hashlib.sha256(split_path.read_bytes()).hexdigest(),
        "manifestSha256": hashlib.sha256(man_path.read_bytes()).hexdigest(),
        "cvGroups": "split.csv cluster (StratifiedGroupKFold, 5 folds, seed 20261007); the accuracy cut comes from the out-of-fold training scores",
        "learners": "tree4: decision tree depth 4, at least 20 images per leaf, balanced class weights; forest: 200 trees depth 6, at least 10 per leaf, balanced",
        "images": len(rows),
        "positives": int(sum(1 for r in rows.values() if r["label"] == 1)),
        "trainImages": len(tr),
        "holdoutImages": len(ho),
        "majorityRateTrain": round(float(max((y_tr == 0).mean(), (y_tr == 1).mean())), 4),
        "majorityRateHoldout": round(majority_ho, 4),
        "probes": {},
    }
    for name, cols in PROBE_FAMILIES:
        result["probes"][name] = {"features": list(cols), **fit_probe(matrix(tr, cols), y_tr, g_tr, matrix(ho, cols), y_ho)}
    follow_ups = [r["label"] for r in rows.values() if not r["extra"]["initialExam"]]
    result["clinicalContextNotOffered"] = {
        "reason": (
            "initial_exam and osteopenia follow the diagnosis rather than the acquisition: a follow-up exam exists because a "
            f"fracture was diagnosed ({100 * sum(follow_ups) / max(1, len(follow_ups)):.1f}% of the {len(follow_ups)} kept follow-up "
            "images show a fracture), and osteopenia is a radiologist's "
            "tag that follows cast immobilisation. They are reported here, outside 'probes', so they are not read as a non-disease "
            "baseline by compute_baselines.py; whether they count (manifest fields initialExam and osteopenia) is Phase 4c's "
            "decision, together with whether to restrict the task to initial exams."
        ),
        "families": {name: {"features": list(cols), **fit_probe(matrix(tr, cols), y_tr, g_tr, matrix(ho, cols), y_ho)} for name, cols in CONTEXT_FAMILIES},
    }
    dist: dict[str, Any] = {}
    for key in ("sourceFileBytes", "sourceWidth", "sourceHeight", "sourceAspect", "savedFileBytes", "savedWidth", "savedHeight", "age"):
        for y in (0, 1):
            v = np.array([feats[r["path"]][key] for r in rows.values() if r["label"] == y])
            dist[f"{key}|{y}"] = {"median": round(float(np.median(v)), 4), "p25": round(float(np.percentile(v, 25)), 4),
                                  "p75": round(float(np.percentile(v, 75)), 4), "mean": round(float(v.mean()), 4)}
    result["distributions"] = dist
    result["sourceModes"] = dict(sorted(Counter(f"{r['extra'].get('source_mode')}|{r['label']}" for r in rows.values()).items()))
    result["sourceBits"] = dict(sorted(Counter(f"{r['extra'].get('source_bits')}|{r['label']}" for r in rows.values()).items()))
    result["upscaledByLabel"] = dict(sorted(Counter(f"{bool(r['extra'].get('upscaled'))}|{r['label']}" for r in rows.values()).items()))
    composition: dict[str, Any] = {}
    for part, items in (("train", tr), ("holdout", ho)):
        c: Counter = Counter()
        for r, y, _ in items:
            c[f"{y}|initialExam={r['extra']['initialExam']}"] += 1
            c[f"{y}|projection={r['extra']['projection']}"] += 1
            c[f"{y}|device={r['extra']['device']}"] += 1
            c[f"{y}|aoCodeWithoutBox={int(y == 0 and bool(r['extra']['aoClassification']))}"] += 1
        composition[part] = dict(sorted(c.items()))
    result["composition"] = composition
    fam = result["probes"]["fileSizeImageSizeMode (all of the above)"]
    strongest = max(
        ((n, k, result["probes"][n][k]["trainToHoldout"]) for n, _ in PROBE_FAMILIES for k in ("tree4", "forest")),
        key=lambda t: t[2]["auroc"],
    )
    result["strongestHoldoutBaseline"] = {"probe": strongest[0], "learner": strongest[1], "auroc": strongest[2]["auroc"], "accuracy": strongest[2]["accuracy"]}
    per_learner = "; ".join(
        f"{k}: accuracy {fam[k]['trainToHoldout']['accuracy']:.4f} ({fam[k]['trainToHoldout']['pointsAboveMajority']:+.2f} points), "
        f"AUROC {fam[k]['trainToHoldout']['auroc']}"
        for k in ("tree4", "forest")
    )
    margin = any(fam[k]["trainToHoldout"]["aboveMajorityByGateMargin"] for k in ("tree4", "forest"))
    result["answer"] = (
        f"file size, image size and mode together, on the hold-out (majority rate {majority_ho:.4f}): {per_learner}; "
        + ("at least one learner is above the majority rate" if fam["aboveMajority"] else "no learner is above the majority rate")
        + ("; beyond the 10-point gate margin" if margin else ", within the 10-point gate margin")
        + f". Strongest offered family: {strongest[0]} ({strongest[1]}), hold-out AUROC {strongest[2]['auroc']}, accuracy {strongest[2]['accuracy']}."
    )
    out = checks_dir(SLUG, root) / "metadata-probe.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    tmp = out.with_name(out.name + ".tmp")
    with tmp.open("w", encoding="utf-8", newline="\n") as fh:
        fh.write(json.dumps(result, indent=2) + "\n")
    tmp.replace(out)
    result["written"] = str(out)
    return result


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Ingest GRAZPEDWRI-DX images_part1.zip into the bone-fracture data folder")
    ap.add_argument("--resume", action="store_true", help="continue an earlier run's manifest")
    ap.add_argument("--data-root", default=None, help="default: IMAGING_DATA_ROOT or C:\\SoftWellnessData")
    ap.add_argument("--probe", action="store_true", help="no ingest: metadata-only probe on the split (checks/metadata-probe.json)")
    ap.add_argument("--check-offline", action="store_true",
                    help="no ingest, no network: re-derive labels and drops from source-metadata/dataset.csv (checks/labels-offline.json)")
    ap.add_argument("--log-label", default=LOG_LABEL, help=f"Phase 4 log label (default {LOG_LABEL})")
    args = ap.parse_args(argv)
    if args.check_offline:
        cfg = load_dataset_config(SLUG) or {}
        md5 = next((f["md5"] for s in cfg.get("sources") or [] for f in s.get("files") or [] if f.get("name") == CSV_NAME), None)
        r = offline_check(args.data_root, csv_md5=md5)
        print(json.dumps({k: r[k] for k in ("ok", "problemCount", "problems", "decisionRows", "byReasonCode", "manifestRows", "splitRows", "written")}, indent=1)[:4000])
        return 0 if r["ok"] else 1
    if args.probe:
        r = probe(args.data_root)
        print(json.dumps({k: r[k] for k in ("answer", "strongestHoldoutBaseline", "holdoutImages", "majorityRateHoldout", "written")}, indent=1))
        return 0
    return ingest(args)


if __name__ == "__main__":
    sys.exit(main())

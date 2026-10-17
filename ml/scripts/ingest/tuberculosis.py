#!/usr/bin/env python3
"""Ingest TBX11K (its train and val lists only) into <root>/imaging/tuberculosis/.

Task: active or latent tuberculosis (1) vs healthy (0) on a chest X-ray. TBX11K's
"sick but non-TB" X-rays are not part of that task; they are kept as label-0 rows of
the source "tbx11k-sick", which split.externalSources sends to "external" (never
trained on, never in the hold-out), so a later evaluation can report how often other
chest disease is called TB. --no-sick leaves them out and only counts them.

This builds replacement data only. Nothing here writes inside the repository except
the Phase 4 log; ml/artifacts and data/imaging-test are not touched.

What this script reads, and why (ml/datasets/tuberculosis.json lists the URL and size):
  * TBX11K.zip (3,306,757,175 bytes) on Google Drive, through
    drive.usercontent.google.com with confirm=t (the "virus scan warning" page's
    Download anyway form; no sign-in). That host answers Range requests, so the zip is
    never saved: its central directory is read first, then only these members, each
    checked against its CRC-32 and size:
      - lists/TBX11K_train.txt, lists/TBX11K_val.txt: which images, in which folder;
      - annotations/json/TBX11K_train.json, TBX11K_val.json: COCO boxes per image;
      - annotations/xml/<stem>.xml for a TB image that has no box in the JSON;
      - imgs/tb/*, imgs/health/* (and imgs/sick/*) members named on those lists.
    Never read: imgs/test (labels hidden) and imgs/extra (DA, DB, Montgomery and
    Shenzhen images that the all_* lists mix in; Shenzhen must never be shown).

Labels and groups (pure functions, tested in ml/tests/test_ingest_tuberculosis.py):
  * label: folder imgs/tb -> 1, with tb_type from its COCO categories: 1
    ActiveTuberculosis = active, 2 ObsoletePulmonaryTuberculosis = latent, both =
    active+latent, none = no-json-box (make_json_anno.py writes no box when every XML
    box is "difficult" or under a pixel; the image is still a TB X-ray). Category 3,
    PulmonaryTuberculosis (unknown TB type), is dropped as the plan says "uncertain";
    the paper puts all 10 such images in the test set, so none is expected.
    imgs/health -> 0. imgs/sick -> 0 of source tbx11k-sick (external).
  * The ingest stops (MetadataError) on: a list line outside tb/, health/ or sick/; an
    image on both lists; a list and its JSON naming different images; a box on a
    healthy or sick image; categories other than 1, 2, 3; one file stem naming two
    images; counts that differ from the config's expected counts.
  * group: tbx11k-<file stem>. The paper (section 3.1.2): "each X-ray belongs to a
    unique person", and the data holds no patient field, so the image is the person.
    split_grouped.py still merges exact copies and pHash near-duplicates.
  * extra per image: tbx11k_class (tb, health, sick), tbx11k_list (train or val, the
    authors' lists, recorded only), tb_type, tb_boxes, source_bytes (the PNG member's
    size) and source_sha256 (of the PNG bytes, for the duplicate report).

    python ml/scripts/ingest/tuberculosis.py --listing-probe   # no images: file-size probe from the zip listing
    python ml/scripts/ingest/tuberculosis.py                   # fresh ingest
    python ml/scripts/ingest/tuberculosis.py --resume          # continue after an interruption
    python ml/scripts/split_grouped.py --slug tuberculosis
    python ml/scripts/check_duplicate_leakage.py --layout split --slug tuberculosis
    python ml/scripts/check_shortcut_leakage.py --layout split --slug tuberculosis
    python ml/scripts/ingest/tuberculosis.py --probe           # metadata-only probe on the split (checks/metadata-probe.json,
                                                              # bound to split.csv and manifest.csv, in the shape
                                                              # compute_baselines.py records as a Phase 4b probe file)
    python ml/scripts/compute_baselines.py --slug tuberculosis # the Phase 4c bar (checks/baselines.json)
"""
from __future__ import annotations

import argparse
import hashlib
import json
import re
import statistics
import sys
import time
import xml.etree.ElementTree as ET
from collections import Counter, defaultdict
from pathlib import Path, PurePosixPath
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from fetch_remote import DiskGuardError, FetchLog, RemoteZip, ensure_free, free_bytes  # noqa: E402
from imaging_common import checks_dir, load_dataset_config, manifest_csv_path, read_split, split_csv_path  # noqa: E402
from imaging_ingest import Ingest  # noqa: E402
from imaging_process import MaskImage, UnsupportedImage, load_pixels, read_manifest  # noqa: E402

SLUG = "tuberculosis"
LOG_LABEL = "ingest:tuberculosis"
SOURCE_ID = "tbx11k"
SICK_SOURCE_ID = "tbx11k-sick"
ZIP_NAME = "TBX11K.zip"
ROOT_DIR = "TBX11K/"
README = "README.md"
LIST_FILES = {"train": "lists/TBX11K_train.txt", "val": "lists/TBX11K_val.txt"}
COCO_FILES = {"train": "annotations/json/TBX11K_train.json", "val": "annotations/json/TBX11K_val.json"}
XML_DIR = "annotations/xml/"
CATEGORIES = {1: "ActiveTuberculosis", 2: "ObsoletePulmonaryTuberculosis", 3: "PulmonaryTuberculosis"}
ACTIVE, LATENT, UNCERTAIN = 1, 2, 3
FOLDER_TB, FOLDER_HEALTH, FOLDER_SICK = "tb", "health", "sick"
LINE_RE = re.compile(r"(tb|health|sick)/([A-Za-z0-9_-]+)\.png")
NO_BOX = "no-json-box"
DROP_UNCERTAIN = "TB of uncertain type (PulmonaryTuberculosis box; the plan drops 'uncertain'): member never fetched"
DROP_SICK = "sick but non-TB, left out with --no-sick: counted only, member never fetched"
# Output estimate for the disk guard before each phase: the pneumonia ingest saved 60 KB per
# 384x384 L PNG of a chest X-ray (1,013.8 MB for 16,896 images); 80 KB leaves a margin.
EST_SAVED_BYTES = 80_000
PROGRESS_EVERY = 500
SEED = 20261007
GATE_MARGIN = 0.10  # check_shortcut_leakage.SUSPECT_MARGIN


class MetadataError(RuntimeError):
    """TBX11K's own files contradict each other, or the plan; the ingest stops."""


# ── labels and groups (pure) ────────────────────────────────────────────


def parse_list(text: str, part: str) -> list[tuple[str, str]]:
    """(folder, stem) for every line of a TBX11K list; a line outside tb/, health/, sick/ stops the ingest."""
    out: list[tuple[str, str]] = []
    for n, raw in enumerate(text.splitlines(), start=1):
        line = raw.strip()
        if not line:
            continue
        m = LINE_RE.fullmatch(line)
        if not m:
            raise MetadataError(f"{LIST_FILES.get(part, part)} line {n}: {line!r} is not tb/, health/ or sick/<name>.png")
        out.append((m.group(1), m.group(2)))
    if not out:
        raise MetadataError(f"the {part} list is empty")
    return out


def parse_coco(doc: dict[str, Any], part: str) -> dict[str, dict[str, Any]]:
    """file_name -> {categories (set of ids), boxes, width, height} for one TBX11K COCO file."""
    where = COCO_FILES.get(part, part)
    cats = {int(c["id"]): c["name"] for c in doc.get("categories") or []}
    if cats != CATEGORIES:
        raise MetadataError(f"{where}: categories {cats} differ from {CATEGORIES}")
    images: dict[str, dict[str, Any]] = {}
    name_of: dict[Any, str] = {}
    for img in doc.get("images") or []:
        name = str(img["file_name"])
        if name in images:
            raise MetadataError(f"{where}: {name} is listed twice")
        if img["id"] in name_of:
            raise MetadataError(f"{where}: image id {img['id']} is used twice")
        name_of[img["id"]] = name
        images[name] = {"categories": set(), "boxes": 0, "width": int(img["width"]), "height": int(img["height"])}
    for a in doc.get("annotations") or []:
        name = name_of.get(a["image_id"])
        if name is None:
            raise MetadataError(f"{where}: annotation {a.get('id')} points at no image (image_id {a['image_id']})")
        cid = int(a["category_id"])
        if cid not in CATEGORIES:
            raise MetadataError(f"{where}: annotation {a.get('id')} has category {cid}")
        images[name]["categories"].add(cid)
        images[name]["boxes"] += 1
    return images


def tb_type(categories: set[int]) -> str:
    """active, latent, active+latent, uncertain, or no-json-box, from the COCO categories of a TB image."""
    if UNCERTAIN in categories:
        return "uncertain"
    if not categories:
        return NO_BOX
    return {frozenset({ACTIVE}): "active", frozenset({LATENT}): "latent", frozenset({ACTIVE, LATENT}): "active+latent"}[frozenset(categories)]


def classify(folder: str, categories: set[int]) -> tuple[int | None, str, str | None]:
    """(label, kind, source id) of one listed image; label None = dropped (uncertain TB type).

    tb -> 1 of tbx11k; health -> 0 of tbx11k; sick -> 0 of tbx11k-sick (external).
    A box on a healthy or sick image contradicts its folder and stops the ingest.
    """
    if folder == FOLDER_TB:
        kind = tb_type(categories)
        return (None, kind, None) if kind == "uncertain" else (1, kind, SOURCE_ID)
    if categories:
        raise MetadataError(f"a {folder} image carries TB boxes of categories {sorted(categories)}")
    if folder == FOLDER_HEALTH:
        return 0, "healthy", SOURCE_ID
    if folder == FOLDER_SICK:
        return 0, "sick-non-tb", SICK_SOURCE_ID
    raise MetadataError(f"unknown folder {folder!r}")


def group_key(stem: str) -> str:
    """The group: one X-ray is one person (TBX11K paper, section 3.1.2)."""
    if not stem or "/" in stem:
        raise MetadataError(f"bad file stem {stem!r}")
    return f"tbx11k-{stem}"


def build_records(
    lists: dict[str, list[tuple[str, str]]],
    coco: dict[str, dict[str, dict[str, Any]]],
) -> tuple[dict[str, dict[str, Any]], dict[str, list[str]]]:
    """name ("tb/tb0005.png") -> record, and the dropped names by reason."""
    records: dict[str, dict[str, Any]] = {}
    drops: dict[str, list[str]] = defaultdict(list)
    on_list: dict[str, str] = {}
    stem_of: dict[str, str] = {}
    for part in sorted(lists):
        entries = lists[part]
        names = [f"{folder}/{stem}.png" for folder, stem in entries]
        if len(set(names)) != len(names):
            raise MetadataError(f"the {part} list names an image twice")
        ann = coco.get(part)
        if ann is None:
            raise MetadataError(f"no COCO file for the {part} list")
        if set(names) != set(ann):
            only_list, only_json = sorted(set(names) - set(ann)), sorted(set(ann) - set(names))
            raise MetadataError(f"the {part} list and its JSON differ: {len(only_list)} only on the list {only_list[:5]}, {len(only_json)} only in the JSON {only_json[:5]}")
        for (folder, stem), name in zip(entries, names):
            if name in on_list:
                raise MetadataError(f"{name} is on both the {on_list[name]} and the {part} list")
            on_list[name] = part
            if stem in stem_of:
                raise MetadataError(f"file stem {stem!r} names two images: {stem_of[stem]} and {name}")
            stem_of[stem] = name
            info = ann[name]
            label, kind, source = classify(folder, info["categories"])
            if label is None:
                drops[DROP_UNCERTAIN].append(name)
                continue
            records[name] = {
                "member": f"{ROOT_DIR}imgs/{name}",
                "rel": name,
                "group": group_key(stem),
                "label": label,
                "source": source,
                "extra": {
                    "tbx11k_class": folder,
                    "tbx11k_list": part,
                    "tb_type": kind if folder == FOLDER_TB else "none",
                    "tb_boxes": int(info["boxes"]),
                },
            }
    return records, dict(drops)


def summarise(records: dict[str, dict[str, Any]], drops: dict[str, list[str]], coco: dict[str, dict[str, dict[str, Any]]]) -> dict[str, Any]:
    """Counts the config's expected block is checked against, plus what the JSON says about image size."""
    by = Counter((r["source"], r["label"]) for r in records.values())
    types: dict[str, Counter] = defaultdict(Counter)
    for r in records.values():
        if r["label"] == 1:
            types[r["extra"]["tbx11k_list"]][r["extra"]["tb_type"]] += 1
    parts = Counter((r["extra"]["tbx11k_list"], r["extra"]["tbx11k_class"]) for r in records.values())
    sizes = Counter((i["width"], i["height"]) for ann in coco.values() for i in ann.values())
    lines = Counter(r["extra"]["tbx11k_list"] for r in records.values())
    if drops:
        lines["dropped"] = sum(len(v) for v in drops.values())
    return {
        "listedImages": {k: lines[k] for k in sorted(lines)},
        "positive": by[(SOURCE_ID, 1)],
        "negative": by[(SOURCE_ID, 0)],
        "sickExternal": by[(SICK_SOURCE_ID, 0)],
        "uncertainDropped": len(drops.get(DROP_UNCERTAIN, [])),
        "tbTypesByList": {k: dict(sorted(v.items())) for k, v in sorted(types.items())},
        "imagesByListAndFolder": {f"{p}|{f}": n for (p, f), n in sorted(parts.items())},
        "jsonImageSizes": {f"{w}x{h}": n for (w, h), n in sorted(sizes.items())},
        "groups": len({r["group"] for r in records.values()}),
    }


def check_expected(summary: dict[str, Any], expected: dict[str, Any]) -> None:
    """Stop when the counts read from the lists and JSON differ from the config's expected counts."""
    wrong = {k: (summary[k], expected[k]) for k in ("positive", "negative", "sickExternal") if k in expected and summary[k] != expected[k]}
    if wrong:
        raise MetadataError(f"counts differ from ml/datasets/{SLUG}.json expected (got, expected): {wrong}")
    if summary["groups"] != summary["positive"] + summary["negative"] + summary["sickExternal"]:
        raise MetadataError("an image shares its group with another image; the group key is not one image per person")


def parse_xml(data: bytes) -> dict[str, Any]:
    """Original size and objects (name, difficult, box) of one TBX11K VOC XML file."""
    root = ET.fromstring(data)
    size = root.find("size")
    objects = []
    for o in root.findall("object"):
        box = o.find("bndbox")
        objects.append(
            {
                "name": o.findtext("name"),
                "difficult": int(o.findtext("difficult") or 0),
                "box": [int(float(box.findtext(k))) for k in ("xmin", "ymin", "xmax", "ymax")] if box is not None else None,
            }
        )
    return {
        "width": int(size.findtext("width")) if size is not None else None,
        "height": int(size.findtext("height")) if size is not None else None,
        "objects": objects,
    }


# ── file-size probe on the zip listing (no image read) ──────────────────


def size_probe(sizes: list[int], labels: list[int], *, seed: int = SEED) -> dict[str, Any]:
    """Can the source PNG's byte size alone predict the label? Depth-4 tree, stratified 5-fold CV.

    Each image is one person, so folds over images are folds over people.
    """
    import numpy as np  # noqa: PLC0415
    from sklearn.metrics import roc_auc_score  # noqa: PLC0415
    from sklearn.model_selection import StratifiedKFold, cross_val_predict  # noqa: PLC0415
    from sklearn.tree import DecisionTreeClassifier  # noqa: PLC0415

    X = np.asarray(sizes, dtype=np.float64).reshape(-1, 1)
    y = np.asarray(labels, dtype=np.int64)
    if len(set(y.tolist())) != 2:
        raise ValueError("size_probe needs both labels")
    cv = StratifiedKFold(n_splits=5, shuffle=True, random_state=seed)
    tree = DecisionTreeClassifier(max_depth=4, random_state=0)
    proba = cross_val_predict(tree, X, y, cv=cv, method="predict_proba")[:, 1]
    pred = (proba >= 0.5).astype(np.int64)
    majority = float(max((y == 0).mean(), (y == 1).mean()))
    acc = float((pred == y).mean())
    tpr = float(((pred == 1) & (y == 1)).sum() / max(1, (y == 1).sum()))
    tnr = float(((pred == 0) & (y == 0)).sum() / max(1, (y == 0).sum()))
    raw = float(roc_auc_score(y, X[:, 0]))
    by_label = {
        str(k): {"n": int((y == k).sum()), "min": int(X[y == k, 0].min()), "median": float(np.median(X[y == k, 0])), "max": int(X[y == k, 0].max())}
        for k in (0, 1)
    }
    return {
        "images": int(len(y)),
        "positives": int((y == 1).sum()),
        "majorityRate": round(majority, 4),
        "cvAccuracy": round(acc, 4),
        "cvBalancedAccuracy": round((tpr + tnr) / 2, 4),
        "cvAuroc": round(float(roc_auc_score(y, proba)), 4),
        "rawSizeAuroc": round(max(raw, 1 - raw), 4),
        "rawSizeAurocDirection": "larger files are more often positive" if raw >= 0.5 else "smaller files are more often positive",
        "aboveMajority": bool(acc > majority),
        "aboveMajorityByGateMargin": bool(acc > majority + GATE_MARGIN),
        "bytesByLabel": by_label,
    }


def _write_check(name: str, data: dict[str, Any], root: str | Path | None) -> Path:
    out = checks_dir(SLUG, root) / name
    out.parent.mkdir(parents=True, exist_ok=True)
    tmp = out.with_name(out.name + ".tmp")
    with tmp.open("w", encoding="utf-8", newline="\n") as f:
        f.write(json.dumps(data, indent=2) + "\n")
    tmp.replace(out)
    return out


def _metadata(rz: Any) -> tuple[dict[str, dict[str, Any]], dict[str, list[str]], dict[str, Any], dict[str, bytes]]:
    """Read and check the lists and COCO files; (records, drops, summary, raw metadata members)."""
    names = [ROOT_DIR + p for p in (README, *LIST_FILES.values(), *COCO_FILES.values())]
    meta = {m.name[len(ROOT_DIR) :]: data for m, data in rz.iter_read(names)}
    lists = {part: parse_list(meta[p].decode("utf-8"), part) for part, p in LIST_FILES.items()}
    coco = {part: parse_coco(json.loads(meta[p].decode("utf-8")), part) for part, p in COCO_FILES.items()}
    records, drops = build_records(lists, coco)
    summary = summarise(records, drops, coco)
    return records, drops, summary, meta


def listing_probe(args: argparse.Namespace) -> int:
    """Before any image is read: can the PNG byte size in the zip's central directory predict the label?

    Reads the central directory and the lists and COCO files into memory only
    (guard=False: about 5 MB, nothing stored); writes checks/listing-probe.json.
    Image size: the JSON gives every image as 512x512, so it cannot predict the label.
    Mode and bit depth are only known once the images are read (--probe after the ingest).
    """
    cfg = load_dataset_config(SLUG) or {}
    src = next(s for s in cfg["sources"] if s["id"] == SOURCE_ID)
    zf = src["files"][0]
    log = FetchLog.for_label(LOG_LABEL)
    with RemoteZip(zf["url"], log=log, why=f"{ZIP_NAME}: central directory, lists and COCO JSON in memory (listing probe)", guard=False) as rz:
        if rz.size != int(zf["bytes"]):
            raise MetadataError(f"{ZIP_NAME} is {rz.size:,} bytes on the server, the config says {zf['bytes']:,}")
        records, drops, summary, _ = _metadata(rz)
        check_expected(summary, cfg.get("expected") or {})
        size_of = {m.name: m.file_size for m in rz.members}
    main = [r for r in records.values() if r["source"] == SOURCE_ID]
    tb_and_sick = [r for r in records.values() if r["label"] == 1 or r["source"] == SICK_SOURCE_ID]
    result = {
        "slug": SLUG,
        "what": "file size of the source PNG (zip central directory) against the label, before any image is read; stratified 5-fold CV of a depth-4 tree; each image is one person",
        "summary": summary,
        "tbVsHealthy": size_probe([size_of[r["member"]] for r in main], [r["label"] for r in main]),
        "tbVsSickNonTb": size_probe([size_of[r["member"]] for r in tb_and_sick], [r["label"] for r in tb_and_sick]),
        "imageSize": "every image is 512x512 in the COCO JSON and README, so image size cannot predict the label",
        "modeAndBits": "not known before the images are read; see checks/metadata-probe.json (--probe) after the ingest",
    }
    out = _write_check("listing-probe.json", result, args.data_root)
    log.command(
        "python ml/scripts/ingest/tuberculosis.py --listing-probe",
        "metadata-only probe from the zip listing (file size), before any image read",
        f"TB vs healthy: CV accuracy {result['tbVsHealthy']['cvAccuracy']} vs majority {result['tbVsHealthy']['majorityRate']}, AUROC {result['tbVsHealthy']['cvAuroc']}; written to {out}",
    )
    print(json.dumps(result, indent=1))
    return 0


# ── ingest ──────────────────────────────────────────────────────────────


def images_to_save(expected: dict[str, Any], *, no_sick: bool, already: int = 0) -> int:
    """How many processed images this run still has to write (for the disk preflight)."""
    n = int(expected.get("positive", 0)) + int(expected.get("negative", 0)) + (0 if no_sick else int(expected.get("sickExternal", 0)))
    return max(0, n - already)


def preflight(args: argparse.Namespace) -> int:
    """Refuse (DiskGuardError) before anything is created when the output would break the 1.5 GiB floor."""
    cfg = load_dataset_config(SLUG) or {}
    mpath = manifest_csv_path(SLUG, args.data_root)
    already = len(read_manifest(mpath)) if (args.resume and mpath.exists()) else 0
    n = images_to_save(cfg.get("expected") or {}, no_sick=args.no_sick, already=already)
    return ensure_free(n * EST_SAVED_BYTES, step=f"the {SLUG} ingest: about {n} images still to save at about {EST_SAVED_BYTES:,} bytes each")


def ingest(args: argparse.Namespace) -> int:
    t0 = time.time()
    free = preflight(args)
    print(f"preflight: {free:,} bytes free on C:, enough for the estimate above the 1.5 GiB floor", flush=True)
    with Ingest(SLUG, log_label=LOG_LABEL, resume=args.resume, root=args.data_root) as job:
        src = job.source(SOURCE_ID)
        zf = src["files"][0]
        rz = job.remote_zip(zf["url"], why=f"{ZIP_NAME}: lists, COCO JSON and the listed tb, health (and sick) members by Range requests; never saved", expected_size=int(zf["bytes"]))
        if not isinstance(rz, RemoteZip) or rz.size != int(zf["bytes"]):
            raise MetadataError(f"{ZIP_NAME}: expected Range reads of {zf['bytes']:,} bytes")
        n_files = sum(1 for m in rz.members if not m.is_dir)
        if n_files != int(zf["fileMembers"]):
            raise MetadataError(f"{ZIP_NAME} holds {n_files} file members, the config says {zf['fileMembers']}")

        # 1. Labels and groups from the lists and COCO files.
        records, drops, summary, meta = _metadata(rz)
        check_expected(summary, job.config.get("expected") or {})
        print(f"metadata: {json.dumps(summary)}", flush=True)
        job.log.command(
            "parse lists/TBX11K_train.txt, TBX11K_val.txt and annotations/json/TBX11K_train.json, TBX11K_val.json (in ingest/tuberculosis.py)",
            "labels and groups from the dataset's own files",
            f"{summary['positive']} TB, {summary['negative']} healthy, {summary['sickExternal']} sick but non-TB, {summary['uncertainDropped']} uncertain dropped; types {summary['tbTypesByList']}",
        )
        for reason, names in sorted(drops.items()):
            job.drop(reason, n=len(names), example=", ".join(names[:3]))
        readme_sha = hashlib.sha256(meta[README]).hexdigest()

        # 2. The XML of every TB image without a JSON box: why it has none.
        in_zip = set(rz.namelist())
        missing = sorted(r["member"] for r in records.values() if r["member"] not in in_zip)
        if missing:
            raise MetadataError(f"{len(missing)} listed images are not in {ZIP_NAME}: {missing[:5]}")
        nobox = sorted(n for n, r in records.items() if r["extra"]["tb_type"] == NO_BOX)
        xml_members = {f"{ROOT_DIR}{XML_DIR}{PurePosixPath(n).stem}.xml": n for n in nobox}
        present = [x for x in xml_members if x in in_zip]
        xml_info = {xml_members[m.name]: parse_xml(data) for m, data in rz.iter_read(present)}
        for n in nobox:
            info = xml_info.get(n)
            objs = ", ".join(f"{o['name']} difficult={o['difficult']} box={o['box']}" for o in (info or {}).get("objects", [])) or "no object"
            job.note(f"{n}: TB folder, no box in the COCO JSON; its XML ({'present' if info else 'absent'}) holds: {objs}; kept as positive (tb_type {NO_BOX})")

        # 3. The images: TB and healthy first, then sick but non-TB (external).
        by_member = {r["member"]: r for r in records.values()}
        offset = {m.name: m.offset for m in rz.members}
        main = sorted((r["member"] for r in records.values() if r["source"] == SOURCE_ID and not job.has(r["rel"])), key=offset.__getitem__)
        sick_all = [r for r in records.values() if r["source"] == SICK_SOURCE_ID]
        if args.no_sick:
            job.drop(DROP_SICK, n=len(sick_all), example=", ".join(sorted(r["rel"] for r in sick_all)[:3]))
            sick: list[str] = []
        else:
            sick = sorted((r["member"] for r in sick_all if not job.has(r["rel"])), key=offset.__getitem__)

        done = 0
        for phase, wanted in (("TB and healthy", main), ("sick but non-TB", sick)):
            if not wanted:
                continue
            ensure_free(len(wanted) * EST_SAVED_BYTES, step=f"saving about {len(wanted)} processed {phase} images (estimate {EST_SAVED_BYTES:,} bytes each)", path=job.writer.dir)
            print(f"{phase}: {len(wanted)} members to read; free {free_bytes():,} bytes", flush=True)
            job.log.command(f"read {len(wanted)} {phase} members of {ZIP_NAME} by Range", "the images", f"started; free {free_bytes():,} bytes")
            for member, data in rz.iter_read(wanted):
                rec = by_member[member.name]
                try:
                    pixels = load_pixels(data, name=member.name)
                except MaskImage as exc:
                    job.drop("segmentation mask (two pixel values or fewer)", example=f"{member.name}: {exc}")
                    continue
                except UnsupportedImage as exc:
                    job.drop("unreadable or flat image", example=f"{member.name}: {exc}")
                    continue
                job.add(
                    rec["rel"],
                    pixels,
                    source_member=f"{ZIP_NAME}:{member.name}",
                    group=rec["group"],
                    label=rec["label"],
                    extra={**rec["extra"], "source_bytes": member.file_size, "source_sha256": hashlib.sha256(data).hexdigest()},
                    source=rec["source"],
                )
                done += 1
                if done % PROGRESS_EVERY == 0:
                    rate = done / max(1e-6, time.time() - t0)
                    print(f"  {done} images this run ({rate:.1f}/s, {rz.bytes_fetched / 1e6:,.0f} MB fetched); kept {dict(job.kept)}; free {free_bytes():,}", flush=True)
            job.log.command(f"read {phase} members", "the images", f"done; {rz.bytes_fetched:,} bytes fetched so far in {rz.requests} requests; free {free_bytes():,}")

        # 4. What the saved images look like, by label and source (from the manifest, so a resumed run is complete).
        job.writer.close()
        rows = read_manifest(manifest_csv_path(SLUG, args.data_root))
        key = lambda r: f"{r['extra'].get('source')}|{r['label']}"  # noqa: E731
        geometry = Counter(f"{key(r)}|{r['extra'].get('source_width')}x{r['extra'].get('source_height')}|{r['extra'].get('source_mode')}|{r['extra'].get('source_bits')}bit" for r in rows)
        saved = Counter(f"{key(r)}|{r['width']}x{r['height']}|{r['mode']}" for r in rows)
        rules = Counter(f"{key(r)}|{r['extra'].get('window_rule')}" for r in rows)
        bytes_by: dict[str, list[int]] = defaultdict(list)
        saved_by: dict[str, list[int]] = defaultdict(list)
        for r in rows:
            bytes_by[key(r)].append(int(r["extra"].get("source_bytes", 0)))
            saved_by[key(r)].append(int(r["bytes"]))

        def stats(v: list[int]) -> dict[str, float]:
            return {"n": len(v), "min": min(v), "median": statistics.median(v), "max": max(v)}

        src_dupes = defaultdict(list)
        out_dupes = defaultdict(list)
        for r in rows:
            src_dupes[r["extra"].get("source_sha256")].append((r["path"], r["label"]))
            out_dupes[r["sha256"]].append((r["path"], r["label"]))
        src_sets = [v for v in src_dupes.values() if len(v) > 1]
        out_sets = [v for v in out_dupes.values() if len(v) > 1]
        cross_label = [v for v in out_sets if len({y for _, y in v}) > 1]
        kept = {r["source_member"].split(":", 1)[1] for r in rows}
        not_kept = sorted(m for m in by_member if m not in kept and (not args.no_sick or by_member[m]["source"] == SOURCE_ID))
        job.note(f"listed images missing from the manifest after the run (dropped as unreadable, or not reached): {len(not_kept)} {not_kept[:10]}")
        job.note(f"byte-identical source PNGs: {len(src_sets)} set(s) {src_sets[:10]}; byte-identical saved images: {len(out_sets)} set(s), {len(cross_label)} with different labels")
        s = summary
        out = job.finish(
            verified={
                "labels": (
                    f"{LIST_FILES['train']} and {LIST_FILES['val']} (kept images per list {s['listedImages']}, disjoint, every line under tb/, health/ or sick/) "
                    f"against {COCO_FILES['train']} and {COCO_FILES['val']} (the same images; categories exactly 1 ActiveTuberculosis, "
                    "2 ObsoletePulmonaryTuberculosis, 3 PulmonaryTuberculosis, read as active, latent and unknown TB from "
                    "code/make_json_anno.py): every tb image has category 1 and/or 2 boxes except "
                    f"{len(nobox)} with none, no healthy or sick image has a box, category 3 occurs {s['uncertainDropped']} times. "
                    f"tb -> 1 ({s['positive']}), health -> 0 ({s['negative']}), sick -> 0 of tbx11k-sick, external ({s['sickExternal']}). "
                    f"TB types by list: {s['tbTypesByList']}; the paper's Table 2 gives train active 473, latent 104, both 23 and val 157, 36, 7."
                ),
                "group": (
                    "TBX11K_CVPR2020.pdf section 3.1.2: 'each X-ray belongs to a unique person'; the COCO image entries hold no patient "
                    f"field (id, file_name, width, height and one common date_captured). Group = tbx11k-<file stem>; {s['groups']} groups for "
                    f"{s['positive'] + s['negative'] + s['sickExternal']} images, every stem unique across folders and lists."
                ),
            },
            extra={
                "metadataSummary": summary,
                "readmeSha256": readme_sha,
                "zip": {"url": zf["url"], "bytes": rz.size, "fileMembers": n_files, "lastModified": zf.get("lastModified")},
                "noJsonBoxXml": xml_info,
                "sourceGeometryByLabel": dict(sorted(geometry.items())),
                "savedGeometryByLabel": dict(sorted(saved.items())),
                "windowRuleByLabel": dict(sorted(rules.items())),
                "sourceBytesByLabel": {k: stats(v) for k, v in sorted(bytes_by.items())},
                "savedBytesByLabel": {k: stats(v) for k, v in sorted(saved_by.items())},
                "duplicateSourcePngSets": src_sets[:50],
                "duplicateSavedImageSets": out_sets[:50],
                "duplicateSavedImageSetsWithDifferentLabels": len(cross_label),
                "sickIncluded": not args.no_sick,
            },
        )
    print(f"source.json: {out}")
    print(f"kept: {dict(job.kept)} dropped: {dict(job.dropped)}")
    print(f"source geometry by label: {dict(geometry)}")
    print(f"saved geometry by label: {dict(saved)}")
    print(f"free bytes after: {free_bytes():,}; elapsed {time.time() - t0:.1f} s")
    return 0


# ── metadata-only probe on the split ────────────────────────────────────

FILE_FEATURES = ("source_bytes", "source_width", "source_height", "source_bits", "source_rgb", "saved_bytes", "saved_width", "saved_height")
GEOMETRY_FEATURES = ("source_width", "source_height", "source_bits", "source_rgb", "saved_width", "saved_height")
SIZE_FEATURES = ("source_bytes", "saved_bytes")
SOURCE_BYTES_FEATURES = ("source_bytes",)
SAVED_BYTES_FEATURES = ("saved_bytes",)
# Probe families, named as compute_baselines.FAMILY_VISIBILITY_GENERIC names them (the text before
# " (" is the family's short name, so compute_baselines.py can record this file as a Phase 4b probe
# without a slug entry). savedBytes is the one file fact of the processed image the model receives,
# so it counts toward the Phase 4c bar; the other families hold the source file's bytes or the
# (constant) geometry and mode, which the sidecar never receives: recorded beside the bar.
PROBE_FAMILIES = (
    ("fileSizeImageSizeMode (source PNG bytes, source and saved geometry, bit depth and mode: every file fact in manifest.csv)", FILE_FEATURES),
    ("sourceSizeAndMode (source and saved geometry, bit depth and mode, no byte sizes)", GEOMETRY_FEATURES),
    ("fileBytes (source PNG bytes and saved PNG bytes)", SIZE_FEATURES),
    ("sourceFileBytes (source PNG bytes only, which the model never receives)", SOURCE_BYTES_FEATURES),
    ("savedBytes (saved PNG bytes only: the compressibility of the pixels the model receives)", SAVED_BYTES_FEATURES),
)
VISIBLE_FAMILY_PREFIX = "savedBytes"


def file_features(row: dict[str, Any]) -> dict[str, float]:
    """File and image metadata of one manifest row: no pixel values, no label."""
    e = row["extra"]
    return {
        "source_bytes": float(e["source_bytes"]),
        "source_width": float(e["source_width"]),
        "source_height": float(e["source_height"]),
        "source_bits": float(e["source_bits"]),
        "source_rgb": 1.0 if str(e.get("source_mode")) in ("RGB", "RGBA", "P", "CMYK") else 0.0,
        "saved_bytes": float(row["bytes"]),
        "saved_width": float(row["width"]),
        "saved_height": float(row["height"]),
    }


def _tree_probe(X_tr: Any, y_tr: Any, g_tr: Any, X_ho: Any, y_ho: Any) -> dict[str, Any]:
    """A depth-4 tree fitted on the training rows only, scored on the hold-out; plus grouped 5-fold CV on training."""
    import numpy as np  # noqa: PLC0415
    from sklearn.metrics import roc_auc_score  # noqa: PLC0415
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
        "holdout": {
            "auroc": round(float(roc_auc_score(y_ho, proba)), 4) if len(set(y_ho.tolist())) == 2 else None,
            "accuracy": round(acc, 4),
            "balancedAccuracy": round((tpr + tnr) / 2, 4),
            "majorityRate": round(majority, 4),
            "aboveMajority": bool(acc > majority),
            "aboveMajorityByGateMargin": bool(acc > majority + GATE_MARGIN),
        },
        "trainGroupedCvAccuracy": round(float(np.mean(cv)), 4),
        "trainMajorityRate": round(float(max((y_tr == 0).mean(), (y_tr == 1).mean())), 4),
    }


def probe(root: str | Path | None = None) -> dict[str, Any]:
    """Can file size, image size or mode predict the label above the majority rate? Writes checks/metadata-probe.json.

    Only metadata from manifest.csv (no pixel values). Depth-4 trees are fitted on the
    training rows of split.csv and scored on the hold-out; external rows are left out.
    The file is bound to split.csv and manifest.csv by their SHA-256 and holds one entry
    per PROBE_FAMILIES family under "probes", each with its hold-out AUROC and accuracy,
    plus strongestHoldoutBaseline: the shape compute_baselines.py records as a Phase 4b
    probe file (its savedBytes family counts toward the bar, the others are recorded as
    facts the model never sees).
    """
    from datetime import datetime, timezone  # noqa: PLC0415

    import numpy as np  # noqa: PLC0415

    from imaging_metrics import file_sha256  # noqa: PLC0415

    mpath, spath = manifest_csv_path(SLUG, root), split_csv_path(SLUG, root)
    rows = {r["path"]: r for r in read_manifest(mpath)}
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

    y_ho = labels(ho)
    majority = round(float(max((y_ho == 0).mean(), (y_ho == 1).mean())), 4) if len(y_ho) else None
    probes: dict[str, Any] = {}
    for name, cols in PROBE_FAMILIES:
        probes[name] = {"features": list(cols), **_tree_probe(matrix(tr, cols), labels(tr), groups(tr), matrix(ho, cols), y_ho)}
    strongest = max(probes, key=lambda k: (probes[k]["holdout"]["auroc"] or 0.0, k))
    visible = next(k for k in probes if k.startswith(VISIBLE_FAMILY_PREFIX))
    composition: dict[str, Any] = {}
    for part, items in (("train", tr), ("holdout", ho)):
        c: Counter = Counter()
        for r, y, _ in items:
            c[f"{y}|{r['extra'].get('tb_type')}"] += 1
            c[f"{y}|list={r['extra'].get('tbx11k_list')}"] += 1
            c[f"{y}|mode={r['extra'].get('source_mode')}|{r['extra'].get('source_bits')}bit"] += 1
        composition[part] = dict(sorted(c.items()))
    fm, sv = probes[strongest]["holdout"], probes[visible]["holdout"]
    result: dict[str, Any] = {
        "slug": SLUG,
        "what": "metadata-only probe on the binding split: can file size, image size or mode predict TB vs healthy? manifest.csv fields only, no pixel values",
        "method": (
            "one depth-4 decision tree (scikit-learn, random_state 0) per family, fitted on the train rows of split.csv and scored once on the "
            "hold-out rows (external rows left out); trainGroupedCvAccuracy is 5-fold GroupKFold over the split.csv clusters of the train rows; "
            "the hold-out chooses nothing. Family names follow compute_baselines.FAMILY_VISIBILITY_GENERIC."
        ),
        "checkedAt": datetime.now(tz=timezone.utc).isoformat(timespec="seconds"),
        "splitSha256": file_sha256(spath),
        "manifestSha256": file_sha256(mpath),
        "trainImages": len(tr),
        "holdoutImages": len(ho),
        "externalImages": len(parts["external"]),
        "holdoutMajorityRate": majority,
        "probes": probes,
        "constantFeatures": [n for n in FILE_FEATURES if len(set(matrix(tr + ho, (n,))[:, 0].tolist())) == 1],
        "composition": composition,
        "strongestHoldoutBaseline": {"probe": strongest, "auroc": fm["auroc"], "accuracy": fm["accuracy"], "visibleToModel": strongest.startswith(VISIBLE_FAMILY_PREFIX)},
        "strongestVisibleToModel": {"probe": visible, "auroc": sv["auroc"], "accuracy": sv["accuracy"]},
    }
    result["answer"] = (
        f"{strongest.split(' (', 1)[0]} gives a hold-out accuracy of {fm['accuracy']:.4f} against a majority rate of {fm['majorityRate']:.4f} "
        f"(AUROC {fm['auroc']}); "
        + ("above the majority rate" if fm["aboveMajority"] else "not above the majority rate")
        + ("; beyond the 10-point gate margin" if fm["aboveMajorityByGateMargin"] else "; within the 10-point gate margin")
        + f". The saved PNG's bytes alone, the one file fact the model receives, reach accuracy {sv['accuracy']:.4f} (AUROC {sv['auroc']}); "
        f"constant features: {', '.join(result['constantFeatures']) or 'none'}."
    )
    result["written"] = str(_write_check("metadata-probe.json", result, root))
    return result


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Ingest TBX11K (train and val lists) into the tuberculosis data folder")
    ap.add_argument("--resume", action="store_true", help="continue an earlier run's manifest")
    ap.add_argument("--data-root", default=None, help="default: IMAGING_DATA_ROOT or C:\\SoftWellnessData")
    ap.add_argument("--no-sick", action="store_true", help="leave out the sick-but-non-TB external set (only count it)")
    mode = ap.add_mutually_exclusive_group()
    mode.add_argument("--listing-probe", action="store_true", help="no images: file-size probe from the zip listing (checks/listing-probe.json)")
    mode.add_argument("--probe", action="store_true", help="no ingest: metadata-only probe on the split (checks/metadata-probe.json)")
    args = ap.parse_args(argv)
    try:
        if args.listing_probe:
            return listing_probe(args)
        if args.probe:
            print(json.dumps(probe(args.data_root), indent=1))
            return 0
        return ingest(args)
    except DiskGuardError as exc:
        FetchLog.for_label(LOG_LABEL).command(f"python ml/scripts/ingest/{SLUG}.py {' '.join(argv or sys.argv[1:])}".strip(), "ingest", f"REFUSED by the disk guard: {exc}")
        print(f"ingest REFUSED for {SLUG}: {exc}", file=sys.stderr)
        return 3


if __name__ == "__main__":
    sys.exit(main())

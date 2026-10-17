#!/usr/bin/env python3
"""Ingest HAM10000 (Harvard Dataverse doi:10.7910/DVN/DBW86T) into <root>/imaging/skin-cancer/.

Task: malignant (melanoma or basal cell carcinoma, 1) vs benign (0) skin lesion on a
dermoscopy image. The split is by lesion, not by patient: HAM10000 has no patient key.

This builds replacement data only. The served skin-cancer model (Hemg) and its
data/imaging-test outputs are not touched; nothing here writes inside the repository
except the Phase 4 log.

What this script reads, and why:
  * the Dataverse dataset JSON (fileListUrl): the file ids, sizes and md5 must still
    match ml/datasets/skin-cancer.json before anything else is fetched.
  * HAM10000_metadata (file 4338392, ?format=original: the uploaded CSV, 690,218
    bytes), downloaded whole into <root>/_tmp/skin-cancer/ with its size and the
    published md5 checked, parsed, and deleted. The published md5 belongs to the
    original CSV, not to Dataverse's ingested .tab copy.
  * HAM10000_images_part_1.zip and part_2.zip (1.37 GB and 1.40 GB): never saved.
    The central directories are read with HTTP Range requests, then only the members
    of kept images (akiec is never fetched), adjacent members coalesced into requests
    of at most 64 MiB; each member is checked against its CRC-32 and size.

Labels and groups come from the metadata's own columns (lesion_id, image_id, dx,
dx_type, age, sex, localization, dataset):
  * label: dx "mel" or "bcc" -> 1; "nv", "bkl", "df" or "vasc" -> 0; "akiec" dropped
    (pre-malignant; the plan keeps it out unless the app says "malignant or
    pre-malignant"). The mapping is read from the labels block of the dataset config,
    which must place each of the seven HAM10000 codes exactly once. Any other code
    stops the ingest (MetadataError).
  * group: lesion_id (HAM_ plus 7 digits). A lesion_id with two dx codes, an image_id
    listed twice, an image without a metadata row or a row without an image stops the
    ingest. This is a LESION-level group, not a patient-level one: one patient's
    other lesions can fall on the other side of the split.
  * extra per image: dx, dx_type (histo, follow_up, consensus, confocal), dataset (the
    acquisition source: vidir_molemax, vidir_modern, rosendahl, vienna_dias) and
    source_bytes (the size of the original JPEG member), so the checks can report the
    histopathology-confirmed share, per-source results and a file-size probe.

    python ml/scripts/ingest/skin-cancer.py            # fresh ingest
    python ml/scripts/ingest/skin-cancer.py --resume   # continue after an error
    python ml/scripts/split_grouped.py --slug skin-cancer
    python ml/scripts/check_duplicate_leakage.py --layout split --slug skin-cancer
    python ml/scripts/check_shortcut_leakage.py --layout split --slug skin-cancer
    python ml/scripts/ingest/skin-cancer.py --probe    # no ingest: metadata-only probe (checks/metadata-probe.json)
"""
from __future__ import annotations

import argparse
import csv
import io
import json
import re
import sys
import time
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from fetch_remote import free_bytes  # noqa: E402
from imaging_common import checks_dir, manifest_csv_path, read_split, split_csv_path  # noqa: E402
from imaging_ingest import Ingest  # noqa: E402
from imaging_process import read_manifest  # noqa: E402

SLUG = "skin-cancer"
LOG_LABEL = "ingest:skin-cancer"
SOURCE_ID = "ham10000"
METADATA_FILE = "HAM10000_metadata.tab"
ZIP_FILES = ("HAM10000_images_part_1.zip", "HAM10000_images_part_2.zip")

REQUIRED_COLUMNS = ("lesion_id", "image_id", "dx", "dx_type", "dataset")
HAM_DX = frozenset({"akiec", "bcc", "bkl", "df", "mel", "nv", "vasc"})
HAM_DX_TYPE = frozenset({"histo", "follow_up", "consensus", "confocal"})
IMAGE_ID_RE = re.compile(r"ISIC_\d{7}")
LESION_ID_RE = re.compile(r"HAM_\d{7}")
MEMBER_RE = re.compile(r"(ISIC_\d{7})\.jpg")
PROGRESS_EVERY = 500


class MetadataError(RuntimeError):
    """The dataset's own metadata contradicts what the plan and the config expect: stop, do not work around it."""


# ── labels and groups (pure functions, tested in ml/tests/test_ingest_skin_cancer.py) ──


def label_map(labels: dict[str, Any]) -> dict[str, int | None]:
    """dx code -> 1, 0 or None (dropped), from the config's labels block.

    Every HAM10000 code must be placed exactly once: a code missing from the config, a
    code the dataset does not have, or a code in two places stops the ingest.
    """
    pos = list(labels["positive"]["values"])
    neg = list(labels["negative"]["values"])
    drop = [v for d in labels.get("drop") or [] for v in d["values"]]
    placed = pos + neg + drop
    repeated = sorted(c for c, n in Counter(placed).items() if n > 1)
    if repeated:
        raise MetadataError(f"the config places these dx codes more than once: {repeated}")
    if set(placed) != HAM_DX:
        raise MetadataError(
            f"the config must place every HAM10000 dx code once; missing {sorted(HAM_DX - set(placed))}, "
            f"unknown {sorted(set(placed) - HAM_DX)}"
        )
    return {**{c: 1 for c in pos}, **{c: 0 for c in neg}, **{c: None for c in drop}}


def parse_metadata(text: str, mapping: dict[str, int | None]) -> dict[str, dict[str, Any]]:
    """HAM10000_metadata CSV -> {image_id: {"label", "group", "extra"}}; label None means dropped.

    Raises MetadataError on a missing column, a malformed image_id or lesion_id, an
    unknown dx or dx_type, a repeated image_id, or a lesion_id with two dx codes.
    """
    reader = csv.DictReader(io.StringIO(text.lstrip("\ufeff")))
    missing = [c for c in REQUIRED_COLUMNS if c not in (reader.fieldnames or [])]
    if missing:
        raise MetadataError(f"the metadata lacks the columns {missing}; found {reader.fieldnames}")
    out: dict[str, dict[str, Any]] = {}
    dx_of_lesion: dict[str, set[str]] = defaultdict(set)
    for n, r in enumerate(reader, start=2):
        image_id = (r["image_id"] or "").strip()
        lesion_id = (r["lesion_id"] or "").strip()
        dx = (r["dx"] or "").strip()
        dx_type = (r["dx_type"] or "").strip()
        if not IMAGE_ID_RE.fullmatch(image_id):
            raise MetadataError(f"metadata:{n}: image_id {image_id!r} is not ISIC_ plus 7 digits")
        if not LESION_ID_RE.fullmatch(lesion_id):
            raise MetadataError(f"metadata:{n}: lesion_id {lesion_id!r} is not HAM_ plus 7 digits")
        if dx not in mapping:
            raise MetadataError(f"metadata:{n}: dx {dx!r} is not one of the codes the config places ({sorted(mapping)})")
        if dx_type not in HAM_DX_TYPE:
            raise MetadataError(f"metadata:{n}: dx_type {dx_type!r} is not one of {sorted(HAM_DX_TYPE)}")
        if image_id in out:
            raise MetadataError(f"metadata:{n}: image_id {image_id} appears twice")
        dx_of_lesion[lesion_id].add(dx)
        out[image_id] = {
            "label": mapping[dx],
            "group": lesion_id,
            "extra": {"dx": dx, "dx_type": dx_type, "dataset": (r["dataset"] or "").strip()},
        }
    two = sorted(g for g, codes in dx_of_lesion.items() if len(codes) > 1)
    if two:
        raise MetadataError(f"{len(two)} lesion_id(s) carry two dx codes, so lesion-level labels contradict each other, e.g. {two[:5]}")
    return out


def classify_members(listings: dict[str, list[str]]) -> tuple[dict[str, tuple[str, str]], list[str]]:
    """({image_id: (zip name, member name)}, other members) over every zip; an image in two places stops the ingest."""
    images: dict[str, tuple[str, str]] = {}
    other: list[str] = []
    for zip_name, names in listings.items():
        for name in names:
            if name.endswith("/"):
                continue
            m = MEMBER_RE.fullmatch(name)
            if not m:
                other.append(f"{zip_name}:{name}")
                continue
            if m.group(1) in images:
                raise MetadataError(f"{m.group(1)} is in {images[m.group(1)][0]} and in {zip_name}")
            images[m.group(1)] = (zip_name, name)
    return images, other


def check_join(meta: dict[str, dict[str, Any]], images: dict[str, tuple[str, str]]) -> None:
    """Every metadata row has exactly one image and every image has a row."""
    no_image = sorted(set(meta) - set(images))
    no_row = sorted(set(images) - set(meta))
    if no_image or no_row:
        raise MetadataError(
            f"images and metadata disagree: {len(no_image)} rows without an image (e.g. {no_image[:5]}), "
            f"{len(no_row)} images without a row (e.g. {no_row[:5]})"
        )


def summarise(meta: dict[str, dict[str, Any]]) -> dict[str, Any]:
    """Counts from the metadata alone: images and lesions per label, dx, dx_type and source by label."""

    def key(rec: dict[str, Any]) -> str:
        return "dropped" if rec["label"] is None else str(rec["label"])

    lesions_by: dict[str, set[str]] = defaultdict(set)
    datasets_of_lesion: dict[str, set[str]] = defaultdict(set)
    for rec in meta.values():
        lesions_by[key(rec)].add(rec["group"])
        datasets_of_lesion[rec["group"]].add(rec["extra"]["dataset"])
    images = Counter(key(r) for r in meta.values())
    histo = {
        y: round(sum(1 for r in meta.values() if key(r) == y and r["extra"]["dx_type"] == "histo") / images[y], 4) if images[y] else None
        for y in ("0", "1")
    }
    return {
        "metadataRows": len(meta),
        "lesions": len({r["group"] for r in meta.values()}),
        "images": {y: images[y] for y in ("0", "1", "dropped")},
        "lesionsWithLabel": {y: len(lesions_by[y]) for y in ("0", "1", "dropped")},
        "dx": dict(sorted(Counter(r["extra"]["dx"] for r in meta.values()).items())),
        "dxTypeByLabel": {f"{k[0]}|{k[1]}": n for k, n in sorted(Counter((key(r), r["extra"]["dx_type"]) for r in meta.values()).items())},
        "datasetByLabel": {f"{k[0]}|{k[1]}": n for k, n in sorted(Counter((key(r), r["extra"]["dataset"]) for r in meta.values()).items())},
        "histoShareByLabel": histo,
        "lesionsInTwoDatasets": sum(1 for v in datasets_of_lesion.values() if len(v) > 1),
        "imagesPerLesion": {str(k): v for k, v in sorted(Counter(Counter(r["group"] for r in meta.values()).values()).items())},
    }


def check_expected(summary: dict[str, Any], expected: dict[str, Any]) -> None:
    """Stop when the metadata no longer holds the rows, lesions and classes counted on 2026-10-08."""
    got = {
        "metadataRows": summary["metadataRows"],
        "lesions": summary["lesions"],
        "images": summary["images"]["0"] + summary["images"]["1"],
        "positiveImages": summary["images"]["1"],
        "negativeImages": summary["images"]["0"],
        "droppedImages": summary["images"]["dropped"],
    }
    wrong = {k: (got[k], expected[k]) for k in got if k in expected and got[k] != expected[k]}
    if wrong:
        raise MetadataError(f"counts differ from ml/datasets/{SLUG}.json expected (got, expected): {wrong}")


def verify_record(record: dict[str, Any], files: list[dict[str, Any]]) -> dict[str, Any]:
    """The Dataverse record must still publish every needed file with the id, name, size and md5 of the config."""
    data = record.get("data") or {}
    version = data.get("latestVersion") or {}
    published = {int(f["dataFile"]["id"]): f["dataFile"] for f in version.get("files") or []}
    for f in files:
        if not f.get("needed"):
            continue
        pub = published.get(int(f["dataverseFileId"]))
        if pub is None:
            raise MetadataError(f"the Dataverse record no longer lists file {f['dataverseFileId']} ({f['name']})")
        got = (pub.get("filename"), int(pub.get("filesize") or -1), (pub.get("md5") or (pub.get("checksum") or {}).get("value")))
        want = (f["name"], int(f["bytes"]), f["md5"])
        if got != want:
            raise MetadataError(f"{f['name']} changed on Dataverse: {got}, the config says {want}")
    return {
        "version": f"{version.get('versionNumber')}.{version.get('versionMinorNumber')}",
        "state": version.get("versionState"),
        "releaseTime": version.get("releaseTime"),
        "termsOfUseStart": " ".join(re.sub(r"<[^>]+>", " ", (version.get("termsOfUse") or "")[:200]).split())[:90],
    }


# ── ingest ──────────────────────────────────────────────────────────────


def ingest(args: argparse.Namespace) -> int:
    t0 = time.time()
    with Ingest(SLUG, log_label=LOG_LABEL, resume=args.resume, root=args.data_root) as job:
        src = job.source(SOURCE_ID)
        files = {f["name"]: f for f in src["files"]}
        mapping = label_map(job.config["labels"])

        # 1. The record must still publish the files this config describes.
        r = job.session.get(src["fileListUrl"], timeout=60)
        r.raise_for_status()
        job.log.download(src["fileListUrl"], len(r.content), "Dataverse dataset JSON: file ids, sizes and md5", f"HTTP {r.status_code}")
        record = verify_record(r.json(), list(files.values()))
        job.note(f"Dataverse version {record['version']} ({record['state']}, released {record['releaseTime']}); terms: {record['termsOfUseStart']}")

        # 2. The metadata: the original CSV, whole, size and md5 checked, then deleted.
        mf = files[METADATA_FILE]
        mpath = job.download(
            mf["url"],
            "HAM10000_metadata.csv",
            why="HAM10000 metadata (original CSV): dx labels, lesion_id groups, dx_type, dataset",
            expected_size=int(mf["originalBytes"]),
            checksum=("md5", mf["md5"]),
        )
        meta = parse_metadata(mpath.read_bytes().decode("utf-8"), mapping)
        job.discard(mpath)
        summary = summarise(meta)
        check_expected(summary, job.config.get("expected") or {})
        print(f"metadata: {summary['metadataRows']} rows, {summary['lesions']} lesions, images {summary['images']}", flush=True)

        # 3. The archive listings (central directories only).
        zips = {}
        for name in ZIP_FILES:
            zips[name] = job.remote_zip(files[name]["url"], why=f"{name}: kept images only, by Range requests", expected_size=int(files[name]["bytes"]))
            if int(zips[name].size) != int(files[name]["bytes"]):
                raise MetadataError(f"{name} is {zips[name].size:,} bytes on the server, the config says {files[name]['bytes']:,}")
            n_members = len([m for m in zips[name].members if not m.is_dir])
            if n_members != int(files[name]["members"]):
                raise MetadataError(f"{name} holds {n_members} members, the config says {files[name]['members']}")
        images, other = classify_members({name: z.namelist() for name, z in zips.items()})
        if other:
            raise MetadataError(f"archive members that are not ISIC_nnnnnnn.jpg images: {other[:10]}")
        check_join(meta, images)

        dropped_ids = sorted(i for i, rec in meta.items() if rec["label"] is None)
        job.drop(
            "dx akiec (actinic keratoses / intraepithelial carcinoma, pre-malignant): excluded by the plan, member never fetched",
            n=len(dropped_ids),
            example=", ".join(dropped_ids[:3]),
        )

        # 4. The kept images, member by member.
        done = 0
        for name, z in zips.items():
            wanted = sorted(
                member
                for image_id, (zip_name, member) in images.items()
                if zip_name == name and meta[image_id]["label"] is not None and not job.has(f"{image_id}.jpg")
            )
            print(f"{name}: {len(wanted)} members to read; free {free_bytes():,} bytes", flush=True)
            for member, data in z.iter_read(wanted):
                image_id = MEMBER_RE.fullmatch(member.name).group(1)
                rec = meta[image_id]
                job.add_file(
                    f"{image_id}.jpg",
                    data,
                    name=member.name,
                    source_member=f"{name}:{member.name}",
                    group=rec["group"],
                    label=rec["label"],
                    extra={**rec["extra"], "source_bytes": member.file_size},
                    source=SOURCE_ID,
                )
                done += 1
                if done % PROGRESS_EVERY == 0:
                    rate = done / max(1e-6, time.time() - t0)
                    print(f"  {done} images this run ({rate:.1f}/s); kept {dict(job.kept)}; free {free_bytes():,}", flush=True)

        # 5. What the saved images look like, by label (from the manifest, so a resumed run is complete).
        job.writer.close()
        rows = read_manifest(manifest_csv_path(SLUG, args.data_root))
        geometry = Counter(
            (r["label"], r["extra"].get("source_width"), r["extra"].get("source_height"), r["extra"].get("source_mode")) for r in rows
        )
        saved = Counter((r["label"], r["width"], r["height"], r["mode"]) for r in rows)
        geometry_by_label = {f"{k[0]}|{k[1]}x{k[2]}|{k[3]}": n for k, n in sorted(geometry.items(), key=str)}
        saved_by_label = {f"{k[0]}|{k[1]}x{k[2]}|{k[3]}": n for k, n in sorted(saved.items(), key=str)}
        kept_ids = {Path(r["path"]).stem for r in rows}
        missing = sorted(i for i, rec in meta.items() if rec["label"] is not None and i not in kept_ids)
        job.note(f"kept images missing from the manifest after the run (dropped as unreadable, or not reached): {len(missing)} {missing[:10]}")

        s = summary
        out = job.finish(
            verified={
                "labels": (
                    f"HAM10000_metadata (original CSV, md5 {mf['md5']}) column dx: exactly the seven codes "
                    f"{', '.join(f'{k} {v:,}' for k, v in s['dx'].items())}; mel+bcc -> 1 ({s['images']['1']:,} images), "
                    f"nv+bkl+df+vasc -> 0 ({s['images']['0']:,}), akiec dropped ({s['images']['dropped']:,}); the code meanings "
                    "are those of the Dataverse description. Histopathology-confirmed share (dx_type histo): "
                    f"positive {s['histoShareByLabel']['1']}, negative {s['histoShareByLabel']['0']}."
                ),
                "group": (
                    f"column lesion_id: {s['lesions']:,} values for {s['metadataRows']:,} images (1 to "
                    f"{max(int(k) for k in s['imagesPerLesion'])} images per lesion); no lesion_id carries two dx codes; "
                    f"{s['lesionsWithLabel']['1']:,} positive and {s['lesionsWithLabel']['0']:,} negative lesions kept. There is "
                    "no patient column, so the groups are LESION-level, not patient-level."
                ),
            },
            extra={
                "metadataSummary": summary,
                "sourceGeometryByLabel": geometry_by_label,
                "savedGeometryByLabel": saved_by_label,
                "dataverse": record,
            },
        )
    print(f"source.json: {out}")
    print(f"kept: {dict(job.kept)} dropped: {dict(job.dropped)}")
    print(f"source geometry by label: {geometry_by_label}")
    print(f"saved geometry by label: {saved_by_label}")
    print(f"free bytes after: {free_bytes():,}; elapsed {time.time() - t0:.1f} s")
    return 0


# ── metadata-only probe ─────────────────────────────────────────────────

FILE_FEATURES = ("source_bytes", "source_width", "source_height", "source_aspect", "source_colour", "saved_bytes", "saved_width", "saved_height", "saved_grey")
GEOMETRY_FEATURES = ("source_width", "source_height", "source_aspect", "source_colour", "saved_width", "saved_height", "saved_grey")
SIZE_FEATURES = ("source_bytes", "saved_bytes")
GATE_MARGIN = 0.10  # check_shortcut_leakage.SUSPECT_MARGIN


def file_features(row: dict[str, Any]) -> dict[str, float]:
    """File and image metadata of one manifest row: no pixel values, no label."""
    e = row["extra"]
    w, h = float(e["source_width"]), float(e["source_height"])
    return {
        "source_bytes": float(e["source_bytes"]),
        "source_width": w,
        "source_height": h,
        "source_aspect": w / h if h else 0.0,
        "source_colour": 1.0 if e.get("source_mode") == "RGB" else 0.0,
        "saved_bytes": float(row["bytes"]),
        "saved_width": float(row["width"]),
        "saved_height": float(row["height"]),
        "saved_grey": 1.0 if row["mode"] in ("L", "1", "I;16") else 0.0,
    }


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
    proba = clf.predict_proba(X_ho)[:, 1]
    majority = float(max((y_ho == 0).mean(), (y_ho == 1).mean()))
    acc = float((pred == y_ho).mean())
    tpr = float(((pred == 1) & (y_ho == 1)).sum() / max(1, (y_ho == 1).sum()))
    tnr = float(((pred == 0) & (y_ho == 0)).sum() / max(1, (y_ho == 0).sum()))
    cv = cross_val_score(DecisionTreeClassifier(max_depth=4, random_state=0), X_tr, y_tr, groups=g_tr, cv=GroupKFold(n_splits=5), scoring="accuracy")
    train_majority = float(max((y_tr == 0).mean(), (y_tr == 1).mean()))
    return {
        "holdoutAccuracy": round(acc, 4),
        "holdoutMajorityRate": round(majority, 4),
        "holdoutAboveMajority": bool(acc > majority),
        "holdoutAboveMajorityByGateMargin": bool(acc > majority + GATE_MARGIN),
        "holdoutBalancedAccuracy": round((tpr + tnr) / 2, 4),
        "holdoutAuroc": _auroc(y_ho, proba),
        "trainGroupedCvAccuracy": round(float(np.mean(cv)), 4),
        "trainMajorityRate": round(train_majority, 4),
    }


def _binding(root: str | Path | None) -> dict[str, str]:
    """When the probe ran and the SHA-256 of the split.csv and manifest.csv it read (compute_baselines.py binds by them)."""
    import hashlib  # noqa: PLC0415
    from datetime import datetime, timezone  # noqa: PLC0415

    return {
        "checkedAt": datetime.now(tz=timezone.utc).isoformat(timespec="seconds"),
        "splitSha256": hashlib.sha256(split_csv_path(SLUG, root).read_bytes()).hexdigest(),
        "manifestSha256": hashlib.sha256(manifest_csv_path(SLUG, root).read_bytes()).hexdigest(),
    }


# The probe families compute_baselines.py records from checks/metadata-probe.json (family name -> what it holds).
# Their visibility to the model is classified there (FAMILY_VISIBILITY["skin-cancer"] and the generic names
# savedBytes and sourceFileBytes): the saved JPEG's bytes are a fact of the image the sidecar receives, everything
# else (the source member's bytes, the source geometry, the acquisition source) it never sees.
PROBE_FAMILIES = {
    "fileMetadata": "source JPEG bytes, source and saved width, height, aspect and mode together: depth-4 tree",
    "geometryAndModeOnly": "source and saved width, height, aspect and mode: depth-4 tree",
    "fileSizeOnly": "source and saved JPEG bytes: depth-4 tree",
    "sourceFileBytes": "the source JPEG member's bytes alone: depth-4 tree",
    "savedBytes": "the saved 384-px JPEG's bytes alone: depth-4 tree",
    "provenanceDatasetColumn": "the acquisition source (metadata column dataset) alone: depth-4 tree on one-hot columns",
}


def probe(root: str | Path | None = None) -> dict[str, Any]:
    """Can file size, image size or mode predict the label above the majority rate? Writes checks/metadata-probe.json.

    Only file and image metadata from manifest.csv (no pixel values). Trees are fitted on
    the training rows of split.csv and scored on the hold-out. The acquisition source
    (the metadata's dataset column) is probed separately: it is provenance, which the
    model may pick up from the image style, not a file property. The file records when it
    ran and the SHA-256 of split.csv and manifest.csv, and a "probes" dict (one entry per
    PROBE_FAMILIES, each with its hold-out AUROC and accuracy) plus strongestHoldoutBaseline,
    the shape compute_baselines.py reads as a recorded Phase 4b probe.
    """
    import numpy as np  # noqa: PLC0415

    rows = {r["path"]: r for r in read_manifest(manifest_csv_path(SLUG, root))}
    split = read_split(SLUG, root)
    if {s.path for s in split} != set(rows):
        raise MetadataError("split.csv and manifest.csv list different images; run split_grouped.py again")
    binding = _binding(root)
    parts: dict[str, list[tuple[dict[str, Any], int, str]]] = defaultdict(list)
    for s in split:
        parts[s.split].append((rows[s.path], s.label, s.cluster))
    tr, ho = parts["train"], parts["holdout"]

    def matrix(items: list, names: tuple[str, ...]) -> Any:
        return np.array([[file_features(r)[n] for n in names] for r, _, _ in items], dtype=np.float64)

    y_tr = np.array([y for _, y, _ in tr])
    y_ho = np.array([y for _, y, _ in ho])
    g_tr = np.array([c for _, _, c in tr])
    result: dict[str, Any] = {"slug": SLUG, **binding, "trainImages": len(tr), "holdoutImages": len(ho)}
    for name, cols in (
        ("fileMetadata", FILE_FEATURES),
        ("geometryAndModeOnly", GEOMETRY_FEATURES),
        ("fileSizeOnly", SIZE_FEATURES),
        ("sourceFileBytes", ("source_bytes",)),
        ("savedBytes", ("saved_bytes",)),
    ):
        result[name] = {"features": list(cols), **_tree_probe(matrix(tr, cols), y_tr, g_tr, matrix(ho, cols), y_ho)}
    result["singleFeatureHoldoutAuroc"] = {
        n: _auroc(y_ho, matrix(ho, (n,))[:, 0]) for n in FILE_FEATURES if len(set(matrix(ho, (n,))[:, 0].tolist())) > 1
    }
    result["constantFeatures"] = [n for n in FILE_FEATURES if len(set(matrix(tr + ho, (n,))[:, 0].tolist())) == 1]

    sources = sorted({r["extra"]["dataset"] for r in rows.values()})

    def onehot(items: list) -> Any:
        return np.array([[1.0 if r["extra"]["dataset"] == s else 0.0 for s in sources] for r, _, _ in items])

    result["provenanceDatasetColumn"] = {"features": [f"dataset={s}" for s in sources], **_tree_probe(onehot(tr), y_tr, g_tr, onehot(ho), y_ho)}

    composition: dict[str, Any] = {}
    for part, items in (("train", tr), ("holdout", ho)):
        c = Counter()
        for r, y, _ in items:
            c[f"{y}|dataset={r['extra']['dataset']}"] += 1
            c[f"{y}|dx={r['extra']['dx']}"] += 1
            c[f"{y}|dx_type={r['extra']['dx_type']}"] += 1
        histo = {
            str(y): round(sum(1 for r, yy, _ in items if yy == y and r["extra"]["dx_type"] == "histo") / max(1, sum(1 for _, yy, _ in items if yy == y)), 4)
            for y in (0, 1)
        }
        composition[part] = {"counts": dict(sorted(c.items())), "histoShareByLabel": histo}
    result["composition"] = composition
    # The families as compute_baselines.py reads them: "<name> (<what it holds>)" -> holdout AUROC and accuracy.
    probes: dict[str, Any] = {}
    for name, what in PROBE_FAMILIES.items():
        fam = result[name]
        probes[f"{name} ({what})"] = {
            "features": fam["features"],
            "holdout": {
                "auroc": fam["holdoutAuroc"],
                "accuracy": fam["holdoutAccuracy"],
                "balancedAccuracy": fam["holdoutBalancedAccuracy"],
                "majorityRate": fam["holdoutMajorityRate"],
            },
        }
    result["probes"] = probes
    strongest = max(probes, key=lambda k: probes[k]["holdout"]["auroc"] or 0.0)
    result["strongestHoldoutBaseline"] = {
        "probe": strongest,
        "auroc": probes[strongest]["holdout"]["auroc"],
        "accuracy": probes[strongest]["holdout"]["accuracy"],
        "note": (
            "the probe family with the highest hold-out AUROC above, no pixel values; whether the model can see what each "
            "family measures is classified in ml/scripts/compute_baselines.py (only savedBytes is a fact of the processed image)"
        ),
    }
    fm = result["fileMetadata"]
    result["answer"] = (
        f"file size, image size and mode together give a hold-out accuracy of {fm['holdoutAccuracy']:.4f} against a majority rate of "
        f"{fm['holdoutMajorityRate']:.4f} (AUROC {fm['holdoutAuroc']}); "
        + ("above the majority rate" if fm["holdoutAboveMajority"] else "not above the majority rate")
        + ("; beyond the 10-point gate margin" if fm["holdoutAboveMajorityByGateMargin"] else "; within the 10-point gate margin")
    )
    out = checks_dir(SLUG, root) / "metadata-probe.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    tmp = out.with_name(out.name + ".tmp")
    with tmp.open("w", encoding="utf-8", newline="\n") as f:
        f.write(json.dumps(result, indent=2) + "\n")
    tmp.replace(out)
    result["written"] = str(out)
    return result


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Ingest HAM10000 into the skin-cancer data folder")
    ap.add_argument("--resume", action="store_true", help="continue an earlier run's manifest")
    ap.add_argument("--data-root", default=None, help="default: IMAGING_DATA_ROOT or C:\\SoftWellnessData")
    ap.add_argument("--probe", action="store_true", help="no ingest: metadata-only probe on the split (checks/metadata-probe.json)")
    args = ap.parse_args(argv)
    if args.probe:
        r = probe(args.data_root)
        print(json.dumps(r, indent=1))
        return 0
    return ingest(args)


if __name__ == "__main__":
    sys.exit(main())

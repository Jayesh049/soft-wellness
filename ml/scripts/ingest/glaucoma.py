#!/usr/bin/env python3
"""Ingest the Hillel Yaffe Glaucoma Dataset (HYGD) v1.1.0 from PhysioNet into <root>/imaging/glaucoma/.

Task: glaucomatous optic neuropathy (GON+, 1) vs no GON (GON-, 0) on a colour fundus
photograph. HYGD only (plan B of docs/phase-4/dataset-plan.md section 6): the ODIR
training data of plan A is not prepared, because the cataract step has not fetched ODIR.

What this script reads, and why:
  * https://physionet.org/files/hillel-yaffe-glaucoma-dataset/1.1.0/SHA256SUMS.txt: the
    published SHA-256 of every file. Every byte this script uses is checked against it.
  * the project's files in PhysioNet's open S3 bucket, the "aws s3 sync --no-sign-request
    s3://physionet-open/hillel-yaffe-glaucoma-dataset/1.1.0/" route that the project page
    and the plan list: one bucket listing (sizes), Labels.csv, and each image, read into
    memory one file at a time (size and SHA-256 checked, retried on failure). The
    project zip on physionet.org holds the same files but was served at 2 to 50 KB/s on
    2026-10-07, against about 400 KB/s from the bucket. For the disc-crop re-ingest of
    2026-10-08 the images were copied once to a local source folder (--fetch-sources) so
    that the disc locator could be tried and re-run without reading the bucket again.

Labels and groups come from the dataset's own Labels.csv (columns Image Name, Patient,
Label, Quality Score, plus an empty trailing column):
  * label: Label "GON+" -> 1, "GON-" -> 0. Anything else stops the ingest (MetadataError).
    The project page says the labels come from a full ophthalmic examination (OCT, visual
    fields, follow-up), not from the photographs. It gives two follow-up rules: the
    labelling section says patients "are followed up for at least a year", the inclusion
    criteria say "Minimum follow-up period of 6 months with at least two follow-up
    examinations".
  * group: the Patient column. The image name x_y.jpg must carry the same patient number
    x; a patient with both labels, a repeated image name, or an image without a row
    stops the ingest.
  * byte-identical images: SHA256SUMS.txt repeats 10 image hashes (4 pairs within one
    patient, 6 across two Patient IDs). One copy of each is kept (the first by patient
    number, then image number); the others are counted as dropped and not downloaded.
    Patient IDs that share an identical image are merged into one group (for example
    hygd-p065+p081+p110+p180), so every image of those IDs stays on one side of the
    split. A copy with a different label stops the ingest.
  * Quality Score (FundusQ-Net, 1 to 10) is kept in extra.qualityScore for the
    cross-tabulation against the label; it is not used to filter.

One crop for every image (the plan: "if resolution predicts the label, crop and resize
every image the same way"), centred on the optic disc since 2026-10-08 (the user's
decision: "Crop to the optic disc and re-check"). Every image of both classes goes
through the same three steps before imaging_process, and none of them sees the label:
  1. fundus_crop(): the authors' square crops (1,873 to 1,960 px) kept black margins that
     differ by class, so the fundus box is found from row and column profiles (a row or
     column belongs to the fundus when at least 1% of its pixels have luma above 10), the
     largest circle in that box is shrunk to 97% of its diameter (radius R), the square
     around it is cut out and everything outside the circle is black;
  2. locate_optic_disc() (version 2, 2026-10-13): on that square resized to 512 px, four
     clipped z-scores (a cleaned disc-sized bright blob, a compact bright spot, the vessel
     density and, new, where the retinal vessel lines converge), inside 0.88 R and outside
     white rim glare; a coarse stage in which the two vessel maps outweigh the brightness
     picks the region, a fine stage within 0.12 R centres on the disc (see its docstring).
     Version 1 (2026-10-08) used only the first three maps and missed the disc in 17 of 737
     images, 10 of them eyes with large peripapillary atrophy; the user's decision of
     2026-10-08 was to weigh where the vessels converge and re-ingest;
  3. optic_disc_crop(): the square of half-side CROP_HALF (0.25) R centred on the located
     disc, cut from the full-resolution square, black outside its inscribed circle.
On the full field (rule "fundus-disc" until 2026-10-08) the photographer's framing (GON+
mostly disc-centred, GON- mostly macula-centred) predicted the label at hold-out AUROC
0.956. The disc crop removes where the disc sits from the pixels, but not every trace of
it: a GON- disc near the field edge brings the dark rim, or the black beyond it, into its
crop (checks/disc-crop.csv cropOutsideFundus), and the source file's facts do not change
(--probe below; ml/datasets/glaucoma.json shortcutBaselines). The file's own size, format
and byte count stay in extra (fileWidth, fileHeight, fileFormat, fileBytes) with the
authors' fundus box (fundusBox) and where the saved crop sits in the file (discOrigin,
discDiameter: its origin and side in source pixels, the keys compute_baselines.py turns
into the source framing); the locator's own numbers and the 4b locator's second opinion go
to checks/disc-crop.csv, one row per crop. 11 GON- files are PNG
although they are named .jpg (all other 736 files are JPEG quality 75); they are kept,
decoded and re-encoded like every other image, and extra.fileFormat records it.

After the ingest, two checks of this adapter read only the saved images (no network):
  * --same-eye (before the split): the 64-bit pHash cannot tell copies from look-alikes on
    these photographs (6 bits joined 79.5% of the images into one cluster), so the split
    uses nearDuplicateMaxDistance 0, and this search looks for one eye filed under two
    patient groups instead: SIFT on the CLAHE green channel, RANSAC similarity transform,
    then the correlation of the aligned vessel texture with bright spots masked (fixed
    camera dust can align two different eyes, but their vessels do not correlate).
    Writes checks/same-eye.json; a cross-group pair at or above SAME_EYE_MIN_R must be
    looked at and joined in split.mergeGroups before the split.
  * --probe (after the split): shortcut baselines that a model's hold-out score must be
    read against. Pixel baselines of the saved crops (image-probe.json: global image
    statistics, where the brightest disc-sized blob sits in the crop, the black crescent
    where a crop leaves the fundus, maps of bright spots such as dust) and baselines of the
    source photograph's own facts (metadata-probe.json: file size, format, bytes, the
    authors' margins, the Quality Score and the source framing, i.e. where the located disc
    sat in the full field). Each is fitted on the train rows only (grouped 5-fold CV over
    the split clusters) and scored on the hold-out, also on the framing band, the
    source-size overlap and the crops that stay inside the fundus. Writes
    checks/metadata-probe.json, checks/image-probe.json and checks/framing.csv (where every
    crop was taken, the 4b locator's second opinion and the crop geometry).
    Each file's strongestHoldoutBaseline is its own best probe; compute_baselines.py reads
    and counts both files (bound by their manifest and split hashes), so the source facts
    that no crop can change stay in the bar under their own name. strongestPixelBaseline,
    strongestSourceFactBaseline and strongestOfBothFiles are written into both files.
  * --fetch-sources DIR: copy Labels.csv, SHA256SUMS.txt and the kept images into DIR, each
    checked against SHA256SUMS.txt; the ingest then reads them with --sources DIR (any file
    that does not match is read from the bucket instead).

    python ml/scripts/ingest/glaucoma.py            # fresh ingest
    python ml/scripts/ingest/glaucoma.py --fetch-sources C:\\SoftWellnessData\\_tmp\\glaucoma-source
    python ml/scripts/ingest/glaucoma.py --sources C:\\SoftWellnessData\\_tmp\\glaucoma-source
    python ml/scripts/ingest/glaucoma.py --resume   # continue after an error
    python ml/scripts/ingest/glaucoma.py --same-eye
    python ml/scripts/split_grouped.py --slug glaucoma
    python ml/scripts/check_same_frame.py --slug glaucoma
    python ml/scripts/check_duplicate_leakage.py --layout split --slug glaucoma
    python ml/scripts/check_shortcut_leakage.py --layout split --slug glaucoma
    python ml/scripts/ingest/glaucoma.py --probe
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
import xml.etree.ElementTree as ET
from collections import Counter, defaultdict
from collections.abc import Callable, Iterator
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from itertools import combinations
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import requests  # noqa: E402

import numpy as np  # noqa: E402

from fetch_remote import RETRY_STATUS, TIMEOUT, ensure_free, free_bytes, make_session  # noqa: E402
from imaging_ingest import Ingest  # noqa: E402
from imaging_process import SourcePixels, UnsupportedImage, load_pixels  # noqa: E402

SLUG = "glaucoma"
LOG_LABEL = "ingest:glaucoma"
SOURCE_ID = "hygd"
VERSION = "1.1.0"
FILES_URL = f"https://physionet.org/files/hillel-yaffe-glaucoma-dataset/{VERSION}/"
S3_URL = "https://physionet-open.s3.amazonaws.com/"
S3_PREFIX = f"hillel-yaffe-glaucoma-dataset/{VERSION}/"
S3_NS = "{http://s3.amazonaws.com/doc/2006-03-01/}"

LABELS = {"GON+": 1, "GON-": 0}
NAME_RE = re.compile(r"(\d+)_(\d+)\.jpg")
REQUIRED_COLUMNS = ("Image Name", "Patient", "Label", "Quality Score")
WORKERS = 4
RETRIES = 6

# The crop rule (fundus_crop, then locate_optic_disc and optic_disc_crop); ml/datasets/glaucoma.json
# "preCrop" must state the same values (check_precrop).
FUNDUS_LUMA = 10.0  # a pixel is fundus when its luma (0.299 R + 0.587 G + 0.114 B) is above this
FUNDUS_EDGE_FRACTION = 0.01  # a row or column is fundus when this share of its pixels is
CIRCLE_SHRINK = 0.97  # the kept disc's diameter, as a share of the largest circle in the fundus box
# The optic-disc locator (label-free). R is the radius of the fundus circle that fundus_crop keeps.
# Version 2 (2026-10-13, the user's decision of 2026-10-08: make the locator robust to large
# peripapillary atrophy by weighing where the retinal vessels converge): two stages, see locate_optic_disc.
LOC_VERSION = 2
LOC_SIDE = 512  # the fundus square is resized to this side (px) for the search
LOC_SEARCH = 0.88  # candidates lie within this share of R
LOC_CLOSE_PX = 11  # grey closing (ellipse, px at LOC_SIDE): fills the dark vessels that cross the disc
LOC_OPEN_PX = 21  # grey opening (ellipse, px): removes bright spots smaller than this (dust, reflexes)
LOC_DOG = (0.05, 0.18)  # Difference of Gaussians of the cleaned image, sigmas as shares of R: a disc-sized bright blob
LOC_FINE_DOG = (7 / 192, 21 / 192)  # the 4b locator's sigmas (7 and 21 px at 384 px) as shares of R: a compact bright spot
LOC_TOPHAT_PX = 17  # black top-hat footprint (px) of the CLAHE green channel: the vessel map
LOC_VESSEL_RIM = 0.93  # the density map is zero beyond this share of R (the dark rim and the black outside)
LOC_DENSITY_SIGMA = 0.08  # vessel density blur (share of R)
LOC_DENSITY_NEAR_PX = 27  # each point takes the densest vessel value within this disc (px)
LOC_ORIENT_SIGMA = 1.5  # blur (px) before the gradients of the vessel map
LOC_TENSOR_SIGMA = 4.0  # blur (px) of the structure tensor that gives each vessel pixel its line orientation
LOC_VOTE_BINS = 18  # line orientations (10 degrees each)
LOC_VOTE_CAP = 40.0  # top-hat level (0..255) at which a vessel pixel's vote weight saturates
LOC_VOTE_TAPER = (0.92, 0.97)  # vote weights fall from 1 to 0 over this share of R (the rim)
LOC_DIVERSITY_SIGMA = 0.1  # the window (share of R) in which each orientation's vessel density is taken
LOC_DIVERSITY_TAU = 0.04  # an orientation counts as present once its density in the window reaches this
LOC_CONV_SIGMA = 0.03  # blur (share of R) of the convergence (orientation diversity) map
LOC_CLIP = 4.0  # each z-score is clipped to +-LOC_CLIP, so no single map decides alone
# stage 1 (where): coarse = blob z x w + fine z x w + vessel density z x w + convergence z x w. The
# convergence weight is 0 here on purpose (glaucoma-recrop, 2026-10-13): every positive weight tried
# (1.5, 2, 3, with line votes or orientation diversity) fixed 2 to 13 of the 17 known misses and moved
# the crop off a clearly visible disc in 6 to 36 other images, most of them macula-centred GON- eyes.
LOC_COARSE_WEIGHTS = {"blob": 1.0, "fine": 1.0, "vessel": 0.5, "convergence": 0.0}
# stage 2 (centre): within LOC_FINE_RADIUS R of the coarse point, the maximum of the same maps with these weights
LOC_FINE_RADIUS = 0.12
LOC_FINE_WEIGHTS = {"blob": 1.0, "fine": 1.0, "vessel": 0.5, "convergence": 1.0}
LOC_GLARE_BLUE_RED = 0.65  # blurred blue / red above this is white glare, never a disc
LOC_GLARE_SIGMA = 0.03  # blur (share of R) before the blue / red ratio
LOC_GLARE_GROW_PX = 41  # glare is grown by this ellipse (px) before it is excluded
# The crop: a square of half-side CROP_HALF R centred on the located disc, black outside its
# inscribed circle (and outside the fundus), then resized to 384 px by imaging_process.
CROP_HALF = 0.25
PRECROP = {
    "rule": "optic-disc",
    "fundusLuma": FUNDUS_LUMA,
    "edgeFraction": FUNDUS_EDGE_FRACTION,
    "circleShrink": CIRCLE_SHRINK,
    "locatorVersion": LOC_VERSION,
    "locatorSide": LOC_SIDE,
    "locatorSearch": LOC_SEARCH,
    "locatorClip": LOC_CLIP,
    "voteBins": LOC_VOTE_BINS,
    "diversitySigma": LOC_DIVERSITY_SIGMA,
    "diversityTau": LOC_DIVERSITY_TAU,
    "blobWeight": LOC_COARSE_WEIGHTS["blob"],
    "fineWeight": LOC_COARSE_WEIGHTS["fine"],
    "vesselWeight": LOC_COARSE_WEIGHTS["vessel"],
    "convergenceWeight": LOC_COARSE_WEIGHTS["convergence"],
    "fineRadius": LOC_FINE_RADIUS,
    "fineStageBlobWeight": LOC_FINE_WEIGHTS["blob"],
    "fineStageFineWeight": LOC_FINE_WEIGHTS["fine"],
    "fineStageVesselWeight": LOC_FINE_WEIGHTS["vessel"],
    "fineStageConvergenceWeight": LOC_FINE_WEIGHTS["convergence"],
    "glareBlueRed": LOC_GLARE_BLUE_RED,
    "cropHalfSide": CROP_HALF,
}


class MetadataError(RuntimeError):
    """The dataset's own metadata contradicts what the plan and the config expect: stop, do not work around it."""


# -- metadata (pure functions, tested in ml/tests/test_ingest_glaucoma.py) --


def patient_tag(patient: int) -> str:
    return f"p{int(patient):03d}"


def parse_labels(text: str) -> dict[str, dict[str, Any]]:
    """Labels.csv -> {image name: {"label", "patient", "index", "quality"}}.

    Raises MetadataError on a missing column, an unknown Label, a name that is not
    x_y.jpg, a name whose x differs from Patient, a repeated name, an unreadable
    Quality Score, or a patient with both labels.
    """
    reader = csv.DictReader(io.StringIO(text.lstrip("﻿")))
    missing = [c for c in REQUIRED_COLUMNS if c not in (reader.fieldnames or [])]
    if missing:
        raise MetadataError(f"Labels.csv lacks the columns {missing}; found {reader.fieldnames}")
    out: dict[str, dict[str, Any]] = {}
    labels_of: dict[int, set[int]] = defaultdict(set)
    for n, r in enumerate(reader, start=2):
        name = (r["Image Name"] or "").strip()
        m = NAME_RE.fullmatch(name)
        if not m:
            raise MetadataError(f"Labels.csv:{n}: Image Name {name!r} is not x_y.jpg")
        patient = (r["Patient"] or "").strip()
        if not patient.isdigit() or int(patient) != int(m.group(1)):
            raise MetadataError(f"Labels.csv:{n}: {name} does not belong to Patient {patient!r}")
        value = (r["Label"] or "").strip()
        if value not in LABELS:
            raise MetadataError(f"Labels.csv:{n}: Label {r['Label']!r} is neither GON+ nor GON-")
        try:
            quality = float(r["Quality Score"])
        except (TypeError, ValueError):
            raise MetadataError(f"Labels.csv:{n}: Quality Score {r['Quality Score']!r} is not a number") from None
        if name in out:
            raise MetadataError(f"Labels.csv:{n}: {name} appears twice")
        out[name] = {"label": LABELS[value], "patient": int(patient), "index": int(m.group(2)), "quality": quality}
        labels_of[int(patient)].add(LABELS[value])
    mixed = sorted(p for p, ls in labels_of.items() if len(ls) > 1)
    if mixed:
        raise MetadataError(f"{len(mixed)} patient(s) carry both GON+ and GON- images, e.g. {mixed[:5]}")
    return out


def parse_sums(text: str) -> dict[str, str]:
    """SHA256SUMS.txt ("<hex>  <path>" per line) -> {path: hex}."""
    out: dict[str, str] = {}
    for n, line in enumerate(text.splitlines(), start=1):
        if not line.strip():
            continue
        parts = line.split(None, 1)
        if len(parts) != 2 or not re.fullmatch(r"[0-9a-f]{64}", parts[0]):
            raise MetadataError(f"SHA256SUMS.txt:{n}: not '<sha256> <path>': {line[:80]!r}")
        out[parts[1].strip()] = parts[0]
    return out


def parse_s3_listing(xml_text: str) -> tuple[dict[str, int], str | None]:
    """One ListObjectsV2 page -> ({key: size}, next continuation token or None)."""
    root = ET.fromstring(xml_text)
    sizes = {c.findtext(f"{S3_NS}Key"): int(c.findtext(f"{S3_NS}Size")) for c in root.iter(f"{S3_NS}Contents")}
    truncated = (root.findtext(f"{S3_NS}IsTruncated") or "").lower() == "true"
    return sizes, (root.findtext(f"{S3_NS}NextContinuationToken") if truncated else None)


def link_duplicates(meta: dict[str, dict[str, Any]], sha_of: dict[str, str]) -> tuple[list[str], dict[str, str], dict[str, str]]:
    """(images to keep, {dropped copy: kept image}, {image: group}).

    Images with one published SHA-256 are copies: the first by (patient, index) is kept.
    Patient IDs that share a copy are merged (union-find) into one group named after all
    of them, so their other images cannot land on the other side of the split. Copies
    with different labels raise MetadataError.
    """
    order = sorted(meta, key=lambda k: (meta[k]["patient"], meta[k]["index"]))
    parent = {meta[k]["patient"]: meta[k]["patient"] for k in order}

    def find(p: int) -> int:
        while parent[p] != p:
            parent[p] = parent[parent[p]]
            p = parent[p]
        return p

    by_sha: dict[str, list[str]] = defaultdict(list)
    for k in order:
        by_sha[sha_of[k]].append(k)
    dropped: dict[str, str] = {}
    for copies in by_sha.values():
        if len(copies) < 2:
            continue
        if len({meta[k]["label"] for k in copies}) > 1:
            raise MetadataError(f"byte-identical images carry different labels: {copies}")
        for k in copies[1:]:
            dropped[k] = copies[0]
            a, b = find(meta[copies[0]]["patient"]), find(meta[k]["patient"])
            if a != b:
                parent[max(a, b)] = min(a, b)
    members: dict[int, set[int]] = defaultdict(set)
    for p in parent:
        members[find(p)].add(p)
    group_of = {k: "hygd-" + "+".join(patient_tag(p) for p in sorted(members[find(meta[k]["patient"])])) for k in order}
    keep = [k for k in order if k not in dropped]
    return keep, dropped, group_of


def summarise(meta: dict[str, dict[str, Any]], keep: list[str] | None = None) -> dict[str, Any]:
    """Counts by label of images and patients (of `keep`, or of every row), and Quality Score by label."""
    names = list(meta) if keep is None else keep
    patients: dict[int, set[int]] = defaultdict(set)
    quality: dict[int, list[float]] = defaultdict(list)
    for k in names:
        patients[meta[k]["label"]].add(meta[k]["patient"])
        quality[meta[k]["label"]].append(meta[k]["quality"])
    return {
        "images": {str(y): sum(1 for k in names if meta[k]["label"] == y) for y in (0, 1)},
        "patients": {str(y): len(patients[y]) for y in (0, 1)},
        "qualityMean": {str(y): round(sum(v) / len(v), 3) if v else None for y, v in quality.items()},
        "qualityByFloor": {
            f"{q}|{y}": n for (q, y), n in sorted(Counter((int(meta[k]["quality"]), meta[k]["label"]) for k in names).items())
        },
    }


def check_expected(summary: dict[str, Any], expected: dict[str, Any]) -> None:
    """Stop when Labels.csv no longer holds the images and patients counted on 2026-10-07."""
    got = {
        "images": summary["images"]["0"] + summary["images"]["1"],
        "positiveImages": summary["images"]["1"],
        "negativeImages": summary["images"]["0"],
        "patients": summary["patients"]["0"] + summary["patients"]["1"],
        "positivePatients": summary["patients"]["1"],
        "negativePatients": summary["patients"]["0"],
    }
    wrong = {k: (got[k], expected[k]) for k in got if k in expected and got[k] != expected[k]}
    if wrong:
        raise MetadataError(f"counts differ from ml/datasets/{SLUG}.json expected (got, expected): {wrong}")


# -- transfer --


class TransferError(RuntimeError):
    """A file could not be fetched with the published size and SHA-256."""


_local = threading.local()


def _session() -> requests.Session:
    if not hasattr(_local, "session"):
        _local.session = make_session()
    return _local.session


def fetch_bytes(url: str, *, size: int, sha256: str, retries: int = RETRIES, backoff: float = 1.0, session: requests.Session | None = None) -> tuple[bytes, int]:
    """(the file's bytes, attempts used); size and SHA-256 must match, otherwise retried, then TransferError."""
    s = session or _session()
    last = ""
    for attempt in range(retries + 1):
        try:
            r = s.get(url, timeout=TIMEOUT)
            if r.status_code in RETRY_STATUS:
                raise TransferError(f"HTTP {r.status_code}")
            if r.status_code != 200:
                raise TransferError(f"{url}: HTTP {r.status_code}")
            data = r.content
            if len(data) != size:
                raise TransferError(f"{len(data):,} bytes, expected {size:,}")
            if hashlib.sha256(data).hexdigest() != sha256:
                raise TransferError("SHA-256 differs from SHA256SUMS.txt")
            return data, attempt + 1
        except (requests.RequestException, TransferError) as exc:
            last = str(exc)
            if attempt < retries:
                time.sleep(min(60.0, backoff * 2**attempt) + random.uniform(0, backoff))
    raise TransferError(f"{url}: failed after {retries + 1} attempts: {last}")


def fetch_many(items: list[tuple[str, str, int, str]], *, workers: int = WORKERS) -> Iterator[tuple[str, bytes, int]]:
    """(name, bytes, attempts) for each (name, url, size, sha256), in the given order, `workers` at a time."""
    with ThreadPoolExecutor(max_workers=workers) as pool:
        window = workers * 2
        futures = []
        it = iter(items)
        for name, url, size, sha in it:
            futures.append((name, pool.submit(fetch_bytes, url, size=size, sha256=sha)))
            if len(futures) >= window:
                break
        while futures:
            name, fut = futures.pop(0)
            data, attempts = fut.result()
            nxt = next(it, None)
            if nxt is not None:
                futures.append((nxt[0], pool.submit(fetch_bytes, nxt[1], size=nxt[2], sha256=nxt[3])))
            yield name, data, attempts


def s3_listing(session: requests.Session) -> tuple[dict[str, int], int, int]:
    """({path relative to the version folder: size}, requests, bytes) of the bucket prefix."""
    sizes: dict[str, int] = {}
    token = None
    n_requests = n_bytes = 0
    while True:
        params = {"list-type": "2", "prefix": S3_PREFIX}
        if token:
            params["continuation-token"] = token
        r = session.get(S3_URL, params=params, timeout=TIMEOUT)
        r.raise_for_status()
        n_requests += 1
        n_bytes += len(r.content)
        page, token = parse_s3_listing(r.text)
        sizes.update({k[len(S3_PREFIX):]: v for k, v in page.items() if k.startswith(S3_PREFIX)})
        if not token:
            return sizes, n_requests, n_bytes


def read_cached(cache: Path | None, rel: str, *, size: int, sha256: str) -> bytes | None:
    """The bytes of `rel` from a local source copy (--sources), or None when absent or not the published file."""
    if cache is None:
        return None
    p = cache / rel
    if not p.is_file() or p.stat().st_size != size:
        return None
    data = p.read_bytes()
    return data if hashlib.sha256(data).hexdigest() == sha256 else None


def fetch_sources(dest: Path, *, log: Any, session: requests.Session | None = None) -> dict[str, Any]:
    """Copy the files the ingest needs (Labels.csv, SHA256SUMS.txt and every kept image) into `dest`.

    The same reads as the ingest (SHA256SUMS.txt from physionet.org, sizes from the bucket
    listing, each file checked against both), written to disk once so that the disc locator
    and the crop can be re-run without reading the bucket again. Files already in `dest`
    with the published size and SHA-256 are not fetched again.
    """
    s = session or make_session()
    dest.mkdir(parents=True, exist_ok=True)
    r = s.get(FILES_URL + "SHA256SUMS.txt", timeout=TIMEOUT)
    r.raise_for_status()
    log.download(FILES_URL + "SHA256SUMS.txt", len(r.content), "published SHA-256 of every HYGD file", f"HTTP {r.status_code}")
    sums = parse_sums(r.text)
    (dest / "SHA256SUMS.txt").write_bytes(r.content)
    sizes, n_req, n_bytes = s3_listing(s)
    log.download(f"{S3_URL}?list-type=2&prefix={S3_PREFIX}", n_bytes, "S3 bucket listing of the HYGD version folder (file sizes)", f"ok, {n_req} request(s), {len(sizes)} keys")
    labels = read_cached(dest, "Labels.csv", size=sizes["Labels.csv"], sha256=sums["Labels.csv"])
    if labels is None:
        labels, _ = fetch_bytes(f"{S3_URL}{S3_PREFIX}Labels.csv", size=sizes["Labels.csv"], sha256=sums["Labels.csv"], session=s)
        (dest / "Labels.csv").write_bytes(labels)
        log.download(f"{S3_URL}{S3_PREFIX}Labels.csv", len(labels), "labels, patients and quality scores (source copy)", "ok, size and SHA-256 match SHA256SUMS.txt")
    meta = parse_labels(labels.decode("utf-8"))
    images = {k[len("Images/") :]: h for k, h in sums.items() if k.startswith("Images/")}
    keep, _, _ = link_duplicates(meta, images)
    todo = [k for k in keep if read_cached(dest, f"Images/{k}", size=sizes[f"Images/{k}"], sha256=images[k]) is None]
    need = sum(sizes[f"Images/{k}"] for k in todo)
    ensure_free(need, step=f"HYGD source copy ({len(todo)} images)", path=dest)
    (dest / "Images").mkdir(exist_ok=True)
    total = attempts = 0
    t1 = time.time()
    for name, data, n in fetch_many([(k, f"{S3_URL}{S3_PREFIX}Images/{k}", sizes[f"Images/{k}"], images[k]) for k in todo]):
        tmp = dest / "Images" / (name + ".part")
        tmp.write_bytes(data)
        tmp.replace(dest / "Images" / name)
        total += len(data)
        attempts += n
    if todo:
        log.download(
            f"{S3_URL}{S3_PREFIX}Images/<{len(todo)} files>",
            total,
            f"HYGD source copy for the disc crop, written to {dest}",
            f"ok, every size and SHA-256 matched SHA256SUMS.txt, {attempts - len(todo)} retries, {time.time() - t1:.0f} s",
        )
    return {"dest": str(dest), "kept": len(keep), "fetched": len(todo), "bytes": total, "alreadyPresent": len(keep) - len(todo)}


# -- pixels (label-free; the same for every image) --


def file_format(data: bytes) -> str:
    """The container the bytes really are, whatever the file name says."""
    if data[:3] == b"\xff\xd8\xff":
        return "JPEG"
    if data[:8] == b"\x89PNG\r\n\x1a\n":
        return "PNG"
    return "other"


def fundus_box(arr: np.ndarray, *, luma_min: float = FUNDUS_LUMA, edge_fraction: float = FUNDUS_EDGE_FRACTION) -> tuple[int, int, int, int]:
    """(x0, y0, x1, y1) of the fundus: rows and columns with at least `edge_fraction` of pixels above `luma_min`."""
    luma = arr[..., 0] * 0.299 + arr[..., 1] * 0.587 + arr[..., 2] * 0.114 if arr.ndim == 3 else arr
    on = luma > luma_min
    cols = np.nonzero(on.mean(axis=0) >= edge_fraction)[0]
    rows = np.nonzero(on.mean(axis=1) >= edge_fraction)[0]
    if not len(cols) or not len(rows):
        raise UnsupportedImage("no fundus found: no row or column has enough pixels above the luma threshold")
    return int(cols[0]), int(rows[0]), int(cols[-1]) + 1, int(rows[-1]) + 1


def fundus_crop(arr: np.ndarray, *, shrink: float = CIRCLE_SHRINK) -> tuple[np.ndarray, dict[str, Any]]:
    """The fundus disc of `arr` (H x W x 3 float), centred in a square, black outside the circle.

    The circle is centred on the fundus box, its diameter is `shrink` times the box's
    shorter side, and the square is cut around it (padded with black where it leaves
    the image). The label is not an argument: every image goes through the same rule.
    """
    x0, y0, x1, y1 = fundus_box(arr)
    side = int(round(min(x1 - x0, y1 - y0) * shrink))
    if side < 64:
        raise UnsupportedImage(f"fundus disc of {side} px is too small")
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    left, top = int(round(cx - side / 2)), int(round(cy - side / 2))
    out = np.zeros((side, side) + arr.shape[2:], dtype=np.float32)
    sx0, sy0 = max(0, left), max(0, top)
    sx1, sy1 = min(arr.shape[1], left + side), min(arr.shape[0], top + side)
    out[sy0 - top : sy1 - top, sx0 - left : sx1 - left] = arr[sy0:sy1, sx0:sx1]
    yy, xx = np.ogrid[:side, :side]
    r = side / 2
    out[(xx + 0.5 - r) ** 2 + (yy + 0.5 - r) ** 2 > r * r] = 0.0
    return out, {"fundusBox": [x0, y0, x1, y1], "discDiameter": side, "discOrigin": [left, top]}


def check_precrop(config: dict[str, Any]) -> None:
    """The config must document the crop this script applies."""
    if config.get("preCrop", {}).get("rule") != PRECROP["rule"] or any(
        float(config["preCrop"].get(k, -1)) != float(v) for k, v in PRECROP.items() if k != "rule"
    ):
        raise MetadataError(f"ml/datasets/{SLUG}.json preCrop {config.get('preCrop')} differs from the script's {PRECROP}")


_LOC_GRID: dict[int, tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]] = {}
_LOC_DEN: dict[tuple[int, float], np.ndarray] = {}


def _loc_grid(n: int) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """(radius, x, y, inside-mask float32) of an n x n fundus square, as shares of R = n / 2."""
    if n not in _LOC_GRID:
        r, x, y = _polar(n)
        _LOC_GRID[n] = (r, x, y, (r <= 0.97).astype(np.float32))
    return _LOC_GRID[n]


def _blur(img: np.ndarray, sigma: float) -> np.ndarray:
    import cv2  # noqa: PLC0415

    return cv2.GaussianBlur(np.ascontiguousarray(img, dtype=np.float32), (0, 0), sigma, borderType=cv2.BORDER_CONSTANT)


def _inside_blur(img: np.ndarray, sigma: float) -> np.ndarray:
    """Gaussian blur averaged over the fundus circle only, so the black outside does not darken the rim."""
    n = img.shape[0]
    inside = _loc_grid(n)[3]
    key = (n, round(sigma, 6))
    if key not in _LOC_DEN:
        _LOC_DEN[key] = np.maximum(_blur(inside, sigma), 1e-3)
    return _blur(img * inside, sigma) / _LOC_DEN[key]


def _resized(fundus: np.ndarray, side: int) -> np.ndarray:
    from PIL import Image  # noqa: PLC0415

    im = Image.fromarray(np.clip(fundus, 0, 255).astype(np.uint8))
    return np.asarray(im.resize((side, side), Image.Resampling.LANCZOS), dtype=np.float32)


def _ell(px: int):
    import cv2  # noqa: PLC0415

    return cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (px, px))


def _vessel_map(a: np.ndarray) -> np.ndarray:
    """Black top-hat (LOC_TOPHAT_PX) of the CLAHE green channel: the dark vessels bright (the rim is not cut here)."""
    import cv2  # noqa: PLC0415

    g8 = np.clip(a[..., 1], 0, 255).astype(np.uint8)
    cg = cv2.createCLAHE(clipLimit=2.0, tileGridSize=(8, 8)).apply(g8).astype(np.float32)
    return cv2.morphologyEx(cg, cv2.MORPH_BLACKHAT, _ell(LOC_TOPHAT_PX))


def _vessel_votes(tophat: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Each pixel's vote weight and line orientation bin.

    The structure tensor of the blurred vessel map (LOC_ORIENT_SIGMA, LOC_TENSOR_SIGMA) gives the
    dominant gradient direction and its coherence; a vessel runs across its gradient, so the line
    is that direction turned by 90 degrees, binned into LOC_VOTE_BINS. The weight is the top-hat
    level (saturating at LOC_VOTE_CAP, so one very dark spot does not outvote a vessel) times the
    coherence (round spots and mottled texture vote little), tapered to zero over LOC_VOTE_TAPER R
    so that the dark rim does not vote.
    """
    import cv2  # noqa: PLC0415

    r = _loc_grid(tophat.shape[0])[0]
    s = cv2.GaussianBlur(tophat, (0, 0), LOC_ORIENT_SIGMA)
    gx = cv2.Sobel(s, cv2.CV_32F, 1, 0, ksize=3)
    gy = cv2.Sobel(s, cv2.CV_32F, 0, 1, ksize=3)
    jxx = cv2.GaussianBlur(gx * gx, (0, 0), LOC_TENSOR_SIGMA)
    jyy = cv2.GaussianBlur(gy * gy, (0, 0), LOC_TENSOR_SIGMA)
    jxy = cv2.GaussianBlur(gx * gy, (0, 0), LOC_TENSOR_SIGMA)
    phi = 0.5 * np.arctan2(2 * jxy, jxx - jyy)
    coherence = np.sqrt((jxx - jyy) ** 2 + 4 * jxy**2) / (jxx + jyy + 1e-6)
    line = np.mod(phi + np.pi / 2, np.pi)
    lo, hi = LOC_VOTE_TAPER
    taper = np.clip((hi - r) / (hi - lo), 0, 1).astype(np.float32)
    weight = (np.minimum(tophat, LOC_VOTE_CAP) / LOC_VOTE_CAP * coherence * taper).astype(np.float32)
    bins = np.mod(np.round(line / (np.pi / LOC_VOTE_BINS)).astype(int), LOC_VOTE_BINS)
    return weight, bins


def _convergence(weight: np.ndarray, bins: np.ndarray) -> np.ndarray:
    """Where vessels of many directions meet: per orientation bin, the Gaussian density
    (LOC_DIVERSITY_SIGMA R) of the bin's votes, saturating once it reaches LOC_DIVERSITY_TAU, summed
    over the bins: how many distinct vessel directions run within a disc-sized window of each point.
    The disc, where the vessels fan out, holds several; a trunk one or two; a crossing two."""
    import cv2  # noqa: PLC0415

    n = weight.shape[0]
    sigma = LOC_DIVERSITY_SIGMA * n / 2
    total = np.zeros_like(weight)
    for b in range(LOC_VOTE_BINS):
        wb = np.where(bins == b, weight, 0.0).astype(np.float32)
        if not wb.any():
            continue
        dens = cv2.GaussianBlur(wb, (0, 0), sigma, borderType=cv2.BORDER_CONSTANT)
        total += np.minimum(dens / LOC_DIVERSITY_TAU, 1.0)
    return total


def locate_optic_disc(fundus: np.ndarray) -> dict[str, Any]:
    """The optic disc of a fundus square (fundus_crop output: the fundus circle inscribed, black outside).

    Label-free and the same for every image (the label is not an argument and nothing derived
    from it is read). On the square resized to LOC_SIDE px, four maps (z-scores over the search
    circle of LOC_SEARCH R, each clipped to +-LOC_CLIP so that none decides alone):
      * blob: the 0.4 R + 0.6 G image after a grey closing (LOC_CLOSE_PX: the vessels crossing the
        disc are filled) and a grey opening (LOC_OPEN_PX: small bright spots such as dust go), then
        a Difference of Gaussians (LOC_DOG, shares of R) averaged over the fundus circle only: a
        disc-sized bright region;
      * fine: the 4b locator's Difference of Gaussians (LOC_FINE_DOG) of the raw image: a compact
        bright spot;
      * vessels: black top-hat (LOC_TOPHAT_PX) of the CLAHE green channel, blurred
        (LOC_DENSITY_SIGMA) into a density, its maximum within LOC_DENSITY_NEAR_PX px: the large
        vessels meet at the disc, while rim glare and dust carry none;
      * convergence (version 2, 2026-10-13): where vessels of many directions meet (_vessel_votes,
        _convergence: the orientation diversity of the coherent vessel pixels within a window of
        LOC_DIVERSITY_SIGMA R), blurred by LOC_CONV_SIGMA R. The retinal vessels leave the eye at
        the disc and fan out there, which a pale patch of atrophy, a yellow rim glare or mottled
        bright tissue does not do. On these photographs, though, the cue is weak at a disc near
        the field edge (the macula-centred GON- eyes: diversity z -0.3 to 1.5 at the disc against
        2 to 4 at an arcade crossing) and barely above the surrounding atrophy in the eyes with
        peripapillary atrophy several disc diameters across (glaucoma-recrop, 2026-10-13: line
        votes, orientation diversity, thick-vessel density and a bright-region gate were tried;
        every weighting that fixed the atrophy eyes moved the crop off a clearly visible disc in
        other images, most of them GON-, a class-skewed failure). So LOC_COARSE_WEIGHTS gives it
        0 in the first stage (brightness keeps the lead, as in version 1) and LOC_FINE_WEIGHTS
        counts it in the second, where it only helps to centre the crop on the vessel trunk's
        exit within the disc.
    Two stages, both outside white glare (blurred blue / red above LOC_GLARE_BLUE_RED, grown by
    LOC_GLARE_GROW_PX px; discs measured 0.16 to 0.55, rim glare 0.83 to 1.00 on 2026-10-08):
      1. where: the maximum of the LOC_COARSE_WEIGHTS sum picks the region;
      2. centre: within LOC_FINE_RADIUS R of that point, the maximum of the LOC_FINE_WEIGHTS sum
         puts the crop centre on the disc itself (version 1 took the first pixel of a region where
         both clipped brightness maps tied, often the edge of the disc, so its crops sat off centre).
    Known limit: the 17 crops that missed the disc on 2026-10-08 (the config's
    preCrop.locatorReview) are expected to miss it still; the review of this version counts them.
    If glare covered the whole search circle the maxima ignore it and "fallback" says so.
    x grows to the right, y downwards, distance from the centre; all as shares of R.
    """
    import cv2  # noqa: PLC0415

    a = _resized(fundus, LOC_SIDE)
    n = LOC_SIDE
    r, x, y, _ = _loc_grid(n)
    half = n / 2
    search = r <= LOC_SEARCH
    lum = (0.4 * a[..., 0] + 0.6 * a[..., 1]).astype(np.float32)
    cleaned = cv2.morphologyEx(cv2.morphologyEx(lum, cv2.MORPH_CLOSE, _ell(LOC_CLOSE_PX)), cv2.MORPH_OPEN, _ell(LOC_OPEN_PX))
    blob = _inside_blur(cleaned, LOC_DOG[0] * half) - _inside_blur(cleaned, LOC_DOG[1] * half)
    fine = _inside_blur(lum, LOC_FINE_DOG[0] * half) - _inside_blur(lum, LOC_FINE_DOG[1] * half)
    tophat = _vessel_map(a)
    density = _inside_blur(np.where(r > LOC_VESSEL_RIM, 0.0, tophat).astype(np.float32), LOC_DENSITY_SIGMA * half)
    weight, bins = _vessel_votes(tophat)
    convergence = _inside_blur(_convergence(weight, bins), LOC_CONV_SIGMA * half)

    def z(m: np.ndarray) -> np.ndarray:
        v = m[search]
        return np.clip((m - v.mean()) / (v.std() + 1e-6), -LOC_CLIP, LOC_CLIP)

    zb, zf, zc = z(blob), z(fine), z(convergence)
    zv = cv2.dilate(z(density).astype(np.float32), _ell(LOC_DENSITY_NEAR_PX))
    blue_red = _blur(a[..., 2], LOC_GLARE_SIGMA * half) / np.maximum(_blur(a[..., 0], LOC_GLARE_SIGMA * half), 1.0)
    glare = cv2.dilate((blue_red > LOC_GLARE_BLUE_RED).astype(np.uint8), _ell(LOC_GLARE_GROW_PX)) > 0
    maps = {"blob": zb, "fine": zf, "vessel": zv, "convergence": zc}
    coarse = sum(w * maps[k] for k, w in LOC_COARSE_WEIGHTS.items())
    fine_score = sum(w * maps[k] for k, w in LOC_FINE_WEIGHTS.items())
    allowed = search & ~glare
    fallback = not allowed.any()
    region = search if fallback else allowed
    i = int(np.argmax(np.where(region, coarse, -np.inf)))
    cx, cy = float(x.flat[i]), float(y.flat[i])
    near = region & (np.hypot(x - cx, y - cy) <= LOC_FINE_RADIUS)
    j = int(np.argmax(np.where(near, fine_score, -np.inf)))
    bx, by = float(x.flat[j]), float(y.flat[j])
    return {
        "x": round(bx, 4),
        "y": round(by, 4),
        "distance": round(float(np.hypot(bx, by)), 4),
        "score": round(float(fine_score.flat[j]), 3),
        "coarseScore": round(float(coarse.flat[i]), 3),
        "coarseX": round(cx, 4),
        "coarseY": round(cy, 4),
        "blobZ": round(float(zb.flat[j]), 3),
        "fineZ": round(float(zf.flat[j]), 3),
        "vesselZ": round(float(zv.flat[j]), 3),
        "convergenceZ": round(float(zc.flat[j]), 3),
        "blueRed": round(float(blue_red.flat[j]), 3),
        "glareShare": round(float(glare[search].mean()), 4),
        "fallback": fallback,
    }


def optic_disc_crop(fundus: np.ndarray, disc: dict[str, Any], *, half: float = CROP_HALF) -> tuple[np.ndarray, dict[str, Any]]:
    """The square of half-side `half` R around the located disc, black outside its inscribed circle.

    `fundus` is fundus_crop's square (side S, the fundus circle of radius R = S / 2 inscribed);
    pixels outside it, or outside the fundus circle, are black already. No resampling here:
    imaging_process resizes the crop to 384 px like every other image. The label is not an argument.
    """
    s = fundus.shape[0]
    big_r = s / 2
    side = int(round(2 * half * big_r))
    cx, cy = big_r + disc["x"] * big_r, big_r + disc["y"] * big_r
    left, top = int(round(cx - side / 2)), int(round(cy - side / 2))
    out = np.zeros((side, side) + fundus.shape[2:], dtype=np.float32)
    sx0, sy0 = max(0, left), max(0, top)
    sx1, sy1 = min(fundus.shape[1], left + side), min(fundus.shape[0], top + side)
    if sx1 > sx0 and sy1 > sy0:
        out[sy0 - top : sy1 - top, sx0 - left : sx1 - left] = fundus[sy0:sy1, sx0:sx1]
    yy, xx = np.ogrid[:side, :side]
    rr = side / 2
    circle = (xx + 0.5 - rr) ** 2 + (yy + 0.5 - rr) ** 2 <= rr * rr
    out[~circle] = 0.0
    # share of the crop circle that lies beyond the fundus circle (black there): label-free geometry
    fx, fy = xx + 0.5 + left - big_r, yy + 0.5 + top - big_r
    beyond = (fx**2 + fy**2 > big_r**2) & circle
    return out, {
        "cropBox": [left, top, side],
        "cropOutsideFundus": round(float(beyond.sum() / circle.sum()), 4),
    }


# checks/disc-crop.csv: one row per saved crop, written by the ingest (label-free): where locate_optic_disc
# found the disc (shares of R of the fundus square) and how sure it was, the 4b locator's second opinion,
# and the crop in source pixels. The probe and the locator review read it; manifest.csv keeps only
# the crop's origin and side in the file (discOrigin, discDiameter).
DISC_CROP_FILE = "disc-crop.csv"
# The manifest.csv extra keys this ingest writes (besides imaging_process's own); compute_baselines.py
# must classify every one (used or left out with a reason), test_ingest_glaucoma.py checks it.
MANIFEST_EXTRAS = (
    "patient", "imageIndex", "qualityScore", "fileFormat", "fileBytes", "fileWidth", "fileHeight", "fundusBox", "discOrigin",
    "discDiameter", "preCrop",
)
DISC_CROP_COLUMNS = (
    "path", "opticDiscX", "opticDiscY", "opticDiscDistance", "locatorScore", "coarseScore", "coarseX", "coarseY", "blobZ", "fineZ",
    "vesselZ", "convergenceZ", "blueRed", "glareShare", "fallback", "checkDiscX", "checkDiscY", "locatorGap", "locatorsDisagree",
    "fundusSide", "cropLeft", "cropTop", "cropSide", "cropOutsideFundus",
)


class DiscCropLog:
    """Appends checks/disc-crop.csv row by row (like manifest.csv, so --resume keeps the rows already written)."""

    def __init__(self, path: Path, *, resume: bool):
        self.path = path
        path.parent.mkdir(parents=True, exist_ok=True)
        new = not (resume and path.exists())
        self._f = path.open("w" if new else "a", encoding="utf-8", newline="")
        self._w = csv.writer(self._f, lineterminator="\n")
        if new:
            self._w.writerow(DISC_CROP_COLUMNS)

    def add(self, rel: str, disc: dict[str, Any], check: dict[str, float], gap: float, geometry: dict[str, Any], field: dict[str, Any]) -> None:
        left, top, side = geometry["cropBox"]
        fl, ft = field["discOrigin"]
        self._w.writerow([
            rel, disc["x"], disc["y"], disc["distance"], disc["score"], disc["coarseScore"], disc["coarseX"], disc["coarseY"], disc["blobZ"],
            disc["fineZ"], disc["vesselZ"], disc["convergenceZ"], disc["blueRed"], disc["glareShare"], int(disc["fallback"]), check["discX"],
            check["discY"], gap, int(gap > LOCATOR_DISAGREE), field["discDiameter"], fl + left, ft + top, side, geometry["cropOutsideFundus"],
        ])
        self._f.flush()

    def close(self) -> None:
        if not self._f.closed:
            self._f.close()


def read_disc_crop(path: Path) -> dict[str, dict[str, float]]:
    """checks/disc-crop.csv as {path: {column: number}}; a repeated path keeps the last row (a resumed ingest)."""
    with path.open("r", encoding="utf-8", newline="") as f:
        reader = csv.DictReader(f)
        if tuple(reader.fieldnames or ()) != DISC_CROP_COLUMNS:
            raise MetadataError(f"{path}: columns must be {DISC_CROP_COLUMNS}")
        return {r["path"]: {k: float(v) for k, v in r.items() if k != "path"} for r in reader}


# -- after the ingest: label-free measurements of the SAVED images --
#
# The review of 2026-10-07 found signals in the saved images that are not the disease:
# where the optic disc sits (framing), global image statistics, and fixed bright spots of
# the camera optics that date a photograph. Nothing here changes the images: a disc-centred
# crop or dust masking would change what a model sees and waits for a decision. These
# functions measure the signals so that the probe can report them next to any model score.

PROBE_SEED = 20261007
DISC_SEARCH = 0.86  # the disc locator searches inside this share of the saved circle's radius R
DISC_DOG = (7.0, 21.0)  # Difference of Gaussians (px of the 384 px image): a disc-sized bright blob
# locate_disc was the 4b locator on the full field; review of 2026-10-08: it sat on camera dust or rim
# glare in at least 10 GON+ and 3 GON- images. The disc crop uses locate_optic_disc instead and keeps
# locate_disc as a second opinion: where the two disagree by more than this (share of R), the crop
# goes on the review list.
LOCATOR_DISAGREE = 0.15
CROP_DOG = (28.0, 84.0)  # locate_disc sigmas (px) inside a 384 px crop: the 4b sigmas x 4, as a crop spans 0.5 R
CROP_DISC_BLANK = 0.5  # share of the crop radius blanked around its centre (the disc radius is about 0.46 of it)
CROP_SPOT_RADIUS = 12  # spot footprint (px) in a crop: a crop is 4 times the scale of the 384 px full field (SPOT_RADIUS 5)
SPOT_SEARCH = 0.92  # spot maps cover this share of R
FRAMING_BAND = (0.45, 0.75)  # disc distance (share of R) where both framings meet; see image-probe.json
SIZE_OVERLAP_MAX_WIDTH = 1910  # source widths above this are GON+ only (ingest pre-pass)
SPOT_RADIUS = 5  # white top-hat footprint radius (px) for small bright spots
SPOT_LEVEL = 10.0  # top-hat response (0..255) that counts as a spot
SPOT_CELL = 16  # spot map cell size (px): 384 / 16 = a 24 x 24 grid
DISC_BLANK = 0.25  # radius (share of R) blanked around the located disc in the disc-free spot map
ACQUISITION_STATS = ("savedBytes", "laplacianVarCore", "highPass1Core", "highPass3Core", "highFrequencyRatio", "noiseMad")


def _polar(n: int) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """(radius, x, y) of every pixel centre of an n x n image, as shares of R = n / 2 from the centre."""
    yy, xx = np.mgrid[:n, :n]
    c = n / 2
    x, y = (xx + 0.5 - c) / c, (yy + 0.5 - c) / c
    return np.hypot(x, y), x, y


def _square_rgb(rgb: np.ndarray) -> np.ndarray:
    if rgb.ndim != 3 or rgb.shape[2] != 3 or rgb.shape[0] != rgb.shape[1]:
        raise ValueError(f"expected a square H x W x 3 image, got shape {rgb.shape}")
    return rgb.astype(np.float32, copy=False)


def locate_disc(rgb: np.ndarray, *, search: float = DISC_SEARCH, dog: tuple[float, float] = DISC_DOG) -> dict[str, float]:
    """The optic disc, taken as the strongest disc-sized bright blob of the 0.4 R + 0.6 G image inside `search` R.

    Blob strength is a Difference of Gaussians (sigma dog[0] minus dog[1]) with the blur
    normalised over the fundus circle, so the black outside does not darken the rim and a
    broad glare at the field edge does not win, as it did with the plain brightest spot (on
    a seeded sample of 24 images per class, 2026-10-08, the brightest spot missed the disc in
    9 GON+ and 3 GON- images, this locator in about 1 of each). Label-free and still crude.
    discX grows to the right, discY downwards, discDistance is the distance from the centre;
    all are shares of the saved circle's radius R.
    """
    from scipy import ndimage  # noqa: PLC0415

    a = _square_rgb(rgb)
    r, x, y = _polar(a.shape[0])
    inside = (r <= 0.97).astype(np.float32)
    lum = (0.4 * a[..., 0] + 0.6 * a[..., 1]) * inside
    fine, coarse = (ndimage.gaussian_filter(lum, s) / np.maximum(ndimage.gaussian_filter(inside, s), 1e-3) for s in dog)
    score = fine - coarse
    score[r > search] = -np.inf
    i = int(np.argmax(score))
    return {"discX": round(float(x.flat[i]), 4), "discY": round(float(y.flat[i]), 4), "discDistance": round(float(r.flat[i]), 4)}


def in_framing_band(distance: float, band: tuple[float, float] = FRAMING_BAND) -> bool:
    return band[0] <= distance <= band[1]


def locator_gap(fine: dict[str, float], coarse: dict[str, float]) -> float:
    """Distance (share of R) between two located discs; above LOCATOR_DISAGREE the image goes on the review list."""
    return round(float(np.hypot(fine["discX"] - coarse["discX"], fine["discY"] - coarse["discY"])), 4)


def strongest_baseline(probe_files: dict[str, dict[str, dict[str, Any]]]) -> dict[str, Any] | None:
    """The strongest hold-out AUROC over every probe of every file.

    probe_files maps a file name (e.g. "image-probe.json") to its {probe name: baseline() result}.
    Every probe is a non-disease baseline fitted on the train rows only, so the strongest of all
    of them is the bar (the user's rule of 2026-10-08 lists metadata only among the baselines).
    On a tie the first in order wins. None when no probe has a hold-out AUROC.
    """
    best: dict[str, Any] | None = None
    for file, probes in probe_files.items():
        for name, res in probes.items():
            a = res.get("bestHoldoutAuroc")
            if a is None:
                continue
            if best is None or a > best["auroc"]:
                best = {"probe": name, "file": file, "auroc": a, "accuracy": res.get("bestHoldoutAccuracy")}
    return best


def image_statistics(rgb: np.ndarray, saved_bytes: int) -> dict[str, float]:
    """Global low-level statistics of one saved image (no semantics): bytes, colour, dark and bright
    shares, the border ring by sector, outside the circle, sharpness, high-pass energy and noise."""
    from scipy import ndimage  # noqa: PLC0415

    a = _square_rgb(rgb)
    n = a.shape[0]
    r, x, y = _polar(n)
    edge = 2 / (n / 2)
    inside, outside = r <= 1 - edge, r >= 1 + edge
    ring, core = (r >= 0.90) & inside, r <= 0.6
    sector = ((np.arctan2(y, x) + np.pi) / (2 * np.pi) * 8).astype(int) % 8
    lum = a @ np.array([0.299, 0.587, 0.114], dtype=np.float32)
    g = a[..., 1]
    f: dict[str, float] = {"savedBytes": float(saved_bytes)}
    for c, name in enumerate("RGB"):
        f[f"mean{name}"] = float(a[..., c][inside].mean())
        f[f"std{name}"] = float(a[..., c][inside].std())
    f["darkShare"] = float((lum[inside] < 10).mean())
    f["blackShare"] = float((lum[inside] < 3).mean())
    f["brightShare"] = float((lum[inside] > 240).mean())
    f["ringMean"] = float(lum[ring].mean())
    f["ringDark"] = float((lum[ring] < 10).mean())
    for s in range(8):
        f[f"ringDarkSector{s}"] = float((lum[ring & (sector == s)] < 10).mean())
    f["coreMean"] = float(lum[core].mean())
    f["outsideMax"] = float(lum[outside].max()) if outside.any() else 0.0
    f["outsideMean"] = float(lum[outside].mean()) if outside.any() else 0.0
    f["laplacianVarCore"] = float(ndimage.laplace(g)[core].var())
    hp1 = (g - ndimage.gaussian_filter(g, 1.0))[core]
    hp3 = (g - ndimage.gaussian_filter(g, 3.0))[core]
    f["highPass1Core"] = float(np.abs(hp1).mean())
    f["highPass3Core"] = float(np.abs(hp3).mean())
    f["highFrequencyRatio"] = f["highPass1Core"] / (f["highPass3Core"] + 1e-6)
    f["noiseMad"] = float(np.median(np.abs(hp1 - np.median(hp1))))
    return {k: round(v, 6) for k, v in f.items()}


def spot_maps(
    rgb: np.ndarray, disc: dict[str, float] | None = None, *, blank: float = DISC_BLANK, radius: int = SPOT_RADIUS
) -> tuple[np.ndarray, np.ndarray]:
    """(spot map, spot map without the disc) of one saved image.

    Small bright spots: white top-hat of the green channel (disc footprint of `radius` px)
    at or above SPOT_LEVEL, inside SPOT_SEARCH R, pooled to SPOT_CELL px cells (1 when the cell
    holds a spot). Camera dust, retinal reflexes and the optic disc all show up; the second
    map blanks `blank` R around the disc (located, or given), so it keeps dust and reflexes only.
    """
    from scipy import ndimage  # noqa: PLC0415

    a = _square_rgb(rgb)
    n = a.shape[0]
    if n % SPOT_CELL:
        raise ValueError(f"image side {n} is not a multiple of the {SPOT_CELL} px cell")
    r, x, y = _polar(n)
    yy, xx = np.mgrid[-radius : radius + 1, -radius : radius + 1]
    spot = (ndimage.white_tophat(a[..., 1], footprint=xx**2 + yy**2 <= radius**2) >= SPOT_LEVEL) & (r <= SPOT_SEARCH)
    d = disc or locate_disc(a)
    near = np.hypot(x - d["discX"], y - d["discY"]) <= blank
    k = n // SPOT_CELL

    def pool(m: np.ndarray) -> np.ndarray:
        return m.reshape(k, SPOT_CELL, k, SPOT_CELL).any(axis=(1, 3)).ravel().astype(np.float32)

    return pool(spot), pool(spot & ~near)


def saved_margins(rgb: np.ndarray) -> list[int]:
    """Black margins (left, top, right, bottom, px) of a saved image; the crop makes them one value."""
    a = _square_rgb(rgb)
    x0, y0, x1, y1 = fundus_box(a)
    return [x0, y0, a.shape[1] - x1, a.shape[0] - y1]


def scores(y: np.ndarray, p: np.ndarray) -> dict[str, Any]:
    """AUROC, accuracy and balanced accuracy at 0.5, with the majority rate; None for one class."""
    from sklearn.metrics import accuracy_score, balanced_accuracy_score, roc_auc_score  # noqa: PLC0415

    y, p = np.asarray(y).astype(int), np.asarray(p, dtype=float)
    pos = int(y.sum())
    out: dict[str, Any] = {"n": int(len(y)), "positives": pos, "majorityRate": round(max(pos, len(y) - pos) / len(y), 4) if len(y) else None}
    if len(y) == 0 or pos in (0, len(y)):
        return {**out, "auroc": None, "accuracy": None, "balancedAccuracy": None, "note": "one class only"}
    pred = (p >= 0.5).astype(int)
    return {
        **out,
        "auroc": round(float(roc_auc_score(y, p)), 4),
        "accuracy": round(float(accuracy_score(y, pred)), 4),
        "balancedAccuracy": round(float(balanced_accuracy_score(y, pred)), 4),
    }


def baseline(
    X: np.ndarray,
    y: np.ndarray,
    clusters: np.ndarray,
    train: np.ndarray,
    hold: np.ndarray,
    models: dict[str, Callable[[], Any]],
    subsets: dict[str, np.ndarray] | None = None,
) -> dict[str, Any]:
    """Each model: grouped 5-fold CV over the train clusters, then fitted on all train rows and
    scored on the hold-out (and on each hold-out subset, a boolean mask over the hold-out rows).
    The hold-out is never used to fit or choose anything."""
    from sklearn.model_selection import StratifiedGroupKFold  # noqa: PLC0415

    Xt, yt = X[train], y[train]
    folds = list(StratifiedGroupKFold(n_splits=5, shuffle=True, random_state=PROBE_SEED).split(Xt, yt, clusters[train]))
    out: dict[str, Any] = {}
    for name, make in models.items():
        p = np.zeros(len(yt))
        for a, b in folds:
            p[b] = make().fit(Xt[a], yt[a]).predict_proba(Xt[b])[:, 1]
        ph = make().fit(Xt, yt).predict_proba(X[hold])[:, 1]
        out[name] = {
            "trainGroupedCv5": scores(yt, p),
            "holdout": scores(y[hold], ph),
            "holdoutSubsets": {k: scores(y[hold][m], ph[m]) for k, m in (subsets or {}).items()},
        }
    ho = [v["holdout"] for v in out.values() if v["holdout"]["auroc"] is not None]
    out["bestHoldoutAuroc"] = max((h["auroc"] for h in ho), default=None)
    out["bestHoldoutAccuracy"] = max((h["accuracy"] for h in ho), default=None)
    return out


def _model_sets() -> dict[str, dict[str, Callable[[], Any]]]:
    from sklearn.ensemble import RandomForestClassifier  # noqa: PLC0415
    from sklearn.linear_model import LogisticRegression  # noqa: PLC0415
    from sklearn.pipeline import make_pipeline  # noqa: PLC0415
    from sklearn.preprocessing import StandardScaler  # noqa: PLC0415
    from sklearn.tree import DecisionTreeClassifier  # noqa: PLC0415

    forest = lambda: RandomForestClassifier(n_estimators=300, min_samples_leaf=5, random_state=0, n_jobs=1)  # noqa: E731
    return {
        "metadata": {"tree4": lambda: DecisionTreeClassifier(max_depth=4, random_state=0), "forest": forest},
        "features": {"logistic": lambda: make_pipeline(StandardScaler(), LogisticRegression(max_iter=5000)), "forest": forest},
        "map": {"logistic": lambda: LogisticRegression(C=0.05, max_iter=5000)},
    }


def _write_json(path: Path, data: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + ".tmp")
    with tmp.open("w", encoding="utf-8", newline="\n") as f:
        f.write(json.dumps(data, indent=2) + "\n")
    tmp.replace(path)


def _load_saved(path: Path) -> np.ndarray:
    from PIL import Image  # noqa: PLC0415

    with Image.open(path) as im:
        return np.asarray(im.convert("RGB"), dtype=np.float32)


# -- same eye under two patient groups (before the split) --

# Keypoints: SIFT on the CLAHE green channel, tuned for the low contrast of a fundus
# (check_same_frame.py's default SIFT keeps a median of 116 per image here). Pairs are
# aligned by check_same_frame.verify_pair, which then correlates a VESSEL map (black
# top-hat of the CLAHE green channel) of the two aligned images. No score separates the
# two cases by itself on HYGD (2026-10-08): two captures of one eye reach r 0.1 to 0.76,
# and two different eyes photographed through the same camera dust align at the identity
# transform on the dust and reach r 0.30 on the dark gaps and streaks between dust spots
# (masking the spots or their keypoints removed more same-eye matches than dust matches).
# So the search ranks; every cross-group pair at or above the review bar must be looked
# at, and its verdict goes to ml/datasets/glaucoma.json "sameEyeCheck"."reviewed".
SAME_EYE = {"candidatesPerImage": 30, "highPassSigma": 4.0, "overlayLevel": 255, "blackLevel": 5, "minPixels": 3000, "voteDistance": 180.0, "ratio": 0.8}
SAME_EYE_KEYPOINTS = 1000  # strongest SIFT keypoints kept per image
SAME_EYE_VESSEL_PX = 15  # black top-hat footprint (px): wider than a vessel of the 384 px image
SAME_EYE_REVIEW = {"minR": 0.2, "minInliers": 15}  # a cross-group pair reaching either is looked at
SAME_EYE_VERDICTS = ("different eyes", "same eye")


def clahe_green(rgb: np.ndarray) -> np.ndarray:
    import cv2  # noqa: PLC0415

    g = np.ascontiguousarray(np.clip(rgb[..., 1], 0, 255).astype(np.uint8))
    return cv2.createCLAHE(clipLimit=3.0, tileGridSize=(8, 8)).apply(g)


def vessel_map(green: np.ndarray, *, search: float = 0.93) -> np.ndarray:
    """Dark thin structures of a CLAHE green image (black top-hat x 2 on a grey 128 base), 0 outside `search` R.

    For check_same_frame.verify_pair: 0 is "no data" (blackLevel 5); the map never reaches 255,
    so its bright-overlay mask (overlayLevel 255) stays empty.
    """
    import cv2  # noqa: PLC0415

    se = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (SAME_EYE_VESSEL_PX, SAME_EYE_VESSEL_PX))
    th = cv2.morphologyEx(green, cv2.MORPH_BLACKHAT, se).astype(np.float32)
    out = np.clip(128 + 2 * th, 0, 254)
    out[_polar(green.shape[0])[0] > search] = 0
    return out.astype(np.uint8)


def fundus_sift(images: list[np.ndarray], *, keep: int = SAME_EYE_KEYPOINTS, search: float = 0.93) -> tuple[list[np.ndarray], list[np.ndarray]]:
    """(keypoint coordinates, float32 SIFT descriptors) per CLAHE green image, inside `search` R."""
    import cv2  # noqa: PLC0415

    sift = cv2.SIFT_create(contrastThreshold=0.01, edgeThreshold=15)
    pts: list[np.ndarray] = []
    descs: list[np.ndarray] = []
    masks: dict[int, np.ndarray] = {}
    for g in images:
        mask = masks.setdefault(g.shape[0], ((_polar(g.shape[0])[0] <= search) * 255).astype(np.uint8))
        kp = sorted(sift.detect(g, mask), key=lambda k: -k.response)[:keep]
        kp, d = sift.compute(g, kp) if kp else ([], None)
        pts.append(np.float32([k.pt for k in kp]).reshape(-1, 2))
        descs.append(d.astype(np.float32) if d is not None else np.zeros((0, 128), np.float32))
    return pts, descs


def within_group_pairs(groups: list[str]) -> set[tuple[int, int]]:
    """Every (a, b), a < b, of two images in one group: the calibration set (repeat captures and fellow eyes)."""
    by: dict[str, list[int]] = defaultdict(list)
    for i, g in enumerate(groups):
        by[g].append(i)
    return {(a, b) for idx in by.values() for a, b in combinations(idx, 2)}


def _quantiles(v: list[float]) -> dict[str, float] | None:
    if not v:
        return None
    return {f"p{int(q * 100)}": round(float(np.quantile(v, q)), 4) for q in (0.5, 0.9, 0.99, 1.0)}


def same_eye_search(root: str | Path | None = None) -> dict[str, Any]:
    """Look for one eye under two groups; calibrated on the within-group pairs. Writes checks/same-eye.json."""
    import cv2  # noqa: PLC0415
    from check_same_frame import DEFAULTS, candidates, verify_pair  # noqa: PLC0415
    from imaging_common import checks_dir, load_dataset_config, manifest_csv_path, read_split, slug_data_dir, split_report_path  # noqa: PLC0415
    from imaging_process import read_manifest  # noqa: PLC0415

    t0 = time.time()
    s = {**DEFAULTS, **SAME_EYE}
    cv2.setRNGSeed(PROBE_SEED)
    mpath = manifest_csv_path(SLUG, root)
    manifest_sha = hashlib.sha256(mpath.read_bytes()).hexdigest()
    rows = sorted(read_manifest(mpath), key=lambda r: r["path"])
    base = slug_data_dir(SLUG, root)
    images = [clahe_green(_load_saved(base / r["path"])) for r in rows]
    vessels = [vessel_map(g) for g in images]
    groups = [r["group"] for r in rows]
    pts, descs = fundus_sift(images)
    cand = candidates(descs, s)
    within = within_group_pairs(groups)
    matcher = cv2.BFMatcher(cv2.NORM_L2)
    within_r: list[float] = []
    cross_r: list[float] = []
    within_none = cross_none = 0
    cross: list[dict[str, Any]] = []
    for a, b in sorted(set(cand) | within):
        v = verify_pair(vessels[a], pts[a], descs[a], vessels[b], pts[b], descs[b], s, matcher)
        same_group = groups[a] == groups[b]
        if v["r"] is None:
            within_none += same_group
            cross_none += not same_group
            continue
        (within_r if same_group else cross_r).append(v["r"])
        if not same_group:
            cross.append({"a": rows[a]["path"], "b": rows[b]["path"], "groupA": groups[a], "groupB": groups[b], "labelA": rows[a]["label"], "labelB": rows[b]["label"], **v})
    cross.sort(key=lambda p: (-p["r"], p["a"], p["b"]))
    check_cfg = (load_dataset_config(SLUG) or {}).get("sameEyeCheck") or {}
    bar = {"minR": float(check_cfg.get("reviewMinR", SAME_EYE_REVIEW["minR"])), "minInliers": int(check_cfg.get("reviewMinInliers", SAME_EYE_REVIEW["minInliers"]))}
    to_review = [p for p in cross if p["r"] >= bar["minR"] or p["inliers"] >= bar["minInliers"]]
    merge_groups = [list(m["groups"] if isinstance(m, dict) else m) for m in ((load_dataset_config(SLUG) or {}).get("split") or {}).get("mergeGroups") or []]
    verdict, pending, unmerged = same_eye_verdict(to_review, list(check_cfg.get("reviewed") or []), merge_groups)
    result: dict[str, Any] = {
        "slug": SLUG,
        "checkedAt": datetime.now(tz=timezone.utc).isoformat(timespec="seconds"),
        "method": (
            f"SIFT (contrastThreshold 0.01, edgeThreshold 15, strongest {SAME_EYE_KEYPOINTS}) on the CLAHE green channel of the "
            "saved images inside 0.93 R; check_same_frame.py candidates (FLANN votes) plus every within-group pair; "
            "check_same_frame.verify_pair: RANSAC similarity transform, then the Pearson r of the aligned vessel maps (black "
            f"top-hat, {SAME_EYE_VESSEL_PX} px footprint, high-pass sigma {s['highPassSigma']} px) over the overlap. The score "
            "ranks; it does not decide: every cross-group pair at or above the review bar is looked at and its verdict is "
            f"recorded in ml/datasets/{SLUG}.json sameEyeCheck.reviewed."
        ),
        "settings": {**s, "keypoints": SAME_EYE_KEYPOINTS, "vesselFootprintPx": SAME_EYE_VESSEL_PX},
        "reviewBar": bar,
        "manifestSha256": manifest_sha,
        "images": len(rows),
        "keypointsPerImage": {"median": int(np.median([len(d) for d in descs])), "min": int(min(len(d) for d in descs))},
        "candidatePairs": len(cand),
        "withinGroupPairs": len(within),
        "withinGroupScored": len(within_r),
        "withinGroupWithoutAlignment": within_none,
        "withinGroupR": _quantiles(within_r),
        "withinGroupRHistogram": {f"{k / 10:.1f}": n for k, n in sorted(Counter(min(9, max(0, int(v * 10))) for v in within_r).items())},
        "crossGroupScored": len(cross_r),
        "crossGroupWithoutAlignment": cross_none,
        "crossGroupR": _quantiles(cross_r),
        "crossGroupTop": cross[:20],
        "crossGroupTopByInliers": sorted(cross, key=lambda p: (-p["inliers"], p["a"], p["b"]))[:10],
        "toReview": to_review,
        "notYetReviewed": pending,
        "sameEyeNotMerged": unmerged,
        "split": None,
    }
    spath = split_report_path(SLUG, root)
    same = [p for p in to_review if p not in pending and _reviewed_as(p, check_cfg.get("reviewed") or []) == "same eye"]
    if same and spath.exists() and json.loads(spath.read_text(encoding="utf-8")).get("manifestSha256") == manifest_sha:
        side = {r.path: (r.split, r.cluster) for r in read_split(SLUG, root)}
        result["split"] = {
            "crossSplit": sum(1 for p in same if side[p["a"]][0] != side[p["b"]][0]),
            "unmerged": sum(1 for p in same if side[p["a"]][1] != side[p["b"]][1]),
        }
    result["verdict"] = verdict
    result["elapsedSeconds"] = round(time.time() - t0, 1)
    _write_json(checks_dir(SLUG, root) / "same-eye.json", result)
    return result


def _pair_key(a: str, b: str) -> tuple[str, str]:
    return (a, b) if a <= b else (b, a)


def _reviewed_as(pair: dict[str, Any], reviewed: list[dict[str, Any]]) -> str | None:
    for r in reviewed:
        if _pair_key(r["a"], r["b"]) == _pair_key(pair["a"], pair["b"]):
            return r["verdict"]
    return None


def same_eye_verdict(
    to_review: list[dict[str, Any]], reviewed: list[dict[str, Any]], merge_groups: list[list[str]]
) -> tuple[str, list[dict[str, Any]], list[dict[str, Any]]]:
    """(verdict, pairs not yet looked at, pairs looked at as one eye whose groups mergeGroups does not join).

    verdict: "review-needed" (a pair above the bar has no recorded verdict), "label-conflict" (one eye
    with two labels), "unmerged" (one eye in two groups that split.mergeGroups does not join), "ok".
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
    pending = [p for p in to_review if _reviewed_as(p, reviewed) is None]
    same = [p for p in to_review if _reviewed_as(p, reviewed) == "same eye"]
    unmerged = [p for p in same if find(p["groupA"]) != find(p["groupB"])]
    if any(p["labelA"] != p["labelB"] for p in same):
        return "label-conflict", pending, unmerged
    if pending:
        return "review-needed", pending, unmerged
    return ("unmerged" if unmerged else "ok"), pending, unmerged


# -- after the split: shortcut baselines (metadata and saved pixels) --


def probe(root: str | Path | None = None) -> dict[str, Any]:
    """Fit the shortcut baselines on the train rows, score the hold-out; write checks/metadata-probe.json,
    checks/image-probe.json and checks/framing.csv. Returns the image-probe summary.

    The saved images are optic-disc crops (preCrop "optic-disc"): the pixel probes measure what is
    left in a crop (image statistics, the black crescent where a crop leaves the fundus, dust,
    where the disc sits inside the crop); the source photograph's own facts (file size, format,
    the authors' margins, where the photographer put the disc) come from manifest.csv and are
    probed in metadata-probe.json, because no crop changes them."""
    from imaging_common import checks_dir, manifest_csv_path, read_split, slug_data_dir, split_csv_path, split_report_path  # noqa: PLC0415
    from imaging_process import read_manifest  # noqa: PLC0415

    t0 = time.time()
    mpath, spath, rpath = manifest_csv_path(SLUG, root), split_csv_path(SLUG, root), split_report_path(SLUG, root)
    if not spath.exists() or not rpath.exists():
        raise MetadataError("no split.csv: run split_grouped.py --slug glaucoma first")
    manifest_sha = hashlib.sha256(mpath.read_bytes()).hexdigest()
    if json.loads(rpath.read_text(encoding="utf-8")).get("manifestSha256") != manifest_sha:
        raise MetadataError("split.csv was made from another manifest.csv; re-run split_grouped.py")
    split = {r.path: r for r in read_split(SLUG, root)}
    rows = sorted(read_manifest(mpath), key=lambda r: r["path"])
    if {r["path"] for r in rows} != set(split):
        raise MetadataError("split.csv and manifest.csv list different images")
    if any((r["extra"] or {}).get("preCrop") != PRECROP["rule"] for r in rows):
        raise MetadataError(f"manifest.csv holds images not made by the {PRECROP['rule']!r} crop; re-run the ingest")
    dpath = checks_dir(SLUG, root) / DISC_CROP_FILE
    if not dpath.exists():
        raise MetadataError(f"no checks/{DISC_CROP_FILE}: re-run the ingest")
    dc = read_disc_crop(dpath)
    if {r["path"] for r in rows} - set(dc):
        raise MetadataError(f"checks/{DISC_CROP_FILE} lacks rows of manifest.csv; re-run the ingest")
    base = slug_data_dir(SLUG, root)

    in_crop, stats, maps, maps_nd, margins = [], [], [], [], []
    centre = {"discX": 0.0, "discY": 0.0}
    for r in rows:
        a = _load_saved(base / r["path"])
        in_crop.append(locate_disc(a, dog=CROP_DOG))
        full, no_disc = spot_maps(a, centre, blank=CROP_DISC_BLANK, radius=CROP_SPOT_RADIUS)
        stats.append(image_statistics(a, r["bytes"]))
        maps.append(full)
        maps_nd.append(no_disc)
        margins.append(saved_margins(a))
    y = np.array([r["label"] for r in rows])
    clusters = np.array([split[r["path"]].cluster for r in rows])
    part = np.array([split[r["path"]].split for r in rows])
    train, hold = part == "train", part == "holdout"
    od = [{"x": dc[r["path"]]["opticDiscX"], "y": dc[r["path"]]["opticDiscY"], "distance": dc[r["path"]]["opticDiscDistance"],
           "score": dc[r["path"]]["locatorScore"], "fallback": bool(dc[r["path"]]["fallback"])} for r in rows]
    chk = [{"x": dc[r["path"]]["checkDiscX"], "y": dc[r["path"]]["checkDiscY"], "gap": dc[r["path"]]["locatorGap"]} for r in rows]
    dist = np.array([d["distance"] for d in od])
    gaps = np.array([c["gap"] for c in chk])
    disagree = gaps > LOCATOR_DISAGREE
    outside = np.array([dc[r["path"]]["cropOutsideFundus"] for r in rows])
    offset = np.array([d["discDistance"] for d in in_crop])
    width = np.array([r["extra"]["fileWidth"] for r in rows])
    band = np.array([in_framing_band(v) for v in dist])
    overlap = width <= SIZE_OVERLAP_MAX_WIDTH
    subsets = {
        f"framingBand (source disc {FRAMING_BAND[0]} to {FRAMING_BAND[1]} R)": band[hold],
        f"sizeOverlap (source width <= {SIZE_OVERLAP_MAX_WIDTH} px)": overlap[hold],
        "framingBandAndSizeOverlap": (band & overlap)[hold],
        "cropInsideFundus (no part of the crop circle beyond the fundus edge)": (outside == 0)[hold],
    }
    m = _model_sets()

    # checks/framing.csv: where the crop was taken (label-free), for the Phase 4c subset metrics and the
    # locator review: the located disc in the source fundus, the 4b locator's second opinion, the share of
    # the crop circle beyond the fundus edge, and where the brightest disc-sized blob sits in the saved crop.
    fpath = checks_dir(SLUG, root) / "framing.csv"
    fpath.parent.mkdir(parents=True, exist_ok=True)
    with fpath.with_name(fpath.name + ".tmp").open("w", encoding="utf-8", newline="") as f:
        w = csv.writer(f, lineterminator="\n")
        w.writerow(["path", "sourceDiscX", "sourceDiscY", "sourceDiscDistance", "framingBand", "locatorScore", "locatorFallback",
                    "checkDiscX", "checkDiscY", "locatorGap", "locatorsDisagree", "cropOutsideFundus", "cropDiscX", "cropDiscY", "cropDiscOffset"])
        for r, d, b, c, x, o, ic in zip(rows, od, band, chk, disagree, outside, in_crop):
            w.writerow([r["path"], d["x"], d["y"], d["distance"], int(b), d["score"], int(d["fallback"]), c["x"], c["y"], c["gap"], int(x), o,
                        ic["discX"], ic["discY"], ic["discDistance"]])
    fpath.with_name(fpath.name + ".tmp").replace(fpath)

    def subset_counts(sel: np.ndarray) -> dict[str, Any]:
        return {p: {"GON+": int((sel & (part == p) & (y == 1)).sum()), "GON-": int((sel & (part == p) & (y == 0)).sum())} for p in ("train", "holdout")}

    def by_class(v: np.ndarray, qs: tuple[float, ...] = (0.25, 0.5, 0.75)) -> dict[str, list[float]]:
        return {lab: [round(float(q), 3) for q in np.quantile(v[y == c], qs)] for lab, c in (("GON+", 1), ("GON-", 0))}

    names = list(stats[0])
    S = np.array([[s[k] for k in names] for s in stats])
    pick = lambda keys: S[:, [names.index(k) for k in keys]]  # noqa: E731
    border = [k for k in names if k.startswith(("ring", "outside")) or k in ("darkShare", "blackShare")]
    colour = [k for k in names if k.startswith(("mean", "std")) or k in ("coreMean", "brightShare")]
    crop_disc = np.c_[offset, np.abs([d["discX"] for d in in_crop]), [d["discY"] for d in in_crop]]
    pixel_sets = {
        "discInCrop (the brightest disc-sized blob of the saved crop: distance from the centre, |x|, y)": (crop_disc, m["features"]),
        "cropOutsideFundus (share of the crop circle beyond the fundus edge: the black crescent)": (outside[:, None], m["features"]),
        f"imageStatistics (all {len(names)} global statistics of the crop)": (S, m["features"]),
        "imageStatisticsAcquisition (bytes, sharpness, high-pass energy, noise)": (pick(ACQUISITION_STATS), m["features"]),
        "imageStatisticsColour (channel means and spreads, core brightness, bright share)": (pick(colour), m["features"]),
        "imageStatisticsBorder (ring, sectors, outside the circle, dark share: where the crop meets the fundus edge)": (pick(border), m["features"]),
        f"spotMap (24 x 24 cells of bright spots up to {CROP_SPOT_RADIUS} px: dust, reflexes and the disc)": (np.array(maps), m["map"]),
        f"spotMapOutsideDisc (the same with {CROP_DISC_BLANK} of the crop radius around the centre blanked)": (np.array(maps_nd), m["map"]),
    }
    image_result: dict[str, Any] = {
        "slug": SLUG,
        "checkedAt": datetime.now(tz=timezone.utc).isoformat(timespec="seconds"),
        "manifestSha256": manifest_sha,
        "splitSha256": hashlib.sha256(spath.read_bytes()).hexdigest(),
        "why": (
            "Shortcut baselines of the optic-disc crops (the user's decision of 2026-10-08: crop to the optic disc and re-check). "
            "A model's hold-out AUROC is evidence of glaucoma detection only where its 95% interval clears the strongest of these "
            "and of metadata-probe.json (and of compute_baselines.py's standard sets). The features carry no semantics of the "
            "disease; image statistics of a disc crop can also hold real signal (a pale, cupped disc is brighter), which these "
            "data cannot separate from acquisition."
        ),
        "method": (
            "Features of every saved 384 px crop, label-free, and of its crop geometry (manifest.csv). Models fitted on the train "
            "rows only: grouped 5-fold CV over the split.csv clusters (StratifiedGroupKFold, seed 20261007), then fitted on all "
            "train rows and scored on the hold-out."
        ),
        "locator": {
            "rule": (
                f"locate_optic_disc version {LOC_VERSION} on the fundus square resized to {LOC_SIDE} px: inside {LOC_SEARCH} R and "
                f"outside white glare (blue / red above {LOC_GLARE_BLUE_RED}), four clipped z-scores: a cleaned disc-sized blob "
                f"(closing {LOC_CLOSE_PX} px, opening {LOC_OPEN_PX} px, Difference of Gaussians {LOC_DOG[0]} minus {LOC_DOG[1]} R), "
                f"a compact bright spot (the 4b Difference of Gaussians), the vessel density and the vessel convergence (orientation "
                f"diversity within {LOC_DIVERSITY_SIGMA} R); stage 1 picks the region with weights {LOC_COARSE_WEIGHTS}, stage 2 "
                f"re-centres within {LOC_FINE_RADIUS} R with weights {LOC_FINE_WEIGHTS}; crop of half-side {CROP_HALF} R around it, "
                "black outside its inscribed circle"
            ),
            "secondOpinion": (
                f"the 4b locator (locate_disc: Difference of Gaussians {DISC_DOG[0]} minus {DISC_DOG[1]} px at 384 px) on the same "
                f"fundus; checks/{DISC_CROP_FILE} and framing.csv locatorGap; a gap above {LOCATOR_DISAGREE} R puts the image "
                "on the review list"
            ),
            "visualCheck": f"ml/datasets/{SLUG}.json preCrop.locatorReview (the crops that miss the disc, from a look at every crop on its source photograph)",
            "file": f"imaging/{SLUG}/checks/framing.csv",
            "fallbacks": {lab: int(sum(1 for d, c in zip(od, y) if d["fallback"] and c == v)) for lab, v in (("GON+", 1), ("GON-", 0))},
            "disagreements": {
                "count": {lab: int((disagree & (y == v)).sum()) for lab, v in (("GON+", 1), ("GON-", 0))},
                "images": [rows[i]["path"] for i in np.argsort(-gaps, kind="stable") if disagree[i]],
            },
        },
        "majorityRate": {"train": scores(y[train], y[train])["majorityRate"], "holdout": scores(y[hold], y[hold])["majorityRate"]},
        "crop": {
            "sourceDiscDistanceQuartiles": by_class(dist),
            "sourceShareBeyond0.6R": {lab: round(float((dist[y == v] > 0.6).mean()), 3) for lab, v in (("GON+", 1), ("GON-", 0))},
            "cropLeavesFundusShare": {lab: round(float((outside[y == v] > 0).mean()), 3) for lab, v in (("GON+", 1), ("GON-", 0))},
            "cropOutsideFundusQuartiles": by_class(outside, (0.5, 0.75, 0.9)),
            "discInCropOffsetQuartiles": by_class(offset),
            "unfittedSourceDiscDistanceAuroc": {p: scores(y[sel], -dist[sel])["auroc"] for p, sel in (("train", train), ("holdout", hold))},
            "subsetCounts": {
                "framingBand": subset_counts(band),
                "sizeOverlap": subset_counts(overlap),
                "framingBandAndSizeOverlap": subset_counts(band & overlap),
                "cropInsideFundus": subset_counts(outside == 0),
            },
        },
        "statisticNames": names,
        "probes": {},
    }
    for name, (X, models) in pixel_sets.items():
        image_result["probes"][name] = baseline(X, y, clusters, train, hold, models, subsets)

    def file_margins(r: dict[str, Any]) -> list[float]:
        w = r["extra"]["fileWidth"]
        x0, y0, x1, y1 = r["extra"]["fundusBox"]
        return [x0 / w, y0 / w, (w - x1) / w, (r["extra"]["fileHeight"] - y1) / w]

    ex = [r["extra"] for r in rows]
    file_keys = {
        "fileBytes": [[e["fileBytes"]] for e in ex],
        "fileWidthHeight": [[e["fileWidth"], e["fileHeight"]] for e in ex],
        "fileFormat (PNG vs JPEG)": [[1.0 if e["fileFormat"] == "PNG" else 0.0] for e in ex],
        "fundusDiameter (source size of the fundus circle)": [
            [dc[r["path"]]["fundusSide"], dc[r["path"]]["fundusSide"] / r["extra"]["fileWidth"]] for r in rows
        ],
        "savedFileBytes": [[r["bytes"]] for r in rows],
        "savedWidthHeight": [[r["width"], r["height"]] for r in rows],
    }
    meta_sets = {k: np.array(v, dtype=float) for k, v in file_keys.items()}
    meta_sets["authorsCropMargins (fundus box in the file; not in the saved crop)"] = np.array([file_margins(r) for r in rows])
    meta_sets["fileSizeImageSizeFormat (all file metadata above, without the margins)"] = np.hstack(list(meta_sets[k] for k in file_keys))
    meta_sets["savedImageMargins (pixels of the saved crop)"] = np.array(margins, dtype=float)
    meta_sets["qualityScore (dataset field, FundusQ-Net)"] = np.array([[e["qualityScore"]] for e in ex])
    # Facts of the source photograph that no crop of the saved image can change (review of 2026-10-08):
    # the manifest keeps them (they say how the crop was made), so they stay in the bar.
    source = np.hstack([meta_sets[k] for k in ("fileBytes", "fileWidthHeight", "fileFormat (PNG vs JPEG)", "fundusDiameter (source size of the fundus circle)")])
    authors = meta_sets["authorsCropMargins (fundus box in the file; not in the saved crop)"]
    framing = np.array([[d["distance"], abs(d["x"]), d["y"]] for d in od], dtype=float)
    meta_sets["sourceFileAndMargins (source bytes, size, format, fundus diameter and the authors' margins: no crop changes them)"] = np.hstack([source, authors])
    meta_sets["sourceFileAll (the same plus the Quality Score)"] = np.hstack([source, authors, meta_sets["qualityScore (dataset field, FundusQ-Net)"]])
    meta_sets["sourceFraming (where the photographer put the optic disc: distance from the centre, |x|, y of the located disc; the crop removes it from the pixels)"] = framing
    meta_sets["sourceFileMarginsFraming (source file facts, the authors' margins and the source framing together)"] = np.hstack([source, authors, framing])

    def crosstab(key: Callable[[dict[str, Any]], Any], sel: np.ndarray) -> dict[str, int]:
        return {f"{k}|{lab}": n for (k, lab), n in sorted(Counter((key(r), r["label"]) for r, s in zip(rows, sel) if s).items())}

    meta_result: dict[str, Any] = {
        "slug": SLUG,
        "checkedAt": image_result["checkedAt"],
        "manifestSha256": manifest_sha,
        "splitSha256": image_result["splitSha256"],
        "method": image_result["method"] + " Features: the manifest's record of the source file and of the crop, and the saved file.",
        "seeAlso": f"imaging/{SLUG}/checks/image-probe.json (baselines of the saved crops: image statistics, crop geometry, spot maps)",
        "images": int(len(y)),
        "majorityRate": image_result["majorityRate"],
        "crossTabs": {
            p: {
                "fileWidthBin|label": crosstab(lambda r: "<=1910" if r["extra"]["fileWidth"] <= SIZE_OVERLAP_MAX_WIDTH else ">1910", sel),
                "fileFormat|label": crosstab(lambda r: r["extra"]["fileFormat"], sel),
                "qualityScoreFloor|label": crosstab(lambda r: int(r["extra"]["qualityScore"]), sel),
                "savedSize|label": crosstab(lambda r: f"{r['width']}x{r['height']}", sel),
                "savedMarginsDistinct": len({tuple(mg) for mg, s in zip(margins, sel) if s}),
            }
            for p, sel in (("all", np.ones(len(y), bool)), ("train", train), ("holdout", hold))
        },
        "probes": {name: baseline(X, y, clusters, train, hold, m["metadata"], subsets) for name, X in meta_sets.items()},
    }
    # Each file's strongestHoldoutBaseline is its own: compute_baselines.py reads both files (each bound by
    # manifestSha256 and splitSha256) and counts the best of each, so the source facts stay in the bar under
    # their own name and a pixel probe is never credited with a metadata score. strongestOfBothFiles says
    # which of the two is higher.
    pixel_best = strongest_baseline({"image-probe.json": image_result["probes"]})
    src_best = strongest_baseline({"metadata-probe.json": meta_result["probes"]})
    both = strongest_baseline({"image-probe.json": image_result["probes"], "metadata-probe.json": meta_result["probes"]})
    for res, own in ((image_result, pixel_best), (meta_result, src_best)):
        if own is not None:
            own = {**own, "note": f"the strongest probe of {own['file']}, fitted on the train rows only and scored on the hold-out"}
        res["strongestHoldoutBaseline"] = own
        res["strongestPixelBaseline"] = pixel_best
        res["strongestSourceFactBaseline"] = src_best
        res["strongestOfBothFiles"] = both
    _write_json(checks_dir(SLUG, root) / "metadata-probe.json", meta_result)
    image_result["elapsedSeconds"] = round(time.time() - t0, 1)
    _write_json(checks_dir(SLUG, root) / "image-probe.json", image_result)
    return image_result


# -- the ingest --


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Ingest HYGD v1.1.0 into the glaucoma data folder")
    ap.add_argument("--resume", action="store_true", help="continue an earlier run's manifest")
    ap.add_argument("--data-root", default=None, help="default: IMAGING_DATA_ROOT or C:\\SoftWellnessData")
    mode = ap.add_mutually_exclusive_group()
    mode.add_argument("--same-eye", action="store_true", help="no ingest: search the saved images for one eye under two groups (checks/same-eye.json)")
    mode.add_argument("--probe", action="store_true", help="no ingest: shortcut baselines on the split (checks/metadata-probe.json, image-probe.json, framing.csv)")
    mode.add_argument("--fetch-sources", metavar="DIR", default=None, help="no ingest: copy Labels.csv, SHA256SUMS.txt and the kept images into DIR (checked)")
    ap.add_argument("--sources", metavar="DIR", default=None, help="ingest: read Labels.csv and the images from a --fetch-sources copy where they match SHA256SUMS.txt (fetched fresh from physionet.org); anything else comes from the bucket")
    ap.add_argument("--log-label", default=LOG_LABEL, help=f"Phase 4 log label (default {LOG_LABEL})")
    args = ap.parse_args(argv)
    t0 = time.time()
    if args.fetch_sources:
        from fetch_remote import FetchLog  # noqa: PLC0415

        res = fetch_sources(Path(args.fetch_sources), log=FetchLog.for_label(args.log_label))
        print(json.dumps(res, indent=1))
        print(f"free bytes after: {free_bytes():,}; elapsed {time.time() - t0:.1f} s")
        return 0
    if args.same_eye or args.probe:
        from imaging_common import imaging_data_root, load_dataset_config  # noqa: PLC0415

        imaging_data_root(args.data_root)
        if args.same_eye:
            res = same_eye_search(args.data_root)
            brief = {k: res[k] for k in ("images", "keypointsPerImage", "candidatePairs", "withinGroupPairs", "withinGroupScored", "withinGroupR",
                                         "withinGroupRHistogram", "crossGroupScored", "crossGroupR", "reviewBar", "verdict")}
            print(json.dumps(brief, indent=1))
            for p in res["toReview"]:
                state = _reviewed_as(p, (load_dataset_config(SLUG) or {}).get("sameEyeCheck", {}).get("reviewed") or []) or "NOT REVIEWED"
                print(f"  to review: {p['a']} ({p['groupA']}, {p['labelA']}) ~ {p['b']} ({p['groupB']}, {p['labelB']}): r {p['r']}, {p['inliers']} inliers, scale {p['scale']}: {state}")
            print(f"elapsed {res['elapsedSeconds']} s")
            return 0 if res["verdict"] == "ok" else 1
        res = probe(args.data_root)
        print(json.dumps({k: res[k] for k in ("majorityRate", "crop", "strongestPixelBaseline", "strongestSourceFactBaseline", "strongestOfBothFiles")}, indent=1))
        print(f"  locators disagree (> {LOCATOR_DISAGREE} R): {res['locator']['disagreements']['count']}; fallbacks {res['locator']['fallbacks']}")
        for name, v in res["probes"].items():
            print(f"  {name[:72]:72s} holdout AUROC {v['bestHoldoutAuroc']}, accuracy {v['bestHoldoutAccuracy']}")
        print(f"elapsed {time.time() - t0:.1f} s")
        return 0

    cache = Path(args.sources) if args.sources else None
    with Ingest(SLUG, log_label=args.log_label, resume=args.resume, root=args.data_root) as job:
        check_precrop(job.config)
        ensure_free(150_000_000, step="HYGD ingest (images are held in memory; about 30 MB of processed copies are written)")
        from imaging_common import checks_dir  # noqa: PLC0415

        disc_log = DiscCropLog(checks_dir(SLUG, args.data_root) / DISC_CROP_FILE, resume=args.resume)

        # 1. The published checksums, from physionet.org itself.
        r = job.session.get(FILES_URL + "SHA256SUMS.txt", timeout=TIMEOUT)
        r.raise_for_status()
        job.log.download(FILES_URL + "SHA256SUMS.txt", len(r.content), "published SHA-256 of every HYGD file", f"HTTP {r.status_code}")
        sums = parse_sums(r.text)
        job.fetched.append({"url": FILES_URL + "SHA256SUMS.txt", "bytes": len(r.content), "how": "whole file", "why": "published SHA-256 of every file"})

        # 2. The bucket listing (sizes) and Labels.csv, both checked against the checksums.
        sizes, n_req, n_bytes = s3_listing(job.session)
        job.log.download(f"{S3_URL}?list-type=2&prefix={S3_PREFIX}", n_bytes, "S3 bucket listing of the HYGD version folder (file sizes)", f"ok, {n_req} request(s), {len(sizes)} keys")
        job.fetched.append({"url": f"{S3_URL}?list-type=2&prefix={S3_PREFIX}", "bytes": n_bytes, "how": "listing", "why": "file sizes"})
        missing = sorted(set(sums) - set(sizes))
        if missing:
            raise MetadataError(f"the bucket lacks {len(missing)} file(s) that SHA256SUMS.txt lists, e.g. {missing[:5]}")
        labels_bytes = read_cached(cache, "Labels.csv", size=sizes["Labels.csv"], sha256=sums["Labels.csv"])
        if labels_bytes is not None:
            job.log.command(f"read {cache / 'Labels.csv'}", "labels, patients and quality scores (source copy)", "size and SHA-256 match SHA256SUMS.txt")
            job.fetched.append({"url": f"{S3_URL}{S3_PREFIX}Labels.csv", "bytes": len(labels_bytes), "how": f"source copy in {cache} (--fetch-sources), SHA-256 checked", "why": "labels and groups"})
        else:
            labels_bytes, _ = fetch_bytes(f"{S3_URL}{S3_PREFIX}Labels.csv", size=sizes["Labels.csv"], sha256=sums["Labels.csv"])
            job.log.download(f"{S3_URL}{S3_PREFIX}Labels.csv", len(labels_bytes), "labels, patients and quality scores", "ok, size and SHA-256 match SHA256SUMS.txt")
            job.fetched.append({"url": f"{S3_URL}{S3_PREFIX}Labels.csv", "bytes": len(labels_bytes), "how": "whole file, in memory", "why": "labels and groups"})
        meta = parse_labels(labels_bytes.decode("utf-8"))

        images = {k[len("Images/") :]: h for k, h in sums.items() if k.startswith("Images/")}
        if set(images) != set(meta):
            raise MetadataError(
                f"Labels.csv and SHA256SUMS.txt disagree: {len(set(images) - set(meta))} images without a row, "
                f"{len(set(meta) - set(images))} rows without an image"
            )
        summary_all = summarise(meta)
        check_expected(summary_all, job.config.get("expected") or {})

        # 3. Byte-identical copies (from the published hashes): keep one, merge the patients they link.
        keep, dropped, group_of = link_duplicates(meta, images)
        for copy, kept in sorted(dropped.items()):
            job.drop("byte-identical copy of another HYGD image (same published SHA-256); one copy kept", example=f"{copy} = {kept}")
        merged_groups = sorted({g for g in group_of.values() if "+" in g})
        job.note(f"patient groups merged because they share a byte-identical image: {merged_groups}")
        summary_kept = summarise(meta, keep)

        # 4. Every kept image: read (source copy or bucket), checked, cropped by the one rule, processed.
        todo = [k for k in keep if not job.has(k)]
        local: dict[str, bytes] = {}
        for k in todo:
            data = read_cached(cache, f"Images/{k}", size=sizes[f"Images/{k}"], sha256=images[k])
            if data is not None:
                local[k] = data
        items = [(k, f"{S3_URL}{S3_PREFIX}Images/{k}", sizes[f"Images/{k}"], images[k]) for k in todo if k not in local]

        def read_all() -> Iterator[tuple[str, bytes, int]]:
            for k in todo:
                if k in local:
                    yield k, local.pop(k), 0
            yield from fetch_many(items)

        total = attempts = from_copy = from_copy_bytes = 0
        formats: Counter = Counter()
        located: Counter = Counter()
        t1 = time.time()
        for name, data, n_attempts in read_all():
            if n_attempts:
                total += len(data)
                attempts += n_attempts
            else:
                from_copy += 1
                from_copy_bytes += len(data)
            fmt = file_format(data)
            rec = meta[name]
            formats[(fmt, rec["label"])] += 1
            try:
                src = load_pixels(data, name=name)
                fundus, field = fundus_crop(src.array)
            except UnsupportedImage as exc:
                job.drop("unreadable image or no fundus found", example=f"{name}: {exc}")
                continue
            disc = locate_optic_disc(fundus)
            check = locate_disc(_resized(fundus, 384))  # the 4b locator, as a second opinion only
            gap = locator_gap({"discX": disc["x"], "discY": disc["y"]}, check)
            crop, geometry = optic_disc_crop(fundus, disc)
            located["glare everywhere (maximum taken anyway)" if disc["fallback"] else "outside glare"] += 1
            left, top = field["discOrigin"]
            cl, ct, cs = geometry["cropBox"]
            # manifest.csv keeps the source file's facts and where the saved crop sits in the file
            # (discOrigin, discDiameter: the saved crop's origin and side in source pixels, the keys the
            # full-field crop used, which compute_baselines.py turns into the source framing);
            # the locator's own numbers go to checks/disc-crop.csv.
            extra = {
                "patient": rec["patient"],
                "imageIndex": rec["index"],
                "qualityScore": rec["quality"],
                "fileFormat": fmt,
                "fileBytes": len(data),
                "fileWidth": src.width,
                "fileHeight": src.height,
                "fundusBox": field["fundusBox"],
                "discOrigin": [left + cl, top + ct],
                "discDiameter": cs,
                "preCrop": PRECROP["rule"],
            }
            assert tuple(extra) == MANIFEST_EXTRAS
            row = job.add(
                name,
                SourcePixels(crop, src.mode, src.bits, dict(src.info)),
                source_member=f"s3://physionet-open/{S3_PREFIX}Images/{name}",
                group=group_of[name],
                label=rec["label"],
                extra=extra,
                source=SOURCE_ID,
            )
            if row is not None:
                disc_log.add(row["path"], disc, check, gap, geometry, field)
        dt = time.time() - t1
        if from_copy:
            job.log.command(
                f"read {cache / 'Images'} (<{from_copy} files>, {from_copy_bytes:,} bytes)",
                "the HYGD images from the --fetch-sources copy",
                f"every size and SHA-256 matched SHA256SUMS.txt fetched now from physionet.org; {dt:.0f} s with the crop",
            )
            job.fetched.append(
                {"url": f"{S3_URL}{S3_PREFIX}Images/", "files": from_copy, "bytes": from_copy_bytes, "how": f"source copy in {cache} (--fetch-sources), size and SHA-256 checked", "why": "images"}
            )
        if items:
            job.log.download(
                f"{S3_URL}{S3_PREFIX}Images/<{len(items)} files>",
                total,
                "the HYGD images, one at a time into memory, never written to disk",
                f"ok, every size and SHA-256 matched SHA256SUMS.txt, {attempts - len(items)} retries, {dt:.0f} s",
            )
            job.fetched.append(
                {"url": f"{S3_URL}{S3_PREFIX}Images/", "files": len(items), "bytes": total, "how": "per-file GET into memory, size and SHA-256 checked", "why": "images"}
            )
        disc_log.close()
        job.note(f"file formats by label (format, label): {sorted((f'{f}|{y}', n) for (f, y), n in formats.items())}")
        job.note(f"optic disc located (locate_optic_disc): {dict(located)}; per image: checks/{DISC_CROP_FILE}")

        out = job.finish(
            verified={
                "labels": (
                    "Labels.csv column Label: exactly 'GON+' (548 images, 186 patients) and 'GON-' (199 images, 102 "
                    "patients), as the project page and README state; no patient carries both. The page says the labels "
                    "come from a full ophthalmic examination with OCT, visual fields and follow-up; its labelling section "
                    "says at least a year of follow-up, its inclusion criteria a minimum of 6 months with at least two "
                    "follow-up examinations."
                ),
                "group": (
                    "Labels.csv column Patient: 288 values (0 to 288 without 182; the README says IDs start at 1); the x in "
                    "every x_y.jpg equals Patient. SHA256SUMS.txt shows 6 images repeated under a second Patient ID "
                    "(65/81/110/180 linked, 187/197, 239/257): those IDs are merged into one group each, and one copy of "
                    "every byte-identical image is kept."
                ),
            },
            extra={
                "metadataSummaryAllRows": summary_all,
                "metadataSummaryKept": summary_kept,
                "duplicateCopiesDropped": dict(sorted(dropped.items())),
                "mergedGroups": merged_groups,
                "preCrop": PRECROP,
                "opticDiscLocated": dict(located),
                "fileFormatsByLabel": {f"{f}|{y}": n for (f, y), n in sorted(formats.items())},
            },
        )
    print(f"source.json: {out}")
    print(f"kept: {dict(job.kept)} dropped: {dict(job.dropped)}")
    print(f"summary (all rows): {summary_all}")
    print(f"summary (kept): {summary_kept}")
    print(f"free bytes after: {free_bytes():,}; elapsed {time.time() - t0:.1f} s")
    return 0


if __name__ == "__main__":
    sys.exit(main())

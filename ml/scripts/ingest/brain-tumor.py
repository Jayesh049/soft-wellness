#!/usr/bin/env python3
"""Ingest MedOtter/BraTS-TCGA (axial FLAIR slices) into <root>/imaging/brain-tumor/.

Task: glioma (GBM or lower-grade) abnormality visible on this axial FLAIR slice
(docs/phase-4/dataset-plan.md section 2). It is not a general brain-tumour detector: the
volumes are skull-stripped and co-registered to one template, so ordinary uploads are out
of distribution.

What this script reads, all pinned to one commit of the Hub repository (config "revision"):
  * the repository tree (huggingface_hub list_repo_tree): names, sizes, LFS SHA-256;
  * README.md (licence line, mask values) and train.jsonl (one record per patient:
    patient_id, cohort, gt_tier, mask), read into memory;
  * per patient only two files: the FLAIR volume and the train.jsonl "mask" file (the
    GlistrBoost mask manually corrected by a neuroradiologist, or for the 8 patients
    without one the automated GlistrBoost mask, as the README recommends). Each is
    downloaded whole (about 2 MB and 20 KB) into <root>/_tmp/brain-tumor, size and
    SHA-256 checked, sliced, and deleted at once. T1, T1Gd, T2, the other mask, the
    radiomic CSVs and the 2-D parquet are never downloaded.

Labels (derived per slice from the mask, as the plan says; the data has no label column):
  * mask values must be 0 (background), 1 (necrotic / non-enhancing core), 2 (edema) or
    4 (enhancing tumour), the README's BraTS convention; anything else stops the ingest;
  * positive (1): at least MIN_TUMOUR_PIXELS (50) non-zero mask voxels on the slice;
  * negative (0): the slice's mask is empty, which means "no annotated tumour on this
    slice", not "no tumour visible": a negative just past the end of the annotated tumour
    can still show a faint continuation of the lesion (review 2026-10-08: about 1 or 2 in
    15 of the negatives 1 to 3 mm past the mask's z-range, by eye). They are kept, because
    dropping every negative next to the tumour would also remove the hardest true
    negatives and flatter the hold-out score; --probe lists them (edgeNegatives) so an
    evaluation can be repeated without them;
  * 1 to 49 tumour voxels: dropped from training and evaluation, counted and reported.
Group: the TCGA patient barcode (train.jsonl patient_id, equal to the patient folder);
each patient has exactly one scan date. extra.cohort (gbm / lgg) is the split stratum.
Every patient gives slices of both classes, so the scanner, site and cohort of a patient
cannot tell the classes apart.

Slices: the FLAIR's own orientation (nibabel io_orientation of the FLAIR affine) is
applied to the FLAIR and to the mask array alike, because the README warns that "the
corrected files can carry slightly different NIfTI headers than the images: take geometry
from the image volume". Axial slices at relative positions 0.2 to 0.8 of the volume, every
third one (imaging_process.slice_positions). All volumes sit on the same 1 mm template
grid, so one z index is one anatomical level for every patient. A slice without any brain
voxel is dropped (counted).

Window: one window per volume, the 0.5th to 99.5th percentile of its non-zero (brain)
voxels (imaging_process.volume_window), applied to every slice of that volume, positive
and negative alike. FLAIR is in arbitrary scanner units that differ between the 11 TCGA
sites, so one numeric window for all volumes would map brain tissue to different grey
levels per site; the per-volume rule is one fixed rule. The window of every volume is
recorded (source.json patients[...].window). Consequence (review 2026-10-08): the top
0.5% of a volume's brain voxels are mostly its FLAIR-bright lesion, so pixels at 255 sit
almost only on positive slices. That is the FLAIR hyperintensity itself, not a product of
this window: the share of brain pixels brighter than 1.5 x the volume's FLAIR median, a
threshold the tumour does not set, separates the classes more (z-matched AUROC 0.89)
than the share at 255 (0.79). A single slice windowed on its own would map differently,
one more reason ordinary uploads are out of distribution.

Checks per patient (source.json "patients"): mask header against the FLAIR header; mask
values; the share of tumour voxels outside the brain and the FLAIR contrast inside the
mask (mean FLAIR inside the mask over the brain mean), also for the mask mirrored along z.
Only a misplacement along z changes a slice's label, so a mask lines up when at most
MAX_OUTSIDE_SHARE of its voxels lie outside the brain and its contrast beats its z-mirror's;
otherwise the patient is dropped, counted and reported. (A first rule, a fixed contrast
floor of 1.05, dropped TCGA-DU-5872 on 2026-10-08: its mask outlines a large cystic tumour
whose dark core pulls the mean down, checked by eye on a mask overlay; it was replaced.)

Volume duplicates: a 20 x 20 x 16 block-mean fingerprint of every windowed FLAIR is kept in
checks/volume-fingerprints/; after the ingest the Pearson correlation of every pair of
patients is written to checks/volume-duplicates.json. One scan filed under two barcodes
would correlate near 1; slice-level pHash near pairs between two patients are then
anatomical look-alikes of the shared template, not copies. This check is what stands in
for the pHash merge: the config sets split.nearDuplicateMaxDistance to -1 (see its
nearDuplicateNote), and --probe refuses unless checks/volume-duplicates.json covers every
patient of the manifest with a "no duplicate volume" verdict.

Slice position: the band does not remove position as a cue (positive share about 0.19
at z 31, 0.92 at z 70, 0.40 at z 121), so a hold-out AUROC must be read next to the
z-matched AUROC (z_matched_auroc: positive and negative slices compared only at the same
level, where position alone scores 0.5); --probe reports both for every metadata probe.

    python ml/scripts/ingest/brain-tumor.py             # fresh ingest
    python ml/scripts/ingest/brain-tumor.py --resume    # continue after an error or a cut
    python ml/scripts/split_grouped.py --slug brain-tumor
    python ml/scripts/check_duplicate_leakage.py --layout split --slug brain-tumor
    python ml/scripts/check_shortcut_leakage.py --layout split --slug brain-tumor
    python ml/scripts/ingest/brain-tumor.py --probe     # metadata-only probe on the split
"""
from __future__ import annotations

import argparse
import hashlib
import json
import random
import re
import sys
import threading
import time
from collections import Counter, defaultdict, deque
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import numpy as np  # noqa: E402

from fetch_remote import FetchError, FetchLog, HfFile, ensure_free, free_bytes, hf_download, hf_list, hf_resolve_url, hf_revision, make_session  # noqa: E402
from imaging_ingest import Ingest  # noqa: E402
from imaging_process import Volume, slice_positions, volume_slice, volume_window  # noqa: E402

SLUG = "brain-tumor"
LOG_LABEL = "ingest:brain-tumor"
SOURCE_ID = "brats-tcga"
REPO = "MedOtter/BraTS-TCGA"

MIN_TUMOUR_PIXELS = 50
BAND = (0.2, 0.8)
STEP = 3
MASK_VALUES = frozenset({0, 1, 2, 4})
COHORTS = ("gbm", "lgg")
TIERS = {"manually_corrected": "_GlistrBoost_ManuallyCorrected.nii.gz", "glistrboost_auto": "_GlistrBoost.nii.gz"}
PATIENT_RE = re.compile(r"TCGA-[0-9A-Z]{2}-[0-9A-Z]{4}")
FILE_RE = re.compile(r"dataset/(gbm|lgg)/(TCGA-[0-9A-Z]{2}-[0-9A-Z]{4})/(TCGA-[0-9A-Z]{2}-[0-9A-Z]{4})_(\d{4}\.\d{2}\.\d{2})_(.+)")
MAX_OUTSIDE_SHARE = 0.02  # a mask with more of its voxels on zero FLAIR does not line up
FINGERPRINT_GRID = (20, 20, 16)
DUPLICATE_SUSPECT_R = 0.9  # template-removed fingerprint correlation that is looked at as a possible copy
WORKERS = 4  # download threads (--workers); huggingface_hub itself uses 8
PREFETCH_PER_WORKER = 2  # patients whose files may be downloading or waiting at once, per thread
ORDER_SEED = 20261007
PROGRESS_NAME = "ingest-progress.json"
README_LICENCE = "license: cc-by-3.0"
EDGE_MM = 3  # negatives this many slices (mm on the 1 mm grid) or fewer past the mask's z-range are listed as edge negatives
NO_DUPLICATE_VOLUME = "no duplicate volume"


class MetadataError(RuntimeError):
    """The dataset's own metadata contradicts the plan and the config: stop, do not work around it."""


class PatientProblem(RuntimeError):
    """One patient's files cannot be used (counted as a dropped patient, not raised further)."""


# -- metadata (pure functions, tested in ml/tests/test_ingest_brain_tumor.py) --


def parse_train_jsonl(text: str, tree: set[str] | None = None) -> list[dict[str, Any]]:
    """train.jsonl -> one record per patient, sorted by patient:
    {"patient", "group", "cohort", "tier", "site", "date", "flair", "mask"}.

    Raises MetadataError on a malformed line, a repeated patient_id, a barcode that is not
    TCGA-XX-XXXX, an unknown cohort or gt_tier, a FLAIR or mask path outside
    dataset/<cohort>/<patient_id>/, a "mask" that is not the manually corrected file when one
    exists (else the automated one), a gt_tier that disagrees with that choice, files of two
    scan dates, or (when `tree` is given) a path the repository does not hold.
    """
    out: dict[str, dict[str, Any]] = {}
    for n, line in enumerate(text.splitlines(), start=1):
        if not line.strip():
            continue
        try:
            r = json.loads(line)
        except json.JSONDecodeError as exc:
            raise MetadataError(f"train.jsonl:{n}: not JSON ({exc})") from None
        pid = str(r.get("patient_id") or "")
        if not PATIENT_RE.fullmatch(pid):
            raise MetadataError(f"train.jsonl:{n}: patient_id {pid!r} is not a TCGA barcode TCGA-XX-XXXX")
        if pid in out:
            raise MetadataError(f"train.jsonl:{n}: patient_id {pid} appears twice")
        cohort = r.get("cohort")
        if cohort not in COHORTS:
            raise MetadataError(f"train.jsonl:{n}: cohort {cohort!r} is neither gbm nor lgg")
        tier = r.get("gt_tier")
        if tier not in TIERS:
            raise MetadataError(f"train.jsonl:{n}: gt_tier {tier!r} is not one of {sorted(TIERS)}")
        dates = set()
        for key in ("image_flair", "mask", "mask_glistrboost", "mask_manually_corrected"):
            path = r.get(key)
            if path is None:
                continue
            m = FILE_RE.fullmatch(str(path))
            if not m or m.group(1) != cohort or m.group(2) != pid or m.group(3) != pid:
                raise MetadataError(f"train.jsonl:{n}: {key} {path!r} is not under dataset/{cohort}/{pid}/ with the patient's name")
            dates.add(m.group(4))
            if tree is not None and path not in tree:
                raise MetadataError(f"train.jsonl:{n}: {key} {path} is not in the repository tree")
        if not r.get("image_flair") or not str(r["image_flair"]).endswith("_flair.nii.gz"):
            raise MetadataError(f"train.jsonl:{n}: image_flair {r.get('image_flair')!r} is not a *_flair.nii.gz file")
        if len(dates) != 1:
            raise MetadataError(f"train.jsonl:{n}: {pid} files carry {len(dates)} scan dates {sorted(dates)}")
        corrected, auto = r.get("mask_manually_corrected"), r.get("mask_glistrboost")
        expected_mask = corrected or auto
        expected_tier = "manually_corrected" if corrected else "glistrboost_auto"
        if not expected_mask or r.get("mask") != expected_mask:
            raise MetadataError(f"train.jsonl:{n}: {pid} mask {r.get('mask')!r} is not the corrected mask (else the automated one) {expected_mask!r}")
        if tier != expected_tier or not str(expected_mask).endswith(TIERS[tier]):
            raise MetadataError(f"train.jsonl:{n}: {pid} gt_tier {tier!r} disagrees with its mask file {expected_mask!r}")
        out[pid] = {
            "patient": pid,
            "group": pid,
            "cohort": cohort,
            "tier": tier,
            "site": pid.split("-")[1],
            "date": next(iter(dates)),
            "flair": r["image_flair"],
            "mask": r["mask"],
        }
    if not out:
        raise MetadataError("train.jsonl holds no records")
    return [out[k] for k in sorted(out)]


def summarise(patients: list[dict[str, Any]]) -> dict[str, Any]:
    """Patient counts by cohort, mask tier and TCGA tissue-source site."""
    return {
        "patients": len(patients),
        "byCohort": dict(sorted(Counter(p["cohort"] for p in patients).items())),
        "byTierAndCohort": {f"{t}|{c}": n for (t, c), n in sorted(Counter((p["tier"], p["cohort"]) for p in patients).items())},
        "bySiteAndCohort": {f"{s}|{c}": n for (s, c), n in sorted(Counter((p["site"], p["cohort"]) for p in patients).items())},
    }


def check_expected(summary: dict[str, Any], expected: dict[str, Any]) -> None:
    """Stop when train.jsonl no longer holds the patients counted on 2026-10-08."""
    tiers = Counter()
    for key, n in summary["byTierAndCohort"].items():
        tiers[key.split("|")[0]] += n
    got = {
        "patients": summary["patients"],
        "gbmPatients": summary["byCohort"].get("gbm", 0),
        "lggPatients": summary["byCohort"].get("lgg", 0),
        "manuallyCorrectedMasks": tiers["manually_corrected"],
        "automatedMasks": tiers["glistrboost_auto"],
    }
    wrong = {k: (got[k], expected[k]) for k in got if k in expected and got[k] != expected[k]}
    if wrong:
        raise MetadataError(f"counts differ from ml/datasets/{SLUG}.json expected (got, expected): {wrong}")


def processing_order(patients: list[dict[str, Any]], seed: int = ORDER_SEED) -> list[dict[str, Any]]:
    """A fixed shuffle, so that a run cut short by the network still holds both cohorts and many sites."""
    order = sorted(patients, key=lambda p: p["patient"])
    random.Random(f"{seed}:order").shuffle(order)
    return order


# -- labels per slice (pure) --


def slice_label(tumour_pixels: int, min_pixels: int = MIN_TUMOUR_PIXELS) -> int | None:
    """1 at `min_pixels` or more tumour voxels, 0 for none, None (drop) in between."""
    if tumour_pixels < 0:
        raise ValueError("tumour pixel count cannot be negative")
    if tumour_pixels == 0:
        return 0
    return 1 if tumour_pixels >= min_pixels else None


def check_mask_values(mask: np.ndarray) -> list[int]:
    """The sorted mask values; MetadataError unless they are integers within {0, 1, 2, 4}."""
    if not np.all(np.isfinite(mask)) or np.any(mask != np.round(mask)):
        raise MetadataError("the mask holds non-integer values")
    values = sorted(int(v) for v in np.unique(mask))
    unknown = [v for v in values if v not in MASK_VALUES]
    if unknown:
        raise MetadataError(f"the mask holds values {unknown} outside the BraTS labels 0, 1, 2, 4")
    return values


def plan_slices(flair: np.ndarray, mask: np.ndarray, *, band: tuple[float, float] = BAND, step: int = STEP, min_pixels: int = MIN_TUMOUR_PIXELS) -> list[dict[str, Any]]:
    """For each axial slice the band selects: z, tumour and brain pixel counts, per-value mask
    counts, relative position, and either a label or the reason it is dropped."""
    if flair.shape != mask.shape or flair.ndim != 3:
        raise ValueError(f"FLAIR {flair.shape} and mask {mask.shape} must be the same 3-D grid")
    n = flair.shape[2]
    out = []
    for z in slice_positions(n, band, step=step):
        m = mask[:, :, z]
        tumour = int((m != 0).sum())
        brain = int((flair[:, :, z] != 0).sum())
        item: dict[str, Any] = {
            "z": int(z),
            "relZ": round(z / (n - 1), 4) if n > 1 else 0.0,
            "tumourPixels": tumour,
            "brainPixels": brain,
            "maskPixels": {str(v): int((m == v).sum()) for v in sorted(MASK_VALUES - {0})},
        }
        if brain == 0:
            item["label"], item["drop"] = None, "no brain voxels on the slice"
        else:
            label = slice_label(tumour, min_pixels)
            item["label"] = label
            if label is None:
                item["drop"] = f"1 to {min_pixels - 1} tumour pixels on the slice (too few to call)"
        out.append(item)
    return out


def alignment(flair: np.ndarray, mask: np.ndarray) -> dict[str, Any]:
    """Does the mask sit on the FLAIR? Share of tumour voxels outside the brain, and the FLAIR
    contrast inside the mask (also for the mask flipped along z, for the report)."""
    brain = flair != 0
    tumour = mask != 0
    n = int(tumour.sum())
    if n == 0:
        return {"tumourVoxels": 0, "outsideBrainShare": None, "flairContrast": None, "flairContrastZFlipped": None, "linesUp": False, "why": "empty mask"}
    brain_mean = float(flair[brain].mean()) if brain.any() else 0.0
    inside = tumour & brain
    flipped = tumour[:, :, ::-1] & brain
    contrast = float(flair[inside].mean()) / brain_mean if inside.any() and brain_mean > 0 else 0.0
    contrast_z = float(flair[flipped].mean()) / brain_mean if flipped.any() and brain_mean > 0 else None
    outside = 1.0 - int(inside.sum()) / n
    # Only a misplacement along z changes a slice's label, so the mask must sit on brighter
    # FLAIR than its own z-mirror. A fixed contrast floor (1.05, the first rule of 2026-10-08)
    # dropped TCGA-DU-5872, whose mask is on a large cystic tumour with a dark core.
    beats_mirror = contrast_z is None or contrast > contrast_z
    ok = outside <= MAX_OUTSIDE_SHARE and beats_mirror
    why = "" if ok else (
        f"{outside:.1%} of the mask lies outside the brain"
        if outside > MAX_OUTSIDE_SHARE
        else f"FLAIR contrast inside the mask {contrast:.3f} is not above its z-mirror's {contrast_z:.3f}"
    )
    return {
        "tumourVoxels": n,
        "outsideBrainShare": round(outside, 5),
        "flairContrast": round(contrast, 4),
        "flairContrastZFlipped": round(contrast_z, 4) if contrast_z is not None else None,
        "linesUp": ok,
        "why": why,
    }


def fingerprint(flair: np.ndarray, window: tuple[float, float], grid: tuple[int, int, int] = FINGERPRINT_GRID) -> np.ndarray:
    """Block means of the windowed (0..1) volume on a coarse grid: a volume-level duplicate fingerprint."""
    lo, hi = window
    v = np.clip((flair - lo) / max(hi - lo, 1e-6), 0.0, 1.0)
    for axis, g in enumerate(grid):
        n = v.shape[axis]
        edges = np.linspace(0, n, g + 1).astype(int)
        sums = np.add.reduceat(v, edges[:-1], axis=axis)
        counts = np.diff(edges).astype(np.float32)
        shape = [1, 1, 1]
        shape[axis] = g
        v = sums / counts.reshape(shape)
    return v.astype(np.float32)


def volume_correlations(prints: dict[str, np.ndarray], top: int = 10, *, remove_template: bool = False) -> dict[str, Any]:
    """Pearson r of every pair of fingerprints: the highest pairs and the distribution.

    remove_template=True first subtracts the mean fingerprint of all patients (the shared
    template anatomy), so distinct patients fall near r 0 and only a copy stays near 1.
    """
    names = sorted(prints)
    if len(names) < 2:
        return {"patients": len(names), "pairs": 0, "top": [], "quantiles": None}
    X = np.stack([prints[k].ravel().astype(np.float64) for k in names])
    if remove_template:
        X = X - X.mean(axis=0, keepdims=True)
    X = X - X.mean(axis=1, keepdims=True)
    X /= np.maximum(np.linalg.norm(X, axis=1, keepdims=True), 1e-12)
    C = X @ X.T
    iu = np.triu_indices(len(names), k=1)
    vals = C[iu]
    order = np.argsort(-vals)[:top]
    return {
        "patients": len(names),
        "pairs": int(len(vals)),
        "top": [{"a": names[iu[0][i]], "b": names[iu[1][i]], "r": round(float(vals[i]), 4)} for i in order],
        "quantiles": {f"p{q}": round(float(np.percentile(vals, q)), 4) for q in (50, 90, 99, 100)},
    }


# -- volumes --


def load_pair(flair_path: str | Path, mask_path: str | Path) -> tuple[np.ndarray, np.ndarray, dict[str, Any]]:
    """(FLAIR float32, mask, header facts), both arrays in the FLAIR's canonical (RAS) orientation."""
    import nibabel as nib  # noqa: PLC0415

    fi, mi = nib.load(str(flair_path)), nib.load(str(mask_path))
    if fi.shape != mi.shape or len(fi.shape) != 3:
        raise PatientProblem(f"FLAIR grid {fi.shape} and mask grid {mi.shape} differ")
    ornt = nib.orientations.io_orientation(fi.affine)
    flair = nib.orientations.apply_orientation(np.asarray(fi.get_fdata(dtype=np.float32)), ornt).astype(np.float32)
    mask = nib.orientations.apply_orientation(np.asarray(mi.dataobj), ornt)
    facts = {
        "shape": [int(x) for x in fi.shape],
        "zooms": [round(float(z), 4) for z in fi.header.get_zooms()[:3]],
        "flairDtype": str(fi.get_data_dtype()),
        "maskDtype": str(mi.get_data_dtype()),
        "flairAxcodes": "".join(nib.aff2axcodes(fi.affine)),
        "maskAxcodes": "".join(nib.aff2axcodes(mi.affine)),
        "maskAffineMatchesFlair": bool(np.allclose(fi.affine, mi.affine, atol=1e-3)),
    }
    return np.ascontiguousarray(flair), np.ascontiguousarray(mask), facts


class LockedLog(FetchLog):
    """The ingest's FetchLog, safe to append to from the download threads."""

    def __init__(self, inner: FetchLog):  # noqa: D107 - shares the file of `inner`
        self.path = inner.path
        self._lock = threading.Lock()

    def _append(self, line: str) -> None:
        with self._lock:
            super()._append(line)


_local = threading.local()


def _session():
    if not hasattr(_local, "session"):
        _local.session = make_session()
    return _local.session


def fetch_patient(p: dict[str, Any], tree: dict[str, HfFile], revision: str, tmp: Path, log: FetchLog) -> dict[str, Path]:
    """Download the mask and the FLAIR of one patient (size and SHA-256 checked) into `tmp`."""
    out = {}
    for kind in ("mask", "flair"):
        path = p[kind]
        dest = tmp / path.replace("/", "__")
        hf_download(REPO, path, dest, revision=revision, session=_session(), log=log, why=f"{kind} of {p['patient']} ({p['cohort']}, {p['tier']})", info=tree[path])
        out[kind] = dest
    return out


def process_patient(job: Ingest, p: dict[str, Any], paths: dict[str, Path], revision: str, prints_dir: Path) -> dict[str, Any]:
    """Slice one patient into the manifest; returns its summary (kept and dropped counts, checks)."""
    summary: dict[str, Any] = {"cohort": p["cohort"], "tier": p["tier"], "site": p["site"], "kept": {"0": 0, "1": 0}, "dropped": {}}
    try:
        flair, mask, facts = load_pair(paths["flair"], paths["mask"])
    except PatientProblem as exc:
        summary["status"] = f"dropped: {exc}"
        return summary
    summary.update(facts)
    summary["maskValues"] = check_mask_values(mask)
    align = alignment(flair, mask)
    summary["alignment"] = align
    vol = Volume(flair, tuple(facts["zooms"]), facts["flairDtype"], True)
    window = volume_window(vol, job.spec.window)
    nz = flair[flair != 0]
    summary["window"] = [round(window[0], 3), round(window[1], 3)]
    summary["flairNonZero"] = {"min": round(float(nz.min()), 3), "p50": round(float(np.percentile(nz, 50)), 3), "max": round(float(nz.max()), 3)}
    zs = np.nonzero((mask != 0).any(axis=(0, 1)))[0]
    summary["tumourZ"] = [int(zs.min()), int(zs.max())] if len(zs) else None
    if not align["linesUp"]:
        summary["status"] = f"dropped: mask does not line up with the FLAIR ({align['why']})"
        return summary
    np.save(prints_dir / f"{p['patient']}.npy", fingerprint(flair, window).astype(np.float16))
    plan = plan_slices(flair, mask)
    mask_file = Path(p["mask"]).name
    for s in plan:
        if s["label"] is None:
            summary["dropped"][s["drop"]] = summary["dropped"].get(s["drop"], 0) + 1
            job.drop(s["drop"], example=f"{p['patient']} z={s['z']}: {s['tumourPixels']} tumour px, {s['brainPixels']} brain px")
            continue
        rel = f"{p['patient']}/{p['patient']}_z{s['z']:03d}.png"
        if job.has(rel):
            summary["kept"][str(s["label"])] += 1
            continue
        row = job.add(
            rel,
            volume_slice(vol, s["z"]),
            source_member=f"{REPO}@{revision[:12]}:{p['flair']}#z={s['z']}",
            group=p["group"],
            label=s["label"],
            source=SOURCE_ID,
            window=window,
            extra={
                "cohort": p["cohort"],
                "gtTier": p["tier"],
                "site": p["site"],
                "maskFile": mask_file,
                "tumourPixels": s["tumourPixels"],
                "maskPixels": s["maskPixels"],
                "brainPixels": s["brainPixels"],
                "relZ": s["relZ"],
            },
        )
        if row is None:
            summary["dropped"]["not processed (see source.json dropped)"] = summary["dropped"].get("not processed (see source.json dropped)", 0) + 1
        else:
            summary["kept"][str(s["label"])] += 1
    summary["status"] = "ok"
    return summary


# -- progress (resume without downloading finished patients again) --


def _read_progress(path: Path, revision: str) -> dict[str, Any]:
    if not path.exists():
        return {}
    data = json.loads(path.read_text(encoding="utf-8"))
    if data.get("revision") != revision:
        raise MetadataError(f"{path} was written for revision {data.get('revision')}, not {revision}; remove the slug folder and start again")
    return data.get("patients") or {}


def _write_progress(path: Path, revision: str, patients: dict[str, Any]) -> None:
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_text(json.dumps({"revision": revision, "patients": patients}, indent=1), encoding="utf-8")
    tmp.replace(path)


def _write_json(path: Path, data: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + ".tmp")
    with tmp.open("w", encoding="utf-8", newline="\n") as f:
        f.write(json.dumps(data, indent=2) + "\n")
    tmp.replace(path)


VOLUME_VERDICTS = ("different patients", "same patient")


def volume_verdict(suspects: list[dict[str, Any]], reviewed: list[dict[str, Any]]) -> str:
    """"no duplicate volume", "review the suspects" (a suspect pair has no recorded verdict) or
    "duplicate volume" (a pair was reviewed as one patient: its groups must be merged).
    Reviews live in ml/datasets/brain-tumor.json volumeDuplicateCheck.reviewed."""
    seen = {}
    for r in reviewed:
        if r.get("verdict") not in VOLUME_VERDICTS or not r.get("a") or not r.get("b"):
            raise MetadataError(f"volumeDuplicateCheck.reviewed entry {r} needs a, b and a verdict in {VOLUME_VERDICTS}")
        seen[tuple(sorted((r["a"], r["b"])))] = r["verdict"]
    verdicts = [seen.get(tuple(sorted((s["a"], s["b"])))) for s in suspects]
    if any(v == "same patient" for v in verdicts):
        return "duplicate volume"
    if any(v is None for v in verdicts):
        return "review the suspects"
    return NO_DUPLICATE_VOLUME + (f" ({len(suspects)} suspect pair(s) reviewed as different patients)" if suspects else "")


def require_clean_volume_check(result: dict[str, Any] | None, groups: set[str]) -> None:
    """MetadataError unless checks/volume-duplicates.json covers exactly the manifest's patients
    and says "no duplicate volume". With split.nearDuplicateMaxDistance -1 this volume check is
    the only content check between patients, so nothing downstream of the split may run without it."""
    if not result:
        raise MetadataError("checks/volume-duplicates.json is missing; run ingest/brain-tumor.py --volumes first")
    verdict = str(result.get("verdict") or "")
    if not verdict.startswith(NO_DUPLICATE_VOLUME):
        raise MetadataError(f"checks/volume-duplicates.json says {verdict!r}: merge or review before using the split")
    if result.get("patients") != len(groups):
        raise MetadataError(f"checks/volume-duplicates.json covers {result.get('patients')} patients, the manifest {len(groups)}; run --volumes again")


def edge_negatives(rows: list[dict[str, Any]], tumour_z: dict[str, list[int] | None], margin: int = EDGE_MM) -> dict[str, Any]:
    """Negative slices next to the annotated tumour, whose label is the least certain.

    `rows` carry path, group, label and z (the slice index); `tumour_z` is the mask's z-range
    per patient (source.json patients[...].tumourZ, over the whole volume). A negative inside
    its patient's range lies in a gap of the mask (stray voxels or a second lesion further
    along z); one 1 to `margin` slices past either end is an edge negative.
    """
    inside: list[str] = []
    past: dict[int, list[str]] = {d: [] for d in range(1, margin + 1)}
    for r in rows:
        span = tumour_z.get(r["group"])
        if r["label"] != 0 or not span:
            continue
        lo, hi = span
        z = int(r["z"])
        if lo <= z <= hi:
            inside.append(r["path"])
            continue
        d = lo - z if z < lo else z - hi
        if d <= margin:
            past[d].append(r["path"])
    return {
        "margin": margin,
        "insideTumourZRange": sorted(inside),
        "pastTumourZRange": {str(d): sorted(p) for d, p in past.items()},
    }


def z_matched_auroc(y: Any, score: Any, z: Any) -> dict[str, Any]:
    """AUROC over the positive / negative pairs that share a slice level only (ties count one half).

    The class mix changes with the level, so the slice position alone reaches an all-slice
    AUROC near 0.75 here; compared only within a level it scores exactly 0.5, and so does
    anything else that merely follows the position. Levels with one class are skipped.
    """
    from sklearn.metrics import roc_auc_score  # noqa: PLC0415

    y, s, z = np.asarray(y).astype(int), np.asarray(score, dtype=float), np.asarray(z)
    num = den = 0.0
    levels = 0
    for level in np.unique(z):
        sel = z == level
        p = int(y[sel].sum())
        n = int(sel.sum()) - p
        if p == 0 or n == 0:
            continue
        num += float(roc_auc_score(y[sel], s[sel])) * p * n
        den += p * n
        levels += 1
    return {"auroc": round(num / den, 4) if den else None, "levels": levels, "pairs": int(den)}


def volume_duplicate_check(root: str | Path | None = None) -> dict[str, Any]:
    """checks/volume-duplicates.json from checks/volume-fingerprints/*.npy (and the reviews in the config)."""
    from imaging_common import checks_dir, load_dataset_config  # noqa: PLC0415

    d = checks_dir(SLUG, root) / "volume-fingerprints"
    prints = {p.stem: np.load(p).astype(np.float32) for p in sorted(d.glob("*.npy"))}
    raw = volume_correlations(prints)
    residual = volume_correlations(prints, remove_template=True)
    suspects = [p for p in residual["top"] if p["r"] >= DUPLICATE_SUSPECT_R]
    reviewed = ((load_dataset_config(SLUG) or {}).get("volumeDuplicateCheck") or {}).get("reviewed") or []
    verdict = volume_verdict(suspects, reviewed)
    result = {
        "slug": SLUG,
        "checkedAt": datetime.now(tz=timezone.utc).isoformat(timespec="seconds"),
        "method": (
            f"each windowed FLAIR (0..1) reduced to {FINGERPRINT_GRID[0]} x {FINGERPRINT_GRID[1]} x {FINGERPRINT_GRID[2]} block means "
            "on the shared template grid; Pearson r of every pair of patients, raw and after subtracting the mean fingerprint of "
            "all patients (templateRemoved). Distinct patients on one template correlate through the shared brain shape (raw); "
            "with the template removed they fall near 0, while one scan under two barcodes would stay near 1. Pairs at or above "
            f"r {DUPLICATE_SUSPECT_R} (templateRemoved) are listed as suspects to be looked at."
        ),
        "patients": raw["patients"],
        "pairs": raw["pairs"],
        "raw": {k: raw[k] for k in ("top", "quantiles")},
        "templateRemoved": {k: residual[k] for k in ("top", "quantiles")},
        "duplicateSuspects": suspects,
        "reviewed": reviewed,
        "verdict": verdict,
        # kept for the earlier readers of this file
        "top": raw["top"],
        "quantiles": raw["quantiles"],
    }
    _write_json(checks_dir(SLUG, root) / "volume-duplicates.json", result)
    return result


def ingest(args: argparse.Namespace) -> int:
    t0 = time.time()
    from imaging_common import checks_dir, slug_data_dir  # noqa: PLC0415

    with Ingest(SLUG, log_label=LOG_LABEL, resume=args.resume, root=args.data_root) as job:
        job.log = LockedLog(job.log)
        src = job.source(SOURCE_ID)
        revision = src["revision"]
        current = hf_revision(REPO)
        job.log.command(f"HfApi().repo_info({REPO})", "is the pinned revision still the current one", f"current {current}; pinned {revision}")
        if current != revision:
            job.note(f"the repository moved on from the pinned revision {revision} to {current}; every file was read at the pinned revision")
        job.revisions[REPO] = revision

        files = hf_list(REPO, "", revision=revision)
        tree = {f.path: f for f in files}
        job.log.command(f"HfApi().list_repo_tree({REPO}, recursive=True, revision={revision[:12]})", "file names, sizes and LFS SHA-256", f"{len(files)} files, {sum(f.size for f in files):,} bytes")

        readme = job.hf_file(REPO, "README.md", revision=revision, why="dataset card: licence and mask values")
        readme_text = readme.read_text(encoding="utf-8")
        job.discard(readme)
        if README_LICENCE not in readme_text:
            raise MetadataError(f"README.md no longer says {README_LICENCE!r}")
        jl = job.hf_file(REPO, "train.jsonl", revision=revision, why="per-patient metadata: cohort, mask tier, mask file")
        patients = parse_train_jsonl(jl.read_text(encoding="utf-8"), set(tree))
        job.discard(jl)
        meta_summary = summarise(patients)
        check_expected(meta_summary, job.config.get("expected") or {})
        need = sum(tree[p[k]].size for p in patients for k in ("flair", "mask"))
        prefetch = PREFETCH_PER_WORKER * args.workers
        job.note(f"to download: {len(patients)} FLAIR volumes and {len(patients)} masks, {need:,} bytes in all, one patient at a time (at most {prefetch} patients in _tmp, {args.workers} download threads)")
        ensure_free(450_000_000, step="brain-tumor ingest (about 400 MB of slices plus the files in flight)", path=job.root)

        progress_path = slug_data_dir(SLUG, args.data_root) / PROGRESS_NAME
        done = _read_progress(progress_path, revision) if args.resume else {}
        for pid in args.redo:  # process again (a rule changed); its earlier summary and counts are dropped
            if pid not in done:
                raise SystemExit(f"--redo {pid}: not a finished patient of the earlier run")
            prior = done.pop(pid)
            if sum(prior.get("kept", {}).values()):
                raise SystemExit(f"--redo {pid}: it already has manifest rows; remove the slug folder and start again instead")
            job.log.command(f"--redo {pid}", "process this patient again under the current rules", f"earlier status: {prior.get('status')}")
            job.note(f"{pid} processed again with --redo (earlier status: {prior.get('status')})")
        for pid, s in done.items():  # dropped counts and fetched files of patients finished in an earlier run
            for reason, n in (s.get("dropped") or {}).items():
                job.drop(reason, n)
            if str(s.get("status", "")).startswith("dropped"):
                job.drop("patient dropped: " + s["status"][len("dropped: "):])
            job.fetched.extend({**f, "how": f["how"] + ", earlier run"} for f in s.get("fetched") or [])
        if done:
            job.note(f"{len(done)} patients were finished by an earlier run: their dropped counts and fetched files come from {PROGRESS_NAME}, so dropped and fetched cover every patient")
        prints_dir = checks_dir(SLUG, args.data_root) / "volume-fingerprints"
        prints_dir.mkdir(parents=True, exist_ok=True)

        order = [p for p in processing_order(patients) if p["patient"] not in done]
        if args.limit:
            order = order[: args.limit]
        failed: list[str] = []
        pool = ThreadPoolExecutor(max_workers=args.workers)
        try:
            queue: deque = deque()
            it = iter(order)
            for p in it:
                queue.append((p, pool.submit(fetch_patient, p, tree, revision, job.tmp, job.log)))
                if len(queue) >= prefetch:
                    break
            k = 0
            while queue:
                p, fut = queue.popleft()
                try:
                    paths = fut.result()
                except FetchError as exc:
                    failed.append(p["patient"])
                    job.log.command(f"download {p['patient']}", "FLAIR and mask", f"FAILED: {exc}; left for --resume")
                    paths = None
                nxt = next(it, None)
                if nxt is not None:
                    queue.append((nxt, pool.submit(fetch_patient, nxt, tree, revision, job.tmp, job.log)))
                if paths is None:
                    continue
                fetched = [
                    {"url": f"hf://{REPO}@{revision}/{p[kind]}", "bytes": tree[p[kind]].size, "how": "whole file (sha256 checked)", "why": f"{kind} of {p['patient']}"}
                    for kind in ("mask", "flair")
                ]
                job.fetched.extend(fetched)
                s = process_patient(job, p, paths, revision, prints_dir)
                s["fetched"] = fetched
                for path in paths.values():
                    job.discard(path)
                if s["status"].startswith("dropped"):
                    job.drop("patient dropped: " + s["status"][len("dropped: "):], example=p["patient"])
                done[p["patient"]] = s
                _write_progress(progress_path, revision, done)
                k += 1
                print(
                    f"[{time.strftime('%H:%M:%S')}] {len(done)}/{len(patients)} {p['patient']} {p['cohort']} {s['status']} "
                    f"kept {s['kept']} free {free_bytes() / 1e9:.2f} GB",
                    flush=True,
                )
        finally:
            pool.shutdown(wait=True, cancel_futures=True)

        if failed or len(done) < len(patients):
            missing = sorted(set(p["patient"] for p in patients) - set(done))
            job.log.command("ingest brain-tumor", "all 167 patients", f"INCOMPLETE: {len(missing)} patients left ({failed[:5]} failed); run again with --resume")
            print(f"incomplete: {len(missing)} patients not processed; run again with --resume", flush=True)
            return 2

        dup = volume_duplicate_check(args.data_root)
        kept_patients = {k: v for k, v in done.items() if v.get("status") == "ok"}
        windows = np.array([v["window"] for v in kept_patients.values()])
        header_mismatch = sorted(k for k, v in done.items() if v.get("maskAffineMatchesFlair") is False)
        out = job.finish(
            verified={
                "labels": (
                    "Derived per axial slice from the train.jsonl 'mask' file of each patient (README: 'Recommended GT = "
                    "ManuallyCorrected when present', 159 corrected and 8 automated masks); every mask holds only the README's "
                    "BraTS values 0, 1, 2, 4 (checked per volume); positive = 50 or more non-zero mask voxels on the slice, "
                    "negative = none, 1 to 49 dropped. Mask arrays are read in the FLAIR's orientation (README: take geometry from "
                    "the image volume) and every mask was checked to lie inside the brain and on FLAIR-bright tissue."
                ),
                "group": (
                    "train.jsonl patient_id, a TCGA barcode equal to the patient folder name; 167 distinct values, one scan date "
                    "each, every FLAIR file has a distinct SHA-256, and no two FLAIR volumes correlate like one scan (see "
                    "checks/volume-duplicates.json). cohort (102 gbm, 65 lgg) comes from the same record and the folder."
                ),
            },
            extra={
                "metadataSummary": meta_summary,
                "slicing": {"band": list(BAND), "step": STEP, "minTumourPixels": MIN_TUMOUR_PIXELS, "orientation": "FLAIR io_orientation applied to both arrays (RAS); axial = axis 2"},
                "windowSpread": {
                    "low": {"min": round(float(windows[:, 0].min()), 2), "max": round(float(windows[:, 0].max()), 2)},
                    "high": {"min": round(float(windows[:, 1].min()), 2), "max": round(float(windows[:, 1].max()), 2)},
                    "highRatioMaxOverMin": round(float(windows[:, 1].max() / windows[:, 1].min()), 2),
                }
                if len(windows)
                else None,
                "maskHeaderDiffersFromFlair": {"patients": len(header_mismatch), "examples": header_mismatch[:20]},
                "volumeDuplicates": {
                    "verdict": dup["verdict"],
                    "rawTop3": dup["raw"]["top"][:3],
                    "templateRemovedTop3": dup["templateRemoved"]["top"][:3],
                    "templateRemovedQuantiles": dup["templateRemoved"]["quantiles"],
                    "file": "checks/volume-duplicates.json",
                },
                "patients": done,
            },
        )
    progress_path.unlink(missing_ok=True)
    job.log.command(f"delete {progress_path}", "its per-patient summaries are now in source.json", "deleted")
    print(f"source.json: {out}")
    print(f"kept: {dict(job.kept)} dropped: {dict(job.dropped)}")
    print(f"volume duplicates: {dup['verdict']}; template removed top {dup['templateRemoved']['top'][:3]} quantiles {dup['templateRemoved']['quantiles']}")
    print(f"free bytes after: {free_bytes():,}; elapsed {time.time() - t0:.1f} s")
    return 0


# -- after the split: metadata-only probe --

PROBE_SEED = 20261007


def _scores(y: np.ndarray, p: np.ndarray, z: np.ndarray | None = None) -> dict[str, Any]:
    from sklearn.metrics import accuracy_score, balanced_accuracy_score, roc_auc_score  # noqa: PLC0415

    y = np.asarray(y).astype(int)
    pos = int(y.sum())
    out: dict[str, Any] = {"n": int(len(y)), "positives": pos, "majorityRate": round(max(pos, len(y) - pos) / len(y), 4) if len(y) else None}
    if len(y) == 0 or pos in (0, len(y)):
        return {**out, "auroc": None, "accuracy": None, "balancedAccuracy": None}
    pred = (np.asarray(p) >= 0.5).astype(int)
    out = {
        **out,
        "auroc": round(float(roc_auc_score(y, p)), 4),
        "accuracy": round(float(accuracy_score(y, pred)), 4),
        "balancedAccuracy": round(float(balanced_accuracy_score(y, pred)), 4),
    }
    if z is not None:
        out["zMatchedAuroc"] = z_matched_auroc(y, p, z)["auroc"]
    return out


def probe(root: str | Path | None = None) -> dict[str, Any]:
    """Can file size, image size or mode (or the slice position) predict the label? Fitted on the
    train rows (grouped 5-fold CV over split clusters), scored on the hold-out. Writes
    checks/metadata-probe.json."""
    from sklearn.linear_model import LogisticRegression  # noqa: PLC0415
    from sklearn.model_selection import StratifiedGroupKFold  # noqa: PLC0415
    from sklearn.pipeline import make_pipeline  # noqa: PLC0415
    from sklearn.preprocessing import StandardScaler  # noqa: PLC0415
    from sklearn.tree import DecisionTreeClassifier  # noqa: PLC0415

    from imaging_common import checks_dir, manifest_csv_path, read_split, source_json_path, split_csv_path, split_report_path  # noqa: PLC0415
    from imaging_process import read_manifest  # noqa: PLC0415

    mpath, spath, rpath = manifest_csv_path(SLUG, root), split_csv_path(SLUG, root), split_report_path(SLUG, root)
    manifest_sha = hashlib.sha256(mpath.read_bytes()).hexdigest()
    split_report = json.loads(rpath.read_text(encoding="utf-8"))
    if split_report.get("manifestSha256") != manifest_sha:
        raise MetadataError("split.csv was made from another manifest.csv; run split_grouped.py again")
    split = {r.path: r for r in read_split(SLUG, root)}
    rows = sorted(read_manifest(mpath), key=lambda r: r["path"])
    if {r["path"] for r in rows} != set(split):
        raise MetadataError("split.csv and manifest.csv list different images")
    vpath = checks_dir(SLUG, root) / "volume-duplicates.json"
    volumes = json.loads(vpath.read_text(encoding="utf-8")) if vpath.exists() else None
    require_clean_volume_check(volumes, {r["group"] for r in rows})
    y = np.array([r["label"] for r in rows])
    part = np.array([split[r["path"]].split for r in rows])
    clusters = np.array([split[r["path"]].cluster for r in rows])
    train, hold = part == "train", part == "holdout"
    e = [r["extra"] for r in rows]
    zs = np.array([int(x["slice_index"]) for x in e])
    col = {
        "fileBytes": np.array([r["bytes"] for r in rows], dtype=float),
        "width": np.array([r["width"] for r in rows], dtype=float),
        "height": np.array([r["height"] for r in rows], dtype=float),
        "modeIsL": np.array([1.0 if r["mode"] == "L" else 0.0 for r in rows]),
        "sourceWidth": np.array([x["source_width"] for x in e], dtype=float),
        "sourceHeight": np.array([x["source_height"] for x in e], dtype=float),
        "sourceBits": np.array([x["source_bits"] for x in e], dtype=float),
        "relZ": np.array([x["relZ"] for x in e], dtype=float),
        "brainPixels": np.array([x["brainPixels"] for x in e], dtype=float),
    }
    sets = {
        "fileBytes": ["fileBytes"],
        "imageSizeAndMode": ["width", "height", "modeIsL"],
        "fileBytesImageSizeAndMode": ["fileBytes", "width", "height", "modeIsL"],
        "sourceGeometry": ["sourceWidth", "sourceHeight", "sourceBits"],
        "slicePosition": ["relZ"],
        "brainArea": ["brainPixels"],
        "slicePositionAndBrainArea": ["relZ", "brainPixels"],
        "fileBytesAndSlicePosition": ["fileBytes", "relZ"],
    }
    models = {
        "tree4": lambda: DecisionTreeClassifier(max_depth=4, random_state=0),
        "logistic": lambda: make_pipeline(StandardScaler(), LogisticRegression(max_iter=2000)),
    }
    yt = y[train]
    folds = list(StratifiedGroupKFold(n_splits=5, shuffle=True, random_state=PROBE_SEED).split(np.zeros(len(yt)), yt, clusters[train]))
    results: dict[str, Any] = {}
    for name, keys in sets.items():
        X = np.column_stack([col[k] for k in keys])
        res = {"features": keys, "constant": bool(np.all(X == X[0]))}
        for mname, make in models.items():
            if res["constant"]:
                res[mname] = {"note": "every image has the same value: no model can beat the majority rate"}
                continue
            pcv = np.zeros(len(yt))
            for a, b in folds:
                pcv[b] = make().fit(X[train][a], yt[a]).predict_proba(X[train][b])[:, 1]
            ph = make().fit(X[train], yt).predict_proba(X[hold])[:, 1]
            # zMatchedAuroc only for the hold-out: pooled out-of-fold scores come from five models, so within one
            # level they differ by fold, not by slice (a position-only tree reads 0.40 there instead of 0.5).
            res[mname] = {"trainGroupedCv5": _scores(yt, pcv), "holdout": _scores(y[hold], ph, zs[hold])}
        results[name] = res
    by_z: dict[int, Counter] = defaultdict(Counter)
    for r, p in zip(rows, part):
        z = int(r["extra"]["slice_index"])
        by_z[z][f"{p}|{r['label']}"] += 1
    share_by_z = {str(z): round(sum(v for k, v in c.items() if k.endswith("|1")) / sum(c.values()), 4) for z, c in sorted(by_z.items())}
    per_patient: dict[str, Counter] = defaultdict(Counter)
    for r in rows:
        per_patient[r["group"]][r["label"]] += 1
    shares = np.array([c[1] / (c[0] + c[1]) for c in per_patient.values()])
    majority = {p: _scores(y[part == p], np.zeros((part == p).sum()))["majorityRate"] for p in ("train", "holdout")}
    source = json.loads(source_json_path(SLUG, root).read_text(encoding="utf-8"))
    tumour_z = {k: v.get("tumourZ") for k, v in (source.get("patients") or {}).items() if v.get("tumourZ")}
    if not {r["group"] for r in rows} <= set(tumour_z):
        raise MetadataError("source.json has no tumourZ for some manifest patients; it was not written by this ingest")
    edges = edge_negatives([{"path": r["path"], "group": r["group"], "label": r["label"], "z": z} for r, z in zip(rows, zs)], tumour_z)
    side = {r["path"]: str(p) for r, p in zip(rows, part)}
    edge_counts = {
        kind: dict(sorted(Counter(side[p] for p in paths).items()))
        for kind, paths in [("insideTumourZRange", edges["insideTumourZRange"])] + [(f"past{d}", v) for d, v in edges["pastTumourZRange"].items()]
    }
    best = max(
        (v[m]["holdout"]["accuracy"] for k, v in results.items() if not v["constant"] for m in models if v[m]["holdout"]["accuracy"] is not None and k in ("fileBytes", "imageSizeAndMode", "fileBytesImageSizeAndMode")),
        default=None,
    )
    result = {
        "slug": SLUG,
        "checkedAt": datetime.now(tz=timezone.utc).isoformat(timespec="seconds"),
        "manifestSha256": manifest_sha,
        "splitSha256": hashlib.sha256(spath.read_bytes()).hexdigest(),
        "question": "Can the saved file's byte size, its pixel size or its colour mode predict the label above the majority rate?",
        "method": (
            "Features from manifest.csv only (no pixels): models fitted on the train rows (StratifiedGroupKFold 5 over the split.csv "
            "clusters, seed 20261007, then all train rows) and scored on the hold-out at threshold 0.5. slicePosition and brainArea "
            "are not file metadata; they are reported because a model can read the brain's cross-section from the image. "
            "zMatchedAuroc compares positive and negative slices of the same level only (z_matched_auroc), where the slice "
            "position alone scores 0.5: a model's hold-out AUROC must be reported next to its zMatchedAuroc."
        ),
        "majorityRate": majority,
        "bestHoldoutAccuracyFromFileMetadata": best,
        "probes": results,
        "classMixByZ": {str(z): dict(sorted(c.items())) for z, c in sorted(by_z.items())},
        "positiveShareByZ": share_by_z,
        "positiveSharePerPatient": {f"p{q}": round(float(np.percentile(shares, q)), 4) for q in (0, 10, 50, 90, 100)},
        "volumeDuplicates": {"verdict": volumes["verdict"], "checkedAt": volumes.get("checkedAt"), "patients": volumes["patients"]},
        "splitMaxDistance": (split_report.get("settings") or {}).get("max_distance"),
        "edgeNegatives": {
            "note": (
                "Negatives (empty mask on the slice) whose label is the least certain: inside their patient's mask z-range (a gap "
                f"of the mask), or 1 to {edges['margin']} slices (mm) past it. Kept in training and evaluation; an evaluation can be "
                "repeated without them as a sensitivity check. Review 2026-10-08: about 1 or 2 in 15 past the range show a faint "
                "continuation of the lesion by eye."
            ),
            "countsBySplit": edge_counts,
            **edges,
        },
    }
    _write_json(checks_dir(SLUG, root) / "metadata-probe.json", result)
    return result


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Ingest MedOtter/BraTS-TCGA FLAIR slices into the brain-tumor data folder")
    ap.add_argument("--resume", action="store_true", help="continue an earlier run's manifest; finished patients are not downloaded again")
    ap.add_argument("--data-root", default=None, help="default: IMAGING_DATA_ROOT or C:\\SoftWellnessData")
    ap.add_argument("--workers", type=int, default=WORKERS, choices=range(1, 9), metavar="1..8", help="download threads (default 4)")
    ap.add_argument("--limit", type=int, default=0, help="process at most this many more patients in this run (the run then stops incomplete)")
    ap.add_argument("--redo", nargs="*", default=[], metavar="PATIENT", help="with --resume: process these finished patients again (only patients without manifest rows, e.g. after a rule change dropped them)")
    ap.add_argument("--probe", action="store_true", help="no ingest: metadata-only probe on the split (checks/metadata-probe.json)")
    ap.add_argument("--volumes", action="store_true", help="no ingest: recompute checks/volume-duplicates.json")
    args = ap.parse_args(argv)
    if args.probe:
        r = probe(args.data_root)
        print(json.dumps({k: r[k] for k in ("majorityRate", "bestHoldoutAccuracyFromFileMetadata", "positiveSharePerPatient")}, indent=1))
        for name, v in r["probes"].items():
            line = [name]
            for m in ("tree4", "logistic"):
                h = (v.get(m) or {}).get("holdout")
                line.append(f"{m}: " + (f"acc {h['accuracy']} auroc {h['auroc']} z-matched {h.get('zMatchedAuroc')} (majority {h['majorityRate']})" if h else "constant"))
            print("  " + " | ".join(line))
        print(f"volume duplicates: {r['volumeDuplicates']['verdict']}; split pHash distance {r['splitMaxDistance']}")
        print(f"edge negatives by split: {r['edgeNegatives']['countsBySplit']}")
        return 0
    if args.volumes:
        r = volume_duplicate_check(args.data_root)
        print(json.dumps({k: r[k] for k in ("patients", "pairs", "verdict", "duplicateSuspects")}, indent=1))
        for kind in ("raw", "templateRemoved"):
            print(f"{kind}: top 3 {r[kind]['top'][:3]} quantiles {r[kind]['quantiles']}")
        return 0
    return ingest(args)


if __name__ == "__main__":
    sys.exit(main())

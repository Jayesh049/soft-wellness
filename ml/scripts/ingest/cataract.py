#!/usr/bin/env python3
"""Ingest ODIR (bumbledeep/odir on Hugging Face) into <root>/imaging/cataract/.

Task: cataract (1) vs normal (0) eye on a colour fundus photograph, one row per eye,
grouped by patient so both eyes of a patient land on one side of the split.

What this script reads, and why:
  * bumbledeep/odir at the pinned commit REVISION, file data/train-00000-of-00001.parquet
    (397,265,540 bytes, LFS SHA-256 PARQUET_SHA256): one whole download into
    <root>/_tmp/cataract (under the 700 MB limit, disk-guarded, size and SHA-256 checked),
    read with pyarrow, deleted by finish(). Nothing else is fetched.

Labels and groups come from the parquet's own columns (patient_id, age, sex, label,
image{bytes, path}, label_code). The card has no code table, so the mapping is the one
the data shows (LABEL_TEXT, checked on every row):
  * label: label_code 3 ("cataract") -> 1, label_code 0 ("normal") -> 0; every other
    code is counted as dropped ("not cataract or normal").
  * group: patient_id. image.path must be "<patient_id>_<left|right>.jpg" with the same
    id; a patient may have at most one left and one right eye, and one age and sex.
    Any other shape stops the ingest (MetadataError).

Three cleaning rules, all blind to the label (the pre-pass of 2026-10-07 and the review
of 2026-10-08 found them):
  * light frames: 15 files have a white background with black side arcs instead of the
    black background of every other file, a separate capture or crop format; 12 are
    cataract eyes (patients 2174 to 2182) and 3 normal. A model would learn the frame,
    so every image whose 24 px corner has a mean grey above LIGHT_FRAME_GREY is dropped
    and counted, whatever its label.
  * pixel copies: ODIR files at least one person under two patient IDs (2487 and 3185,
    both eyes, the same photographs pixel for pixel). find_copies() compares every pair
    of eyes whose source pHash lies within COPY_MAX_BITS (any rotation or mirror image)
    on 32x32 area-averaged grey thumbnails; a mean absolute difference at or below
    COPY_MAX_MAD (0..255) is a copy. In the pre-pass the two copies scored 0.000 and
    0.001 and the closest non-copy 2.39.
  * the same eye under two patient IDs: the thumbnail test misses a copy whose colour,
    contrast or exposure differs (review:cataract, 2026-10-08: 2365_left/3047_left,
    271_right/282_right, 105_right/31_right; fix:cataract also found 3078_left, normal,
    and 1309_left, glaucoma). same_eye_scores() compares the vessel pattern of every
    pair of kept eyes (codes 0, 2 and 3), on the saved pixels: the green channel at
    128 px minus its 7x7 box mean, inside the central disc, correlated at the best of
    +-3 px shifts, as is, mirrored and with one image zoomed 0.95 or 1.05. The score
    ranks but does not decide: different eyes photographed through the same camera share
    dust and reflex marks at fixed places in the frame and reach 0.75. So every pair of
    two groups at or above SAME_EYE_REVIEW_R needs a verdict ("same eye" or "different
    eyes", from a look at the aligned pair) in sameEyeCheck.reviewed of
    ml/datasets/cataract.json; a pair without one stops the ingest (MetadataError)
    before anything is written. --same-eye lists the pairs on the saved images.
  A copy or same-eye set keeps one image (the lowest patient id, then right before
  left), drops the others and counts them, and the patient IDs it links become one
  group (odir-p2487+p3185). A set whose label codes differ is dropped whole and counted:
  the data contradicts itself there. Linked records whose age or sex differ get
  "ageSexConflict": true on every kept image of the group (their age and sex are not
  reliable). Copies into other label codes (1, 4 to 7) are not searched: those images
  are never processed, and such a copy cannot reach the split.

The glaucoma pool (docs/phase-4/dataset-plan.md section 6, plan A): the same pass also
processes label_code 2 ("glaucoma", 1) and label_code 0 ("normal", 0) into the scratch
folder <root>/imaging/_odir-glaucoma (a leading "_" keeps it out of every all-slug run),
with the same processing spec, the same cleaning and the same groups, so a later
glaucoma ingest can use ODIR without downloading it again. It is not a slug: it has no
split and no config file of its own; its source.json says what it holds.

Processing: every kept image of every class goes through imaging_process with the
slug's spec (RGB, 384 px longest side, Lanczos, JPEG q95). All 6,392 source files are
512x512 RGB baseline JPEG with one set of quantisation tables and no EXIF or ICC, so no
crop is applied.

    python ml/scripts/ingest/cataract.py              # fresh ingest
    python ml/scripts/ingest/cataract.py --resume     # continue after an error
    python ml/scripts/ingest/cataract.py --same-eye   # no ingest: same-eye pairs on the saved images (checks/same-eye.json)
    python ml/scripts/split_grouped.py --slug cataract
    python ml/scripts/check_duplicate_leakage.py --layout split --slug cataract
    python ml/scripts/check_shortcut_leakage.py --layout split --slug cataract
    python ml/scripts/ingest/cataract.py --probe      # no ingest: unfitted pixel baselines on the split (checks/image-probe.json)
"""
from __future__ import annotations

import argparse
import contextlib
import hashlib
import io
import json
import re
import sys
import time
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import numpy as np  # noqa: E402
from PIL import Image  # noqa: E402

from fetch_remote import ensure_free, free_bytes  # noqa: E402
from imaging_ingest import Ingest  # noqa: E402
from imaging_process import load_pixels, near_pairs, phash_variants, process_pixels  # noqa: E402

SLUG = "cataract"
LOG_LABEL = "ingest:cataract"
SOURCE_ID = "odir"
REPO_ID = "bumbledeep/odir"
REVISION = "dbae310f711abdd1d6429e8aebe344247728c2c4"
PARQUET = "data/train-00000-of-00001.parquet"
PARQUET_BYTES = 397_265_540
PARQUET_SHA256 = "336759f83439b3991c07701c03f02d5ddba5358fa537d9aa26ee16a1ac12909b"
POOL_SLUG = "_odir-glaucoma"

# label_code -> label text, as every row of the parquet shows it (checked by check_rows).
LABEL_TEXT = {
    0: "normal",
    1: "diabetes",
    2: "glaucoma",
    3: "cataract",
    4: "age_related_macular_degeneration",
    5: "hypertension",
    6: "pathological_myopia",
    7: "other_diseases_abnormalities",
}
NORMAL, GLAUCOMA, CATARACT = 0, 2, 3
CATARACT_LABELS = {CATARACT: 1, NORMAL: 0}
POOL_LABELS = {GLAUCOMA: 1, NORMAL: 0}
PATH_RE = re.compile(r"(\d+)_(left|right)\.jpg")
METADATA_COLUMNS = ("patient_id", "age", "sex", "label", "label_code", "image.path")

COPY_MAX_BITS = 12  # pHash prefilter for the pixel test
COPY_MAX_MAD = 1.0  # mean absolute grey difference of 32x32 thumbnails, 0..255
THUMB = 32
CORNER = 24  # px of each corner looked at by light_frame()
LIGHT_FRAME_GREY = 40.0  # a corner brighter than this on average is not a black background

DROP_OTHER = "label_code {code} ({text}): not cataract or normal"
DROP_OTHER_POOL = "label_code {code} ({text}): not glaucoma or normal"
DROP_LIGHT = "light frame: white background with black side arcs instead of black (one capture format, 12 cataract to 3 normal in the pre-pass); dropped for every label alike"
# Same-eye search (review:cataract, 2026-10-08), on the saved pixels of every kept eye.
VESSEL_SIDE = 128  # px of the vessel map
VESSEL_BOX = 7  # px of the box mean subtracted for the high-pass
VESSEL_DISC = 0.72  # radius of the compared central disc, as a share of half the side (leaves the rim halo out)
VESSEL_SHIFT = 3  # px searched in each direction
VESSEL_ZOOMS = (0.95, 1.05)  # the second image zoomed about the centre (a fundus circle cropped a little differently)
SAME_EYE_REVIEW_R = 0.55  # a pair of two groups at or above this needs a verdict in sameEyeCheck.reviewed
SAME_EYE_VERDICTS = ("different eyes", "same eye")
LOW_STRUCTURE_ENERGY = 1.0  # vessel-map standard deviation below which no vessel is visible: the search is blind there
CATARACT_ID_BLOCK = (2100, 2249)  # 216 of the 293 cataract eyes carry patient IDs in this block (provenance note)

DROP_COPY = "copy of a photograph kept under another eye (pixel test); one copy kept"
DROP_COPY_CONFLICT = "copy of a photograph filed under another eye with a different label code; whole copy set dropped"
DROP_SAME_EYE = "the same eye filed under another patient ID (vessel-pattern search, reviewed); one image kept"
DROP_SAME_EYE_CONFLICT = "the same eye filed under another patient ID with a different label code (vessel-pattern search, reviewed); whole set dropped"


class MetadataError(RuntimeError):
    """The dataset's own metadata contradicts what the plan and the config expect: stop, do not work around it."""


# -- metadata (pure functions, tested in ml/tests/test_ingest_cataract.py) --


def group_name(patients: list[int] | set[int]) -> str:
    return "odir-" + "+".join(f"p{int(p):04d}" for p in sorted(patients))


def check_rows(rows: list[dict[str, Any]]) -> dict[str, Any]:
    """Validate the metadata of every row; return counts. Raises MetadataError on any contradiction.

    Each row: {"row", "pid", "age", "sex", "label", "code", "path"}.
    """
    seen_paths: set[str] = set()
    eyes: dict[int, list[str]] = defaultdict(list)
    who: dict[int, set[tuple[Any, Any]]] = defaultdict(set)
    for r in rows:
        code = r["code"]
        if LABEL_TEXT.get(code) != r["label"]:
            raise MetadataError(f"row {r['row']}: label_code {code!r} with label {r['label']!r}; expected {LABEL_TEXT.get(code)!r}")
        m = PATH_RE.fullmatch(r["path"] or "")
        if not m:
            raise MetadataError(f"row {r['row']}: image path {r['path']!r} is not <patient_id>_<left|right>.jpg")
        if int(m.group(1)) != int(r["pid"]):
            raise MetadataError(f"row {r['row']}: {r['path']} does not belong to patient_id {r['pid']}")
        if r["path"] in seen_paths:
            raise MetadataError(f"row {r['row']}: {r['path']} appears twice")
        seen_paths.add(r["path"])
        eyes[int(r["pid"])].append(m.group(2))
        who[int(r["pid"])].add((r["age"], r["sex"]))
    mixed = sorted(p for p, w in who.items() if len(w) > 1)
    if mixed:
        raise MetadataError(f"{len(mixed)} patient(s) have different age or sex across their rows, e.g. {mixed[:5]}")
    by_code = Counter(r["code"] for r in rows)
    patients_by_code = {c: len({r["pid"] for r in rows if r["code"] == c}) for c in by_code}
    return {
        "rows": len(rows),
        "patients": len(eyes),
        "patientsWithBothEyes": sum(1 for e in eyes.values() if len(e) == 2),
        "eyesByCode": {str(c): by_code[c] for c in sorted(by_code)},
        "patientsByCode": {str(c): patients_by_code[c] for c in sorted(patients_by_code)},
        "eyeCount": dict(sorted(Counter(e for es in eyes.values() for e in es).items())),
    }


def check_expected(summary: dict[str, Any], expected: dict[str, Any]) -> None:
    """Stop when the parquet no longer holds the rows counted on 2026-10-07."""
    got = {
        "rows": summary["rows"],
        "patients": summary["patients"],
        "cataractEyes": summary["eyesByCode"].get(str(CATARACT), 0),
        "normalEyes": summary["eyesByCode"].get(str(NORMAL), 0),
        "glaucomaEyes": summary["eyesByCode"].get(str(GLAUCOMA), 0),
        "cataractPatients": summary["patientsByCode"].get(str(CATARACT), 0),
        "normalPatients": summary["patientsByCode"].get(str(NORMAL), 0),
    }
    wrong = {k: (got[k], expected[k]) for k in got if k in expected and got[k] != expected[k]}
    if wrong:
        raise MetadataError(f"counts differ from ml/datasets/{SLUG}.json expected (got, expected): {wrong}")


# -- pixels (label-free; the same for every image) --


def light_frame(grey: np.ndarray, *, corner: int = CORNER, limit: float = LIGHT_FRAME_GREY) -> bool:
    """True when any corner of the frame is light on average (a white background, not black)."""
    c = corner
    corners = (grey[:c, :c], grey[:c, -c:], grey[-c:, :c], grey[-c:, -c:])
    return max(float(x.mean()) for x in corners) > limit


def thumbnails(image: Image.Image) -> np.ndarray:
    """The 8 dihedral orientations of a THUMBxTHUMB area-averaged grey thumbnail, (8, THUMB, THUMB) float32."""
    t = np.asarray(image.convert("L").resize((THUMB, THUMB), Image.Resampling.BOX), dtype=np.float32)
    mirror = np.fliplr(t)
    return np.stack([np.rot90(t, k) for k in range(4)] + [np.rot90(mirror, k) for k in range(4)])


def find_copies(
    phash8: np.ndarray,
    thumbs: np.ndarray,
    *,
    max_bits: int = COPY_MAX_BITS,
    max_mad: float = COPY_MAX_MAD,
) -> list[tuple[int, int, float]]:
    """(i, j, mad) with i < j for every pair that is the same photograph.

    phash8: (N, 8) uint64, the pHash of each image in its 8 orientations; thumbs: (N, 8, T, T).
    A pair is a candidate when its pHash distance (any orientation) is at most max_bits, and
    a copy when the mean absolute difference between image i's thumbnail and image j's best
    orientation is at most max_mad.
    """
    ident = np.ascontiguousarray(phash8[:, 0])
    out = []
    seen: set[tuple[int, int]] = set()
    for i, j, _ in near_pairs(ident, phash8, max_bits):
        if i == j:
            continue
        a, b = (i, j) if i < j else (j, i)
        if (a, b) in seen:
            continue
        seen.add((a, b))
        mad = float(np.abs(thumbs[a, 0][None] - thumbs[b]).mean(axis=(1, 2)).min())
        if mad <= max_mad:
            out.append((a, b, round(mad, 4)))
    return sorted(out)


def _box_mean(x: np.ndarray, k: int) -> np.ndarray:
    """k x k box mean with edge padding (k odd), the same size as x."""
    p = k // 2
    xp = np.pad(x, p, mode="edge")
    c = np.pad(xp.cumsum(0).cumsum(1), ((1, 0), (1, 0)))
    return (c[k:, k:] - c[:-k, k:] - c[k:, :-k] + c[:-k, :-k]) / (k * k)


_YY, _XX = np.mgrid[0:VESSEL_SIDE, 0:VESSEL_SIDE]
VESSEL_MASK = np.hypot(_YY - (VESSEL_SIDE - 1) / 2, _XX - (VESSEL_SIDE - 1) / 2) <= VESSEL_DISC * VESSEL_SIDE / 2


def vessel_map(image: Image.Image, zoom: float = 1.0) -> np.ndarray:
    """Green-channel high-pass of the central disc, VESSEL_SIDE px square, zero mean inside the disc.

    zoom != 1 resizes to round(VESSEL_SIDE * zoom) px first and crops or pads (black) back
    to VESSEL_SIDE about the centre. Label-free: the same for every image.
    """
    s = VESSEL_SIDE
    m = int(round(s * zoom))
    g = np.asarray(image.convert("RGB").getchannel("G").resize((m, m), Image.Resampling.BOX), dtype=np.float32)
    if m >= s:
        o = (m - s) // 2
        g = g[o : o + s, o : o + s]
    else:
        o = (s - m) // 2
        g = np.pad(g, ((o, s - m - o), (o, s - m - o)))
    h = (g - _box_mean(g, VESSEL_BOX)) * VESSEL_MASK
    h[VESSEL_MASK] -= h[VESSEL_MASK].mean()
    return h.astype(np.float32)


def vessel_energy(h: np.ndarray) -> float:
    """Standard deviation of a vessel map inside the disc: how much vessel (or other fine) structure is visible."""
    return float(h[VESSEL_MASK].std())


def _gather(shift: int) -> tuple[np.ndarray, dict[tuple[int, int], np.ndarray]]:
    """Flat indices of the disc pixels of the centre crop, and of the same pixels moved by every (dy, dx)."""
    s = VESSEL_SIDE
    ys, xs = np.nonzero(VESSEL_MASK[shift : s - shift, shift : s - shift])
    ys, xs = ys + shift, xs + shift
    moved = {(dy, dx): (ys + dy) * s + (xs + dx) for dy in range(-shift, shift + 1) for dx in range(-shift, shift + 1)}
    return ys * s + xs, moved


def _unit_rows(x: np.ndarray) -> np.ndarray:
    return x / (np.linalg.norm(x, axis=1, keepdims=True) + 1e-6)


def _best_shift(ref: np.ndarray, maps: np.ndarray, moved: dict[tuple[int, int], np.ndarray]) -> np.ndarray:
    """(n_ref, n) best correlation over the shifts between ref rows (unit, disc pixels) and every map."""
    flat = maps.reshape(maps.shape[0], -1)
    best = np.full((ref.shape[0], maps.shape[0]), -1.0, dtype=np.float32)
    for idx in moved.values():
        np.maximum(best, ref @ _unit_rows(flat[:, idx]).T, out=best)
    return best


def same_eye_scores(load: Callable[[int], Image.Image], n: int, *, shift: int = VESSEL_SHIFT, zooms: tuple[float, ...] = VESSEL_ZOOMS) -> tuple[np.ndarray, np.ndarray]:
    """(n x n symmetric vessel-pattern score, energy per image); the diagonal is -1.

    load(i) returns image i. Score of (i, j): the best correlation of image i's vessel map
    with image j's over +-shift px, with j as is, mirrored left-right, and zoomed by each of
    `zooms`; then the larger of (i, j) and (j, i).
    """
    centre, moved = _gather(shift)
    base = np.zeros((n, VESSEL_SIDE, VESSEL_SIDE), dtype=np.float32)
    for i in range(n):
        with load(i) as im:
            base[i] = vessel_map(im)
    energy = np.array([vessel_energy(h) for h in base], dtype=np.float32)
    ref = _unit_rows(base.reshape(n, -1)[:, centre])
    best = _best_shift(ref, base, moved)
    np.maximum(best, _best_shift(ref, np.ascontiguousarray(base[:, :, ::-1]), moved), out=best)
    del base
    for z in zooms:
        zoomed = np.zeros((n, VESSEL_SIDE, VESSEL_SIDE), dtype=np.float32)
        for i in range(n):
            with load(i) as im:
                zoomed[i] = vessel_map(im, z)
        np.maximum(best, _best_shift(ref, zoomed, moved), out=best)
        del zoomed
    best = np.maximum(best, best.T)
    np.fill_diagonal(best, -1.0)
    return best, energy


def review_candidates(scores: np.ndarray, names: list[str], groups: list[str], *, bar: float = SAME_EYE_REVIEW_R) -> list[dict[str, Any]]:
    """Every pair of two different groups whose score is at or above `bar`, best first; a < b by name."""
    g = np.asarray(groups)
    iu = np.triu_indices(len(names), 1)
    v = scores[iu]
    sel = np.flatnonzero((v >= bar) & (g[iu[0]] != g[iu[1]]))
    out = []
    for t in sel:
        a, b = sorted((names[iu[0][t]], names[iu[1][t]]))
        out.append({"a": a, "b": b, "r": round(float(v[t]), 4)})
    return sorted(out, key=lambda c: (-c["r"], c["a"], c["b"]))


def apply_reviews(candidates: list[dict[str, Any]], reviewed: list[dict[str, Any]]) -> tuple[list[dict], list[dict], list[dict]]:
    """(same-eye pairs, different-eye pairs, pairs without a verdict) among the candidates, by sameEyeCheck.reviewed."""
    verdicts: dict[tuple[str, str], str] = {}
    for e in reviewed:
        if e.get("verdict") not in SAME_EYE_VERDICTS:
            raise MetadataError(f"sameEyeCheck.reviewed: verdict {e.get('verdict')!r} for {e.get('a')} / {e.get('b')} is not one of {SAME_EYE_VERDICTS}")
        verdicts[tuple(sorted((e["a"], e["b"])))] = e["verdict"]
    same, different, unreviewed = [], [], []
    for c in candidates:
        v = verdicts.get((c["a"], c["b"]))
        {"same eye": same, "different eyes": different}.get(v, unreviewed).append({**c, "verdict": v})
    return same, different, unreviewed


def link_copies(
    meta: list[dict[str, Any]],
    pairs: list[tuple[int, int, float]],
    same_eye: list[tuple[int, int, float]] | tuple = (),
) -> tuple[list[int], dict[int, str], dict[int, str], list[list[int]]]:
    """(indices to keep, {dropped index: reason}, {index: group}, copy sets) for rows {pid, eye, code}.

    Copies (pairs) and reviewed same-eye pairs form sets (union-find over images). In a set
    with one label code the first image by (patient id, right before left) is kept and the
    others are dropped; a set whose label codes differ is dropped whole. The patients a set
    links are merged into one group, also when the set is dropped, so their other eyes stay
    together. A set that holds a same-eye pair is counted under the same-eye reasons.
    """
    n = len(meta)
    parent = list(range(n))

    def find(x: int) -> int:
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    for a, b, _ in list(pairs) + list(same_eye):
        ra, rb = find(a), find(b)
        if ra != rb:
            parent[max(ra, rb)] = min(ra, rb)
    eye_roots = {find(a) for a, _, _ in same_eye}
    sets: dict[int, list[int]] = defaultdict(list)
    for i in range(n):
        sets[find(i)].append(i)

    def order(i: int) -> tuple[int, int]:
        return int(meta[i]["pid"]), 0 if meta[i]["eye"] == "right" else 1

    copy_sets = sorted((sorted(v, key=order) for v in sets.values() if len(v) > 1), key=lambda s: order(s[0]))
    dropped: dict[int, str] = {}
    ppar: dict[int, int] = {int(m["pid"]): int(m["pid"]) for m in meta}

    def pfind(p: int) -> int:
        while ppar[p] != p:
            ppar[p] = ppar[ppar[p]]
            p = ppar[p]
        return p

    for members in copy_sets:
        eye = find(members[0]) in eye_roots
        if len({meta[i]["code"] for i in members}) > 1:
            for i in members:
                dropped[i] = DROP_SAME_EYE_CONFLICT if eye else DROP_COPY_CONFLICT
        else:
            for i in members[1:]:
                dropped[i] = DROP_SAME_EYE if eye else DROP_COPY
        for i in members[1:]:
            a, b = pfind(int(meta[members[0]]["pid"])), pfind(int(meta[i]["pid"]))
            if a != b:
                ppar[max(a, b)] = min(a, b)
    linked: dict[int, set[int]] = defaultdict(set)
    for p in ppar:
        linked[pfind(p)].add(p)
    group_of = {i: group_name(linked[pfind(int(meta[i]["pid"]))]) for i in range(n)}
    keep = [i for i in sorted(range(n), key=order) if i not in dropped]
    return keep, dropped, group_of, copy_sets


def group_patients(group: str) -> list[int]:
    """The patient IDs of a group name made by group_name()."""
    return [int(p[1:]) for p in group[len("odir-") :].split("+")]


def age_sex_conflicts(groups: set[str] | list[str], who: dict[int, tuple[Any, Any]]) -> set[str]:
    """Groups that link patient records with a different age or sex (one photograph or eye under two people)."""
    return {g for g in groups if "+" in g and len({who[p] for p in group_patients(g)}) > 1}


# -- the ingest --


def pool_config(cfg: dict[str, Any]) -> dict[str, Any]:
    """The scratch config of the glaucoma pool: the slug's source and processing, glaucoma vs normal labels."""
    return {
        "slug": POOL_SLUG,
        "status": "pool",
        "decision": "ODIR glaucoma (label_code 2) and normal (label_code 0) eyes, processed for a later glaucoma plan A; not a slug",
        "sources": cfg["sources"],
        "processing": cfg["processing"],
    }


def read_metadata(pf: Any) -> list[dict[str, Any]]:
    t = pf.read(columns=list(METADATA_COLUMNS)).to_pydict()
    return [
        {
            "row": i,
            "pid": t["patient_id"][i],
            "age": t["age"][i],
            "sex": t["sex"][i],
            "label": t["label"][i],
            "code": t["label_code"][i],
            "path": (t["image"][i] or {}).get("path"),
        }
        for i in range(len(t["patient_id"]))
    ]


def iter_images(pf: Any, wanted: dict[int, int]) -> Any:
    """(index, image bytes) for every parquet row in `wanted` ({row: index}), in file order."""
    base = 0
    for g in range(pf.metadata.num_row_groups):
        col = pf.read_row_group(g, columns=["image"]).column("image").to_pylist()
        for k, img in enumerate(col):
            i = wanted.get(base + k)
            if i is not None:
                yield i, img["bytes"]
        base += len(col)


def _sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 22), b""):
            h.update(chunk)
    return h.hexdigest()


def _write_json(path: Path, data: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + ".tmp")
    with tmp.open("w", encoding="utf-8", newline="\n") as f:
        f.write(json.dumps(data, indent=2, default=str) + "\n")
    tmp.replace(path)


# -- checks on the saved images (no download) --


def saved_rows(root: str | Path | None = None) -> list[dict[str, Any]]:
    """The slug's manifest rows plus the pool's glaucoma rows (the pool's normals are the slug's), sorted by file name."""
    from imaging_common import manifest_csv_path, slug_data_dir  # noqa: PLC0415
    from imaging_process import read_manifest  # noqa: PLC0415

    out = []
    for slug, only_label in ((SLUG, None), (POOL_SLUG, 1)):
        mpath = manifest_csv_path(slug, root)
        if not mpath.exists():
            if slug == SLUG:
                raise MetadataError(f"no manifest at {mpath}: run the ingest first")
            continue
        base = slug_data_dir(slug, root)
        for r in read_manifest(mpath):
            if only_label is not None and r["label"] != only_label:
                continue
            out.append({"name": Path(r["path"]).name, "path": r["path"], "file": base / r["path"], "slug": slug, "group": r["group"], "label": r["label"], "code": r["extra"].get("labelCode")})
    twice = [n for n, c in Counter(o["name"] for o in out).items() if c > 1]
    if twice:
        raise MetadataError(f"file names appear in both the slug and the pool: {twice[:5]}")
    return sorted(out, key=lambda o: o["name"])


def same_eye_check(root: str | Path | None = None) -> dict[str, Any]:
    """The same-eye search on the saved images of the slug and the pool; writes checks/same-eye.json."""
    from imaging_common import checks_dir, load_dataset_config, manifest_csv_path, read_split, split_csv_path  # noqa: PLC0415

    t0 = time.time()
    reviewed = ((load_dataset_config(SLUG) or {}).get("sameEyeCheck") or {}).get("reviewed") or []
    rows = saved_rows(root)
    scores, energy = same_eye_scores(lambda k: Image.open(rows[k]["file"]), len(rows))
    names = [r["name"] for r in rows]
    groups = np.asarray([r["group"] for r in rows])
    candidates = review_candidates(scores, names, list(groups))
    iu = np.triu_indices(len(rows), 1)
    cross = scores[iu][groups[iu[0]] != groups[iu[1]]]
    del scores
    same, different, unreviewed = apply_reviews(candidates, reviewed)
    side: dict[str, str] = {}
    split_sha = None
    if split_csv_path(SLUG, root).exists():
        side = {r.path: r.split for r in read_split(SLUG, root)}
        split_sha = _sha256_file(split_csv_path(SLUG, root))
    by_name = {r["name"]: r for r in rows}

    def where(name: str) -> str:
        r = by_name[name]
        if r["slug"] == POOL_SLUG:
            return "pool (not in the slug)"
        return side.get(r["path"], "not in split.csv") if side else "no split.csv"

    for c in same + different + unreviewed:
        c["where"] = [where(c["a"]), where(c["b"])]
        c["groups"] = [by_name[x]["group"] for x in (c["a"], c["b"])]
        c["labelCodes"] = [by_name[x]["code"] for x in (c["a"], c["b"])]
    reached = {(c["a"], c["b"]) for c in candidates}
    low = energy < LOW_STRUCTURE_ENERGY
    verdict = "review-needed" if unreviewed else ("same-eye-in-two-groups" if same else "ok")
    result = {
        "slug": SLUG,
        "createdAt": datetime.now(tz=timezone.utc).isoformat(timespec="seconds"),
        "verdict": verdict,
        "meaning": {
            "ok": "every pair of two groups at or above the bar has a verdict, and none is the same eye",
            "review-needed": "a pair at or above the bar has no verdict in sameEyeCheck.reviewed",
            "same-eye-in-two-groups": "a pair judged the same eye still sits in two groups: re-run the ingest",
        },
        "method": (
            f"green channel at {VESSEL_SIDE} px minus its {VESSEL_BOX}x{VESSEL_BOX} box mean, central disc (radius {VESSEL_DISC} of "
            f"half the side), best correlation over +-{VESSEL_SHIFT} px, as is, mirrored and zoomed {list(VESSEL_ZOOMS)}; every "
            f"pair of two groups at or above {SAME_EYE_REVIEW_R} needs a verdict from a look at the aligned pair"
        ),
        "images": {"slug": sum(1 for r in rows if r["slug"] == SLUG), "poolGlaucoma": sum(1 for r in rows if r["slug"] == POOL_SLUG)},
        "manifestSha256": _sha256_file(manifest_csv_path(SLUG, root)),
        "splitSha256": split_sha,
        "reviewBar": SAME_EYE_REVIEW_R,
        "crossGroupScoreQuantiles": {str(q): round(float(np.quantile(cross, q)), 4) for q in (0.5, 0.999, 0.99999, 1.0)} if cross.size else {},
        "lowStructureImages": {
            "energyBelow": LOW_STRUCTURE_ENERGY,
            "count": int(low.sum()),
            "byLabelCode": {str(c): int(sum(1 for k, r in enumerate(rows) if low[k] and r["code"] == c)) for c in (NORMAL, GLAUCOMA, CATARACT)},
            "note": "no vessel is visible on these (mostly dense cataracts); the search cannot tell their copies from look-alikes, and the pixel test (exact colours) is all that covers them",
        },
        "pairsAtOrAboveBar": len(candidates),
        "unreviewed": unreviewed,
        "sameEye": same,
        "differentEyes": different,
        "reviewedNotReached": [e for e in reviewed if tuple(sorted((e["a"], e["b"]))) not in reached],
        "seconds": round(time.time() - t0, 1),
    }
    _write_json(checks_dir(SLUG, root) / "same-eye.json", result)
    return result


def _auroc(y: np.ndarray, score: np.ndarray) -> float | None:
    from sklearn.metrics import roc_auc_score  # noqa: PLC0415

    ok = ~np.isnan(score)
    y, score = y[ok], score[ok]
    if len(set(y.tolist())) < 2:
        return None
    return round(float(roc_auc_score(y, score)), 4)


def train_threshold(score: np.ndarray, y: np.ndarray, *, balanced: bool = False) -> float:
    """The cut (predict 1 when score >= cut) with the best accuracy, or balanced accuracy, on these rows.

    Called with training rows only, so the hold-out never chooses it. NaN scores are left out;
    ties go to the higher cut (fewer positives).
    """
    ok = ~np.isnan(score)
    s, t = score[ok], y[ok].astype(int)
    cuts = np.unique(np.concatenate([s, [np.inf]]))
    pred = s[None, :] >= cuts[:, None]
    tp = (pred & (t == 1)).sum(1)
    tn = (~pred & (t == 0)).sum(1)
    n1, n0 = max(1, int((t == 1).sum())), max(1, int((t == 0).sum()))
    value = (tp / n1 + tn / n0) / 2 if balanced else (tp + tn) / len(t)
    best = np.flatnonzero(value >= value.max() - 1e-12)
    return float(cuts[best[-1]])


def rates_at(score: np.ndarray, y: np.ndarray, cut: float) -> dict[str, float | None]:
    """Accuracy, balanced accuracy, sensitivity and specificity of score >= cut (NaN scores left out)."""
    ok = ~np.isnan(score)
    pred, t = score[ok] >= cut, y[ok].astype(int)
    sens = float((pred & (t == 1)).sum() / (t == 1).sum()) if (t == 1).any() else None
    spec = float((~pred & (t == 0)).sum() / (t == 0).sum()) if (t == 0).any() else None
    return {
        "accuracy": round(float((pred == (t == 1)).mean()), 4) if len(t) else None,
        "balancedAccuracy": round((sens + spec) / 2, 4) if sens is not None and spec is not None else None,
        "sensitivity": round(sens, 4) if sens is not None else None,
        "specificity": round(spec, 4) if spec is not None else None,
    }


def probe(root: str | Path | None = None) -> dict[str, Any]:
    """Unfitted pixel and metadata baselines on the split; writes checks/image-probe.json.

    No model is fitted: each score is one number per image, ranked against the label (AUROC,
    cataract = positive). The only choice is one cut per score for the accuracy figures,
    made on the training rows (train_threshold), so the hold-out chooses nothing.
    """
    from imaging_common import checks_dir, load_dataset_config, manifest_csv_path, read_split, slug_data_dir, split_csv_path  # noqa: PLC0415
    from imaging_process import read_manifest  # noqa: PLC0415

    t0 = time.time()
    cfg = load_dataset_config(SLUG) or {}
    rows = sorted(read_manifest(manifest_csv_path(SLUG, root)), key=lambda r: r["path"])
    side = {r.path: r.split for r in read_split(SLUG, root)}
    base = slug_data_dir(SLUG, root)
    energy = np.zeros(len(rows))
    for k, r in enumerate(rows):
        with Image.open(base / r["path"]) as im:
            energy[k] = vessel_energy(vessel_map(im))
    y = np.array([r["label"] for r in rows])
    part = np.array([side[r["path"]] for r in rows])
    age = np.array([float(r["extra"]["age"]) if r["extra"].get("age") is not None else np.nan for r in rows])
    reliable = np.array([not r["extra"].get("ageSexConflict") for r in rows])
    patient = np.array([int(r["extra"]["patient"]) for r in rows])
    in_block = (patient >= CATARACT_ID_BLOCK[0]) & (patient <= CATARACT_ID_BLOCK[1])
    scores = {
        "sharpness": -energy,
        "savedBytes": -np.array([float(r["bytes"]) for r in rows]),
        "sourceFileBytes": -np.array([float(r["extra"].get("fileBytes", np.nan)) for r in rows]),
        "age": np.where(reliable, age, np.nan),
    }

    def block(sel: np.ndarray) -> dict[str, Any]:
        n1, n0 = int((y[sel] == 1).sum()), int((y[sel] == 0).sum())
        return {
            "images": {"cataract": n1, "normal": n0},
            "majorityRate": round(max(n0, n1) / max(1, n0 + n1), 4),
            "auroc": {name: _auroc(y[sel], s[sel]) for name, s in scores.items()},
            "lowStructureShare": {
                "cataract": round(float((energy[sel & (y == 1)] < LOW_STRUCTURE_ENERGY).mean()), 4) if n1 else None,
                "normal": round(float((energy[sel & (y == 0)] < LOW_STRUCTURE_ENERGY).mean()), 4) if n0 else None,
            },
        }

    def fellow(sel: np.ndarray) -> dict[str, Any]:
        """Patients with one cataract and one normal eye: same person, same visit, so the same camera."""
        eyes: dict[int, dict[int, int]] = defaultdict(dict)
        for k in np.flatnonzero(sel & reliable):
            eyes[int(patient[k])][int(y[k])] = k
        pairs = [(e[1], e[0]) for e in eyes.values() if 0 in e and 1 in e]
        out: dict[str, Any] = {"patients": len(pairs)}
        for name in ("sharpness", "savedBytes"):
            s = scores[name]
            out[f"{name}CataractEyeRanksHigher"] = round(float(np.mean([s[c] > s[n] for c, n in pairs])), 4) if pairs else None
        return out

    hold = part == "holdout"
    train = part == "train"
    # One cut per score, chosen on the training rows only (best accuracy, and best balanced
    # accuracy), then read on the hold-out: the accuracy a model must beat, not only the AUROC.
    thresholded: dict[str, Any] = {}
    for name, s in scores.items():
        entry: dict[str, Any] = {}
        for rule, bal in (("trainBestAccuracy", False), ("trainBestBalancedAccuracy", True)):
            cut = train_threshold(s[train], y[train], balanced=bal)
            entry[rule] = {"cut": None if np.isinf(cut) else round(cut, 4), "train": rates_at(s[train], y[train], cut), "holdout": rates_at(s[hold], y[hold], cut)}
        thresholded[name] = entry
    image_scores = [n for n in scores if n != "age"]  # age is the record's, not the image's
    best_name = max(image_scores, key=lambda n: _auroc(y[hold], scores[n][hold]) or 0.0)
    strongest = {
        "probe": best_name,
        "auroc": _auroc(y[hold], scores[best_name][hold]),
        "accuracy": thresholded[best_name]["trainBestAccuracy"]["holdout"]["accuracy"],
        "balancedAccuracy": thresholded[best_name]["trainBestBalancedAccuracy"]["holdout"]["balancedAccuracy"],
        "majorityRate": round(max(int((y[hold] == 0).sum()), int((y[hold] == 1).sum())) / max(1, int(hold.sum())), 4),
        "note": "the strongest unfitted image score on the hold-out; accuracy at the cut with the best training accuracy, balanced accuracy at the cut with the best training balanced accuracy (both cuts chosen on train rows only)",
    }
    result = {
        "slug": SLUG,
        "createdAt": datetime.now(tz=timezone.utc).isoformat(timespec="seconds"),
        "splitSha256": _sha256_file(split_csv_path(SLUG, root)),
        "manifestSha256": _sha256_file(manifest_csv_path(SLUG, root)),
        "method": (
            "No model and nothing fitted: each score is one number per saved image, ranked against the label (AUROC, cataract "
            f"positive). sharpness = minus the standard deviation of the vessel map (green channel at {VESSEL_SIDE} px minus its "
            f"{VESSEL_BOX}x{VESSEL_BOX} box mean, central disc); savedBytes and sourceFileBytes = minus the JPEG size; age = the "
            "record's age (rows with ageSexConflict left out). thresholded: one cut per score chosen on the train rows only "
            "(best accuracy, or best balanced accuracy), read on the hold-out. It tells what a model can reach without knowing "
            "what a cataract is."
        ),
        "all": block(np.ones(len(rows), dtype=bool)),
        "train": block(train),
        "holdout": block(hold),
        "holdoutSubsets": {
            "ageAtLeast50": block(hold & reliable & (age >= 50)),
            "ageAtLeast60": block(hold & reliable & (age >= 60)),
            "cataractOutsideIdBlock": {"block": list(CATARACT_ID_BLOCK), **block(hold & ((y == 0) | ~in_block))},
            "cataractInsideIdBlock": {"block": list(CATARACT_ID_BLOCK), **block(hold & ((y == 0) | in_block))},
            "withoutLowStructure": block(hold & (energy >= LOW_STRUCTURE_ENERGY)),
        },
        "fellowEyes": {"holdout": fellow(hold), "train": fellow(train), "all": fellow(np.ones(len(rows), dtype=bool))},
        "thresholded": thresholded,
        "strongestHoldoutBaseline": strongest,
        "labelQualityCaveats": {
            e["image"]: side.get(f"images/{e['image']}", "not in the manifest")
            for e in (cfg.get("labelQualityCaveats") or {}).get("images", [])
        },
        "seconds": round(time.time() - t0, 1),
    }
    _write_json(checks_dir(SLUG, root) / "image-probe.json", result)
    return result


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Ingest ODIR (bumbledeep/odir) into the cataract data folder and the glaucoma pool")
    ap.add_argument("--resume", action="store_true", help="continue an earlier run's manifests")
    ap.add_argument("--data-root", default=None, help="default: IMAGING_DATA_ROOT or C:\\SoftWellnessData")
    ap.add_argument("--same-eye", action="store_true", help="no ingest: same-eye pairs of the saved images (checks/same-eye.json)")
    ap.add_argument("--probe", action="store_true", help="no ingest: unfitted pixel and metadata baselines on the split (checks/image-probe.json)")
    args = ap.parse_args(argv)
    t0 = time.time()
    if args.same_eye:
        r = same_eye_check(args.data_root)
        print(json.dumps({k: r[k] for k in ("verdict", "images", "pairsAtOrAboveBar", "crossGroupScoreQuantiles", "lowStructureImages", "seconds")}, indent=1))
        for c in r["unreviewed"] + r["sameEye"]:
            print(f"{c['verdict'] or 'NO VERDICT'}: {c['a']} / {c['b']} r {c['r']} {c['where']}")
        return 0 if r["verdict"] == "ok" else 1
    if args.probe:
        r = probe(args.data_root)
        print(json.dumps({k: r[k] for k in ("holdout", "holdoutSubsets", "fellowEyes", "strongestHoldoutBaseline", "seconds")}, indent=1))
        return 0

    import pyarrow.parquet as pq  # noqa: PLC0415

    with Ingest(SLUG, log_label=LOG_LABEL, resume=args.resume, root=args.data_root) as job:
        src_cfg = job.source(SOURCE_ID)
        if src_cfg.get("revision") != REVISION or src_cfg["files"][0].get("sha256") != PARQUET_SHA256:
            raise MetadataError(f"ml/datasets/{SLUG}.json pins a different revision or SHA-256 than this script")
        # `files` is listed last, so on an error it closes the parquet before pool and job empty _tmp
        # (on Windows an open file cannot be deleted, and rmtree(ignore_errors=True) would leave it).
        with Ingest(POOL_SLUG, log_label=LOG_LABEL, resume=args.resume, root=args.data_root, config=pool_config(job.config)) as pool, contextlib.ExitStack() as files:
            ensure_free(PARQUET_BYTES + 300_000_000, step="ODIR parquet download plus about 250 MB of processed copies")
            path = job.hf_file(REPO_ID, PARQUET, revision=REVISION, why="ODIR images and metadata (one parquet, deleted after processing)")
            if path.stat().st_size != PARQUET_BYTES or _sha256_file(path) != PARQUET_SHA256:
                raise MetadataError("the downloaded parquet differs from the size or SHA-256 pinned in the config")
            pf = pq.ParquetFile(files.enter_context(path.open("rb")))

            # 1. Metadata of every row, checked against the mapping and the counts of the config.
            rows = read_metadata(pf)
            summary = check_rows(rows)
            check_expected(summary, job.config.get("expected") or {})
            for code, n in sorted(Counter(r["code"] for r in rows).items()):
                if code not in CATARACT_LABELS:
                    job.drop(DROP_OTHER.format(code=code, text=LABEL_TEXT[code]), n)
                if code not in POOL_LABELS:
                    pool.drop(DROP_OTHER_POOL.format(code=code, text=LABEL_TEXT[code]), n)

            # 2. Every cataract, normal and glaucoma eye: light-frame rule, the pixel test for copies,
            #    then the same-eye search on the saved pixels (the bytes add_file() will write).
            meta = [dict(r, eye=PATH_RE.fullmatch(r["path"]).group(2)) for r in rows if r["code"] in (NORMAL, GLAUCOMA, CATARACT)]
            who = {int(r["pid"]): (r["age"], r["sex"]) for r in rows}
            ph = np.zeros((len(meta), 8), dtype=np.uint64)
            th = np.zeros((len(meta), 8, THUMB, THUMB), dtype=np.float32)
            light: set[int] = set()
            saved: dict[int, bytes] = {}
            for i, data in iter_images(pf, {m["row"]: k for k, m in enumerate(meta)}):
                with Image.open(io.BytesIO(data)) as im:
                    rgb = im.convert("RGB")
                if light_frame(np.asarray(rgb.convert("L"), dtype=np.float32)):
                    light.add(i)
                    continue
                ph[i] = phash_variants(rgb)
                th[i] = thumbnails(rgb)
                saved[i] = process_pixels(load_pixels(data, name=meta[i]["path"]), job.spec).data
            for i in sorted(light):
                m = meta[i]
                example = f"{m['path']} (label_code {m['code']})"
                if m["code"] in CATARACT_LABELS:
                    job.drop(DROP_LIGHT, example=example)
                if m["code"] in POOL_LABELS:
                    pool.drop(DROP_LIGHT, example=example)
            rest = [k for k in range(len(meta)) if k not in light]
            sub_pairs = find_copies(ph[rest], th[rest])
            pairs = [(rest[a], rest[b], d) for a, b, d in sub_pairs]
            keep0, _, group0, _ = link_copies(meta, pairs)
            scan = [i for i in keep0 if i not in light]
            t_scan = time.time()
            scores, energy = same_eye_scores(lambda k: Image.open(io.BytesIO(saved[scan[k]])), len(scan))
            saved.clear()
            names = [meta[i]["path"] for i in scan]
            candidates = review_candidates(scores, names, [group0[i] for i in scan])
            del scores
            same, different, unreviewed = apply_reviews(candidates, (job.config.get("sameEyeCheck") or {}).get("reviewed") or [])
            if unreviewed:
                raise MetadataError(
                    f"{len(unreviewed)} pair(s) of two patient groups reach the same-eye review bar ({SAME_EYE_REVIEW_R}) without a verdict "
                    f"in sameEyeCheck.reviewed of ml/datasets/{SLUG}.json; look at them (--same-eye on saved images), record the "
                    f"verdicts and run again with --resume. Pairs: {unreviewed[:20]}"
                )
            index_of = {meta[i]["path"]: i for i in scan}
            same_pairs = [(index_of[c["a"]], index_of[c["b"]], c["r"]) for c in same]
            keep, dropped, group_of, copy_sets = link_copies(meta, pairs, same_pairs)
            keep = [i for i in keep if i not in light]
            conflicts = age_sex_conflicts({group_of[i] for i in keep}, who)
            low = energy < LOW_STRUCTURE_ENERGY
            same_eye_report = {
                "method": (
                    f"vessel pattern of the saved pixels: green channel at {VESSEL_SIDE} px minus its {VESSEL_BOX}x{VESSEL_BOX} box mean, "
                    f"central disc (radius {VESSEL_DISC} of half the side), best correlation over +-{VESSEL_SHIFT} px, as is, mirrored "
                    f"and zoomed {list(VESSEL_ZOOMS)}; every pair of two groups at or above {SAME_EYE_REVIEW_R} carries a reviewed verdict"
                ),
                "imagesScanned": len(scan),
                "seconds": round(time.time() - t_scan, 1),
                "lowStructureImages": {"energyBelow": LOW_STRUCTURE_ENERGY, "count": int(low.sum()), "byLabelCode": {str(c): int(sum(1 for k, i in enumerate(scan) if low[k] and meta[i]["code"] == c)) for c in (NORMAL, GLAUCOMA, CATARACT)}},
                "pairsAtOrAboveBar": len(candidates),
                "sameEye": same,
                "differentEyes": different,
            }
            copies_report = [
                {
                    "images": [meta[i]["path"] for i in s],
                    "codes": [meta[i]["code"] for i in s],
                    "ageSex": [list(who[int(meta[i]["pid"])]) for i in s],
                    "group": group_of[s[0]],
                    "kept": [meta[i]["path"] for i in s if i not in dropped],
                    "found": "same-eye search (reviewed)" if any(a in s and b in s for a, b, _ in same_pairs) else "pixel test",
                    "thumbnailMAD": [d for a, b, d in pairs if a in s and b in s],
                    "vesselR": [r for a, b, r in same_pairs if a in s and b in s],
                }
                for s in copy_sets
            ]
            for i, reason in sorted(dropped.items()):
                m = meta[i]
                example = f"{m['path']} (label_code {m['code']})"
                if m["code"] in CATARACT_LABELS:
                    job.drop(reason, example=example)
                if m["code"] in POOL_LABELS:
                    pool.drop(reason, example=example)
            light_report = sorted(f"{meta[i]['path']}|{meta[i]['code']}" for i in light)
            for target in (job, pool):
                target.note(
                    f"copy and same-eye sets (pixel test: pHash within {COPY_MAX_BITS} bits, then 32x32 thumbnail MAD <= {COPY_MAX_MAD}; "
                    f"same-eye search: reviewed pairs at or above {SAME_EYE_REVIEW_R}): {copies_report}"
                )
                target.note(f"light frames dropped (path|label_code): {light_report}")
                target.note(f"groups whose linked patient records differ in age or sex (ageSexConflict on their rows): {sorted(conflicts)}")

            # 3. Every kept eye: processed into the slug (codes 3 and 0) and the pool (codes 2 and 0).
            formats: Counter = Counter()
            for i, data in iter_images(pf, {meta[k]["row"]: k for k in keep}):
                m = meta[i]
                with Image.open(io.BytesIO(data)) as im:
                    file_info = {"fileFormat": im.format, "fileWidth": im.size[0], "fileHeight": im.size[1], "fileMode": im.mode}
                formats[(file_info["fileFormat"], file_info["fileWidth"], file_info["fileHeight"], file_info["fileMode"], m["code"])] += 1
                extra = {
                    "patient": int(m["pid"]),
                    "eye": m["eye"],
                    "age": m["age"],
                    "sex": m["sex"],
                    "labelCode": m["code"],
                    "labelText": m["label"],
                    "parquetRow": m["row"],
                    "fileBytes": len(data),
                    **file_info,
                }
                if group_of[i] in conflicts:
                    extra["ageSexConflict"] = True
                kw = {
                    "name": m["path"],
                    "source_member": f"hf://{REPO_ID}@{REVISION[:12]}/{PARQUET}#row={m['row']}",
                    "group": group_of[i],
                    "extra": extra,
                    "source": SOURCE_ID,
                }
                if m["code"] in CATARACT_LABELS and not job.has(m["path"]):
                    job.add_file(m["path"], data, label=CATARACT_LABELS[m["code"]], **kw)
                if m["code"] in POOL_LABELS and not pool.has(m["path"]):
                    pool.add_file(m["path"], data, label=POOL_LABELS[m["code"]], **kw)
            files.close()  # the parquet must be closed before finish() empties _tmp (Windows)

            merged = sorted({group_of[s[0]] for s in copy_sets if "+" in group_of[s[0]]})
            verified_group = (
                f"patient_id: {summary['patients']:,} patients; every image.path is <patient_id>_<left|right>.jpg with the "
                f"same id; at most one left and one right eye per patient ({summary['patientsWithBothEyes']:,} with both); "
                "age and sex identical across a patient's rows; rows 0 to 3,193 are right eyes, 3,194 to 6,391 left eyes. "
                f"Patient IDs that share a photograph (pixel test) or an eye (same-eye search, reviewed) are one group: {merged}; "
                f"of these, the linked records differ in age or sex in {sorted(conflicts)} (ageSexConflict on their rows)."
            )
            facts = {
                "metadataSummary": summary,
                "labelText": {str(k): v for k, v in LABEL_TEXT.items()},
                "copySets": copies_report,
                "copyRule": {"maxBits": COPY_MAX_BITS, "maxThumbnailMAD": COPY_MAX_MAD, "thumbnail": f"{THUMB}x{THUMB} area-averaged grey, 8 orientations"},
                "sameEyeSearch": same_eye_report,
                "ageSexConflictGroups": sorted(conflicts),
                "lightFrames": light_report,
                "lightFrameRule": {"cornerPx": CORNER, "maxCornerMeanGrey": LIGHT_FRAME_GREY},
                "fileFormatsByCode": {f"{f}|{w}x{h}|{mode}|{c}": n for (f, w, h, mode, c), n in sorted(formats.items())},
                "parquet": {"repo": REPO_ID, "revision": REVISION, "path": PARQUET, "bytes": PARQUET_BYTES, "sha256": PARQUET_SHA256},
            }
            pool_out = pool.finish(
                verified={
                    "labels": (
                        f"label_code 2 is 'glaucoma' ({summary['eyesByCode'].get('2', 0)} eyes, {summary['patientsByCode'].get('2', 0)} "
                        f"patients) and label_code 0 'normal' ({summary['eyesByCode'].get('0', 0)} eyes) on every row; glaucoma = 1, "
                        "normal = 0. Per-eye labels; how they were derived from ODIR's per-patient labels is undocumented."
                    ),
                    "group": verified_group,
                },
                extra={**facts, "usedFor": "a later glaucoma ingest (plan A); not a slug, no split"},
            )
        out = job.finish(
            verified={
                "labels": (
                    f"label_code 3 is 'cataract' ({summary['eyesByCode'].get('3', 0)} eyes, {summary['patientsByCode'].get('3', 0)} "
                    f"patients) and label_code 0 'normal' ({summary['eyesByCode'].get('0', 0)} eyes, "
                    f"{summary['patientsByCode'].get('0', 0)} patients) on every row: label and label_code map one to one for "
                    "all 8 codes. Labels are per eye (51 patients have one cataract and one normal eye); the card does not say "
                    "how they were derived from ODIR's per-patient labels."
                ),
                "group": verified_group,
            },
            extra={**facts, "glaucomaPool": str(pool_out.parent)},
        )
    print(f"source.json: {out}")
    print(f"pool source.json: {pool_out}")
    print(f"cataract kept: {dict(job.kept)} dropped: {dict(job.dropped)}")
    print(f"pool kept: {dict(pool.kept)} dropped: {dict(pool.dropped)}")
    print(f"copy sets: {copies_report}")
    print(f"light frames: {light_report}")
    print(f"free bytes after: {free_bytes():,}; elapsed {time.time() - t0:.1f} s")
    return 0


if __name__ == "__main__":
    sys.exit(main())

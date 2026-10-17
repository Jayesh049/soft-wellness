#!/usr/bin/env python3
"""Crop- and scale-robust same-frame check: one captured frame filed under two groups.

Why. The hashes of split_grouped.py (SHA-256, 64-bit DCT pHash within 6 bits) and of
check_duplicate_leakage.py (16x16 average hash) catch byte copies and same-geometry
copies, in any 90-degree turn or mirror image. They miss a frame that was saved twice
as a different crop or zoom of the scanner screen, or with calipers and text drawn on
it, because that changes the whole thumbnail. BUS-BRA (breast-cancer) holds such
copies under two case numbers: 16 to 26 pHash bits apart, far beyond any usable
threshold. This check finds them by their speckle texture instead.

How (opt-in per slug: "sameFrameCheck" in ml/datasets/<slug>.json; it needs OpenCV):
 1. SIFT keypoints of every manifest image, with bright overlay pixels (text,
    calipers: >= overlayLevel, dilated) and the black border masked out.
 2. Candidates. Every descriptor's 6 nearest neighbours among all images'
    descriptors (FLANN kd-tree) vote for their image; each image keeps the
    candidatesPerImage images with the most votes.
 3. Each candidate pair: ratio-test matches, a RANSAC similarity transform (scale,
    rotation, shift), image A warped onto B, then the Pearson correlation r of
    high-pass texture (Gaussian sigma highPassSigma subtracted) over the overlap, with
    overlay and black pixels masked. A re-crop of one frame keeps its speckle (r about
    0.9 on BUS-BRA); different frames do not, even the l/r panels of one case.
 4. The same frame: r >= minCorrelation, RANSAC inliers >= minInliers, and the masked
    overlap covers >= minOverlap of the smaller image (A after scaling, or B).

Known gaps: a mirrored copy (SIFT is not mirror-invariant; the pHash covers mirror
images at the same geometry), a pair outside every image's top candidatesPerImage
votes, copies too small or too blurred to keep 3,000 overlapping pixels of texture,
and images with fewer than minInliers keypoints outside the overlay mask (counted as
imagesBelowMinInliers, with examples, so the gap is visible).

Rows ("sameFrameCheck": {"rows": "main"}, opt-in; the default "all" reads every
manifest row): leave out the rows whose extra.source is in the config's
split.externalSources, an external test set that split_grouped.py never puts on either
side of the split, so a large external set does not make the descriptor index too big
for the machine (tuberculosis: 3,800 external images beside 4,600). The output then
says so (rows, manifestImages, imagesLeftOut, sourcesLeftOut, rowsNote): a copy of a
main image inside the external set is not looked for here; checks/duplicates.json still
compares the external rows with training by SHA-256 and pHash.

Output: <root>/imaging/<slug>/checks/same-frame.json with the settings, the manifest
SHA-256, the score distribution, every same-frame pair that links two groups, the
groups they connect ("components"), whether the dataset config's split.mergeGroups
covers each component, and where each pair sits in split.csv. Verdicts: "ok" (every
pair inside one split.csv cluster), "leaking" (a pair on both sides of the split),
"unmerged" (a pair on one side but in two clusters, so the trainer's validation can
separate it), "label-conflict" (one frame with two labels), "no-split" (no split.csv
made from this manifest yet). Exit 1 unless ok, or no-split with every component
already in the config.

Workflow: ingest, run this check, add each component to "split": {"mergeGroups":
[{"groups": [...], "reason": "..."}]} after looking at the pair, run
split_grouped.py, run this check again (ok), then check_duplicate_leakage.py --layout
split, which binds this file to split.csv (and is inconclusive without it when the
config says "sameFrameCheck": {"required": true}).

Usage:
  python ml/scripts/check_same_frame.py --slug breast-cancer
"""
from __future__ import annotations

import argparse
import hashlib
import json
import sys
import time
from collections import OrderedDict, defaultdict
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
from imaging_common import (  # noqa: E402
    DataRootError,
    checks_dir,
    imaging_data_root,
    load_dataset_config,
    manifest_csv_path,
    read_split,
    slug_data_dir,
    split_csv_path,
    split_report_path,
)

SEED = 20261007
EXAMPLES = 20
OUTPUT_NAME = "same-frame.json"
DEFAULTS: dict[str, Any] = {
    "candidatesPerImage": 30,
    "minCorrelation": 0.7,
    "minInliers": 20,
    "minOverlap": 0.3,
    "features": 400,
    "ratio": 0.8,
    "voteDistance": 180.0,
    "overlayLevel": 200,
    "blackLevel": 5,
    "highPassSigma": 2.0,
    "minPixels": 3000,
    "rows": "all",
}
ROWS_MODES = ("all", "main")
ROWS_NOTE_MAIN = (
    "rows 'main': the manifest rows whose extra.source is in the config's split.externalSources were left out; they are "
    "never on either side of the split, so this file covers the train and hold-out rows only. A re-cropped copy of a main "
    "image inside the external set is not looked for here (checks/duplicates.json compares the external rows with training "
    "by SHA-256 and pHash)."
)
METHOD = (
    "SIFT (overlay and border masked), FLANN vote candidates, RANSAC similarity transform, "
    "Pearson correlation of high-pass texture over the aligned, overlay-masked overlap"
)
VERDICTS = ("ok", "leaking", "unmerged", "label-conflict", "no-split")


def _cv2():
    try:
        import cv2  # noqa: PLC0415
    except ImportError as exc:  # pragma: no cover - depends on the environment
        raise RuntimeError("check_same_frame needs OpenCV: pip install -r ml/requirements-imaging.txt") from exc
    return cv2


class _UnionFind:
    def __init__(self) -> None:
        self.parent: dict[str, str] = {}

    def find(self, k: str) -> str:
        self.parent.setdefault(k, k)
        while self.parent[k] != k:
            self.parent[k] = self.parent[self.parent[k]]
            k = self.parent[k]
        return k

    def union(self, a: str, b: str) -> None:
        ra, rb = self.find(a), self.find(b)
        if ra != rb:
            lo, hi = sorted((ra, rb))
            self.parent[hi] = lo


def settings_for(slug: str, overrides: dict[str, Any] | None = None) -> dict[str, Any]:
    """DEFAULTS, then the slug's "sameFrameCheck" config, then non-None overrides."""
    cfg = (load_dataset_config(slug) or {}).get("sameFrameCheck") or {}
    s = {**DEFAULTS, **{k: v for k, v in cfg.items() if k in DEFAULTS}}
    s.update({k: v for k, v in (overrides or {}).items() if v is not None and k in DEFAULTS})
    return s


def load_grey(path: Path) -> np.ndarray:
    with Image.open(path) as im:
        return np.ascontiguousarray(np.asarray(im.convert("L"), dtype=np.uint8))


class LazyImages:
    """Grey images read from disk on access, so the whole set is never in memory at once.

    Iteration (the feature pass) decodes each image once and keeps none; indexing (the
    verification pass, whose candidate pairs are sorted by image index) keeps the `cache`
    most recently used. 8,400 images of 384x384 held as arrays are 1.2 GB; this holds
    about 75 MB at cache 512 and re-decodes a PNG in about a millisecond.
    """

    def __init__(self, base: Path, paths: list[str], cache: int = 512) -> None:
        self.base, self.paths, self.limit = Path(base), list(paths), max(1, int(cache))
        self._cache: OrderedDict[int, np.ndarray] = OrderedDict()

    def __len__(self) -> int:
        return len(self.paths)

    def __iter__(self):
        for p in self.paths:
            yield load_grey(self.base / p)

    def __getitem__(self, i: int) -> np.ndarray:
        if i in self._cache:
            self._cache.move_to_end(i)
            return self._cache[i]
        g = load_grey(self.base / self.paths[i])
        self._cache[i] = g
        if len(self._cache) > self.limit:
            self._cache.popitem(last=False)
        return g


def _feature_mask(g: np.ndarray, s: dict[str, Any]) -> np.ndarray:
    cv2 = _cv2()
    bright = cv2.dilate((g >= s["overlayLevel"]).astype(np.uint8), np.ones((7, 7), np.uint8)) > 0
    return ((~bright) & (g > s["blackLevel"])).astype(np.uint8) * 255


def features(images: Any, s: dict[str, Any]) -> tuple[list[np.ndarray], list[np.ndarray]]:
    """(keypoint coordinates, float32 descriptors) per image; descriptors are views of one array.

    `images` is iterated once (a list, or a LazyImages that decodes each file as it goes).
    """
    cv2 = _cv2()
    # No nfeatures cap in SIFT_create: OpenCV keeps its strongest nfeatures before it
    # applies the mask, so on a bright image most of them land on masked speckle and
    # are dropped. Detect inside the mask first, then keep the strongest `features`.
    sift = cv2.SIFT_create()
    n_keep = int(s["features"])
    pts: list[np.ndarray] = []
    raw: list[np.ndarray] = []
    for g in images:
        kp = sorted(sift.detect(g, _feature_mask(g, s)), key=lambda k: -k.response)[:n_keep]
        kp, d = sift.compute(g, kp) if kp else ([], None)
        pts.append(np.float32([k.pt for k in kp]).reshape(-1, 2))
        raw.append(d.astype(np.float32) if d is not None else np.zeros((0, 128), np.float32))
    sizes = [len(d) for d in raw]
    flat = np.concatenate(raw) if sum(sizes) else np.zeros((0, 128), np.float32)
    del raw
    offsets = np.concatenate([[0], np.cumsum(sizes)])
    return pts, [flat[offsets[i]: offsets[i + 1]] for i in range(len(images))]


def candidates(descs: list[np.ndarray], s: dict[str, Any]) -> dict[tuple[int, int], int]:
    """{(a, b) with a < b: best vote rank (1 = the most votes)} over both directions."""
    cv2 = _cv2()
    n = len(descs)
    sizes = [len(d) for d in descs]
    total = sum(sizes)
    if n < 2 or total < 2:
        return {}
    flat = descs[0].base if descs[0].base is not None and len(descs[0].base) == total else np.concatenate(descs)
    owner = np.repeat(np.arange(n), sizes)
    index = cv2.flann.Index(np.ascontiguousarray(flat), dict(algorithm=1, trees=4))
    k = min(6, total)
    limit = float(s["voteDistance"]) ** 2  # the kd-tree returns squared L2 distances
    top_n = int(s["candidatesPerImage"])
    out: dict[tuple[int, int], int] = {}
    for i, d in enumerate(descs):
        if not len(d):
            continue
        idx, dist = index.knnSearch(np.ascontiguousarray(d), k, params=dict(checks=64))
        voters = owner[idx[dist < limit]]
        voters = voters[voters != i]
        if not voters.size:
            continue
        votes = np.bincount(voters, minlength=n)
        order = np.argsort(-votes, kind="stable")[:top_n]
        for rank, j in enumerate(order, start=1):
            if votes[j] <= 0:
                break
            key = (min(i, int(j)), max(i, int(j)))
            out[key] = min(out.get(key, rank), rank)
    return out


def verify_pair(ga: np.ndarray, pa: np.ndarray, da: np.ndarray, gb: np.ndarray, pb: np.ndarray, db: np.ndarray, s: dict[str, Any], matcher: Any = None) -> dict[str, Any]:
    """Align A onto B and correlate their high-pass texture: {matches, inliers, scale, overlap, r}."""
    cv2 = _cv2()
    out: dict[str, Any] = {"matches": 0, "inliers": 0, "scale": None, "overlap": None, "r": None}
    if len(da) < 2 or len(db) < 2:
        return out
    matcher = matcher or cv2.BFMatcher(cv2.NORM_L2)
    good = [p[0] for p in matcher.knnMatch(da, db, k=2) if len(p) == 2 and p[0].distance < s["ratio"] * p[1].distance]
    out["matches"] = len(good)
    if len(good) < 6:
        return out
    src = pa[[m.queryIdx for m in good]]
    dst = pb[[m.trainIdx for m in good]]
    m, inl = cv2.estimateAffinePartial2D(src, dst, method=cv2.RANSAC, ransacReprojThreshold=4.0, maxIters=3000, confidence=0.995)
    if m is None:
        return out
    out["inliers"] = int(inl.sum())
    scale = float(np.hypot(m[0, 0], m[1, 0]))
    out["scale"] = round(scale, 4)
    if out["inliers"] < 8:
        return out
    hb, wb = gb.shape
    fa = ga.astype(np.float32)
    fb = gb.astype(np.float32)
    warped = cv2.warpAffine(fa, m, (wb, hb), flags=cv2.INTER_LINEAR, borderValue=0)
    valid = cv2.warpAffine(np.ones_like(fa), m, (wb, hb), flags=cv2.INTER_NEAREST, borderValue=0) > 0.5
    lvl, blk = s["overlayLevel"], s["blackLevel"]
    bright = cv2.dilate(((warped >= lvl) | (fb >= lvl)).astype(np.uint8), np.ones((7, 7), np.uint8)) > 0
    ok = cv2.erode((valid & ~bright & (warped > blk) & (fb > blk)).astype(np.uint8), np.ones((5, 5), np.uint8)) > 0
    n_ok = int(ok.sum())
    out["overlap"] = round(n_ok / max(1.0, min(scale * scale * fa.size, float(fb.size))), 4)
    if n_ok < s["minPixels"]:
        return out
    sig = float(s["highPassSigma"])
    va = (warped - cv2.GaussianBlur(warped, (0, 0), sig))[ok]
    vb = (fb - cv2.GaussianBlur(fb, (0, 0), sig))[ok]
    if va.std() < 1e-3 or vb.std() < 1e-3:
        return out
    out["r"] = round(float(np.corrcoef(va, vb)[0, 1]), 4)
    return out


def is_same_frame(v: dict[str, Any], s: dict[str, Any]) -> bool:
    return (
        v.get("r") is not None
        and v["r"] >= s["minCorrelation"]
        and v["inliers"] >= s["minInliers"]
        and (v.get("overlap") or 0.0) >= s["minOverlap"]
    )


def find_same_frames(images: Any, paths: list[str], groups: list[str], labels: list[int], settings: dict[str, Any] | None = None, *, progress: bool = False) -> dict[str, Any]:
    """Score every candidate pair; the same-frame pairs that link two groups, and the distribution behind the rule.

    `images` is a list of grey uint8 arrays or a LazyImages (anything with len, iteration and indexing).
    """
    s = {**DEFAULTS, **(settings or {})}
    cv2 = _cv2()
    cv2.setRNGSeed(SEED)
    t0 = time.time()
    pts, descs = features(images, s)
    cand = candidates(descs, s)
    if progress:
        print(f"  features and {len(cand):,} candidate pairs in {time.time() - t0:.0f} s", flush=True)
    matcher = cv2.BFMatcher(cv2.NORM_L2)
    cross_r: list[float] = []
    within_r: list[float] = []
    same: list[dict[str, Any]] = []
    near_misses: list[dict[str, Any]] = []
    within_same = 0
    for k, ((a, b), rank) in enumerate(sorted(cand.items())):
        v = verify_pair(images[a], pts[a], descs[a], images[b], pts[b], descs[b], s, matcher)
        if progress and k and k % 5000 == 0:
            print(f"  {k:,} of {len(cand):,} pairs scored ({time.time() - t0:.0f} s)", flush=True)
        if v["r"] is None:
            continue
        rec = {"a": paths[a], "b": paths[b], "groupA": groups[a], "groupB": groups[b], "labelA": labels[a], "labelB": labels[b], "voteRank": rank, **v}
        if groups[a] == groups[b]:
            within_r.append(v["r"])
            within_same += is_same_frame(v, s)
            continue
        cross_r.append(v["r"])
        if is_same_frame(v, s):
            same.append(rec)
        elif (v.get("overlap") or 0.0) >= s["minOverlap"]:
            near_misses.append(rec)
    near_misses.sort(key=lambda x: (-x["r"], x["a"], x["b"]))
    same.sort(key=lambda x: (x["groupA"], x["groupB"], x["a"], x["b"]))
    cr = np.array(cross_r) if cross_r else np.zeros(1)
    kcount = np.array([len(d) for d in descs] or [0], dtype=int)
    return {
        "method": METHOD,
        "settings": s,
        "images": len(images),
        "keypointsPerImage": {
            "mean": round(float(np.mean(kcount)), 1),
            "min": int(kcount.min()),
            "p5": round(float(np.percentile(kcount, 5)), 1),
        },
        # An image with fewer keypoints than minInliers can never be called the same frame.
        "imagesBelowMinInliers": int((kcount < s["minInliers"]).sum()),
        "imagesBelowMinInliersExamples": [paths[i] for i in np.flatnonzero(kcount < s["minInliers"]) if i < len(paths)][:EXAMPLES],
        "candidatePairs": len(cand),
        "scoredPairs": {"crossGroup": len(cross_r), "withinGroup": len(within_r)},
        "crossGroupR": {
            "p50": round(float(np.median(cr)), 4),
            "p99": round(float(np.percentile(cr, 99)), 4),
            "max": round(float(cr.max()), 4),
            "atLeast": {f"{t:.1f}": int((cr >= t).sum()) for t in (0.3, 0.4, 0.5, 0.6, 0.7, 0.8)},
        },
        "withinGroupMaxR": round(max(within_r), 4) if within_r else None,
        "withinGroupSameFramePairs": within_same,
        "pairs": same,
        "closestBelowRule": near_misses[:EXAMPLES],
        "elapsedSeconds": round(time.time() - t0, 1),
    }


def components(pairs: list[dict[str, Any]]) -> list[list[str]]:
    """Groups linked by same-frame pairs, each as a sorted list; sorted."""
    uf = _UnionFind()
    for p in pairs:
        uf.union(p["groupA"], p["groupB"])
    comp: dict[str, set[str]] = defaultdict(set)
    for g in list(uf.parent):
        comp[uf.find(g)].add(g)
    return sorted(sorted(c) for c in comp.values() if len(c) > 1)


def not_in_config(comps: list[list[str]], merge_groups: list[list[str]]) -> list[list[str]]:
    """Components whose groups are not all joined by the config's split.mergeGroups."""
    uf = _UnionFind()
    for gs in merge_groups:
        for g in gs[1:]:
            uf.union(gs[0], g)
    return [c for c in comps if len({uf.find(g) for g in c}) > 1]


def bind_to_split(pairs: list[dict[str, Any]], split_rows: list[Any]) -> dict[str, Any]:
    """Where each same-frame pair sits in split.csv (rows of imaging_common.read_split)."""
    where = {r.path: (r.split, r.cluster) for r in split_rows}
    cross, unmerged, missing = [], [], []
    for p in pairs:
        a, b = where.get(p["a"]), where.get(p["b"])
        brief = {"a": p["a"], "b": p["b"], "r": p.get("r")}
        if a is None or b is None:
            missing.append(brief)
        elif a[0] != b[0]:
            cross.append({**brief, "sides": [a[0], b[0]]})
        elif a[1] != b[1]:
            unmerged.append({**brief, "clusters": [a[1], b[1]]})
    return {
        "crossSplit": len(cross),
        "unmerged": len(unmerged),
        "notInSplit": len(missing),
        "crossSplitExamples": cross[:EXAMPLES],
        "unmergedExamples": unmerged[:EXAMPLES],
        "notInSplitExamples": missing[:EXAMPLES],
    }


def binding_verdict(pairs: list[dict[str, Any]], binding: dict[str, Any] | None) -> str:
    if any(p["labelA"] != p["labelB"] for p in pairs):
        return "label-conflict"
    if binding is None:
        return "no-split"
    if binding["crossSplit"]:
        return "leaking"
    if binding["unmerged"] or binding["notInSplit"]:
        return "unmerged"
    return "ok"


def select_rows(rows: list[dict[str, Any]], rows_mode: str, external_sources: list[str] | None) -> tuple[list[dict[str, Any]], list[str]]:
    """(the manifest rows the search reads, the external source ids left out) for "rows": "all" or "main"."""
    if rows_mode not in ROWS_MODES:
        raise ValueError(f"sameFrameCheck.rows must be one of {ROWS_MODES}, got {rows_mode!r}")
    if rows_mode == "all":
        return list(rows), []
    external = set(external_sources or [])
    kept = [r for r in rows if r["extra"].get("source") not in external]
    left_out = sorted({str(r["extra"].get("source")) for r in rows if r["extra"].get("source") in external})
    if not kept:
        raise ValueError("every manifest row belongs to an external source; nothing to check")
    return kept, left_out


def check_slug(
    slug: str,
    settings: dict[str, Any],
    merge_groups: list[list[str]],
    *,
    root: str | Path | None = None,
    progress: bool = False,
    external_sources: list[str] | None = None,
) -> dict[str, Any]:
    """Run the search on <root>/imaging/<slug>/manifest.csv and bind it to the config and split.csv.

    external_sources is the config's split.externalSources; it matters only with "rows": "main".
    """
    from imaging_process import read_manifest  # noqa: PLC0415

    mpath = manifest_csv_path(slug, root)
    if not mpath.exists():
        raise DataRootError(f"{slug}: no manifest at {mpath}")
    manifest_bytes = mpath.read_bytes()
    manifest_sha = hashlib.sha256(manifest_bytes).hexdigest()
    all_rows = sorted(read_manifest(mpath), key=lambda r: r["path"])
    rows_mode = str((settings or {}).get("rows", DEFAULTS["rows"]))
    rows, left_out = select_rows(all_rows, rows_mode, external_sources)
    if progress and rows_mode == "main":
        print(f"  rows 'main': {len(rows):,} of {len(all_rows):,} manifest rows; left out sources {left_out}", flush=True)
    base = slug_data_dir(slug, root)
    # Read from disk on access (LazyImages) instead of holding every image: on 2026-10-13 the
    # tuberculosis run (8,400 images) was stopped twice by the machine's commit limit.
    images = LazyImages(base, [r["path"] for r in rows])
    found = find_same_frames(images, [r["path"] for r in rows], [r["group"] for r in rows], [int(r["label"]) for r in rows], settings, progress=progress)
    del images
    comps = components(found["pairs"])
    result: dict[str, Any] = {
        "slug": slug,
        "verdict": "no-split",
        "manifestSha256": manifest_sha,
        "rows": rows_mode,
        "manifestImages": len(all_rows),
        "imagesLeftOut": len(all_rows) - len(rows),
        "sourcesLeftOut": left_out,
        **({"rowsNote": ROWS_NOTE_MAIN} if rows_mode == "main" else {}),
        **found,
        "components": comps,
        "mergeGroupsInConfig": merge_groups,
        "componentsNotInConfig": not_in_config(comps, merge_groups),
        "labelConflicts": [p for p in found["pairs"] if p["labelA"] != p["labelB"]][:EXAMPLES],
        "split": None,
    }
    binding = None
    spath, rpath = split_csv_path(slug, root), split_report_path(slug, root)
    if spath.exists() and rpath.exists():
        report = json.loads(rpath.read_text(encoding="utf-8"))
        if report.get("manifestSha256") == manifest_sha:
            binding = bind_to_split(found["pairs"], read_split(slug, root))
            result["split"] = {"splitSha256": hashlib.sha256(spath.read_bytes()).hexdigest(), **binding}
        else:
            result["split"] = {"note": "split.csv was made from another manifest.csv; re-run split_grouped.py"}
    result["verdict"] = binding_verdict(found["pairs"], binding)
    return result


def write_result(result: dict[str, Any], slug: str, root: str | Path | None = None) -> Path:
    out = checks_dir(slug, root) / OUTPUT_NAME
    out.parent.mkdir(parents=True, exist_ok=True)
    data = {**result, "checkedAt": datetime.now(tz=timezone.utc).isoformat(timespec="seconds")}
    tmp = out.with_name(out.name + ".tmp")
    with tmp.open("w", encoding="utf-8", newline="\n") as f:
        f.write(json.dumps(data, indent=2) + "\n")
    tmp.replace(out)
    return out


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Crop- and scale-robust same-frame check (checks/same-frame.json)")
    ap.add_argument("--slug", required=True)
    ap.add_argument("--data-root", default=None, help="default: IMAGING_DATA_ROOT or C:\\SoftWellnessData")
    ap.add_argument("--candidates-per-image", type=int, default=None)
    ap.add_argument("--min-correlation", type=float, default=None)
    ap.add_argument("--rows", choices=ROWS_MODES, default=None, help="all manifest rows (default) or main: leave out split.externalSources rows")
    args = ap.parse_args(argv)
    imaging_data_root(args.data_root)
    from split_grouped import split_settings  # noqa: PLC0415

    settings = settings_for(args.slug, {"candidatesPerImage": args.candidates_per_image, "minCorrelation": args.min_correlation, "rows": args.rows})
    split_cfg = split_settings(args.slug)
    result = check_slug(args.slug, settings, split_cfg["merge_groups"], root=args.data_root, progress=True, external_sources=split_cfg["external_sources"])
    out = write_result(result, args.slug, args.data_root)
    print(f"\n{args.slug}: {result['candidatePairs']:,} candidate pairs, {result['scoredPairs']['crossGroup']:,} cross-group pairs scored")
    if result["rows"] == "main":
        print(f"rows 'main': {result['images']:,} of {result['manifestImages']:,} manifest rows checked; left out {result['imagesLeftOut']:,} rows of {result['sourcesLeftOut']}")
    print(f"keypoints per image {result['keypointsPerImage']}; images with fewer than minInliers keypoints {result['imagesBelowMinInliers']} {result['imagesBelowMinInliersExamples'][:5]}")
    print(f"cross-group r: median {result['crossGroupR']['p50']}, p99 {result['crossGroupR']['p99']}, max {result['crossGroupR']['max']}; within-group max r {result['withinGroupMaxR']}")
    for p in result["pairs"]:
        print(f"  same frame: {p['a']} ({p['groupA']}) ~ {p['b']} ({p['groupB']}): r {p['r']}, {p['inliers']} inliers, scale {p['scale']}, overlap {p['overlap']}, vote rank {p['voteRank']}")
    print(f"components: {result['components']}; not in split.mergeGroups: {result['componentsNotInConfig']}")
    if result["split"]:
        print(f"split.csv: {json.dumps({k: v for k, v in result['split'].items() if not k.endswith('Examples')})}")
    print(f"verdict: {result['verdict']}; wrote {out}")
    if result["verdict"] == "ok" or (result["verdict"] == "no-split" and not result["componentsNotInConfig"]):
        return 0
    return 1


if __name__ == "__main__":
    sys.exit(main())

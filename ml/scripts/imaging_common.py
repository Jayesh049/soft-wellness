"""Shared imaging helpers: feature extraction (Pillow + numpy only, no scikit-image),
and the data root and split.csv reader of the rebuilt datasets.

Two data layouts exist side by side:

  folders  data/imaging/<slug>/{positive,negative}/ (training) and
           data/imaging-test/<slug>/{positive,negative}/ (hold-out), inside the
           repository. Every model served today was trained and evaluated this way.

  split    the rebuilt datasets of Phase 4b, outside the repository and outside
           OneDrive, under the data root (IMAGING_DATA_ROOT, default
           C:\\SoftWellnessData on Windows, ~/SoftWellnessData elsewhere):

             <root>/imaging/<slug>/images/<relative path>   processed images
             <root>/imaging/<slug>/manifest.csv             imaging_process.MANIFEST_COLUMNS
             <root>/imaging/<slug>/split.csv                path, group, label, split, cluster
             <root>/imaging/<slug>/split-report.json        written by split_grouped.py
             <root>/imaging/<slug>/source.json              written by the ingest script
             <root>/imaging/<slug>/checks/                  duplicate and shortcut verdicts
             <root>/_tmp/                                   temporary downloads, deleted after use

           "path" in manifest.csv and split.csv is relative to <root>/imaging/<slug>,
           for example "images/ISIC_0024306.jpg". In predictions.csv and in every
           manifest hash, a split-layout image is named relative to the data root:
           "imaging/<slug>/images/ISIC_0024306.jpg".

Which layout a slug uses is decided by the served-model config
(imaging_disease_config.json, "dataLayout": "split" on the disease entry), never by
the mere presence of a split.csv. No slug sets it yet, so every served model keeps
evaluating exactly as before; Phase 4c sets it when a rebuilt model is promoted. A
command line --layout split reads a slug's split.csv explicitly, and then writes its
verdicts under <root>/imaging/<slug>/checks/ unless the slug is configured "split".
"""
from __future__ import annotations

import csv
import io
import json
import os
import re
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import numpy as np
from imaging_metrics import IMAGE_EXTS  # one extension set for training, hold-out and checks
from PIL import Image

REPO = Path(__file__).resolve().parents[2]
CONFIG_PATH = Path(__file__).resolve().parent / "imaging_disease_config.json"


def load_config() -> dict[str, Any]:
    return json.loads(CONFIG_PATH.read_text(encoding="utf-8"))


def disease_dir(slug: str, label: str, data_root: Path | None = None) -> Path:
    cfg = load_config()
    root = data_root or (REPO / cfg.get("dataRoot", "data/imaging"))
    return root / slug / label


def list_images(folder: Path) -> list[Path]:
    if not folder.is_dir():
        return []
    out: list[Path] = []
    for p in sorted(folder.rglob("*")):
        if p.is_file() and p.suffix.lower() in IMAGE_EXTS:
            out.append(p)
    return out


def load_rgb_array(source: str | Path | bytes, size: int = 128) -> np.ndarray:
    if isinstance(source, bytes):
        img = Image.open(io.BytesIO(source)).convert("RGB")
    else:
        img = Image.open(source).convert("RGB")
    img = img.resize((size, size), Image.Resampling.BILINEAR)
    return np.asarray(img, dtype=np.float32) / 255.0


def _simple_grad_features(gray: np.ndarray) -> np.ndarray:
    """Gradient magnitude stats (HOG-like, lightweight)."""
    gx = np.zeros_like(gray)
    gy = np.zeros_like(gray)
    gx[:, 1:-1] = gray[:, 2:] - gray[:, :-2]
    gy[1:-1, :] = gray[2:, :] - gray[:-2, :]
    mag = np.sqrt(gx * gx + gy * gy)
    ang = np.arctan2(gy, gx)
    # 8 orientation bins over 4x4 grid
    h, w = gray.shape
    cell = 32
    feats: list[float] = []
    for cy in range(0, h, cell):
        for cx in range(0, w, cell):
            patch_m = mag[cy : cy + cell, cx : cx + cell]
            patch_a = ang[cy : cy + cell, cx : cx + cell]
            for b in range(8):
                lo, hi = -np.pi + b * (2 * np.pi / 8), -np.pi + (b + 1) * (2 * np.pi / 8)
                mask = (patch_a >= lo) & (patch_a < hi)
                feats.append(float(patch_m[mask].sum()))
    return np.array(feats, dtype=np.float32)


def extract_features(arr: np.ndarray) -> np.ndarray:
    gray = arr.mean(axis=2)
    hist_r, _ = np.histogram(arr[:, :, 0], bins=16, range=(0, 1), density=True)
    hist_g, _ = np.histogram(arr[:, :, 1], bins=16, range=(0, 1), density=True)
    hist_b, _ = np.histogram(arr[:, :, 2], bins=16, range=(0, 1), density=True)
    grad = _simple_grad_features(gray)
    # Downsampled pixels (8x8) for texture
    small = np.array(Image.fromarray((gray * 255).astype(np.uint8)).resize((8, 8))).flatten() / 255.0
    stats = np.array(
        [
            float(arr.mean()),
            float(arr.std()),
            float(gray.mean()),
            float(gray.std()),
            float(np.percentile(gray, 10)),
            float(np.percentile(gray, 90)),
        ],
        dtype=np.float32,
    )
    return np.concatenate([hist_r, hist_g, hist_b, grad, small, stats]).astype(np.float32)


def features_from_path(path: Path, size: int = 128) -> np.ndarray:
    return extract_features(load_rgb_array(path, size=size))


def features_from_bytes(data: bytes, size: int = 128) -> np.ndarray:
    return extract_features(load_rgb_array(data, size=size))


def build_matrix(
    slug: str,
    data_root: Path | None = None,
    size: int = 128,
    *,
    progress: bool = False,
) -> tuple[np.ndarray, np.ndarray, list[str]]:
    rows: list[np.ndarray] = []
    labels: list[int] = []
    paths: list[str] = []

    items: list[tuple[Path, int]] = []
    for label_name, y_val in (("negative", 0), ("positive", 1)):
        folder = disease_dir(slug, label_name, data_root)
        for p in list_images(folder):
            items.append((p, y_val))

    total = len(items)
    if progress and total:
        print(f"  reading {total} images one-by-one...", flush=True)

    for i, (p, y_val) in enumerate(items, start=1):
        try:
            rows.append(features_from_path(p, size=size))
            labels.append(y_val)
            paths.append(str(p))
            if progress and (i == 1 or i % max(1, total // 20) == 0 or i == total):
                print(f"    image {i}/{total} ({i * 100 // total}%)", flush=True)
        except Exception:
            continue

    if not rows:
        return np.empty((0, 0)), np.array([]), []

    return np.vstack(rows), np.array(labels, dtype=np.int32), paths


# ── data root and split layout (Phase 4b) ──────────────────────────────

DATA_ROOT_ENV = "IMAGING_DATA_ROOT"
DEFAULT_DATA_ROOT = Path(r"C:\SoftWellnessData") if os.name == "nt" else Path.home() / "SoftWellnessData"
DATASETS_DIR = REPO / "ml" / "datasets"
TRACKED_TEST_ROOT = REPO / "data" / "imaging-test"
LAYOUTS = ("folders", "split")
SPLIT_COLUMNS = ("path", "group", "label", "split", "cluster")
SPLIT_PARTS = ("train", "holdout", "external")
# Lower-case slugs; a leading "_" marks a scratch slug that discovery skips.
SLUG_RE = re.compile(r"^[a-z0-9_][a-z0-9_-]*$")
_SYNCED_ENV = ("OneDrive", "OneDriveCommercial", "OneDriveConsumer")


class DataRootError(RuntimeError):
    """The data root is unusable (inside the repository or a synced folder) or a split file is invalid."""


def check_slug(slug: str) -> str:
    if not isinstance(slug, str) or not SLUG_RE.match(slug):
        raise DataRootError(f"invalid slug {slug!r}: lower-case letters, digits, '-' and '_' only")
    return slug


def _is_within(path: Path, parent: Path) -> bool:
    try:
        path.relative_to(parent)
    except ValueError:
        return False
    return True


def imaging_data_root(value: str | Path | None = None) -> Path:
    """The data root: `value`, else $IMAGING_DATA_ROOT, else DEFAULT_DATA_ROOT.

    Refuses a folder inside the repository or inside OneDrive: dataset images never
    go where git or a sync client would pick them up.
    """
    raw = value or os.environ.get(DATA_ROOT_ENV) or DEFAULT_DATA_ROOT
    root = Path(raw).expanduser().resolve()
    repo = REPO.resolve()
    if _is_within(root, repo) or _is_within(repo, root):
        raise DataRootError(f"data root {root} overlaps the repository {repo}; use a folder outside it")
    synced = [Path(os.environ[k]).resolve() for k in _SYNCED_ENV if os.environ.get(k)]
    if any(_is_within(root, s) for s in synced) or any(part.lower().startswith("onedrive") for part in root.parts):
        raise DataRootError(f"data root {root} is inside a OneDrive folder; use a local folder such as C:\\SoftWellnessData")
    return root


def ensure_data_root(value: str | Path | None = None) -> Path:
    """Create <root>, <root>/imaging and <root>/_tmp; return the root."""
    root = imaging_data_root(value)
    (root / "imaging").mkdir(parents=True, exist_ok=True)
    (root / "_tmp").mkdir(parents=True, exist_ok=True)
    return root


def slug_data_dir(slug: str, root: str | Path | None = None) -> Path:
    return imaging_data_root(root) / "imaging" / check_slug(slug)


def images_dir(slug: str, root: str | Path | None = None) -> Path:
    return slug_data_dir(slug, root) / "images"


def manifest_csv_path(slug: str, root: str | Path | None = None) -> Path:
    return slug_data_dir(slug, root) / "manifest.csv"


def split_csv_path(slug: str, root: str | Path | None = None) -> Path:
    return slug_data_dir(slug, root) / "split.csv"


def split_report_path(slug: str, root: str | Path | None = None) -> Path:
    return slug_data_dir(slug, root) / "split-report.json"


def source_json_path(slug: str, root: str | Path | None = None) -> Path:
    return slug_data_dir(slug, root) / "source.json"


def checks_dir(slug: str, root: str | Path | None = None) -> Path:
    return slug_data_dir(slug, root) / "checks"


def tmp_root(root: str | Path | None = None) -> Path:
    return imaging_data_root(root) / "_tmp"


def data_relative(slug: str, path: str) -> str:
    """A split-layout image named relative to the data root (predictions.csv, manifest hashes)."""
    return f"imaging/{check_slug(slug)}/{path}"


def dataset_config_path(slug: str) -> Path:
    return DATASETS_DIR / f"{check_slug(slug)}.json"


def load_dataset_config(slug: str) -> dict | None:
    """ml/datasets/<slug>.json, or None when the slug has none."""
    path = dataset_config_path(slug)
    if not path.exists():
        return None
    return json.loads(path.read_text(encoding="utf-8"))


def configured_layout(slug: str, config: dict | None = None) -> str:
    """The layout the served-model config gives this slug: "split" only when it says so."""
    cfg = config if config is not None else load_config()
    entry = next((d for d in cfg.get("diseases", []) if isinstance(d, dict) and d.get("slug") == slug), None)
    value = (entry or {}).get("dataLayout", "folders")
    if value not in LAYOUTS:
        raise DataRootError(f"{slug}: dataLayout must be one of {LAYOUTS}, got {value!r}")
    return value


def resolve_layout(slug: str, override: str | None = None) -> str:
    """--layout folders|split wins; "auto" or None defers to configured_layout()."""
    if override in LAYOUTS:
        return override
    if override not in (None, "", "auto"):
        raise DataRootError(f"--layout must be auto, folders or split, got {override!r}")
    return configured_layout(slug)


def split_slugs(root: str | Path | None = None) -> list[str]:
    """Slugs with a split.csv under the data root (scratch slugs starting with "_" are skipped)."""
    base = imaging_data_root(root) / "imaging"
    if not base.is_dir():
        return []
    return sorted(
        d.name
        for d in base.iterdir()
        if d.is_dir() and SLUG_RE.match(d.name) and not d.name.startswith("_") and (d / "split.csv").exists()
    )


@dataclass(frozen=True)
class SplitRow:
    path: str  # relative to <root>/imaging/<slug>, "/" separators
    group: str  # the dataset's own group key (patient, subject, lesion, case)
    label: int  # 1 positive, 0 negative
    split: str  # train, holdout or external
    cluster: str  # the group after exact and near-duplicate merging (split_grouped.py)


def _check_rel_path(path: str, where: str) -> None:
    if not path or path.startswith(("/", "\\")) or "\\" in path or re.match(r"^[A-Za-z]:", path):
        raise DataRootError(f"{where}: path must be relative with '/' separators, got {path!r}")
    if any(part in ("", ".", "..") for part in path.split("/")):
        raise DataRootError(f"{where}: path must not contain empty, '.' or '..' parts: {path!r}")


def read_split(slug: str, root: str | Path | None = None) -> list[SplitRow]:
    """Every row of <root>/imaging/<slug>/split.csv, validated.

    Refuses (DataRootError) a file with another header, a label other than 0/1, an
    unknown split, a repeated path, or a group or cluster that appears on two sides:
    a hand-edited split.csv cannot put one patient in training and in the hold-out.
    """
    path = split_csv_path(slug, root)
    if not path.exists():
        raise DataRootError(f"{slug}: no split.csv at {path}; run ml/scripts/split_grouped.py --slug {slug}")
    rows: list[SplitRow] = []
    with path.open("r", encoding="utf-8", newline="") as f:
        reader = csv.reader(f)
        header = tuple(next(reader, ()))
        if header not in (SPLIT_COLUMNS, SPLIT_COLUMNS[:4]):
            raise DataRootError(f"{path}: header must be {','.join(SPLIT_COLUMNS)}, got {','.join(header)}")
        for i, rec in enumerate(reader, start=2):
            if not rec:
                continue
            if len(rec) != len(header):
                raise DataRootError(f"{path}:{i}: expected {len(header)} columns, got {len(rec)}")
            rel, group, label, part = rec[:4]
            cluster = rec[4] if len(rec) > 4 else group
            _check_rel_path(rel, f"{path}:{i}")
            if label not in ("0", "1"):
                raise DataRootError(f"{path}:{i}: label must be 0 or 1, got {label!r}")
            if part not in SPLIT_PARTS:
                raise DataRootError(f"{path}:{i}: split must be one of {SPLIT_PARTS}, got {part!r}")
            if not group or not cluster:
                raise DataRootError(f"{path}:{i}: group and cluster must not be empty")
            rows.append(SplitRow(rel, group, int(label), part, cluster))
    seen: set[str] = set()
    side_of: dict[tuple[str, str], str] = {}
    for r in rows:
        if r.path in seen:
            raise DataRootError(f"{path}: {r.path} is listed twice")
        seen.add(r.path)
        for kind, key in (("group", r.group), ("cluster", r.cluster)):
            other = side_of.setdefault((kind, key), r.split)
            if other != r.split:
                raise DataRootError(f"{path}: {kind} {key!r} is in both {other} and {r.split}; the split straddles it")
    return rows


def split_labelled(slug: str, part: str, root: str | Path | None = None) -> list[tuple[Path, str, int]]:
    """(absolute path, path relative to the data root, label) of one split part, sorted.

    Same shape as imaging_metrics.list_labelled(), so the evaluation, the duplicate
    check and the trainer's manifest treat both layouts alike.
    """
    if part not in SPLIT_PARTS:
        raise DataRootError(f"part must be one of {SPLIT_PARTS}, got {part!r}")
    base = slug_data_dir(slug, root)
    out = [(base / r.path, data_relative(slug, r.path), r.label) for r in read_split(slug, root) if r.split == part]
    return sorted(out, key=lambda e: e[1])


def split_clusters(slug: str, part: str, root: str | Path | None = None) -> dict[str, str]:
    """Path relative to the data root -> cluster, for one split part (the trainer's grouped validation)."""
    return {data_relative(slug, r.path): r.cluster for r in read_split(slug, root) if r.split == part}

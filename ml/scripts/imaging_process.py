#!/usr/bin/env python3
"""Load, normalise, resize, save and fingerprint the images of a rebuilt dataset.

Every image of a slug goes through one function, process_pixels(), with one
ProcessingSpec read from ml/datasets/<slug>.json. The label is not an argument of
any processing function, so positives and negatives cannot be processed
differently; the label only reaches the manifest row.

Steps, in order (PROCESSING_VERSION 1):

 1. Load.  PIL for PNG, JPEG, TIFF, BMP (EXIF orientation applied); pydicom for
    DICOM (modality LUT applied, MONOCHROME1 turned into MONOCHROME2); nibabel for
    NIfTI and Analyze volumes (load_volume, then volume_slice per slice). Alpha is
    composited onto black. A bilevel image, or any image with two pixel values or
    fewer, is a segmentation mask and raises MaskImage.
 2. Channels.  "L": colour input becomes ITU-R 601-2 luma (0.299 R + 0.587 G +
    0.114 B, the formula of PIL convert("L")). "RGB": greyscale input is copied into
    three channels.
 3. Resize.  The longest side becomes exactly LONGEST_SIDE (384) pixels, the other
    side scales with it (rounded half up); Lanczos, computed in float32 so nothing is
    rounded to 8 bits before the filter. Smaller images are enlarged the same way;
    extra.upscaled records it.
 4. Intensity window to 8 bits.  8-bit input keeps its values (window 0..255).
    Deeper input (16-bit PNG, DICOM, float volumes) goes through the slug's window,
    the same rule for every image of both classes:
      {"mode": "percentile", "low": 0.5, "high": 99.5}  (DEFAULT_WINDOW) per image,
          from the source pixel values before resizing;
      {"mode": "fixed", "low": L, "high": H}  the same numbers for every image;
      {"mode": "dicom"}  each file's own WindowCenter/WindowWidth (first values).
    A volume is windowed once for all its slices: volume_window() computes the
    percentiles over its non-zero voxels and the result is passed as `window`.
    Values map linearly, low -> 0 and high -> 255, clipped, rounded to nearest.
 5. Save.  channels "L" -> PNG (compress level 9, no metadata); channels "RGB" ->
    JPEG quality 95, 4:2:0 chroma subsampling, baseline, no EXIF or ICC profile.
    Single-channel medical images (X-ray, MRI, ultrasound) are therefore lossless, so
    no JPEG artefact can differ by class.
 6. Fingerprint.  SHA-256 of the saved bytes, and a 64-bit DCT perceptual hash of
    the saved image (decoded again) for its 8 dihedral orientations: the identity,
    rotations by 90, 180 and 270 degrees, and the same four of the left-right mirror
    image. pHash: greyscale, area-averaged to 32x32 (so small rescales barely move
    it), 2-D DCT-II (orthonormal), the top-left 8x8 block, one bit per coefficient
    above the block's median, row-major, most significant bit first.

The manifest (MANIFEST_COLUMNS) has one row per saved image: path (relative to
<root>/imaging/<slug>, under images/), source_member (where it came from inside
the source), group, label (1 positive, 0 negative), sha256, phash (16 hex digits,
identity orientation), width, height, mode (of the saved image), bytes, and extra
(compact JSON: source geometry, window, upscaled, phash8, and the ingest script's
own fields such as "source", the dataset source id).
"""
from __future__ import annotations

import csv
import gzip
import hashlib
import io
import json
import platform
import sys
from collections import Counter
from collections.abc import Iterator
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import numpy as np
from PIL import Image, ImageOps

sys.path.insert(0, str(Path(__file__).resolve().parent))
from fetch_remote import ensure_free  # noqa: E402
from imaging_common import (  # noqa: E402
    dataset_config_path,
    load_dataset_config,
    slug_data_dir,
)

PROCESSING_VERSION = 1
LONGEST_SIDE = 384
JPEG_QUALITY = 95
JPEG_SUBSAMPLING = "4:2:0"
PNG_COMPRESS_LEVEL = 9
DEFAULT_WINDOW: dict[str, Any] = {"mode": "percentile", "low": 0.5, "high": 99.5}
WINDOW_MODES = ("percentile", "fixed", "dicom")
PHASH_GRID = 32
PHASH_BLOCK = 8
DIHEDRAL = ("identity", "rot90", "rot180", "rot270", "mirror", "mirror_rot90", "mirror_rot180", "mirror_rot270")
MANIFEST_COLUMNS = ("path", "source_member", "group", "label", "sha256", "phash", "width", "height", "mode", "bytes", "extra")
FORMAT_FOR_CHANNELS = {"L": "PNG", "RGB": "JPEG"}
EXTENSIONS = {"PNG": ".png", "JPEG": ".jpg"}
# extra keys written by process_pixels; an ingest script may not overwrite them.
PROCESSING_EXTRA_KEYS = frozenset(
    {"source_width", "source_height", "source_mode", "source_bits", "window", "window_rule", "upscaled", "phash8"}
)


class MaskImage(ValueError):
    """A segmentation mask (bilevel, or two pixel values or fewer), not a photograph or scan."""


class UnsupportedImage(ValueError):
    """The file cannot be turned into an image by these rules."""


# ── loading ────────────────────────────────────────────────────────────


@dataclass
class SourcePixels:
    """Pixels as loaded, before any processing: float32, HxW (grey) or HxWx3 (colour)."""

    array: np.ndarray
    mode: str  # PIL mode of the source, or "DICOM:<photometric>", or "volume:<dtype>"
    bits: int  # 8 for 8-bit sources, 16 for 16-bit, 32 for int32/float
    info: dict[str, Any] = field(default_factory=dict)  # technical tags (DICOM view, bits stored)
    window_hint: tuple[float, float] | None = None  # DICOM WindowCenter/WindowWidth as (low, high)

    @property
    def width(self) -> int:
        return int(self.array.shape[1])

    @property
    def height(self) -> int:
        return int(self.array.shape[0])


def _composite_on_black(rgba: np.ndarray) -> np.ndarray:
    alpha = rgba[..., -1:] / 255.0
    return rgba[..., :-1] * alpha


def load_pil(source: bytes | str | Path) -> SourcePixels:
    """A PIL-readable file as SourcePixels (EXIF orientation applied)."""
    try:
        opened = Image.open(io.BytesIO(source) if isinstance(source, (bytes, bytearray)) else source)
        opened.load()
    except Exception as exc:  # noqa: BLE001 - reported as unsupported
        raise UnsupportedImage(f"cannot open image: {type(exc).__name__}: {exc}") from exc
    with opened:
        im = ImageOps.exif_transpose(opened) or opened
        mode = im.mode
        if mode == "1":
            raise MaskImage("bilevel (mode 1) image")
        if mode.startswith("I;16"):
            arr, bits = np.asarray(im, dtype=np.uint16).astype(np.float32), 16
        elif mode == "I":
            raw = np.asarray(im, dtype=np.int64)
            bits = 16 if raw.min() >= 0 and raw.max() <= 0xFFFF else 32
            arr = raw.astype(np.float32)
        elif mode == "F":
            arr, bits = np.asarray(im, dtype=np.float32), 32
        elif mode == "L":
            arr, bits = np.asarray(im, dtype=np.float32), 8
        elif mode == "LA":
            la = np.asarray(im, dtype=np.float32)
            arr, bits = la[..., 0] * (la[..., 1] / 255.0), 8
        elif mode == "RGB":
            arr, bits = np.asarray(im, dtype=np.float32), 8
        elif mode in ("RGBA", "RGBa", "PA", "P"):
            rgba = np.asarray(im.convert("RGBA"), dtype=np.float32)
            arr, bits = _composite_on_black(rgba), 8
        elif mode in ("CMYK", "YCbCr", "LAB", "HSV"):
            arr, bits = np.asarray(im.convert("RGB"), dtype=np.float32), 8
        else:
            raise UnsupportedImage(f"unsupported PIL mode {mode}")
    return SourcePixels(np.ascontiguousarray(arr), mode, bits)


def _dicom_window(ds: Any) -> tuple[float, float] | None:
    center, width = getattr(ds, "WindowCenter", None), getattr(ds, "WindowWidth", None)
    if center is None or width is None:
        return None
    c = float(center[0] if hasattr(center, "__len__") and not isinstance(center, str) else center)
    w = float(width[0] if hasattr(width, "__len__") and not isinstance(width, str) else width)
    return (c - w / 2.0, c + w / 2.0) if w > 0 else None


def load_dicom(source: bytes | str | Path) -> SourcePixels:
    """A DICOM file as SourcePixels: modality LUT applied, MONOCHROME1 inverted to MONOCHROME2.

    info keeps only technical tags (no patient data): Modality, PhotometricInterpretation,
    BitsStored, ViewPosition, Rows, Columns, PixelSpacing.
    """
    import pydicom  # noqa: PLC0415
    from pydicom.pixels import apply_modality_lut, convert_color_space  # noqa: PLC0415

    try:
        ds = pydicom.dcmread(io.BytesIO(source) if isinstance(source, (bytes, bytearray)) else source)
        raw = ds.pixel_array
    except Exception as exc:  # noqa: BLE001
        raise UnsupportedImage(f"cannot decode DICOM: {type(exc).__name__}: {exc}") from exc
    photometric = str(getattr(ds, "PhotometricInterpretation", "MONOCHROME2"))
    if int(getattr(ds, "NumberOfFrames", 1) or 1) > 1:
        raise UnsupportedImage(f"multi-frame DICOM ({ds.NumberOfFrames} frames) is not supported here")
    colour = int(getattr(ds, "SamplesPerPixel", 1) or 1) == 3
    if colour and photometric != "RGB":
        raw = convert_color_space(raw, photometric, "RGB")
        photometric = "RGB"
    if raw.ndim != (3 if colour else 2):
        raise UnsupportedImage(f"unexpected DICOM pixel array shape {raw.shape}")
    arr = np.asarray(raw if colour else apply_modality_lut(raw, ds), dtype=np.float32)
    hint = None if colour else _dicom_window(ds)
    bits = int(getattr(ds, "BitsStored", 8 * raw.dtype.itemsize))
    if photometric == "MONOCHROME1":
        # 8-bit data flips around 255; deeper data around its own range, which the
        # percentile window does not depend on (a fixed window would, so use dicom or percentile).
        lo, hi = (0.0, 255.0) if bits <= 8 else (float(arr.min()), float(arr.max()))
        arr = (lo + hi) - arr
        if hint:
            hint = ((lo + hi) - hint[1], (lo + hi) - hint[0])
    info = {
        k: (str(getattr(ds, k)) if not isinstance(getattr(ds, k), (int, float)) else getattr(ds, k))
        for k in ("Modality", "PhotometricInterpretation", "BitsStored", "ViewPosition", "Rows", "Columns", "PixelSpacing")
        if hasattr(ds, k)
    }
    return SourcePixels(np.ascontiguousarray(arr), f"DICOM:{photometric}", 8 if bits <= 8 else bits, info, hint)


def load_pixels(source: bytes | str | Path, *, name: str | None = None) -> SourcePixels:
    """DICOM when the file says so (the 'DICM' preamble or a .dcm name), otherwise PIL."""
    if isinstance(source, (bytes, bytearray)):
        head = bytes(source[:132])
    else:
        with Path(source).open("rb") as f:
            head = f.read(132)
    label = (name or (str(source) if not isinstance(source, (bytes, bytearray)) else "")).lower()
    if head[128:132] == b"DICM" or label.endswith(".dcm"):
        return load_dicom(source)
    return load_pil(source)


@dataclass
class Volume:
    data: np.ndarray  # float32, 3-D
    zooms: tuple[float, ...]
    source_dtype: str
    canonical: bool


def load_volume(source: str | Path | bytes, *, canonical: bool = True) -> Volume:
    """A NIfTI (.nii, .nii.gz) or Analyze (.hdr/.img pair, give the .hdr or .img path) volume.

    canonical=True reorients to the closest RAS+ orientation (nibabel
    as_closest_canonical), so axis 2 runs inferior to superior and volume_slice(...,
    axis=2) gives axial slices for every file alike. Scaling (scl_slope) is applied.
    Bytes are accepted for single-file NIfTI only (gzip detected).
    """
    import nibabel as nib  # noqa: PLC0415

    if isinstance(source, (bytes, bytearray)):
        raw = gzip.decompress(source) if source[:2] == b"\x1f\x8b" else bytes(source)
        img = nib.Nifti1Image.from_bytes(raw)
    else:
        img = nib.load(str(source))
    if canonical:
        img = nib.as_closest_canonical(img)
    data = np.asarray(img.get_fdata(dtype=np.float32))
    while data.ndim > 3 and data.shape[-1] == 1:
        data = data[..., 0]
    if data.ndim != 3:
        raise UnsupportedImage(f"expected a 3-D volume, got shape {data.shape}")
    return Volume(data, tuple(float(z) for z in img.header.get_zooms()[:3]), str(img.get_data_dtype()), canonical)


def volume_window(volume: Volume, window: dict[str, Any] | None = None) -> tuple[float, float]:
    """One (low, high) for every slice of a volume: percentiles over its non-zero voxels, or fixed."""
    w = dict(window or DEFAULT_WINDOW)
    if w.get("mode") == "fixed":
        return float(w["low"]), float(w["high"])
    if w.get("mode") != "percentile":
        raise ValueError(f"volume window must be percentile or fixed, got {w.get('mode')!r}")
    vals = volume.data[volume.data != 0]
    if vals.size == 0:
        raise UnsupportedImage("empty volume")
    lo, hi = np.percentile(vals, [float(w["low"]), float(w["high"])])
    return float(lo), float(hi)


def slice_positions(n: int, band: tuple[float, float] = (0.2, 0.8), step: int = 1) -> list[int]:
    """Slice indices whose relative position i / (n - 1) lies in `band`, every `step`-th one."""
    if n < 2:
        return list(range(n))
    picked = [i for i in range(n) if band[0] <= i / (n - 1) <= band[1]]
    return picked[::step]


def volume_slice(volume: Volume, index: int, axis: int = 2) -> SourcePixels:
    """One 2-D slice, rotated 90 degrees so that, for a canonical volume, anterior is up."""
    sl = np.rot90(np.take(volume.data, index, axis=axis))
    return SourcePixels(
        np.ascontiguousarray(sl, dtype=np.float32),
        f"volume:{volume.source_dtype}",
        8 if volume.source_dtype in ("uint8", "int8") else 32,
        {"slice_index": int(index), "slice_axis": int(axis), "slice_count": int(volume.data.shape[axis])},
    )


# ── processing ─────────────────────────────────────────────────────────


@dataclass(frozen=True)
class ProcessingSpec:
    channels: str = "L"  # "L" -> PNG, "RGB" -> JPEG
    longest_side: int = LONGEST_SIDE
    jpeg_quality: int = JPEG_QUALITY
    window: dict[str, Any] = field(default_factory=lambda: dict(DEFAULT_WINDOW))

    def __post_init__(self) -> None:
        if self.channels not in FORMAT_FOR_CHANNELS:
            raise ValueError(f"channels must be L or RGB, got {self.channels!r}")
        if self.window.get("mode") not in WINDOW_MODES:
            raise ValueError(f"window mode must be one of {WINDOW_MODES}, got {self.window.get('mode')!r}")
        if self.window["mode"] == "percentile" and not 0 <= float(self.window["low"]) < float(self.window["high"]) <= 100:
            raise ValueError("percentile window needs 0 <= low < high <= 100")
        if self.window["mode"] == "fixed" and not float(self.window["low"]) < float(self.window["high"]):
            raise ValueError("fixed window needs low < high")

    @property
    def format(self) -> str:
        return FORMAT_FOR_CHANNELS[self.channels]

    @property
    def extension(self) -> str:
        return EXTENSIONS[self.format]

    @classmethod
    def from_config(cls, processing: dict[str, Any]) -> ProcessingSpec:
        """The "processing" object of ml/datasets/<slug>.json. Enforces 384 px, Lanczos, PNG for L and JPEG q95 for RGB."""
        channels = processing.get("channels", "L")
        fmt = processing.get("format", FORMAT_FOR_CHANNELS.get(channels))
        if FORMAT_FOR_CHANNELS.get(channels) != fmt:
            raise ValueError(f"channels {channels} must be saved as {FORMAT_FOR_CHANNELS.get(channels)}, config says {fmt}")
        if int(processing.get("longestSide", LONGEST_SIDE)) != LONGEST_SIDE:
            raise ValueError(f"longestSide must be {LONGEST_SIDE}")
        if str(processing.get("resample", "lanczos")).lower() != "lanczos":
            raise ValueError("resample must be lanczos")
        if int(processing.get("jpegQuality", JPEG_QUALITY)) != JPEG_QUALITY:
            raise ValueError(f"jpegQuality must be {JPEG_QUALITY}")
        return cls(channels=channels, window=dict(processing.get("window") or DEFAULT_WINDOW))

    def describe(self) -> dict[str, Any]:
        return {
            "processingVersion": PROCESSING_VERSION,
            "longestSide": self.longest_side,
            "resample": "lanczos (float32)",
            "channels": self.channels,
            "format": self.format,
            "jpegQuality": self.jpeg_quality if self.format == "JPEG" else None,
            "jpegSubsampling": JPEG_SUBSAMPLING if self.format == "JPEG" else None,
            "pngCompressLevel": PNG_COMPRESS_LEVEL if self.format == "PNG" else None,
            "window": dict(self.window),
            "eightBitInput": "kept as is (window 0..255)",
            "phash": f"DCT {PHASH_BLOCK}x{PHASH_BLOCK} of {PHASH_GRID}x{PHASH_GRID} area-averaged grey, 8 dihedral orientations",
        }


def spec_for_slug(slug: str) -> ProcessingSpec:
    cfg = load_dataset_config(slug)
    if not cfg:
        raise FileNotFoundError(f"{dataset_config_path(slug)} is missing")
    return ProcessingSpec.from_config(cfg.get("processing") or {})


def looks_like_mask(arr: np.ndarray) -> bool:
    """True when the image holds two distinct pixel values or fewer."""
    flat = arr.reshape(-1, arr.shape[-1]) if arr.ndim == 3 else arr.reshape(-1, 1)
    differs = np.any(flat != flat[0], axis=1)
    if not differs.any():
        return True
    second = flat[int(np.argmax(differs))]
    return not (differs & np.any(flat != second, axis=1)).any()


def target_size(width: int, height: int, longest: int = LONGEST_SIDE) -> tuple[int, int]:
    scale = longest / max(width, height)
    return max(1, int(width * scale + 0.5)), max(1, int(height * scale + 0.5))


def _resize_float(arr: np.ndarray, size: tuple[int, int]) -> np.ndarray:
    if (arr.shape[1], arr.shape[0]) == size:
        return arr.astype(np.float32, copy=True)
    if arr.ndim == 2:
        return np.asarray(Image.fromarray(arr.astype(np.float32)).resize(size, Image.Resampling.LANCZOS), dtype=np.float32)
    return np.stack([_resize_float(arr[..., c], size) for c in range(arr.shape[-1])], axis=-1)


def _window_of(src: SourcePixels, spec: ProcessingSpec, window: tuple[float, float] | None) -> tuple[float, float, str]:
    if src.mode.startswith("volume:") and window is None:
        raise ValueError("a volume slice needs the volume's own window: pass window=volume_window(volume, spec.window)")
    if src.bits <= 8 and window is None:
        return 0.0, 255.0, "8-bit input kept (0..255)"
    if window is not None:
        return float(window[0]), float(window[1]), "given (volume window)"
    mode = spec.window["mode"]
    if mode == "fixed":
        return float(spec.window["low"]), float(spec.window["high"]), "fixed"
    if mode == "dicom":
        if not src.window_hint:
            raise UnsupportedImage("window mode dicom, but the file has no WindowCenter/WindowWidth")
        return float(src.window_hint[0]), float(src.window_hint[1]), "dicom WindowCenter/WindowWidth"
    lo, hi = np.percentile(src.array, [float(spec.window["low"]), float(spec.window["high"])])
    return float(lo), float(hi), f"percentile {spec.window['low']}-{spec.window['high']} per image"


def _phash_bits(grid: np.ndarray) -> int:
    from scipy.fft import dctn  # noqa: PLC0415

    block = dctn(grid.astype(np.float64), type=2, norm="ortho")[:PHASH_BLOCK, :PHASH_BLOCK]
    bits = (block > np.median(block)).flatten()
    return int("".join("1" if b else "0" for b in bits), 2)


def _dihedral(grid: np.ndarray) -> list[np.ndarray]:
    mirror = np.fliplr(grid)
    return [np.rot90(grid, k) for k in range(4)] + [np.rot90(mirror, k) for k in range(4)]


def phash_variants(img: Image.Image) -> list[int]:
    """64-bit pHash of `img` in its 8 dihedral orientations (DIHEDRAL order)."""
    grey = np.asarray(img.convert("L"), dtype=np.float32)
    grid = np.asarray(Image.fromarray(grey).resize((PHASH_GRID, PHASH_GRID), Image.Resampling.BOX), dtype=np.float32)
    return [_phash_bits(g) for g in _dihedral(grid)]


def phash_hex(value: int) -> str:
    return f"{value:016x}"


def hamming(a: int, b: int) -> int:
    return (int(a) ^ int(b)).bit_count()


def near_pairs(
    queries: np.ndarray,
    corpus: np.ndarray,
    max_distance: int,
    *,
    block_elems: int = 4_000_000,
) -> Iterator[tuple[int, int, int]]:
    """(query index, corpus index, distance) for every pair within `max_distance` bits.

    `queries` holds one uint64 hash per query image (its identity orientation);
    `corpus` is (N, V) uint64, every orientation of each corpus image. The distance
    is the smallest over the corpus image's orientations. Blocked so memory stays
    near block_elems * 8 bytes.
    """
    q = np.asarray(queries, dtype=np.uint64)
    c = np.asarray(corpus, dtype=np.uint64)
    if c.ndim == 1:
        c = c[:, None]
    if len(q) == 0 or len(c) == 0:
        return
    step = max(1, block_elems // max(1, c.size))
    for start in range(0, len(q), step):
        block = q[start : start + step]
        dist = np.bitwise_count(block[:, None, None] ^ c[None, :, :]).min(axis=2)
        for a, j in zip(*np.nonzero(dist <= max_distance)):
            yield start + int(a), int(j), int(dist[a, j])


@dataclass
class Processed:
    data: bytes
    width: int
    height: int
    mode: str
    sha256: str
    phash8: list[int]
    extra: dict[str, Any]

    @property
    def phash(self) -> int:
        return self.phash8[0]


def encode(arr8: np.ndarray, spec: ProcessingSpec) -> bytes:
    buf = io.BytesIO()
    img = Image.fromarray(arr8)
    if spec.format == "PNG":
        img.save(buf, format="PNG", compress_level=PNG_COMPRESS_LEVEL, optimize=False)
    else:
        img.save(buf, format="JPEG", quality=spec.jpeg_quality, subsampling=JPEG_SUBSAMPLING, optimize=False, progressive=False)
    return buf.getvalue()


def process_pixels(src: SourcePixels, spec: ProcessingSpec, *, window: tuple[float, float] | None = None) -> Processed:
    """Steps 2 to 6 of the module docstring. There is deliberately no label argument."""
    arr = src.array
    if looks_like_mask(arr):
        raise MaskImage("two pixel values or fewer")
    lo, hi, rule = _window_of(src, spec, window)
    if not hi > lo:
        raise UnsupportedImage(f"window {lo}..{hi} is empty (a flat image)")
    if spec.channels == "L" and arr.ndim == 3:
        arr = arr[..., 0] * 0.299 + arr[..., 1] * 0.587 + arr[..., 2] * 0.114
    elif spec.channels == "RGB" and arr.ndim == 2:
        arr = np.repeat(arr[..., None], 3, axis=2)
    size = target_size(src.width, src.height, spec.longest_side)
    resized = _resize_float(arr, size)
    arr8 = np.rint(np.clip((resized - lo) * (255.0 / (hi - lo)), 0.0, 255.0)).astype(np.uint8)
    data = encode(arr8, spec)
    with Image.open(io.BytesIO(data)) as saved:
        saved.load()
        variants = phash_variants(saved)
        mode = saved.mode
    extra = {
        "source_width": src.width,
        "source_height": src.height,
        "source_mode": src.mode,
        "source_bits": src.bits,
        "window": [round(lo, 4), round(hi, 4)],
        "window_rule": rule,
        "upscaled": max(src.width, src.height) < spec.longest_side,
        "phash8": [phash_hex(v) for v in variants],
    }
    return Processed(data, size[0], size[1], mode, hashlib.sha256(data).hexdigest(), variants, extra)


# ── manifest ───────────────────────────────────────────────────────────


def _clean_rel(rel: str, extension: str) -> str:
    rel = rel.replace("\\", "/").lstrip("/")
    if rel.startswith("images/"):
        rel = rel[len("images/") :]
    parts = rel.split("/")
    if not rel or any(p in ("", ".", "..") for p in parts) or ":" in rel:
        raise ValueError(f"bad image path {rel!r}")
    stem = rel.rsplit(".", 1)[0] if "." in parts[-1] else rel
    return f"images/{stem}{extension}"


class ManifestWriter:
    """Process images into <root>/imaging/<slug>/images/ and append manifest.csv rows.

    resume=True continues an existing manifest (skip what has() reports); without it
    an existing manifest is refused rather than overwritten. Every `guard_every`
    images the disk guard checks room for the next batch.
    """

    def __init__(
        self,
        slug: str,
        spec: ProcessingSpec,
        *,
        root: str | Path | None = None,
        resume: bool = False,
        source: str = "",
        guard_every: int = 100,
    ):
        self.slug = slug
        self.spec = spec
        self.dir = slug_data_dir(slug, root)
        self.path = self.dir / "manifest.csv"
        self.default_source = source
        self.guard_every = max(1, guard_every)
        self.dir.mkdir(parents=True, exist_ok=True)
        existing: list[dict] = []
        if self.path.exists():
            if not resume:
                raise FileExistsError(f"{self.path} exists; pass resume=True to continue it, or remove the slug folder first")
            existing = read_manifest(self.path)
        self.paths = {r["path"] for r in existing}
        # Rows already in a resumed manifest, by label, so the ingest's kept counts stay whole.
        self.resumed_rows = len(existing)
        self.existing_labels: Counter = Counter(r["label"] for r in existing)
        self.count = 0
        self.bytes_written = sum(r["bytes"] for r in existing)
        new = not self.path.exists()
        self._f = self.path.open("a", encoding="utf-8", newline="")
        self._w = csv.writer(self._f, lineterminator="\n")
        if new:
            self._w.writerow(MANIFEST_COLUMNS)
            self._f.flush()

    def rel_path(self, rel: str) -> str:
        return _clean_rel(rel, self.spec.extension)

    def has(self, rel: str) -> bool:
        return self.rel_path(rel) in self.paths

    def add(
        self,
        rel: str,
        pixels: SourcePixels,
        *,
        source_member: str,
        group: str,
        label: int,
        extra: dict[str, Any] | None = None,
        source: str | None = None,
        window: tuple[float, float] | None = None,
    ) -> dict[str, Any]:
        if label not in (0, 1):
            raise ValueError(f"label must be 0 or 1, got {label!r}")
        if not isinstance(group, str) or not group.strip():
            raise ValueError("group must be a non-empty string")
        clash = PROCESSING_EXTRA_KEYS & set(extra or {})
        if clash:
            raise ValueError(f"extra may not set processing keys {sorted(clash)}")
        path = self.rel_path(rel)
        if path in self.paths:
            raise ValueError(f"{path} is already in the manifest")
        if self.count % self.guard_every == 0:
            avg = self.bytes_written / max(1, len(self.paths)) if self.paths else 1_000_000
            ensure_free(int(avg * 2 * self.guard_every), step=f"processing the next {self.guard_every} images of {self.slug}", path=self.dir)
        processed = process_pixels(pixels, self.spec, window=window)
        dest = self.dir / path
        dest.parent.mkdir(parents=True, exist_ok=True)
        tmp = dest.with_name(dest.name + ".tmp")
        tmp.write_bytes(processed.data)
        tmp.replace(dest)
        merged = {**processed.extra, **(pixels.info or {}), **(extra or {}), "source": source or (extra or {}).get("source") or self.default_source}
        row = {
            "path": path,
            "source_member": source_member,
            "group": group.strip(),
            "label": int(label),
            "sha256": processed.sha256,
            "phash": phash_hex(processed.phash),
            "width": processed.width,
            "height": processed.height,
            "mode": processed.mode,
            "bytes": len(processed.data),
            "extra": merged,
        }
        self._w.writerow([*(row[c] for c in MANIFEST_COLUMNS[:-1]), json.dumps(merged, sort_keys=True, separators=(",", ":"))])
        self._f.flush()
        self.paths.add(path)
        self.count += 1
        self.bytes_written += len(processed.data)
        return row

    def add_file(self, rel: str, data: bytes | str | Path, *, name: str | None = None, **kwargs: Any) -> dict[str, Any]:
        """load_pixels(data) then add(); `source=` (the dataset source id) passes through to add()."""
        return self.add(rel, load_pixels(data, name=name), **kwargs)

    def close(self) -> None:
        if not self._f.closed:
            self._f.close()

    def __enter__(self) -> ManifestWriter:
        return self

    def __exit__(self, *exc: object) -> None:
        self.close()


def read_manifest(path: str | Path) -> list[dict[str, Any]]:
    """manifest.csv rows with label, width, height and bytes as int and extra as a dict."""
    rows: list[dict[str, Any]] = []
    with Path(path).open("r", encoding="utf-8", newline="") as f:
        reader = csv.reader(f)
        header = tuple(next(reader, ()))
        if header != MANIFEST_COLUMNS:
            raise ValueError(f"{path}: header must be {','.join(MANIFEST_COLUMNS)}, got {','.join(header)}")
        for i, rec in enumerate(reader, start=2):
            if not rec:
                continue
            if len(rec) != len(MANIFEST_COLUMNS):
                raise ValueError(f"{path}:{i}: expected {len(MANIFEST_COLUMNS)} columns, got {len(rec)}")
            row: dict[str, Any] = dict(zip(MANIFEST_COLUMNS, rec))
            if row["label"] not in ("0", "1"):
                raise ValueError(f"{path}:{i}: label must be 0 or 1")
            for k in ("label", "width", "height", "bytes"):
                row[k] = int(row[k])
            row["extra"] = json.loads(row["extra"]) if row["extra"] else {}
            rows.append(row)
    return rows


def file_sha256_bytes(path: str | Path) -> str:
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def library_versions() -> dict[str, str]:
    import PIL  # noqa: PLC0415

    out = {"python": platform.python_version(), "numpy": np.__version__, "pillow": PIL.__version__}
    for mod in ("scipy", "nibabel", "pydicom", "requests"):
        try:
            out[mod] = __import__(mod).__version__
        except Exception:  # noqa: BLE001 - optional
            continue
    return out


def write_source_json(slug: str, payload: dict[str, Any], *, spec: ProcessingSpec, root: str | Path | None = None) -> Path:
    """<root>/imaging/<slug>/source.json: what was fetched, how it was processed, what was kept and dropped."""
    cfg_path = dataset_config_path(slug)
    data = {
        "slug": slug,
        "writtenAt": datetime.now(tz=timezone.utc).isoformat(timespec="seconds"),
        "datasetConfig": f"ml/datasets/{slug}.json",
        "datasetConfigSha256": hashlib.sha256(cfg_path.read_bytes().replace(b"\r\n", b"\n")).hexdigest() if cfg_path.exists() else None,
        "processing": spec.describe(),
        "versions": library_versions(),
        **payload,
    }
    out = slug_data_dir(slug, root) / "source.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    tmp = out.with_name(out.name + ".tmp")
    with tmp.open("w", encoding="utf-8", newline="\n") as f:
        f.write(json.dumps(data, indent=2, sort_keys=False) + "\n")
    tmp.replace(out)
    return out

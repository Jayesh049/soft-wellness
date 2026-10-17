#!/usr/bin/env python3
"""
Imaging inference sidecar.

Serves the transfer-learned TorchScript classifiers over HTTP so the Node API
never fabricates an image result. It only serves a model that
data/imaging-test/metrics-summary.json marks as servable (measured on a
held-out set, not withdrawn, not explained by image metadata, no train/test
duplicates), and every answer carries the SHA-256 of the artifact file so the
API can check it is the evaluated one.

Routes:
  GET  /health                       liveness only (no model details)
  GET  /v1/imaging/models            which artifacts are served and why not (shared secret)
  POST /v1/imaging/<slug>/predict   {"imageBase64": "..."}  ->  probability + label + modelSha256

Anything that cannot be served answers 503 with the reason. There is no
fallback model and no stub. A model is served only when BOTH files on disk are
the exact ones the summary evaluated: model.torchscript (artifactSha256) and
torch-meta.json (metaSha256, CRLF read as LF), which holds the threshold and the
preprocessing. The loaded model is cached by those two hashes and is reloaded
when either file changes; the hashes are taken from the very bytes that are
loaded, so a file swapped between the check and the load is refused rather than
served. Any doubt fails closed. IMAGING_ML_SECRET, when set, gates every route
except /health. A model promoted by ml/scripts/promote_staged_model.py is therefore
picked up on the next request without a restart: between the file copy and the new
summary its hashes do not match and it is refused, then the new files load. A
model.torchscript that is a Git LFS pointer is refused with that reason.

An upload deeper than 8 bits per pixel (a 16-bit greyscale PNG opens as mode I;16
or I) is never clipped: a slug whose rebuilt dataset was made from such files
(DEEP_INPUT_WINDOWS) gets the same steps Phase 4b applied to them, and every other
slug answers 415 with the reason instead of a score for an almost white picture.

IMAGING_SERVE_UNVALIDATED=1 serves every artifact the summary would refuse,
except a withdrawn one: a model withdrawn in the summary or in
ml/scripts/imaging_disease_config.json is never served. It exists for the
research lab only and must never be set in production. It never makes a number
public either: /v1/imaging/models quotes the measured fields of a row only when
the summary marks that row servable.
"""
from __future__ import annotations

import base64
import binascii
import hashlib
import io
import json
import os
import threading
from functools import lru_cache
from pathlib import Path
from typing import Any

from flask import Flask, jsonify, request

REPO = Path(__file__).resolve().parents[2]
ART_ROOT = REPO / "ml" / "artifacts" / "imaging"
SUMMARY_PATH = REPO / "data" / "imaging-test" / "metrics-summary.json"
CONFIG_PATH = REPO / "ml" / "scripts" / "imaging_disease_config.json"

app = Flask(__name__)

SHARED_SECRET = os.environ.get("IMAGING_ML_SECRET", "")

# What a user is told for each notServedReason code (the same wording as the app).
NOT_SERVED_TEXT = {
    "withdrawn": "Not available while this model is retrained.",
    "leakage": "Not served: its test score can be explained by image size or file details, not the disease.",
    "duplicates": "Not served: some test images also appear in its training data.",
    "stale": "Not served: the model changed after it was evaluated.",
    "not-evaluated": "Not served: this model has not been evaluated on held-out images.",
    "no-model": "No model yet.",
}

# Uploads deeper than 8 bits per pixel. Pillow's convert("RGB") clips every value above
# 255 to 255, so a 16-bit radiograph would reach the model as an almost white picture.
# A slug listed here was rebuilt from such files (ml/datasets/<slug>.json processing):
# its upload goes through the steps of ml/scripts/imaging_process.py process_pixels,
# float32 Lanczos to DEEP_INPUT_LONGEST_SIDE px on the longest side, then this fixed
# window to 0..255, clipped and rounded, which turns a file of the dataset into exactly
# the stored image the model was trained and tested on. The window must equal the
# config's processing.window (ml/tests/test_serve_imaging.py checks it). Any other slug
# refuses a deeper upload (415, unsupported_image) rather than score a clipped picture.
DEEP_INPUT_WINDOWS: dict[str, tuple[float, float]] = {
    "bone-fracture": (0.0, 65535.0),  # GRAZPEDWRI-DX: every source PNG is I;16, stretched to 0..65535
}
DEEP_INPUT_LONGEST_SIDE = 384  # ml/scripts/imaging_process.py LONGEST_SIDE


class UnsupportedUpload(ValueError):
    """An upload this model cannot be given the way its dataset was prepared; answered 415, never scored."""


def _decode_image(raw: str) -> bytes:
    raw = (raw or "").strip()
    if raw.startswith("data:") and "," in raw:
        raw = raw.split(",", 1)[1]
    if not raw:
        raise ValueError("imageBase64 is empty")
    try:
        return base64.b64decode(raw, validate=False)
    except (binascii.Error, ValueError) as exc:
        raise ValueError(f"invalid base64: {exc}") from exc


def _summary_row(slug: str) -> dict[str, Any]:
    try:
        summary = json.loads(SUMMARY_PATH.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return {}
    row = (summary.get("diseases") or {}).get(slug)
    return row if isinstance(row, dict) else {}


def _meta_hash(data: bytes) -> str:
    """torch-meta.json hash as build_metrics_summary.py records it (ml/scripts/imaging_metrics.py)."""
    return hashlib.sha256(data.replace(b"\r\n", b"\n")).hexdigest()


@lru_cache(maxsize=128)
def _hash_cached(path: str, meta: bool, size: int, mtime_ns: int, ctime_ns: int, ino: int) -> str:
    data = Path(path).read_bytes()
    return _meta_hash(data) if meta else hashlib.sha256(data).hexdigest()


def _file_hash(path: Path, *, meta: bool = False) -> str:
    """Hash of a file, cached per (size, mtime, ctime, inode) so a replaced file is re-hashed."""
    st = path.stat()
    return _hash_cached(str(path), meta, st.st_size, st.st_mtime_ns, st.st_ctime_ns, st.st_ino)


def _sha256(path: Path) -> str:
    return _file_hash(path)


def _is_lfs_pointer(path: Path) -> bool:
    """A Git LFS pointer file (a checkout without git lfs pull) instead of the model itself."""
    try:
        if path.stat().st_size > 1024:
            return False
        return path.read_bytes().startswith(b"version https://git-lfs.github.com/spec/v1")
    except OSError:
        return False


def _config_withdrawal(slug: str) -> dict | None:
    """The 'withdrawn' object of a slug in imaging_disease_config.json, or None.

    A second source next to the summary, so a missing or outdated summary cannot
    put a withdrawn model back in service.
    """
    try:
        cfg = json.loads(CONFIG_PATH.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return None
    diseases = cfg.get("diseases") if isinstance(cfg, dict) else None
    for d in diseases if isinstance(diseases, list) else []:
        if isinstance(d, dict) and d.get("slug") == slug and d.get("withdrawn") is not None:
            w = d["withdrawn"]
            return w if isinstance(w, dict) else {}
    return None


def _withdrawal_text(row: dict[str, Any], slug: str) -> str | None:
    """The withdrawn text when the summary row or the config withdraws the model, else None."""
    w = None
    if row.get("notServedReason") == "withdrawn" or row.get("status") == "withdrawn" or row.get("withdrawn"):
        w = row.get("withdrawn") if isinstance(row.get("withdrawn"), dict) else {}
    if w is None:
        w = _config_withdrawal(slug)
    if w is None:
        return None
    reason = w.get("reason") if isinstance(w.get("reason"), str) else None
    return f"{NOT_SERVED_TEXT['withdrawn']} {reason.strip()}" if reason and reason.strip() else NOT_SERVED_TEXT["withdrawn"]


def _why_not_served(slug: str) -> str | None:
    """None when the model may be served, otherwise the reason. Fails closed."""
    row = _summary_row(slug)
    # Withdrawal is checked first: not even the research override serves a withdrawn model.
    withdrawn = _withdrawal_text(row, slug)
    if withdrawn is not None:
        return withdrawn
    if os.getenv("IMAGING_SERVE_UNVALIDATED") == "1":
        return None
    if not row:
        return "no evaluation on record for this model (run build_metrics_summary.py)"
    code = row.get("notServedReason")
    if code in NOT_SERVED_TEXT:
        return NOT_SERVED_TEXT[code]
    if row.get("status") != "measured" or row.get("servable") is not True or code is not None or row.get("withdrawn"):
        return NOT_SERVED_TEXT["not-evaluated"]
    model_path = ART_ROOT / slug / "model.torchscript"
    meta_path = ART_ROOT / slug / "torch-meta.json"
    if not model_path.exists() or not meta_path.exists():
        return "no model artifact on disk"
    expected_model, expected_meta = row.get("artifactSha256"), row.get("metaSha256")
    if not isinstance(expected_model, str) or not isinstance(expected_meta, str):
        return NOT_SERVED_TEXT["stale"]
    if _is_lfs_pointer(model_path):
        return "model.torchscript is a Git LFS pointer, not the model; run git lfs pull (or build the image from a checkout with LFS files)"
    if expected_model != _file_hash(model_path) or expected_meta != _file_hash(meta_path, meta=True):
        return "the model or its torch-meta.json on disk is not the file that was evaluated; re-run the evaluation and the summary"
    return None


def _authorized() -> bool:
    return not SHARED_SECRET or request.headers.get("X-Disease-ML-Secret") == SHARED_SECRET


class _Loaded:
    __slots__ = ("model", "meta", "model_sha", "meta_sha")

    def __init__(self, model: Any, meta: dict, model_sha: str, meta_sha: str):
        self.model = model
        self.meta = meta
        self.model_sha = model_sha
        self.meta_sha = meta_sha


_CACHE: dict[str, _Loaded] = {}
_CACHE_LOCK = threading.Lock()


def _jit_load(model_bytes: bytes):
    import torch  # noqa: PLC0415

    model = torch.jit.load(io.BytesIO(model_bytes), map_location="cpu")
    model.eval()
    return model


def _load_torch(slug: str, expected: tuple[str, str] | None = None) -> _Loaded | None:
    """The model for a slug, keyed on the SHA-256 of model.torchscript and torch-meta.json.

    A cached model is reused only while both files still hash to what it was loaded
    from; otherwise the files are read again and the hashes come from those bytes.
    With `expected` = (artifactSha256, metaSha256), bytes that do not match are
    refused (None). None as well when either file is missing.
    """
    model_path = ART_ROOT / slug / "model.torchscript"
    meta_path = ART_ROOT / slug / "torch-meta.json"
    if not model_path.exists() or not meta_path.exists():
        return None
    current = (_file_hash(model_path), _file_hash(meta_path, meta=True))
    with _CACHE_LOCK:
        hit = _CACHE.get(slug)
        if hit is not None and (hit.model_sha, hit.meta_sha) == current and (expected is None or expected == current):
            return hit
        model_bytes = model_path.read_bytes()
        meta_bytes = meta_path.read_bytes()
        loaded_hashes = (hashlib.sha256(model_bytes).hexdigest(), _meta_hash(meta_bytes))
        if expected is not None and loaded_hashes != expected:
            _CACHE.pop(slug, None)
            return None
        entry = _Loaded(_jit_load(model_bytes), json.loads(meta_bytes.decode("utf-8")), *loaded_hashes)
        _CACHE[slug] = entry
        return entry


def _torch_available() -> bool:
    try:
        import torch  # noqa: F401, PLC0415
    except ImportError:
        return False
    return True


def _expected_hashes(slug: str) -> tuple[str, str] | None:
    """(artifactSha256, metaSha256) the summary evaluated, or None under the research override.

    Only called after _why_not_served() returned None, so a withdrawn model never
    gets here, with or without the override.
    """
    if os.getenv("IMAGING_SERVE_UNVALIDATED") == "1":
        return None
    row = _summary_row(slug)
    return (str(row.get("artifactSha256")), str(row.get("metaSha256")))


def _model_image(image: bytes, slug: str | None):
    """The upload as the RGB picture the model's own preprocessing starts from.

    Up to 8 bits per pixel: Image.open(...).convert("RGB"), as eval_imaging.py and the
    trainer read the stored images. Deeper (mode I;16, I or F): see DEEP_INPUT_WINDOWS.
    """
    import numpy as np  # noqa: PLC0415
    from PIL import Image, ImageOps  # noqa: PLC0415

    img = Image.open(io.BytesIO(image))
    mode = img.mode
    if not (mode.startswith("I;16") or mode in ("I", "F")):
        return img.convert("RGB")
    window = DEEP_INPUT_WINDOWS.get(slug or "")
    if window is None or mode == "F":
        raise UnsupportedUpload(
            f"this model does not take {mode} images (more than 8 bits per pixel): their values would be clipped "
            "to white; upload an 8-bit PNG or JPEG export of the image"
        )
    # As imaging_process.load_pil: EXIF orientation, then the pixels as float32.
    img.load()
    img = ImageOps.exif_transpose(img) or img
    raw = np.asarray(img, dtype=np.uint16 if img.mode.startswith("I;16") else np.int64)
    if raw.ndim != 2 or raw.min() < 0 or raw.max() > 0xFFFF:
        raise UnsupportedUpload(f"a {mode} image outside 16-bit greyscale (0 to 65535) cannot be windowed for this model")
    arr = raw.astype(np.float32)
    height, width = arr.shape
    # As imaging_process.target_size and _resize_float: longest side to 384 px, Lanczos in float32.
    scale = DEEP_INPUT_LONGEST_SIDE / max(width, height)
    target = (max(1, int(width * scale + 0.5)), max(1, int(height * scale + 0.5)))
    if (width, height) != target:
        arr = np.asarray(Image.fromarray(arr).resize(target, Image.Resampling.LANCZOS), dtype=np.float32)
    low, high = window
    arr8 = np.rint(np.clip((arr - low) * (255.0 / (high - low)), 0.0, 255.0)).astype(np.uint8)
    return Image.fromarray(arr8).convert("RGB")


def _predict(loaded: _Loaded, image: bytes, slug: str | None = None) -> dict[str, Any]:
    import numpy as np  # noqa: PLC0415
    import torch  # noqa: PLC0415
    from PIL import Image  # noqa: PLC0415

    model, meta, sha = loaded.model, loaded.meta, loaded.model_sha
    size = int(meta.get("imageSize", 224))
    mean = np.array(meta.get("mean", [0.485, 0.456, 0.406]), dtype=np.float32)
    std = np.array(meta.get("std", [0.229, 0.224, 0.225]), dtype=np.float32)
    threshold = float(meta.get("threshold", 0.5))

    img = _model_image(image, slug).resize((size, size), Image.Resampling.BILINEAR)
    arr = (np.asarray(img, dtype=np.float32) / 255.0 - mean) / std
    tensor = torch.from_numpy(arr.transpose(2, 0, 1)).unsqueeze(0)

    with torch.no_grad():
        logits = model(tensor)
        if logits.shape[-1] == 1:
            prob = torch.sigmoid(logits).flatten()[0].item()
        else:
            prob = torch.softmax(logits, dim=-1).flatten()[1].item()

    return {
        "mode": "torch_transfer",
        "positiveProbability": float(prob),
        "predictedClass": int(prob >= threshold),
        "threshold": threshold,
        "positiveLabel": meta.get("positiveLabel", "positive"),
        "negativeLabel": meta.get("negativeLabel", "negative"),
        "backbone": meta.get("backbone"),
        "modelSha256": sha,
    }


@app.get("/health")
def health():
    # Liveness for the container health check: no model names, no numbers.
    return jsonify({"ok": True, "service": "imaging-ml", "torch": _torch_available()})


@app.get("/v1/imaging/models")
def models():
    if not _authorized():
        return jsonify({"ok": False, "error": "unauthorized"}), 401
    out = []
    if ART_ROOT.is_dir():
        for d in sorted(p for p in ART_ROOT.iterdir() if p.is_dir()):
            model_path = d / "model.torchscript"
            if not model_path.exists():
                continue
            reason = _why_not_served(d.name)
            row = _summary_row(d.name)
            # The numbers of a model the summary does not mark servable are not quoted
            # anywhere, this listing included, even when the research override serves it.
            keys = (
                ("status", "samples", "accuracy", "ci95", "auroc", "aurocCi95", "leakage", "evaluatedAt", "notServedReason")
                if reason is None and row.get("servable") is True
                else ("status", "leakage", "evaluatedAt", "notServedReason")
            )
            out.append(
                {
                    "slug": d.name,
                    "served": reason is None,
                    "reason": reason,
                    "modelSha256": _sha256(model_path),
                    "evaluation": {k: row.get(k) for k in keys},
                }
            )
    return jsonify({"ok": True, "models": out})


@app.post("/v1/imaging/<slug>/predict")
def predict(slug: str):
    if not _authorized():
        return jsonify({"ok": False, "error": "unauthorized"}), 401

    payload = request.get_json(silent=True) or {}
    try:
        image = _decode_image(payload.get("imageBase64", ""))
    except ValueError as exc:
        return jsonify({"ok": False, "error": str(exc)}), 400

    reason = _why_not_served(slug)
    if reason is not None:
        return jsonify({"ok": False, "code": "model_unavailable", "error": f"'{slug}' is not served: {reason}"}), 503
    if not _torch_available():
        return jsonify({"ok": False, "code": "model_unavailable", "error": "torch is not installed in this service"}), 503
    loaded = _load_torch(slug, _expected_hashes(slug))
    if loaded is None:
        return jsonify(
            {
                "ok": False,
                "code": "model_unavailable",
                "error": f"'{slug}' is not served: the model files on disk are missing or are not the evaluated ones",
            }
        ), 503

    try:
        result = _predict(loaded, image, slug)
    except UnsupportedUpload as exc:
        return jsonify({"ok": False, "code": "unsupported_image", "error": f"'{slug}': {exc}"}), 415
    except Exception as exc:  # noqa: BLE001 - surface the reason, never a substitute score
        return jsonify({"ok": False, "error": f"inference failed: {exc}"}), 500

    result["ok"] = True
    result["slug"] = slug
    result["disclaimer"] = "Educational triage signal only, not a clinical diagnosis."
    return jsonify(result)


if __name__ == "__main__":
    app.run(host=os.environ.get("HOST", "127.0.0.1"), port=int(os.environ.get("PORT", "8091")))

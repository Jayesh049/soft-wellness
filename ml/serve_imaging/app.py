#!/usr/bin/env python3
"""
Imaging inference sidecar.

Serves the transfer-learned TorchScript classifiers over HTTP so the Node API
never fabricates an image result. It only serves a model that
data/imaging-test/metrics-summary.json marks as servable (measured on a
held-out set and not explained by image metadata), and every answer carries
the SHA-256 of the artifact file so the API can check it is the evaluated one.

Routes:
  GET  /health                       liveness only (no model details)
  GET  /v1/imaging/models            which artifacts are served and why not (shared secret)
  POST /v1/imaging/<slug>/predict   {"imageBase64": "..."}  ->  probability + label + modelSha256

Anything that cannot be served answers 503 with the reason. There is no
fallback model and no stub. A model is served only when the file on disk is
the exact artifact the summary evaluated (SHA-256), so a retrained file is
refused until it is re-evaluated. IMAGING_ML_SECRET, when set, gates every
route except /health.

IMAGING_SERVE_UNVALIDATED=1 serves every artifact regardless of the summary.
It exists for the research lab only and must never be set in production.
"""
from __future__ import annotations

import base64
import binascii
import hashlib
import io
import json
import os
from functools import lru_cache
from pathlib import Path
from typing import Any

from flask import Flask, jsonify, request

REPO = Path(__file__).resolve().parents[2]
ART_ROOT = REPO / "ml" / "artifacts" / "imaging"
SUMMARY_PATH = REPO / "data" / "imaging-test" / "metrics-summary.json"

app = Flask(__name__)

SHARED_SECRET = os.environ.get("IMAGING_ML_SECRET", "")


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
    return (summary.get("diseases") or {}).get(slug) or {}


def _why_not_served(slug: str) -> str | None:
    """None when the model may be served, otherwise the reason."""
    if os.getenv("IMAGING_SERVE_UNVALIDATED") == "1":
        return None
    row = _summary_row(slug)
    if not row:
        return "no evaluation on record for this model (run build_metrics_summary.py)"
    if row.get("status") != "measured":
        return row.get("note") or "the model has not been evaluated on a held-out set"
    if not row.get("servable"):
        return f"the evaluation flags leakage '{row.get('leakage')}': image metadata explains part or all of the accuracy, so it is not a disease-detection rate"
    model_path = ART_ROOT / slug / "model.torchscript"
    if not model_path.exists():
        return "no model artifact on disk"
    if row.get("artifactSha256") != _sha256(model_path):
        return "the artifact on disk is not the file that was evaluated; re-run the evaluation and the summary"
    return None


@lru_cache(maxsize=64)
def _sha256_cached(path: str, size: int, mtime_ns: int) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def _sha256(path: Path) -> str:
    """SHA-256 of a file, hashed once per (path, size, mtime) per worker."""
    st = path.stat()
    return _sha256_cached(str(path), st.st_size, st.st_mtime_ns)


def _authorized() -> bool:
    return not SHARED_SECRET or request.headers.get("X-Disease-ML-Secret") == SHARED_SECRET


@lru_cache(maxsize=32)
def _load_torch(slug: str):
    """(model, meta, sha256) for an artifact on disk, or None when it does not exist."""
    model_path = ART_ROOT / slug / "model.torchscript"
    meta_path = ART_ROOT / slug / "torch-meta.json"
    if not model_path.exists() or not meta_path.exists():
        return None
    import torch  # noqa: PLC0415

    meta = json.loads(meta_path.read_text(encoding="utf-8"))
    model = torch.jit.load(str(model_path), map_location="cpu")
    model.eval()
    return model, meta, _sha256(model_path)


def _torch_available() -> bool:
    try:
        import torch  # noqa: F401, PLC0415
    except ImportError:
        return False
    return True


def _predict(slug: str, image: bytes) -> dict[str, Any]:
    import numpy as np  # noqa: PLC0415
    import torch  # noqa: PLC0415
    from PIL import Image  # noqa: PLC0415

    model, meta, sha = _load_torch(slug)
    size = int(meta.get("imageSize", 224))
    mean = np.array(meta.get("mean", [0.485, 0.456, 0.406]), dtype=np.float32)
    std = np.array(meta.get("std", [0.229, 0.224, 0.225]), dtype=np.float32)
    threshold = float(meta.get("threshold", 0.5))

    img = Image.open(io.BytesIO(image)).convert("RGB").resize((size, size), Image.Resampling.BILINEAR)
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
            # The accuracy of a model that is not served is not quoted anywhere, this listing included.
            keys = ("status", "samples", "accuracy", "ci95", "leakage", "evaluatedAt") if reason is None else ("status", "leakage", "evaluatedAt")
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
    if _load_torch(slug) is None:
        return jsonify({"ok": False, "code": "model_unavailable", "error": f"no trained model artifact for '{slug}'"}), 503

    try:
        result = _predict(slug, image)
    except Exception as exc:  # noqa: BLE001 - surface the reason, never a substitute score
        return jsonify({"ok": False, "error": f"inference failed: {exc}"}), 500

    result["ok"] = True
    result["slug"] = slug
    result["disclaimer"] = "Educational triage signal only, not a clinical diagnosis."
    return jsonify(result)


if __name__ == "__main__":
    app.run(host=os.environ.get("HOST", "127.0.0.1"), port=int(os.environ.get("PORT", "8091")))

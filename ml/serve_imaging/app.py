#!/usr/bin/env python3
"""
Imaging inference sidecar.

Exposes the imaging classifiers over HTTP so the Node API does not have to spawn
Python per request (and so a container built without the Python runtime can still
serve predictions).

Routes:
  GET  /health
  GET  /v1/imaging/models
  POST /v1/imaging/<slug>/predict   {"imageBase64": "..."}  ->  probability + label

Prefers a TorchScript model (transfer-learned) and falls back to the sklearn
pipeline. Never fabricates a result: if no artifact exists the response is 404 so
the caller can fall back to its clearly-labelled non-diagnostic stub.
"""
from __future__ import annotations

import base64
import binascii
import json
import os
import sys
from functools import lru_cache
from pathlib import Path
from typing import Any

from flask import Flask, jsonify, request

REPO = Path(__file__).resolve().parents[2]
ART_ROOT = REPO / "ml" / "artifacts" / "imaging"
META_ROOT = REPO / "src" / "diseases" / "models" / "imaging"

sys.path.insert(0, str(REPO / "ml" / "scripts"))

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


def _read_meta(slug: str) -> dict[str, Any]:
    path = META_ROOT / f"{slug}-meta.json"
    if path.exists():
        try:
            return json.loads(path.read_text(encoding="utf-8"))
        except json.JSONDecodeError:
            return {}
    return {}


@lru_cache(maxsize=32)
def _load_torch(slug: str):
    model_path = ART_ROOT / slug / "model.torchscript"
    meta_path = ART_ROOT / slug / "torch-meta.json"
    if not model_path.exists() or not meta_path.exists():
        return None
    try:
        import torch
    except ImportError:
        return None
    meta = json.loads(meta_path.read_text(encoding="utf-8"))

    # Refuse models whose training classes were separable from image metadata alone.
    # Their accuracy comes from recognising which archive an image came from, so on a
    # real upload they predict close to nothing. See ml/scripts/check_shortcut_leakage.py.
    if meta.get("sourceFingerprintRisk") == "suspect" and os.getenv("IMAGING_ALLOW_SUSPECT_MODELS") != "1":
        print(
            f"[imaging] refusing to serve '{slug}': training classes are separable from "
            f"image metadata alone (metadata-only accuracy "
            f"{meta.get('metadataOnlyAccuracy')}). Retrain on a single-source dataset, or "
            f"set IMAGING_ALLOW_SUSPECT_MODELS=1 to override for testing.",
            flush=True,
        )
        return None

    if not _imaging_passes_gate(slug):
        print(
            f"[imaging] refusing to serve '{slug}': held-out accuracy below 95% gate "
            f"(or not honestly measured). Set IMAGING_SHOW_ALL=1 to override for testing.",
            flush=True,
        )
        return None

    model = torch.jit.load(str(model_path), map_location="cpu")
    model.eval()
    return model, meta


@lru_cache(maxsize=32)
def _load_sklearn(slug: str):
    path = ART_ROOT / slug / "pipeline.joblib"
    if not path.exists():
        return None
    import joblib

    return joblib.load(path)


def _predict_torch(slug: str, image: bytes) -> dict[str, Any] | None:
    loaded = _load_torch(slug)
    if loaded is None:
        return None
    import numpy as np
    import torch
    from PIL import Image
    import io

    model, meta = loaded
    size = int(meta.get("imageSize", 224))
    mean = np.array(meta.get("mean", [0.485, 0.456, 0.406]), dtype=np.float32)
    std = np.array(meta.get("std", [0.229, 0.224, 0.225]), dtype=np.float32)

    img = Image.open(io.BytesIO(image)).convert("RGB").resize((size, size), Image.Resampling.BILINEAR)
    arr = (np.asarray(img, dtype=np.float32) / 255.0 - mean) / std
    tensor = torch.from_numpy(arr.transpose(2, 0, 1)).unsqueeze(0)

    with torch.no_grad():
        logits = model(tensor)
        prob = torch.sigmoid(logits).flatten()[0].item() if logits.shape[-1] == 1 else torch.softmax(logits, dim=-1).flatten()[1].item()

    return {
        "mode": "torch_transfer",
        "positiveProbability": float(prob),
        "predictedClass": int(prob >= float(meta.get("threshold", 0.5))),
        "positiveLabel": meta.get("positiveLabel", "positive"),
        "negativeLabel": meta.get("negativeLabel", "negative"),
        "backbone": meta.get("backbone"),
        "heldOutMetrics": meta.get("heldOut"),
    }


def _predict_sklearn(slug: str, image: bytes) -> dict[str, Any] | None:
    bundle = _load_sklearn(slug)
    if bundle is None:
        return None
    from imaging_common import features_from_bytes  # noqa: PLC0415

    pipe = bundle["pipeline"]
    size = int(bundle.get("imageSize", 128))
    feat = features_from_bytes(image, size=size).reshape(1, -1)
    proba = pipe.predict_proba(feat)[0]
    p_pos = float(proba[1]) if len(proba) >= 2 else float(proba[0])
    return {
        "mode": "sklearn_imaging_ml",
        "positiveProbability": p_pos,
        "predictedClass": int(pipe.predict(feat)[0]),
        "positiveLabel": bundle.get("positiveLabel", "positive"),
        "negativeLabel": bundle.get("negativeLabel", "negative"),
    }


@app.get("/health")
def health():
    return jsonify({"ok": True, "service": "imaging-ml", "artifacts": str(ART_ROOT)})


def _imaging_passes_gate(slug: str) -> bool:
    """Match Node registry: only serve/list imaging models that clear held-out 95% honestly."""
    if os.getenv("IMAGING_SHOW_ALL") == "1":
        return True
    summary_path = REPO / "data" / "imaging-test" / "metrics-summary.json"
    if not summary_path.exists():
        return False
    try:
        summary = json.loads(summary_path.read_text(encoding="utf-8"))
    except json.JSONDecodeError:
        return False
    row = (summary.get("diseases") or {}).get(slug) or {}
    if row.get("status") != "measured":
        return False
    if row.get("sourceFingerprintRisk") == "suspect":
        return False
    acc = row.get("accuracy")
    return isinstance(acc, (int, float)) and float(acc) >= 0.95


@app.get("/v1/imaging/models")
def models():
    out = []
    if ART_ROOT.is_dir():
        for d in sorted(p for p in ART_ROOT.iterdir() if p.is_dir()):
            if not _imaging_passes_gate(d.name):
                continue
            out.append(
                {
                    "slug": d.name,
                    "torch": (d / "model.torchscript").exists(),
                    "sklearn": (d / "pipeline.joblib").exists(),
                    "meta": _read_meta(d.name),
                }
            )
    return jsonify({"ok": True, "models": out})


@app.post("/predict")
def predict_legacy():
    """Backward-compatible alias: { slug, imageBase64 } → same as /v1/imaging/<slug>/predict."""
    payload = request.get_json(silent=True) or {}
    slug = str(payload.get("slug") or "").strip()
    if not slug:
        return jsonify({"ok": False, "error": "slug required"}), 400
    return predict(slug)


@app.post("/v1/imaging/<slug>/predict")
def predict(slug: str):
    if SHARED_SECRET and request.headers.get("X-Disease-ML-Secret") != SHARED_SECRET:
        return jsonify({"ok": False, "error": "unauthorized"}), 401

    payload = request.get_json(silent=True) or {}
    try:
        image = _decode_image(payload.get("imageBase64", ""))
    except ValueError as exc:
        return jsonify({"ok": False, "error": str(exc)}), 400

    try:
        result = _predict_torch(slug, image) or _predict_sklearn(slug, image)
    except Exception as exc:  # noqa: BLE001 - surface as 500 with the reason
        return jsonify({"ok": False, "error": f"inference failed: {exc}"}), 500

    if result is None:
        return (
            jsonify(
                {
                    "ok": False,
                    "error": f"no trained model for '{slug}'",
                    "hint": "run npm run imaging:pipeline",
                }
            ),
            404,
        )

    result["ok"] = True
    result["slug"] = slug
    result["meta"] = _read_meta(slug)
    result["disclaimer"] = "Educational triage signal only — not a clinical diagnosis."
    return jsonify(result)


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=int(os.environ.get("PORT", "8091")))

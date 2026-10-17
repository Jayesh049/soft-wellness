"""The sidecar's gate and model cache, without torch: the loader is replaced by a counter."""
from __future__ import annotations

import json

import pytest

app_mod = pytest.importorskip("serve_imaging.app")
from imaging_metrics import file_sha256, meta_sha256  # noqa: E402

SLUG = "skin-cancer"


@pytest.fixture
def sidecar(tmp_path, monkeypatch):
    art = tmp_path / "artifacts"
    (art / SLUG).mkdir(parents=True)
    model = art / SLUG / "model.torchscript"
    meta = art / SLUG / "torch-meta.json"
    model.write_bytes(b"model v1")
    meta.write_text(json.dumps({"threshold": 0.5, "imageSize": 8}), encoding="utf-8")
    summary_path = tmp_path / "metrics-summary.json"

    loads: list[bytes] = []

    def fake_jit_load(data: bytes):
        loads.append(data)
        return f"model loaded from {data!r}"

    config_path = tmp_path / "imaging_disease_config.json"
    config_path.write_text(json.dumps({"diseases": [{"slug": SLUG}]}), encoding="utf-8")

    monkeypatch.setattr(app_mod, "ART_ROOT", art)
    monkeypatch.setattr(app_mod, "SUMMARY_PATH", summary_path)
    monkeypatch.setattr(app_mod, "CONFIG_PATH", config_path)
    monkeypatch.setattr(app_mod, "_jit_load", fake_jit_load)
    monkeypatch.delenv("IMAGING_SERVE_UNVALIDATED", raising=False)
    app_mod._CACHE.clear()

    def write_summary(**row):
        base = {
            "status": "measured",
            "servable": True,
            "notServedReason": None,
            "artifactSha256": file_sha256(model),
            "metaSha256": meta_sha256(meta),
        }
        summary_path.write_text(json.dumps({"diseases": {SLUG: {**base, **row}}}), encoding="utf-8")

    write_summary()

    class Sidecar:
        pass

    def withdraw_in_config(reason: str):
        config_path.write_text(
            json.dumps({"diseases": [{"slug": SLUG, "withdrawn": {"reason": reason, "since": "2026-10-07"}}]}),
            encoding="utf-8",
        )

    s = Sidecar()
    s.model, s.meta, s.loads, s.write_summary = model, meta, loads, write_summary
    s.withdraw_in_config = withdraw_in_config
    return s


WITHDRAWN_ROW = {
    "status": "withdrawn",
    "servable": False,
    "notServedReason": "withdrawn",
    "withdrawn": {"reason": "Labels were wrong.", "since": "2026-10-07"},
    # Audit numbers a withdrawn row keeps in the summary; none may reach a response.
    "samples": 207,
    "accuracy": 0.9227,
    "ci95": [0.8781, 0.9519],
    "auroc": 0.9778,
    "aurocCi95": [0.9613, 0.9909],
}
MEASURED_KEYS = ("samples", "accuracy", "ci95", "auroc", "aurocCi95")


def test_matching_files_are_served(sidecar):
    assert app_mod._why_not_served(SLUG) is None


def test_changed_meta_is_refused(sidecar):
    sidecar.meta.write_text(json.dumps({"threshold": 0.1, "imageSize": 8}), encoding="utf-8")
    assert "not the file that was evaluated" in app_mod._why_not_served(SLUG)


def test_withdrawn_row_gives_the_reason(sidecar):
    sidecar.write_summary(status="withdrawn", servable=False, notServedReason="withdrawn", withdrawn={"reason": "Labels were wrong.", "since": "2026-10-07"})
    assert app_mod._why_not_served(SLUG) == "Not available while this model is retrained. Labels were wrong."


def test_summary_without_meta_hash_fails_closed(sidecar):
    sidecar.write_summary(metaSha256=None)
    assert app_mod._why_not_served(SLUG) == app_mod.NOT_SERVED_TEXT["stale"]


@pytest.mark.parametrize("code", ["leakage", "duplicates", "stale", "not-evaluated", "no-model"])
def test_each_code_has_its_text(sidecar, code):
    sidecar.write_summary(servable=False, notServedReason=code)
    assert app_mod._why_not_served(SLUG) == app_mod.NOT_SERVED_TEXT[code]


def test_cache_reloads_when_either_file_changes(sidecar):
    first = app_mod._load_torch(SLUG)
    assert app_mod._load_torch(SLUG) is first
    assert len(sidecar.loads) == 1

    sidecar.meta.write_text(json.dumps({"threshold": 0.9, "imageSize": 8}), encoding="utf-8")
    second = app_mod._load_torch(SLUG)
    assert second is not first and second.meta["threshold"] == 0.9
    assert len(sidecar.loads) == 2

    sidecar.model.write_bytes(b"model v2, retrained")
    third = app_mod._load_torch(SLUG)
    assert third.model_sha == file_sha256(sidecar.model)
    assert len(sidecar.loads) == 3


def test_a_promoted_model_is_loaded_on_the_next_request_without_a_restart(sidecar):
    # The served model, loaded and cached by its hashes.
    first = app_mod._load_torch(SLUG, app_mod._expected_hashes(SLUG))
    assert first is not None and len(sidecar.loads) == 1
    # promote_staged_model.py copies the new files first: until the summary is rebuilt
    # they are not the evaluated ones, so the slug is refused (never the old numbers
    # with the new file, nor the new file without its evaluation).
    sidecar.model.write_bytes(b"model v2, trained on the rebuilt dataset")
    sidecar.meta.write_text(json.dumps({"threshold": 0.4123, "imageSize": 8}), encoding="utf-8")
    assert "not the file that was evaluated" in app_mod._why_not_served(SLUG)
    # Then it rebuilds the summary with the new hashes: the next request loads the new model.
    sidecar.write_summary()
    assert app_mod._why_not_served(SLUG) is None
    second = app_mod._load_torch(SLUG, app_mod._expected_hashes(SLUG))
    assert second is not first and second.model_sha == file_sha256(sidecar.model) and second.meta["threshold"] == 0.4123
    assert sidecar.loads == [b"model v1", b"model v2, trained on the rebuilt dataset"]
    assert app_mod._load_torch(SLUG, app_mod._expected_hashes(SLUG)) is second  # cached again


def test_a_git_lfs_pointer_is_refused_with_its_reason(sidecar):
    sidecar.model.write_bytes(b"version https://git-lfs.github.com/spec/v1\noid sha256:" + b"a" * 64 + b"\nsize 44830877\n")
    sidecar.write_summary()  # even when the summary was (wrongly) built from the pointer
    assert "Git LFS pointer" in app_mod._why_not_served(SLUG)


def test_load_refuses_bytes_that_are_not_the_evaluated_ones(sidecar):
    expected = (file_sha256(sidecar.model), meta_sha256(sidecar.meta))
    assert app_mod._load_torch(SLUG, expected) is not None
    sidecar.model.write_bytes(b"swapped after the check")
    assert app_mod._load_torch(SLUG, expected) is None


def test_research_override_never_serves_a_withdrawn_model(sidecar, monkeypatch):
    sidecar.write_summary(**WITHDRAWN_ROW)
    monkeypatch.setenv("IMAGING_SERVE_UNVALIDATED", "1")
    assert app_mod._why_not_served(SLUG) == "Not available while this model is retrained. Labels were wrong."
    res = app_mod.app.test_client().post(f"/v1/imaging/{SLUG}/predict", json={"imageBase64": "aGVsbG8="})
    assert res.status_code == 503
    assert sidecar.loads == []


def test_config_withdrawal_holds_without_the_summary(sidecar, monkeypatch):
    # A missing or outdated summary cannot put a withdrawn model back in service.
    sidecar.withdraw_in_config("Labels were wrong.")
    app_mod.SUMMARY_PATH.unlink()
    monkeypatch.setenv("IMAGING_SERVE_UNVALIDATED", "1")
    assert app_mod._why_not_served(SLUG) == "Not available while this model is retrained. Labels were wrong."


def test_research_override_still_serves_a_row_that_is_only_unevaluated(sidecar, monkeypatch):
    sidecar.write_summary(status="stale", servable=False, notServedReason="not-evaluated")
    assert app_mod._why_not_served(SLUG) == app_mod.NOT_SERVED_TEXT["not-evaluated"]
    monkeypatch.setenv("IMAGING_SERVE_UNVALIDATED", "1")
    assert app_mod._why_not_served(SLUG) is None


@pytest.mark.parametrize("override", [False, True])
def test_models_listing_quotes_no_number_of_a_row_that_is_not_servable(sidecar, monkeypatch, override):
    if override:
        monkeypatch.setenv("IMAGING_SERVE_UNVALIDATED", "1")
    sidecar.write_summary(**WITHDRAWN_ROW)
    body = app_mod.app.test_client().get("/v1/imaging/models").get_json()
    (entry,) = body["models"]
    assert entry["served"] is False
    assert all(k not in entry["evaluation"] for k in MEASURED_KEYS)

    # Unevaluated but served by the override: still no number, the summary does not vouch for it.
    sidecar.write_summary(status="stale", servable=False, notServedReason="not-evaluated", accuracy=0.9)
    (entry,) = app_mod.app.test_client().get("/v1/imaging/models").get_json()["models"]
    assert entry["served"] is override
    assert all(k not in entry["evaluation"] for k in MEASURED_KEYS)


def test_models_listing_quotes_the_numbers_of_a_servable_row(sidecar):
    sidecar.write_summary(samples=60, accuracy=0.85, ci95=[0.74, 0.92], auroc=0.9, aurocCi95=[0.8, 0.96])
    (entry,) = app_mod.app.test_client().get("/v1/imaging/models").get_json()["models"]
    assert entry["served"] is True
    assert entry["evaluation"]["accuracy"] == 0.85 and entry["evaluation"]["samples"] == 60


def _png(array) -> bytes:
    import io

    from PIL import Image

    buf = io.BytesIO()
    Image.fromarray(array).save(buf, format="PNG")
    return buf.getvalue()


def _sixteen_bit_radiograph(width: int = 517, height: int = 301):
    import numpy as np

    rng = np.random.default_rng(20261015)
    ramp = np.linspace(0, 65535, width, dtype=np.float64)[None, :] * np.linspace(0.2, 1.0, height)[:, None]
    noisy = ramp + rng.normal(0, 900, size=(height, width))
    return np.clip(np.rint(noisy), 0, 65535).astype(np.uint16)


def test_deep_input_windows_are_the_dataset_configs_own():
    import imaging_process
    from imaging_common import load_dataset_config

    assert app_mod.DEEP_INPUT_LONGEST_SIDE == imaging_process.LONGEST_SIDE
    assert app_mod.DEEP_INPUT_WINDOWS, "bone-fracture's 16-bit source format needs its window"
    for slug, (low, high) in app_mod.DEEP_INPUT_WINDOWS.items():
        processing = load_dataset_config(slug)["processing"]
        assert processing["window"]["mode"] == "fixed"
        assert (float(processing["window"]["low"]), float(processing["window"]["high"])) == (low, high)
        assert processing["channels"] == "L" and int(processing["longestSide"]) == imaging_process.LONGEST_SIDE


def test_a_16_bit_upload_becomes_exactly_the_image_phase_4b_stored():
    import io

    import imaging_process
    import numpy as np
    from PIL import Image

    raw = _png(_sixteen_bit_radiograph())
    with Image.open(io.BytesIO(raw)) as im:
        assert im.mode.startswith("I;16")
    stored = imaging_process.process_pixels(imaging_process.load_pil(raw), imaging_process.spec_for_slug("bone-fracture"))
    with Image.open(io.BytesIO(stored.data)) as saved:
        expected = np.asarray(saved.convert("RGB"))
    got = np.asarray(app_mod._model_image(raw, "bone-fracture"))
    assert got.shape == expected.shape == (stored.height, stored.width, 3)
    assert np.array_equal(got, expected)
    # Not the clipped picture Pillow's convert("RGB") alone gives (almost every pixel at 255).
    with Image.open(io.BytesIO(raw)) as im:
        assert (np.asarray(im.convert("L")) == 255).mean() > 0.9


def test_an_8_bit_dataset_image_as_16_bit_png_gives_back_the_same_pixels():
    import io

    import numpy as np
    from PIL import Image

    eight = np.rint(_sixteen_bit_radiograph(384, 250) / 257.0).astype(np.uint8)  # a stored image: longest side 384
    as_sixteen = _png(eight.astype(np.uint16) * 257)  # the inverse of the fixed 0..65535 window
    with Image.open(io.BytesIO(_png(eight))) as im:
        expected = np.asarray(im.convert("RGB"))
    assert np.array_equal(np.asarray(app_mod._model_image(as_sixteen, "bone-fracture")), expected)


def test_an_8_bit_upload_is_read_as_before():
    import io

    import numpy as np
    from PIL import Image

    eight = (np.arange(64 * 48) % 251).astype(np.uint8).reshape(48, 64)
    raw = _png(eight)
    with Image.open(io.BytesIO(raw)) as im:
        expected = np.asarray(im.convert("RGB"))
    for slug in ("bone-fracture", SLUG, None):
        assert np.array_equal(np.asarray(app_mod._model_image(raw, slug)), expected)


def test_a_16_bit_upload_is_refused_for_a_slug_without_a_window(sidecar):
    raw = _png(_sixteen_bit_radiograph())
    assert SLUG not in app_mod.DEEP_INPUT_WINDOWS
    with pytest.raises(app_mod.UnsupportedUpload, match="8-bit PNG or JPEG"):
        app_mod._model_image(raw, SLUG)
    pytest.importorskip("torch")
    import base64

    res = app_mod.app.test_client().post(f"/v1/imaging/{SLUG}/predict", json={"imageBase64": base64.b64encode(raw).decode()})
    assert res.status_code == 415
    body = res.get_json()
    assert body["ok"] is False and body["code"] == "unsupported_image"
    assert "positiveProbability" not in body


def test_predict_route_answers_503_for_a_withdrawn_model(sidecar):
    sidecar.write_summary(status="withdrawn", servable=False, notServedReason="withdrawn", withdrawn={"reason": "Labels were wrong.", "since": "2026-10-07"})
    client = app_mod.app.test_client()
    res = client.post(f"/v1/imaging/{SLUG}/predict", json={"imageBase64": "aGVsbG8="})
    assert res.status_code == 503
    body = res.get_json()
    assert body["code"] == "model_unavailable"
    assert "Not available while this model is retrained." in body["error"]
    assert sidecar.loads == []

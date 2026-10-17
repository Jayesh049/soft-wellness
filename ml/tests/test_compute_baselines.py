"""compute_baselines.py on a small synthetic split (no torch): deterministic, bound to the data, every
standard set present, nothing label-derived in the metadata baseline."""
from __future__ import annotations

import io
import json

import numpy as np
import pytest
from PIL import Image

import build_metrics_summary as summary
import compute_baselines as cb
import imaging_common as ic
import split_grouped as sg
from imaging_metrics import file_sha256, manifest_sha256
from imaging_process import ManifestWriter, ProcessingSpec


def _png(arr: np.ndarray) -> bytes:
    buf = io.BytesIO()
    Image.fromarray(arr).save(buf, format="PNG")
    return buf.getvalue()


def _make(slug: str, *, with_slice: bool, channels: str = "L") -> None:
    """40 groups of 2 images; positives a little brighter, so brightness is a real (imperfect) baseline.

    channels "RGB": colour images whose cast carries the label (positives red over blue, negatives blue over
    red) while the grey image does not: the cast is grey-neutral (0.299 R + 0.587 G + 0.114 B unchanged) and
    range-neutral (the same per-pixel max and min, so the percentile window of the processing is the same),
    so the colour set is a real baseline there and the grey sets stay at chance.
    """
    with ManifestWriter(slug, ProcessingSpec(channels=channels), source="unit") as mw:
        for g in range(40):
            label = g % 2
            for i in range(2):
                rng = np.random.default_rng(100 * g + i)
                if channels == "RGB":
                    base = rng.normal(120, 40, size=(36, 48, 1))
                    sign = 1.0 if label else -1.0
                    # red +10, blue -10 for a positive (the reverse for a negative); green balances the grey weights:
                    # 0.299 * 10 + 0.587 * dG - 0.114 * 10 = 0  ->  dG = -(0.299 - 0.114) * 10 / 0.587 = -3.15
                    cast = np.array([[[10.0 * sign, -(0.299 * 10.0 - 0.114 * 10.0) / 0.587 * sign, -10.0 * sign]]])
                    arr = np.clip(base + cast + rng.normal(0, 6, size=(36, 48, 3)), 0, 255).astype(np.uint8)
                else:
                    arr = np.clip(rng.normal(110 + 25 * label, 40, size=(36, 48)), 0, 255).astype(np.uint8)
                extra = {"histology": "carcinoma" if label else "benign", "labelCode": label}
                if with_slice:
                    extra.update(relZ=round(0.2 + 0.6 * rng.random(), 4), slice_index=int(rng.integers(30, 120)))
                mw.add_file(f"g{g:03d}/{i}.png", _png(arr), source_member=f"g{g}/{i}", group=f"grp-{g:03d}", label=label, extra=extra)
    sg.split_slug(slug)


SYNTHETIC_LEFT_OUT = {"histology": "the label (test)", "labelCode": "the label (test)"}


@pytest.fixture
def two_slugs(data_root, monkeypatch):
    _make("_bl-slices", with_slice=True)
    _make("_bl-plain", with_slice=False)
    # Every extra field of manifest.csv must be classified; the test slugs carry two label fields.
    monkeypatch.setitem(cb.LEFT_OUT_FIELDS, "_bl-slices", SYNTHETIC_LEFT_OUT)
    monkeypatch.setitem(cb.LEFT_OUT_FIELDS, "_bl-plain", SYNTHETIC_LEFT_OUT)
    return data_root


@pytest.fixture
def rgb_slug(data_root, monkeypatch):
    _make("_bl-rgb", with_slice=False, channels="RGB")
    monkeypatch.setitem(cb.LEFT_OUT_FIELDS, "_bl-rgb", SYNTHETIC_LEFT_OUT)
    return data_root


def _stable(result: dict) -> dict:
    return {k: v for k, v in result.items() if k not in ("createdAt", "seconds")}


def test_baselines_are_deterministic_and_bound_to_the_split(two_slugs):
    slug = "_bl-slices"
    first = cb.compute(slug, log=lambda *a: None)
    second = cb.compute(slug, log=lambda *a: None)
    assert _stable(first) == _stable(second)

    data = first["data"]
    assert data["splitSha256"] == file_sha256(ic.split_csv_path(slug))
    assert data["manifestSha256"] == file_sha256(ic.manifest_csv_path(slug))
    hold = ic.split_labelled(slug, "holdout")
    assert data["holdoutManifestSha256"] == manifest_sha256((rel, file_sha256(p), y) for p, rel, y in hold)
    assert data["holdout"]["images"] == len(hold) and data["train"]["images"] + len(hold) == 80

    ids = [b["id"] for b in first["baselines"]]
    assert ids[: len(cb.STANDARD_SETS)] == [s for s, _ in cb.STANDARD_SETS] == list(summary.REQUIRED_BASELINE_SETS)
    assert "colour" in ids and "saved-image" in ids  # the counted sets that are not required by the gate
    for b in first["baselines"]:
        if b["id"] == "colour":  # these images are greyscale, so the colour set does not apply (test_the_colour_set_... below)
            assert b["status"] == "not-applicable" and b["reason"] == cb.NOT_APPLICABLE_GREY_REASON
            continue
        assert b["status"] == "computed", b
        assert set(b["learners"]) == {"logistic regression", "decision tree (depth 3)"}
        h = b["holdout"]
        assert h["auroc"] == max(v["holdout"]["auroc"] for v in b["learners"].values())  # the better learner sets the bar
        assert len(h["aurocCi95"]) == 2 and h["aurocCi95"][0] <= h["aurocCi95"][1]

    s = first["strongest"]
    best = max((b for b in first["baselines"] if b.get("countsTowardStrongest")), key=lambda b: b["holdout"]["auroc"])
    assert s["id"] == best["id"] and s["holdoutAuroc"] == best["holdout"]["auroc"]
    assert next(b for b in first["baselines"] if b["id"] == "brightness-contrast")["holdout"]["auroc"] > 0.6


def test_nothing_label_derived_reaches_a_baseline(two_slugs):
    result = cb.compute("_bl-slices", log=lambda *a: None)
    for b in result["baselines"]:
        names = " ".join(b.get("features", []) + b.get("columns", []))
        assert "histology" not in names and "labelCode" not in names and "label" not in names.lower(), b["id"]


def test_slice_position_applies_only_where_the_manifest_has_it(two_slugs):
    with_slices = {b["id"]: b for b in cb.compute("_bl-slices", log=lambda *a: None)["baselines"]}
    plain = {b["id"]: b for b in cb.compute("_bl-plain", log=lambda *a: None)["baselines"]}
    assert with_slices["slice-position"]["status"] == "computed" and with_slices["slice-position"]["features"] == ["relZ", "sliceIndex"]
    assert plain["slice-position"]["status"] == "not-applicable" and plain["slice-position"]["reason"] == summary.NOT_APPLICABLE_REASON
    # what check_staged_gate.py reads to verify a set marked not applicable
    assert cb.manifest_set_columns("_bl-plain")["slice-position"] == []
    assert cb.manifest_set_columns("_bl-slices")["slice-position"] == ["relZ", "sliceIndex"]


def test_the_written_file_is_what_the_rule_reads(two_slugs):
    slug = "_bl-plain"
    result = cb.compute(slug, log=lambda *a: None)
    out = cb.write(slug, result)
    assert out == ic.checks_dir(slug) / summary.BASELINES_FILE
    doc = json.loads(out.read_text(encoding="utf-8"))
    metrics = {"testManifestSha256": doc["data"]["holdoutManifestSha256"], "aurocCi95": [0.99, 1.0]}
    rule = summary.baseline_rule(metrics, doc, slug)
    assert not rule["problems"] and rule["strongest"]["holdoutAuroc"] == result["strongest"]["holdoutAuroc"]
    assert rule["passed"] == (0.99 > result["strongest"]["holdoutAuroc"])


# ── review findings of 2026-10-08: nothing may drop out of the bar unseen ──


def test_an_unclassified_manifest_field_stops_the_run(two_slugs, monkeypatch):
    monkeypatch.setitem(cb.LEFT_OUT_FIELDS, "_bl-plain", {"histology": "the label (test)"})  # labelCode left unclassified
    with pytest.raises(cb.BaselineError, match="not classified for _bl-plain: labelCode"):
        cb.compute("_bl-plain", log=lambda *a: None)


def _probe_file(slug: str, name: str, *, probes: dict | None = None, **fields) -> None:
    doc = {
        "slug": slug,
        "probes": probes if probes is not None else {"fileBytes": {"tree4": {"holdout": {"auroc": 0.97, "accuracy": 0.9}}, "holdoutSubsets": {"x": {"auroc": 0.99}}}},
    }
    doc.update(fields)
    path = ic.checks_dir(slug) / name
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(doc), encoding="utf-8")


def _bound(slug: str) -> dict:
    return {"splitSha256": file_sha256(ic.split_csv_path(slug)), "manifestSha256": file_sha256(ic.manifest_csv_path(slug))}


def test_a_bound_4b_probe_file_is_recorded_and_its_seen_families_counted(two_slugs):
    """A 4b probe file is split by what the model can see: the saved image's bytes count, the source
    file's bytes (which the sidecar never receives) are recorded beside the bar (user decision 2026-10-08)."""
    slug = "_bl-plain"
    probes = {
        "fileBytes": {"tree4": {"holdout": {"auroc": 0.97, "accuracy": 0.9}}, "holdoutSubsets": {"x": {"auroc": 0.99}}},
        "savedBytes": {"tree4": {"holdout": {"auroc": 0.8, "accuracy": 0.7}}},
    }
    _probe_file(slug, "metadata-probe.json", probes=probes, **_bound(slug))
    result = cb.compute(slug, log=lambda *a: None)
    seen = next(b for b in result["baselines"] if b["id"] == "probe:4b-metadata-probe")
    assert seen["status"] == "recorded" and seen["countsTowardStrongest"] is True and seen["visibleToModel"] is True
    assert seen["holdout"]["auroc"] == 0.8 and list(seen["families"]) == ["savedBytes"]
    unseen = next(b for b in result["baselines"] if b["id"] == "probe:4b-metadata-probe:unseen")
    assert unseen["countsTowardStrongest"] is False and unseen["visibleToModel"] is False
    assert unseen["notCountedReason"].startswith(summary.UNSEEN_REASON_PREFIX) and "fileBytes" in unseen["notCountedReason"]
    assert unseen["holdout"]["auroc"] == 0.97 and unseen["families"]["fileBytes"]["auroc"] == 0.97  # a hold-out subset (0.99) is not the hold-out
    assert result["strongest"]["holdoutAuroc"] >= 0.8 and result["strongest"]["id"] != unseen["id"]  # the seen family is part of the bar, the unseen one is not
    assert result["strongestUnseen"]["holdoutAuroc"] == 0.97 and result["strongestUnseen"]["id"] == unseen["id"]
    assert summary.strongest_baseline(result)["holdoutAuroc"] == result["strongest"]["holdoutAuroc"]
    metrics = {"testManifestSha256": result["data"]["holdoutManifestSha256"], "aurocCi95": [0.5, 0.96]}
    rule = summary.baseline_rule(metrics, result, slug)
    assert not rule["passed"] and not rule["problems"]  # 0.5 is below the seen 0.8; the file itself is in order


def test_a_4b_probe_family_the_script_cannot_place_stops_the_run(two_slugs):
    slug = "_bl-plain"
    _probe_file(slug, "image-probe.json", probes={"mystery (something new)": {"tree4": {"holdout": {"auroc": 0.9}}}}, **_bound(slug))
    with pytest.raises(cb.BaselineError, match="probe family 'mystery \\(something new\\)' of checks/image-probe.json is not classified"):
        cb.compute(slug, log=lambda *a: None)


def test_a_4b_probe_file_from_another_split_stops_the_run(two_slugs):
    """Review finding: a re-ingest changes the split, and the old probe was silently dropped (glaucoma)."""
    slug = "_bl-plain"
    _probe_file(slug, "image-probe.json", splitSha256="0" * 64, manifestSha256=file_sha256(ic.manifest_csv_path(slug)))
    with pytest.raises(cb.BaselineError, match="re-run the Phase 4b probe"):
        cb.compute(slug, log=lambda *a: None)


def test_a_4b_probe_file_without_hashes_binds_by_time_and_hold_out_size(two_slugs):
    slug = "_bl-plain"
    hold = len(ic.split_labelled(slug, "holdout"))
    made = json.loads(ic.split_report_path(slug).read_text(encoding="utf-8"))["createdAt"]
    _probe_file(slug, "metadata-probe.json", checkedAt=made, holdoutImages=hold)
    assert any(b["id"].startswith("probe:4b-metadata-probe") for b in cb.compute(slug, log=lambda *a: None)["baselines"])
    _probe_file(slug, "metadata-probe.json", checkedAt=made, holdoutImages=hold + 1)
    with pytest.raises(cb.BaselineError):
        cb.compute(slug, log=lambda *a: None)
    _probe_file(slug, "metadata-probe.json", checkedAt="2000-01-01T00:00:00+00:00", holdoutImages=hold)
    with pytest.raises(cb.BaselineError):
        cb.compute(slug, log=lambda *a: None)


def test_a_probe_that_measures_the_disease_is_recorded_beside_the_bar_with_its_reason(two_slugs, monkeypatch):
    """The brain-tumor bright-share pattern: computed, not counted, a reason, and a caveat with the bar it would set."""
    slug = "_bl-plain"
    monkeypatch.setitem(cb.SLUG_PROBES, slug, [
        ("probe:lesion", "lesion brightness (test)", ["greyMean"], "grey mean", {"counts": False, "notCountedReason": "it is the lesion itself (test)"}),
    ])
    result = cb.compute(slug, log=lambda *a: None)
    probe = next(b for b in result["baselines"] if b["id"] == "probe:lesion")
    assert probe["countsTowardStrongest"] is False and probe["notCountedReason"].startswith("it is the lesion")
    assert result["strongest"]["id"] != "probe:lesion"
    assert any("probe:lesion" in c and "Counted, it would" in c for c in result["caveats"])
    metrics = {"testManifestSha256": result["data"]["holdoutManifestSha256"], "aurocCi95": [0.99, 1.0]}
    assert not summary.baseline_rule(metrics, result, slug)["problems"]


# ── the user's decisions of 2026-10-08 (gate-decisions) ──


def test_a_probe_the_user_decided_must_count_states_what_it_reaches_alone(two_slugs, monkeypatch):
    """Decision A: brain-tumor's bright-share probe counts, with the reason on the entry and a caveat."""
    slug = "_bl-plain"
    reason = "user decision 2026-10-08: a model must clearly beat a crude bright-blob detector (test)"
    monkeypatch.setitem(cb.SLUG_PROBES, slug, [
        ("probe:bright", "bright pixel share (test)", ["brightShareOfForeground", "greyMean"], "grey mean", {"counts": True, "countedReason": reason}),
    ])
    result = cb.compute(slug, log=lambda *a: None)
    probe = next(b for b in result["baselines"] if b["id"] == "probe:bright")
    assert probe["countsTowardStrongest"] is True and probe["visibleToModel"] is True and probe["countedReason"] == reason
    assert "notCountedReason" not in probe
    auc = probe["holdout"]["auroc"]
    assert any(f"(probe:bright) alone reaches hold-out AUROC {auc}" in c and "counts toward the bar: " + reason in c for c in result["caveats"])
    assert result["strongest"]["holdoutAuroc"] >= auc
    metrics = {"testManifestSha256": result["data"]["holdoutManifestSha256"], "aurocCi95": [0.99, 1.0]}
    assert not summary.baseline_rule(metrics, result, slug)["problems"]


def test_only_features_the_model_can_see_count_toward_the_bar(two_slugs):
    """Decision B: a set that holds a fact of the source file, the manifest or the framing is computed and
    recorded as a known data quirk, not counted; the pixel sets and the saved image's own facts count."""
    slug = "_bl-slices"
    result = cb.compute(slug, log=lambda *a: None)
    by_id = {b["id"]: b for b in result["baselines"]}
    for set_id in ("metadata", "size-mode", "slice-position"):
        e = by_id[set_id]
        assert e["status"] == "computed" and e["countsTowardStrongest"] is False and e["visibleToModel"] is False, set_id
        assert e["notCountedReason"].startswith(summary.UNSEEN_REASON_PREFIX), set_id
        unseen = [c for c, seen in e["featureVisibility"].items() if not seen]
        assert unseen and all(c in e["notCountedReason"] for c in unseen), set_id
    # this manifest records no source file bytes, so the file-size set holds only the saved file's bytes and counts
    # (as for brain-tumor on real data); with a source file's bytes in the manifest it would stay out like metadata
    for set_id in summary.PIXEL_BASELINE_SETS + ("saved-image", "file-size"):
        e = by_id[set_id]
        assert e["countsTowardStrongest"] is True and e["visibleToModel"] is True and all(e["featureVisibility"].values()), set_id
    assert by_id["file-size"]["features"] == ["savedBytes", "savedBytesPerPixel"]
    assert by_id["saved-image"]["features"] == cb.SAVED_IMAGE
    assert by_id["metadata"]["featureVisibility"]["width"] is True and by_id["metadata"]["featureVisibility"]["sourceWidth"] is False
    assert by_id["slice-position"]["featureVisibility"] == {"relZ": False, "sliceIndex": False}
    assert result["strongest"]["id"] in summary.PIXEL_BASELINE_SETS + ("saved-image",)
    unseen_ids = {b["id"] for b in result["baselines"] if b.get("visibleToModel") is False}
    assert result["strongestUnseen"]["id"] in unseen_ids and result["strongestUnseen"]["holdoutAuroc"] == max(by_id[i]["holdout"]["auroc"] for i in unseen_ids)
    assert set(result["featureVisibility"]["unseen"]) >= {"sourceWidth", "relZ", "sliceIndex"} and set(result["featureVisibility"]["seen"]) >= {"width", "savedBytes", "greyMean"}
    # the written file passes the rule as the gate and the summary read it
    doc = json.loads(cb.write(slug, result).read_text(encoding="utf-8"))
    metrics = {"testManifestSha256": doc["data"]["holdoutManifestSha256"], "aurocCi95": [0.99, 1.0]}
    rule = summary.baseline_rule(metrics, doc, slug)
    assert not rule["problems"] and rule["strongest"]["id"] == result["strongest"]["id"]


# ── review:skin-cancer finding of 2026-10-13: a colour-statistics baseline beat a bar computed from grey statistics only ──


def test_the_colour_set_applies_to_colour_images_counts_and_does_not_apply_to_greyscale_ones(two_slugs, rgb_slug):
    grey = {b["id"]: b for b in cb.compute("_bl-plain", log=lambda *a: None)["baselines"]}
    assert grey["colour"]["status"] == "not-applicable" and grey["colour"]["reason"] == cb.NOT_APPLICABLE_GREY_REASON
    assert grey["colour"]["features"] == []
    result = cb.compute("_bl-rgb", log=lambda *a: None)
    by_id = {b["id"]: b for b in result["baselines"]}
    colour = by_id["colour"]
    assert colour["status"] == "computed" and colour["features"] == cb.COLOUR and colour["columns"] == cb.COLOUR
    assert colour["countsTowardStrongest"] is True and colour["visibleToModel"] is True and all(colour["featureVisibility"].values())
    assert "notCountedReason" not in colour
    # the cast of the positives is a real baseline here, where the grey image carries nothing (grey-neutral cast)
    assert colour["holdout"]["auroc"] >= 0.9
    assert by_id["brightness-contrast"]["holdout"]["auroc"] < colour["holdout"]["auroc"] and by_id["sharpness"]["holdout"]["auroc"] < colour["holdout"]["auroc"]
    assert result["strongest"]["id"] == "colour" and result["strongest"]["holdoutAuroc"] == colour["holdout"]["auroc"]
    assert summary.strongest_baseline(result)["id"] == "colour"
    # the other sets are untouched by the colour set: the grey pixel sets still apply and count
    for set_id in summary.PIXEL_BASELINE_SETS + ("saved-image",):
        assert by_id[set_id]["status"] == "computed" and by_id[set_id]["countsTowardStrongest"] is True
    # the written file passes the rule as the gate and the summary read it; a greyscale file does too (colour not applicable)
    for slug, res in (("_bl-rgb", result), ("_bl-plain", cb.compute("_bl-plain", log=lambda *a: None))):
        doc = json.loads(cb.write(slug, res).read_text(encoding="utf-8"))
        metrics = {"testManifestSha256": doc["data"]["holdoutManifestSha256"], "aurocCi95": [0.99, 1.0]}
        rule = summary.baseline_rule(metrics, doc, slug)
        assert not rule["problems"] and rule["strongest"]["id"] == res["strongest"]["id"], slug
    assert result["schemaVersion"] == 4


def test_colour_features_are_none_on_a_greyscale_image_and_the_cast_on_a_colour_one(tmp_path):
    grey = tmp_path / "grey.png"
    Image.fromarray(np.full((36, 48), 120, dtype=np.uint8)).save(grey)
    g = cb.pixel_features(grey)
    assert all(g[name] is None for name in cb.COLOUR)
    assert all(isinstance(g[name], float) for name in cb.BRIGHTNESS + cb.SHARPNESS + cb.BORDER)
    arr = np.zeros((20, 30, 3), dtype=np.uint8)
    arr[..., 0], arr[..., 1], arr[..., 2] = 200, 100, 50
    cast = tmp_path / "cast.png"
    Image.fromarray(arr).save(cast)
    c = cb.pixel_features(cast)
    assert (c["redMean"], c["greenMean"], c["blueMean"]) == (200.0, 100.0, 50.0) and c["redStd"] == 0.0
    assert c["redBlueRatio"] == 4.0 and c["greenBlueRatio"] == 2.0
    assert c["saturationMean"] == pytest.approx(0.75) and c["saturationP90"] == pytest.approx(0.75)
    assert all(cb.feature_visibility(name) is True for name in cb.COLOUR)


def test_an_unseen_baseline_above_the_bar_is_a_caveat(two_slugs, monkeypatch):
    slug = "_bl-plain"
    _probe_file(slug, "metadata-probe.json", probes={"fileBytes": {"tree4": {"holdout": {"auroc": 1.0, "accuracy": 1.0}}}}, **_bound(slug))
    result = cb.compute(slug, log=lambda *a: None)
    assert result["strongestUnseen"]["holdoutAuroc"] == 1.0 and result["strongest"]["id"] != "probe:4b-metadata-probe:unseen"
    above = 1.0 > result["strongest"]["holdoutAuroc"]
    assert any("Features the model never sees reach hold-out AUROC 1.0" in c and "above the bar" in c for c in result["caveats"]) == above


def test_every_feature_of_every_set_and_slug_is_classified():
    """An unclassified feature stops the run, so every feature any set can hold must be in one list."""
    names = set(cb.SAVED_IMAGE + cb.PIXEL_FEATURE_NAMES + cb.SIZE_MODE + cb.FILE_SIZE + cb.BRIGHTNESS + cb.SHARPNESS + cb.BORDER + cb.COLOUR + cb.SLICE)
    for slug in cb.METADATA_EXTRAS:
        names |= set(cb.metadata_columns(slug))
    for probes in cb.SLUG_PROBES.values():
        for spec in probes:
            names |= set(spec[2])
    seen = {n for n in names if cb.feature_visibility(n)}
    assert set(cb.PIXEL_FEATURE_NAMES) <= seen and set(cb.SAVED_IMAGE) <= seen and set(cb.COLOUR) <= seen
    assert not seen & {"sourceWidth", "fileFormat", "sourceFileBytes", "relZ", "sliceIndex", "windowLow", "source", "age", "device", "qualityScore", "fundusMarginLeft", "cropOriginX"}
    assert cb.feature_visibility("savedBytes") is True and cb.feature_visibility("fileWidth") is False
    with pytest.raises(cb.BaselineError, match="feature 'mystery' is classified neither"):
        cb.feature_visibility("mystery")
    # recorded 4b probe families: by the short name before " (", generic names first, then the slug's own
    assert cb.family_visibility("glaucoma", "imageStatistics (all 28 global statistics of the crop)") is True
    assert cb.family_visibility("glaucoma", "sourceFileMarginsFraming (source file facts, the authors' margins and the source framing together)") is False
    assert cb.family_visibility("cataract", "sharpness") is True and cb.family_visibility("cataract", "age and sex (patient fields, not in the image)") is False
    assert cb.family_visibility("breast-cancer", "overlayWhitePixels (pixels, not metadata: calipers and burned-in text)") is True
    assert cb.family_visibility("brain-tumor", "brainArea") is False and cb.family_visibility("lung-cancer", "savedSize") is True
    with pytest.raises(cb.BaselineError, match="not classified for cataract"):
        cb.family_visibility("cataract", "mystery (x)", "image-probe.json")


# ── baselines-all, 2026-10-14: pneumonia, bone-fracture and diabetic-retinopathy classified; their 4b probe files read ──

# The manifest.csv extra fields each ingest writes (read from the manifests on 2026-10-14), so the classification is
# pinned without the data: a field the ingest adds later stops compute_baselines.py, and this list shows which.
MANIFEST_EXTRAS = {
    "pneumonia": {
        "BitsStored", "Columns", "Modality", "PhotometricInterpretation", "PixelSpacing", "Rows", "ViewPosition", "kaggle_id",
        "nih_image", "nih_original_height", "nih_original_width", "nih_pixel_spacing", "phash8", "readers", "rsna_class", "source",
        "source_bits", "source_bytes", "source_height", "source_mode", "source_width", "upscaled", "view", "view_csv", "window",
        "window_rule",
    },
    "bone-fracture": {
        "age", "aoClassification", "device", "fileBytes", "initialExam", "laterality", "osteopenia", "phash8", "pixelSpacing",
        "projection", "sex", "source", "source_bits", "source_height", "source_mode", "source_width", "study", "upscaled", "window",
        "window_rule",
    },
    "diabetic-retinopathy": {
        "artifact", "background", "clarity", "discCentre", "discFill", "discFitRms", "discOrigin", "discRadius", "discSide", "eye",
        "fieldDefinition", "fileHeight", "fileWidth", "grade", "officialSet", "outsideDiscPx", "overallQuality", "overlayOutsideDisc",
        "patient", "patientGrade", "phash8", "preCrop", "set", "shot", "sideConflict", "source", "sourceBytes", "source_bits",
        "source_height", "source_mode", "source_width", "study", "upscaled", "window", "window_rule",
    },
}
LABEL_FIELDS = {"pneumonia": {"rsna_class", "readers"}, "bone-fracture": {"aoClassification", "initialExam", "osteopenia"}, "diabetic-retinopathy": {"grade", "patientGrade"}}


@pytest.mark.parametrize("slug", sorted(MANIFEST_EXTRAS))
def test_every_manifest_field_of_the_three_new_slugs_is_classified_and_none_is_seen(slug):
    rows = [{"extra": {k: 1 for k in MANIFEST_EXTRAS[slug]}}]
    assert cb.unclassified_fields(slug, rows) == []
    # the label and what follows it are left out with a reason; nothing of the manifest is seen by the model
    assert LABEL_FIELDS[slug] <= set(cb.LEFT_OUT_FIELDS[slug]) and all(cb.LEFT_OUT_FIELDS[slug][k] for k in LABEL_FIELDS[slug])
    assert not set(cb.METADATA_EXTRAS[slug]) & LABEL_FIELDS[slug]
    extras = list(cb.METADATA_EXTRAS[slug].values()) + cb.DERIVED_NAMES.get(slug, [])
    assert extras and all(cb.feature_visibility(name) is False for name in extras)
    assert slug in cb.CAVEATS


def test_bone_fracture_age_and_sex_are_recorded_not_counted():
    """Coordinator default of 2026-10-14: the child's age and sex are not seen by the model (age shows in the growth
    plates, which the pixel sets carry), so the fields and the 4b family are recorded beside the bar."""
    assert cb.feature_visibility("age") is False and cb.feature_visibility("sex") is False
    assert cb.family_visibility("bone-fracture", "age and sex (demographics; age also shows in the growth plates)") is False
    assert cb.family_visibility("bone-fracture", "device and pixel spacing (scanner, metadata not pixels)") is False
    assert cb.family_visibility("bone-fracture", "projection and laterality (acquisition, metadata not pixels)") is False
    assert cb.family_visibility("bone-fracture", "savedFileBytes") is True


def test_the_pneumonia_readers_keep_the_fitted_whole_hold_out_families_only():
    meta = {
        "slug": "pneumonia", "checkedAt": "2026-10-08T12:33:48+00:00", "splitSha256": "s" * 64, "manifestSha256": "m" * 64,
        "trainImages": 40, "holdoutImages": 10,
        "fileSizeOnly": {"features": ["source_bytes", "saved_bytes"], "holdoutAuroc": 0.73, "holdoutAccuracy": 0.69},
        "viewOnly": {"features": ["view_ap"], "holdoutAuroc": 0.794, "holdoutAccuracy": 0.7973},
        "fileSizeWithinView": {"AP": {"fileSizeOnly": {"holdoutAuroc": 0.99}}},  # a part of the hold-out
        "singleFeatureHoldoutAuroc": {"view_ap": 0.95},  # unfitted
    }
    doc = cb._pneumonia_metadata_probe(meta)
    assert {k: doc[k] for k in ("checkedAt", "splitSha256", "manifestSha256", "holdoutImages")} == {k: meta[k] for k in ("checkedAt", "splitSha256", "manifestSha256", "holdoutImages")}
    fams = cb.probe_families(doc)
    assert fams == {"fileSizeOnly (source_bytes, saved_bytes)": {"auroc": 0.73, "accuracy": 0.69}, "viewOnly (view_ap)": {"auroc": 0.794, "accuracy": 0.7973}}
    assert not any(cb.family_visibility("pneumonia", f) for f in fams)  # the source bytes and the view field are unseen
    learners = {"logistic regression": {"holdout": {"auroc": 0.70, "accuracy": 0.68}}, "gradient boosting (depth 3)": {"holdout": {"auroc": 0.81, "accuracy": 0.75}}}
    pixel = {
        "slug": "pneumonia", "checkedAt": "2026-10-08T12:19:44+00:00", "splitSha256": "s" * 64, "manifestSha256": "m" * 64, "holdoutImages": 10,
        "pooled": {
            "border": {"what": "border bands", "holdout": {"auroc": 0.81, "accuracy": 0.75}, "holdoutSubsets": {"AP": {"auroc": 0.99}}, "learners": learners},
            "histogram": {"what": "whole-image grey levels", "holdout": {"auroc": 0.85, "accuracy": 0.79}, "holdoutSubsets": {"PA": {"auroc": 0.99}}},
            "histogram+view": {"what": "whole-image grey levels; plus the view", "holdout": {"auroc": 0.87, "accuracy": 0.81}},
        },
        "withinView": {"AP": {"histogram": {"holdout": {"auroc": 0.99}}}},  # parts of the hold-out
    }
    fams = cb.probe_families(cb._pneumonia_pixel_probe(pixel))
    assert {k: v["auroc"] for k, v in fams.items()} == {"border (border bands)": 0.81, "histogram (whole-image grey levels)": 0.85, "histogram+view (whole-image grey levels; plus the view)": 0.87}
    # decision B (coordinator default of 2026-10-14): the whole-image histogram is of the pixels the model receives, so it counts
    vis = {cb.family_short_name(f): cb.family_visibility("pneumonia", f) for f in fams}
    assert vis == {"border": True, "histogram": True, "histogram+view": False}


def test_the_diabetic_retinopathy_readers_bind_by_time_and_the_hold_out_size_they_record():
    meta = {
        "slug": "diabetic-retinopathy", "checkedAt": "2026-10-08T07:55:04+00:00", "holdout": {"images": 362, "majorityRate": 0.59},
        "featureAurocHoldout": {"sourceFileBytes": 0.99},  # unfitted
        "models": {"logisticAll": {"features": ["sourceFileBytes", "savedFileBytes"], "holdoutAuroc": 0.8028, "holdoutAccuracy": 0.7486}},
    }
    doc = cb._dr_metadata_probe(meta)
    assert doc["holdoutImages"] == 362 and "splitSha256" not in doc
    assert cb.probe_families(doc) == {"logisticAll (sourceFileBytes, savedFileBytes)": {"auroc": 0.8028, "accuracy": 0.7486}}
    made = cb._when("2026-10-08T07:53:14+00:00")
    assert cb.probe_binding(doc, "x", "y", made, 362)[0] is True
    assert cb.probe_binding(doc, "x", "y", made, 363)[0] is False
    assert cb.probe_binding(doc, "x", "y", cb._when("2026-10-08T08:00:00+00:00"), 362)[0] is False  # written before this split
    pixel = {
        "slug": "diabetic-retinopathy", "checkedAt": "2026-10-08T07:55:04+00:00",
        "holdout": {"images": 362, "auroc": 0.8712, "accuracy": 0.8315},
        "holdoutBySet": {"Set-B": {"auroc": 0.8777}}, "holdoutByCamera": {"1736x1824": {"auroc": 0.8807}},
        "holdoutGrade0VsGrade1": {"auroc": 0.7998}, "fittedWithinCamera": {"1736x1824": {"auroc": 0.8744}},
    }
    fams = cb.probe_families(cb._dr_pixel_probe(pixel))
    assert [v["auroc"] for v in fams.values()] == [0.8712]  # the whole hold-out only, never a set, camera or grade part of it
    assert all(cb.family_visibility("diabetic-retinopathy", f) for f in fams)
    assert not any(cb.family_visibility("diabetic-retinopathy", f"{m} (x)") for m in ("treeAll", "logisticAll", "treeGeometryAndMode", "treeFileSizes", "logisticFileSizes"))


def test_a_reader_named_file_is_read_bound_and_counted_by_what_the_model_sees(two_slugs, monkeypatch):
    """pneumonia's checks/pixel-probe.json is not one of PROBE_FILES; its reader makes compute() read it, bind it by
    the hashes it records, count the families of the saved pixels and record the ones with the view field beside the bar."""
    slug = "_bl-plain"
    monkeypatch.setitem(cb.PROBE_READERS, slug, {"pixel-probe.json": cb._pneumonia_pixel_probe})
    monkeypatch.setitem(cb.FAMILY_VISIBILITY, slug, cb.FAMILY_VISIBILITY["pneumonia"])
    assert cb.probe_file_names(slug) == ("image-probe.json", "metadata-probe.json", "pixel-probe.json")
    pooled = {
        "histogram": {"what": "whole-image grey levels", "holdout": {"auroc": 0.97, "accuracy": 0.9}, "holdoutSubsets": {"AP": {"auroc": 0.995}}},
        "histogram+view": {"what": "plus the view", "holdout": {"auroc": 0.99, "accuracy": 0.95}},
    }
    path = ic.checks_dir(slug) / "pixel-probe.json"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps({"slug": slug, "checkedAt": "2026-10-14T00:00:00+00:00", "pooled": pooled, **_bound(slug)}), encoding="utf-8")
    result = cb.compute(slug, log=lambda *a: None)
    by_id = {b["id"]: b for b in result["baselines"]}
    seen, unseen = by_id["probe:4b-pixel-probe"], by_id["probe:4b-pixel-probe:unseen"]
    assert seen["countsTowardStrongest"] is True and seen["holdout"]["auroc"] == 0.97 and "checks/pixel-probe.json" in seen["howComputed"]
    assert unseen["countsTowardStrongest"] is False and unseen["holdout"]["auroc"] == 0.99
    # the counted family is part of the bar (the synthetic brightness set may reach as high); the unseen one is not
    assert result["strongest"]["holdoutAuroc"] >= 0.97 and result["strongest"]["id"] != unseen["id"]
    assert "checks/pixel-probe.json" in result["method"]
    metrics = {"testManifestSha256": result["data"]["holdoutManifestSha256"], "aurocCi95": [0.96, 0.99]}
    rule = summary.baseline_rule(metrics, result, slug)
    assert not rule["passed"] and not rule["problems"]  # 0.96 is not above the recorded 0.97
    # a reader-named file measured on another split stops the run like any 4b probe file
    path.write_text(json.dumps({"slug": slug, "pooled": pooled, "splitSha256": "0" * 64, "manifestSha256": _bound(slug)["manifestSha256"]}), encoding="utf-8")
    with pytest.raises(cb.BaselineError, match="checks/pixel-probe.json was not measured on this split"):
        cb.compute(slug, log=lambda *a: None)

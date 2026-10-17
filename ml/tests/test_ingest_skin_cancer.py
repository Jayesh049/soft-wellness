"""The HAM10000 adapter's label and group logic (ml/scripts/ingest/skin-cancer.py) on synthetic rows.

No network and no data root: only the pure parsing functions are exercised.
"""
from __future__ import annotations

import hashlib
import importlib.util
import json
from pathlib import Path

import pytest

import compute_baselines as cb

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "ingest" / "skin-cancer.py"
_spec = importlib.util.spec_from_file_location("ingest_skin_cancer", SCRIPT)
sc = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(sc)

CONFIG = json.loads((Path(__file__).resolve().parents[1] / "datasets" / "skin-cancer.json").read_text(encoding="utf-8"))
HEADER = "lesion_id,image_id,dx,dx_type,age,sex,localization,dataset\n"


def csv_rows(*rows: str) -> str:
    return HEADER + "".join(r + "\n" for r in rows)


GOOD = csv_rows(
    "HAM_0000118,ISIC_0027419,bkl,histo,80.0,male,scalp,vidir_modern",
    "HAM_0000118,ISIC_0025030,bkl,histo,80.0,male,scalp,vidir_modern",
    "HAM_0002730,ISIC_0026769,mel,histo,60.0,female,back,rosendahl",
    "HAM_0002730,ISIC_0025661,mel,histo,60.0,female,back,rosendahl",
    "HAM_0001466,ISIC_0031633,bcc,histo,75.0,male,ear,vienna_dias",
    "HAM_0004000,ISIC_0030000,nv,follow_up,45.0,female,trunk,vidir_molemax",
    "HAM_0004001,ISIC_0030001,df,consensus,50.0,male,lower extremity,vidir_modern",
    "HAM_0004002,ISIC_0030002,vasc,consensus,40.0,female,abdomen,rosendahl",
    "HAM_0004003,ISIC_0030003,akiec,histo,70.0,male,face,rosendahl",
)


def test_the_config_maps_the_seven_codes_as_the_plan_says():
    mapping = sc.label_map(CONFIG["labels"])
    assert mapping == {"mel": 1, "bcc": 1, "nv": 0, "bkl": 0, "df": 0, "vasc": 0, "akiec": None}
    assert CONFIG["group"] == {**CONFIG["group"], "key": "lesion_id", "level": "lesion", "verifiedFromData": True}
    assert CONFIG["labels"]["verifiedFromData"] is True
    assert CONFIG["expected"]["metadataRows"] == 10015
    assert CONFIG["split"]["holdoutFraction"] == 0.2 and CONFIG["split"]["seed"] == 20261007


def test_the_split_settings_are_the_decided_ones():
    """2 bits (6 and 4 were refused), lesion groups plus the 4 reviewed same-lesion pairs, stratified by the acquisition source."""
    split = CONFIG["split"]
    assert split["nearDuplicateMaxDistance"] == 2 and split["maxMergedClusterShare"] == 0.05
    assert split["stratifyByExtra"] == ["dataset"]
    merged = [sorted(m["groups"]) for m in split["mergeGroups"]]
    assert merged == [
        # the ingest's pHash review of 2026-10-08 (within 6 bits)
        ["HAM_0000140", "HAM_0004919"], ["HAM_0000955", "HAM_0007604"], ["HAM_0001109", "HAM_0007525"], ["HAM_0004213", "HAM_0004214"],
        # the same-frame check of 2026-10-13 (zoomed re-crops beyond the pHash) and one pair joined on alignment and outline evidence
        ["HAM_0000948", "HAM_0000983"], ["HAM_0000792", "HAM_0002366"], ["HAM_0001561", "HAM_0007281"], ["HAM_0000896", "HAM_0002517"],
    ]
    assert all(m["reason"] for m in split["mergeGroups"])
    assert len({g for m in split["mergeGroups"] for g in m["groups"]}) == 16  # no lesion in two entries
    # the same-frame check is required and runs with dermoscopy settings, not the ultrasound defaults
    sf = CONFIG["sameFrameCheck"]
    assert sf["required"] is True and sf["overlayLevel"] == 230 and sf["minInliers"] == 10 and sf["minCorrelation"] == 0.7


def test_compute_baselines_classifies_every_skin_cancer_field_and_probe_family():
    """An unclassified manifest field or probe family stops the bar, so every one the adapter writes must be placed."""
    row = {
        "path": "images/ISIC_0024306.jpg",
        "label": 0,
        "extra": {
            "dataset": "vidir_molemax", "dx": "nv", "dx_type": "follow_up", "phash8": ["e6e29b168ccc2dcc"] * 8, "source": "ham10000",
            "source_bits": 8, "source_bytes": 279172, "source_height": 450, "source_mode": "RGB", "source_width": 600,
            "upscaled": False, "window": [0.0, 255.0], "window_rule": "8-bit input kept (0..255)",
        },
    }
    assert cb.unclassified_fields("skin-cancer", [row]) == []
    assert cb.LEFT_OUT_FIELDS["skin-cancer"].keys() == {"dx", "dx_type"}  # the label and its confirmation method
    assert cb.METADATA_EXTRAS["skin-cancer"] == {"dataset": "acquisitionSource", "source_bytes": "sourceFileBytes"}
    cols = cb.metadata_columns("skin-cancer")
    assert "acquisitionSource" in cols and "sourceFileBytes" in cols
    assert cb.feature_visibility("acquisitionSource") is False and cb.feature_visibility("sourceFileBytes") is False
    assert [p[0] for p in cb.SLUG_PROBES["skin-cancer"]] == ["probe:acquisition-source"]
    for name, what in sc.PROBE_FAMILIES.items():
        assert cb.family_visibility("skin-cancer", f"{name} ({what})", "metadata-probe.json") is (name == "savedBytes")


def test_the_recorded_bar_is_a_counted_model_visible_set():
    """review:skin-cancer, 2026-10-13: the bar must be the strongest set the model can see, which on this RGB
    modality is the colour set compute_baselines.py holds since the fix (every colour feature classified seen)."""
    sb = CONFIG["shortcutBaselines"]
    bar, counted = sb["bar"], {k: v for k, v in sb["counted"].items() if k != "note"}
    assert bar["id"] == "colour" and set(cb.COLOUR) <= cb.SEEN_FEATURES
    assert counted["colour"] == bar["holdoutAuroc"] == max(counted.values())
    assert bar["holdoutAurocCi95"][0] <= bar["holdoutAuroc"] <= bar["holdoutAurocCi95"][1]
    assert bar["holdoutAuroc"] > sb["counted"]["sharpness"] == 0.7179  # the first bar, computed from grey statistics only
    assert "0.7342" in bar["rule"] and "colour" in sb["readThis"]


def test_labels_come_from_dx_and_groups_from_lesion_id():
    meta = sc.parse_metadata(GOOD, sc.label_map(CONFIG["labels"]))
    assert {k: v["label"] for k, v in meta.items()} == {
        "ISIC_0027419": 0,
        "ISIC_0025030": 0,
        "ISIC_0026769": 1,
        "ISIC_0025661": 1,
        "ISIC_0031633": 1,
        "ISIC_0030000": 0,
        "ISIC_0030001": 0,
        "ISIC_0030002": 0,
        "ISIC_0030003": None,  # akiec: dropped, never fetched
    }
    # two images of one lesion share its group; the group is the lesion, not a patient
    assert meta["ISIC_0026769"]["group"] == meta["ISIC_0025661"]["group"] == "HAM_0002730"
    assert meta["ISIC_0030000"]["extra"] == {"dx": "nv", "dx_type": "follow_up", "dataset": "vidir_molemax"}
    summary = sc.summarise(meta)
    assert summary["images"] == {"0": 5, "1": 3, "dropped": 1}
    assert summary["lesionsWithLabel"] == {"0": 4, "1": 2, "dropped": 1}
    assert summary["histoShareByLabel"] == {"0": 0.4, "1": 1.0}
    assert summary["imagesPerLesion"] == {"1": 5, "2": 2}


def test_a_byte_order_mark_is_ignored():
    meta = sc.parse_metadata("\ufeff" + GOOD, sc.label_map(CONFIG["labels"]))
    assert len(meta) == 9


@pytest.mark.parametrize(
    "row, message",
    [
        ("HAM_0005000,ISIC_0040000,scc,histo,70.0,male,face,rosendahl", "dx 'scc'"),
        ("HAM_0005000,ISIC_0040000,MEL,histo,70.0,male,face,rosendahl", "dx 'MEL'"),
        ("HAM_0005000,ISIC_0040000,mel,biopsy,70.0,male,face,rosendahl", "dx_type 'biopsy'"),
        ("HAM_5000,ISIC_0040000,mel,histo,70.0,male,face,rosendahl", "lesion_id"),
        ("HAM_0005000,ISIC_40000,mel,histo,70.0,male,face,rosendahl", "image_id"),
        (",ISIC_0040000,mel,histo,70.0,male,face,rosendahl", "lesion_id"),
    ],
)
def test_contradictions_stop_the_ingest(row, message):
    with pytest.raises(sc.MetadataError, match=message):
        sc.parse_metadata(csv_rows(row), sc.label_map(CONFIG["labels"]))


def test_a_lesion_with_two_diagnoses_or_a_repeated_image_stops_the_ingest():
    mapping = sc.label_map(CONFIG["labels"])
    two_dx = csv_rows(
        "HAM_0006000,ISIC_0050000,nv,histo,40.0,male,back,vidir_modern",
        "HAM_0006000,ISIC_0050001,mel,histo,40.0,male,back,vidir_modern",
    )
    with pytest.raises(sc.MetadataError, match="two dx codes"):
        sc.parse_metadata(two_dx, mapping)
    # two benign codes on one lesion also contradict a lesion-level label, even with the same class
    two_benign = two_dx.replace(",mel,", ",bkl,")
    with pytest.raises(sc.MetadataError, match="two dx codes"):
        sc.parse_metadata(two_benign, mapping)
    row = "HAM_0006001,ISIC_0050002,nv,histo,40.0,male,back,vidir_modern"
    with pytest.raises(sc.MetadataError, match="appears twice"):
        sc.parse_metadata(csv_rows(row, row), mapping)
    with pytest.raises(sc.MetadataError, match="lacks the columns"):
        sc.parse_metadata("image_id,dx\nISIC_0050002,nv\n", mapping)


def test_the_label_map_must_place_every_code_exactly_once():
    labels = json.loads(json.dumps(CONFIG["labels"]))
    labels["drop"] = []  # akiec no longer placed
    with pytest.raises(sc.MetadataError, match="missing \\['akiec'\\]"):
        sc.label_map(labels)
    labels = json.loads(json.dumps(CONFIG["labels"]))
    labels["negative"]["values"].append("mel")  # mel both positive and negative
    with pytest.raises(sc.MetadataError, match="more than once"):
        sc.label_map(labels)
    labels = json.loads(json.dumps(CONFIG["labels"]))
    labels["positive"]["values"].append("scc")  # not a HAM10000 code
    with pytest.raises(sc.MetadataError, match="unknown \\['scc'\\]"):
        sc.label_map(labels)


def test_members_join_the_metadata_one_to_one():
    meta = sc.parse_metadata(GOOD, sc.label_map(CONFIG["labels"]))
    ids = sorted(meta)
    listings = {"HAM10000_images_part_1.zip": [f"{i}.jpg" for i in ids[:4]], "HAM10000_images_part_2.zip": [f"{i}.jpg" for i in ids[4:]]}
    images, other = sc.classify_members(listings)
    assert other == [] and images["ISIC_0030003"] == ("HAM10000_images_part_2.zip", "ISIC_0030003.jpg")
    sc.check_join(meta, images)
    with pytest.raises(sc.MetadataError, match="1 rows without an image"):
        sc.check_join(meta, {k: v for k, v in images.items() if k != "ISIC_0030003"})
    with pytest.raises(sc.MetadataError, match="1 images without a row"):
        sc.check_join(meta, {**images, "ISIC_0099999": ("HAM10000_images_part_2.zip", "ISIC_0099999.jpg")})
    # an image in both zips, and a member that is not an ISIC image
    with pytest.raises(sc.MetadataError, match="is in HAM10000_images_part_1.zip and in"):
        sc.classify_members({"HAM10000_images_part_1.zip": ["ISIC_0027419.jpg"], "HAM10000_images_part_2.zip": ["ISIC_0027419.jpg"]})
    _, other = sc.classify_members({"HAM10000_images_part_1.zip": ["ISIC_0027419.jpg", "readme.txt", "ISIC_0027419_segmentation.png", "dir/"]})
    assert other == ["HAM10000_images_part_1.zip:readme.txt", "HAM10000_images_part_1.zip:ISIC_0027419_segmentation.png"]


def test_changed_counts_stop_the_ingest():
    summary = sc.summarise(sc.parse_metadata(GOOD, sc.label_map(CONFIG["labels"])))
    sc.check_expected(summary, {"metadataRows": 9, "lesions": 7, "images": 8, "positiveImages": 3, "negativeImages": 5, "droppedImages": 1})
    with pytest.raises(sc.MetadataError, match="counts differ"):
        sc.check_expected(summary, CONFIG["expected"])


def test_the_dataverse_record_must_still_publish_the_configured_files():
    files = CONFIG["sources"][0]["files"]
    record = {
        "data": {
            "latestVersion": {
                "versionNumber": 4,
                "versionMinorNumber": 0,
                "versionState": "RELEASED",
                "termsOfUse": "<h3>Creative Commons Attribution-NonCommercial 4.0</h3>",
                "files": [{"dataFile": {"id": f["dataverseFileId"], "filename": f["name"], "filesize": f["bytes"], "md5": f["md5"]}} for f in files],
            }
        }
    }
    info = sc.verify_record(record, files)
    assert info["version"] == "4.0" and info["termsOfUseStart"].startswith("Creative Commons Attribution-NonCommercial")
    record["data"]["latestVersion"]["files"][0]["dataFile"]["md5"] = "0" * 32
    with pytest.raises(sc.MetadataError, match="changed on Dataverse"):
        sc.verify_record(record, files)
    record["data"]["latestVersion"]["files"] = record["data"]["latestVersion"]["files"][1:]
    with pytest.raises(sc.MetadataError, match="no longer lists"):
        sc.verify_record(record, files)


def test_probe_features_use_file_metadata_only():
    row = {
        "path": "images/ISIC_0027419.jpg",
        "label": 1,
        "bytes": 30000,
        "width": 384,
        "height": 288,
        "mode": "RGB",
        "extra": {"source_width": 600, "source_height": 450, "source_mode": "RGB", "source_bytes": 250000, "dx": "mel", "dataset": "rosendahl"},
    }
    f = sc.file_features(row)
    assert set(f) == set(sc.FILE_FEATURES)
    assert f["source_aspect"] == pytest.approx(600 / 450) and f["saved_grey"] == 0.0 and f["source_colour"] == 1.0
    # the features do not change with the label, the diagnosis or the source study
    other = {**row, "label": 0, "extra": {**row["extra"], "dx": "nv", "dataset": "vidir_molemax"}}
    assert sc.file_features(other) == f


def _write_probe_root(root: Path, *, size_tracks_label: bool) -> None:
    """A synthetic manifest.csv and split.csv: 40 benign and 20 malignant lesions, one image each."""
    import csv  # noqa: PLC0415

    from imaging_common import SPLIT_COLUMNS  # noqa: PLC0415
    from imaging_process import MANIFEST_COLUMNS  # noqa: PLC0415

    folder = root / "imaging" / "skin-cancer"
    folder.mkdir(parents=True)
    manifest, split = [], []
    for i in range(60):
        label = 1 if i % 3 == 0 else 0
        source_bytes = (300_000 if label and size_tracks_label else 200_000) + i
        extra = {"source_width": 600, "source_height": 450, "source_mode": "RGB", "source_bytes": source_bytes,
                 "dx": "mel" if label else "nv", "dx_type": "histo", "dataset": ("rosendahl", "vidir_modern")[i % 2]}
        path, group = f"images/ISIC_{i:07d}.jpg", f"HAM_{i:07d}"
        manifest.append([path, f"part_1.zip:ISIC_{i:07d}.jpg", group, label, f"{i:064x}", f"{i:016x}", 384, 288, "RGB", 30_000, json.dumps(extra)])
        split.append([path, group, label, "holdout" if i >= 48 else "train", group])
    for name, header, rows in (("manifest.csv", MANIFEST_COLUMNS, manifest), ("split.csv", SPLIT_COLUMNS, split)):
        with (folder / name).open("w", encoding="utf-8", newline="") as f:
            w = csv.writer(f, lineterminator="\n")
            w.writerow(header)
            w.writerows(rows)


def test_the_probe_reports_a_file_size_signal_and_ignores_constant_geometry(data_root):
    _write_probe_root(data_root, size_tracks_label=True)
    r = sc.probe(data_root)
    assert (r["trainImages"], r["holdoutImages"]) == (48, 12)
    # every image is 600x450 RGB and saved at 384x288: geometry and mode carry nothing
    assert {"source_width", "source_height", "source_aspect", "source_colour", "saved_width", "saved_height", "saved_grey"} <= set(r["constantFeatures"])
    assert r["geometryAndModeOnly"]["holdoutAboveMajority"] is False
    # the original file size was made to track the label, and the probe must say so
    assert r["fileSizeOnly"]["holdoutAccuracy"] == 1.0 and r["fileSizeOnly"]["holdoutAboveMajority"] is True
    assert "above the majority rate" in r["answer"] and "not above" not in r["answer"]
    assert Path(r["written"]) == data_root / "imaging" / "skin-cancer" / "checks" / "metadata-probe.json"
    # the file is bound to the split and manifest it read, in the shape compute_baselines.py records
    folder = data_root / "imaging" / "skin-cancer"
    assert r["splitSha256"] == hashlib.sha256((folder / "split.csv").read_bytes()).hexdigest()
    assert r["manifestSha256"] == hashlib.sha256((folder / "manifest.csv").read_bytes()).hexdigest()
    assert r["checkedAt"]
    doc = json.loads((folder / "checks" / "metadata-probe.json").read_text(encoding="utf-8"))
    bound, _ = cb.probe_binding(doc, r["splitSha256"], r["manifestSha256"], None, 12)
    assert bound is True
    fams = cb.probe_families(doc)
    assert {n.split(" (", 1)[0] for n in fams} == set(sc.PROBE_FAMILIES)
    assert fams[r["strongestHoldoutBaseline"]["probe"]]["auroc"] == r["strongestHoldoutBaseline"]["auroc"] == max(f["auroc"] for f in fams.values())
    assert r["probes"]["savedBytes (" + sc.PROBE_FAMILIES["savedBytes"] + ")"]["holdout"]["majorityRate"] == r["fileMetadata"]["holdoutMajorityRate"]


def test_the_probe_reports_no_signal_when_metadata_does_not_track_the_label(data_root):
    _write_probe_root(data_root, size_tracks_label=False)
    r = sc.probe(data_root)
    assert r["fileMetadata"]["holdoutAboveMajority"] is False
    assert "not above the majority rate" in r["answer"]

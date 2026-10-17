"""The RSNA 2018 adapter's label and group logic (ml/scripts/ingest/pneumonia.py) on synthetic rows.

No network and no data root: only the pure parsing and joining functions are exercised.
"""
from __future__ import annotations

import copy
import importlib.util
import json
from pathlib import Path

import pytest

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "ingest" / "pneumonia.py"
_spec = importlib.util.spec_from_file_location("ingest_pneumonia", SCRIPT)
pn = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(pn)

CONFIG = json.loads((Path(__file__).resolve().parents[1] / "datasets" / "pneumonia.json").read_text(encoding="utf-8"))

STUDY = "1.2.276.0.7230010.3.1.2.8323329.{n}.1517874291.1"
SERIES = "1.2.276.0.7230010.3.1.3.8323329.{n}.1517874291.2"
SOP = "1.2.276.0.7230010.3.1.4.8323329.{n}.1517874291.3"
KAGGLE = "0000000{n}-aaaa-bbbb-cccc-dddddddddddd"


def sop(n: int) -> str:
    return SOP.format(n=n)


def mapping_rows() -> list[dict]:
    """Five images: patient 12 has two (one per class), patient 7 one, patient 30497 one, patient 9 one."""
    files = {1: "00000012_000.png", 2: "00000012_001.png", 3: "00000007_000.png", 4: "00030497_003.png", 5: "00000009_000.png"}
    return [
        {
            "img_id": img,
            "subset_img_id": KAGGLE.format(n=n),
            "subset_group": 0,
            "subset_init_label": 1,
            "orig_labels": ["No Finding"],
            "StudyInstanceUID": STUDY.format(n=n),
            "SeriesInstanceUID": SERIES.format(n=n),
            "SOPInstanceUID": sop(n),
        }
        for n, img in files.items()
    ]


def export() -> dict:
    """An MD.ai export with a reader group and the final 'Calculated' group."""
    calc = [
        {"id": "L_v8n", "name": "Lung Opacity"},
        {"id": "L_yd0", "name": "No Lung Opacity / Not Normal"},
        {"id": "L_o8w", "name": "Normal"},
    ]
    team = [{"id": "L_rjp", "name": "Lung Opacity (Med Prob)"}, {"id": "L_oo0", "name": "Normal"}, {"id": "L_3lj", "name": "Exclude"}]
    box = {"x": 10.0, "y": 20.0, "width": 100.0, "height": 120.0}

    def ann(n: int, label: str, by: str, data: dict | None = None) -> dict:
        return {"id": f"A_{n}{label}{by}", "SOPInstanceUID": sop(n), "StudyInstanceUID": STUDY.format(n=n), "labelId": label, "createdById": by, "data": data}

    annotations = [
        # image 1: Lung Opacity with two boxes, two readers
        ann(1, "L_v8n", "U_calc", box),
        ann(1, "L_v8n", "U_calc", {**box, "x": 300.0}),
        ann(1, "L_rjp", "U_a", box),
        ann(1, "L_rjp", "U_b", box),
        # image 2: Normal, one reader
        ann(2, "L_o8w", "U_calc"),
        ann(2, "L_oo0", "U_a"),
        # image 3: Not Normal
        ann(3, "L_yd0", "U_calc"),
        # image 4: Normal
        ann(4, "L_o8w", "U_calc"),
        # image 5: only an Exclude read, no Calculated class
        ann(5, "L_3lj", "U_a"),
        # a study-level annotation without SOPInstanceUID is ignored
        {"id": "A_study", "StudyInstanceUID": STUDY.format(n=5), "labelId": "L_3lj", "createdById": "U_c", "data": None},
    ]
    return {
        "id": "x9N20BZa",
        "name": "ChestX-ray14 subset: Pneumonia",
        "labelGroups": [{"id": "G_team", "name": "Team 1", "labels": team}, {"id": "G_qwj", "name": "Calculated", "labels": calc}],
        "datasets": [{"id": "D_1", "annotations": annotations}],
    }


CSV = (
    "Image Index,Finding Labels,Follow-up #,Patient ID,Patient Age,Patient Gender,View Position,"
    "OriginalImage[Width,Height],OriginalImagePixelSpacing[x,y]\n"
    "00000012_000.png,No Finding,0,12,50,M,PA,2500,2048,0.171,0.171\n"
    "00000012_001.png,Infiltration,1,12,50,M,AP,3056,2544,0.139,0.139\n"
    "00000007_000.png,No Finding,0,7,60,F,PA,2500,2048,0.168,0.168\n"
    "00030497_003.png,Consolidation,3,30497,40,F,PA,2992,2991,0.143,0.143\n"
    "00000009_000.png,No Finding,0,9,30,M,AP,2500,2048,0.168,0.168\n"
)


def build(ex: dict | None = None, rows: list[dict] | None = None, csv_text: str = CSV) -> tuple[dict, dict, dict, dict, dict]:
    calc = pn.calculated_labels(ex or export())
    mapping = pn.parse_mapping(rows or mapping_rows())
    entries = pn.parse_data_entry(csv_text)
    records, drops = pn.build_records(calc, mapping, entries, pn.label_map(CONFIG["labels"]))
    return calc, mapping, entries, records, drops


def test_the_config_maps_the_three_classes_as_the_plan_says():
    assert pn.label_map(CONFIG["labels"]) == {"Lung Opacity": 1, "Normal": 0, "No Lung Opacity / Not Normal": None}
    assert CONFIG["labels"]["verifiedFromData"] is True and CONFIG["group"]["verifiedFromData"] is True
    assert CONFIG["group"]["level"] == "patient"
    assert CONFIG["split"]["holdoutFraction"] == 0.2 and CONFIG["split"]["seed"] == 20261007
    assert CONFIG["split"]["stratifyByExtra"] == ["view"]
    assert CONFIG["expected"]["positiveImages"] == 7106 and CONFIG["expected"]["negativeImages"] == 9790


def test_labels_come_from_the_calculated_group_and_groups_from_the_nih_patient():
    calc, mapping, entries, records, drops = build()
    assert calc[sop(1)] == {"cls": "Lung Opacity", "boxes": 2, "readers": 2}
    assert calc[sop(2)] == {"cls": "Normal", "boxes": 0, "readers": 1}
    assert {s: r["label"] for s, r in records.items()} == {sop(1): 1, sop(2): 0, sop(4): 0}
    # two images of NIH patient 12 share one group, whatever their class
    assert records[sop(1)]["group"] == records[sop(2)]["group"] == "nih-00000012"
    assert records[sop(4)]["group"] == "nih-00030497"
    assert drops == {pn.DROP_NOT_NORMAL: [sop(3)], pn.DROP_UNLABELLED: [sop(5)]}
    assert records[sop(1)]["rel"] == f"{KAGGLE.format(n=1)}.dcm"
    assert records[sop(2)]["extra"] == {
        "view_csv": "AP",
        "rsna_class": "Normal",
        "readers": 1,
        "kaggle_id": KAGGLE.format(n=2),
        "nih_image": "00000012_001.png",
        "nih_original_width": 3056,
        "nih_original_height": 2544,
        "nih_pixel_spacing": 0.139,
    }
    s = pn.summarise(calc, mapping, entries, records, drops)
    assert (s["positiveImages"], s["negativeImages"], s["droppedNotNormal"], s["noCalculatedLabel"]) == (1, 2, 1, 1)
    assert (s["patients"], s["keptPatients"], s["keptPatientsWithBothClasses"]) == (4, 2, 1)
    assert s["viewByLabel"] == {"0|AP": 1, "0|PA": 1, "1|PA": 1}
    assert s["readersByLabel"] == {"0|single": 2, "1|several": 1}


def test_two_calculated_classes_on_one_image_stop_the_ingest():
    ex = export()
    ex["datasets"][0]["annotations"].append({"id": "A_x", "SOPInstanceUID": sop(2), "labelId": "L_yd0", "createdById": "U_calc", "data": None})
    with pytest.raises(pn.MetadataError, match="two Calculated classes"):
        pn.calculated_labels(ex)


def test_a_box_class_without_a_box_or_a_global_class_with_one_stops_the_ingest():
    ex = export()
    ex["datasets"][0]["annotations"][0]["data"] = None
    with pytest.raises(pn.MetadataError, match="has no box"):
        pn.calculated_labels(ex)
    ex = export()
    ex["datasets"][0]["annotations"][4]["data"] = {"x": 1, "y": 1, "width": 1, "height": 1}
    with pytest.raises(pn.MetadataError, match="carries box data"):
        pn.calculated_labels(ex)


def test_boxes_only_and_no_normal_class_stops_the_ingest():
    """The plan's stop condition: annotations with boxes but no Normal / Not Normal class."""
    ex = export()
    ex["labelGroups"][1]["labels"] = [{"id": "L_v8n", "name": "Lung Opacity"}]
    with pytest.raises(pn.MetadataError, match="expected exactly"):
        pn.calculated_labels(ex)
    ex = export()
    del ex["labelGroups"][1]
    with pytest.raises(pn.MetadataError, match="one label group named 'Calculated'"):
        pn.calculated_labels(ex)


def test_a_patient_id_that_differs_from_the_file_name_stops_the_ingest():
    with pytest.raises(pn.MetadataError, match="differs from the file name"):
        build(csv_text=CSV.replace("00000007_000.png,No Finding,0,7,", "00000007_000.png,No Finding,0,8,"))


def test_an_image_missing_from_the_nih_csv_stops_the_ingest():
    with pytest.raises(pn.MetadataError, match="not in the NIH Data_Entry CSV"):
        build(csv_text="\n".join(line for line in CSV.splitlines() if not line.startswith("00000009_000")) + "\n")


def test_an_unknown_view_stops_the_ingest():
    with pytest.raises(pn.MetadataError, match="not AP or PA"):
        build(csv_text=CSV.replace("00000009_000.png,No Finding,0,9,30,M,AP", "00000009_000.png,No Finding,0,9,30,M,LL"))


def test_a_labelled_image_outside_the_mapping_stops_the_ingest():
    rows = [r for r in mapping_rows() if r["SOPInstanceUID"] != sop(1)]
    with pytest.raises(pn.MetadataError, match="not in the mapping JSON"):
        build(rows=rows)


@pytest.mark.parametrize(
    "field, value, message",
    [
        ("img_id", "12_000.png", "not an NIH file name"),
        ("subset_img_id", "patient-1", "not a Kaggle patientId"),
        ("SOPInstanceUID", "abc", "UID is malformed"),
    ],
)
def test_malformed_mapping_rows_stop_the_ingest(field, value, message):
    rows = mapping_rows()
    rows[0][field] = value
    with pytest.raises(pn.MetadataError, match=message):
        pn.parse_mapping(rows)


def test_a_repeated_mapping_id_stops_the_ingest():
    rows = mapping_rows()
    rows[1]["img_id"] = rows[0]["img_id"]
    with pytest.raises(pn.MetadataError, match="repeats"):
        pn.parse_mapping(rows)


def test_archive_members_must_match_the_mapping():
    mapping = pn.parse_mapping(mapping_rows())
    names = [f"mdai/{m['StudyInstanceUID']}/{m['SeriesInstanceUID']}/{s}.dcm" for s, m in mapping.items()]
    assert pn.member_index(names + ["mdai/"], mapping) == {s: n for s, n in zip(mapping, names)}
    with pytest.raises(pn.MetadataError, match="no archive member"):
        pn.member_index(names[1:], mapping)
    with pytest.raises(pn.MetadataError, match="folders disagree"):
        pn.member_index([names[0].replace(STUDY.format(n=1), STUDY.format(n=2))] + names[1:], mapping)
    with pytest.raises(pn.MetadataError, match="not <folder>"):
        pn.member_index(names + ["mdai/readme.txt"], mapping)


def test_the_config_must_place_every_class_once():
    labels = copy.deepcopy(CONFIG["labels"])
    labels["drop"] = []
    with pytest.raises(pn.MetadataError, match="missing"):
        pn.label_map(labels)
    labels = copy.deepcopy(CONFIG["labels"])
    labels["negative"]["values"] = ["Normal", "Lung Opacity"]
    with pytest.raises(pn.MetadataError, match="more than once"):
        pn.label_map(labels)


def test_expected_counts_are_enforced():
    calc, mapping, entries, records, drops = build()
    s = pn.summarise(calc, mapping, entries, records, drops)
    pn.check_expected(s, {"positiveImages": 1, "negativeImages": 2})
    with pytest.raises(pn.MetadataError, match="counts differ"):
        pn.check_expected(s, {"positiveImages": 7106})


def test_probe_features_use_no_label():
    row = {
        "bytes": 60000,
        "width": 384,
        "height": 384,
        "mode": "L",
        "label": 1,
        "extra": {
            "source_bytes": 120000,
            "source_width": 1024,
            "source_height": 1024,
            "source_bits": 8,
            "view": "AP",
            "PixelSpacing": "[0.139, 0.139]",
            "nih_original_width": 3056,
            "nih_original_height": 2544,
            "nih_pixel_spacing": 0.139,
            "rsna_class": "Lung Opacity",
        },
    }
    f = pn.file_features(row)
    assert f["view_ap"] == 1.0 and f["dicom_pixel_spacing"] == 0.139 and f["source_aspect"] == 1.0
    row2 = copy.deepcopy(row)
    row2["label"] = 0
    row2["extra"]["rsna_class"] = "Normal"
    assert pn.file_features(row2) == f


def test_the_split_setting_and_the_baseline_notes_are_recorded():
    split = CONFIG["split"]
    assert split["nearDuplicateMaxDistance"] == 2 and "2 bits" in split["nearDuplicateNote"]
    assert split["maxMergedClusterShare"] == 0.05
    sb = CONFIG["shortcutBaselines"]
    assert sb["viewOnlyIsNotTheBar"] is True and sb["probeFile"] == "checks/pixel-probe.json"
    prov = CONFIG["provenance"]
    assert prov["ingestRun"] == "2026-10-08" and prov["dropListComplete"] is True
    assert set(prov["metadataSha256"]) == {pn.ANNOTATIONS_FILE, pn.MAPPING_FILE, pn.DATA_ENTRY_FILE}
    assert all(len(v) == 64 and int(v, 16) >= 0 for v in prov["metadataSha256"].values())
    assert "0 mismatches" in prov["audit"] and "checks/drops.csv" in prov["audit"]


def test_record_sha256_marks_the_last_fetched_entry():
    fetched = [{"url": "https://example.org/a.json"}, {"url": "hf://repo@rev/data/Data_Entry_2017_v2020.csv"}]
    sha = pn.record_sha256(fetched, pn.DATA_ENTRY_FILE, b"abc")
    assert sha == "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
    assert fetched[-1]["sha256"] == sha and "sha256" not in fetched[0]
    with pytest.raises(pn.MetadataError, match="last fetched entry"):
        pn.record_sha256(fetched, pn.ANNOTATIONS_FILE, b"abc")
    with pytest.raises(pn.MetadataError, match="last fetched entry"):
        pn.record_sha256([], pn.ANNOTATIONS_FILE, b"abc")


def test_every_dropped_image_is_listed_with_its_reason_and_class(tmp_path):
    calc, mapping, entries, records, drops = build()
    rows = pn.drop_rows(drops, mapping, calc)
    assert rows == [
        {"reason": pn.DROP_NOT_NORMAL, "sop_instance_uid": sop(3), "kaggle_id": KAGGLE.format(n=3), "nih_image": "00000007_000.png",
         "rsna_class": "No Lung Opacity / Not Normal"},
        {"reason": pn.DROP_UNLABELLED, "sop_instance_uid": sop(5), "kaggle_id": KAGGLE.format(n=5), "nih_image": "00000009_000.png",
         "rsna_class": ""},
    ]
    out = tmp_path / "checks" / "drops.csv"
    sha = pn.write_drops(out, rows)
    text = out.read_text(encoding="utf-8")
    assert text.splitlines()[0] == ",".join(pn.DROP_COLUMNS) and len(text.splitlines()) == 3
    import hashlib  # noqa: PLC0415

    assert sha == hashlib.sha256(out.read_bytes()).hexdigest()


def manifest_rows_for(records: dict) -> list[dict]:
    """manifest.csv rows as the ingest writes them for these records (plus fields the audit ignores)."""
    return [
        {
            "path": f"images/{r['extra']['kaggle_id']}.png",
            "source_member": f"{pn.ZIP_FILE}:mdai/{r['study']}/{r['series']}/{s}.dcm",
            "group": r["group"],
            "label": r["label"],
            "extra": {**r["extra"], "view": r["extra"]["view_csv"], "source_bytes": 1000, "window_rule": "8-bit kept"},
        }
        for s, r in sorted(records.items())
    ]


def test_sop_of_member_reads_the_dicom_file_name():
    assert pn.sop_of_member(f"{pn.ZIP_FILE}:mdai/{STUDY.format(n=1)}/{SERIES.format(n=1)}/{sop(1)}.dcm") == sop(1)
    with pytest.raises(pn.MetadataError, match="does not name"):
        pn.sop_of_member(f"{pn.ZIP_FILE}:mdai/x/y/{sop(1)}.png")
    with pytest.raises(pn.MetadataError, match="does not name"):
        pn.sop_of_member(f"{pn.ZIP_FILE}:mdai/x/y/not-a-uid.dcm")


def test_the_audit_accepts_a_matching_manifest_and_names_every_difference():
    calc, mapping, entries, records, drops = build()
    rows = manifest_rows_for(records)
    ok = pn.compare_with_manifest(records, rows)
    assert ok["ok"] is True and ok["mismatches"] == {} and ok["manifestRows"] == ok["keptBySourceMetadata"] == 3
    bad = copy.deepcopy(rows)
    bad[0]["label"] = 1 - bad[0]["label"]  # a flipped label
    bad[1]["group"] = "nih-99999999"  # a wrong patient
    bad[2]["extra"]["rsna_class"] = "Lung Opacity"  # a class record that disagrees with the source
    r = pn.compare_with_manifest(records, bad)
    assert r["ok"] is False and r["mismatches"] == {"extra.rsna_class": 1, "group": 1, "label": 1}
    r = pn.compare_with_manifest(records, rows[:2])  # an image the source keeps is missing
    assert r["mismatches"] == {"keptButNotInManifest": 1}
    extra_row = copy.deepcopy(rows[0])
    extra_row["source_member"] = f"{pn.ZIP_FILE}:mdai/a/b/{sop(3)}.dcm"  # image 3 is Not Normal: dropped by the source
    r = pn.compare_with_manifest(records, rows + [extra_row])
    assert r["mismatches"] == {"notKeptBySourceMetadata": 1}


def test_pixel_features_measure_bands_corners_and_the_histogram():
    np = pytest.importorskip("numpy")
    a = np.full((384, 384), 100, dtype=np.uint8)
    a[:, : pn.BAND] = 250  # a white left band
    a[-pn.CORNER :, -pn.CORNER :] = 0  # a black bottom-right corner
    f = pn.pixel_features(a)
    assert set(f) == set(pn.BORDER_FEATURES + pn.HISTOGRAM_FEATURES)
    assert f["bandLeft"] == 250.0 and f["bandTop"] == pytest.approx((8 * 250 + 376 * 100) / 384)
    assert f["bandRight"] == pytest.approx(352 * 100 / 384)  # the black corner's 32 rows lie in the right band too
    assert f["cornerBottomRight"] == 0.0 and f["cornerTopRight"] == 100.0
    assert f["cornerTopLeft"] == pytest.approx((8 * 250 + 24 * 100) / 32)
    assert f["greyLevels"] == 3.0 and f["whiteShare"] == pytest.approx(8 / 384) and f["darkShare"] == pytest.approx(32 * 32 / 384**2)
    with pytest.raises(ValueError, match="2-D grey image"):
        pn.pixel_features(np.zeros((384, 384, 3), dtype=np.uint8))
    with pytest.raises(ValueError, match="2-D grey image"):
        pn.pixel_features(np.zeros((40, 384), dtype=np.uint8))


def test_best_accuracy_cut_is_chosen_on_training_scores():
    assert pn.best_accuracy_cut([0, 0, 1, 1], [0.1, 0.2, 0.3, 0.9]) == 0.3
    assert pn.best_accuracy_cut([0, 0, 0, 1], [0.5, 0.5, 0.5, 0.5]) == float("inf")  # all negative beats all positive
    assert pn.best_accuracy_cut([1, 1, 0], [0.2, 0.2, 0.1]) == 0.2


def test_fit_pixel_family_scores_the_holdout_once_and_per_view():
    np = pytest.importorskip("numpy")
    pytest.importorskip("sklearn")
    rng = np.random.default_rng(0)
    n = 400
    y = np.arange(n) % 2
    x = (y + rng.normal(0, 0.8, n))[:, None]
    groups = np.array([f"c{i // 2}" for i in range(n)])
    views = np.array(["AP" if i % 4 < 2 else "PA" for i in range(n)])
    tr, ho = np.arange(n) < 300, np.arange(n) >= 300
    r = pn.fit_pixel_family(x[tr], y[tr], groups[tr], x[ho], y[ho], views[ho])
    assert set(r["learners"]) == {"logistic regression", "gradient boosting (depth 3)"}
    assert r["holdout"]["images"] == 100 and r["holdout"]["auroc"] > 0.7
    assert set(r["holdoutSubsets"]) == {"AP", "PA"} and sum(s["images"] for s in r["holdoutSubsets"].values()) == 100
    assert r["holdout"]["auroc"] == max(v["holdout"]["auroc"] for v in r["learners"].values())

"""The GRAZPEDWRI-DX adapter's label and group logic (ml/scripts/ingest/bone-fracture.py) on synthetic rows.

No network and no data root: only the pure parsing functions are exercised.
"""
from __future__ import annotations

import csv
import importlib.util
import json
from collections import Counter
from pathlib import Path

import pytest

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "ingest" / "bone-fracture.py"
_spec = importlib.util.spec_from_file_location("ingest_bone_fracture", SCRIPT)
bf = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(bf)

HEADER = (
    "filestem,patient_id,study_number,timehash,gender,age,laterality,projection,initial_exam,ao_classification,cast,"
    "diagnosis_uncertain,osteopenia,fracture_visible,metal,pixel_spacing,device_manufacturer\n"
)
META_YAML = "names:\n- boneanomaly\n- bonelesion\n- foreignbody\n- fracture\n- metal\n- periostealreaction\n- pronatorsign\n- softtissue\n- text\nnc: 9\npath: 'FILL IN'\n"


def csv_rows(*rows: str) -> str:
    return HEADER + "".join(r + "\n" for r in rows)


# patient 1: AP without a visible fracture (AO code present), lateral with one; patient 2: uncertain;
# patient 3: cast follow-up; patient 12: metal follow-up and a clean negative.
GOOD = csv_rows(
    "0001_1297860395_01_WRI-L1_M014,1,1,1297860395,M,14.1,L,1,1,23r-M/2.1,,,,,,0.144,Siemens",
    "0001_1297860435_01_WRI-L2_M014,1,1,1297860435,M,14.1,L,2,1,23r-M/2.1,,,,1,,0.144,Siemens",
    "0002_0354485735_01_WRI-R1_F012,2,1,354485735,F,12,R,1,1,23r-M/2.1,,1,,,,0.144,Siemens",
    "0003_0663715732_02_WRI-R1_M011,3,2,663715732,M,11.1,R,1,,23-M/3.1,1,,,1,,0.144,Siemens",
    "0012_0500000001_02_WRI-R3_F009,12,2,500000001,F,9.5,R,3,,,,,1,,1,0.143,Agfa",
    "0012_0500000002_01_WRI-R2_F009,12,1,500000002,F,9.5,R,2,1,,,,,,,0.143,Agfa",
)
YOLO = {
    "0001_1297860395_01_WRI-L1_M014": "8 0.5 0.1 0.1 0.05\n",
    "0001_1297860435_01_WRI-L2_M014": "8 0.5 0.1 0.1 0.05\n3 0.4 0.6 0.1 0.1\n6 0.4 0.7 0.1 0.1\n",
    "0002_0354485735_01_WRI-R1_F012": "8 0.5 0.1 0.1 0.05\n",
    "0003_0663715732_02_WRI-R1_M011": "3 0.4 0.6 0.1 0.1\n3 0.5 0.6 0.1 0.1\n",
    "0012_0500000001_02_WRI-R3_F009": "4 0.5 0.5 0.2 0.2\n",
    "0012_0500000002_01_WRI-R2_F009": "",
}


def _objects(names: list[str]) -> dict[str, Counter]:
    return {k: bf.yolo_objects(v, name=k, n_classes=len(names)) for k, v in YOLO.items()}


def test_labels_come_from_fracture_boxes_and_groups_from_the_patient_prefix():
    meta = bf.parse_dataset_csv(GOOD)
    names = bf.parse_yolo_names(META_YAML)
    fid, mid = bf.class_ids(names)
    assert (fid, mid) == (3, 4)
    dec = bf.label_all(meta, _objects(names), fracture_id=fid, metal_id=mid)
    assert {k: v[0] for k, v in dec.items()} == {
        "0001_1297860395_01_WRI-L1_M014": 0,  # AO code but no fracture box: label 0 (not visible on this projection)
        "0001_1297860435_01_WRI-L2_M014": 1,
        "0002_0354485735_01_WRI-R1_F012": None,
        "0003_0663715732_02_WRI-R1_M011": None,
        "0012_0500000001_02_WRI-R3_F009": None,
        "0012_0500000002_01_WRI-R2_F009": 0,
    }
    assert dec["0002_0354485735_01_WRI-R1_F012"][1] == bf.DROP_UNCERTAIN
    assert dec["0003_0663715732_02_WRI-R1_M011"][1] == bf.DROP_CAST
    assert dec["0012_0500000001_02_WRI-R3_F009"][1] == bf.DROP_METAL
    # both projections of patient 1 share one group; the group is the zero-padded file prefix, not the CSV integer
    assert meta["0001_1297860395_01_WRI-L1_M014"]["group"] == meta["0001_1297860435_01_WRI-L2_M014"]["group"] == "graz-0001"
    assert meta["0012_0500000002_01_WRI-R2_F009"]["group"] == bf.group_of("0012_0500000002_01_WRI-R2_F009") == "graz-0012"
    assert meta["0001_1297860395_01_WRI-L1_M014"]["extra"] == {
        "study": "0001_01",
        "projection": "ap",
        "laterality": "L",
        "sex": "M",
        "age": 14.1,
        "initialExam": 1,
        "osteopenia": 0,
        "aoClassification": "23r-M/2.1",
        "device": "Siemens",
        "pixelSpacing": 0.144,
    }
    assert meta["0012_0500000001_02_WRI-R3_F009"]["extra"]["projection"] == "oblique"
    s = bf.summarise(meta, _objects(names), dec, fracture_id=fid, metal_id=mid)
    assert (s["kept"], s["keptPositive"], s["keptNegative"], s["keptPatients"]) == (3, 1, 2, 2)
    assert s["keptNegativesWithAoCode"] == 1 and s["metalCsv"] == 1 and s["metalBoxes"] == 1


def test_a_metal_box_alone_drops_the_image():
    meta = bf.parse_dataset_csv(GOOD)
    rec = meta["0012_0500000002_01_WRI-R2_F009"]
    assert bf.decide(rec, Counter({4: 1}), fracture_id=3, metal_id=4) == (None, bf.DROP_METAL)
    assert bf.decide(rec, Counter({8: 1}), fracture_id=3, metal_id=4) == (0, None)


def test_a_box_that_disagrees_with_fracture_visible_stops_the_ingest():
    meta = bf.parse_dataset_csv(GOOD)
    with pytest.raises(bf.MetadataError, match="disagree"):
        bf.decide(meta["0012_0500000002_01_WRI-R2_F009"], Counter({3: 1}), fracture_id=3, metal_id=4)
    with pytest.raises(bf.MetadataError, match="disagree"):
        bf.decide(meta["0001_1297860435_01_WRI-L2_M014"], Counter({8: 1}), fracture_id=3, metal_id=4)


@pytest.mark.parametrize(
    "row, message",
    [
        ("0005_0400000001_01_WRI-L1_M010,6,1,400000001,M,10,L,1,1,,,,,,,0.144,Siemens", "not the file-name prefix"),
        ("0005_0400000001_01_WRI-L1_M010,5,2,400000001,M,10,L,1,1,,,,,,,0.144,Siemens", "study_number"),
        ("0005_0400000001_01_WRI-L1_M010,5,1,400000001,M,10,R,1,1,,,,,,,0.144,Siemens", "differ from the file name"),
        ("0005_0400000001_01_WRI-L1_M010,5,1,400000001,M,10,L,2,1,,,,,,,0.144,Siemens", "differ from the file name"),
        ("0005_0400000001_01_WRI-L1_M010,5,1,400000001,F,10,L,1,1,,,,,,,0.144,Siemens", "differ from the file name"),
        ("5_0400000001_01_WRI-L1_M010,5,1,400000001,M,10,L,1,1,,,,,,,0.144,Siemens", "does not match"),
        ("0005_0400000001_01_WRI-L1_M010,5,1,400000001,M,10,L,1,1,,yes,,,,,0.144,Siemens", "only '' and '1'"),
        ("0005_0400000001_01_WRI-L1_M010,5,1,400000001,M,ten,L,1,1,,,,,,,0.144,Siemens", "not a number"),
    ],
)
def test_contradictions_stop_the_ingest(row, message):
    with pytest.raises(bf.MetadataError, match=message):
        bf.parse_dataset_csv(csv_rows(row))


def test_a_repeated_stem_a_missing_column_or_a_missing_label_file_stops_the_ingest():
    row = "0005_0400000001_01_WRI-L1_M010,5,1,400000001,M,10,L,1,1,,,,,,,0.144,Siemens"
    with pytest.raises(bf.MetadataError, match="appears twice"):
        bf.parse_dataset_csv(csv_rows(row, row))
    with pytest.raises(bf.MetadataError, match="lacks the columns"):
        bf.parse_dataset_csv("filestem,patient_id\n0005_0400000001_01_WRI-L1_M010,5\n")
    meta = bf.parse_dataset_csv(GOOD)
    objects = _objects(bf.parse_yolo_names(META_YAML))
    objects.pop("0001_1297860395_01_WRI-L1_M014")
    with pytest.raises(bf.MetadataError, match="rows without a label file"):
        bf.label_all(meta, objects, fracture_id=3, metal_id=4)


def test_yolo_class_names_and_lines_are_checked():
    assert bf.parse_yolo_names("names: [a, fracture, metal]\nnc: 3\n") == ["a", "fracture", "metal"]
    with pytest.raises(bf.MetadataError, match="exactly once"):
        bf.class_ids(["boneanomaly", "text", "metal"])
    with pytest.raises(bf.MetadataError, match="no class names"):
        bf.parse_yolo_names("nc: 0\n")
    with pytest.raises(bf.MetadataError, match="class x y w h"):
        bf.yolo_objects("3 0.1 0.2 0.3\n", name="x.txt", n_classes=9)
    with pytest.raises(bf.MetadataError, match="below 9"):
        bf.yolo_objects("9 0.1 0.2 0.3 0.4\n", name="x.txt", n_classes=9)
    assert bf.yolo_objects("3 0.1 0.2 0.3 0.4\n\n3 0.5 0.5 0.1 0.1\n8 0 0 1 1\n", name="x.txt", n_classes=9) == Counter({3: 2, 8: 1})


def test_changed_counts_or_files_stop_the_ingest():
    meta = bf.parse_dataset_csv(GOOD)
    names = bf.parse_yolo_names(META_YAML)
    objs = _objects(names)
    s = bf.summarise(meta, objs, bf.label_all(meta, objs, fracture_id=3, metal_id=4), fracture_id=3, metal_id=4)
    bf.check_expected(s, {"csvRows": 6, "part1Kept": 3})
    with pytest.raises(bf.MetadataError, match="counts differ"):
        bf.check_expected(s, {"csvRows": 20327})
    files = [{"name": "dataset.csv", "figshareFileId": 35026432, "bytes": 1850724, "md5": "f2e996300443654faa62983b7ef1b4c1"}]
    article = {"files": [{"name": "dataset.csv", "id": 35026432, "size": 1850724, "computed_md5": "f2e996300443654faa62983b7ef1b4c1"}],
               "license": {"name": "CC BY 4.0"}, "version": 2}
    assert bf.verify_article(article, files)["licence"] == "CC BY 4.0"
    article["files"][0]["computed_md5"] = "0" * 32
    with pytest.raises(bf.MetadataError, match="changed on figshare"):
        bf.verify_article(article, files)


def test_the_metadata_probe_does_not_call_a_majority_guess_above_the_majority_rate():
    import numpy as np

    rng = np.random.default_rng(0)
    y_tr = np.array([1] * 57 + [0] * 43)
    y_ho = np.array([1] * 57 + [0] * 43)
    groups = np.array([f"g{i // 2}" for i in range(100)])
    constant = bf.fit_probe(np.ones((100, 1)), y_tr, groups, np.ones((100, 1)), y_ho)
    for kind in ("tree4", "forest"):
        assert constant[kind]["trainToHoldout"]["accuracy"] == 0.57
        assert constant[kind]["trainToHoldout"]["aboveMajority"] is False
        assert constant[kind]["trainToHoldout"]["auroc"] == 0.5
    assert constant["aboveMajority"] is False
    informative = (y_tr + rng.normal(0, 0.1, 100)).reshape(-1, 1)
    fit = bf.fit_probe(informative, y_tr, groups, (y_ho + rng.normal(0, 0.1, 100)).reshape(-1, 1), y_ho)
    assert fit["aboveMajority"] is True and fit["tree4"]["trainToHoldout"]["aboveMajorityByGateMargin"] is True


# Wrist-study rule: patient 20 study 1 has a cast on L1 only (L2 must go, R1 is the other wrist and
# stays); patient 21 has diagnosis_uncertain on its boxed L1 only (the unflagged L2 negative must go);
# patient 22 has metal on R1 only (R2 must go).
WRIST = csv_rows(
    "0020_0600000001_01_WRI-L1_M010,20,1,600000001,M,10,L,1,,23r-M/3.1,1,,,1,,0.144,Siemens",
    "0020_0600000002_01_WRI-L2_M010,20,1,600000002,M,10,L,2,,23r-M/3.1,,,,1,,0.144,Siemens",
    "0020_0600000003_01_WRI-R1_M010,20,1,600000003,M,10,R,1,1,,,,,,,0.144,Siemens",
    "0021_0610000001_01_WRI-L1_F011,21,1,610000001,F,11,L,1,1,,,1,,1,,0.144,Siemens",
    "0021_0610000002_01_WRI-L2_F011,21,1,610000002,F,11,L,2,1,,,,,,,0.144,Siemens",
    "0022_0620000001_02_WRI-R1_M012,22,2,620000001,M,12,R,1,,23r-M/2.1,,,,1,1,0.144,Siemens",
    "0022_0620000002_02_WRI-R2_M012,22,2,620000002,M,12,R,2,,23r-M/2.1,,,,1,,0.144,Siemens",
)
WRIST_YOLO = {
    "0020_0600000001_01_WRI-L1_M010": "3 0.4 0.6 0.1 0.1\n",
    "0020_0600000002_01_WRI-L2_M010": "3 0.4 0.6 0.1 0.1\n",
    "0020_0600000003_01_WRI-R1_M010": "",
    "0021_0610000001_01_WRI-L1_F011": "3 0.4 0.6 0.1 0.1\n",
    "0021_0610000002_01_WRI-L2_F011": "8 0.5 0.1 0.1 0.05\n",
    "0022_0620000001_02_WRI-R1_M012": "3 0.4 0.6 0.1 0.1\n4 0.5 0.5 0.2 0.2\n",
    "0022_0620000002_02_WRI-R2_M012": "3 0.4 0.6 0.1 0.1\n",
}


def _all_rows() -> tuple[dict, dict]:
    meta = bf.parse_dataset_csv(GOOD + WRIST[len(HEADER):])
    objs = {k: bf.yolo_objects(v, name=k, n_classes=9) for k, v in {**YOLO, **WRIST_YOLO}.items()}
    return meta, objs


def test_a_flag_on_one_view_drops_every_view_of_that_wrist_in_that_study():
    meta, objs = _all_rows()
    dec = bf.label_all(meta, objs, fracture_id=3, metal_id=4)
    assert dec["0020_0600000001_01_WRI-L1_M010"] == (None, bf.DROP_CAST)
    assert dec["0020_0600000002_01_WRI-L2_M010"] == (None, bf.DROP_WRIST["cast"])
    assert dec["0020_0600000003_01_WRI-R1_M010"] == (0, None)  # the other wrist of the study
    assert dec["0021_0610000001_01_WRI-L1_F011"] == (None, bf.DROP_UNCERTAIN)
    assert dec["0021_0610000002_01_WRI-L2_F011"] == (None, bf.DROP_WRIST["diagnosis_uncertain"])
    assert dec["0022_0620000001_02_WRI-R1_M012"] == (None, bf.DROP_METAL)
    assert dec["0022_0620000002_02_WRI-R2_M012"] == (None, bf.DROP_WRIST["metal"])
    # the GOOD rows sit in wrist studies without a flag on another view: unchanged
    assert dec["0001_1297860395_01_WRI-L1_M014"] == (0, None) and dec["0012_0500000002_01_WRI-R2_F009"] == (0, None)
    # the CSV-only derivation of the offline check agrees row by row
    want = bf.csv_decisions(meta)
    assert {k: (v[0], bf.REASON_CODES[v[1]] if v[1] else "") for k, v in dec.items()} == want
    s = bf.summarise(meta, objs, dec, fracture_id=3, metal_id=4)
    assert s["droppedWristRule"] == 3 and s["droppedWristRuleByLabel"] == {"0": 1, "1": 2}
    assert s["wristStudyFlagCoverageAllRows"]["cast"] == {"wristStudiesWithFlag": 2, "everyViewFlagged": 1, "someViewsUnflagged": 1}


def _write_slug(root: Path, meta: dict, objs: dict, *, drop_from_manifest: str | None = None) -> Path:
    from imaging_process import MANIFEST_COLUMNS

    d = root / "imaging" / "bone-fracture"
    (d / bf.METADATA_DIR).mkdir(parents=True)
    (d / bf.METADATA_DIR / "dataset.csv").write_bytes((GOOD + WRIST[len(HEADER):]).encode("utf-8"))
    dec = bf.label_all(meta, objs, fracture_id=3, metal_id=4)
    kept = {f"images/{s}.png": (s, y) for s, (y, _) in dec.items() if y is not None and s != drop_from_manifest}
    lines = [",".join(MANIFEST_COLUMNS)]
    lines += [f"{p},images_part1.zip:{s}.png,{meta[s]['group']},{y},{'0' * 64},{'0' * 16},384,384,L,100,{{}}" for p, (s, y) in sorted(kept.items())]
    (d / "manifest.csv").write_text("\n".join(lines) + "\n", encoding="utf-8")
    rows = bf.decision_rows(meta, objs, dec, {s: f"{s}.png" for s in meta}, fracture_id=3, metal_id=4, in_manifest=set(kept))
    bf.write_rows(d / bf.DECISIONS_CSV, bf.DECISION_COLUMNS, rows)
    return d


def test_the_offline_check_rederives_every_decision_from_the_kept_dataset_csv(tmp_path):
    meta, objs = _all_rows()
    d = _write_slug(tmp_path, meta, objs)
    r = bf.offline_check(tmp_path)
    assert r["ok"] is True, r["problems"]
    assert r["decisionRows"] == 13 and r["manifestRows"] == 4
    assert (d / "checks" / "labels-offline.json").exists()
    # a label changed in the manifest, or a flag changed in decisions.csv, is reported
    text = (d / "manifest.csv").read_text(encoding="utf-8")
    (d / "manifest.csv").write_text(text.replace("graz-0012,0,", "graz-0012,1,"), encoding="utf-8")
    assert any("manifest label" in p for p in bf.offline_check(tmp_path)["problems"])
    (d / "manifest.csv").write_text(text, encoding="utf-8")
    dtext = (d / bf.DECISIONS_CSV).read_text(encoding="utf-8")
    row = next(line for line in dtext.splitlines() if line.startswith("0020_0600000002_01_WRI-L2_M010.png"))
    (d / bf.DECISIONS_CSV).write_text(dtext.replace(row, row.replace(",drop,wrist:cast,", ",1,,")), encoding="utf-8")
    probs = bf.offline_check(tmp_path)["problems"]
    assert any("0020_0600000002_01_WRI-L2_M010: decisions.csv says (1, '')" in p for p in probs)
    # a wrong md5 for the kept dataset.csv is reported
    assert any("md5" in p for p in bf.offline_check(tmp_path, csv_md5="0" * 32)["problems"])


def test_an_image_kept_by_the_rule_but_missing_from_the_manifest_is_written_as_unreadable(tmp_path):
    meta, objs = _all_rows()
    d = _write_slug(tmp_path, meta, objs, drop_from_manifest="0012_0500000002_01_WRI-R2_F009")
    rows = list(csv.DictReader((d / bf.DECISIONS_CSV).read_text(encoding="utf-8").splitlines()))
    row = next(r for r in rows if r["stem"] == "0012_0500000002_01_WRI-R2_F009")
    assert (row["decision"], row["reason_code"], row["path"]) == ("drop", "unreadable", "")
    assert bf.offline_check(tmp_path)["ok"] is True


def test_a_resumed_run_moves_rows_the_rule_now_drops_out_of_the_manifest(tmp_path):
    from imaging_process import MANIFEST_COLUMNS

    man = tmp_path / "manifest.csv"
    rows = [
        "images/a.png,z:a.png,graz-0001,0,s,p,1,1,L,1,{}",
        'images/b.png,z:b.png,graz-0002,1,s,p,1,1,L,1,"{""k"":1}"',
        "images/c.png,z:c.png,graz-0003,1,s,p,1,1,L,1,{}",
    ]
    man.write_text(",".join(MANIFEST_COLUMNS) + "\n" + "\n".join(rows) + "\n", encoding="utf-8")
    (tmp_path / "images").mkdir()
    for n in "abc":
        (tmp_path / "images" / f"{n}.png").write_bytes(b"x")
    with pytest.raises(bf.MetadataError, match="dataset.csv puts it in graz-0009"):
        bf.prune_manifest_rows(man, {"b": "r"}, {"b": "graz-0009"})
    assert man.read_text(encoding="utf-8").count("\n") == 4
    removed = bf.prune_manifest_rows(man, {"b": "why"}, {"b": "graz-0002"})
    assert removed == [{"path": "images/b.png", "stem": "b", "label": 1, "reason": "why", "movedTo": "dropped/images/b.png"}]
    assert man.read_text(encoding="utf-8") == ",".join(MANIFEST_COLUMNS) + "\n" + rows[0] + "\n" + rows[2] + "\n"
    assert not (tmp_path / "images" / "b.png").exists() and (tmp_path / "dropped" / "images" / "b.png").exists()
    assert bf.prune_manifest_rows(man, {"zz": "why"}, {"zz": "graz-0001"}) == []


def test_config_records_the_verified_labels_group_and_one_fixed_window():
    cfg = json.loads((Path(__file__).resolve().parents[1] / "datasets" / "bone-fracture.json").read_text(encoding="utf-8"))
    assert cfg["labels"]["verifiedFromData"] is True and cfg["group"]["verifiedFromData"] is True
    assert cfg["group"]["level"] == "patient"
    assert cfg["processing"]["window"] == {"mode": "fixed", "low": 0, "high": 65535}
    assert cfg["processing"]["channels"] == "L" and cfg["processing"]["format"] == "PNG"
    assert cfg["split"]["seed"] == 20261007 and cfg["split"]["holdoutFraction"] == 0.2
    needed = [f["name"] for f in cfg["sources"][0]["files"] if f["needed"]]
    assert needed == ["dataset.csv", "folder_structure.zip", "images_part1.zip"]

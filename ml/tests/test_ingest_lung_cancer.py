"""The LungHist700 adapter's label, group, join and hold-out logic (ml/scripts/ingest/lung-cancer.py) on synthetic rows.

No network and no data root: only the pure functions are exercised.
"""
from __future__ import annotations

import importlib.util
import json
from pathlib import Path

import pytest

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "ingest" / "lung-cancer.py"
_spec = importlib.util.spec_from_file_location("ingest_lung_cancer", SCRIPT)
lc = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(lc)

HEADER = "superclass,subclass,resolution,image_id,patient_id\n"


def csv_rows(*rows: str) -> str:
    return HEADER + "".join(r + "\n" for r in rows)


GOOD = csv_rows(
    "aca,bd,40x,901,1",
    "aca,bd,20x,901,1",  # the same image_id at the other magnification: a different row
    "scc,pd,20x,0,2",
    "nor,,20x,0,2",  # image_id 0 again, but another class: a different row
    "nor,,40x,7,3",
)


def test_labels_come_from_superclass_and_groups_from_patient_id():
    meta = lc.parse_metadata(GOOD)
    assert {k: v["label"] for k, v in meta.items()} == {
        ("aca", "bd", "40x", 901): 1,
        ("aca", "bd", "20x", 901): 1,
        ("scc", "pd", "20x", 0): 1,
        ("nor", "", "20x", 0): 0,
        ("nor", "", "40x", 7): 0,
    }
    # the patient is the group, zero-padded; one patient can hold carcinoma and normal tissue
    assert meta[("scc", "pd", "20x", 0)]["group"] == meta[("nor", "", "20x", 0)]["group"] == "lh700-p02"
    assert meta[("nor", "", "40x", 7)]["group"] == "lh700-p03"
    assert meta[("aca", "bd", "20x", 901)]["extra"] == {
        "patientId": 1,
        "tissueClass": "aca_bd",
        "carcinomaType": "aca",
        "differentiation": "bd",
        "magnification": "20x",
        "imageId": 901,
    }
    assert meta[("nor", "", "40x", 7)]["extra"]["carcinomaType"] is None
    assert meta[("nor", "", "40x", 7)]["extra"]["differentiation"] is None
    s = lc.summarise(meta)
    assert s["images"] == {"0": 2, "1": 3} and s["patients"] == 3
    assert s["normalTissuePatients"] == ["lh700-p02", "lh700-p03"]
    assert s["normalAndCarcinomaPatients"] == ["lh700-p02"] and s["normalOnlyPatients"] == ["lh700-p03"]


@pytest.mark.parametrize(
    "row, message",
    [
        ("aca,,20x,1,1", "neither carcinoma"),  # carcinoma without a differentiation grade
        ("nor,bd,20x,1,1", "neither carcinoma"),  # normal with a grade
        ("sclc,pd,20x,1,1", "neither carcinoma"),  # a class the plan does not cover
        ("aca,bd,10x,1,1", "not 20x or 40x"),
        ("aca,bd,20x,x1,1", "not a number"),
        ("aca,bd,20x,1,", "not a number"),  # no patient key
    ],
)
def test_contradictions_stop_the_ingest(row, message):
    with pytest.raises(lc.MetadataError, match=message):
        lc.parse_metadata(csv_rows(row))


def test_a_repeated_key_or_a_missing_column_stops_the_ingest():
    with pytest.raises(lc.MetadataError, match="appears twice"):
        lc.parse_metadata(csv_rows("aca,bd,20x,1,1", "aca,bd,20x,1,2"))
    with pytest.raises(lc.MetadataError, match="lacks the columns"):
        lc.parse_metadata("superclass,subclass,resolution,image_id\naca,bd,20x,1\n")


def test_files_join_on_class_magnification_and_id_together():
    meta = lc.parse_metadata(GOOD)
    paths = [
        "aca_bd/aca_bd_40x_901.jpg",
        "aca_bd/aca_bd_20x_901.jpg",
        "scc_pd/scc_pd_20x_0.jpg",
        "nor/nor_20x_0.jpg",
        "nor/nor_40x_7.jpg",
        "metadata.csv",
        "README.md",
        ".gitattributes",
    ]
    joined = lc.join_files(paths, meta)
    assert joined["nor/nor_20x_0.jpg"] == ("nor", "", "20x", 0)
    assert joined["scc_pd/scc_pd_20x_0.jpg"] == ("scc", "pd", "20x", 0)
    assert len(joined) == 5
    # a missing image, an extra image, a file in the wrong folder, or anything that is not a JPEG stops it
    with pytest.raises(lc.MetadataError, match="rows have no image"):
        lc.join_files(paths[1:], meta)
    with pytest.raises(lc.MetadataError, match="has no row"):
        lc.join_files(paths + ["nor/nor_20x_99.jpg"], meta)
    with pytest.raises(lc.MetadataError, match="differs from the file's class"):
        lc.join_files([p.replace("nor/nor_40x_7", "aca_bd/nor_40x_7") for p in paths], meta)
    with pytest.raises(lc.MetadataError, match="other than the class-folder JPEGs"):
        lc.join_files(paths + ["masks/nor_20x_0.png"], meta)


def test_saved_names_carry_no_label():
    meta = lc.parse_metadata(GOOD)
    a = lc.saved_name("nor/nor_20x_0.jpg", meta[("nor", "", "20x", 0)])
    b = lc.saved_name("scc_pd/scc_pd_20x_0.jpg", meta[("scc", "pd", "20x", 0)])
    assert a.startswith("lh700-p02/20x_") and b.startswith("lh700-p02/20x_") and a != b
    for name in (a, b):
        assert not any(t in name for t in ("nor", "aca", "scc", "bd", "md", "pd_"))


def _meta_with_normals(normals: dict[int, dict[str, int]], carcinoma: dict[int, int]) -> dict:
    rows = []
    for p, mags in normals.items():
        for mag, n in mags.items():
            rows += [f"nor,,{mag},{p * 100 + i},{p}" for i in range(n)]
    for p, n in carcinoma.items():
        rows += [f"aca,md,20x,{p * 100 + i},{p}" for i in range(n)]
    return lc.parse_metadata(csv_rows(*rows))


def test_normal_holdout_choice_is_seeded_stratified_and_close_to_the_target():
    normals = {1: {"20x": 6, "40x": 6}, 2: {"20x": 10}, 3: {"40x": 8}, 4: {"20x": 3, "40x": 3}, 5: {"20x": 5}, 6: {"40x": 5}, 7: {"20x": 4, "40x": 4}}
    carcinoma = {1: 5, 2: 5, 3: 5, 4: 5, 8: 20, 9: 20}
    meta = _meta_with_normals(normals, carcinoma)
    choice = lc.normal_holdout_choice(meta, fraction=0.3, seed=20261007)
    # 4 mixed patients (1-4) -> round(1.2) = 1 held out; 3 normal-only (5-7) -> round(0.9) = 1
    assert choice["heldOutPerStratum"] == {"mixed": 1, "negative": 1}
    assert choice["targetNormalImages"] == 16  # round-half-up(0.3 x 54)
    assert len([g for g in choice["holdout"] if g in choice["mixedPatients"]]) == 1
    assert len([g for g in choice["holdout"] if g in choice["normalOnlyPatients"]]) == 1
    assert abs(choice["heldOutNormalImages"] - 16) <= 5
    by_mag = choice["heldOutNormalByMagnification"]
    assert min(by_mag.values()) >= choice["heldOutNormalImages"] / 3
    # every normal-tissue patient is pinned to exactly one side; carcinoma-only patients are not pinned
    assert sorted(choice["holdout"] + choice["train"]) == [lc.group_of(p) for p in sorted(normals)]
    assert not {"lh700-p08", "lh700-p09"} & set(choice["holdout"] + choice["train"])
    # deterministic for the seed; another seed may choose differently but follows the same rule
    assert lc.normal_holdout_choice(meta, fraction=0.3, seed=20261007) == choice
    other = lc.normal_holdout_choice(meta, fraction=0.3, seed=1)
    assert abs(other["heldOutNormalImages"] - 16) <= 5


def test_normal_holdout_choice_refuses_when_no_combination_fits():
    meta = _meta_with_normals({1: {"20x": 50}, 2: {"20x": 1}, 3: {"40x": 1}, 4: {"40x": 1}}, {1: 3, 2: 3})
    with pytest.raises(lc.MetadataError, match="meets the rule"):
        lc.normal_holdout_choice(meta, fraction=0.3, seed=20261007, tolerance=0)


def test_config_pins_must_equal_the_rule():
    meta = _meta_with_normals({1: {"20x": 4, "40x": 4}, 2: {"20x": 4, "40x": 4}, 3: {"20x": 4, "40x": 4}, 4: {"20x": 4, "40x": 4}}, {1: 2, 2: 2})
    choice = lc.normal_holdout_choice(meta, fraction=0.5, seed=20261007)
    lc.check_config_choice(choice, {"fixedHoldoutGroups": choice["holdout"], "fixedTrainGroups": choice["train"]})
    with pytest.raises(lc.MetadataError, match="split pins differ"):
        lc.check_config_choice(choice, {"fixedHoldoutGroups": choice["train"][:2], "fixedTrainGroups": choice["holdout"]})


def _config() -> dict:
    return json.loads((Path(__file__).resolve().parents[1] / "datasets" / "lung-cancer.json").read_text(encoding="utf-8"))


def test_the_real_config_matches_the_rule_inputs():
    cfg = _config()
    hold, train = cfg["split"]["fixedHoldoutGroups"], cfg["split"]["fixedTrainGroups"]
    assert len(hold) == 4 and not set(hold) & set(train)
    # the 13 normal-tissue patients of metadata.csv, each pinned once
    assert sorted(hold + train) == [lc.group_of(p) for p in (6, 7, 11, 12, 14, 17, 21, 31, 41, 42, 43, 44, 45)]
    assert cfg["labels"]["verifiedFromData"] and cfg["group"]["verifiedFromData"]
    assert cfg["sameFrameCheck"]["required"] is True


def test_the_same_field_merges_agree_with_the_pins():
    # four fields filed under two patient_id values (2026-10-08): three found by check_same_frame.py,
    # p20+p21 by review:lung-cancer and --field-search; and the user's p14+p16 merge of 2026-10-08
    # (group.groupMerges); a merge may never join a pinned hold-out patient with a pinned training patient
    cfg = _config()
    hold, train = set(cfg["split"]["fixedHoldoutGroups"]), set(cfg["split"]["fixedTrainGroups"])
    merges = [set(m["groups"]) for m in cfg["split"]["mergeGroups"]]
    assert merges == [
        {"lh700-p05", "lh700-p06"}, {"lh700-p07", "lh700-p31"}, {"lh700-p36", "lh700-p40"}, {"lh700-p20", "lh700-p21"}, {"lh700-p14", "lh700-p16"},
    ]
    for m in merges:
        assert not (m & hold and m & train)
        assert all(g == lc.group_of(int(g[-2:])) for g in m)
    assert all(m["reason"].strip() for m in cfg["split"]["mergeGroups"])
    # the share guard is raised only as far as the largest configured merge needs (p14 + p16: 87 of 691 images)
    assert 87 / 691 < cfg["split"]["maxMergedClusterShare"] <= 0.13


def test_the_real_config_merges_p14_and_p16_by_the_users_decision_and_drops_nothing():
    cfg = _config()
    assert lc.drop_list(cfg["group"]) == {}  # the drop of aca_md_20x_9 was reversed on 2026-10-08
    merges = lc.group_merges(cfg["group"])
    assert [m["groups"] for m in merges] == [["lh700-p14", "lh700-p16"]]
    assert merges[0]["decidedOn"] == "2026-10-08" and "aca_md/aca_md_20x_9.jpg" in merges[0]["reason"]
    lc.check_group_merges(merges, cfg["split"], {lc.group_of(p) for p in range(1, 46)})
    # applied by the split: the pair is one split.mergeGroups entry; p14 is pinned to training, p16 is not pinned
    assert {"lh700-p14", "lh700-p16"} in [set(m["groups"]) for m in cfg["split"]["mergeGroups"]]
    assert "lh700-p14" in cfg["split"]["fixedTrainGroups"]
    assert "lh700-p16" not in cfg["split"]["fixedTrainGroups"] + cfg["split"]["fixedHoldoutGroups"]


def test_a_group_merge_needs_a_reason_a_date_and_a_split_entry_that_applies_it():
    good = {"groups": ["lh700-p16", "lh700-p14", "lh700-p16"], "reason": "test", "decidedOn": "2026-10-08"}
    merges = lc.group_merges({"groupMerges": [good]})
    assert merges[0]["groups"] == ["lh700-p14", "lh700-p16"]  # sorted, without repeats
    split = {"mergeGroups": [{"groups": ["lh700-p14", "lh700-p16"], "reason": "x"}], "fixedTrainGroups": ["lh700-p14"], "fixedHoldoutGroups": []}
    lc.check_group_merges(merges, split, {"lh700-p14", "lh700-p16"})
    for bad in ({**good, "groups": ["lh700-p14"]}, {**good, "reason": " "}, {**good, "decidedOn": ""}):
        with pytest.raises(lc.MetadataError, match="needs two or more groups"):
            lc.group_merges({"groupMerges": [bad]})
    with pytest.raises(lc.MetadataError, match="not lh700-pNN"):
        lc.group_merges({"groupMerges": [{**good, "groups": ["p14", "lh700-p16"]}]})
    with pytest.raises(lc.MetadataError, match="not applied"):
        lc.check_group_merges(merges, {**split, "mergeGroups": []}, {"lh700-p14", "lh700-p16"})
    with pytest.raises(lc.MetadataError, match="not applied"):  # a split entry that holds only one of the two
        lc.check_group_merges(merges, {**split, "mergeGroups": [{"groups": ["lh700-p14", "lh700-p05"]}]}, {"lh700-p14", "lh700-p16", "lh700-p05"})
    with pytest.raises(lc.MetadataError, match="not patients"):
        lc.check_group_merges(merges, split, {"lh700-p14"})
    with pytest.raises(lc.MetadataError, match="pinned hold-out"):
        lc.check_group_merges(merges, {**split, "fixedHoldoutGroups": ["lh700-p16"]}, {"lh700-p14", "lh700-p16"})
    assert lc.group_merges({}) == [] and lc.check_group_merges([], split) is None


def _probe_rows() -> tuple[list[dict], dict[str, tuple[str, str]]]:
    rows, sides = [], {}
    for i in range(100):
        y = 1 if i < 60 else 0
        path = f"images/lh700-p{i % 20:02d}/{i}.jpg"
        rows.append({
            "path": path,
            "label": y,
            "bytes": 1000 + 500 * y + i % 7,  # the saved size separates the classes on purpose
            "width": 384,
            "height": 288,
            "extra": {
                "sourceFileBytes": 900_000 + (i * 7919) % 200_000,  # unrelated to the label
                "source_width": 1600,
                "source_height": 1200,
                "source_mode": "RGB",
                "magnification": "20x" if i % 2 else "40x",
            },
        })
        cluster = f"lh700-p{i % 20:02d}"
        sides[path] = ("holdout" if i % 4 == 0 else "train", cluster)  # clusters 0, 4, 8, 12, 16 held out whole
    return rows, sides


def test_metadata_probe_scores_on_the_holdout_against_its_majority_rate():
    rows, sides = _probe_rows()
    out = lc.metadata_probe(rows, sides)
    assert out["trainImages"] == 75 and out["holdoutImages"] == 25
    assert out["holdoutMajorityRate"] == 0.6 and out["trainMajorityRate"] == 0.6
    f = out["features"]
    # one image size and mode for both classes: no information, the tree predicts the majority
    for name in ("sourceSizeAndMode", "savedSize"):
        assert f[name]["distinctValues"] == 1
        assert f[name]["holdoutAccuracy"] == out["holdoutMajorityRate"] and not f[name]["holdoutAboveMajority"]
        assert f[name]["holdoutBalancedAccuracy"] == 0.5
    # a size that separates the classes is found, and its direction comes from training
    assert f["savedFileBytes"]["holdoutAccuracy"] == 1.0 and f["savedFileBytes"]["holdoutAboveMajority"]
    assert f["savedFileBytes"]["holdoutAurocDirectionFromTrain"] == 1.0
    assert f["savedFileBytes"]["trainGroupedCvAccuracy"] == 1.0
    assert f["savedFileBytes"]["holdoutMedian|1"] > f["savedFileBytes"]["holdoutMedian|0"]


def test_the_probe_file_is_bound_and_readable_by_compute_baselines():
    import compute_baselines as cb

    rows, sides = _probe_rows()
    result = {"slug": "lung-cancer", "manifestRows": len(rows), **lc.metadata_probe(rows, sides)}
    doc = lc.probe_document(result, split_sha="a" * 64, manifest_sha="b" * 64, checked_at="2026-10-08T10:00:00+00:00")
    assert doc["splitSha256"] == "a" * 64 and doc["manifestSha256"] == "b" * 64 and doc["checkedAt"] and doc["features"] == result["features"]
    fams = cb.probe_families(doc)
    assert set(fams) == set(lc.PROBE_FEATURES)
    f = doc["features"]["savedFileBytes"]
    assert fams["savedFileBytes"]["auroc"] == max(f["holdoutTreeAuroc"], f["holdoutAurocDirectionFromTrain"])  # the higher one sets the bar
    assert "trainToHoldout" not in doc["probes"]["sourceSizeAndMode"]  # three features: no single-feature direction
    assert fams["sourceSizeAndMode"] == {"auroc": doc["features"]["sourceSizeAndMode"]["holdoutTreeAuroc"], "accuracy": doc["features"]["sourceSizeAndMode"]["holdoutAccuracy"]}
    assert cb.probe_binding(doc, "a" * 64, "b" * 64, None, 25)[0]
    assert not cb.probe_binding(doc, "c" * 64, "b" * 64, None, 25)[0]  # another split: not bound


def test_source_geometry_counts_every_manifest_row():
    rows, _ = _probe_rows()
    assert lc.source_geometry(rows) == {(1600, 1200, "RGB", 1): 60, (1600, 1200, "RGB", 0): 40}


def test_the_shift_vote_finds_a_pair_with_the_microscope_geometry():
    import numpy as np

    rng = np.random.default_rng(20261007)
    # pair 7: six correspondences of one field at 2x (p_b = 2 p_a + (10, -5)) among noise
    pa_true = rng.uniform(0, 100, size=(6, 2))
    pb_true = 2.0 * pa_true + np.array([10.0, -5.0]) + rng.normal(0, 0.5, size=(6, 2))
    pa_noise = rng.uniform(0, 384, size=(400, 2))
    pb_noise = rng.uniform(0, 384, size=(400, 2))
    pa = np.vstack([pa_true, pa_noise])
    pb = np.vstack([pb_true, pb_noise])
    pair = np.r_[np.full(6, 7), rng.integers(0, 5, size=400)]
    out = lc.vote_candidates(pa, pb, pair, scales=[0.5, 1.0, 2.0], bin_px=6.0, min_votes=5)
    assert list(out) == [7]
    votes, scale, tx, ty = out[7]
    assert votes == 6 and scale == 2.0 and abs(tx - 10) < 1 and abs(ty + 5) < 1
    assert lc.vote_candidates(pa[:0], pb[:0], pair[:0], scales=[1.0], bin_px=6.0, min_votes=1) == {}


def test_texture_r_aligns_a_2x_zoom_and_its_null_does_not():
    import cv2
    import numpy as np

    rng = np.random.default_rng(1)
    big = cv2.GaussianBlur(rng.uniform(0, 255, size=(400, 400)).astype(np.float32), (0, 0), 1.5)
    low = cv2.resize(big, (200, 200), interpolation=cv2.INTER_AREA)  # "20x": the field at half resolution
    high = big[60:260, 100:300].copy()  # "40x": part of the field at full resolution
    # high = 2 * low shifted: p_high = 2 * p_low + (-100, -60)
    r, n_px = lc.texture_r(low, high, 2.0, -100.0, -60.0)
    assert r > 0.8 and n_px > 3000
    r_null, _ = lc.texture_r(low, high, 2.0, -60.0, -60.0)
    assert abs(r_null) < 0.2
    # the other direction (40x onto 20x at scale 0.5) is turned around and gives the same r
    r_back, _ = lc.texture_r(high, low, 0.5, 50.0, 30.0)
    assert abs(r_back - r) < 1e-6
    # no overlap
    assert lc.texture_r(low, high, 2.0, 500.0, 500.0) == (None, 0)


def test_the_field_rule_needs_overlap_and_texture_far_above_its_null():
    rule = lc.FIELD_SEARCH["rule"]
    good = {"r": 0.62, "rNull": [-0.06, 0.01], "overlapPixels": 10527}
    assert lc.is_field_match(good, rule)
    assert not lc.is_field_match({**good, "overlapPixels": 2000}, rule)
    assert not lc.is_field_match({**good, "r": 0.35}, rule)
    assert not lc.is_field_match({**good, "rNull": [0.4]}, rule)  # texture that correlates anywhere is not alignment
    assert not lc.is_field_match({**good, "r": None}, rule)


DROP = {
    "member": "aca_bd/aca_bd_20x_901.jpg",
    "metadataRow": {"superclass": "aca", "subclass": "bd", "resolution": "20x", "image_id": 901, "patient_id": 1},
    "reason": "test: patient_id contradicted",
}


def test_a_drop_entry_must_name_the_file_and_the_row_it_was_written_for():
    meta = lc.parse_metadata(GOOD)
    paths = ["aca_bd/aca_bd_40x_901.jpg", "aca_bd/aca_bd_20x_901.jpg", "scc_pd/scc_pd_20x_0.jpg", "nor/nor_20x_0.jpg", "nor/nor_40x_7.jpg"]
    joined = lc.join_files(paths, meta)
    drops = lc.drop_list({"dropImages": [DROP]})
    lc.check_drop_list(drops, joined, meta)
    # the row moved to another patient, another image_id, or the file is gone: stop and look again
    for change in ({"patient_id": 2}, {"image_id": 902}, {"resolution": "40x"}):
        moved = lc.drop_list({"dropImages": [{**DROP, "metadataRow": {**DROP["metadataRow"], **change}}]})
        with pytest.raises(lc.MetadataError, match="not the row the entry was written for"):
            lc.check_drop_list(moved, joined, meta)
    with pytest.raises(lc.MetadataError, match="not an image of the pinned revision"):
        lc.check_drop_list(lc.drop_list({"dropImages": [{**DROP, "member": "aca_bd/aca_bd_20x_5.jpg"}]}), joined, meta)
    # an entry without a reason or without the full row, or a repeated member, is refused
    with pytest.raises(lc.MetadataError, match="needs member, reason and metadataRow"):
        lc.drop_list({"dropImages": [{**DROP, "reason": " "}]})
    with pytest.raises(lc.MetadataError, match="needs member, reason and metadataRow"):
        lc.drop_list({"dropImages": [{**DROP, "metadataRow": {"superclass": "aca"}}]})
    with pytest.raises(lc.MetadataError, match="twice"):
        lc.drop_list({"dropImages": [DROP, DROP]})
    assert lc.drop_list({}) == {}


def _manifest_line(path: str, member: str, group: str, label: int, extra: dict) -> str:
    import csv
    import io

    buf = io.StringIO()
    csv.writer(buf, lineterminator="\n").writerow([path, f"marlygotti/lunghist700@6c07def17159:{member}", group, label, "s", "p", 384, 288, "RGB", 10, json.dumps(extra, sort_keys=True, separators=(",", ":"))])
    return buf.getvalue()


def test_a_resumed_run_takes_dropped_rows_out_and_keeps_every_other_line(tmp_path):
    from imaging_process import MANIFEST_COLUMNS

    keep_extra = {"tissueClass": "nor", "magnification": "20x", "imageId": 0, "patientId": 2, "source": "lunghist700"}
    drop_extra = {"tissueClass": "aca_bd", "magnification": "20x", "imageId": 901, "patientId": 1, "source": "lunghist700"}
    keep = _manifest_line("images/lh700-p02/20x_aaaaaaaaaaaa.jpg", "nor/nor_20x_0.jpg", "lh700-p02", 0, keep_extra)
    drop = _manifest_line("images/lh700-p01/20x_bbbbbbbbbbbb.jpg", DROP["member"], "lh700-p01", 1, drop_extra)
    manifest = tmp_path / "manifest.csv"
    original = ",".join(MANIFEST_COLUMNS) + "\n" + keep + drop + keep.replace("aaaa", "cccc")
    manifest.write_bytes(original.encode("utf-8"))
    img = tmp_path / "images" / "lh700-p01" / "20x_bbbbbbbbbbbb.jpg"
    img.parent.mkdir(parents=True)
    img.write_bytes(b"jpeg")
    drops = lc.drop_list({"dropImages": [DROP]})

    removed = lc.prune_dropped_rows(manifest, drops)
    assert removed == [{"path": "images/lh700-p01/20x_bbbbbbbbbbbb.jpg", "member": DROP["member"], "movedTo": "dropped/images/lh700-p01/20x_bbbbbbbbbbbb.jpg"}]
    assert manifest.read_bytes() == original.replace(drop, "").encode("utf-8")  # every other line byte for byte
    assert not img.exists() and (tmp_path / "dropped" / "images" / "lh700-p01" / "20x_bbbbbbbbbbbb.jpg").read_bytes() == b"jpeg"
    # a second run finds nothing to take out
    assert lc.prune_dropped_rows(manifest, drops) == []

    # a row whose own metadata disagrees with the entry stops it, and nothing changes
    wrong = _manifest_line("images/lh700-p01/20x_bbbbbbbbbbbb.jpg", DROP["member"], "lh700-p01", 1, {**drop_extra, "imageId": 5})
    manifest.write_bytes((original.replace(drop, wrong)).encode("utf-8"))
    with pytest.raises(lc.MetadataError, match="not the dropImages entry"):
        lc.prune_dropped_rows(manifest, drops)
    assert manifest.read_bytes() == original.replace(drop, wrong).encode("utf-8")
    assert lc.prune_dropped_rows(tmp_path / "missing.csv", drops) == []

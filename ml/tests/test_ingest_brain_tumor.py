"""The BraTS-TCGA adapter's label, group and slicing logic (ml/scripts/ingest/brain-tumor.py) on synthetic rows.

No network and no data root: only the pure functions (and load_pair on tiny NIfTI files
written to tmp_path) are exercised.
"""
from __future__ import annotations

import importlib.util
import json
from pathlib import Path

import numpy as np
import pytest

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "ingest" / "brain-tumor.py"
_spec = importlib.util.spec_from_file_location("ingest_brain_tumor", SCRIPT)
bt = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(bt)


def record(pid: str, cohort: str, date: str = "1998.10.30", corrected: bool = True, **override) -> dict:
    base = f"dataset/{cohort}/{pid}/{pid}_{date}"
    r = {
        "patient_id": pid,
        "cohort": cohort,
        "split": "train",
        "image_t1": f"{base}_t1.nii.gz",
        "image_t1gd": f"{base}_t1Gd.nii.gz",
        "image_t2": f"{base}_t2.nii.gz",
        "image_flair": f"{base}_flair.nii.gz",
        "mask_glistrboost": f"{base}_GlistrBoost.nii.gz",
        "mask_manually_corrected": f"{base}_GlistrBoost_ManuallyCorrected.nii.gz" if corrected else None,
        "gt_tier": "manually_corrected" if corrected else "glistrboost_auto",
    }
    r["mask"] = r["mask_manually_corrected"] or r["mask_glistrboost"]
    r.update(override)
    return r


def jsonl(*records: dict) -> str:
    return "".join(json.dumps(r) + "\n" for r in records)


GOOD = jsonl(
    record("TCGA-DU-A5TY", "lgg", "1997.07.09", corrected=False),
    record("TCGA-02-0006", "gbm", "1996.08.23"),
    record("TCGA-CS-4942", "lgg", "1997.02.22"),
    record("TCGA-02-0070", "gbm", "2000.07.10", corrected=False),
)


def test_groups_are_the_patient_barcode_and_the_mask_follows_the_readme_rule():
    pts = bt.parse_train_jsonl(GOOD)
    assert [p["patient"] for p in pts] == ["TCGA-02-0006", "TCGA-02-0070", "TCGA-CS-4942", "TCGA-DU-A5TY"]
    assert all(p["group"] == p["patient"] for p in pts)
    by = {p["patient"]: p for p in pts}
    # the manually corrected mask when there is one, else the automated GlistrBoost mask
    assert by["TCGA-02-0006"]["mask"].endswith("_GlistrBoost_ManuallyCorrected.nii.gz") and by["TCGA-02-0006"]["tier"] == "manually_corrected"
    assert by["TCGA-02-0070"]["mask"].endswith("_2000.07.10_GlistrBoost.nii.gz") and by["TCGA-02-0070"]["tier"] == "glistrboost_auto"
    assert by["TCGA-DU-A5TY"]["cohort"] == "lgg" and by["TCGA-DU-A5TY"]["site"] == "DU" and by["TCGA-02-0006"]["site"] == "02"
    s = bt.summarise(pts)
    assert s["patients"] == 4 and s["byCohort"] == {"gbm": 2, "lgg": 2}
    assert s["byTierAndCohort"] == {"glistrboost_auto|gbm": 1, "glistrboost_auto|lgg": 1, "manually_corrected|gbm": 1, "manually_corrected|lgg": 1}


def test_the_repository_tree_must_hold_every_file_the_records_name():
    pts = bt.parse_train_jsonl(GOOD)
    tree = {p[k] for p in pts for k in ("flair", "mask")} | {json.loads(line)["mask_glistrboost"] for line in GOOD.splitlines()}
    assert len(bt.parse_train_jsonl(GOOD, tree)) == 4
    missing = set(tree) - {pts[0]["flair"]}
    with pytest.raises(bt.MetadataError, match="not in the repository tree"):
        bt.parse_train_jsonl(GOOD, missing)


@pytest.mark.parametrize(
    "bad, message",
    [
        (record("TCGA-02-0006", "gbm") | {"patient_id": "02-0006"}, "TCGA barcode"),
        (record("TCGA-02-0006", "astro"), "neither gbm nor lgg"),
        (record("TCGA-02-0006", "gbm", gt_tier="consensus"), "gt_tier"),
        # FLAIR filed under another cohort's folder
        (record("TCGA-02-0006", "gbm", image_flair="dataset/lgg/TCGA-02-0006/TCGA-02-0006_1996.08.23_flair.nii.gz"), "not under dataset/gbm/TCGA-02-0006/"),
        # FLAIR of another patient
        (record("TCGA-02-0006", "gbm", image_flair="dataset/gbm/TCGA-02-0006/TCGA-02-0009_1996.08.23_flair.nii.gz"), "patient's name"),
        # the automated mask chosen although a corrected one exists
        (record("TCGA-02-0006", "gbm") | {"mask": "dataset/gbm/TCGA-02-0006/TCGA-02-0006_1998.10.30_GlistrBoost.nii.gz"}, "corrected mask"),
        # gt_tier that disagrees with the chosen mask
        (record("TCGA-02-0006", "gbm", gt_tier="glistrboost_auto"), "disagrees"),
        # files of two scan dates
        (record("TCGA-02-0006", "gbm", image_flair="dataset/gbm/TCGA-02-0006/TCGA-02-0006_1999.01.01_flair.nii.gz"), "scan dates"),
        (record("TCGA-02-0006", "gbm", image_flair="dataset/gbm/TCGA-02-0006/TCGA-02-0006_1998.10.30_t2.nii.gz"), "flair"),
    ],
)
def test_metadata_that_contradicts_the_plan_stops_the_ingest(bad, message):
    with pytest.raises(bt.MetadataError, match=message):
        bt.parse_train_jsonl(jsonl(record("TCGA-CS-4942", "lgg"), bad))


def test_a_patient_listed_twice_stops_the_ingest():
    with pytest.raises(bt.MetadataError, match="appears twice"):
        bt.parse_train_jsonl(jsonl(record("TCGA-02-0006", "gbm"), record("TCGA-02-0006", "gbm")))
    with pytest.raises(bt.MetadataError, match="no records"):
        bt.parse_train_jsonl("\n")


def test_expected_counts_are_enforced():
    s = bt.summarise(bt.parse_train_jsonl(GOOD))
    bt.check_expected(s, {"patients": 4, "gbmPatients": 2, "lggPatients": 2, "manuallyCorrectedMasks": 2, "automatedMasks": 2, "holdoutSlices": 1500})
    with pytest.raises(bt.MetadataError, match="lggPatients"):
        bt.check_expected(s, {"lggPatients": 65})


def test_slice_label_positive_at_50_negative_at_0_dropped_between():
    assert bt.slice_label(0) == 0
    assert bt.slice_label(50) == 1 and bt.slice_label(10_000) == 1
    assert bt.slice_label(1) is None and bt.slice_label(49) is None
    assert bt.slice_label(5, min_pixels=5) == 1
    with pytest.raises(ValueError):
        bt.slice_label(-1)


def test_mask_values_must_be_the_brats_labels():
    assert bt.check_mask_values(np.array([0, 1, 2, 4, 4], dtype=np.uint8)) == [0, 1, 2, 4]
    assert bt.check_mask_values(np.zeros(3)) == [0]
    with pytest.raises(bt.MetadataError, match=r"\[3\]"):
        bt.check_mask_values(np.array([0, 1, 3]))
    with pytest.raises(bt.MetadataError, match="non-integer"):
        bt.check_mask_values(np.array([0.0, 0.5]))


def synthetic(n: int = 31) -> tuple[np.ndarray, np.ndarray]:
    """A 12 x 12 x n FLAIR (brain = central 8 x 8 square) and a mask with chosen tumour areas per slice."""
    flair = np.zeros((12, 12, n), dtype=np.float32)
    flair[2:10, 2:10, :] = 100.0
    mask = np.zeros((12, 12, n), dtype=np.uint8)
    return flair, mask


def test_plan_slices_takes_the_central_band_every_third_slice_and_labels_from_the_mask():
    flair, mask = synthetic(31)  # positions i / 30 in 0.2..0.8 -> 6..24, every third: 6, 9, ..., 24
    mask[2:9, 2:9, 9] = 2  # 49 voxels: dropped
    mask[2:9, 2:10, 12] = 4  # 56 voxels: positive
    mask[2:4, 2:4, 15] = 1  # 4 voxels: dropped
    mask[2:10, 2:10, 3] = 2  # outside the band: never read
    flair[:, :, 21] = 0  # no brain on this slice
    plan = bt.plan_slices(flair, mask, min_pixels=50)
    assert [s["z"] for s in plan] == [6, 9, 12, 15, 18, 21, 24]
    by = {s["z"]: s for s in plan}
    assert by[6]["label"] == 0 and by[18]["label"] == 0 and by[24]["label"] == 0
    assert by[12]["label"] == 1 and by[12]["tumourPixels"] == 56 and by[12]["maskPixels"] == {"1": 0, "2": 0, "4": 56}
    assert by[9]["label"] is None and "too few" in by[9]["drop"]
    assert by[15]["label"] is None and by[15]["tumourPixels"] == 4
    assert by[21]["label"] is None and by[21]["drop"] == "no brain voxels on the slice"
    assert by[12]["relZ"] == 0.4 and by[12]["brainPixels"] == 64
    with pytest.raises(ValueError):
        bt.plan_slices(flair, mask[:, :, :-1])


def test_alignment_flags_a_mask_outside_the_brain_or_darker_than_its_z_mirror():
    flair, mask = synthetic(10)
    flair[4:7, 4:7, 5] = 300.0  # FLAIR-bright lesion
    mask[4:7, 4:7, 5] = 2
    ok = bt.alignment(flair, mask)
    assert ok["linesUp"] and ok["outsideBrainShare"] == 0 and ok["flairContrast"] > ok["flairContrastZFlipped"] and ok["tumourVoxels"] == 9
    outside = mask.copy()
    outside[0:2, 0:2, 5] = 2  # 4 of 13 voxels on zero FLAIR
    assert not bt.alignment(flair, outside)["linesUp"]
    dark = np.zeros_like(mask)
    dark[2:4, 2:4, 1] = 2  # on dark tissue; its z-mirror (z = 8) is ordinary brain
    flair[2:4, 2:4, 1] = 50.0
    r = bt.alignment(flair, dark)
    assert not r["linesUp"] and "z-mirror" in r["why"]
    assert bt.alignment(flair, np.zeros_like(mask))["linesUp"] is False


def test_alignment_keeps_a_cystic_tumour_whose_dark_core_pulls_the_mean_down():
    """TCGA-DU-5872: contrast 1.042 against the brain, 1.006 for its z-mirror; the mask is on the lesion."""
    flair, mask = synthetic(10)
    flair[3:9, 3:9, 2:5] = 140.0  # bright rim (edema); mask mean 104.4 against a brain mean of 100.75
    flair[4:8, 4:8, 2:5] = 60.0  # dark cystic core
    mask[3:9, 3:9, 2:5] = 2
    mask[4:8, 4:8, 2:5] = 1
    r = bt.alignment(flair, mask)
    assert r["flairContrast"] < 1.05 and r["flairContrast"] > r["flairContrastZFlipped"]
    assert r["linesUp"] and r["why"] == ""


def test_load_pair_takes_geometry_from_the_flair(tmp_path):
    nib = pytest.importorskip("nibabel")
    flair = np.zeros((6, 7, 8), dtype=np.int16)
    flair[1:5, 1:6, :] = 10
    flair[2, 3, 6] = 99  # a marker voxel
    mask = np.zeros((6, 7, 8), dtype=np.uint8)
    mask[2, 3, 6] = 4
    lps = np.diag([-1.0, -1.0, 1.0, 1.0])  # an LPS image header
    nib.save(nib.Nifti1Image(flair, lps), str(tmp_path / "f.nii.gz"))
    # the mask header says RAS: read with its own header it would be flipped in x and y
    nib.save(nib.Nifti1Image(mask, np.eye(4)), str(tmp_path / "m.nii.gz"))
    f, m, facts = bt.load_pair(tmp_path / "f.nii.gz", tmp_path / "m.nii.gz")
    assert f.shape == m.shape == (6, 7, 8)
    assert not facts["maskAffineMatchesFlair"] and facts["flairAxcodes"] == "LPS" and facts["maskAxcodes"] == "RAS"
    # the marker voxel and the mask voxel stay on top of each other
    assert np.argwhere(m == 4).tolist() == np.argwhere(f == 99).tolist()
    nib.save(nib.Nifti1Image(mask[:, :, :-1], np.eye(4)), str(tmp_path / "short.nii.gz"))
    with pytest.raises(bt.PatientProblem, match="differ"):
        bt.load_pair(tmp_path / "f.nii.gz", tmp_path / "short.nii.gz")


def test_volume_fingerprints_find_a_copy_and_keep_distinct_volumes_apart():
    rng = np.random.default_rng(0)
    a = rng.random((40, 40, 32)).astype(np.float32) * 100
    b = rng.random((40, 40, 32)).astype(np.float32) * 100
    fa, fb = bt.fingerprint(a, (0, 100), grid=(4, 4, 4)), bt.fingerprint(b, (0, 100), grid=(4, 4, 4))
    assert fa.shape == (4, 4, 4)
    fc = bt.fingerprint(a * 2 + 5, (5, 205), grid=(4, 4, 4))  # the same scan, rescaled
    r = bt.volume_correlations({"TCGA-A": fa, "TCGA-B": fb, "TCGA-C": fc})
    assert r["pairs"] == 3 and r["top"][0]["a"] == "TCGA-A" and r["top"][0]["b"] == "TCGA-C" and r["top"][0]["r"] > 0.999
    assert max(p["r"] for p in r["top"] if "TCGA-B" in (p["a"], p["b"])) < 0.9


def test_removing_the_shared_template_separates_a_copy_from_look_alikes():
    rng = np.random.default_rng(1)
    template = rng.random(512) * 10  # the anatomy every patient shares
    prints = {f"TCGA-P{i}": template + rng.normal(0, 1, 512) for i in range(6)}
    prints["TCGA-Q0"] = prints["TCGA-P3"] * 1.0  # one scan under a second barcode
    raw = bt.volume_correlations(prints, top=30)
    assert min(p["r"] for p in raw["top"]) > 0.8  # raw, look-alikes (about 0.89 here) sit close to the copy
    res = bt.volume_correlations(prints, top=30, remove_template=True)
    assert res["top"][0]["a"] == "TCGA-P3" and res["top"][0]["b"] == "TCGA-Q0" and res["top"][0]["r"] > 0.99
    assert res["top"][1]["r"] < 0.5


def test_volume_suspects_need_a_recorded_review():
    s = [{"a": "TCGA-08-0520", "b": "TCGA-19-0963", "r": 0.92}]
    assert bt.volume_verdict([], []) == "no duplicate volume"
    assert bt.volume_verdict(s, []) == "review the suspects"
    ok = [{"a": "TCGA-19-0963", "b": "TCGA-08-0520", "verdict": "different patients"}]  # either order
    assert bt.volume_verdict(s, ok).startswith("no duplicate volume (1 suspect")
    assert bt.volume_verdict(s, [{**ok[0], "verdict": "same patient"}]) == "duplicate volume"
    with pytest.raises(bt.MetadataError):
        bt.volume_verdict(s, [{"a": "TCGA-08-0520", "b": "TCGA-19-0963", "verdict": "probably fine"}])


def test_z_matched_auroc_gives_position_alone_one_half():
    # The class mix changes with the level, so a score that only follows the level ranks well
    # over all slices but scores exactly 0.5 when slices are compared within their level.
    z = np.array([31] * 10 + [70] * 10)
    y = np.array([1, 1] + [0] * 8 + [1] * 9 + [0])
    by_level = np.where(z == 70, 0.9, 0.1)
    from sklearn.metrics import roc_auc_score

    assert roc_auc_score(y, by_level) > 0.8
    r = bt.z_matched_auroc(y, by_level, z)
    assert r == {"auroc": 0.5, "levels": 2, "pairs": 2 * 8 + 9 * 1}
    # a score that ranks within each level is still seen
    within = np.where(y == 1, 0.6, 0.4) + np.where(z == 70, 1.0, 0.0)
    assert bt.z_matched_auroc(y, within, z)["auroc"] == 1.0
    # a level with one class carries no pair and is skipped
    z3 = np.append(z, [121, 121])
    assert bt.z_matched_auroc(np.append(y, [1, 1]), np.append(within, [0.0, 0.0]), z3) == {"auroc": 1.0, "levels": 2, "pairs": 25}
    assert bt.z_matched_auroc([1, 1], [0.2, 0.3], [5, 6])["auroc"] is None


def test_edge_negatives_lists_empty_slices_next_to_the_annotated_tumour():
    rows = [
        {"path": "a/z030.png", "group": "A", "label": 0, "z": 30},  # 2 past the low end
        {"path": "a/z031.png", "group": "A", "label": 0, "z": 31},  # 1 past
        {"path": "a/z040.png", "group": "A", "label": 1, "z": 40},  # positive: never listed
        {"path": "a/z060.png", "group": "A", "label": 0, "z": 60},  # inside the range: a gap of the mask
        {"path": "a/z083.png", "group": "A", "label": 0, "z": 83},  # 3 past the high end
        {"path": "a/z084.png", "group": "A", "label": 0, "z": 84},  # 4 past: an ordinary negative
        {"path": "b/z050.png", "group": "B", "label": 0, "z": 50},  # patient without a tumour range
    ]
    r = bt.edge_negatives(rows, {"A": [32, 80], "B": None})
    assert r["margin"] == bt.EDGE_MM == 3
    assert r["insideTumourZRange"] == ["a/z060.png"]
    assert r["pastTumourZRange"] == {"1": ["a/z031.png"], "2": ["a/z030.png"], "3": ["a/z083.png"]}
    assert bt.edge_negatives(rows, {"A": [32, 80]}, margin=4)["pastTumourZRange"]["4"] == ["a/z084.png"]


def test_the_probe_needs_a_clean_volume_check_over_every_patient():
    groups = {"TCGA-02-0006", "TCGA-CS-4942"}
    clean = {"verdict": "no duplicate volume (1 suspect pair(s) reviewed as different patients)", "patients": 2}
    bt.require_clean_volume_check(clean, groups)
    with pytest.raises(bt.MetadataError, match="missing"):
        bt.require_clean_volume_check(None, groups)
    for verdict in ("review the suspects", "duplicate volume"):
        with pytest.raises(bt.MetadataError, match="merge or review"):
            bt.require_clean_volume_check({**clean, "verdict": verdict}, groups)
    with pytest.raises(bt.MetadataError, match="covers 2 patients"):
        bt.require_clean_volume_check(clean, groups | {"TCGA-DU-5872"})


def test_the_config_records_the_split_decision_and_the_caveats():
    cfg = json.loads((Path(__file__).resolve().parents[1] / "datasets" / "brain-tumor.json").read_text(encoding="utf-8"))
    split = cfg["split"]
    # -1: no pHash merge (template-registered MRI); the volume check stands in for it
    assert split["nearDuplicateMaxDistance"] == -1 and "volume" in split["nearDuplicateNote"]
    assert split["maxMergedClusterShare"] == 0.05 and split["holdoutFraction"] == 0.3 and split["stratifyByExtra"] == ["cohort"]
    assert cfg["splitStatus"].startswith("split on 2026-10-08")
    reviewed = cfg["volumeDuplicateCheck"]["reviewed"]
    assert bt.volume_verdict([{"a": r["a"], "b": r["b"], "r": 0.92} for r in reviewed], reviewed).startswith(bt.NO_DUPLICATE_VOLUME)
    # the position cue is stated, not denied
    assert "cannot give the class away;" not in cfg["cleaning"][0] and "does not" in cfg["cleaning"][0]
    assert "z-matched" in cfg["shortcutBaselines"]["readThis"] and cfg["shortcutBaselines"]["command"] == "python ml/scripts/ingest/brain-tumor.py --probe"
    assert "edgeNegatives" in cfg["labelQualityCaveats"]["listedIn"]
    assert "Consequence" in cfg["processing"]["windowNote"]


def test_processing_order_is_fixed_and_complete():
    pts = bt.parse_train_jsonl(GOOD)
    one, two = bt.processing_order(pts), bt.processing_order(list(reversed(pts)))
    assert [p["patient"] for p in one] == [p["patient"] for p in two]
    assert sorted(p["patient"] for p in one) == sorted(p["patient"] for p in pts)

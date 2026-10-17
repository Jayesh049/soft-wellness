"""The ODIR adapter's label, group and cleaning logic (ml/scripts/ingest/cataract.py) on synthetic rows.

No network and no data root: only the pure functions are exercised.
"""
from __future__ import annotations

import importlib.util
import json
from pathlib import Path

import numpy as np
import pytest
from PIL import Image

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "ingest" / "cataract.py"
_spec = importlib.util.spec_from_file_location("ingest_cataract", SCRIPT)
ct = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(ct)


def row(n: int, pid: int, eye: str, code: int, *, age: int = 60, sex: str = "female", label: str | None = None, path: str | None = None) -> dict:
    return {
        "row": n,
        "pid": pid,
        "age": age,
        "sex": sex,
        "label": ct.LABEL_TEXT.get(code, "unknown") if label is None else label,
        "code": code,
        "path": path if path is not None else f"{pid}_{eye}.jpg",
    }


GOOD = [
    row(0, 0, "right", 0),
    row(1, 1, "right", 0, age=57, sex="male"),
    row(2, 2, "right", 2, age=42, sex="male"),
    row(3, 0, "left", 3),
    row(4, 1, "left", 0, age=57, sex="male"),
    row(5, 3, "left", 3, age=66, sex="male"),
    row(6, 4, "left", 7, age=53, sex="male"),
]


def test_the_label_mapping_is_the_one_the_data_shows():
    assert ct.CATARACT_LABELS == {3: 1, 0: 0} and ct.POOL_LABELS == {2: 1, 0: 0}
    assert (ct.LABEL_TEXT[3], ct.LABEL_TEXT[0], ct.LABEL_TEXT[2]) == ("cataract", "normal", "glaucoma")
    assert sorted(ct.LABEL_TEXT) == list(range(8)) and len(set(ct.LABEL_TEXT.values())) == 8
    # what each row becomes: cataract slug, glaucoma pool, or dropped (None)
    assert [ct.CATARACT_LABELS.get(r["code"]) for r in GOOD] == [0, 0, None, 1, 0, 1, None]
    assert [ct.POOL_LABELS.get(r["code"]) for r in GOOD] == [0, 0, 1, None, 0, None, None]


def test_counts_and_eye_structure_come_from_the_rows():
    summary = ct.check_rows(GOOD)
    assert summary["rows"] == 7 and summary["patients"] == 5 and summary["patientsWithBothEyes"] == 2
    assert summary["eyesByCode"] == {"0": 3, "2": 1, "3": 2, "7": 1}
    assert summary["patientsByCode"] == {"0": 2, "2": 1, "3": 2, "7": 1}
    assert summary["eyeCount"] == {"left": 4, "right": 3}
    ct.check_expected(summary, {"rows": 7, "cataractEyes": 2, "normalEyes": 3, "glaucomaEyes": 1, "cataractPatients": 2, "normalPatients": 2})
    with pytest.raises(ct.MetadataError, match="counts differ"):
        ct.check_expected(summary, {"rows": 6392, "cataractEyes": 293})


@pytest.mark.parametrize(
    "bad, message",
    [
        (row(9, 9, "left", 3, label="normal"), "expected 'cataract'"),
        (row(9, 9, "left", 0, label="cataract"), "expected 'normal'"),
        (row(9, 9, "left", 8, label="other"), "label_code 8"),
        (row(9, 9, "left", 3, path="9_left.png"), "is not <patient_id>"),
        (row(9, 9, "left", 3, path="9.jpg"), "is not <patient_id>"),
        ({**row(9, 9, "left", 3), "path": None}, "is not <patient_id>"),
        (row(9, 9, "left", 3, path="8_left.jpg"), "does not belong to patient_id 9"),
    ],
)
def test_contradictions_stop_the_ingest(bad, message):
    with pytest.raises(ct.MetadataError, match=message):
        ct.check_rows(GOOD + [bad])


def test_two_images_of_one_eye_or_two_ages_for_one_patient_stop_the_ingest():
    with pytest.raises(ct.MetadataError, match="appears twice"):
        ct.check_rows(GOOD + [row(9, 0, "right", 0)])
    with pytest.raises(ct.MetadataError, match="different age or sex"):
        ct.check_rows(GOOD + [row(9, 2, "left", 0, age=43, sex="male")])
    with pytest.raises(ct.MetadataError, match="different age or sex"):
        ct.check_rows(GOOD + [row(9, 2, "left", 0, age=42, sex="female")])


def test_a_light_background_is_found_whatever_the_label():
    dark = np.zeros((128, 128), np.float32)
    dark[20:108, 20:108] = 150  # a fundus on black
    assert not ct.light_frame(dark)
    light = dark.copy()
    light[:24, -24:] = 255  # one white corner (the white-background capture format)
    assert ct.light_frame(light)
    faint = dark.copy()
    faint[:24, :24] = 30  # dark grey noise stays below the limit
    assert not ct.light_frame(faint)


def _photo(seed: int) -> Image.Image:
    rng = np.random.default_rng(seed)
    base = rng.uniform(0, 255, size=(8, 8, 3)).astype(np.uint8)
    return Image.fromarray(base).resize((128, 128), Image.Resampling.BICUBIC)


def _stack(images: list[Image.Image]) -> tuple[np.ndarray, np.ndarray]:
    ph = np.array([ct.phash_variants(im) for im in images], dtype=np.uint64)
    th = np.stack([ct.thumbnails(im) for im in images])
    return ph, th


def test_the_pixel_test_finds_copies_in_any_orientation_and_not_look_alikes():
    a = _photo(1)
    a_mirrored = a.transpose(Image.Transpose.FLIP_LEFT_RIGHT)  # the same photograph, mirrored
    a_brighter = Image.fromarray(np.clip(np.asarray(a, np.int16) + 40, 0, 255).astype(np.uint8))  # 40 grey levels off: not a copy
    b = _photo(2)
    ph, th = _stack([a, b, a_mirrored, a_brighter])
    pairs = ct.find_copies(ph, th, max_bits=64)
    assert [(i, j) for i, j, _ in pairs] == [(0, 2)]
    assert pairs[0][2] <= ct.COPY_MAX_MAD
    # the pHash prefilter: with no candidate pair nothing is compared
    assert ct.find_copies(ph[[0, 1]], th[[0, 1]], max_bits=0) == []


def test_copies_keep_one_eye_and_merge_the_patients_they_link():
    meta = [
        {"pid": 3185, "eye": "right", "code": 0},  # 0
        {"pid": 2487, "eye": "right", "code": 0},  # 1: the same photograph as 0
        {"pid": 3185, "eye": "left", "code": 0},  # 2
        {"pid": 2487, "eye": "left", "code": 0},  # 3: the same photograph as 2
        {"pid": 10, "eye": "right", "code": 3},  # 4
        {"pid": 11, "eye": "left", "code": 0},  # 5: the same photograph as 4, another label
        {"pid": 11, "eye": "right", "code": 0},  # 6
        {"pid": 12, "eye": "left", "code": 3},  # 7
    ]
    keep, dropped, group_of, sets = ct.link_copies(meta, [(0, 1, 0.1), (2, 3, 0.2), (4, 5, 0.3)])
    assert keep == [6, 7, 1, 3]  # ordered by patient id, right eye before left
    assert dropped == {0: ct.DROP_COPY, 2: ct.DROP_COPY, 4: ct.DROP_COPY_CONFLICT, 5: ct.DROP_COPY_CONFLICT}
    assert group_of[0] == group_of[1] == group_of[2] == group_of[3] == "odir-p2487+p3185"
    # the linked patients' other eyes follow the merged group, also when the set was dropped
    assert group_of[4] == group_of[5] == group_of[6] == "odir-p0010+p0011"
    assert group_of[7] == "odir-p0012"
    assert sets == [[4, 5], [1, 0], [3, 2]]


def test_no_copies_means_one_group_per_patient_with_both_eyes_together():
    meta = [{"pid": 5, "eye": "right", "code": 0}, {"pid": 5, "eye": "left", "code": 3}, {"pid": 6, "eye": "left", "code": 0}]
    keep, dropped, group_of, sets = ct.link_copies(meta, [])
    assert keep == [0, 1, 2] and dropped == {} and sets == []
    assert group_of == {0: "odir-p0005", 1: "odir-p0005", 2: "odir-p0006"}


def _fundus(seed: int, side: int = 384) -> Image.Image:
    """A synthetic fundus: an orange disc on black with a random tree of dark lines (vessels)."""
    from PIL import ImageDraw, ImageFilter

    rng = np.random.default_rng(seed)
    im = Image.new("RGB", (side, side), "black")
    d = ImageDraw.Draw(im)
    d.ellipse((4, 4, side - 5, side - 5), fill=(200, 110, 60))
    for _ in range(14):
        x, y = rng.uniform(side * 0.2, side * 0.8, size=2)
        pts = [(x, y)]
        for _ in range(6):
            x, y = x + rng.normal(0, 30), y + rng.normal(0, 30)
            pts.append((x, y))
        d.line(pts, fill=(120, 40, 30), width=int(rng.integers(2, 5)))
    return im.filter(ImageFilter.GaussianBlur(1))


def _recolour_and_shift(im: Image.Image, dy: int, dx: int) -> Image.Image:
    """The same photograph under another tone curve and white balance, moved a few pixels, saved as JPEG."""
    a = np.asarray(im, dtype=np.float32) / 255.0
    a = np.clip((a**0.7) * np.array([0.8, 1.1, 1.3]), 0, 1)
    a = np.roll(np.roll(a, dy, 0), dx, 1)
    buf = __import__("io").BytesIO()
    Image.fromarray((a * 255).astype(np.uint8)).save(buf, format="JPEG", quality=90)
    return Image.open(buf).convert("RGB")


def test_vessel_maps_are_label_free_disc_high_passes():
    h = ct.vessel_map(_fundus(1))
    assert h.shape == (ct.VESSEL_SIDE, ct.VESSEL_SIDE) and h.dtype == np.float32
    assert not h[~ct.VESSEL_MASK].any() and abs(float(h[ct.VESSEL_MASK].mean())) < 1e-4
    assert ct.vessel_map(_fundus(1), 1.05).shape == ct.vessel_map(_fundus(1), 0.95).shape == h.shape
    flat = Image.new("RGB", (384, 384), (200, 110, 60))
    assert ct.vessel_energy(ct.vessel_map(flat)) < ct.LOW_STRUCTURE_ENERGY < ct.vessel_energy(h)


def test_the_same_eye_search_finds_recoloured_moved_mirrored_and_zoomed_copies():
    a = _fundus(1)
    images = [
        a,
        _recolour_and_shift(a, 5, -4),  # the review's case: same photograph, other colours, a few px off
        _fundus(2),  # another eye
        a.transpose(Image.Transpose.FLIP_LEFT_RIGHT),  # mirrored copy
        a.resize((403, 403), Image.Resampling.LANCZOS).crop((10, 10, 394, 394)),  # zoomed 1.05 about the centre
        _fundus(3),
    ]
    scores, energy = ct.same_eye_scores(lambda k: images[k].copy(), len(images))
    assert np.allclose(scores, scores.T) and (np.diag(scores) == -1).all()
    for j in (1, 3, 4):
        assert scores[0, j] >= ct.SAME_EYE_REVIEW_R, (j, scores[0, j])
    for i, j in ((0, 2), (0, 5), (2, 5)):
        assert scores[i, j] < 0.3, (i, j, scores[i, j])
    # The thumbnail test of the first ingest does not see the recoloured copy.
    ph, th = _stack([images[0], images[1]])
    assert ct.find_copies(ph, th, max_bits=64) == []


def test_review_candidates_are_pairs_of_two_groups_at_or_above_the_bar():
    s = np.full((4, 4), 0.1, dtype=np.float32)
    s[0, 1] = s[1, 0] = 0.9  # same group: not a candidate
    s[0, 2] = s[2, 0] = 0.55  # at the bar
    s[1, 3] = s[3, 1] = 0.5499
    names = ["9_left.jpg", "10_left.jpg", "3_right.jpg", "4_right.jpg"]
    got = ct.review_candidates(s, names, ["g1", "g1", "g2", "g3"])
    assert got == [{"a": "3_right.jpg", "b": "9_left.jpg", "r": 0.55}]


def test_reviews_decide_and_a_missing_verdict_is_reported():
    cands = [{"a": "1_left.jpg", "b": "2_left.jpg", "r": 0.8}, {"a": "3_left.jpg", "b": "4_left.jpg", "r": 0.7}, {"a": "5_left.jpg", "b": "6_left.jpg", "r": 0.6}]
    reviewed = [
        {"a": "2_left.jpg", "b": "1_left.jpg", "verdict": "same eye"},  # order does not matter
        {"a": "3_left.jpg", "b": "4_left.jpg", "verdict": "different eyes"},
        {"a": "7_left.jpg", "b": "8_left.jpg", "verdict": "different eyes"},  # not reached: ignored
    ]
    same, different, unreviewed = ct.apply_reviews(cands, reviewed)
    assert [(c["a"], c["b"]) for c in same] == [("1_left.jpg", "2_left.jpg")]
    assert [(c["a"], c["b"]) for c in different] == [("3_left.jpg", "4_left.jpg")]
    assert [(c["a"], c["b"], c["verdict"]) for c in unreviewed] == [("5_left.jpg", "6_left.jpg", None)]
    with pytest.raises(ct.MetadataError, match="verdict"):
        ct.apply_reviews(cands, [{"a": "1_left.jpg", "b": "2_left.jpg", "verdict": "probably"}])


def test_same_eye_pairs_link_like_copies_under_their_own_reasons():
    meta = [
        {"pid": 2365, "eye": "left", "code": 0},  # 0
        {"pid": 3047, "eye": "left", "code": 0},  # 1: the same eye as 0
        {"pid": 3047, "eye": "right", "code": 0},  # 2
        {"pid": 1309, "eye": "left", "code": 2},  # 3: the same eye as 4, another label
        {"pid": 3078, "eye": "left", "code": 0},  # 4
        {"pid": 2487, "eye": "left", "code": 0},  # 5: pixel copy of 6
        {"pid": 3185, "eye": "left", "code": 0},  # 6
    ]
    keep, dropped, group_of, sets = ct.link_copies(meta, [(5, 6, 0.0)], [(0, 1, 0.84), (3, 4, 0.74)])
    assert dropped == {1: ct.DROP_SAME_EYE, 3: ct.DROP_SAME_EYE_CONFLICT, 4: ct.DROP_SAME_EYE_CONFLICT, 6: ct.DROP_COPY}
    assert keep == [0, 5, 2]  # ordered by patient id (2365, 2487, 3047), right eye before left
    assert group_of[0] == group_of[2] == "odir-p2365+p3047" and group_of[3] == "odir-p1309+p3078" and group_of[5] == "odir-p2487+p3185"
    who = {2365: (56, "male"), 3047: (62, "female"), 2487: (63, "male"), 3185: (63, "male"), 1309: (49, "male"), 3078: (53, "male")}
    assert ct.age_sex_conflicts(set(group_of.values()), who) == {"odir-p2365+p3047", "odir-p1309+p3078"}
    assert ct.group_patients("odir-p0031+p0105") == [31, 105]


def test_baseline_cuts_come_from_the_rows_given_and_rates_are_read_elsewhere():
    # Training rows: positives score 5 to 7, negatives 0 to 4 (one negative at 6).
    s_train = np.array([0, 1, 2, 3, 4, 6, 5, 6, 7, np.nan], dtype=float)
    y_train = np.array([0, 0, 0, 0, 0, 0, 1, 1, 1, 1])
    assert ct.train_threshold(s_train, y_train) == 5.0  # 8 of 9 right; NaN left out
    # Balanced accuracy prefers the same cut here; with no signal the best is "never positive".
    assert ct.train_threshold(s_train, y_train, balanced=True) == 5.0
    assert np.isinf(ct.train_threshold(np.zeros(6), np.array([0, 0, 0, 0, 1, 0])))
    # The cut is then read on other rows: nothing about them chose it.
    r = ct.rates_at(np.array([4.0, 5.0, 9.0, 1.0]), np.array([1, 0, 1, 0]), 5.0)
    assert r == {"accuracy": 0.5, "balancedAccuracy": 0.5, "sensitivity": 0.5, "specificity": 0.5}


def test_the_config_records_the_split_and_the_shortcut_baselines():
    cfg = json.loads((Path(__file__).resolve().parents[1] / "datasets" / "cataract.json").read_text(encoding="utf-8"))
    assert cfg["splitStatus"].startswith("split on 2026-10-08")
    sb = cfg["shortcutBaselines"]
    assert sb["command"] == "python ml/scripts/ingest/cataract.py --probe" and sb["readThis"]
    assert 0.5 < sb["holdout"]["sharpness"]["auroc"] <= 1 and sb["holdout"]["majorityRate"] > 0.5
    assert cfg["expected"]["keptCataractEyes"] == 281 and cfg["expected"]["keptNormalEyes"] == 2864


def test_the_config_records_the_reviewed_pairs_and_the_split_decision():
    cfg = json.loads((Path(__file__).resolve().parents[1] / "datasets" / "cataract.json").read_text(encoding="utf-8"))
    check = cfg["sameEyeCheck"]
    assert check["reviewMinR"] == ct.SAME_EYE_REVIEW_R
    assert all(e["verdict"] in ct.SAME_EYE_VERDICTS and e["evidence"] for e in check["reviewed"])
    keys = [tuple(sorted((e["a"], e["b"]))) for e in check["reviewed"]]
    assert len(keys) == len(set(keys))
    same = {k for k, e in zip(keys, check["reviewed"]) if e["verdict"] == "same eye"}
    assert same == {("2365_left.jpg", "3047_left.jpg"), ("271_right.jpg", "282_right.jpg"), ("105_right.jpg", "31_right.jpg"), ("1309_left.jpg", "3078_left.jpg")}
    assert cfg["split"]["nearDuplicateMaxDistance"] == 0 and cfg["split"]["nearDuplicateNote"]
    assert all(ct.PATH_RE.fullmatch(e["image"]) for e in cfg["labelQualityCaveats"]["images"])


def test_the_config_pins_what_the_script_downloads():
    cfg = json.loads((Path(__file__).resolve().parents[1] / "datasets" / "cataract.json").read_text(encoding="utf-8"))
    src = cfg["sources"][0]
    assert src["id"] == ct.SOURCE_ID and src["repo"] == ct.REPO_ID and src["revision"] == ct.REVISION
    f = src["files"][0]
    assert (f["name"], f["bytes"], f["sha256"]) == (ct.PARQUET, ct.PARQUET_BYTES, ct.PARQUET_SHA256)
    assert cfg["labels"]["positive"]["values"] == ["3"] and cfg["labels"]["negative"]["values"] == ["0"]
    assert cfg["labels"]["verifiedFromData"] is True and cfg["group"]["verifiedFromData"] is True
    assert cfg["group"]["key"].startswith("patient_id")
    assert cfg["expected"]["cataractEyes"] == 293 and cfg["expected"]["normalEyes"] == 2873

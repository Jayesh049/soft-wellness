"""The DeepDRiD adapter's label, group and split logic (ml/scripts/ingest/diabetic-retinopathy.py) on synthetic rows.

No network and no data root: only the pure parsing, checking and image functions are exercised.
"""
from __future__ import annotations

import importlib.util
import json
from pathlib import Path

import numpy as np
import pytest

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "ingest" / "diabetic-retinopathy.py"
_spec = importlib.util.spec_from_file_location("ingest_diabetic_retinopathy", SCRIPT)
dr = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(dr)

HEADER = "patient_id,image_id,image_path,Overall quality,left_eye_DR_Level,right_eye_DR_Level,patient_DR_Level,Clarity,Field definition,Artifact\n"


def csv_rows(*rows: str) -> str:
    return HEADER + "".join(r + "\n" for r in rows)


def row(pid: int, image_id: str, quality: int, left: str, right: str, patient: int, clarity: int = 8, field: int = 8, artifact: int = 0) -> str:
    return f"{pid},{image_id},\\regular-fundus-training\\{pid}\\{image_id}.jpg,{quality},{left},{right},{patient},{clarity},{field},{artifact}"


# patient 1: left eye grade 0, right eye grade 2; one low-quality image
# patient 2: both eyes grade 0
SET_A = csv_rows(
    row(1, "1_l1", 1, "0", "", 2),
    row(1, "1_l2", 0, "0", "", 2),
    row(1, "1_r1", 1, "", "2", 2),
    row(1, "1_r2", 1, "", "2", 2, clarity=10, field=10, artifact=4),
    row(2, "2_l1", 1, "0", "", 0),
    row(2, "2_l2", 1, "0", "", 0),
    row(2, "2_r1", 1, "", "0", 0),
    row(2, "2_r2", 1, "", "0", 0),
)


def test_label_is_the_own_eye_grade_and_group_is_the_patient():
    records = dr.parse_labelled_csv(SET_A, "A")
    kept, dropped = dr.resolve(records, {r["image_id"]: "Nicheng" for r in records})
    assert {k: v["label"] for k, v in kept.items()} == {"1_l1": 0, "1_r1": 1, "1_r2": 1, "2_l1": 0, "2_l2": 0, "2_r1": 0, "2_r2": 0}
    # both eyes of a patient share one group, even with different labels
    assert kept["1_l1"]["group"] == kept["1_r1"]["group"] == "deepdrid-p001"
    assert kept["2_r2"]["group"] == "deepdrid-p002"
    # the low-quality image is dropped with the quality reason, whatever its label
    assert dropped == [(dr.DROP_QUALITY, "1_l2")]
    assert kept["1_r2"]["extra"] == {
        "set": "A",
        "officialSet": "regular-fundus-training",
        "patient": 1,
        "eye": "right",
        "shot": 2,
        "grade": 2,
        "patientGrade": 2,
        "overallQuality": 1,
        "clarity": 10,
        "fieldDefinition": 10,
        "artifact": 4,
        "study": "Nicheng",
        "sideConflict": False,
    }


def test_grades_one_to_four_are_positive_and_zero_negative():
    assert [dr.label_of(g) for g in (0, 1, 2, 3, 4)] == [0, 1, 1, 1, 1]
    with pytest.raises(ValueError):
        dr.label_of(5)


def test_ungradable_grade_five_is_dropped_before_anything_else():
    text = csv_rows(
        row(3, "3_l1", 1, "5", "", 1),
        row(3, "3_l2", 0, "5", "", 1),
        row(3, "3_r1", 1, "", "1", 1),
        row(3, "3_r2", 1, "", "1", 1),
    )
    kept, dropped = dr.resolve(dr.parse_labelled_csv(text, "A"))
    assert sorted(dropped) == [(dr.DROP_UNGRADABLE, "3_l1"), (dr.DROP_UNGRADABLE, "3_l2")]
    assert sorted(kept) == ["3_r1", "3_r2"]


def test_grade_in_the_other_eye_column_is_kept_only_when_the_label_cannot_change():
    # patient 77: every image has its grade in the other column, but both eyes are grade 0
    same = csv_rows(
        row(77, "77_r3", 1, "0", "", 0),
        row(77, "77_r4", 1, "0", "", 0),
        row(77, "77_l3", 1, "", "0", 0),
        row(77, "77_l4", 1, "", "0", 0),
    )
    kept, dropped = dr.resolve(dr.parse_labelled_csv(same, "A"))
    assert dropped == [] and {v["label"] for v in kept.values()} == {0}
    assert all(v["extra"]["sideConflict"] for v in kept.values())
    # patient 56: left eye grade 1, right eye grade 0; the two conflicting images could be either label
    differ = csv_rows(
        row(56, "56_l1", 1, "1", "", 1),
        row(56, "56_r3", 1, "1", "", 1),
        row(56, "56_l3", 1, "", "0", 1),
        row(56, "56_r2", 1, "", "0", 1),
    )
    kept, dropped = dr.resolve(dr.parse_labelled_csv(differ, "A"))
    assert sorted(dropped) == [(dr.DROP_SIDE, "56_l3"), (dr.DROP_SIDE, "56_r3")]
    assert {k: v["label"] for k, v in kept.items()} == {"56_l1": 1, "56_r2": 0}


@pytest.mark.parametrize(
    "text, message",
    [
        (csv_rows(row(4, "4_l1", 1, "0", "0", 0)), "both eye columns"),
        (csv_rows(row(4, "4_l1", 1, "", "", 0)), "neither eye column"),
        (csv_rows(row(5, "4_l1", 1, "0", "", 0)), "does not start with patient_id"),
        (csv_rows(row(4, "4_x1", 1, "0", "", 0)), "is not <patient>_<l|r><n>"),
        (csv_rows(row(4, "4_l1", 1, "7", "", 0)), "is not one of"),
        (csv_rows(row(4, "4_l1", 2, "0", "", 0)), "is not one of"),
        (csv_rows(row(4, "4_l1", 1, "0", "", 0), row(4, "4_l1", 1, "0", "", 0)), "appears twice"),
        (csv_rows(row(4, "4_l1", 1, "0", "", 3), row(4, "4_r1", 1, "", "2", 3)), "not the highest eye grade"),
        (csv_rows(row(4, "4_l1", 1, "0", "", 1), row(4, "4_l2", 1, "1", "", 1)), "two different grades"),
        ("patient_id,image_id,grade\n4,4_l1,0\n", "columns are"),
    ],
)
def test_contradictions_stop_the_ingest(text, message):
    with pytest.raises(dr.MetadataError, match=message):
        dr.resolve(dr.parse_labelled_csv(text, "A"))


def test_a_patient_in_two_official_sets_stops_the_ingest():
    a = dr.parse_labelled_csv(csv_rows(row(9, "9_l1", 1, "0", "", 0)), "A")
    b = dr.parse_labelled_csv(csv_rows(row(9, "9_r1", 1, "", "0", 0)), "B")
    with pytest.raises(dr.MetadataError, match="both Set-A and Set-B"):
        dr.check_sets_disjoint(a + b)
    c = dr.parse_labelled_csv(csv_rows(row(10, "10_l1", 1, "0", "", 0)), "B")
    assert dr.check_sets_disjoint(a + c) == {"A": {9}, "B": {10}}


def test_set_c_grades_and_quality_come_from_the_two_challenge_sheets():
    grades = [("image_id", "DR_Levels"), ("347_l1", 1), ("347_l2", 1), ("347_r1", 0), ("347_r2", 0), (None, None)]
    quality = [
        ("image_id", "Overall quality", "Artifact", "Clarity", "Field definition"),
        ("347_l1", 1, 4, 6, 8),
        ("347_l2", 0, 0, 10, 6),
        ("347_r1", 1, 0, 8, 10),
        ("347_r2", 1, 6, 8, 6),
    ]
    records = dr.parse_challenge(grades, quality)
    kept, dropped = dr.resolve(records)
    assert {k: v["label"] for k, v in kept.items()} == {"347_l1": 1, "347_r1": 0, "347_r2": 0}
    assert dropped == [(dr.DROP_QUALITY, "347_l2")]
    assert kept["347_l1"]["group"] == "deepdrid-p347" and kept["347_l1"]["set"] == "C"
    assert kept["347_l1"]["extra"]["study"] == dr.NO_STUDY and kept["347_l1"]["extra"]["patientGrade"] is None
    with pytest.raises(dr.MetadataError, match="no quality row"):
        dr.parse_challenge(grades, quality[:2])
    with pytest.raises(dr.MetadataError, match="columns are"):
        dr.parse_challenge([("image_id", "Grade")] + grades[1:], quality)


def test_source_study_must_be_known_and_constant_per_patient():
    head = "patient_id,image_id,image_path,Source\n"
    ok = head + "1,1_l1,x,Nicheng\n1,1_r1,x,Nicheng\n2,2_l1,x,Shanghai\n"
    assert dr.parse_sources_csv(ok, "A") == {"1_l1": "Nicheng", "1_r1": "Nicheng", "2_l1": "Shanghai"}
    with pytest.raises(dr.MetadataError, match="is not one of"):
        dr.parse_sources_csv(head + "1,1_l1,x,Beijing\n", "A")
    with pytest.raises(dr.MetadataError, match="more than one source study"):
        dr.parse_sources_csv(head + "1,1_l1,x,Nicheng\n1,1_r1,x,Nation\n", "A")


def test_every_labelled_image_must_be_in_the_tree_and_every_tree_image_labelled():
    records = dr.parse_labelled_csv(csv_rows(row(2, "2_l1", 1, "0", "", 0), row(2, "2_r1", 1, "", "0", 0)), "A")
    base = "regular_fundus_images/regular-fundus-training/Images/2/"
    blobs = {base + "2_l1.jpg": {"path": base + "2_l1.jpg", "size": 1, "sha": "a"}, base + "2_r1.jpg": {"path": base + "2_r1.jpg", "size": 2, "sha": "b"}}
    assert sorted(dr.match_tree(records, blobs)) == ["2_l1", "2_r1"]
    with pytest.raises(dr.MetadataError, match="not in the repository tree"):
        dr.match_tree(records, {base + "2_l1.jpg": blobs[base + "2_l1.jpg"]})
    extra = dict(blobs, **{base + "2_r9.jpg": {"path": base + "2_r9.jpg", "size": 3, "sha": "c"}})
    with pytest.raises(dr.MetadataError, match="have no label row"):
        dr.match_tree(records, extra)


def test_pins_must_equal_the_kept_patients_by_set():
    a = dr.parse_labelled_csv(csv_rows(row(1, "1_l1", 1, "0", "", 0)), "A")
    b = dr.parse_labelled_csv(csv_rows(row(300, "300_l1", 1, "2", "", 2)), "B")
    c = dr.parse_challenge([("image_id", "DR_Levels"), ("400_r1", 0)], [("image_id", "Overall quality", "Artifact", "Clarity", "Field definition"), ("400_r1", 1, 0, 8, 8)])
    kept, _ = dr.resolve(a + b + c)
    assert dr.pinned_groups(kept) == (["deepdrid-p001"], ["deepdrid-p300", "deepdrid-p400"])
    dr.check_pins(kept, {"fixedTrainGroups": ["deepdrid-p001"], "fixedHoldoutGroups": ["deepdrid-p400", "deepdrid-p300"]})
    with pytest.raises(dr.MetadataError, match="the config pins"):
        dr.check_pins(kept, {"fixedTrainGroups": ["deepdrid-p001", "deepdrid-p300"], "fixedHoldoutGroups": ["deepdrid-p400"]})


def test_official_split_check_flags_a_set_on_the_wrong_side():
    good = [
        {"path": "images/1/1_l1.jpg", "group": "deepdrid-p001", "split": "train", "set": "A"},
        {"path": "images/300/300_l1.jpg", "group": "deepdrid-p300", "split": "holdout", "set": "B"},
        {"path": "images/400/400_l1.jpg", "group": "deepdrid-p400", "split": "holdout", "set": "C"},
    ]
    assert dr.official_split_errors(good) == []
    wrong = [dict(good[0], split="holdout"), dict(good[1], split="train"), good[2], dict(good[2], path="images/400/400_r1.jpg", set="A", split="train")]
    errors = dr.official_split_errors(wrong)
    assert any("Set-A row is in holdout" in e for e in errors)
    assert any("Set-B row is in train" in e for e in errors)
    assert any("group deepdrid-p400 is in sets ['A', 'C']" in e for e in errors)


def test_git_blob_sha1_and_raw_url():
    # git hash-object of an empty file and of "hello\n"
    assert dr.git_blob_sha1(b"") == "e69de29bb2d1d6434b8b29ae775ad8c2e48c5391"
    assert dr.git_blob_sha1(b"hello\n") == "ce013625030ba8dba906f756967f9e9ca394464a"
    url = dr.raw_url("abc", "regular_fundus_images/Online-Challenge1&2-Evaluation/Images/347/347_l1.jpg")
    assert url == "https://raw.githubusercontent.com/deepdrdoc/DeepDRiD/abc/regular_fundus_images/Online-Challenge1%262-Evaluation/Images/347/347_l1.jpg"


def test_expected_counts_are_enforced():
    records = dr.parse_labelled_csv(SET_A, "A")
    kept, dropped = dr.resolve(records)
    summary = dr.summarise(records, kept, dropped, {})
    assert summary["sets"]["A"]["keptImages"] == {"negative": 5, "positive": 2}
    assert summary["dropped"] == {dr.DROP_QUALITY: 1}
    dr.check_expected(summary, {"trainImagesNegative": 5, "trainImagesPositive": 2, "trainPatients": 2})
    with pytest.raises(dr.MetadataError, match="counts differ"):
        dr.check_expected(summary, {"trainImagesNegative": 6})


# -- one eye under two patient numbers in two official sets --

SET_B = csv_rows(
    row(486, "486_l1", 1, "0", "", 0),
    row(486, "486_l2", 1, "0", "", 0),
    row(486, "486_r1", 0, "", "0", 0),
)


def _two_sets():
    return dr.parse_labelled_csv(SET_A, "A") + dr.parse_labelled_csv(SET_B, "B")


def test_cross_set_same_eye_drops_one_sets_copies_and_keeps_the_patients_in_their_sets():
    entries = [{"drop": ["2_l1", "2_l2"], "keep": ["486_l1", "486_l2"], "why": "one left eye under two numbers"}]
    kept, dropped = dr.resolve(_two_sets(), same_eye=entries)
    assert (dr.DROP_SAME_EYE, "2_l1") in dropped and (dr.DROP_SAME_EYE, "2_l2") in dropped
    assert "2_l1" not in kept and "486_l1" in kept and "2_r1" in kept
    # the rest of patient 2 stays in Set-A (train), patient 486 in Set-B (hold-out)
    assert dr.pinned_groups(kept) == (["deepdrid-p001", "deepdrid-p002"], ["deepdrid-p486"])
    summary = dr.summarise(_two_sets(), kept, dropped, {})
    assert summary["sameEyeDropped"] == ["2_l1", "2_l2"]
    # an image dropped for quality is counted under quality, not under the same-eye rule
    _, dropped = dr.resolve(_two_sets(), same_eye=[{"drop": ["1_l2", "1_l1"], "keep": ["486_l1"], "why": "x"}])
    assert (dr.DROP_QUALITY, "1_l2") in dropped and (dr.DROP_SAME_EYE, "1_l1") in dropped


@pytest.mark.parametrize(
    "entries, message",
    [
        ([{"drop": ["2_l1"], "keep": ["486_l1"]}], "needs drop, keep and why"),
        ([{"drop": ["2_l1"], "keep": ["2_l1"], "why": "x"}], "drops and keeps the same image"),
        ([{"drop": ["9_l1"], "keep": ["486_l1"], "why": "x"}], "which no label row lists"),
        ([{"drop": ["2_l1"], "keep": ["486_r1"], "why": "x"}], "nothing would be left of that eye"),
        ([{"drop": ["2_l1"], "keep": ["1_l1"], "why": "x"}], "same side"),
    ],
)
def test_a_stale_or_wrong_cross_set_drop_stops_the_ingest(entries, message):
    with pytest.raises(dr.MetadataError, match=message):
        dr.resolve(_two_sets(), same_eye=entries)


def _pair(a, b, set_a, set_b, label_a=0, label_b=0):
    return {"a": a, "b": b, "groupA": "g-" + a, "groupB": "g-" + b, "setA": set_a, "setB": set_b, "labelA": label_a, "labelB": label_b, "r": 0.5, "inliers": 80}


def test_same_eye_verdict():
    across = _pair("images/222/222_l1.jpg", "images/486/486_l2.jpg", "A", "C")
    within = _pair("images/5/5_l1.jpg", "images/7/7_l1.jpg", "A", "A")
    holdouts = _pair("images/300/300_l1.jpg", "images/486/486_l1.jpg", "B", "C")
    same = lambda p: {"a": p["b"], "b": p["a"], "verdict": "same eye"}  # noqa: E731  (order does not matter)
    other = lambda p: {"a": p["a"], "b": p["b"], "verdict": "different eyes"}  # noqa: E731
    assert dr.same_eye_verdict([across], [], [])[0] == "review-needed"
    assert dr.same_eye_verdict([across], [other(across)], [])[0] == "ok"
    verdict, _, unresolved = dr.same_eye_verdict([across], [same(across)], [["g-" + across["a"], "g-" + across["b"]]])
    assert verdict == "cross-set" and unresolved == [across]  # merging cannot fix two official sets
    assert dr.same_eye_verdict([holdouts], [same(holdouts)], [])[0] == "unmerged"  # Set-B and Set-C are one side
    assert dr.same_eye_verdict([within], [same(within)], [])[0] == "unmerged"
    assert dr.same_eye_verdict([within], [same(within)], [[within["groupA"], within["groupB"]]])[0] == "ok"
    conflict = dict(within, labelB=1)
    assert dr.same_eye_verdict([conflict], [same(conflict)], [[within["groupA"], within["groupB"]]])[0] == "label-conflict"
    with pytest.raises(dr.MetadataError, match="needs a, b and a verdict"):
        dr.same_eye_verdict([within], [{"a": within["a"], "b": within["b"], "verdict": "maybe"}], [])


# -- the fundus-circle mask --


def _disc(h, w, cx, cy, r, *, background, fundus=(200.0, 110.0, 60.0)):
    yy, xx = np.mgrid[:h, :w]
    inside = (xx + 0.5 - cx) ** 2 + (yy + 0.5 - cy) ** 2 <= r * r
    arr = np.full((h, w, 3), background, dtype=np.float32)
    rng = np.random.default_rng(7)
    arr[inside] = np.array(fundus, np.float32) + rng.normal(0, 4, (int(inside.sum()), 3)).astype(np.float32)
    return arr, inside


def _text(arr, x0, y0, colour):
    """Thin strokes (3 px) like burned-in characters."""
    for k in range(6):
        arr[y0 : y0 + 30, x0 + 12 * k : x0 + 12 * k + 3] = colour
        arr[y0 + 13 : y0 + 16, x0 + 12 * k : x0 + 12 * k + 10] = colour


def test_fundus_circle_finds_the_disc_on_black_despite_text_and_a_dark_periphery():
    arr, inside = _disc(600, 560, 281.0, 297.0, 250.0, background=0.0)
    _text(arr, 8, 8, 255.0)  # white text in the black corner, outside the circle
    arr[inside & (np.arange(560)[None, :] < 90)] = 3.0  # a periphery too dark to count as fundus (a chord)
    c = dr.fundus_circle(arr)
    assert c["background"] == "black"
    assert abs(c["cx"] - 281.0) <= 2.0 and abs(c["cy"] - 297.0) <= 2.0 and abs(c["r"] - 250.0) <= 2.5
    assert c["overlayOutsideDisc"] and c["outsideDiscPx"] > 0
    clean, _ = _disc(600, 560, 281.0, 297.0, 250.0, background=0.0)
    assert not dr.fundus_circle(clean)["overlayOutsideDisc"]


def test_fundus_circle_on_a_white_background_with_the_disc_cut_by_the_frame():
    arr, _ = _disc(430, 560, 280.0, 215.0, 240.0, background=255.0)  # top and bottom of the circle leave the frame
    _text(arr, 20, 20, np.array([200.0, 60.0, 60.0], np.float32))  # red text on white
    c = dr.fundus_circle(arr)
    assert c["background"] == "white"
    assert abs(c["cx"] - 280.0) <= 2.0 and abs(c["cy"] - 215.0) <= 2.0 and abs(c["r"] - 240.0) <= 2.5
    assert c["overlayOutsideDisc"]


def test_fundus_circle_refuses_an_image_without_a_fundus():
    with pytest.raises(dr.UnsupportedImage):
        dr.fundus_circle(np.zeros((200, 200, 3), np.float32))
    tiny, _ = _disc(400, 400, 200.0, 200.0, 30.0, background=0.0)
    with pytest.raises(dr.UnsupportedImage, match="no trustworthy fundus circle"):
        dr.fundus_circle(tiny)


def test_disc_crop_is_square_black_outside_and_the_same_for_both_classes():
    arr, _ = _disc(600, 560, 281.0, 297.0, 250.0, background=0.0)
    _text(arr, 8, 8, 255.0)
    circle = dr.fundus_circle(arr)
    out, info = dr.disc_crop(arr, circle)
    side = info["discSide"]
    assert out.shape == (side, side, 3) and abs(side - round(2 * 250 * dr.CIRCLE_SHRINK)) <= 4
    yy, xx = np.mgrid[:side, :side]
    rr = np.hypot(xx + 0.5 - side / 2, yy + 0.5 - side / 2)
    assert out[rr > side / 2].max() == 0.0  # the corners (and the text) are black
    assert out[..., 0][rr < 0.9 * side / 2].min() > 150.0  # the fundus (red 200) is kept
    # the cut does not depend on anything but the pixels: the same input gives the same output
    again, info2 = dr.disc_crop(arr, dr.fundus_circle(arr))
    assert info2 == info and np.array_equal(again, out)


def test_the_config_documents_the_mask_the_script_applies():
    cfg = json.loads((Path(__file__).resolve().parents[1] / "datasets" / "diabetic-retinopathy.json").read_text(encoding="utf-8"))
    dr.check_precrop(cfg)
    with pytest.raises(dr.MetadataError, match="preCrop"):
        dr.check_precrop({**cfg, "preCrop": {**cfg["preCrop"], "circleShrink": 1.0}})
    with pytest.raises(dr.MetadataError, match="preCrop"):
        dr.check_precrop({})


def test_pixel_statistics_measure_colour_inside_the_disc_only():
    side = 200
    arr, inside = _disc(side, side, 100.0, 100.0, 100.0, background=0.0, fundus=(150.0, 80.0, 40.0))
    st = dr.pixel_statistics(arr)
    assert set(st) == set(dr.PIXEL_FEATURES)
    assert abs(st["fovMeanR"] - 150.0) < 2.0 and abs(st["fovMeanB"] - 40.0) < 2.0
    assert st["fovFieldFraction"] > 0.99
    assert dr.outside_disc_max(arr) == 0.0
    arr[:5, :5] = 255.0  # anything left in a corner shows up in the mask check
    assert dr.outside_disc_max(arr) == 255.0

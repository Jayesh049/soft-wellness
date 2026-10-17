"""The HYGD adapter's label, group and crop logic (ml/scripts/ingest/glaucoma.py) on synthetic rows.

No network and no data root: only the pure functions are exercised.
"""
from __future__ import annotations

import importlib.util
import json
from pathlib import Path

import numpy as np
import pytest

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "ingest" / "glaucoma.py"
_spec = importlib.util.spec_from_file_location("ingest_glaucoma", SCRIPT)
gl = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(gl)

HEADER = "Image Name,Patient,Label,Quality Score,\n"


def labels_csv(*rows: str) -> str:
    return HEADER + "".join(r + ",\n" for r in rows)


GOOD = labels_csv(
    "0_0.jpg,0,GON+,6.18",
    "1_0.jpg,1,GON+,5.31",
    "1_1.jpg,1,GON+,4.37",
    "5_0.jpg,5,GON+,6.00",
    "7_0.jpg,7,GON+,6.10",
    "200_0.jpg,200,GON-,6.69",
    "200_1.jpg,200,GON-,6.01",
    "201_0.jpg,201,GON-,4.51",
)


def test_labels_come_from_the_label_column_and_patients_from_the_patient_column():
    meta = gl.parse_labels(GOOD)
    assert {k: v["label"] for k, v in meta.items()} == {
        "0_0.jpg": 1,
        "1_0.jpg": 1,
        "1_1.jpg": 1,
        "5_0.jpg": 1,
        "7_0.jpg": 1,
        "200_0.jpg": 0,
        "200_1.jpg": 0,
        "201_0.jpg": 0,
    }
    assert meta["1_1.jpg"] == {"label": 1, "patient": 1, "index": 1, "quality": 4.37}
    assert meta["200_1.jpg"]["patient"] == 200 and meta["200_1.jpg"]["index"] == 1
    summary = gl.summarise(meta)
    assert summary["images"] == {"0": 3, "1": 5} and summary["patients"] == {"0": 2, "1": 4}
    gl.check_expected(summary, {"images": 8, "positiveImages": 5, "negativeImages": 3, "patients": 6})
    with pytest.raises(gl.MetadataError, match="counts differ"):
        gl.check_expected(summary, {"images": 747, "patients": 288})


@pytest.mark.parametrize(
    "row, message",
    [
        ("9_0.jpg,9,GON,5.0", "neither GON\\+ nor GON-"),
        ("9_0.jpg,9,glaucoma,5.0", "neither GON\\+ nor GON-"),
        ("9_0.jpg,8,GON+,5.0", "does not belong to Patient"),
        ("9-0.jpg,9,GON+,5.0", "is not x_y.jpg"),
        ("9_0.png,9,GON+,5.0", "is not x_y.jpg"),
        ("9_0.jpg,9,GON+,n/a", "is not a number"),
    ],
)
def test_contradictions_stop_the_ingest(row, message):
    with pytest.raises(gl.MetadataError, match=message):
        gl.parse_labels(labels_csv(row))


def test_a_patient_with_both_labels_a_repeated_name_or_a_missing_column_stops_the_ingest():
    with pytest.raises(gl.MetadataError, match="both GON\\+ and GON-"):
        gl.parse_labels(labels_csv("9_0.jpg,9,GON+,5.0", "9_1.jpg,9,GON-,5.0"))
    with pytest.raises(gl.MetadataError, match="appears twice"):
        gl.parse_labels(labels_csv("9_0.jpg,9,GON+,5.0", "9_0.jpg,9,GON+,5.0"))
    with pytest.raises(gl.MetadataError, match="lacks the columns"):
        gl.parse_labels("Image Name,Label\n9_0.jpg,GON+\n")


def test_byte_identical_copies_keep_one_image_and_merge_the_patients_they_link():
    meta = gl.parse_labels(GOOD)
    sha = {k: f"{i:064x}" for i, k in enumerate(meta)}
    sha["1_1.jpg"] = sha["1_0.jpg"]  # a copy within one patient
    sha["7_0.jpg"] = sha["0_0.jpg"]  # a copy under a second Patient ID
    sha["5_0.jpg"] = sha["0_0.jpg"]  # and a third ID, linked through the same image
    keep, dropped, group_of = gl.link_duplicates(meta, sha)
    assert dropped == {"1_1.jpg": "1_0.jpg", "5_0.jpg": "0_0.jpg", "7_0.jpg": "0_0.jpg"}
    assert keep == ["0_0.jpg", "1_0.jpg", "200_0.jpg", "200_1.jpg", "201_0.jpg"]
    # every image of the linked IDs carries one group; the others keep their own
    assert group_of["0_0.jpg"] == group_of["5_0.jpg"] == group_of["7_0.jpg"] == "hygd-p000+p005+p007"
    assert group_of["1_0.jpg"] == group_of["1_1.jpg"] == "hygd-p001"
    assert group_of["200_0.jpg"] == group_of["200_1.jpg"] == "hygd-p200" and group_of["201_0.jpg"] == "hygd-p201"
    kept = gl.summarise(meta, keep)
    assert kept["images"] == {"0": 3, "1": 2} and kept["patients"] == {"0": 2, "1": 2}


def test_copies_with_different_labels_stop_the_ingest():
    meta = gl.parse_labels(GOOD)
    sha = {k: f"{i:064x}" for i, k in enumerate(meta)}
    sha["201_0.jpg"] = sha["0_0.jpg"]
    with pytest.raises(gl.MetadataError, match="different labels"):
        gl.link_duplicates(meta, sha)


def test_published_checksums_and_the_bucket_listing_are_parsed_strictly():
    a, b = "a" * 64, "b" * 64
    assert gl.parse_sums(f"{a} Images/0_0.jpg\n\n{b} Labels.csv\n") == {"Images/0_0.jpg": a, "Labels.csv": b}
    with pytest.raises(gl.MetadataError, match="SHA256SUMS.txt:1"):
        gl.parse_sums("not-a-hash Images/0_0.jpg\n")
    xml = (
        '<?xml version="1.0" encoding="UTF-8"?><ListBucketResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/">'
        "<IsTruncated>true</IsTruncated><NextContinuationToken>tok</NextContinuationToken>"
        "<Contents><Key>hillel-yaffe-glaucoma-dataset/1.1.0/Labels.csv</Key><Size>18835</Size></Contents>"
        "<Contents><Key>hillel-yaffe-glaucoma-dataset/1.1.0/Images/0_0.jpg</Key><Size>129766</Size></Contents>"
        "</ListBucketResult>"
    )
    sizes, token = gl.parse_s3_listing(xml)
    assert token == "tok" and sizes == {
        "hillel-yaffe-glaucoma-dataset/1.1.0/Labels.csv": 18835,
        "hillel-yaffe-glaucoma-dataset/1.1.0/Images/0_0.jpg": 129766,
    }
    assert gl.parse_s3_listing(xml.replace("<IsTruncated>true", "<IsTruncated>false"))[1] is None


def _fundus(frame: int, left: int, top: int, diameter: int) -> np.ndarray:
    """A black square frame holding a textured disc whose box starts at (left, top)."""
    rng = np.random.default_rng(0)
    arr = np.zeros((frame, frame, 3), np.float32)
    yy, xx = np.mgrid[:frame, :frame]
    r = diameter / 2
    disc = (xx + 0.5 - left - r) ** 2 + (yy + 0.5 - top - r) ** 2 <= r * r
    arr[disc] = 60 + rng.uniform(0, 120, size=(int(disc.sum()), 3))
    return arr


def test_the_crop_removes_the_margins_the_authors_left():
    # the same disc with different black margins (as GON+ and GON- crops differ) gives one geometry
    a, info_a = gl.fundus_crop(_fundus(220, 0, 0, 200))
    b, info_b = gl.fundus_crop(_fundus(220, 14, 9, 200))
    assert a.shape == b.shape == (194, 194, 3)  # 97% of the 200 px disc
    assert info_a["fundusBox"] == [0, 0, 200, 200] and info_b["fundusBox"] == [14, 9, 214, 209]
    assert info_a["discDiameter"] == info_b["discDiameter"] == 194
    # black outside the circle, the fundus inside it, the same mask in both
    assert (a[0, 0] == 0).all() and (a[-1, -1] == 0).all() and (a[97, 97] > 0).all()
    assert np.array_equal(a.sum(axis=2) > 0, b.sum(axis=2) > 0)


def test_a_clipped_disc_keeps_the_largest_circle_that_fits():
    arr = _fundus(240, 20, 20, 200)
    arr[:40] = 0  # the camera clipped the top of the disc
    out, info = gl.fundus_crop(arr)
    x0, y0, x1, y1 = info["fundusBox"]
    assert (x0, x1) == (20, 220) and y0 >= 40 and y1 == 220
    assert out.shape[0] == out.shape[1] == round(min(x1 - x0, y1 - y0) * 0.97)


def test_an_image_without_a_fundus_is_refused():
    with pytest.raises(gl.UnsupportedImage, match="no fundus"):
        gl.fundus_crop(np.zeros((100, 100, 3), np.float32))


def _saved_fundus(n: int = 384, disc: tuple[float, float] | None = (0.3, 0.0), glare: bool = False) -> np.ndarray:
    """A saved-image-like disc: reddish fundus inside R, black outside, an optional bright disc-sized
    blob at (x, y) in shares of R, and an optional broad bright glare at the field edge."""
    rng = np.random.default_rng(1)
    yy, xx = np.mgrid[:n, :n]
    c = n / 2
    x, y = (xx + 0.5 - c) / c, (yy + 0.5 - c) / c
    r = np.hypot(x, y)
    a = np.zeros((n, n, 3), np.float32)
    a[..., 0], a[..., 1], a[..., 2] = 150.0, 70.0, 30.0
    a += rng.normal(0, 2, a.shape).astype(np.float32)
    if glare:  # brighter than the disc, but broad, along the left edge
        a[(x < -0.75) & (r <= 1)] += np.array([90.0, 140.0, 120.0], np.float32)
    if disc is not None:
        d = np.hypot(x - disc[0], y - disc[1]) <= 0.07
        a[d] += np.array([60.0, 110.0, 60.0], np.float32)
    a[r > 1.0] = 0.0  # fundus_crop leaves the fundus up to the inscribed circle
    return np.clip(a, 0, 255)


def test_the_disc_locator_finds_a_disc_sized_blob_and_ignores_a_broad_edge_glare():
    d = gl.locate_disc(_saved_fundus(disc=(0.3, -0.1)))
    assert abs(d["discX"] - 0.3) < 0.03 and abs(d["discY"] + 0.1) < 0.03
    assert abs(d["discDistance"] - float(np.hypot(0.3, 0.1))) < 0.03
    g = gl.locate_disc(_saved_fundus(disc=(-0.6, 0.0), glare=True))
    assert abs(g["discX"] + 0.6) < 0.05 and abs(g["discY"]) < 0.05
    assert gl.in_framing_band(0.6) and not gl.in_framing_band(0.3) and not gl.in_framing_band(0.8)
    with pytest.raises(ValueError, match="square"):
        gl.locate_disc(np.zeros((10, 12, 3), np.float32))


def _source_fundus(
    n: int = 600, disc: tuple[float, float] = (0.5, -0.1), dust: bool = True, glare: bool = True, atrophy: tuple[float, float, float] | None = None
) -> np.ndarray:
    """A fundus square as fundus_crop returns it: reddish retina inside R, black outside; a bright
    optic disc (radius 0.11 R) where seven dark vessels meet; optional dust dots brighter than the
    disc and an optional white glare crescent at the left rim, brighter still; optionally a pale
    patch of peripapillary atrophy (x, y, radius in shares of R) beside the disc, larger and
    brighter than the disc, which the vessels cross on their way out."""
    rng = np.random.default_rng(3)
    yy, xx = np.mgrid[:n, :n]
    c = n / 2
    x, y = (xx + 0.5 - c) / c, (yy + 0.5 - c) / c
    r = np.hypot(x, y)
    a = np.zeros((n, n, 3), np.float32)
    a[..., 0], a[..., 1], a[..., 2] = 150.0, 60.0, 30.0
    a += rng.normal(0, 2, a.shape).astype(np.float32)
    dx, dy = x - disc[0], y - disc[1]
    rd, ang = np.hypot(dx, dy), np.arctan2(dy, dx)
    vessels = np.zeros((n, n), bool)
    for t in np.linspace(-np.pi, np.pi, 7, endpoint=False):
        vessels |= np.abs(np.angle(np.exp(1j * (ang - t)))) * rd < 0.012
    a[rd <= 0.11] += np.array([70.0, 110.0, 60.0], np.float32)
    if atrophy is not None:
        ax, ay, ar = atrophy
        a[np.hypot(x - ax, y - ay) <= ar] += np.array([90.0, 140.0, 90.0], np.float32)
    a[vessels & (rd > 0.03) & (rd < 0.9)] -= np.array([50.0, 30.0, 15.0], np.float32)
    if dust:
        for px, py in ((-0.3, 0.4), (0.1, 0.6), (-0.5, -0.3)):
            a[np.hypot(x - px, y - py) <= 0.015] = np.array([250.0, 220.0, 150.0], np.float32)
    if glare:
        a[(r > 0.8) & (x < -0.55)] = np.array([252.0, 250.0, 245.0], np.float32)
    a[r > 1.0] = 0.0
    return np.clip(a, 0, 255)


def test_the_optic_disc_locator_finds_the_disc_and_ignores_dust_and_white_glare():
    # the located point lies on the disc (radius 0.11 R), whatever the dust and the brighter glare
    for disc, dust, glare in (((0.5, -0.1), True, True), ((-0.2, 0.3), True, True), ((0.72, 0.1), True, True), ((0.5, -0.1), False, False)):
        d = gl.locate_optic_disc(_source_fundus(disc=disc, dust=dust, glare=glare))
        assert float(np.hypot(d["x"] - disc[0], d["y"] - disc[1])) < 0.11, (disc, d)
        assert d["distance"] == pytest.approx(float(np.hypot(d["x"], d["y"])), abs=1e-3)
        assert not d["fallback"] and (d["glareShare"] > 0) == glare
        # the fine stage stays within its radius of the coarse point, and the crop centre is the fine point
        assert float(np.hypot(d["x"] - d["coarseX"], d["y"] - d["coarseY"])) <= gl.LOC_FINE_RADIUS + 1e-6
        assert set(d) >= {"score", "coarseScore", "blobZ", "fineZ", "vesselZ", "convergenceZ", "blueRed"}
    assert gl.locator_gap({"discX": 0.0, "discY": 0.0}, {"discX": 0.3, "discY": 0.4}) == 0.5


def test_the_vessel_convergence_is_measured_but_does_not_outvote_brightness_in_the_first_stage():
    # version 2 (2026-10-13) measures where the vessels fan out (convergenceZ) and uses it only in the
    # second stage: on these photographs every first-stage weight tried moved crops off visible discs in
    # other eyes (glaucoma-recrop). So a pale atrophy patch beside the disc, larger and brighter than it,
    # still wins the first stage (a documented limit, counted in preCrop.locatorReview), while the same
    # eye without the patch is located on the disc with a clearly higher convergence z there.
    assert gl.LOC_COARSE_WEIGHTS["convergence"] == 0.0 and gl.LOC_FINE_WEIGHTS["convergence"] > 0
    disc, atrophy = (0.5, -0.1), (0.2, -0.1, 0.3)
    with_patch = gl.locate_optic_disc(_source_fundus(disc=disc, atrophy=atrophy, dust=True, glare=True))
    without = gl.locate_optic_disc(_source_fundus(disc=disc, atrophy=None, dust=True, glare=True))
    assert float(np.hypot(without["x"] - disc[0], without["y"] - disc[1])) < 0.11, without
    assert float(np.hypot(with_patch["x"] - atrophy[0], with_patch["y"] - atrophy[1])) < atrophy[2], with_patch
    assert without["convergenceZ"] > with_patch["convergenceZ"], (without, with_patch)


def test_the_disc_crop_is_centred_sized_by_r_and_masked_the_same_way_for_every_image():
    f = _source_fundus(n=600, disc=(0.2, 0.1), dust=False, glare=False)
    crop, geo = gl.optic_disc_crop(f, {"x": 0.2, "y": 0.1})
    side = round(2 * gl.CROP_HALF * 300)
    assert crop.shape == (side, side, 3) and geo["cropBox"][2] == side
    left, top, _ = geo["cropBox"]
    assert (left + side / 2, top + side / 2) == pytest.approx((300 + 0.2 * 300, 300 + 0.1 * 300), abs=1)
    assert crop[side // 2, side // 2].sum() > f[150, 450].sum()  # the bright disc sits at the centre
    assert (crop[0, 0] == 0).all() and (crop[-1, -1] == 0).all()  # black outside the inscribed circle
    assert geo["cropOutsideFundus"] == 0.0
    # a disc near the field edge: the same size and mask, and the black crescent is measured
    edge, geo_e = gl.optic_disc_crop(_source_fundus(n=600, disc=(0.85, 0.0), dust=False, glare=False), {"x": 0.85, "y": 0.0})
    assert edge.shape == crop.shape and 0.05 < geo_e["cropOutsideFundus"] < 0.5
    assert np.array_equal((edge.sum(axis=2) > 0)[:, : side // 2], (crop.sum(axis=2) > 0)[:, : side // 2])
    # the crop never resamples: its pixels are the fundus square's own
    assert np.array_equal(crop[side // 2, side // 2], f[top + side // 2, left + side // 2])


def test_a_source_copy_is_used_only_when_size_and_sha256_match(tmp_path):
    import hashlib  # noqa: PLC0415

    data = b"\xff\xd8\xff fake jpeg bytes"
    (tmp_path / "Images").mkdir()
    (tmp_path / "Images" / "0_0.jpg").write_bytes(data)
    sha = hashlib.sha256(data).hexdigest()
    assert gl.read_cached(tmp_path, "Images/0_0.jpg", size=len(data), sha256=sha) == data
    assert gl.read_cached(tmp_path, "Images/0_0.jpg", size=len(data) + 1, sha256=sha) is None
    assert gl.read_cached(tmp_path, "Images/0_0.jpg", size=len(data), sha256="0" * 64) is None
    assert gl.read_cached(tmp_path, "Images/1_0.jpg", size=len(data), sha256=sha) is None
    assert gl.read_cached(None, "Images/0_0.jpg", size=len(data), sha256=sha) is None


def _probe(auroc, accuracy=0.8):
    return {"bestHoldoutAuroc": auroc, "bestHoldoutAccuracy": accuracy}


def test_the_bar_is_the_strongest_probe_of_both_files_so_metadata_only_is_never_dropped():
    # after a disc crop the saved-pixel probes fall, the source-file facts do not: the bar must keep them
    files = {
        "image-probe.json": {"framing": _probe(0.62), "imageStatistics": _probe(0.86, 0.85), "noScore": _probe(None, None)},
        "metadata-probe.json": {"fileBytes": _probe(0.60), "sourceFileAndMargins": _probe(0.94, 0.89)},
    }
    s = gl.strongest_baseline(files)
    assert s == {"probe": "sourceFileAndMargins", "file": "metadata-probe.json", "auroc": 0.94, "accuracy": 0.89}
    # on the full field the pixel probe is stronger and wins; a tie keeps the first file's probe
    files["image-probe.json"]["framing"] = _probe(0.956, 0.916)
    assert gl.strongest_baseline(files)["probe"] == "framing"
    files["metadata-probe.json"]["sourceFileAndMargins"] = _probe(0.956)
    assert gl.strongest_baseline(files)["file"] == "image-probe.json"
    assert gl.strongest_baseline({"image-probe.json": {"x": _probe(None)}}) is None


def test_image_statistics_are_label_free_numbers_with_a_constant_border_after_the_crop():
    a = _saved_fundus()
    s = gl.image_statistics(a, 12345)
    assert len(s) == 28 and s["savedBytes"] == 12345.0
    assert all(np.isfinite(v) for v in s.values())
    # the crop leaves the fundus right up to the circle and black outside it
    assert s["ringDark"] == 0.0 and s["darkShare"] == 0.0 and s["outsideMax"] == 0.0
    assert set(gl.ACQUISITION_STATS) <= set(s)


def test_spot_maps_mark_small_bright_spots_and_the_second_map_blanks_the_disc():
    a = _saved_fundus(disc=(0.3, 0.0))
    for px, py in ((60, 300), (300, 80)):  # two dust-like dots, 3 px across, far from the disc
        a[py - 1 : py + 2, px - 1 : px + 2] += 80
    a[205:208, 248:251] += 80  # a dot 14 px below the disc centre (249.6, 192), inside the blanked circle
    full, no_disc = gl.spot_maps(np.clip(a, 0, 255))
    assert full.shape == no_disc.shape == ((384 // gl.SPOT_CELL) ** 2,)
    cell = lambda px, py: (py // gl.SPOT_CELL) * (384 // gl.SPOT_CELL) + px // gl.SPOT_CELL  # noqa: E731
    assert full[cell(60, 300)] == full[cell(300, 80)] == 1.0 and no_disc[cell(60, 300)] == no_disc[cell(300, 80)] == 1.0
    assert full[cell(249, 206)] == 1.0 and no_disc[cell(249, 206)] == 0.0
    assert gl.saved_margins(a) == [gl.saved_margins(a)[0]] * 4  # one margin all round after the crop


def test_scores_and_a_baseline_that_never_fits_on_the_holdout():
    assert gl.scores(np.array([0, 0, 1, 1]), np.array([0.1, 0.2, 0.8, 0.9]))["auroc"] == 1.0
    assert gl.scores(np.array([1, 1]), np.array([0.2, 0.9]))["auroc"] is None
    rng = np.random.default_rng(0)
    n = 200
    y = np.array([i % 2 for i in range(n)])
    X = np.c_[y + rng.normal(0, 0.6, n), rng.normal(0, 1, n)]
    clusters = np.array([f"g{i // 2}" for i in range(n)])  # pairs of rows share a group
    hold = np.array([(i // 2) % 4 == 0 for i in range(n)])
    train = ~hold
    models = gl._model_sets()["features"]
    a = gl.baseline(X, y, clusters, train, hold, models, {"firstHalf": np.arange(hold.sum()) < hold.sum() // 2})
    assert a["logistic"]["holdout"]["auroc"] > 0.8 and a["bestHoldoutAuroc"] >= a["logistic"]["holdout"]["auroc"]
    assert a["logistic"]["holdoutSubsets"]["firstHalf"]["n"] == hold.sum() // 2
    # flipping the hold-out labels changes the hold-out scores, never what was fitted on train
    y2 = y.copy()
    y2[hold] = 1 - y2[hold]
    b = gl.baseline(X, y2, clusters, train, hold, models)
    assert b["logistic"]["trainGroupedCv5"] == a["logistic"]["trainGroupedCv5"]
    assert b["logistic"]["holdout"]["auroc"] == pytest.approx(1 - a["logistic"]["holdout"]["auroc"], abs=1e-3)


def test_vessel_map_marks_dark_thin_lines_and_no_data_outside_the_circle():
    g = np.full((96, 96), 120, np.uint8)
    g[:, 40:43] = 60  # a dark vertical vessel
    v = gl.vessel_map(g, search=0.93)
    assert v[48, 41] > 140 and abs(int(v[48, 20]) - 128) <= 2
    assert v[0, 0] == 0 and v.max() <= 254
    assert gl.within_group_pairs(["a", "b", "a", "a"]) == {(0, 2), (0, 3), (2, 3)}


def _pair(a, b, ga, gb, la=1, lb=1):
    return {"a": a, "b": b, "groupA": ga, "groupB": gb, "labelA": la, "labelB": lb, "r": 0.25, "inliers": 10}


def test_the_same_eye_review_rules():
    p = _pair("images/1_0.jpg", "images/2_0.jpg", "hygd-p001", "hygd-p002")
    assert gl.same_eye_verdict([p], [], [])[0] == "review-needed"
    seen = [{"a": "images/2_0.jpg", "b": "images/1_0.jpg", "verdict": "different eyes"}]  # either order
    assert gl.same_eye_verdict([p], seen, []) == ("ok", [], [])
    same = [{"a": "images/1_0.jpg", "b": "images/2_0.jpg", "verdict": "same eye"}]
    verdict, pending, unmerged = gl.same_eye_verdict([p], same, [])
    assert verdict == "unmerged" and unmerged == [p] and not pending
    assert gl.same_eye_verdict([p], same, [["hygd-p002", "hygd-p001"]])[0] == "ok"
    q = _pair("images/1_0.jpg", "images/250_0.jpg", "hygd-p001", "hygd-p250", 1, 0)
    assert gl.same_eye_verdict([q], [{"a": q["a"], "b": q["b"], "verdict": "same eye"}], [])[0] == "label-conflict"
    with pytest.raises(gl.MetadataError, match="verdict"):
        gl.same_eye_verdict([p], [{"a": p["a"], "b": p["b"], "verdict": "maybe"}], [])


def test_the_config_records_the_split_decision_and_a_verdict_for_every_reviewed_pair():
    cfg = json.loads((Path(__file__).resolve().parents[1] / "datasets" / "glaucoma.json").read_text(encoding="utf-8"))
    assert cfg["split"]["nearDuplicateMaxDistance"] == 0 and cfg["split"]["nearDuplicateNote"]
    reviewed = cfg["sameEyeCheck"]["reviewed"]
    assert reviewed and all(r["verdict"] in gl.SAME_EYE_VERDICTS and r["evidence"] for r in reviewed)
    pairs = [_pair(r["a"], r["b"], "x" + r["a"], "y" + r["b"]) for r in reviewed]
    assert gl.same_eye_verdict(pairs, reviewed, [])[0] == "ok"
    assert cfg["shortcutBaselines"]["readThis"] and cfg["shortcutBaselines"]["decision"]
    assert "6 months" in cfg["labels"]["positive"]["meaning"] and "at least a year" in cfg["labels"]["positive"]["meaning"]


def test_the_config_records_the_disc_crop_its_review_and_the_bar_before_and_after():
    from build_metrics_summary import content_check_file  # noqa: PLC0415 (ml/scripts is on pytest's pythonpath)

    cfg = json.loads((Path(__file__).resolve().parents[1] / "datasets" / "glaucoma.json").read_text(encoding="utf-8"))
    pc = cfg["preCrop"]
    assert pc["rule"] == "optic-disc" and pc["decision"] and pc["serving"]
    review = pc["locatorReview"]
    samples = review["samples"]
    # every crop was looked at on its source photograph, so the list of misses is complete, not sampled
    assert review["looked"] == samples["all"]["images"] == cfg["expected"]["keptAfterDuplicateCopies"]
    wrong = review["wrongCrops"]
    assert set(wrong) == {"GON+", "GON-"} and all(p.startswith("images/") for v in wrong.values() for p in v)
    listed = {p for v in wrong.values() for p in v}
    assert review["wrongCount"] == len(listed) == sum(len(v) for v in wrong.values()) == samples["all"]["wrong"]
    assert (len(wrong["GON+"]), len(wrong["GON-"])) == (samples["all"]["wrongGON+"], samples["all"]["wrongGON-"])
    # each sample's misses are named, counted right and in the full list (the whole-set looks only count)
    for name, s in samples.items():
        names = s.get("wrongImages", [])
        assert set(names) <= listed
        if not name.startswith("all"):
            assert s["wrong"] == len(names)
    assert set(review["wrongBySplit"]["holdoutImages"]) <= listed
    # version 2 (2026-10-13): the vessel convergence was built, tried and kept out of the first stage; the
    # config says so, records the version 1 count beside the version 2 count, and the sample of 40 right crops
    assert pc["locatorVersion"] == 2 and pc["convergenceWeight"] == 0.0 and pc["fineStageConvergenceWeight"] > 0
    assert review["version"] == 2 and samples["all"]["version"] == 2 and samples["allVersion1"]["version"] == 1
    assert review["before"]["wrongCount"] == samples["allVersion1"]["wrong"] == 17
    assert samples["randomRecrop"]["images"] == 40 and samples["randomRecrop"]["wrong"] == 0
    assert "class-skewed" in review["whyNotMoreVesselWeight"]
    sb = cfg["shortcutBaselines"]
    before, after = sb["beforeDiscCrop"], sb["afterDiscCrop"]
    same = before["sameHoldoutAsAfter"]
    # the bar rests on facts of the source photographs that no crop changes, so like for like it did not
    # move (0.977 on the full field's split, 0.978 on the crop split's hold-out, 0.979 after); the 4b
    # framing probe (0.956) was only the strongest probe recorded at the time
    assert before["strongest"]["auroc"] == 0.9768 and before["strongestRecordedThen"]["auroc"] == 0.9557
    assert abs(same["strongest"]["auroc"] - after["strongest"]["auroc"]) < 0.005
    # the crop lowered only what the saved pixels give away; the bar is reported whole beside that part
    assert after["strongestPixel"]["auroc"] < same["strongestPixel"]["auroc"]
    assert after["strongest"]["auroc"] >= after["strongestPixel"]["auroc"]
    assert after["strongestSourceFact"]["auroc"] and after["standardSets"]
    # rule 2: the fundus content check is named, so the 'inconclusive' hash verdict on the crops is judged by it
    assert content_check_file(cfg) == "same-eye.json"


def test_every_manifest_field_of_the_ingest_is_classified_for_the_baselines():
    import compute_baselines  # noqa: PLC0415 (ml/scripts is on pytest's pythonpath)

    # an unclassified field makes compute_baselines.py refuse the slug
    assert set(gl.MANIFEST_EXTRAS) <= compute_baselines.classified_fields("glaucoma")
    # discOrigin and discDiameter (where the saved crop sits in the file) feed the source-framing features
    feats = compute_baselines.manifest_features(
        "glaucoma",
        {"width": 384, "height": 384, "mode": "RGB", "bytes": 30000,
         "extra": {"fileWidth": 1900, "fileHeight": 1900, "fundusBox": [10, 20, 1890, 1880], "discOrigin": [950, 760], "discDiameter": 456}},
    )
    assert feats["cropOriginX"] == 0.5 and feats["cropOriginY"] == 0.4 and feats["cropSideShare"] == pytest.approx(0.24)


def test_the_disc_crop_file_round_trips_and_keeps_the_last_row_of_a_resumed_path(tmp_path):
    path = tmp_path / "checks" / gl.DISC_CROP_FILE
    disc = {
        "x": 0.3, "y": -0.1, "distance": 0.3162, "score": 9.1, "coarseScore": 15.2, "coarseX": 0.28, "coarseY": -0.09, "blobZ": 4.0, "fineZ": 4.0,
        "vesselZ": 2.2, "convergenceZ": 3.1, "blueRed": 0.3, "glareShare": 0.0, "fallback": False,
    }
    log = gl.DiscCropLog(path, resume=False)
    log.add("images/0_0.jpg", disc, {"discX": 0.31, "discY": -0.09}, 0.0141, {"cropBox": [100, 200, 456], "cropOutsideFundus": 0.0}, {"discOrigin": [40, 30], "discDiameter": 1830})
    log.close()
    log = gl.DiscCropLog(path, resume=True)
    log.add("images/0_0.jpg", {**disc, "x": 0.32}, {"discX": 0.31, "discY": -0.09}, 0.2, {"cropBox": [101, 200, 456], "cropOutsideFundus": 0.01}, {"discOrigin": [40, 30], "discDiameter": 1830})
    log.close()
    rows = gl.read_disc_crop(path)
    assert list(rows) == ["images/0_0.jpg"]
    r = rows["images/0_0.jpg"]
    assert r["opticDiscX"] == 0.32 and r["locatorsDisagree"] == 1.0 and r["cropLeft"] == 141 and r["cropTop"] == 230 and r["fundusSide"] == 1830
    # a fresh ingest starts the file again
    gl.DiscCropLog(path, resume=False).close()
    assert gl.read_disc_crop(path) == {}


def test_file_format_reads_the_bytes_not_the_name_and_the_config_documents_the_crop():
    assert gl.file_format(b"\xff\xd8\xff\xe0rest") == "JPEG"
    assert gl.file_format(b"\x89PNG\r\n\x1a\nrest") == "PNG"
    assert gl.file_format(b"GIF89a") == "other"
    cfg = json.loads((Path(__file__).resolve().parents[1] / "datasets" / "glaucoma.json").read_text(encoding="utf-8"))
    gl.check_precrop(cfg)
    with pytest.raises(gl.MetadataError, match="preCrop"):
        gl.check_precrop({**cfg, "preCrop": {**cfg["preCrop"], "circleShrink": 1.0}})

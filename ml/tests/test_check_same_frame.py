"""check_same_frame: a re-cropped, rescaled, caliper-marked copy is found; the duplicate check binds the result.

The search itself needs OpenCV (skipped without it); the binding to split.csv and the
duplicate-check verdicts are plain Python and always run.
"""
from __future__ import annotations

import hashlib
import io
import json

import check_duplicate_leakage as dup
import check_same_frame as sf
import imaging_common as ic
import numpy as np
import pytest
import split_grouped as sg
from imaging_process import ManifestWriter, ProcessingSpec
from PIL import Image

SLUG = "demo-frames"


def pair(a: str, b: str, ga: str, gb: str, la: int = 0, lb: int = 0, r: float = 0.9) -> dict:
    return {"a": a, "b": b, "groupA": ga, "groupB": gb, "labelA": la, "labelB": lb, "r": r}


# ── pure logic ─────────────────────────────────────────────────────────


def test_binding_to_split_rows_and_the_verdicts():
    rows = [
        ic.SplitRow("images/a.png", "g1", 0, "train", "g1"),
        ic.SplitRow("images/b.png", "g2", 0, "holdout", "g2"),
        ic.SplitRow("images/c.png", "g3", 0, "train", "g3"),
        ic.SplitRow("images/d.png", "g4", 0, "train", "g3"),
    ]
    cross = [pair("images/a.png", "images/b.png", "g1", "g2")]
    b = sf.bind_to_split(cross, rows)
    assert b["crossSplit"] == 1 and b["crossSplitExamples"][0]["sides"] == ["train", "holdout"]
    assert sf.binding_verdict(cross, b) == "leaking"
    unmerged = [pair("images/a.png", "images/c.png", "g1", "g3")]
    assert sf.binding_verdict(unmerged, sf.bind_to_split(unmerged, rows)) == "unmerged"
    merged = [pair("images/c.png", "images/d.png", "g3", "g4")]
    assert sf.binding_verdict(merged, sf.bind_to_split(merged, rows)) == "ok"
    assert sf.binding_verdict(merged, None) == "no-split"
    conflict = [pair("images/c.png", "images/d.png", "g3", "g4", 0, 1)]
    assert sf.binding_verdict(conflict, sf.bind_to_split(conflict, rows)) == "label-conflict"


def test_components_and_whether_the_config_merges_them():
    pairs = [pair("x1", "y1", "g1", "g2"), pair("x2", "y2", "g2", "g3"), pair("x3", "y3", "g7", "g8")]
    comps = sf.components(pairs)
    assert comps == [["g1", "g2", "g3"], ["g7", "g8"]]
    assert sf.not_in_config(comps, [["g1", "g2"], ["g3", "g2"]]) == [["g7", "g8"]]
    assert sf.not_in_config(comps, [["g1", "g2", "g3"], ["g8", "g7"]]) == []


# ── the search (OpenCV) ────────────────────────────────────────────────


def texture(seed: int, h: int = 300, w: int = 380) -> np.ndarray:
    """Speckle on a smooth structure, 8-bit, below the overlay level: a stand-in for an ultrasound frame."""
    cv2 = pytest.importorskip("cv2")
    rng = np.random.default_rng(seed)
    speckle = cv2.GaussianBlur(rng.normal(0, 1, (h, w)).astype(np.float32), (0, 0), 1.2)
    structure = cv2.GaussianBlur(rng.normal(0, 1, (h, w)).astype(np.float32), (0, 0), 10)
    img = 110 + 35 * speckle / speckle.std() + 40 * structure / structure.std()
    return np.clip(img, 6, 190).astype(np.uint8)


def recrop_with_calipers(img: np.ndarray, scale: float = 1.3) -> np.ndarray:
    cv2 = pytest.importorskip("cv2")
    crop = img[40:250, 50:330]
    out = cv2.resize(crop, None, fx=scale, fy=scale, interpolation=cv2.INTER_CUBIC)
    for x, y in ((80, 90), (260, 120), (170, 200)):
        cv2.line(out, (x - 6, y), (x + 6, y), 255, 1)
        cv2.line(out, (x, y - 6), (x, y + 6), 255, 1)
    cv2.putText(out, "MAMA ESQUERDA", (20, out.shape[0] - 20), cv2.FONT_HERSHEY_SIMPLEX, 0.6, 255, 1)
    return out


def test_a_recropped_copy_with_calipers_is_found_and_other_frames_are_not():
    pytest.importorskip("cv2")
    a = texture(1)
    images = [a, recrop_with_calipers(a), texture(2), texture(3), texture(4), recrop_with_calipers(texture(5))]
    paths = [f"images/{i}.png" for i in range(len(images))]
    groups = ["case-1", "case-2", "case-3", "case-4", "case-5", "case-6"]
    found = sf.find_same_frames(images, paths, groups, [0] * len(images))
    assert [(p["a"], p["b"]) for p in found["pairs"]] == [("images/0.png", "images/1.png")]
    p = found["pairs"][0]
    assert p["r"] >= 0.7 and p["inliers"] >= 20 and abs(p["scale"] - 1.3) < 0.05
    assert found["crossGroupR"]["atLeast"]["0.7"] == 1
    assert sf.components(found["pairs"]) == [["case-1", "case-2"]]


def test_lazy_images_read_from_disk_give_the_same_result_as_a_list(tmp_path):
    pytest.importorskip("cv2")
    a = texture(1)
    images = [a, recrop_with_calipers(a), texture(2), texture(3), texture(4), recrop_with_calipers(texture(5))]
    paths = [f"images/{i}.png" for i in range(len(images))]
    for p, img in zip(paths, images):
        (tmp_path / p).parent.mkdir(parents=True, exist_ok=True)
        Image.fromarray(img).save(tmp_path / p, format="PNG")
    lazy = sf.LazyImages(tmp_path, paths, cache=2)
    assert len(lazy) == 6 and np.array_equal(lazy[1], images[1]) and np.array_equal(next(iter(lazy)), images[0])
    assert np.array_equal(lazy[1], lazy[1]) and len(lazy._cache) <= 2  # a repeated index is served from the cache
    lazy[3], lazy[4]
    assert list(lazy._cache) == [3, 4]  # the two most recently used stay
    groups = ["case-1", "case-2", "case-3", "case-4", "case-5", "case-6"]
    found_list = sf.find_same_frames(images, paths, groups, [0] * len(images))
    found_lazy = sf.find_same_frames(lazy, paths, groups, [0] * len(images))
    assert found_lazy["images"] == 6 and found_lazy["candidatePairs"] == found_list["candidatePairs"]
    assert [(p["a"], p["b"], p["inliers"]) for p in found_lazy["pairs"]] == [(p["a"], p["b"], p["inliers"]) for p in found_list["pairs"]]
    assert found_lazy["pairs"][0]["r"] == found_list["pairs"][0]["r"]


# ── the duplicate check binds checks/same-frame.json ───────────────────


def png(arr: np.ndarray) -> bytes:
    buf = io.BytesIO()
    Image.fromarray(arr).save(buf, format="PNG")
    return buf.getvalue()


def build(n_groups: int = 24) -> tuple[str, list[ic.SplitRow]]:
    with ManifestWriter(SLUG, ProcessingSpec(channels="L"), source="unit") as w:
        for g in range(n_groups):
            for i in range(2):
                arr = np.random.default_rng(1000 * g + i).integers(0, 256, size=(48, 64), dtype=np.uint8)
                w.add_file(f"g{g:03d}/{i}.png", png(arr), source_member=f"{g}/{i}", group=f"g{g:03d}", label=g % 2)
    sg.split_slug(SLUG)
    return hashlib.sha256(ic.manifest_csv_path(SLUG).read_bytes()).hexdigest(), ic.read_split(SLUG)


def write_same_frame(manifest_sha: str, pairs: list[dict]) -> None:
    out = ic.checks_dir(SLUG) / sf.OUTPUT_NAME
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps({"manifestSha256": manifest_sha, "settings": sf.DEFAULTS, "pairs": pairs}), encoding="utf-8")


def test_duplicate_check_binds_the_same_frame_file(data_root, monkeypatch):
    sha, rows = build()
    # Without the file, and not required: the verdict is unchanged, but says what it did not cover.
    r = dup.check_split(SLUG, 5)
    assert r["verdict"] == "ok" and r["sameFrame"]["status"] == "absent" and "notCovered" in r
    # Required by the config but missing: inconclusive.
    monkeypatch.setattr(dup, "load_dataset_config", lambda slug: {"sameFrameCheck": {"required": True}})
    r = dup.check_split(SLUG, 5)
    assert r["verdict"] == "inconclusive" and r["sameFrame"]["status"] == "missing"

    train = next(x for x in rows if x.split == "train")
    hold = next(x for x in rows if x.split == "holdout")
    other_train = next(x for x in rows if x.split == "train" and x.cluster != train.cluster)
    same_cluster = next(x for x in rows if x.cluster == train.cluster and x.path != train.path)

    write_same_frame(sha, [pair(train.path, hold.path, train.group, hold.group, train.label, hold.label)])
    r = dup.check_split(SLUG, 5)
    assert r["verdict"] == "leaking" and r["sameFrame"]["crossSplit"] == 1

    write_same_frame(sha, [pair(train.path, other_train.path, train.group, other_train.group)])
    r = dup.check_split(SLUG, 5)
    assert r["verdict"] == "inconclusive" and r["sameFrame"]["unmerged"] == 1

    write_same_frame(sha, [pair(train.path, same_cluster.path, train.group, same_cluster.group)])
    r = dup.check_split(SLUG, 5)
    assert r["verdict"] == "ok" and r["sameFrame"]["status"] == "checked" and "notCovered" not in r
    assert dup.SAME_FRAME_COVERAGE in r["coverage"]

    write_same_frame("0" * 64, [])
    r = dup.check_split(SLUG, 5)
    assert r["verdict"] == "inconclusive" and r["sameFrame"]["status"] == "stale"


# ── "rows": "main" leaves the external set out and says so ─────────────


def build_with_external(n_groups: int = 24, n_external: int = 4) -> tuple[str, list[ic.SplitRow]]:
    """build() plus n_external rows of source "ext", which the split sends to 'external' (split.externalSources)."""
    with ManifestWriter(SLUG, ProcessingSpec(channels="L"), source="unit") as w:
        for g in range(n_groups):
            for i in range(2):
                arr = np.random.default_rng(1000 * g + i).integers(0, 256, size=(48, 64), dtype=np.uint8)
                w.add_file(f"g{g:03d}/{i}.png", png(arr), source_member=f"{g}/{i}", group=f"g{g:03d}", label=g % 2)
        for e in range(n_external):
            arr = np.random.default_rng(50_000 + e).integers(0, 256, size=(48, 64), dtype=np.uint8)
            w.add_file(f"ext/{e}.png", png(arr), source_member=f"ext/{e}", group=f"ext{e:03d}", label=0, source="ext")
    sg.split_slug(SLUG, external_sources=["ext"])
    return hashlib.sha256(ic.manifest_csv_path(SLUG).read_bytes()).hexdigest(), ic.read_split(SLUG)


def test_select_rows_keeps_every_row_or_leaves_out_the_external_sources():
    rows = [{"path": "a", "extra": {"source": "unit"}}, {"path": "b", "extra": {"source": "ext"}}, {"path": "c", "extra": {}}]
    assert sf.select_rows(rows, "all", ["ext"]) == (rows, [])
    kept, left_out = sf.select_rows(rows, "main", ["ext"])
    assert [r["path"] for r in kept] == ["a", "c"] and left_out == ["ext"]
    assert sf.select_rows(rows, "main", None) == (rows, [])  # no external sources configured: nothing to leave out
    with pytest.raises(ValueError):
        sf.select_rows(rows, "some", ["ext"])
    with pytest.raises(ValueError):
        sf.select_rows(rows[1:2], "main", ["ext"])  # every row external
    assert sf.DEFAULTS["rows"] == "all" and sf.settings_for("no-such-slug", {"rows": "main"})["rows"] == "main"


def test_rows_main_leaves_out_the_external_set_and_the_duplicate_check_still_binds_the_file(data_root, monkeypatch):
    pytest.importorskip("cv2")
    sha, rows = build_with_external()
    assert sum(1 for r in rows if r.split == "external") == 4
    result = sf.check_slug(SLUG, {**sf.DEFAULTS, "rows": "main"}, [], external_sources=["ext"])
    assert result["rows"] == "main" and result["manifestImages"] == 52 and result["images"] == 48
    assert result["imagesLeftOut"] == 4 and result["sourcesLeftOut"] == ["ext"] and result["rowsNote"] == sf.ROWS_NOTE_MAIN
    assert result["settings"]["rows"] == "main" and result["manifestSha256"] == sha
    assert result["pairs"] == [] and result["verdict"] == "ok"
    everything = sf.check_slug(SLUG, {**sf.DEFAULTS, "rows": "all"}, [], external_sources=["ext"])
    assert everything["rows"] == "all" and everything["images"] == 52 and everything["imagesLeftOut"] == 0 and "rowsNote" not in everything
    # The file names the whole manifest's SHA-256, so the duplicate check binds it to split.csv as current.
    sf.write_result(result, SLUG)
    monkeypatch.setattr(dup, "load_dataset_config", lambda slug: {"sameFrameCheck": {"required": True, "rows": "main"}})
    r = dup.check_split(SLUG, 5)
    assert r["verdict"] == "ok" and r["sameFrame"]["status"] == "checked" and r["sameFrame"]["pairs"] == 0
    assert r["external"]["images"] == 4

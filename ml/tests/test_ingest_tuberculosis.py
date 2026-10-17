"""The TBX11K adapter's label and group logic (ml/scripts/ingest/tuberculosis.py) on synthetic rows.

No network and no data root: only the pure list, COCO, label, group and probe functions are exercised.
"""
from __future__ import annotations

import copy
import importlib.util
import json
from pathlib import Path

import pytest

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "ingest" / "tuberculosis.py"
_spec = importlib.util.spec_from_file_location("ingest_tuberculosis", SCRIPT)
tb = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(tb)

CONFIG = json.loads((Path(__file__).resolve().parents[1] / "datasets" / "tuberculosis.json").read_text(encoding="utf-8"))

CATS = [
    {"id": 1, "name": "ActiveTuberculosis", "supercategory": "Tuberculosis"},
    {"id": 2, "name": "ObsoletePulmonaryTuberculosis", "supercategory": "Tuberculosis"},
    {"id": 3, "name": "PulmonaryTuberculosis", "supercategory": "Tuberculosis"},
]
TRAIN_LIST = "tb/tb0001.png\ntb/tb0002.png\ntb/tb0003.png\ntb/tb0004.png\nhealth/h0001.png\nsick/s0001.png\n"
VAL_LIST = "tb/tb0010.png\nhealth/h0002.png\nsick/s0002.png\n\n"


def coco(names: list[str], boxes: dict[str, list[int]]) -> dict:
    """A TBX11K-style COCO file: every listed image, boxes of the given categories."""
    images = [{"id": i + 1, "file_name": n, "width": 512, "height": 512, "date_captured": "2020-06-24", "license": 1} for i, n in enumerate(names)]
    ids = {n: i + 1 for i, n in enumerate(names)}
    anns = []
    for n, cats in boxes.items():
        for c in cats:
            anns.append({"id": len(anns) + 1, "image_id": ids[n], "category_id": c, "bbox": [10, 10, 50, 50], "area": 2500, "iscrowd": 0})
    return {"info": [], "licenses": [], "categories": copy.deepcopy(CATS), "images": images, "annotations": anns}


def parsed(train_boxes: dict | None = None, val_boxes: dict | None = None, train_list: str = TRAIN_LIST, val_list: str = VAL_LIST):
    lists = {"train": tb.parse_list(train_list, "train"), "val": tb.parse_list(val_list, "val")}
    names = {p: [f"{f}/{s}.png" for f, s in lists[p]] for p in lists}
    tboxes = {"tb/tb0001.png": [1, 1], "tb/tb0002.png": [2], "tb/tb0003.png": [1, 2]} if train_boxes is None else train_boxes
    vboxes = {"tb/tb0010.png": [3]} if val_boxes is None else val_boxes
    docs = {"train": coco(names["train"], tboxes), "val": coco(names["val"], vboxes)}
    return lists, {p: tb.parse_coco(docs[p], p) for p in docs}


def test_labels_types_sources_and_groups():
    lists, ann = parsed()
    records, drops = tb.build_records(lists, ann)
    r = {n: (x["label"], x["source"], x["extra"]["tb_type"], x["group"]) for n, x in records.items()}
    assert r["tb/tb0001.png"] == (1, "tbx11k", "active", "tbx11k-tb0001")
    assert r["tb/tb0002.png"] == (1, "tbx11k", "latent", "tbx11k-tb0002")
    assert r["tb/tb0003.png"] == (1, "tbx11k", "active+latent", "tbx11k-tb0003")
    assert r["tb/tb0004.png"] == (1, "tbx11k", tb.NO_BOX, "tbx11k-tb0004")  # TB folder, no JSON box: still TB
    assert r["health/h0001.png"] == (0, "tbx11k", "none", "tbx11k-h0001")
    assert r["health/h0002.png"] == (0, "tbx11k", "none", "tbx11k-h0002")
    assert r["sick/s0001.png"][:2] == (0, "tbx11k-sick") and r["sick/s0002.png"][:2] == (0, "tbx11k-sick")
    # category 3 (unknown TB type) is dropped as the plan's "uncertain", never fetched
    assert "tb/tb0010.png" not in records and drops == {tb.DROP_UNCERTAIN: ["tb/tb0010.png"]}
    x = records["tb/tb0001.png"]
    assert x["member"] == "TBX11K/imgs/tb/tb0001.png" and x["rel"] == "tb/tb0001.png"
    assert x["extra"] == {"tbx11k_class": "tb", "tbx11k_list": "train", "tb_type": "active", "tb_boxes": 2}
    assert records["health/h0002.png"]["extra"]["tbx11k_list"] == "val"
    # one image is one group (one X-ray per person)
    assert len({x["group"] for x in records.values()}) == len(records)


def test_summary_and_expected_counts():
    lists, ann = parsed()
    records, drops = tb.build_records(lists, ann)
    s = tb.summarise(records, drops, ann)
    assert (s["positive"], s["negative"], s["sickExternal"], s["uncertainDropped"]) == (4, 2, 2, 1)
    assert s["tbTypesByList"] == {"train": {"active": 1, "active+latent": 1, "latent": 1, tb.NO_BOX: 1}}
    assert s["jsonImageSizes"] == {"512x512": 9} and s["groups"] == 8
    assert s["listedImages"] == {"dropped": 1, "train": 6, "val": 2}
    tb.check_expected(s, {"positive": 4, "negative": 2, "sickExternal": 2})
    with pytest.raises(tb.MetadataError, match="counts differ"):
        tb.check_expected(s, {"positive": 800, "negative": 2, "sickExternal": 2})


@pytest.mark.parametrize("folder", ["health", "sick"])
def test_a_box_on_a_healthy_or_sick_image_stops(folder):
    name = "health/h0001.png" if folder == "health" else "sick/s0001.png"
    lists, ann = parsed(train_boxes={"tb/tb0001.png": [1], name: [1]})
    with pytest.raises(tb.MetadataError, match="carries TB boxes"):
        tb.build_records(lists, ann)


@pytest.mark.parametrize("line", ["extra/da+db/train/x1.png", "test/t0001.png", "imgs/tb/tb0001.png", "tb/tb0001.jpg", "health/../h1.png"])
def test_list_lines_outside_the_three_folders_stop(line):
    with pytest.raises(tb.MetadataError, match="is not tb/, health/ or sick/"):
        tb.parse_list(f"tb/tb0001.png\n{line}\n", "train")


def test_an_empty_list_stops():
    with pytest.raises(tb.MetadataError, match="empty"):
        tb.parse_list("\n\n", "val")


def test_an_image_on_both_lists_stops():
    lists, ann = parsed(val_list="tb/tb0001.png\nhealth/h0002.png\n", val_boxes={"tb/tb0001.png": [1]})
    with pytest.raises(tb.MetadataError, match="on both the train and the val list"):
        tb.build_records(lists, ann)


def test_a_list_and_its_json_must_name_the_same_images():
    lists, ann = parsed()
    del ann["val"]["health/h0002.png"]
    with pytest.raises(tb.MetadataError, match="list and its JSON differ"):
        tb.build_records(lists, ann)


def test_one_stem_in_two_folders_stops():
    lists, ann = parsed(train_list=TRAIN_LIST + "sick/tb0002.png\n")
    with pytest.raises(tb.MetadataError, match="names two images"):
        tb.build_records(lists, ann)


def test_coco_categories_and_annotations_are_checked():
    doc = coco(["tb/tb0001.png"], {"tb/tb0001.png": [1]})
    assert tb.parse_coco(doc, "train")["tb/tb0001.png"] == {"categories": {1}, "boxes": 1, "width": 512, "height": 512}
    renamed = copy.deepcopy(doc)
    renamed["categories"][1]["name"] = "LatentTuberculosis"
    with pytest.raises(tb.MetadataError, match="categories"):
        tb.parse_coco(renamed, "train")
    stray = copy.deepcopy(doc)
    stray["annotations"][0]["image_id"] = 99
    with pytest.raises(tb.MetadataError, match="points at no image"):
        tb.parse_coco(stray, "train")
    unknown = copy.deepcopy(doc)
    unknown["annotations"][0]["category_id"] = 4
    with pytest.raises(tb.MetadataError, match="category 4"):
        tb.parse_coco(unknown, "train")
    twice = copy.deepcopy(doc)
    twice["images"].append({**twice["images"][0], "id": 2})
    with pytest.raises(tb.MetadataError, match="listed twice"):
        tb.parse_coco(twice, "train")


def test_classify_and_group_key():
    assert tb.classify("tb", {1, 2}) == (1, "active+latent", "tbx11k")
    assert tb.classify("tb", {3}) == (None, "uncertain", None)
    assert tb.classify("tb", {1, 3}) == (None, "uncertain", None)
    assert tb.classify("health", set()) == (0, "healthy", "tbx11k")
    assert tb.classify("sick", set()) == (0, "sick-non-tb", "tbx11k-sick")
    with pytest.raises(tb.MetadataError):
        tb.classify("extra", set())
    assert tb.group_key("h0001") == "tbx11k-h0001"
    with pytest.raises(tb.MetadataError):
        tb.group_key("")


def test_parse_xml_reads_objects_and_difficult_flags():
    xml = (
        b"<annotation><filename>tb0099</filename><size><width>2840</width><height>2827</height></size>"
        b"<object><name>ObsoletePulmonaryTuberculosis</name><difficult>1</difficult>"
        b"<bndbox><xmin>1446</xmin><ymin>250</ymin><xmax>2007</xmax><ymax>1017</ymax></bndbox></object></annotation>"
    )
    info = tb.parse_xml(xml)
    assert info == {"width": 2840, "height": 2827, "objects": [{"name": "ObsoletePulmonaryTuberculosis", "difficult": 1, "box": [1446, 250, 2007, 1017]}]}


def test_size_probe_finds_a_size_shortcut_and_not_a_random_one():
    import random

    rng = random.Random(1)
    labels = [1] * 40 + [0] * 160
    shortcut = [400_000 + rng.randint(0, 1000) if y else 300_000 + rng.randint(0, 1000) for y in labels]
    r = tb.size_probe(shortcut, labels)
    assert r["majorityRate"] == 0.8 and r["cvAccuracy"] == 1.0 and r["aboveMajorityByGateMargin"] and r["rawSizeAuroc"] == 1.0
    noise = [rng.randint(300_000, 400_000) for _ in labels]
    r = tb.size_probe(noise, labels)
    assert not r["aboveMajorityByGateMargin"] and r["bytesByLabel"]["1"]["n"] == 40


def test_images_to_save_counts_what_is_left():
    exp = {"positive": 800, "negative": 3800, "sickExternal": 3800}
    assert tb.images_to_save(exp, no_sick=False) == 8400
    assert tb.images_to_save(exp, no_sick=True) == 4600
    assert tb.images_to_save(exp, no_sick=True, already=4000) == 600
    assert tb.images_to_save(exp, no_sick=True, already=5000) == 0


def test_config_matches_the_adapter():
    ids = [s["id"] for s in CONFIG["sources"]]
    assert ids[0] == tb.SOURCE_ID  # the Ingest frame's default source
    assert tb.SICK_SOURCE_ID in ids and tb.SICK_SOURCE_ID in CONFIG["split"]["externalSources"]
    assert "nlm-shenzhen" in CONFIG["split"]["externalSources"]
    assert next(s for s in CONFIG["sources"] if s["id"] == "nlm-shenzhen")["neverShow"] is True
    assert CONFIG["labels"]["verifiedFromData"] is True and CONFIG["group"]["verifiedFromData"] is True
    exp = CONFIG["expected"]
    assert (exp["positive"], exp["negative"], exp["sickExternal"]) == (800, 3800, 3800)
    f = CONFIG["sources"][0]["files"][0]
    assert f["bytes"] == 3306757175 and f["fileMembers"] == 13101 and "confirm=t" in f["url"]
    # the split decision of 2026-10-13 (split:tuberculosis): 2 pHash bits on evidence, strata = label x source
    split = CONFIG["split"]
    assert split["nearDuplicateMaxDistance"] == 2 and "split-evidence.json" in split["nearDuplicateNote"]
    assert split["stratifyByExtra"] == ["source"] and split["holdoutFraction"] == 0.2 and split["maxMergedClusterShare"] == 0.05


# ── the metadata-only probe on a synthetic split (temporary data root) ──


def _write_probe_root(root: Path, *, size_tracks_label: bool) -> None:
    """A synthetic manifest.csv and split.csv: 48 healthy and 12 TB images, one image per group, no external rows."""
    import csv  # noqa: PLC0415
    import random  # noqa: PLC0415

    from imaging_common import SPLIT_COLUMNS  # noqa: PLC0415
    from imaging_process import MANIFEST_COLUMNS  # noqa: PLC0415

    folder = root / "imaging" / "tuberculosis"
    folder.mkdir(parents=True)
    rng = random.Random(20261007)
    manifest, split = [], []
    for i in range(60):
        label = 1 if i % 5 == 0 else 0
        if size_tracks_label:
            source_bytes, saved_bytes = (400_000 if label else 330_000) + 37 * i, (72_000 if label else 64_000) + 11 * i
        else:
            source_bytes, saved_bytes = rng.randint(300_000, 400_000), rng.randint(60_000, 75_000)
        cls = "tb" if label else "health"
        extra = {
            "source_width": 512, "source_height": 512, "source_mode": "RGB", "source_bits": 8, "source_bytes": source_bytes,
            "tbx11k_class": cls, "tbx11k_list": "val" if i % 4 == 0 else "train", "tb_type": "active" if label else "none", "tb_boxes": label,
            "source": "tbx11k", "upscaled": False,
        }
        path, group = f"images/{cls}/x{i:04d}.png", f"tbx11k-x{i:04d}"
        manifest.append([path, f"TBX11K.zip:TBX11K/imgs/{cls}/x{i:04d}.png", group, label, f"{i:064x}", f"{i:016x}", 384, 384, "L", saved_bytes, json.dumps(extra)])
        split.append([path, group, label, "holdout" if i >= 45 else "train", group])
    for name, header, rows in (("manifest.csv", MANIFEST_COLUMNS, manifest), ("split.csv", SPLIT_COLUMNS, split)):
        with (folder / name).open("w", encoding="utf-8", newline="") as f:
            w = csv.writer(f, lineterminator="\n")
            w.writerow(header)
            w.writerows(rows)


def test_the_probe_writes_a_bound_4b_file_that_compute_baselines_records(data_root):
    import compute_baselines as cb  # noqa: PLC0415
    from imaging_metrics import file_sha256  # noqa: PLC0415

    _write_probe_root(data_root, size_tracks_label=True)
    r = tb.probe(data_root)
    folder = data_root / "imaging" / "tuberculosis"
    assert (r["trainImages"], r["holdoutImages"], r["externalImages"]) == (45, 15, 0)
    assert r["splitSha256"] == file_sha256(folder / "split.csv") and r["manifestSha256"] == file_sha256(folder / "manifest.csv")
    assert set(r["probes"]) == {name for name, _ in tb.PROBE_FAMILIES}
    # every image is 512x512 8-bit RGB saved at 384x384 L: geometry and mode carry nothing
    assert {"source_width", "source_height", "source_bits", "source_rgb", "saved_width", "saved_height"} <= set(r["constantFeatures"])
    geometry = next(v for k, v in r["probes"].items() if k.startswith("sourceSizeAndMode"))
    assert geometry["holdout"]["aboveMajority"] is False
    # the byte sizes were made to track the label, and the probe must say so, for the saved file too
    saved = next(v for k, v in r["probes"].items() if k.startswith(tb.VISIBLE_FAMILY_PREFIX))
    assert saved["features"] == ["saved_bytes"] and saved["holdout"]["auroc"] == 1.0 and saved["holdout"]["aboveMajorityByGateMargin"] is True
    assert r["strongestVisibleToModel"]["auroc"] == 1.0 and r["strongestHoldoutBaseline"]["auroc"] == 1.0
    assert "above the majority rate" in r["answer"] and "not above" not in r["answer"]
    assert Path(r["written"]) == folder / "checks" / "metadata-probe.json"
    # compute_baselines.py reads it as a Phase 4b probe file: every family is classified by its generic name,
    # the saved bytes count toward the bar, the source-file families are recorded beside it
    doc = json.loads(Path(r["written"]).read_text(encoding="utf-8"))
    fams = cb.probe_families(doc)
    assert set(fams) == set(r["probes"])
    assert {k: cb.family_visibility("tuberculosis", k, "metadata-probe.json") for k in fams} == {k: k.startswith(tb.VISIBLE_FAMILY_PREFIX) for k in fams}
    recorded = {e["id"]: e for e in cb.recorded_probes("tuberculosis", data_root, r["splitSha256"], r["manifestSha256"], 15)}
    assert recorded["probe:4b-metadata-probe"]["countsTowardStrongest"] is True and recorded["probe:4b-metadata-probe"]["holdout"]["auroc"] == 1.0
    assert recorded["probe:4b-metadata-probe:unseen"]["countsTowardStrongest"] is False
    with pytest.raises(cb.BaselineError, match="re-run the Phase 4b probe"):
        cb.recorded_probes("tuberculosis", data_root, "0" * 64, r["manifestSha256"], 15)


def test_the_probe_reports_no_signal_when_bytes_do_not_track_the_label(data_root):
    _write_probe_root(data_root, size_tracks_label=False)
    r = tb.probe(data_root)
    assert r["strongestHoldoutBaseline"]["accuracy"] <= r["holdoutMajorityRate"] + tb.GATE_MARGIN
    assert all(not v["holdout"]["aboveMajorityByGateMargin"] for v in r["probes"].values())
    assert "within the 10-point gate margin" in r["answer"]


def test_every_tuberculosis_manifest_extra_is_classified_for_the_bar():
    """compute_baselines.py must place every extra the adapter writes: used (a non-disease fact) or left out with a reason."""
    import compute_baselines as cb  # noqa: PLC0415

    lists, ann = parsed()
    records, _ = tb.build_records(lists, ann)
    extras = {k for r in records.values() for k in r["extra"]} | {"source_bytes", "source_sha256"}  # the ingest adds these two per image
    assert extras <= cb.classified_fields("tuberculosis")
    assert cb.METADATA_EXTRAS["tuberculosis"] == {"tbx11k_list": "tbx11kList", "source_bytes": "sourceFileBytes"}
    assert {"tbx11k_class", "tb_type", "tb_boxes", "source_sha256"} <= set(cb.LEFT_OUT_FIELDS["tuberculosis"])
    for name in cb.METADATA_EXTRAS["tuberculosis"].values():
        assert cb.feature_visibility(name) is False  # dataset and source-file facts the sidecar never receives
    assert [p[0] for p in cb.SLUG_PROBES["tuberculosis"]] == ["probe:source-file-size"]

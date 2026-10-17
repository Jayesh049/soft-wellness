"""The BUS-BRA adapter's label and group logic (ml/scripts/ingest/breast-cancer.py) on synthetic rows.

No network and no data root: only the pure parsing functions are exercised.
"""
from __future__ import annotations

import importlib.util
from pathlib import Path

import pytest

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "ingest" / "breast-cancer.py"
_spec = importlib.util.spec_from_file_location("ingest_breast_cancer", SCRIPT)
bc = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(bc)

HEADER = "ID,Case,Histology,Pathology,BIRADS,Device,Width,Height,Side,BBOX\n"


def csv_rows(*rows: str) -> str:
    return HEADER + "".join(r + "\n" for r in rows)


GOOD = csv_rows(
    'bus_0001-l,1,invasive ductal carcinoma,malignant,4,GE Logiq 7 @10-14MHz,274,353,left,"[91,24,103,79]"',
    'bus_0001-r,1,invasive ductal carcinoma,malignant,4,GE Logiq 7 @10-14MHz,275,353,right,"[102,24,82,79]"',
    'bus_0002-s,2,fibroadenoma,benign,5,GE Logiq 5 @10-12MHz,300,400,single,"[1,2,3,4]"',
    'bus_0010-l,10,cyst,benign,2,Toshiba Aplio 300 @12-14 MHz,290,380,left,"[1,2,3,4]"',
    'bus_0010-r,10,cyst,benign,2,Toshiba Aplio 300 @12-14 MHz,291,380,right,"[1,2,3,4]"',
)


def test_labels_come_from_pathology_and_groups_from_case():
    meta = bc.parse_bus_data(GOOD)
    assert {k: v["label"] for k, v in meta.items()} == {
        "bus_0001-l": 1,
        "bus_0001-r": 1,
        "bus_0002-s": 0,
        "bus_0010-l": 0,
        "bus_0010-r": 0,
    }
    # the two panels of a case share one group; the group is the Case, zero-padded
    assert meta["bus_0001-l"]["group"] == meta["bus_0001-r"]["group"] == "bus-case-0001"
    assert meta["bus_0010-r"]["group"] == "bus-case-0010"
    # BI-RADS is kept for reporting but never decides the label: a benign biopsy with BI-RADS 5 stays 0
    assert meta["bus_0002-s"]["label"] == 0 and meta["bus_0002-s"]["extra"]["birads"] == "5"
    assert meta["bus_0010-l"]["extra"] == {
        "case": 10,
        "side": "left",
        "device": "Toshiba Aplio 300 @12-14 MHz",
        "histology": "cyst",
        "birads": "2",
        "csvWidth": 290,
        "csvHeight": 380,
    }
    summary = bc.summarise(meta)
    assert summary["images"] == {"0": 3, "1": 2} and summary["cases"] == {"0": 2, "1": 1}


@pytest.mark.parametrize(
    "row, message",
    [
        ('bus_0003-s,3,x,suspicious,4,GE,300,400,single,"[]"', "neither benign nor malignant"),
        ('bus_0003-s,3,x,normal,1,GE,300,400,single,"[]"', "neither benign nor malignant"),
        ('bus_0003-s,4,x,benign,3,GE,300,400,single,"[]"', "does not match Case"),
        ('bus_0003-l,3,x,benign,3,GE,300,400,right,"[]"', "Side"),
        ('bus_3-s,3,x,benign,3,GE,300,400,single,"[]"', "is not bus_NNNN"),
        ('bus_0003-s,3,,benign,3,GE,300,400,single,"[]"', "no Histology"),
    ],
)
def test_contradictions_stop_the_ingest(row, message):
    with pytest.raises(bc.MetadataError, match=message):
        bc.parse_bus_data(csv_rows(row))


def test_a_case_with_two_labels_stops_the_ingest():
    text = csv_rows(
        'bus_0004-l,4,fibroadenoma,benign,3,GE,300,400,left,"[]"',
        'bus_0004-r,4,invasive ductal carcinoma,malignant,5,GE,300,400,right,"[]"',
    )
    with pytest.raises(bc.MetadataError, match="both benign and malignant"):
        bc.parse_bus_data(text)


def test_a_repeated_id_or_a_missing_column_stops_the_ingest():
    row = 'bus_0005-s,5,cyst,benign,2,GE,300,400,single,"[]"'
    with pytest.raises(bc.MetadataError, match="appears twice"):
        bc.parse_bus_data(csv_rows(row, row))
    with pytest.raises(bc.MetadataError, match="lacks the columns"):
        bc.parse_bus_data("ID,Pathology\nbus_0005-s,benign\n")


def test_author_folds_must_be_case_disjoint_and_agree_on_the_label():
    meta = bc.parse_bus_data(GOOD)
    head = "ID,Pathology,kFold\n"
    ok = head + "bus_0001-l,malignant,3\nbus_0001-r,malignant,3\nbus_0002-s,benign,1\nbus_0010-l,benign,2\nbus_0010-r,benign,2\n"
    assert bc.parse_folds(ok, meta, name="5-fold") == {"bus_0001-l": 3, "bus_0001-r": 3, "bus_0002-s": 1, "bus_0010-l": 2, "bus_0010-r": 2}
    straddle = ok.replace("bus_0001-r,malignant,3", "bus_0001-r,malignant,4")
    with pytest.raises(bc.MetadataError, match="more than one fold"):
        bc.parse_folds(straddle, meta, name="5-fold")
    relabelled = ok.replace("bus_0002-s,benign,1", "bus_0002-s,malignant,1")
    with pytest.raises(bc.MetadataError, match="unlike bus_data.csv"):
        bc.parse_folds(relabelled, meta, name="5-fold")
    with pytest.raises(bc.MetadataError, match="covers 4 images"):
        bc.parse_folds(head + "\n".join(ok.splitlines()[1:5]) + "\n", meta, name="5-fold")


def test_masks_are_separated_from_images():
    names = [
        "BUSBRA/",
        "BUSBRA/Images/",
        "BUSBRA/Images/bus_0001-l.png",
        "BUSBRA/Images/bus_0002-s.png",
        "BUSBRA/Masks/mask_0001-l.png",
        "BUSBRA/Masks/mask_0002-s.png",
        "BUSBRA/bus_data.csv",
        "BUSBRA/LICENSE.txt",
    ]
    images, masks, other = bc.classify_members(names)
    assert images == {"bus_0001-l": "BUSBRA/Images/bus_0001-l.png", "bus_0002-s": "BUSBRA/Images/bus_0002-s.png"}
    assert masks == ["BUSBRA/Masks/mask_0001-l.png", "BUSBRA/Masks/mask_0002-s.png"]
    assert other == ["BUSBRA/bus_data.csv", "BUSBRA/LICENSE.txt"]


def test_config_joins_the_cases_that_hold_one_frame_and_requires_the_same_frame_check():
    import json

    cfg = json.loads((Path(__file__).resolve().parents[1] / "datasets" / "breast-cancer.json").read_text(encoding="utf-8"))
    merges = cfg["split"]["mergeGroups"]
    assert [m["groups"] for m in merges] == [
        ["bus-case-0044", "bus-case-0065"],
        ["bus-case-0056", "bus-case-0091"],
        ["bus-case-0341", "bus-case-0356"],
    ]
    for m in merges:
        assert all(g == bc.group_of(int(g[-4:])) for g in m["groups"]) and m["reason"].strip()
    assert cfg["sameFrameCheck"]["required"] is True and cfg["sameFrameCheck"]["minCorrelation"] == 0.7
    # Case is a case key, not a proven patient key
    assert cfg["group"]["level"] == "case"


def test_changed_counts_stop_the_ingest():
    summary = bc.summarise(bc.parse_bus_data(GOOD))
    bc.check_expected(summary, {"images": 5, "patients": 3, "benignPatients": 2, "malignantPatients": 1})
    with pytest.raises(bc.MetadataError, match="counts differ"):
        bc.check_expected(summary, {"images": 1875, "patients": 1064})

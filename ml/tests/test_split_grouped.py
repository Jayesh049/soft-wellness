"""split_grouped: no group straddles, duplicates stay together, stratification, determinism, refusals."""
from __future__ import annotations

import csv
import random
from collections import Counter

import imaging_common as ic
import pytest
import split_grouped as sg


def _hex(v: int) -> str:
    return f"{v & 0xFFFFFFFFFFFFFFFF:016x}"


def row(path: str, group: str, label: int, *, h: int | None = None, sha: str | None = None, variants=None, **extra) -> dict:
    h = random.Random(path).getrandbits(64) if h is None else h
    v = variants or [h] + [random.Random(f"{path}:{k}").getrandbits(64) for k in range(1, 8)]
    return {
        "path": path,
        "source_member": path,
        "group": group,
        "label": label,
        "sha256": sha or f"{random.Random('sha' + path).getrandbits(256):064x}",
        "phash": _hex(v[0]),
        "width": 384,
        "height": 384,
        "mode": "L",
        "bytes": 1000,
        "extra": {"phash8": [_hex(x) for x in v], "source": extra.pop("source", "main"), **extra},
    }


def dataset(neg_groups=50, pos_groups=20, mixed_groups=10, per_group=3) -> list[dict]:
    rows = []
    for kind, n in (("n", neg_groups), ("p", pos_groups), ("m", mixed_groups)):
        for g in range(n):
            for i in range(per_group):
                label = 0 if kind == "n" else 1 if kind == "p" else i % 2
                rows.append(row(f"images/{kind}{g:03d}_{i}.png", f"{kind}{g:03d}", label))
    return rows


def sides(out) -> dict[str, str]:
    return {p: s for p, _, _, s, _ in out}


def test_no_group_straddles_and_counts_are_stratified():
    out, report = sg.make_split(dataset())
    by_group: dict[str, set[str]] = {}
    for _, g, _, s, _ in out:
        by_group.setdefault(g, set()).add(s)
    assert all(len(v) == 1 for v in by_group.values())
    held = Counter(g[0] for g, v in by_group.items() if v == {"holdout"})
    assert held == {"n": 10, "p": 4, "m": 2}  # 20% of each stratum, rounded half up
    assert report["counts"]["holdout"]["groups"] == 16
    assert report["strata"]["negative"] == {"train": 40, "holdout": 10}


def test_exact_duplicates_in_different_groups_are_kept_together():
    rows = dataset()
    rows.append(row("images/copy.png", "zzz-copy", 0, sha=rows[0]["sha256"]))
    out, report = sg.make_split(rows)
    s = sides(out)
    assert s["images/copy.png"] == s[rows[0]["path"]]
    clusters = {p: c for p, _, _, _, c in out}
    assert clusters["images/copy.png"] == clusters[rows[0]["path"]] == "n000"
    assert report["exactDuplicatePairs"] == 1 and report["mergedClusters"] == 1


@pytest.mark.parametrize("flipped_bits,merged", [(6, True), (7, False)])
def test_near_duplicates_within_6_bits_are_merged(flipped_bits, merged):
    rows = dataset()
    base = int(rows[3]["phash"], 16)
    mask = (1 << flipped_bits) - 1  # the lowest bits flipped
    rows.append(row("images/near.png", "zzz-near", 0, h=base ^ mask))
    # Its other orientations are random, so only the identity hash can match.
    out, report = sg.make_split(rows)
    clusters = {p: c for p, _, _, _, c in out}
    assert (clusters["images/near.png"] == clusters[rows[3]["path"]]) is merged
    assert report["nearDuplicatePairsAcrossGroups"] == (1 if merged else 0)


def test_a_rotated_copy_is_merged_through_its_orientation_hashes():
    rows = dataset()
    original = rows[10]
    rotated_variants = [random.Random(k).getrandbits(64) for k in range(8)]
    rotated_variants[3] = int(original["phash"], 16)  # its 270-degree turn equals the original
    rows.append(row("images/rot.png", "zzz-rot", original["label"], variants=rotated_variants))
    out, _ = sg.make_split(rows)
    s = sides(out)
    assert s["images/rot.png"] == s[original["path"]]


def test_same_input_gives_the_same_split_and_another_seed_another():
    a, _ = sg.make_split(dataset())
    b, _ = sg.make_split(list(reversed(dataset())))
    c, _ = sg.make_split(dataset(), seed=sg.SEED + 1)
    assert a == b
    assert a != c


def test_identical_bytes_with_different_labels_stop_the_split():
    rows = dataset()
    rows.append(row("images/conflict.png", "zzz", 1, sha=rows[0]["sha256"]))
    with pytest.raises(sg.SplitError, match="different labels"):
        sg.make_split(rows)


def test_a_giant_merged_cluster_stops_the_split():
    rows = dataset()
    same = 0x0123456789ABCDEF
    for g in range(30):  # 30 groups whose images all hash alike: the hash cannot separate them
        rows.append(row(f"images/alike{g}.png", f"alike{g:02d}", g % 2, h=same ^ (1 << (g % 5))))
    with pytest.raises(sg.SplitError, match="joined 30 groups"):
        sg.make_split(rows)
    out, report = sg.make_split(rows, max_merged_share=0.5)  # a recorded decision may allow it
    assert report["largestMergedCluster"]["groups"] == 30
    assert len({s for p, _, _, s, _ in out if "alike" in p}) == 1


def test_fixed_groups_are_honoured_and_a_straddling_pin_is_refused():
    rows = dataset()
    out, _ = sg.make_split(rows, fixed_holdout_groups=["n001", "p002"], fixed_train_groups=["m000"])
    s = {g: side for _, g, _, side, _ in out}
    assert s["n001"] == s["p002"] == "holdout" and s["m000"] == "train"
    # A copy of a p004 image filed under p003 joins the two patients into one cluster.
    p004_sha = next(r["sha256"] for r in rows if r["group"] == "p004")
    rows.append(row("images/dup.png", "p003", 1, sha=p004_sha))
    with pytest.raises(sg.SplitError, match="pinned to both"):
        sg.make_split(rows, fixed_holdout_groups=["p003"], fixed_train_groups=["p004"])


def test_configured_merge_groups_put_two_keys_of_one_patient_together():
    rows = dataset()
    out, report = sg.make_split(rows, merge_groups=[["p000", "n000"], ["n001", "n002", "n003"]])
    cluster = {g: c for _, g, _, _, c in out}
    side = {g: s for _, g, _, s, _ in out}
    assert cluster["n000"] == cluster["p000"] == "n000" and side["n000"] == side["p000"]
    assert {cluster[g] for g in ("n001", "n002", "n003")} == {"n001"}
    assert report["configuredMerges"] == [["n000", "p000"], ["n001", "n002", "n003"]]
    assert report["mergedClusters"] == 2
    with pytest.raises(sg.SplitError, match=r"unknown \['nobody'\]"):
        sg.make_split(rows, merge_groups=[["n000", "nobody"]])
    with pytest.raises(sg.SplitError, match="two or more"):
        sg.make_split(rows, merge_groups=[["n000", "n000"]])


def test_split_settings_read_merge_groups_from_the_config(monkeypatch):
    cfg = {"split": {"mergeGroups": [{"groups": ["a", "b"], "reason": "one frame under two case numbers"}, ["c", "d"]]}}
    monkeypatch.setattr(sg, "load_dataset_config", lambda slug: cfg)
    assert sg.split_settings("demo")["merge_groups"] == [["a", "b"], ["c", "d"]]
    monkeypatch.setattr(sg, "load_dataset_config", lambda slug: {"split": {}})
    assert sg.split_settings("demo")["merge_groups"] == []


def test_a_hold_out_without_a_class_is_refused():
    rows = [row(f"images/n{i}.png", f"n{i}", 0) for i in range(20)] + [row("images/p.png", "p0", 1)]
    with pytest.raises(sg.SplitError, match="needs both classes"):
        sg.make_split(rows)


def test_external_sources_never_enter_train_or_holdout():
    rows = dataset() + [row(f"images/ext{i}.png", f"ext{i}", i % 2, source="shenzhen") for i in range(6)]
    out, report = sg.make_split(rows, external_sources=["shenzhen"])
    assert {s for p, _, _, s, _ in out if "ext" in p} == {"external"}
    assert report["externalRows"] == 6 and report["counts"]["external"]["images"] == {"0": 3, "1": 3}


def test_stratify_by_extra_keeps_cohorts_in_proportion():
    rows = []
    for g in range(30):
        cohort = "gbm" if g < 20 else "lgg"
        rows += [row(f"images/{g}_{i}.png", f"pt{g:02d}", i % 2, cohort=cohort) for i in range(4)]
    out, report = sg.make_split(rows, fraction=0.3, stratify_extra=["cohort"])
    held = {g for _, g, _, s, _ in out if s == "holdout"}
    assert Counter("gbm" if int(g[2:]) < 20 else "lgg" for g in held) == {"gbm": 6, "lgg": 3}
    assert set(report["strata"]) == {"mixed|cohort=gbm", "mixed|cohort=lgg"}


def test_split_slug_writes_a_valid_split_csv_and_prints_counts(data_root, capsys):
    from imaging_process import MANIFEST_COLUMNS
    import json

    rows = dataset(10, 6, 2)
    mpath = ic.manifest_csv_path("demo")
    mpath.parent.mkdir(parents=True)
    with mpath.open("w", encoding="utf-8", newline="") as f:
        w = csv.writer(f, lineterminator="\n")
        w.writerow(MANIFEST_COLUMNS)
        for r in rows:
            w.writerow([*(r[c] for c in MANIFEST_COLUMNS[:-1]), json.dumps(r["extra"])])
    assert sg.main(["--slug", "demo"]) == 0
    printed = capsys.readouterr().out
    assert "holdout" in printed and "label" in printed
    split = ic.read_split("demo")
    assert len(split) == len(rows) and {r.split for r in split} == {"train", "holdout"}
    report = json.loads(ic.split_report_path("demo").read_text(encoding="utf-8"))
    assert report["settings"]["seed"] == 20261007 and report["manifestRows"] == len(rows)
    first = ic.split_csv_path("demo").read_bytes()
    assert sg.main(["--slug", "demo"]) == 0
    assert ic.split_csv_path("demo").read_bytes() == first  # deterministic


def test_read_split_refuses_a_hand_edited_straddle(data_root):
    path = ic.split_csv_path("demo")
    path.parent.mkdir(parents=True)
    path.write_text(
        "path,group,label,split,cluster\nimages/a.png,p1,0,train,p1\nimages/b.png,p1,1,holdout,p1\n",
        encoding="utf-8",
    )
    with pytest.raises(ic.DataRootError, match="straddles"):
        ic.read_split("demo")
    path.write_text("path,group,label,split,cluster\n../x.png,p1,0,train,p1\n", encoding="utf-8")
    with pytest.raises(ic.DataRootError, match="'\\.\\.'"):
        ic.read_split("demo")

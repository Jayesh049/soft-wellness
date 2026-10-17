"""Model card wording that the 4c review asked for (torch-free, no data needed).

- no folder of this machine (user or organisation name) is copied into a card from gate.json;
- the run time is wall-clock time, and an epoch far longer than the rest is called a pause;
- the hold-out size per stratum (for example per scanner) is listed from split-report.json;
- the processing the model saw is read from the dataset config, not typed in;
- a model that is not served says why at the top (failed the gate, and which conditions), without a number;
- the calibration line states how often each app risk band held a positive image, from predictions.csv;
- the hold-out subsets (holdout_subsets.py) re-cut predictions.csv without re-scoring, and the card prints
  them only when they are bound to the model and predictions it describes.
"""
from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import write_model_card as w  # noqa: E402


def test_scrub_removes_the_repository_folder_in_both_separator_styles():
    repo = w.REPO.resolve()
    windows = f"all four under {repo}\\ml\\artifacts\\imaging-staging\\x"
    posix = f"all four under {repo.as_posix()}/ml/artifacts/imaging-staging/x"
    assert w._scrub(windows) == "all four under ml\\artifacts\\imaging-staging\\x"
    assert w._scrub(posix) == "all four under ml/artifacts/imaging-staging/x"
    assert str(repo) not in w._scrub(f"root is {repo}")
    assert w._scrub("nothing to change") == "nothing to change"


def test_duration_is_wall_clock_and_names_a_paused_epoch():
    meta = {
        "run": {"durationSeconds": 3000},
        "history": [{"epoch": i, "seconds": s} for i, s in enumerate([100.0, 110.0, 2000.0, 105.0, 95.0], start=1)],
    }
    text = w._duration(meta)
    assert text.startswith("3000 s of wall-clock time from start to finish (torch-meta.json run.durationSeconds)")
    assert "; epoch 3 took 2000.0 s, against a median epoch of 105.0 s (torch-meta.json history)" in text
    assert "during that epoch" in text
    steady = {"run": {"durationSeconds": 500}, "history": [{"epoch": i, "seconds": 100.0} for i in range(1, 6)]}
    assert "paused" not in w._duration(steady)
    assert "on the CPU" not in w._duration(steady)


def test_duration_names_every_long_epoch_against_the_true_median():
    """brain-tumor: an even number of epochs takes the mean of the two middle ones, and every epoch over
    LONG_EPOCH_FACTOR times the median is named, not only the longest (4c review of brain-tumor, finding 7)."""
    seconds = [362.9, 342.3, 708.5, 980.4, 825.9, 3878.7, 912.2, 9285.0]
    meta = {"run": {"durationSeconds": 17354}, "history": [{"epoch": i, "seconds": s} for i, s in enumerate(seconds, start=1)]}
    text = w._duration(meta)
    assert "epoch 6 took 3878.7 s, epoch 8 took 9285.0 s, against a median epoch of 869.05 s" in text
    assert "during those epochs" in text and "shared the CPU" in text
    assert "epoch 4 took" not in text


def test_duration_of_a_resumed_run_is_timed_from_the_ledger_and_says_what_a_resume_resets():
    """bone-fracture: two guard stops and two --resume continuations; run.startedAt is the last resume (model review, finding 3)."""
    events = {
        "started": {"event": "started", "at": "2026-10-14T09:56:34+00:00"},
        "finished": {"event": "finished", "at": "2026-10-14T16:25:17+00:00", "durationSeconds": 2627},
    }
    meta = {"run": {"durationSeconds": 2627, "startedAt": "2026-10-14T15:41:30+00:00"}, "history": [{"epoch": i, "seconds": 300.0} for i in range(1, 6)]}
    text = w._duration(meta, events)
    assert text.startswith("23323 s of wall-clock time from the ledger's started line (2026-10-14T09:56:34+00:00) to its finished line")
    assert "from start to finish" not in text
    assert "continued with --resume at least once" in text and "run.startedAt (2026-10-14T15:41:30+00:00" in text
    assert "run.durationSeconds (2627 s" in text and "counts from it only" in text
    assert "AdamW optimiser state reset to zero" in text and "seed + 2" in text
    assert "the seed alone does not reproduce these weights" in text
    # A run never resumed: run.startedAt equals the ledger's start, and the text is the one without a ledger.
    plain = {"run": {"durationSeconds": 2627, "startedAt": "2026-10-14T09:56:34+00:00"}, "history": meta["history"]}
    assert w._duration(plain, events) == w._duration(plain) == "2627 s of wall-clock time from start to finish (torch-meta.json run.durationSeconds)"
    # No ledger events, or no finished line: nothing is inferred.
    assert w._duration(meta, None) == w._duration(meta, {"started": events["started"], "finished": None}) == w._duration(meta)
    assert "resume" not in w._duration(meta)


def test_run_note_not_intended_and_serving_lines_come_from_the_slug_config():
    ds = {
        "trainingRunNote": {"runId": "bf-run1", "note": "stopped twice by the guard", "source": ".tools/phase4-log/train-bone-fracture.md"},
        "notIntendedNote": "wrists in a plaster cast or with metal implants.",
        "servingNote": "a 16-bit PNG is windowed as the dataset was",
    }
    assert w._run_note_line(ds, "bone-fracture", "bf-run1") == (
        "- Stops and resumes of this run (ml/datasets/bone-fracture.json trainingRunNote; source .tools/phase4-log/train-bone-fracture.md): "
        "Stopped twice by the guard."
    )
    assert w._run_note_line(ds, "bone-fracture", "bf-run2") is None  # another run's note is never printed
    assert w._not_intended_extra(ds, "bone-fracture") == (
        " Also not intended: wrists in a plaster cast or with metal implants (ml/datasets/bone-fracture.json notIntendedNote)."
    )
    assert w._serving_line(ds, "bone-fracture") == "- Serving: A 16-bit PNG is windowed as the dataset was. (ml/datasets/bone-fracture.json servingNote)"
    assert w._run_note_line({}, "x", "r") is None and w._not_intended_extra({}, "x") == "" and w._serving_line({}, "x") is None


def test_strata_line_sums_the_holdout_per_stratum_value():
    report = {
        "strata": {
            "negative|device=A": {"train": 10, "holdout": 7},
            "positive|device=A": {"train": 5, "holdout": 3},
            "negative|device=B": {"train": 2, "holdout": 1},
        }
    }
    line = w._strata_line(report, None)
    assert line is not None
    assert "device=A 10, device=B 1" in line
    assert "Hold-out clusters per stratum (split-report.json strata;" in line  # split_grouped.py counts clusters, not images
    assert line.startswith("- No result per stratum is reported.")
    reported = w._strata_line(report, None, reported="x/holdout-subsets.json byStratum")
    assert reported.startswith("- Results per stratum are under Subsets of the same hold-out (x/holdout-subsets.json byStratum).")
    assert w._strata_line({"strata": {"negative|device=A": {"holdout": 3}}}, None) is None
    assert w._strata_line({}, None) is None


def test_seen_by_model_reads_the_feature_visibility_of_a_baseline():
    """The user's decision of 2026-10-08 in the card's table: what the model can see of each baseline's features."""
    assert w._seen_by_model({"status": "not-applicable"}) == ""
    assert w._seen_by_model({"status": "computed", "featureVisibility": {"greyMean": True, "greyStd": True}}) == "all features"
    assert w._seen_by_model({"status": "computed", "featureVisibility": {"relZ": False, "sliceIndex": False}}) == "none of the features"
    assert w._seen_by_model({"status": "computed", "featureVisibility": {"width": True, "sourceWidth": False, "fileFormat": False}}) == "not fileFormat, sourceWidth"
    assert w._seen_by_model({"status": "recorded", "visibleToModel": False}) == "no"
    assert w._seen_by_model({"status": "computed"}) == "not recorded (older baselines.json)"


def test_baseline_verdict_discloses_a_served_colour_tie_without_hiding_the_miss():
    """A served model with a recorded colourBarTie: the verdict names the tie, the matching baseline and the
    user's decision to keep it served, instead of the bare 'not served' line; without the record it still says not served."""
    passed = w._baseline_verdict({"passed": True, "problems": [], "margin": 0.12}, None, "sharpness or blur", "brain-tumor")
    assert passed == "the model CLEARS the strongest non-disease baseline"
    failed = w._baseline_verdict({"passed": False, "problems": [], "margin": -0.0019}, None, "colour statistics", "lung-cancer")
    assert failed == "the model does NOT clear the strongest non-disease baseline, so it is not served"
    tie = {"decidedOn": "2026-10-15", "decidedBy": "user"}
    served = w._baseline_verdict({"passed": False, "problems": [], "margin": -0.0019}, tie, "colour statistics", "lung-cancer")
    assert "kept SERVED by the user's recorded decision of 2026-10-15" in served
    assert "tie within noise (margin -0.0019)" in served
    assert "colour statistics" in served
    assert "so it is not served" not in served
    # a real problem (for example a baselines file that cannot be used) is never overridden by the record
    blocked = w._baseline_verdict({"passed": False, "problems": ["baselines.json left out a set"], "margin": None}, tie, "colour statistics", "lung-cancer")
    assert blocked == "the model does NOT clear the strongest non-disease baseline, so it is not served"


def test_processed_reads_the_dataset_config():
    ds = {"processing": {"longestSide": 384, "resample": "lanczos"}}
    assert "longest side of 384 px, lanczos (ml/datasets/x.json processing)" in w._processed(ds, "x")
    assert "224 x 224" in w._processed({}, "x")


def test_precrop_section_lists_every_crop_that_misses_its_target_by_name():
    """A slug cropped to a located region (glaucoma: the optic disc) says so on the card, with every crop the
    review found to miss the target, the ones in the hold-out, and the decision to keep them."""
    assert w._precrop_section({}, "x") == []
    assert w._precrop_section({"preCrop": {"cropHalfSide": 0.25}}, "x") == []
    ds = {
        "preCrop": {
            "rule": "optic-disc",
            "decision": "crop to the optic disc and re-check",
            "serving": "an upload needs the same three steps",
            "locatorReview": {
                "looked": 737,
                "how": "every image on its source photograph",
                "missRate": "17 of 737 crops miss the disc (2.3%)",
                "wrongCrops": {"GON+": ["images/9_0.jpg", "images/67_0.jpg"], "GON-": ["images/256_0.jpg"]},
                "wrongCount": 3,
                "wrongBySplit": {"train": {"GON+": 1, "GON-": 1}, "holdout": {"GON+": 1, "GON-": 0}, "holdoutImages": ["images/67_0.jpg"]},
                "borderline": "67_0 lies just past the edge",
                "labelSkew": "most misses are GON+ eyes with atrophy",
                "decision": "kept as they are",
                "why": {"peripapillaryAtrophy": "a pale area wins the blob score"},
            },
        }
    }
    text = "\n".join(w._precrop_section(ds, "glaucoma"))
    assert text.startswith("\n## Input crop before the model")
    assert "by the rule 'optic-disc' (ml/datasets/glaucoma.json preCrop.rule)" in text
    assert "An upload must get the same crop before the model scores it" in text
    # Copied as written (a note may start with a path or an image name), with a final full stop.
    assert "- Decision: crop to the optic disc and re-check. (ml/datasets/glaucoma.json preCrop.decision)" in text
    assert "- At serving: an upload needs the same three steps. (ml/datasets/glaucoma.json preCrop.serving)" in text
    assert "- Crops looked at on their source photograph: 737 (ml/datasets/glaucoma.json preCrop.locatorReview.looked). every image on its source photograph." in text
    assert "- Miss rate: 17 of 737 crops miss the disc (2.3%). (" in text
    assert "- Crops that miss their target, 3 in all (" in text
    assert "  - GON+ (2): images/9_0.jpg, images/67_0.jpg" in text
    assert "  - GON- (1): images/256_0.jpg" in text
    assert "- By split: train GON+ 1, GON- 1; holdout GON+ 1, GON- 0 (ml/datasets/glaucoma.json preCrop.locatorReview.wrongBySplit)." in text
    assert "In the hold-out: images/67_0.jpg (ml/datasets/glaucoma.json preCrop.locatorReview.wrongBySplit.holdoutImages)" in text
    assert "the hold-out numbers below include these images as scored" in text
    assert "- Borderline: 67_0 lies just past the edge." in text
    assert "- Label skew: most misses are GON+ eyes with atrophy." in text
    assert "- Decision: kept as they are. (ml/datasets/glaucoma.json preCrop.locatorReview.decision)" in text
    assert "  - peripapillaryAtrophy: a pale area wins the blob score." in text
    assert chr(0x2014) not in text
    # Without a review, only the rule and its notes.
    short = "\n".join(w._precrop_section({"preCrop": {"rule": "fundus-circle-fit", "limits": "does not remove dust"}}, "dr"))
    assert "Review of the crops" not in short and "- Limits: does not remove dust. (ml/datasets/dr.json preCrop.limits)" in short


def _check(name, passed, level="gate", detail="d 0.95"):
    return {"name": name, "passed": passed, "level": level, "detail": detail}


def test_a_model_that_failed_the_gate_says_so_at_the_top_without_a_number():
    gate = {
        "passed": False,
        "checkedAt": "2026-10-08T08:34:12+00:00",
        "checks": [
            _check("slug", True),
            _check("content check coverage", True, level="info"),
            _check("shortcut", True),
            _check("non-disease baselines", False, detail="lower bound 0.958 is NOT above 0.9765"),
        ],
        "facts": {"files": {"model.torchscript": "abc"}},
    }
    assert w.gate_failures(gate) == ["non-disease baselines"]
    why = w.not_promoted_why(gate, "abc")
    assert why.startswith("it FAILED the gate (check_staged_gate.py on 2026-10-08T08:34:12+00:00; failed: non-disease baselines)")
    assert "not promoted" in why and "the app does not use it" in why
    assert "0.958" not in why and "0.9765" not in why and "stopped" not in why
    assert chr(0x2014) not in why


def test_a_gate_that_stopped_early_says_the_later_conditions_were_not_checked():
    gate = {"passed": False, "checkedAt": "t", "checks": [_check("slug", False, detail="status 'planned'")], "facts": {"slug": "x"}}
    why = w.not_promoted_why(gate, "abc")
    assert "failed: slug)" in why and "the conditions after it have not been checked yet" in why


def test_the_other_not_served_reasons():
    assert "has not been run" in w.not_promoted_why(None, "abc")
    passed = {"passed": True, "checks": [], "facts": {"files": {"model.torchscript": "abc"}}}
    assert w.not_promoted_why(passed, "abc").startswith("it passed the gate but has not been promoted")
    other = {"passed": True, "checks": [], "facts": {"files": {"model.torchscript": "zzz"}}}
    assert "another model file" in w.not_promoted_why(other, "abc")


def test_band_line_counts_positives_per_app_risk_band(tmp_path):
    rows = [("a", 0, 0.05), ("b", 1, 0.10), ("c", 0, 0.30), ("d", 1, 0.50), ("e", 1, 0.70), ("f", 1, 0.95)]
    path = tmp_path / "predictions.csv"
    path.write_text(
        "relative_path,file_sha256,label,probability\n" + "".join(f"{r},{'0' * 64},{y},{p:.6f}\n" for r, y, p in rows),
        encoding="utf-8",
    )
    line = w._band_line(path, 0.2)
    assert line is not None
    # threshold 0.2: low below 0.2, high from (0.2 + 1) / 2 = 0.6
    assert "low band (score below 0.2): 1 of 2 images positive (rate 0.5" in line
    assert "medium band (0.2 to below 0.6): 1 of 2 images positive" in line
    assert "high band (0.6 or above): 2 of 2 images positive (rate 1.0" in line
    assert "mean score 0.825" in line
    assert w._band_line(path, None) is None
    assert w._band_line(tmp_path / "missing.csv", 0.2) is None


def _write_split_and_predictions(root, slug, split_rows, pred_rows):
    """A split.csv under <root>/imaging/<slug>/ and a predictions.csv next to it (data root layout)."""
    folder = root / "imaging" / slug
    folder.mkdir(parents=True, exist_ok=True)
    (folder / "split.csv").write_text(
        "path,group,label,split,cluster\n" + "".join(f"{p},{g},{y},{s},{c}\n" for p, g, y, s, c in split_rows),
        encoding="utf-8",
    )
    preds = root / "predictions.csv"
    preds.write_text(
        "relative_path,file_sha256,label,probability\n" + "".join(f"imaging/{slug}/{p},{'0' * 64},{y},{q:.6f}\n" for p, y, q in pred_rows),
        encoding="utf-8",
    )
    return preds


def test_per_group_negative_line_counts_true_negatives_per_holdout_group(tmp_path):
    """Specificity per hold-out group of the negative class, from predictions.csv and split.csv, so that a
    specificity resting on a few patients shows which patient gives it (lung-cancer.json split.note)."""
    slug = "x"
    split_rows = [
        ("images/a1.jpg", "pA", 0, "holdout", "pA"),
        ("images/a2.jpg", "pA", 0, "holdout", "pA"),
        ("images/a3.jpg", "pA", 0, "holdout", "pA"),
        ("images/b1.jpg", "pB", 0, "holdout", "pB"),
        ("images/c1.jpg", "pC", 1, "holdout", "pC"),
        ("images/t1.jpg", "pT", 0, "train", "pT"),
    ]
    pred_rows = [("images/a1.jpg", 0, 0.1), ("images/a2.jpg", 0, 0.9), ("images/a3.jpg", 0, 0.2), ("images/b1.jpg", 0, 0.3), ("images/c1.jpg", 1, 0.8)]
    preds = _write_split_and_predictions(tmp_path, slug, split_rows, pred_rows)
    line = w._per_group_negative_line(preds, slug, tmp_path, 0.5)
    assert line is not None
    assert "pA 2 of 3 true negatives (specificity 0.6667, Wilson 95% [" in line
    assert "pB 1 of 1 true negatives (specificity 1.0, Wilson 95% [" in line
    assert line.index("pA 2 of 3") < line.index("pB 1 of 1")  # largest group first
    assert "The negative side rests on 2 group(s) and 4 images; the largest, pA, gives 3 of them (0.75), so the pooled specificity leans on that one group." in line
    assert "pC" not in line and "pT" not in line  # positives and training rows are not negatives of the hold-out
    assert "split.csv" in line and "predictions.csv" in line and "threshold 0.5" in line
    assert chr(0x2014) not in line
    # a negative row that is not a hold-out row of this split says nothing: the gate reports that case
    stray = _write_split_and_predictions(tmp_path / "stray", slug, split_rows, pred_rows + [("images/zz.jpg", 0, 0.1)])
    assert w._per_group_negative_line(stray, slug, tmp_path / "stray", 0.5) is None
    assert w._per_group_negative_line(preds, slug, None, 0.5) is None
    assert w._per_group_negative_line(preds, slug, tmp_path, None) is None
    assert w._per_group_negative_line(tmp_path / "missing.csv", slug, tmp_path, 0.5) is None


def test_per_group_negative_line_lists_at_most_the_limit_and_counts_the_rest(tmp_path):
    slug = "y"
    n = w.PER_GROUP_LIST_LIMIT + 3
    split_rows = [(f"images/g{i}.jpg", f"g{i:02d}", 0, "holdout", f"g{i:02d}") for i in range(n)]
    pred_rows = [(f"images/g{i}.jpg", 0, 0.1) for i in range(n)]
    preds = _write_split_and_predictions(tmp_path, slug, split_rows, pred_rows)
    line = w._per_group_negative_line(preds, slug, tmp_path, 0.5)
    assert line is not None
    assert line.count(" 1 of 1 true negatives ") == w.PER_GROUP_LIST_LIMIT
    assert "and 3 more groups with 3 negative images" in line
    assert f"rests on {n} group(s) and {n} images" in line
    assert "leans on that one group" not in line


# ── hold-out subsets (ml/scripts/holdout_subsets.py; 4c review of brain-tumor, findings 2 and 3) ──

import json  # noqa: E402

import holdout_subsets as hs  # noqa: E402
from imaging_metrics import cluster_bootstrap_ci, compute_metrics  # noqa: E402

# (file, patient, label, slice level, cohort, tumour pixels, score)
_SUBSET_ROWS = [
    ("images/pA/z1.png", "pA", 1, 1, "gbm", 120, 0.40),
    ("images/pA/z2.png", "pA", 1, 2, "gbm", 1500, 0.90),
    ("images/pA/z3.png", "pA", 0, 3, "gbm", 0, 0.30),
    ("images/pB/z1.png", "pB", 0, 1, "gbm", 0, 0.20),
    ("images/pB/z2.png", "pB", 1, 2, "gbm", 600, 0.70),
    ("images/pB/z3.png", "pB", 0, 3, "gbm", 0, 0.05),
    ("images/pC/z1.png", "pC", 1, 1, "lgg", 80, 0.10),
    ("images/pC/z2.png", "pC", 0, 2, "lgg", 0, 0.60),
    ("images/pC/z3.png", "pC", 1, 3, "lgg", 3500, 0.95),
    ("images/pD/z1.png", "pD", 0, 1, "lgg", 0, 0.15),
    ("images/pD/z2.png", "pD", 1, 2, "lgg", 250, 0.55),
    ("images/pD/z3.png", "pD", 0, 3, "lgg", 0, 0.35),
]
_THRESHOLD = 0.5


def _subsets_world(tmp_path, slug="zz-subsets"):
    """A data root with manifest.csv, split.csv and checks/metadata-probe.json, and an eval/ folder with
    metrics.json and predictions.csv, for the rows above (all hold-out)."""
    root = tmp_path / "root"
    folder = root / "imaging" / slug
    (folder / "checks").mkdir(parents=True)
    with (folder / "manifest.csv").open("w", encoding="utf-8", newline="") as f:
        f.write("path,extra\n")
        for p, _, _, z, cohort, px, _ in _SUBSET_ROWS:
            extra = json.dumps({"slice_index": z, "cohort": cohort, "tumourPixels": px}).replace('"', '""')
            f.write(f'{p},"{extra}"\n')
    (folder / "split.csv").write_text(
        "path,group,label,split,cluster\n" + "".join(f"{p},{g},{y},holdout,{g}\n" for p, g, y, *_ in _SUBSET_ROWS), encoding="utf-8"
    )
    (folder / "checks" / "metadata-probe.json").write_text(
        json.dumps({"edgeNegatives": {"insideTumourZRange": ["images/pA/z3.png"], "pastTumourZRange": {"1": ["images/pC/z2.png"]}}}),
        encoding="utf-8",
    )
    eval_dir = tmp_path / "eval"
    eval_dir.mkdir()
    (eval_dir / "predictions.csv").write_text(
        "relative_path,file_sha256,label,probability\n"
        + "".join(f"imaging/{slug}/{p},{'0' * 64},{y},{q:.6f}\n" for p, _, y, _, _, _, q in _SUBSET_ROWS),
        encoding="utf-8",
    )
    m = compute_metrics([r[2] for r in _SUBSET_ROWS], [r[6] for r in _SUBSET_ROWS], _THRESHOLD)
    m["artifactSha256"] = "a" * 64
    (eval_dir / "metrics.json").write_text(json.dumps(m), encoding="utf-8")
    return root, eval_dir


def test_holdout_subsets_recut_the_predictions_on_file(tmp_path, monkeypatch):
    slug = "zz-subsets"
    monkeypatch.setitem(hs.SUBSETS, slug, dict(hs.SUBSETS["brain-tumor"]))
    root, eval_dir = _subsets_world(tmp_path, slug)
    out = hs.build(slug, eval_dir, root)
    a = out["allHoldout"]
    assert (a["samples"], a["positive"], a["negative"], a["groups"]) == (12, 6, 6, 4)
    # z-matched by hand: level 1 pos {0.40, 0.10} neg {0.20, 0.15}: 2 of 4 pairs; level 2 pos {0.90, 0.70, 0.55} neg {0.60}: 2 of 3;
    # level 3 pos {0.95} neg {0.30, 0.05, 0.35}: 3 of 3 -> (2 + 2 + 3) / (4 + 3 + 3) = 0.7
    assert a["zMatched"]["auroc"] == 0.7 and a["zMatched"]["levels"] == 3 and a["zMatched"]["pairs"] == 10
    assert a["zMatched"]["clusterBootstrapCi95"] is not None
    edge = out["edgeNegatives"]
    assert edge["inHoldout"] == 2
    assert edge["calledPositive"]["insideTumourZRange"]["calledPositive"] == 0
    past1 = edge["calledPositive"]["past1mm"]
    assert (past1["calledPositive"], past1["of"], past1["rate"]) == (1, 1, 1.0)
    assert edge["otherNegativesCalledPositive"]["of"] == 4 and edge["otherNegativesCalledPositive"]["calledPositive"] == 0
    assert out["withoutEdgeNegatives"]["negative"] == 4 and out["withoutEdgeNegatives"]["specificity"] == 1.0
    assert set(out["byStratum"]) == {"gbm", "lgg"} and out["byStratum"]["lgg"]["groups"] == 2
    bands = {b["band"]: (b["positives"], b["found"]) for b in out["sizeBands"]["bands"]}
    assert bands == {"50 to 199": (2, 0), "200 to 499": (1, 1), "500 to 999": (1, 1), "1000 to 2999": (1, 1), "3000 or more": (1, 1)}
    assert out["sizeBands"]["missedPositives"] == 2 and out["sizeBands"]["medianSizeOfMissedPositives"] == 100
    assert set(out["binding"]["inputs"]) == {"metrics.json", "predictions.csv", "manifest.csv", "split.csv", "checks/metadata-probe.json"}
    # metrics.json that the rows do not reproduce is refused: the file would not describe this evaluation
    bad = json.loads((eval_dir / "metrics.json").read_text(encoding="utf-8"))
    bad["auroc"] = 0.99
    (eval_dir / "metrics.json").write_text(json.dumps(bad), encoding="utf-8")
    try:
        hs.build(slug, eval_dir, root)
    except hs.SubsetsError as exc:
        assert "auroc" in str(exc)
    else:
        raise AssertionError("a metrics.json the rows do not reproduce must be refused")


def test_holdout_subsets_resamples_are_those_of_cluster_bootstrap_ci():
    import numpy as np  # noqa: PLC0415

    rng = np.random.default_rng(1)
    labels = [int(x) for x in rng.integers(0, 2, 120)]
    probs = [round(float(x), 6) for x in rng.random(120)]
    clusters = [f"c{i // 4}" for i in range(120)]
    y, s = np.asarray(labels), np.asarray(probs)
    mine = [hs._auc(y[idx], s[idx]) for idx in hs.cluster_resamples(labels, clusters, resamples=300)]
    expected = cluster_bootstrap_ci(labels, probs, clusters, 0.5, resamples=300)
    assert hs._ci([a for a in mine if a is not None]) == expected["aurocCi95"]


def test_card_prints_subsets_only_when_bound_to_this_model(tmp_path, monkeypatch):
    slug = "zz-subsets"
    monkeypatch.setitem(hs.SUBSETS, slug, dict(hs.SUBSETS["brain-tumor"]))
    root, eval_dir = _subsets_world(tmp_path, slug)
    out = hs.build(slug, eval_dir, root)
    path = eval_dir / w.SUBSETS_FILE
    path.write_text(json.dumps(out), encoding="utf-8")
    metrics, preds = eval_dir / "metrics.json", eval_dir / "predictions.csv"
    assert w.load_subsets(path, "a" * 64, metrics, preds) is not None
    assert w.load_subsets(path, "b" * 64, metrics, preds) is None  # another model
    section = "\n".join(w._subsets_section(out, "x/holdout-subsets.json"))
    assert "### Subsets of the same hold-out" in section
    assert "z-matched AUROC: 0.7, patient-cluster bootstrap 95% [" in section
    assert "| Without the edge negatives | 10 (6 / 4) | 4 |" in section
    assert "| cohort gbm |" in section and "| cohort lgg |" in section
    assert "| 50 to 199 | 2 | 0 | 0.0 |" in section
    assert "past1mm 1 of 1" in section
    assert chr(0x2014) not in section and chr(0x2013) not in section
    limit = w._size_limit_line(out, "x/holdout-subsets.json", 0.6667)
    assert limit is not None and "50 to 199: 0.0 (0 of 2)" in limit and "Small lesions are missed far more often" in limit
    # the predictions changed after the file was written: it no longer describes them
    preds.write_text(preds.read_text(encoding="utf-8") + "\n", encoding="utf-8")
    assert w.load_subsets(path, "a" * 64, metrics, preds) is None


# ── promote-lung-cancer (2026-10-13): the user's decisions of 2026-10-08 on the card ──


def test_title_line_says_where_the_trailing_parenthetical_went():
    assert w._title_line({"name": "X (ultrasound)"}) is None
    wording = {"name": "A vs B on H&E slides", "titleNote": "the wording's trailing '(one hospital)' stays in the description"}
    line = w._title_line(wording)
    assert line.startswith(
        "- Page title: A vs B on H&E slides (ml/datasets/task-wording.json name). The wording's trailing '(one hospital)' stays in the description."
    )
    assert line.endswith("(ml/datasets/task-wording.json titleNote)")


def test_runs_line_names_the_latest_run_and_copies_the_reason_from_the_ledger():
    done = {"event": "finished", "at": "t"}  # a ledger event, as training_settings.runs_of returns it
    one = {"r1": {"started": {"rerunReason": None}, "finished": done, "failed": None}}
    assert w._runs_line(one, "r1") == "- Training runs of this slug in Phase 4c (ml/datasets/training-runs.jsonl): 1 finished, 0 failed."
    two = {
        "r1": {"started": {"rerunReason": None}, "finished": done, "failed": None},
        "r2": {"started": {"rerunReason": "split changed: p14 and p16 merged"}, "finished": done, "failed": None},
    }
    line = w._runs_line(two, "r2")
    assert line.startswith(
        "- Training runs of this slug in Phase 4c (ml/datasets/training-runs.jsonl): 2 finished, 0 failed. The run on this card, r2, "
        "is the latest finished run; it supersedes ['r1'] (r2 started with the reason 'split changed: p14 and p16 merged'; "
        "training-runs.jsonl rerunReason)."
    )
    assert "A superseded run is not the model on this card and is not served." in line
    assert "r1, is NOT the latest finished run (r2), which the gate refuses" in w._runs_line(two, "r1")
    failed = {"r1": {"started": {}, "finished": None, "failed": {"event": "failed", "at": "t"}}, "r2": {"started": {}, "finished": done, "failed": None}}
    assert w._runs_line(failed, "r2").endswith("1 finished, 1 failed.")
    assert chr(0x2014) not in line


def test_visibility_note_only_for_a_baselines_file_without_feature_visibility():
    older = {"schemaVersion": 2, "baselines": [{"id": "metadata", "status": "computed"}, {"id": "slice-position", "status": "not-applicable"}]}
    note = w._visibility_note(older)
    assert note.startswith("Seen by the model is not recorded in this baselines.json (schemaVersion 2, written before")
    assert "every computed standard set counts toward the bar, which can only raise the bar, never lower it" in note
    newer = {"schemaVersion": 3, "baselines": [{"id": "metadata", "status": "computed", "featureVisibility": {"a": True}}]}
    assert w._visibility_note(newer) is None
    assert w._visibility_note({"schemaVersion": 2, "baselines": [{"id": "x", "status": "recorded", "visibleToModel": False}]}) is None
    assert w._visibility_note({"baselines": []}) is None


def test_holdout_exception_lines_state_the_record_and_the_gate_verdict():
    assert w._holdout_exception_lines({}, None, "x") == []
    ds = {
        "holdoutMinimumException": {
            "key": "minImages",
            "fixedMinimum": 160,
            "actual": 155,
            "shortfall": 5,
            "decidedOn": "2026-10-08",
            "decidedBy": "the user, in chat",
            "reason": "the merge of p14 and p16 moved p16 to training",
            "causedBy": {"merge": ["lh700-p14", "lh700-p16"], "imagesMovedToTraining": 36},
        }
    }
    text = "\n".join(w._holdout_exception_lines(ds, None, "lung-cancer"))
    assert "Exception on record (ml/datasets/lung-cancer.json holdoutMinimumException): the fixed hold-out minimum minImages is 160" in text
    assert "this hold-out has 155, a shortfall of 5, caused by the recorded merge of [lh700-p14, lh700-p16], which moved 36 images to the training side" in text
    assert "Decided by the user, in chat on 2026-10-08 as a one-off for this split. Reason on record: The merge of p14 and p16 moved p16 to training." in text
    assert "The gate on record did not evaluate this exception" in text
    honoured = {"facts": {"holdoutMinimumException": {"honoured": True, "shortfall": 5, "imagesMovedToTraining": 36, "problems": []}}}
    text = "\n".join(w._holdout_exception_lines(ds, honoured, "lung-cancer"))
    assert "The gate honoured it (gate.json facts.holdoutMinimumException): the shortfall 5 is at most the 36 images the merge moved" in text
    assert "Without the exception the hold-out size condition would fail." in text
    refused = {"facts": {"holdoutMinimumException": {"honoured": False, "problems": ["decided for another split.csv (splitSha256)"]}}}
    text = "\n".join(w._holdout_exception_lines(ds, refused, "lung-cancer"))
    assert "The gate did NOT honour it (gate.json facts.holdoutMinimumException): decided for another split.csv (splitSha256)." in text
    assert chr(0x2014) not in text


# ── Phase 4 wrap (2026-10-16): a model kept not served by a recorded decision, and bone-fracture's added fields ──

import re  # noqa: E402

REPO = Path(__file__).resolve().parents[2]
_DECISION = {
    "served": False,
    "reason": "its official hold-out has fewer images and fewer patients than the fixed hold-out minimum; the test set is too small to measure the model, so the hold-out was not evaluated",
    "decidedOn": "2026-10-15",
    "decidedBy": "user",
}


def test_served_decision_states_the_reason_and_the_decision_in_words():
    assert w.decided_not_served({}) is None
    assert w.decided_not_served({"servedDecision": {**_DECISION, "served": True}}) is None  # only a decision NOT to serve counts
    assert w.decided_not_served({"servedDecision": {**_DECISION, "reason": "  "}}) is None  # and only with a reason
    decision = w.decided_not_served({"servedDecision": _DECISION})
    why = w.decided_not_served_why(decision, "diabetic-retinopathy")
    assert why.startswith(
        "the user decided on 2026-10-15 to keep it not served (ml/datasets/diabetic-retinopathy.json servedDecision): its official hold-out has fewer images"
    )
    assert why.endswith("so the hold-out was not evaluated. It has not been promoted (promote_staged_model.py) and the app does not use it")
    assert not re.search(r"\d", why.replace("2026-10-15", ""))  # no number but the date
    assert chr(0x2014) not in why and chr(0x2013) not in why


def test_a_served_decision_reason_with_a_number_is_refused():
    """The top of a card carries no hold-out number: a reason that copies the counts is refused, not printed."""
    counted = {**_DECISION, "reason": "hold-out below the fixed minimum (362 of 640 images, 131 of 160 patients); not evaluated"}
    try:
        w.decided_not_served_why(counted, "diabetic-retinopathy")
    except w.CardInputError as exc:
        assert "servedDecision.reason must be words without a number" in str(exc)
    else:
        raise AssertionError("a servedDecision.reason with a number must be refused")


def test_the_diabetic_retinopathy_decision_on_record_is_words_only():
    ds = json.loads((REPO / "ml" / "datasets" / "diabetic-retinopathy.json").read_text(encoding="utf-8"))
    decision = w.decided_not_served(ds)
    assert decision is not None and decision["decidedOn"] == "2026-10-15" and decision["decidedBy"] == "user"
    why = w.decided_not_served_why(decision, "diabetic-retinopathy")
    assert "too small to measure" in why and "not evaluated" in why


def _unevaluated_world(tmp_path, slug="diabetic-retinopathy"):
    """A staged model with no eval/ and no gate.json, a dataset config with servedDecision, and a data root whose
    baselines.json and shortcut.json hold numbers scored on the hold-out (0.8785 and 0.5525) that the card must not print."""
    paths = w.CardPaths(
        staging_root=tmp_path / "staging",
        art_root=tmp_path / "art",
        test_root=tmp_path / "test",
        config=tmp_path / "imaging_disease_config.json",
        cards_dir=tmp_path / "cards",
        datasets_dir=tmp_path / "datasets",
        settings=tmp_path / "training-settings.json",
        ledger=tmp_path / "training-runs.jsonl",
        data_root=tmp_path / "root",
    )
    staged = paths.staging_root / slug
    staged.mkdir(parents=True)
    (staged / "model.torchscript").write_bytes(b"stand-in weights")
    meta = {
        "dataLayout": "split",
        "threshold": 0.167168,
        "positiveLabel": "retinopathy_findings",
        "negativeLabel": "no_retinopathy_findings",
        "validation": {"samples": {"val": 114, "valClusters": 38}, "atThreshold": {"auroc": 0.8851, "sensitivity": 0.803, "specificity": 0.8542, "youdenJ": 0.657197}},
        "run": {"id": "dr-run1", "durationSeconds": 1528},
        "history": [],
    }
    (staged / "torch-meta.json").write_text(json.dumps(meta), encoding="utf-8")
    paths.datasets_dir.mkdir()
    dataset = {
        "task": "any diabetic retinopathy vs none",
        "group": {"level": "patient", "key": "patient_id"},
        "sources": [{"name": "DeepDRiD", "role": "train-and-holdout", "citation": "Liu R et al. 2022", "citationVerified": True, "citationCheck": "read on the publisher page"}],
        "servedDecision": _DECISION,
    }
    (paths.datasets_dir / f"{slug}.json").write_text(json.dumps(dataset), encoding="utf-8")
    settings = {
        "schemaVersion": 1,
        "fixedAt": "2026-10-08T01:25:00+05:30",
        "common": {},
        "modalities": {},
        "slugs": {},
        "gate": {"perClassFloor": 2, "slugs": {slug: {"minImages": 10, "minGroups": 5, "source": "plan section 7"}}},
    }
    paths.settings.write_text(json.dumps(settings), encoding="utf-8")
    folder = paths.data_root / "imaging" / slug
    (folder / "checks").mkdir(parents=True)
    hold = [("images/h1.jpg", "p1", 0), ("images/h2.jpg", "p1", 1), ("images/h3.jpg", "p2", 1), ("images/h4.jpg", "p3", 0), ("images/h5.jpg", "p3", 1), ("images/h6.jpg", "p4", 1)]
    train = [("images/t1.jpg", "p9", 0), ("images/t2.jpg", "p9", 1)]
    (folder / "split.csv").write_text(
        "path,group,label,split,cluster\n"
        + "".join(f"{p},{g},{y},holdout,{g}\n" for p, g, y in hold)
        + "".join(f"{p},{g},{y},train,{g}\n" for p, g, y in train),
        encoding="utf-8",
    )
    counts = {"train": {"images": {"0": 1, "1": 1}, "groups": 1, "clusters": 1}, "holdout": {"images": {"0": 2, "1": 4}, "groups": 4, "clusters": 4}}
    (folder / "split-report.json").write_text(json.dumps({"counts": counts}), encoding="utf-8")
    baselines = {
        "schemaVersion": 3,
        "baselines": [
            {
                "id": "colour",
                "name": "colour statistics",
                "status": "computed",
                "learner": "logistic regression",
                "holdout": {"auroc": 0.8785, "aurocCi95": [0.842, 0.9101], "accuracy": 0.8232},
                "countsTowardStrongest": True,
                "featureVisibility": {"redMean": True},
            }
        ],
        "caveats": [],
    }
    (folder / "checks" / "baselines.json").write_text(json.dumps(baselines), encoding="utf-8")
    shortcut = {
        "train": {"status": "ok", "geometryOnlyAccuracy": 0.5969, "metadataOnlyAccuracy": 0.5777, "majorityClassRate": 0.5969, "sourceGeometrySignal": True},
        "holdout": {"status": "ok", "geometryOnlyAccuracy": 0.5912, "metadataOnlyAccuracy": 0.5525, "majorityClassRate": 0.5912, "sourceGeometrySignal": False},
    }
    (folder / "checks" / "shortcut.json").write_text(json.dumps(shortcut), encoding="utf-8")
    return paths


def test_card_of_a_model_kept_not_served_and_never_evaluated_prints_no_hold_out_metric(tmp_path):
    slug = "diabetic-retinopathy"
    paths = _unevaluated_world(tmp_path, slug)
    info = w.gather(slug, paths)
    assert info is not None and info["served"] is False and info["unevaluated"] is True
    assert info["metrics"] is None and info["gate"] is None  # no eval/metrics.json and no gate.json: no crash
    card = w.render(info, paths.settings)
    top = card.split("\n")[2]
    assert top.startswith("**NOT SERVED.** This model is not served: the user decided on 2026-10-15 to keep it not served")
    assert "the test set is too small to measure the model" in top
    assert "this card gives no number measured on it" in top and "validation part of the training patients" in top
    assert not re.search(r"\d", top.replace("2026-10-15", ""))  # the top carries no number but the date
    # No number scored on the hold-out anywhere: not the model's (none exists), not a baseline's, not the shortcut check's.
    for scored_on_holdout in ("0.8785", "0.842", "0.8232", "0.5525", "0.5912"):
        assert scored_on_holdout not in card
    assert "| Baseline | Status |" not in card and "## Audit" not in card
    assert "## Hold-out results: not evaluated" in card
    assert "No hold-out number of this model exists: the user decided on 2026-10-15" in card
    assert "Its hold-out numbers are recorded below under Audit" not in card and "honestly evaluated" not in card
    assert "Not applied: the rule compares the model's hold-out AUROC with the baselines" in card
    assert "- Shortcut check, holdout (<data root>/imaging/diabetic-retinopathy/checks/shortcut.json): ok; its accuracies are scored on the hold-out" in card
    assert "geometry-only accuracy 0.5969" in card  # the train side is not the hold-out and stays
    # Validation numbers appear only labelled as validation of the training patients.
    assert (
        "- Validation numbers at that threshold (from the validation part of the training patients only; not hold-out numbers, "
        "as the hold-out was never evaluated): AUROC 0.8851" in card
    )
    assert "come from 114 images in 38 clusters carved from the training patients (torch-meta.json validation.samples)" in card
    # The Gate section gives the size against the fixed minimum, counted from split.csv as the gate counts it.
    assert "The gate has not been run on this model: it needs a hold-out evaluation, and none was made (the user's decision of 2026-10-15" in card
    assert "images 6 against minImages 10 (short by 4); positive 4 against minPositive 2; negative 2 against minNegative 2; groups 4 against minGroups 5 (short by 1)" in card
    assert "The hold-out size condition of the gate would fail on these counts." in card
    assert "(run eval_imaging.py --staged)" not in card and "python ml/scripts/check_staged_gate.py --slug" not in card
    assert "  - Citation check: Read on the publisher page. (ml/datasets/diabetic-retinopathy.json sources[0].citationCheck)" in card
    assert "the hold-out sensitivity" not in card  # the app shows nothing of a model it does not serve
    assert chr(0x2014) not in card and chr(0x2013) not in card
    # The index row says why in words and shows no number.
    index = w.write_index(paths).read_text(encoding="utf-8")
    row = next(line for line in index.splitlines() if line.startswith(f"| {slug} |"))
    assert row == (
        f"| {slug} | {slug} | trained, NOT served: kept not served by the user's decision of 2026-10-15; hold-out not evaluated | [{slug}.md]({slug}.md) |"
    )


def test_without_a_decision_the_unevaluated_wording_never_appears(tmp_path):
    """The same world without servedDecision: the card keeps the gate's own account and the Audit heading."""
    slug = "diabetic-retinopathy"
    paths = _unevaluated_world(tmp_path, slug)
    cfg = paths.datasets_dir / f"{slug}.json"
    ds = json.loads(cfg.read_text(encoding="utf-8"))
    del ds["servedDecision"]
    cfg.write_text(json.dumps(ds), encoding="utf-8")
    info = w.gather(slug, paths)
    assert info["decision"] is None and info["unevaluated"] is False
    card = w.render(info, paths.settings)
    assert "the gate has not been run on it (check_staged_gate.py)" in card
    assert "## Audit: hold-out results of a model that is NOT served" in card and "not evaluated" not in card
    assert "Validation numbers at that threshold (not hold-out numbers): AUROC 0.8851" in card


def test_known_limit_and_baseline_caveat_lines_come_from_the_slug_config():
    ds = {
        "knownLimitNotes": [{"note": "casts are out of scope", "source": "labels.drop"}, {"note": "  "}, "not a dict"],
        "baselineCaveats": [{"note": "the combined family is not counted", "decidedOn": "2026-10-16", "decidedBy": "user", "source": "coordinator.md"}],
    }
    assert w._known_limit_lines(ds, "x") == ["- Casts are out of scope. (ml/datasets/x.json knownLimitNotes[0]; source labels.drop)"]
    assert w._baseline_caveat_lines(ds, "x") == [
        "- Caveat: The combined family is not counted. (ml/datasets/x.json baselineCaveats[0]; decided by the user on 2026-10-16; source coordinator.md)"
    ]
    assert w._known_limit_lines({}, "x") == [] and w._baseline_caveat_lines({}, "x") == []


def test_bone_fracture_card_fields_agree_with_the_hold_out_files():
    """The fields added for the Phase 4 wrap: casts and implants out of scope, follow-up specificity uncertain (its counts
    match the tracked hold-out files), the citation confirmed from Europe PMC, and the combined-family caveat."""
    ds = json.loads((REPO / "ml" / "datasets" / "bone-fracture.json").read_text(encoding="utf-8"))
    limits = "\n".join(w._known_limit_lines(ds, "bone-fracture"))
    assert "- Wrists in a plaster cast or with metal implants are out of scope: every image flagged cast or metal" in limits
    assert "removed from the data before the split" in limits and "has never been measured" in limits
    assert "- Follow-up X-rays (initialExam 0) had few normal cases in the hold-out" in limits
    assert "specificity on follow-ups rests on 5 images and is uncertain" in limits
    test_dir = REPO / "data" / "imaging-test" / "bone-fracture"
    follow = json.loads((test_dir / "holdout-subsets.json").read_text(encoding="utf-8"))["byStratum"]
    metrics = json.loads((test_dir / "metrics.json").read_text(encoding="utf-8"))
    f0, f1 = follow["0"], follow["1"]
    assert f"{f0['samples']} of the {metrics['samples']} hold-out images are follow-ups and only {f0['negative']} of them have no fracture box" in limits
    assert f"{f0['confusion']['tn']} of the {f0['negative']} were called negative (specificity {f0['specificity']}, Wilson 95% [{f0['specificityCi95'][0]}, {f0['specificityCi95'][1]}]" in limits
    cb = f0["clusterBootstrap"]
    assert f"patient-cluster bootstrap 95% [{cb['specificityCi95'][0]}, {cb['specificityCi95'][1]}] over {cb['clusters']} clusters" in limits
    negatives = metrics["confusion"]["tn"] + metrics["confusion"]["fp"]
    assert f"{f1['negative']} of the {negatives} negative hold-out images are initialExam 1" in limits
    caveat = "\n".join(w._baseline_caveat_lines(ds, "bone-fracture"))
    assert caveat.startswith("- Caveat: The combined visible-statistics family is not counted toward the bar.")
    strongest = json.loads((test_dir / "baselines.json").read_text(encoding="utf-8"))["strongest"]
    assert f"{strongest['name']} at hold-out AUROC {strongest['holdoutAuroc']} (baselines.json)" in caveat
    assert f"The model's AUROC lower bound {metrics['clusterBootstrap']['aurocCi95'][0]} clears 0.6614" in caveat
    assert "a later phase may add a combined visible family to every slug's baselines" in caveat
    assert "decided by the user on 2026-10-16" in caveat
    check = ds["sources"][0]["citationCheck"]
    assert "confirmed from Europe PMC (PMC9122976) under the coordinator's default of 2026-10-14" in check
    for text in (limits, caveat, check):
        assert chr(0x2014) not in text and chr(0x2013) not in text

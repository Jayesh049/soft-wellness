"""The user's rules of 2026-10-08 as shared functions (build_metrics_summary.py), with no images and no torch.

Rule 1: a model trained on rebuilt data is served only when the lower bound of its hold-out
AUROC 95% interval is above the hold-out AUROC of the strongest non-disease baseline.
Rule 2: an "inconclusive" duplicate hash counts only with a content check that the slug
config names and whose verdict is ok.
"""
from __future__ import annotations

import copy

import pytest

import build_metrics_summary as summary

HOLDOUT = "a" * 64


def _baselines(strongest: float = 0.75, **over) -> dict:
    entries = [
        {"id": s, "name": s, "status": "computed", "holdout": {"auroc": 0.55}, "countsTowardStrongest": True}
        for s in summary.REQUIRED_BASELINE_SETS
    ]
    next(e for e in entries if e["id"] == "sharpness")["holdout"]["auroc"] = strongest
    doc = {
        "slug": "cataract",
        "data": {"holdoutManifestSha256": HOLDOUT},
        "baselines": entries,
        "strongest": {"id": "sharpness", "name": "sharpness", "holdoutAuroc": strongest},
    }
    doc.update(over)
    return doc


def _metrics(image_ci=(0.80, 0.90), cluster_ci=(0.78, 0.92)) -> dict:
    m = {"testManifestSha256": HOLDOUT, "aurocCi95": list(image_ci)}
    if cluster_ci is not None:
        m["clusterBootstrap"] = {"aurocCi95": list(cluster_ci)}
    return m


def test_a_lower_bound_above_the_strongest_baseline_passes():
    rule = summary.baseline_rule(_metrics(), _baselines(0.75), "cataract")
    assert rule["passed"] and not rule["problems"]
    assert rule["modelLowerBound"] == 0.78 and "clusterBootstrap" in rule["lowerBoundFrom"]  # the lower of the two bounds
    assert rule["margin"] == 0.03 and rule["strongest"]["name"] == "sharpness"


@pytest.mark.parametrize("strongest", [0.79, 0.95, 0.78])
def test_a_lower_bound_below_or_equal_to_the_strongest_baseline_fails(strongest):
    rule = summary.baseline_rule(_metrics(), _baselines(strongest), "cataract")
    assert not rule["passed"] and not rule["problems"] and rule["margin"] <= 0
    assert "is NOT above" in rule["detail"]


def test_the_image_bound_is_used_when_there_is_no_cluster_bootstrap():
    rule = summary.baseline_rule(_metrics(cluster_ci=None), _baselines(0.79), "cataract")
    assert rule["passed"] and rule["modelLowerBound"] == 0.80 and "aurocCi95" in rule["lowerBoundFrom"]


def test_the_strongest_baseline_is_the_highest_counted_entry_not_the_recorded_field():
    doc = _baselines(0.75)
    doc["baselines"].append({"id": "probe:x", "name": "probe x", "status": "recorded", "holdout": {"auroc": 0.85}, "countsTowardStrongest": True})
    rule = summary.baseline_rule(_metrics(), doc, "cataract")
    assert not rule["passed"] and "does not match its own entries" in rule["detail"]
    doc["strongest"] = {"id": "probe:x", "name": "probe x", "holdoutAuroc": 0.85}
    rule = summary.baseline_rule(_metrics(), doc, "cataract")
    assert not rule["passed"] and not rule["problems"] and rule["strongest"]["id"] == "probe:x"
    # a probe that measures the disease itself may stay out of the bar, but only with a written reason
    doc["baselines"][-1]["countsTowardStrongest"] = False
    doc["strongest"] = {"id": "sharpness", "name": "sharpness", "holdoutAuroc": 0.75}
    rule = summary.baseline_rule(_metrics(), doc, "cataract")
    assert not rule["passed"] and "gives no reason" in rule["detail"]
    doc["baselines"][-1]["notCountedReason"] = "the 4b agents found it measures the lesion itself"
    assert summary.baseline_rule(_metrics(), doc, "cataract")["passed"]


def _broken(kind: str) -> dict:
    doc = _baselines(0.6)
    if kind == "another slug":
        doc["slug"] = "glaucoma"
    elif kind == "another hold-out":
        doc["data"]["holdoutManifestSha256"] = "b" * 64
    elif kind == "a standard set left out":
        doc["baselines"] = [b for b in doc["baselines"] if b["id"] != "border-framing"]
    elif kind == "a set without an AUROC":
        doc["baselines"][0]["holdout"] = {}
    elif kind == "not applicable without a reason":
        doc["baselines"][-1] = {"id": "slice-position", "name": "slice position", "status": "not-applicable"}
    return doc


@pytest.mark.parametrize("kind", ["another slug", "another hold-out", "a standard set left out", "a set without an AUROC", "not applicable without a reason"])
def test_baselines_that_cannot_be_used_fail_whatever_the_numbers(kind):
    rule = summary.baseline_rule(_metrics(), _broken(kind), "cataract")
    assert not rule["passed"] and rule["problems"], kind


def test_a_set_that_does_not_apply_needs_the_scripts_own_reason():
    doc = _baselines(0.6)
    doc["baselines"][-1] = {"id": "slice-position", "name": "slice position", "status": "not-applicable", "reason": summary.NOT_APPLICABLE_REASON}
    assert summary.baseline_rule(_metrics(), doc, "cataract")["passed"]
    doc["baselines"][-1]["reason"] = "x"  # any other words could drop a set from the bar
    rule = summary.baseline_rule(_metrics(), doc, "cataract")
    assert not rule["passed"] and "compute_baselines.py's reason" in rule["detail"]


@pytest.mark.parametrize("set_id", summary.PIXEL_BASELINE_SETS)
def test_a_pixel_set_always_applies(set_id):
    doc = _baselines(0.6)
    i = next(i for i, e in enumerate(doc["baselines"]) if e["id"] == set_id)
    doc["baselines"][i] = {"id": set_id, "name": set_id, "status": "not-applicable", "reason": summary.NOT_APPLICABLE_REASON}
    rule = summary.baseline_rule(_metrics(), doc, "cataract")
    assert not rule["passed"] and "always applies" in rule["detail"]


def test_a_computed_standard_set_must_count_toward_the_bar():
    """The review's probe: sharpness at 0.85 with countsTowardStrongest false must not lower the bar to the next set."""
    doc = _baselines(0.85)
    next(e for e in doc["baselines"] if e["id"] == "sharpness")["countsTowardStrongest"] = False
    doc["strongest"] = {"id": "metadata", "name": "metadata", "holdoutAuroc": 0.55}
    rule = summary.baseline_rule(_metrics(), doc, "cataract")
    assert not rule["passed"] and "does not count toward the strongest baseline" in rule["detail"]
    next(e for e in doc["baselines"] if e["id"] == "sharpness")["notCountedReason"] = "a reason does not excuse a standard set"
    assert not summary.baseline_rule(_metrics(), doc, "cataract")["passed"]
    # not even the unseen reason: the pixels are what the model sees
    next(e for e in doc["baselines"] if e["id"] == "sharpness").update(visibleToModel=False, notCountedReason=summary.UNSEEN_REASON_PREFIX + ": laplacianVar (x)")
    rule = summary.baseline_rule(_metrics(), doc, "cataract")
    assert not rule["passed"] and "measured on the pixels the model sees" in rule["detail"]


# ── the user's decision of 2026-10-08: only features the model can see count toward the bar ──


def _unseen(entry: dict, *features: str) -> None:
    entry.update(countsTowardStrongest=False, visibleToModel=False, notCountedReason=summary.UNSEEN_REASON_PREFIX + ": " + ", ".join(features) + " (test)")


def test_a_manifest_set_may_stay_out_of_the_bar_only_for_features_the_model_never_sees():
    """metadata at 0.9 (the source file's facts) stays out with the script's reason, so the bar is sharpness 0.75."""
    doc = _baselines(0.75)
    meta = next(e for e in doc["baselines"] if e["id"] == "metadata")
    meta["holdout"]["auroc"] = 0.9
    _unseen(meta, "sourceWidth", "fileFormat")
    rule = summary.baseline_rule(_metrics(), doc, "cataract")
    assert rule["passed"] and not rule["problems"] and rule["strongest"]["id"] == "sharpness"
    # any other words, or the words without the classification, cannot drop a standard set from the bar
    meta["notCountedReason"] = "the user does not like this set"
    rule = summary.baseline_rule(_metrics(), doc, "cataract")
    assert not rule["passed"] and "only a set with features the model never sees may stay out" in rule["detail"]
    meta["notCountedReason"] = summary.UNSEEN_REASON_PREFIX + ": sourceWidth (test)"
    meta["visibleToModel"] = True
    assert not summary.baseline_rule(_metrics(), doc, "cataract")["passed"]
    del meta["visibleToModel"]
    assert not summary.baseline_rule(_metrics(), doc, "cataract")["passed"]
    assert not summary.unseen_reason(meta) and summary.unseen_reason({**meta, "visibleToModel": False})


@pytest.mark.parametrize("set_id", ["metadata", "size-mode", "file-size", "slice-position"])
def test_every_manifest_set_may_stay_out_with_the_reason(set_id):
    doc = _baselines(0.75)
    _unseen(next(e for e in doc["baselines"] if e["id"] == set_id), "sourceWidth")
    assert summary.baseline_rule(_metrics(), doc, "cataract")["passed"]


def test_a_counted_entry_may_not_hold_features_the_model_never_sees():
    doc = _baselines(0.75)
    doc["baselines"].append({"id": "probe:4b-metadata-probe", "name": "p", "status": "recorded", "holdout": {"auroc": 0.7}, "countsTowardStrongest": True, "visibleToModel": False})
    rule = summary.baseline_rule(_metrics(), doc, "cataract")
    assert not rule["passed"] and "although it holds features the model never sees" in rule["detail"]
    doc["baselines"][-1]["visibleToModel"] = True
    assert summary.baseline_rule(_metrics(), doc, "cataract")["passed"]
    # an older baselines.json (no visibleToModel) is read as before
    del doc["baselines"][-1]["visibleToModel"]
    assert summary.baseline_rule(_metrics(), doc, "cataract")["passed"]


def test_the_strongest_baseline_is_the_highest_seen_entry():
    doc = _baselines(0.75)
    doc["baselines"].append({"id": "probe:4b-metadata-probe:unseen", "name": "unseen", "status": "recorded", "holdout": {"auroc": 0.99}, "countsTowardStrongest": False, "visibleToModel": False, "notCountedReason": summary.UNSEEN_REASON_PREFIX + ": fileBytes (test)"})
    rule = summary.baseline_rule(_metrics(), doc, "cataract")
    assert rule["passed"] and rule["strongest"]["id"] == "sharpness" and summary.strongest_baseline(doc)["holdoutAuroc"] == 0.75


def test_an_evaluation_on_rebuilt_data_must_record_the_cluster_interval():
    """Removing clusterBootstrap would raise the bound that is used (the lower of the two), so it is required."""
    metrics = {**_metrics(cluster_ci=None), "dataLayout": "split"}
    rule = summary.baseline_rule(metrics, _baselines(0.79), "cataract")
    assert not rule["passed"] and "clusterBootstrap" in rule["detail"]
    assert not summary.baseline_rule(_metrics(cluster_ci=None), _baselines(0.79), "cataract", split_layout=True)["passed"]
    assert summary.baseline_rule({**_metrics(), "dataLayout": "split"}, _baselines(0.75), "cataract")["passed"]


def test_no_baselines_or_no_interval_fails():
    missing = summary.baseline_rule(_metrics(), None, "cataract")
    assert not missing["passed"] and missing["missing"]
    rule = summary.baseline_rule({"testManifestSha256": HOLDOUT}, _baselines(0.6), "cataract")
    assert not rule["passed"] and "no AUROC 95% interval" in rule["detail"]


# ── rule 2 ──────────────────────────────────────────────────────────────


@pytest.mark.parametrize(
    ("named", "expected"),
    [
        ({"duplicateContentCheck": {"file": "checks/same-eye.json"}}, "same-eye.json"),
        ({"duplicateContentCheck": {"file": "checks/volume-duplicates.json", "kind": "volume"}}, "volume-duplicates.json"),
        ({}, None),
        ({"duplicateContentCheck": "checks/same-eye.json"}, None),
        ({"duplicateContentCheck": {"file": "same-eye.json"}}, None),
        ({"duplicateContentCheck": {"file": "checks/../split.csv.json"}}, None),
        ({"duplicateContentCheck": {"file": "checks/sub/x.json"}}, None),
        ({"duplicateContentCheck": {"file": "checks/duplicates.json"}}, None),  # the hash check cannot vouch for itself
        ({"duplicateContentCheck": {"file": "checks/baselines.json"}}, None),
    ],
)
def test_only_a_content_check_inside_checks_can_be_named(named, expected):
    assert summary.content_check_file(named) == expected


SAME_EYE = {"slug": "cataract", "verdict": "ok", "unreviewed": [], "sameEye": []}
VOLUME = {
    "slug": "brain-tumor",
    "verdict": "no duplicate volume (1 suspect pair(s) reviewed as different patients)",
    "duplicateSuspects": [{"a": "TCGA-08-0520", "b": "TCGA-19-0963", "r": 0.9247}],
    "reviewed": [{"a": "TCGA-08-0520", "b": "TCGA-19-0963", "verdict": "different patients"}],
}


def test_a_content_check_with_verdict_ok_is_accepted():
    ok, how = summary.content_check_verdict(SAME_EYE, "cataract")
    assert ok and "ok" in how


@pytest.mark.parametrize(
    "change",
    [
        lambda d: d.__setitem__("verdict", "review-needed"),
        lambda d: d.__setitem__("verdict", "same-eye-in-two-groups"),
        lambda d: d.__setitem__("unreviewed", [{"a": "1_left.jpg", "b": "2_left.jpg"}]),
        lambda d: d.__setitem__("notYetReviewed", [{"a": "1_left.jpg", "b": "2_left.jpg"}]),
        lambda d: d.__setitem__("slug", "glaucoma"),
    ],
)
def test_a_content_check_that_is_not_ok_is_refused(change):
    doc = copy.deepcopy(SAME_EYE)
    change(doc)
    assert not summary.content_check_verdict(doc, "cataract")[0]


def test_a_missing_content_check_is_refused():
    assert summary.content_check_verdict(None, "cataract") == (False, "missing or not valid JSON")


def test_the_volume_check_counts_when_every_suspect_was_reviewed_as_different_patients():
    ok, how = summary.content_check_verdict(VOLUME, "brain-tumor")
    assert ok and "every one reviewed as different patients" in how
    doc = copy.deepcopy(VOLUME)
    doc["reviewed"][0]["verdict"] = "same patient"
    assert not summary.content_check_verdict(doc, "brain-tumor")[0]
    doc["reviewed"] = []
    assert not summary.content_check_verdict(doc, "brain-tumor")[0]
    doc = copy.deepcopy(VOLUME)
    doc["verdict"] = "duplicate volume found"
    assert not summary.content_check_verdict(doc, "brain-tumor")[0]


def test_images_a_content_check_cannot_judge_are_reported_not_hidden():
    assert summary.content_check_coverage(SAME_EYE) is None
    doc = {**SAME_EYE, "lowStructureImages": {"energyBelow": 1.0, "count": 123, "byLabelCode": {"0": 6, "2": 3, "3": 114}, "note": "no vessel is visible"}}
    assert summary.content_check_verdict(doc, "cataract")[0]  # the user's rule accepts the check on its verdict
    cov = summary.content_check_coverage(doc)
    assert cov["imagesNotJudged"] == 123 and cov["byLabelCode"]["3"] == 114 and cov["field"] == "lowStructureImages"
    assert summary.content_check_coverage({**SAME_EYE, "lowStructureImages": {"count": 0}}) is None

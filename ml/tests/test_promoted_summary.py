"""The summary of a slug promoted from its rebuilt dataset, as CI sees it: no torch, no image.

predictions.csv names the images relative to the data root ("imaging/<slug>/images/..."),
which CI does not have; --check recomputes every number from predictions.csv alone.
The row carries the task wording and the rebuilt dataset name. A Git LFS pointer in
place of the model stops the build with that message.
"""
from __future__ import annotations

import json

import build_metrics_summary as summary
import pytest
from imaging_metrics import (
    bootstrap_auroc_ci,
    cluster_bootstrap_ci,
    compute_metrics,
    file_sha256,
    manifest_sha256,
    meta_sha256,
    round_probability,
    write_predictions,
)

SLUG = "breast-cancer"
TRAIN_MANIFEST = "7" * 64
REBUILT = {
    "promotedAt": "2026-10-08T00:00:00+00:00",
    "name": "Benign vs malignant breast lesion (ultrasound)",
    "task": "biopsy-proven malignant vs benign breast lesion on an ultrasound image",
    "dataset": "BUS-BRA on Zenodo (doi 10.5281/zenodo.8231412)",
    "datasetUrl": "https://doi.org/10.5281/zenodo.8231412",
    "licence": "CC BY 4.0",
    "splitLevel": "case",
    "modelCard": "docs/model-cards/breast-cancer.md",
    "positiveLabel": "malignant_lesion_likely",
    "negativeLabel": "benign_lesion_likely",
    "artifactSha256": "set below",
}


@pytest.fixture
def promoted(tmp_path):
    art, test, config = tmp_path / "artifacts", tmp_path / "imaging-test", tmp_path / "config.json"
    (art / SLUG).mkdir(parents=True)
    model = art / SLUG / "model.torchscript"
    model.write_bytes(b"a promoted model, only bytes to hash")
    meta = {"backbone": "resnet18", "threshold": 0.412345, "sourceFingerprintRisk": "ok", "trainingManifestSha256": TRAIN_MANIFEST, "dataLayout": "split"}
    (art / SLUG / "torch-meta.json").write_text(json.dumps(meta), encoding="utf-8")
    rows = []
    for i in range(80):
        label = int(i % 3 == 0)
        prob = round_probability(min(1.0, max(0.0, 0.25 + 0.35 * label + ((i * 29) % 17 - 8) / 40)))
        rows.append((f"imaging/{SLUG}/images/bus_{i:04d}-l.png", f"{i:064x}", label, prob))
    write_predictions(test / SLUG / "predictions.csv", rows)
    labels, probs = [r[2] for r in rows], [r[3] for r in rows]
    manifest = manifest_sha256((r[0], r[1], r[2]) for r in rows)
    metrics = {
        "slug": SLUG,
        "status": "ok",
        "model": "torchscript:resnet18",
        "artifactSha256": file_sha256(model),
        "metaSha256": meta_sha256(art / SLUG / "torch-meta.json"),
        "testManifestSha256": manifest,
        "evaluatedAt": "2026-10-08T00:00:00+00:00",
        **compute_metrics(labels, probs, meta["threshold"]),
        "aurocCi95": bootstrap_auroc_ci(labels, probs),
        "metadataOnlyAccuracy": 0.55,
        "sourceFingerprintRisk": "ok",
        "note": "held-out",
        "dataLayout": "split",
        "holdoutFile": f"imaging/{SLUG}/split.csv",
        # eval_imaging.py writes the whole-cluster interval for every evaluation on rebuilt data (two images per case here).
        "clusterBootstrap": json.loads(json.dumps(cluster_bootstrap_ci(labels, probs, [f"case-{i // 2}" for i in range(80)], meta["threshold"]))),
    }
    (test / SLUG / "metrics.json").write_text(json.dumps(metrics), encoding="utf-8")
    (test / SLUG / "duplicates.json").write_text(
        json.dumps({"verdict": "ok", "exactCrossSplit": 0, "crossRate": 0.0, "baseRate": 0.0, "testManifestSha256": manifest, "trainManifestSha256": TRAIN_MANIFEST}),
        encoding="utf-8",
    )
    # Rule 1 (2026-10-08): promote_staged_model.py copies checks/baselines.json next to metrics.json.
    _baselines(test, manifest, strongest=0.55)
    rebuilt = {**REBUILT, "artifactSha256": file_sha256(model)}
    config.write_text(json.dumps({"diseases": [{"slug": SLUG, "dataLayout": "split", "rebuilt": rebuilt, "sources": [{"dataset": "old/one"}]}]}), encoding="utf-8")
    args = ["--art-root", str(art), "--test-root", str(test), "--config", str(config)]
    datasets = tmp_path / "datasets"
    datasets.mkdir()
    (datasets / f"{SLUG}.json").write_text(json.dumps({"slug": SLUG}), encoding="utf-8")
    paths = summary.Paths(art_root=art, test_root=test, config=config, out=test / "metrics-summary.json", datasets=datasets)
    return {"args": args, "model": model, "config": config, "test": test, "metrics": metrics, "manifest": manifest, "paths": paths, "datasets": datasets}


def _baselines(test, manifest: str, strongest: float) -> None:
    entries = [
        {"id": s, "name": s, "status": "computed", "holdout": {"auroc": strongest if s == "sharpness" else 0.5}, "countsTowardStrongest": True}
        for s in summary.REQUIRED_BASELINE_SETS
    ]
    doc = {
        "slug": SLUG,
        "data": {"holdoutManifestSha256": manifest},
        "baselines": entries,
        "strongest": {"id": "sharpness", "name": "sharpness or blur", "holdoutAuroc": strongest},
    }
    (test / SLUG / summary.BASELINES_FILE).write_text(json.dumps(doc), encoding="utf-8")


def _row(promoted) -> dict:
    assert summary.main(promoted["args"]) == 0
    return json.loads((promoted["test"] / "metrics-summary.json").read_text())["diseases"][SLUG]


def test_the_baseline_rule_holds_in_ci_without_images(promoted):
    lower = summary.model_auroc_lower_bound(promoted["metrics"])[0]  # the lower of the image and cluster bounds
    assert lower == min(promoted["metrics"]["aurocCi95"][0], promoted["metrics"]["clusterBootstrap"]["aurocCi95"][0])
    row = _row(promoted)
    assert row["servable"] is True and row["baselineRule"]["passed"] is True and row["baselineRule"]["modelLowerBound"] == lower
    _baselines(promoted["test"], promoted["manifest"], strongest=lower)  # equal is not above
    row = _row(promoted)
    assert row["servable"] is False and row["notServedReason"] == "leakage" and "(sharpness)" in row["note"]  # the entry's name
    assert not any(ch.isdigit() for ch in row["note"])
    assert summary.main([*promoted["args"], "--check"]) == 0
    (promoted["test"] / SLUG / summary.BASELINES_FILE).unlink()
    row = _row(promoted)
    assert row["servable"] is False and row["notServedReason"] == "not-evaluated"
    _baselines(promoted["test"], "f" * 64, strongest=0.55)  # computed on another hold-out
    assert _row(promoted)["notServedReason"] == "not-evaluated"


def test_a_promoted_row_is_served_with_its_task_and_rechecks_without_images(promoted):
    assert summary.main(promoted["args"]) == 0
    assert summary.main([*promoted["args"], "--check"]) == 0
    row = json.loads((promoted["test"] / "metrics-summary.json").read_text())["diseases"][SLUG]
    assert row["servable"] is True and row["status"] == "measured"
    assert row["dataset"] == REBUILT["dataset"]  # the rebuilt dataset, not the old download source
    assert row["task"]["name"] == REBUILT["name"] and row["task"]["splitLevel"] == "case"
    assert all(isinstance(v, str) or v is None for v in row["task"].values())  # text only, never a number
    other = json.loads((promoted["test"] / "metrics-summary.json").read_text())["diseases"]["glaucoma"]
    assert "task" not in other  # slugs not promoted keep the old wording


def test_a_rebuilt_record_without_a_task_is_a_config_error(promoted):
    cfg = json.loads(promoted["config"].read_text())
    del cfg["diseases"][0]["rebuilt"]["task"]
    promoted["config"].write_text(json.dumps(cfg), encoding="utf-8")
    assert summary.main(promoted["args"]) == 1


def _build_row(promoted) -> dict:
    built, problems = summary.build(promoted["paths"])
    assert not problems
    return built["diseases"][SLUG]


def _drop_rebuilt(promoted) -> None:
    cfg = json.loads(promoted["config"].read_text())
    del cfg["diseases"][0]["rebuilt"]
    promoted["config"].write_text(json.dumps(cfg), encoding="utf-8")


def test_the_rules_follow_the_models_own_evidence_not_the_config(promoted):
    """Review finding: without the config's rebuilt object a split-layout model was served with no baseline check."""
    assert _build_row(promoted)["servable"] is True
    _baselines(promoted["test"], promoted["manifest"], strongest=1.0)  # a bar no model clears
    assert _build_row(promoted)["notServedReason"] == "leakage"
    _drop_rebuilt(promoted)
    row = _build_row(promoted)
    assert row["servable"] is False and row["notServedReason"] == "not-evaluated" and "rebuilt" in row["note"]
    assert not any(ch.isdigit() for ch in row["note"])
    # The same when metrics.json no longer says "split": torch-meta.json (hash-bound) or predictions.csv still do.
    metrics = dict(promoted["metrics"])
    del metrics["dataLayout"]
    (promoted["test"] / SLUG / "metrics.json").write_text(json.dumps(metrics), encoding="utf-8")
    assert _build_row(promoted)["notServedReason"] == "not-evaluated"
    assert summary.evaluated_on_rebuilt_data(SLUG, {}, {}, promoted["test"] / SLUG / "predictions.csv")  # images under imaging/<slug>/


def test_an_evaluation_on_rebuilt_data_without_the_cluster_interval_is_not_served(promoted):
    """Review finding: removing clusterBootstrap raised the bound used (the lower of the two) and turned a failing row servable."""
    metrics = dict(promoted["metrics"])
    del metrics["clusterBootstrap"]
    (promoted["test"] / SLUG / "metrics.json").write_text(json.dumps(metrics), encoding="utf-8")
    row = _build_row(promoted)
    assert row["servable"] is False and row["notServedReason"] == "not-evaluated"
    assert any("clusterBootstrap" in p for p in row["baselineRule"]["problems"])


def test_a_named_content_check_must_be_ok_whatever_the_hash_says(promoted):
    """Rule 2 (review finding): a check the slug config names counts even when the hash verdict is ok."""
    (promoted["datasets"] / f"{SLUG}.json").write_text(json.dumps({"slug": SLUG, "duplicateContentCheck": {"file": "checks/same-eye.json"}}), encoding="utf-8")
    assert _build_row(promoted)["notServedReason"] == "not-evaluated"  # named, but no copy next to metrics.json
    check = promoted["test"] / SLUG / "same-eye.json"
    check.write_text(json.dumps({"slug": SLUG, "verdict": "review-needed"}), encoding="utf-8")
    assert _build_row(promoted)["notServedReason"] == "not-evaluated"
    low = {"count": 7, "byLabelCode": {"3": 7}, "note": "no vessel is visible on these"}
    check.write_text(json.dumps({"slug": SLUG, "verdict": "ok", "unreviewed": [], "lowStructureImages": low}), encoding="utf-8")
    row = _build_row(promoted)
    assert row["servable"] is True and row["duplicates"]["verdict"] == "ok" and "hashVerdict" not in row["duplicates"]
    assert row["duplicates"]["contentCheck"] == {"file": "same-eye.json", "verdict": "ok", "how": "verdict 'ok'", "imagesNotJudged": 7}


def test_an_lfs_pointer_stops_the_build_with_its_reason(promoted, capsys):
    promoted["model"].write_bytes(b"version https://git-lfs.github.com/spec/v1\noid sha256:" + b"a" * 64 + b"\nsize 44830877\n")
    assert summary.main(promoted["args"]) == 1
    assert "Git LFS pointer" in capsys.readouterr().err

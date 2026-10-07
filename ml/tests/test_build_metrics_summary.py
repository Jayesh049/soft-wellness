"""build_metrics_summary: the serving gate, hash binding, and --check against predictions.csv."""
from __future__ import annotations

import json
import math

import build_metrics_summary as summary
import pytest
from imaging_metrics import (
    bootstrap_auroc_ci,
    compute_metrics,
    file_sha256,
    manifest_sha256,
    meta_sha256,
    round_probability,
    wilson,
    write_predictions,
)

SLUG = "skin-cancer"
REASON = "Its labels were wrong in this test world."
# The training tree the World's model was trained on, as torch-meta.json and duplicates.json record it.
TRAIN_MANIFEST = "7" * 64
# At this threshold the World scores 52 of 60 correct, a count whose Wilson interval
# from exact counts differs from the old formula on the rounded accuracy.
THRESHOLD = 0.55
_KEEP = object()


def wilson_from_rounded_accuracy(p: float, n: int, z: float = 1.96) -> list[float]:
    """The formula the summary used before: Wilson on the rounded accuracy, not on the counts."""
    denom = 1 + z * z / n
    centre = (p + z * z / (2 * n)) / denom
    half = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / denom
    return [round(max(0.0, centre - half), 4), round(min(1.0, centre + half), 4)]


class World:
    """A temporary artifact root, hold-out root and config with one evaluated model."""

    def __init__(self, root):
        self.art = root / "artifacts"
        self.test = root / "imaging-test"
        self.config = root / "config.json"
        self.out = self.test / "metrics-summary.json"
        self.withdrawn: dict | None = None
        self.legacy_pin: object = None
        self.write_config()

        d = self.art / SLUG
        d.mkdir(parents=True)
        (d / "model.torchscript").write_bytes(b"not a real model, only bytes to hash")
        self.meta = {
            "backbone": "resnet18",
            "threshold": THRESHOLD,
            "sourceFingerprintRisk": "ok",
            "metadataOnlyAccuracy": 0.51,
            "trainingManifestSha256": TRAIN_MANIFEST,
        }

        rows = []
        for i in range(60):
            label = i % 2
            prob = round_probability(min(1.0, max(0.0, 0.3 + 0.4 * label + ((i * 37) % 23 - 11) / 40)))
            rows.append((f"{'positive' if label else 'negative'}/img_{i:03d}.png", f"{i:064x}", label, prob))
        self.rows = rows
        write_predictions(self.test / SLUG / "predictions.csv", rows)
        self.manifest = manifest_sha256((r[0], r[1], r[2]) for r in rows)
        self.rebind()
        self.write_duplicates(verdict="ok", exact=0)

    @property
    def labels(self):
        return [r[2] for r in self.rows]

    @property
    def probs(self):
        return [r[3] for r in self.rows]

    def rebind(self, *, threshold: float | None = None, **extra):
        """Write self.meta, then a metrics.json evaluated against it, as eval_imaging.py would."""
        self.write_meta(self.meta)
        numbers = compute_metrics(self.labels, self.probs, self.meta["threshold"] if threshold is None else threshold)
        d = self.art / SLUG
        self.metrics = {
            "slug": SLUG,
            "status": "ok",
            "model": "torchscript:resnet18",
            "artifactSha256": file_sha256(d / "model.torchscript"),
            "metaSha256": meta_sha256(d / "torch-meta.json"),
            "testManifestSha256": self.manifest,
            "evaluatedAt": "2026-10-07T00:00:00+00:00",
            **numbers,
            "aurocCi95": bootstrap_auroc_ci(self.labels, self.probs),
            "metadataOnlyAccuracy": 0.5,
            "sourceFingerprintRisk": "ok",
            "note": "held-out",
            **extra,
        }
        self.write_metrics(self.metrics)

    def write_config(self):
        disease = {"slug": SLUG, "sources": [{"dataset": "Hemg/Melanoma-Cancer-Image-Dataset"}]}
        if self.withdrawn is not None:
            disease["withdrawn"] = self.withdrawn
        if self.legacy_pin is not None:
            disease["legacyTrainingManifest"] = self.legacy_pin
        self.config.write_text(json.dumps({"diseases": [disease]}), encoding="utf-8")

    def write_meta(self, meta, newline="\n"):
        text = json.dumps(meta, indent=2).replace("\n", newline)
        (self.art / SLUG / "torch-meta.json").write_bytes(text.encode("utf-8"))

    def write_metrics(self, metrics):
        p = self.test / SLUG / "metrics.json"
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(json.dumps(metrics, indent=2), encoding="utf-8")

    def write_duplicates(self, *, verdict, exact, manifest=None, train_manifest=_KEEP):
        data = {
            "verdict": verdict,
            "exactCrossSplit": exact,
            "crossRate": 0.01,
            "baseRate": 0.02,
            "testManifestSha256": manifest or self.manifest,
            "trainManifestSha256": TRAIN_MANIFEST if train_manifest is _KEEP else train_manifest,
            "checkedAt": "2026-10-07T00:00:00+00:00",
        }
        if data["trainManifestSha256"] is None:
            del data["trainManifestSha256"]
        (self.test / SLUG / "duplicates.json").write_text(json.dumps(data), encoding="utf-8")

    def args(self, *extra):
        return ["--art-root", str(self.art), "--test-root", str(self.test), "--config", str(self.config), *extra]

    def paths(self):
        return summary.Paths(art_root=self.art, test_root=self.test, config=self.config, out=self.out)

    def row(self):
        built, problems = summary.build(self.paths())
        assert problems == []
        return built["diseases"][SLUG]


@pytest.fixture
def world(tmp_path):
    return World(tmp_path)


def assert_not_served(row, reason):
    assert row["servable"] is False
    assert row["notServedReason"] == reason


# ── the clean case ──────────────────────────────────────────────────────


def test_clean_model_is_servable_with_wilson_from_exact_counts(world):
    row = world.row()
    assert row["status"] == "measured"
    assert row["servable"] is True
    assert row["notServedReason"] is None
    c = world.metrics["confusion"]
    correct, n = c["tp"] + c["tn"], world.metrics["samples"]
    assert (correct, n) == (52, 60)
    assert row["ci95"] == wilson(correct, n) == [0.7583, 0.9309]
    # The old formula on the rounded accuracy gives a different interval for this count,
    # so this test fails if the summary goes back to it.
    assert row["ci95"] != wilson_from_rounded_accuracy(world.metrics["accuracy"], n)
    assert row["metaSha256"] == world.metrics["metaSha256"]
    assert row["testManifestSha256"] == world.manifest
    assert row["duplicates"] == {"verdict": "ok", "exactCrossSplit": 0, "crossRate": 0.01, "baseRate": 0.02}
    for key in ("auroc", "aurocCi95", "sensitivity", "sensitivityCi95", "specificity", "specificityCi95", "brier", "ece", "threshold"):
        assert row[key] == world.metrics[key]
    assert row["threshold"] == THRESHOLD


def test_written_summary_passes_check_and_is_deterministic(world):
    assert summary.main(world.args()) == 0
    assert summary.main(world.args("--check")) == 0
    first = summary.stable(json.loads(world.out.read_text(encoding="utf-8")))
    assert summary.main(world.args()) == 0
    assert summary.stable(json.loads(world.out.read_text(encoding="utf-8"))) == first


# ── withdrawal ──────────────────────────────────────────────────────────


def test_withdrawn_model_is_not_servable_and_keeps_its_numbers_for_audit(world):
    world.withdrawn = {"reason": REASON, "since": "2026-10-07"}
    world.write_config()
    row = world.row()
    assert row["status"] == "withdrawn"
    assert_not_served(row, "withdrawn")
    assert row["withdrawn"] == {"reason": REASON, "since": "2026-10-07"}
    assert row["accuracy"] == world.metrics["accuracy"]


def test_withdrawal_wins_over_a_known_training_leak(world):
    world.withdrawn = {"reason": REASON, "since": "2026-10-07"}
    world.write_config()
    world.write_meta({**world.meta, "sourceFingerprintRisk": "suspect"})
    (world.test / SLUG / "metrics.json").unlink()
    assert_not_served(world.row(), "withdrawn")


def test_malformed_withdrawal_stops_the_build(world):
    world.withdrawn = {"reason": "", "since": "yesterday"}
    world.write_config()
    assert summary.main(world.args()) == 1


# ── duplicates ──────────────────────────────────────────────────────────


def test_byte_identical_duplicates_block_serving(world):
    world.write_duplicates(verdict="leaking", exact=2)
    row = world.row()
    assert_not_served(row, "duplicates")
    assert row["duplicates"]["exactCrossSplit"] == 2


def test_ok_verdict_with_an_exact_copy_still_blocks_serving(world):
    world.write_duplicates(verdict="ok", exact=1)
    assert_not_served(world.row(), "duplicates")


def test_near_duplicates_above_the_base_rate_block_serving(world):
    world.write_duplicates(verdict="leaking", exact=0)
    assert_not_served(world.row(), "duplicates")


def test_inconclusive_duplicate_check_is_not_served_as_not_evaluated(world):
    # Not "duplicates": that text tells users copies were found, and none were.
    world.write_duplicates(verdict="inconclusive", exact=0)
    row = world.row()
    assert_not_served(row, "not-evaluated")
    assert row["duplicates"]["verdict"] == "inconclusive"
    assert "inconclusive" in row["note"]


def test_inconclusive_check_with_an_exact_copy_is_duplicates(world):
    world.write_duplicates(verdict="inconclusive", exact=3)
    assert_not_served(world.row(), "duplicates")


def test_duplicate_check_on_another_holdout_does_not_count(world):
    world.write_duplicates(verdict="ok", exact=0, manifest="0" * 64)
    row = world.row()
    assert_not_served(row, "not-evaluated")
    assert row["duplicates"]["verdict"] == "not-run"


def test_duplicate_check_on_another_training_tree_does_not_count(world):
    world.write_duplicates(verdict="ok", exact=0, train_manifest="0" * 64)
    row = world.row()
    assert_not_served(row, "not-evaluated")
    assert row["duplicates"]["verdict"] == "not-run"


def test_duplicate_check_without_a_training_manifest_does_not_count(world):
    world.write_duplicates(verdict="ok", exact=0, train_manifest=None)
    row = world.row()
    assert_not_served(row, "not-evaluated")
    assert row["duplicates"]["verdict"] == "not-run"


def test_missing_duplicate_check_is_not_servable(world):
    (world.test / SLUG / "duplicates.json").unlink()
    assert_not_served(world.row(), "not-evaluated")


# ── models trained before torch-meta.json recorded its training images ─


def _make_legacy(world):
    world.meta = {k: v for k, v in world.meta.items() if k != "trainingManifestSha256"}
    world.rebind()


def test_legacy_model_is_tied_to_the_pinned_training_tree(world):
    _make_legacy(world)
    world.legacy_pin = {"sha256": TRAIN_MANIFEST, "images": 60, "pinnedOn": "2026-10-07"}
    world.write_config()
    assert world.row()["servable"] is True


def test_legacy_model_with_a_changed_training_tree_is_not_served(world):
    # The split was re-carved or the tree rebuilt: the duplicate check compared a tree
    # the model was not trained on, so its 0 exact copies prove nothing.
    _make_legacy(world)
    world.legacy_pin = {"sha256": "0" * 64, "images": 60, "pinnedOn": "2026-10-07"}
    world.write_config()
    row = world.row()
    assert_not_served(row, "not-evaluated")
    assert row["duplicates"]["verdict"] == "not-run"


def test_legacy_model_without_a_pin_fails_closed(world):
    _make_legacy(world)
    row = world.row()
    assert_not_served(row, "not-evaluated")
    assert row["duplicates"]["verdict"] == "not-run"


def test_the_model_s_own_training_manifest_wins_over_the_pin(world):
    world.legacy_pin = {"sha256": "0" * 64, "images": 60, "pinnedOn": "2026-10-07"}
    world.write_config()
    assert world.row()["servable"] is True


def test_malformed_pin_stops_the_build(world):
    world.legacy_pin = {"sha256": "not a hash"}
    world.write_config()
    assert summary.main(world.args()) == 1


# ── hash binding ────────────────────────────────────────────────────────


def test_meta_hash_mismatch_is_stale_and_shows_no_numbers(world):
    world.write_meta({**world.meta, "threshold": 0.3})
    row = world.row()
    assert row["status"] == "stale"
    assert_not_served(row, "stale")
    assert row["accuracy"] is None and row["auroc"] is None and row["samples"] is None


def test_meta_line_endings_alone_do_not_make_it_stale(world):
    world.write_meta(world.meta, newline="\r\n")
    assert world.row()["servable"] is True


def test_artifact_hash_mismatch_is_stale(world):
    (world.art / SLUG / "model.torchscript").write_bytes(b"retrained bytes")
    row = world.row()
    assert row["status"] == "stale" and row["notServedReason"] == "stale"


def test_legacy_metrics_without_hashes_is_not_evaluated(world):
    # Nothing on disk changed, so "the model changed after it was evaluated" would be untrue.
    legacy = {k: v for k, v in world.metrics.items() if k not in ("metaSha256", "testManifestSha256")}
    world.write_metrics(legacy)
    row = world.row()
    assert row["status"] == "stale"
    assert_not_served(row, "not-evaluated")
    assert row["accuracy"] is None


def test_not_evaluated_model(world):
    (world.test / SLUG / "metrics.json").unlink()
    row = world.row()
    assert row["status"] == "stale"
    assert_not_served(row, "not-evaluated")


def test_slug_without_artifact_is_no_model(world):
    built, _ = summary.build(world.paths())
    row = built["diseases"]["brain-tumor"]
    assert row["status"] == "no-model"
    assert_not_served(row, "no-model")
    assert "artifactSha256" not in row


# ── leakage ─────────────────────────────────────────────────────────────


def test_shortcut_leakage_blocks_serving(world):
    world.meta["sourceFingerprintRisk"] = "suspect"
    world.rebind()
    row = world.row()
    assert row["status"] == "measured"
    assert_not_served(row, "leakage")


def test_held_out_leakage_blocks_serving(world):
    world.rebind(sourceFingerprintRisk="suspect")
    assert_not_served(world.row(), "leakage")


@pytest.mark.parametrize("metrics_case", ["missing", "pre-binding"])
def test_known_training_leak_is_reported_before_any_evaluation(world, metrics_case):
    world.write_meta({**world.meta, "sourceFingerprintRisk": "suspect"})
    if metrics_case == "missing":
        (world.test / SLUG / "metrics.json").unlink()
    else:
        world.write_metrics({k: v for k, v in world.metrics.items() if k not in ("metaSha256", "testManifestSha256")})
    row = world.row()
    assert_not_served(row, "leakage")
    assert row["accuracy"] is None


def test_unknown_held_out_leakage_is_not_evaluated(world):
    world.rebind()
    world.write_metrics({k: v for k, v in world.metrics.items() if k != "sourceFingerprintRisk"})
    row = world.row()
    assert_not_served(row, "not-evaluated")
    assert row["leakageHeldOut"] == "unknown"


def test_unknown_training_leakage_is_not_evaluated(world):
    world.meta["sourceFingerprintRisk"] = "insufficient-data"
    world.rebind()
    row = world.row()
    assert_not_served(row, "not-evaluated")
    assert row["leakageTraining"] == "unknown"


def test_unknown_check_next_to_a_known_leak_is_leakage(world):
    world.meta["sourceFingerprintRisk"] = "insufficient-data"
    world.rebind(sourceFingerprintRisk="suspect")
    assert_not_served(world.row(), "leakage")


def test_metadata_alone_close_to_the_model_is_invalid(world):
    acc = world.metrics["accuracy"]
    world.rebind(metadataOnlyAccuracy=round(acc - summary.INVALID_MARGIN / 2, 4))
    row = world.row()
    assert_not_served(row, "leakage")
    assert row["leakage"] == "invalid"


def test_metadata_well_below_the_model_is_not_invalid(world):
    acc = world.metrics["accuracy"]
    world.rebind(metadataOnlyAccuracy=round(acc - 5 * summary.INVALID_MARGIN, 4))
    assert world.row()["servable"] is True


# ── metrics.json against its evidence ──────────────────────────────────


def test_threshold_other_than_torch_meta_fails_build_and_check(world):
    assert summary.main(world.args()) == 0
    before = world.out.read_bytes()
    # A cutoff picked on the hold-out: every number recomputes cleanly from
    # predictions.csv at 0.62, but the sidecar decides with torch-meta.json's 0.55.
    world.rebind(threshold=0.62)
    assert world.metrics["accuracy"] != compute_metrics(world.labels, world.probs, THRESHOLD)["accuracy"]
    assert summary.verify_predictions(SLUG, world.metrics, world.test / SLUG / "predictions.csv", bootstrap=True) == []
    built, problems = summary.build(world.paths())
    assert len(problems) == 1 and "threshold" in problems[0]
    assert built["diseases"][SLUG]["servable"] is False
    assert summary.main(world.args("--check")) == 1
    assert summary.main(world.args()) == 1
    assert world.out.read_bytes() == before


def test_missing_meta_threshold_means_0_5(world):
    world.meta = {k: v for k, v in world.meta.items() if k != "threshold"}
    world.rebind(threshold=0.5)
    assert world.row()["threshold"] == 0.5


def test_hand_edited_metrics_fails_check(world):
    assert summary.main(world.args()) == 0
    edited = {**world.metrics, "accuracy": round(world.metrics["accuracy"] + 0.05, 4)}
    world.write_metrics(edited)
    assert summary.main(world.args("--check")) == 1
    # A plain build refuses as well, so the edit cannot be laundered into the summary.
    before = world.out.read_bytes()
    assert summary.main(world.args()) == 1
    assert world.out.read_bytes() == before


def test_hand_edited_auroc_interval_fails_check(world):
    assert summary.main(world.args()) == 0
    edited = {**world.metrics, "aurocCi95": [0.99, 1.0]}
    world.write_metrics(edited)
    problems = summary.verify_predictions(SLUG, edited, world.test / SLUG / "predictions.csv", bootstrap=True)
    assert len(problems) == 1 and "aurocCi95" in problems[0]
    assert summary.main(world.args("--check")) == 1
    # The plain build refuses it too, so it is the bootstrap recheck that fails, not
    # only the summary on disk going stale.
    before = world.out.read_bytes()
    assert summary.main(world.args()) == 1
    assert world.out.read_bytes() == before


def test_predictions_for_other_images_fail_check(world):
    assert summary.main(world.args()) == 0
    rows = list(world.rows)
    rows[0] = (rows[0][0], "f" * 64, rows[0][2], rows[0][3])
    write_predictions(world.test / SLUG / "predictions.csv", rows)
    assert summary.main(world.args("--check")) == 1


def test_missing_predictions_fails_check(world):
    assert summary.main(world.args()) == 0
    (world.test / SLUG / "predictions.csv").unlink()
    assert summary.main(world.args("--check")) == 1


def test_stale_summary_on_disk_fails_check(world):
    assert summary.main(world.args()) == 0
    world.write_duplicates(verdict="leaking", exact=1)
    assert summary.main(world.args("--check")) == 1

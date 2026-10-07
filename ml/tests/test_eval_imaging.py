"""eval_imaging end to end on a tiny TorchScript model (skipped where torch is not installed, as in CI)."""
from __future__ import annotations

import json

import pytest

torch = pytest.importorskip("torch")

import build_metrics_summary as summary  # noqa: E402
import check_duplicate_leakage as dup  # noqa: E402
import eval_imaging  # noqa: E402
from imaging_metrics import compute_metrics, file_sha256, folder_manifest, meta_sha256, read_predictions  # noqa: E402

SLUG = "skin-cancer"


class TinyModel(torch.nn.Module):
    """Mean brightness of the red channel as a logit: deterministic and fast."""

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        return x[:, 0].mean(dim=(1, 2)).reshape(-1, 1)


@pytest.fixture
def tiny(tmp_path, monkeypatch, make_noise_tree):
    art = tmp_path / "artifacts"
    (art / SLUG).mkdir(parents=True)
    torch.jit.script(TinyModel()).save(str(art / SLUG / "model.torchscript"))
    test, train = tmp_path / "imaging-test", tmp_path / "imaging"
    make_noise_tree(test, SLUG, per_class=12, seed_base=100)
    make_noise_tree(train, SLUG, per_class=12, seed_base=9_000)
    # As the trainer records it: the manifest of the images the model was trained on.
    (art / SLUG / "torch-meta.json").write_text(
        json.dumps(
            {
                "backbone": "tiny",
                "imageSize": 16,
                "threshold": 0.5,
                "sourceFingerprintRisk": "ok",
                "trainingManifestSha256": folder_manifest(train, SLUG)[0],
            }
        ),
        encoding="utf-8",
    )
    monkeypatch.setattr(eval_imaging, "ART_ROOT", art)
    return art, test, train


def test_writes_predictions_and_metrics_that_recompute(tiny):
    art, test, _ = tiny
    assert eval_imaging.main(["--test-root", str(test), "--slug", SLUG]) == 0
    metrics = json.loads((test / SLUG / "metrics.json").read_text(encoding="utf-8"))
    rows = read_predictions(test / SLUG / "predictions.csv")
    assert len(rows) == metrics["samples"] == 24
    assert metrics["artifactSha256"] == file_sha256(art / SLUG / "model.torchscript")
    assert metrics["metaSha256"] == meta_sha256(art / SLUG / "torch-meta.json")
    assert metrics["note"] == "held-out"
    fresh = compute_metrics([r[2] for r in rows], [r[3] for r in rows], metrics["threshold"])
    for key in ("accuracy", "auroc", "sensitivity", "specificity", "brier", "ece", "confusion"):
        assert metrics[key] == fresh[key]
    assert {r[1] for r in rows} == {file_sha256(test / SLUG / r[0]) for r in rows}


def test_summary_accepts_the_evaluation_end_to_end(tiny, tmp_path):
    art, test, train = tiny
    assert eval_imaging.main(["--test-root", str(test), "--slug", SLUG]) == 0
    dup.main(["--slug", SLUG, "--train-root", str(train), "--test-root", str(test)])
    config = tmp_path / "config.json"
    config.write_text(json.dumps({"diseases": [{"slug": SLUG, "sources": []}]}), encoding="utf-8")
    args = ["--art-root", str(art), "--test-root", str(test), "--config", str(config)]
    assert summary.main(args) == 0
    assert summary.main([*args, "--check"]) == 0
    row = json.loads((test / "metrics-summary.json").read_text(encoding="utf-8"))["diseases"][SLUG]
    assert row["status"] == "measured"
    assert row["duplicates"]["verdict"] == "ok"
    assert row["testManifestSha256"] == json.loads((test / SLUG / "duplicates.json").read_text())["testManifestSha256"]


def test_a_recarved_split_does_not_pass_the_duplicate_gate(tiny, tmp_path):
    # Training images moved into the hold-out: the duplicate check on the new trees finds
    # no exact copy (the files left data/imaging), but they are not the trees the model
    # was trained on, so the summary does not count the check.
    art, test, train = tiny
    moved = sorted((train / SLUG / "positive").iterdir())[:3]
    for p in moved:
        p.rename(test / SLUG / "positive" / f"moved_{p.name}")
    assert eval_imaging.main(["--test-root", str(test), "--slug", SLUG]) == 0
    dup.main(["--slug", SLUG, "--train-root", str(train), "--test-root", str(test)])
    assert json.loads((test / SLUG / "duplicates.json").read_text())["exactCrossSplit"] == 0
    config = tmp_path / "config.json"
    config.write_text(json.dumps({"diseases": [{"slug": SLUG, "sources": []}]}), encoding="utf-8")
    assert summary.main(["--art-root", str(art), "--test-root", str(test), "--config", str(config)]) == 0
    row = json.loads((test / "metrics-summary.json").read_text(encoding="utf-8"))["diseases"][SLUG]
    assert row["servable"] is False
    # "ok" in the test above, on the trees the model was trained on.
    assert row["duplicates"]["verdict"] == "not-run"


def test_an_unreadable_image_fails_the_run_and_writes_nothing(tiny):
    _, test, _ = tiny
    (test / SLUG / "positive" / "broken.png").write_bytes(b"this is not an image")
    assert eval_imaging.main(["--test-root", str(test), "--slug", SLUG]) == 1
    assert not (test / SLUG / "metrics.json").exists()
    assert not (test / SLUG / "predictions.csv").exists()


def test_in_sample_run_writes_nothing(tiny, monkeypatch):
    _, _, train = tiny
    monkeypatch.setattr(eval_imaging, "TRAIN_ROOT", train)
    m = eval_imaging.evaluate(SLUG, train)
    assert m["note"] == "in-sample" and m["written"] is False
    assert not (train / SLUG / "metrics.json").exists()

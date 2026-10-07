"""train_imaging_transfer: where files go and when --resume refuses. Nothing is trained here."""
from __future__ import annotations

import ast
import inspect
import textwrap

import numpy as np
import train_imaging_transfer as trainer
from imaging_metrics import auroc

MANIFEST = "a" * 64
HYPER = {"lr": 3e-4, "batch_size": 16, "seed": 42}


def _ckpt(**overrides):
    base = {"slug": "skin-cancer", "backbone": "resnet18", "trainingManifestSha256": MANIFEST, "hyper": dict(HYPER)}
    return {**base, **overrides}


def _decide(ckpt):
    return trainer.resume_decision(ckpt, slug="skin-cancer", backbone="resnet18", training_manifest=MANIFEST, hyper=dict(HYPER))


def test_resume_with_the_same_images_and_settings():
    assert _decide(_ckpt())[0] == "resume"


def test_resume_refuses_a_changed_training_manifest():
    action, why = _decide(_ckpt(trainingManifestSha256="b" * 64))
    assert action == "refuse" and "manifest" in why


def test_resume_refuses_a_checkpoint_without_a_manifest():
    ckpt = _ckpt()
    del ckpt["trainingManifestSha256"]
    assert _decide(ckpt)[0] == "refuse"


def test_resume_refuses_changed_settings():
    assert _decide(_ckpt(hyper={**HYPER, "lr": 1e-3}))[0] == "refuse"


def test_checkpoint_for_another_model_is_ignored():
    assert _decide(_ckpt(backbone="mobilenet_v3_small"))[0] == "fresh"


def test_outputs_never_target_the_served_folder_or_the_repo_for_checkpoints():
    assert trainer.STAGING_ROOT != trainer.ART_ROOT
    assert trainer.STAGING_ROOT.name == "imaging-staging"
    staged = trainer._staging_dir("skin-cancer")
    assert staged == trainer.STAGING_ROOT / "skin-cancer"
    assert trainer.ART_ROOT not in staged.parents and staged != trainer.ART_ROOT / "skin-cancer"
    assert trainer.REPO not in trainer._checkpoint_path("skin-cancer").parents


def _names_used_in(func) -> set[str]:
    tree = ast.parse(textwrap.dedent(inspect.getsource(func)))
    return {node.id for node in ast.walk(tree) if isinstance(node, ast.Name)}


def test_train_one_writes_only_through_the_staging_and_checkpoint_helpers():
    # train_one cannot be run here (that would train a model), so its source is checked:
    # it must take its output folder from _staging_dir and its checkpoint from
    # _checkpoint_path, and must not name the served folder (or any other root) at all.
    names = _names_used_in(trainer.train_one)
    assert {"_staging_dir", "_checkpoint_path"} <= names
    assert names.isdisjoint({"ART_ROOT", "STAGING_ROOT", "CHECKPOINT_ROOT"})


def test_promotion_hint_points_from_staging_to_the_served_folder():
    text = trainer._promotion_hint("skin-cancer", trainer._staging_dir("skin-cancer"))
    assert "imaging-staging" in text and "eval_imaging.py" in text and "build_metrics_summary.py" in text


def test_validation_auc_counts_ties_one_half():
    y = np.array([1, 0, 1, 0])
    s = np.array([0.5, 0.5, 0.5, 0.5])
    assert trainer._roc_auc(y, s) == 0.5
    y = np.array([0, 0, 1, 1, 1])
    s = np.array([0.1, 0.4, 0.4, 0.8, 0.9])
    assert trainer._roc_auc(y, s) == auroc(y.tolist(), s.tolist())


def test_training_manifest_matches_the_holdout_format(tmp_path, monkeypatch):
    from imaging_metrics import folder_manifest

    for cls in ("positive", "negative"):
        (tmp_path / "demo" / cls).mkdir(parents=True)
        for i in range(3):
            (tmp_path / "demo" / cls / f"{cls}{i}.png").write_bytes(f"{cls}{i}".encode())
    monkeypatch.setattr(trainer, "disease_dir", lambda slug, label: tmp_path / slug / label)
    pos = sorted((tmp_path / "demo" / "positive").iterdir())
    neg = sorted((tmp_path / "demo" / "negative").iterdir())
    manifest, n = trainer._training_manifest("demo", pos, neg)
    # The duplicate check hashes the training tree the same way, so the summary can
    # tell whether it compared the images this model was trained on.
    assert (manifest, n) == (folder_manifest(tmp_path, "demo")[0], 6)

"""train_split end to end: a two-epoch CPU training on 20 synthetic images (skipped without torch, as in CI).

Checks the honesty rules mechanically: only the train rows of split.csv are opened,
the settings come from the settings file and are recorded, the outputs go to the
staging folder only, one run per slug is enforced by the ledger, and the command line
cannot override a setting.
"""
from __future__ import annotations

import copy
import hashlib
import io
import json

import numpy as np
import pytest

torch = pytest.importorskip("torch")
pytest.importorskip("torchvision")

import imaging_common as ic  # noqa: E402
import split_grouped as sg  # noqa: E402
import train_imaging_transfer as trainer  # noqa: E402
import training_settings as ts  # noqa: E402
from imaging_process import ManifestWriter, ProcessingSpec  # noqa: E402
from PIL import Image  # noqa: E402

SLUG = "demo-train"
DATASET = {"slug": SLUG, "task": "bright vs dark synthetic squares", "group": {"level": "case"}, "sources": []}


def _png(arr: np.ndarray) -> bytes:
    buf = io.BytesIO()
    Image.fromarray(arr).save(buf, format="PNG")
    return buf.getvalue()


@pytest.fixture
def world(data_root, tmp_path, monkeypatch):
    # 10 groups of 2 images: positives bright, negatives dark. The split holds out one
    # group of each class (4 images) and leaves 8 + 8 train images.
    with ManifestWriter(SLUG, ProcessingSpec(channels="L"), source="unit") as w:
        for g in range(10):
            label = g % 2
            for i in range(2):
                rng = np.random.default_rng(100 * g + i)
                arr = rng.integers(120 if label else 0, 256 if label else 136, size=(24, 32), dtype=np.uint8)
                w.add_file(f"g{g:02d}/{i}.png", _png(arr), source_member=f"g{g}/{i}", group=f"g{g:02d}", label=label)
    sg.split_slug(SLUG)

    settings = ts.load()
    tiny = copy.deepcopy(settings)
    tiny["fixedAt"] = "2026-01-01T00:00:00+00:00"
    tiny["common"].update({"inputSize": 32, "batchSize": 4, "maxEpochs": 2, "pretrained": False})
    tiny["common"]["schedule"]["frozenWarmupEpochs"] = 1
    tiny["slugs"][SLUG] = {"modality": "breast-ultrasound", "overrides": {}}
    settings_path = tmp_path / "training-settings.json"
    settings_path.write_text(json.dumps(tiny), encoding="utf-8")

    staging = tmp_path / "staging"
    monkeypatch.setattr(trainer, "STAGING_ROOT", staging)
    monkeypatch.setattr(trainer, "CHECKPOINT_ROOT", tmp_path / "checkpoints")
    monkeypatch.setattr(trainer, "LIVE_STATUS_PATH", tmp_path / "status.json")
    # The disk check must not depend on this machine's free space (test_low_disk_refuses checks it).
    monkeypatch.setattr(trainer, "_free_bytes", lambda path: 10**12)

    opened: list[str] = []
    real_open = Image.open

    def recording_open(fp, *args, **kwargs):
        opened.append(str(fp))
        return real_open(fp, *args, **kwargs)

    monkeypatch.setattr(Image, "open", recording_open)

    class World:
        pass

    w = World()
    w.settings_path, w.ledger, w.staging, w.opened = settings_path, tmp_path / "runs.jsonl", staging, opened

    def train(**kw):
        return trainer.train_split(SLUG, settings_path=settings_path, ledger_path=w.ledger, dataset_config=DATASET, **kw)

    w.train = train
    return w


def test_two_epochs_on_the_train_rows_only(world):
    out = world.train()
    assert out is not None and out["runId"].startswith(SLUG)
    staged = world.staging / SLUG
    assert (staged / "model.torchscript").exists() and (staged / "torch-meta.json").exists()
    assert not (trainer.ART_ROOT / SLUG).exists()  # never the served folder

    holdout = {str(p) for p, _, _ in ic.split_labelled(SLUG, "holdout")}
    train_files = {str(p) for p, _, _ in ic.split_labelled(SLUG, "train")}
    assert holdout and not holdout & set(world.opened)  # the hold-out was never opened
    assert set(world.opened) <= train_files

    meta = json.loads((staged / "torch-meta.json").read_text(encoding="utf-8"))
    resolved = ts.resolve(SLUG, path=world.settings_path)
    assert meta["trainingSettings"] == resolved
    assert meta["trainingSettingsSha256"] == ts.canonical_sha256(resolved)
    assert meta["trainingSettingsFile"]["sha256"] == ts.file_sha256(world.settings_path)
    assert meta["dataLayout"] == "split" and meta["split"]["sha256"] == hashlib.sha256(ic.split_csv_path(SLUG).read_bytes()).hexdigest()
    assert meta["trainingManifestSha256"] == trainer.split_training_manifest(trainer.split_training_set(SLUG))
    assert 0.0 <= meta["threshold"] <= 1.0 and meta["thresholdRule"].startswith("after training")
    assert "youdenJ" in meta["validation"]["atThreshold"] and meta["validation"]["samples"]["val"] > 0
    assert meta["epochsRun"] <= 2 and meta["history"][0]["frozen"] is True
    assert meta["task"] == DATASET["task"] and meta["weights"] is None and meta["pretrained"] is False
    assert {"python", "torch", "torchvision", "numpy", "pillow"} <= set(meta["versions"])
    assert not trainer._checkpoint_path(SLUG).exists()

    # The TorchScript file loads and answers one probability per image.
    model = torch.jit.load(str(staged / "model.torchscript"))
    assert model(torch.zeros(2, 3, 32, 32)).shape == (2, 1)

    runs = ts.runs_of(SLUG, world.ledger)
    assert list(runs) == [out["runId"]] and runs[out["runId"]]["finished"]["artifactSha256"] == hashlib.sha256(
        (staged / "model.torchscript").read_bytes()
    ).hexdigest()


def test_a_second_run_is_refused_without_a_reason(world):
    first = world.train()
    assert world.train() is None
    assert len(ts.runs_of(SLUG, world.ledger)) == 1
    second = world.train(rerun_reason="test: the first run used a broken data loader")
    assert second is not None and second["runId"] != first["runId"]
    runs = ts.runs_of(SLUG, world.ledger)
    assert len(runs) == 2 and all(r["finished"] for r in runs.values())
    assert runs[second["runId"]]["started"]["rerunReason"] == "test: the first run used a broken data loader"


def test_low_disk_refuses_before_anything_starts(world, monkeypatch):
    monkeypatch.setattr(trainer, "_free_bytes", lambda path: trainer.MIN_FREE_BYTES - 1)
    assert world.train() is None
    assert not world.ledger.exists() and not (world.staging / SLUG).exists()


def test_the_command_line_cannot_override_a_setting(world):
    with pytest.raises(SystemExit) as exc:
        trainer.main(["--slug", SLUG, "--layout", "split", "--epochs", "3"])
    assert exc.value.code == 2
    assert not world.ledger.exists()


def test_build_transform_follows_the_modality(world):
    from torchvision import transforms

    chest = trainer.build_transform(ts.resolve("pneumonia"), train=True)
    kinds = {type(t) for t in chest.transforms}
    assert transforms.RandomVerticalFlip not in kinds and transforms.RandomHorizontalFlip not in kinds
    assert trainer.RandomRot90 not in kinds
    skin = trainer.build_transform(ts.resolve("skin-cancer"), train=True)
    assert {transforms.RandomVerticalFlip, trainer.RandomRot90} <= {type(t) for t in skin.transforms}
    evaluation = trainer.build_transform(ts.resolve("skin-cancer"), train=False)
    assert [type(t) for t in evaluation.transforms] == [transforms.Resize, transforms.ToTensor, transforms.Normalize]

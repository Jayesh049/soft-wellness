"""The fixed Phase 4c training settings, the run ledger and the CPU time estimate (no torch needed)."""
from __future__ import annotations

import copy
import json

import pytest
import training_settings as ts
from train_imaging_transfer import youden_threshold

SLUGS_TRAINED = (
    "alzheimers",
    "bone-fracture",
    "brain-tumor",
    "breast-cancer",
    "cataract",
    "diabetic-retinopathy",
    "glaucoma",
    "lung-cancer",
    "pneumonia",
    "skin-cancer",
    "tuberculosis",
)


@pytest.fixture
def settings():
    return ts.load()


def test_every_slug_resolves_with_the_fixed_recipe(settings):
    for slug in SLUGS_TRAINED:
        r = ts.resolve(slug, settings)
        assert r["backbone"] == "resnet18" and r["inputSize"] == 224 and r["pretrained"] is True
        assert r["validation"]["from"] == "train rows of split.csv only"
        assert r["threshold"]["rule"] == "youden-j-on-validation"
        assert r["earlyStopping"]["metric"] == "validation AUROC"
        assert r["seed"] == 20261007 and r["modality"] == settings["slugs"][slug]["modality"]
        assert ts.gate_minimum(slug, settings) is not None
    covid = ts.resolve("covid-19", settings)
    assert covid["train"] is False and "COVID-19" in covid["notTrainedBecause"]


def test_no_vertical_flip_for_chest_xrays_or_wrist_radiographs(settings):
    for slug in ("pneumonia", "tuberculosis", "bone-fracture"):
        aug = ts.resolve(slug, settings)["augmentation"]
        assert not aug.get("verticalFlip") and not aug.get("rot90")
    assert not ts.resolve("pneumonia", settings)["augmentation"].get("horizontalFlip")
    # Flips are fine for dermoscopy and histology.
    assert ts.resolve("skin-cancer", settings)["augmentation"]["verticalFlip"] == 0.5
    assert ts.resolve("lung-cancer", settings)["augmentation"]["rot90"] is True
    # A file that tries anyway is refused, whatever its own "forbidden" list says.
    bad = copy.deepcopy(settings)
    bad["modalities"]["chest-xray"]["augmentation"]["verticalFlip"] = 0.5
    bad["modalities"]["chest-xray"]["forbidden"] = []
    with pytest.raises(ts.SettingsError, match="forbidden"):
        ts.resolve("pneumonia", bad)
    bad = copy.deepcopy(settings)
    bad["slugs"]["bone-fracture"]["overrides"] = {"augmentation": {"rot90": True}}
    with pytest.raises(ts.SettingsError, match="forbidden"):
        ts.resolve("bone-fracture", bad)


def test_unknown_augmentation_and_holdout_validation_are_refused(settings):
    bad = copy.deepcopy(settings)
    bad["common"]["augmentation"]["mixup"] = 0.2
    with pytest.raises(ts.SettingsError, match="unknown augmentation"):
        ts.resolve("glaucoma", bad)
    bad = copy.deepcopy(settings)
    bad["common"]["validation"]["from"] = "holdout rows"
    with pytest.raises(ts.SettingsError, match="train rows"):
        ts.resolve("glaucoma", bad)


def test_the_canonical_hash_ignores_key_order_and_sees_any_change(settings):
    a = ts.resolve("breast-cancer", settings)
    b = json.loads(json.dumps(a, sort_keys=True))
    assert ts.canonical_sha256(a) == ts.canonical_sha256(b)
    b["batchSize"] = 16
    assert ts.canonical_sha256(a) != ts.canonical_sha256(b)


def test_a_2000_image_slug_fits_the_cpu_budget(settings):
    e = ts.estimate("breast-cancer", settings, train_rows=2000)
    assert e["worstCaseMinutes"] < 120
    # The recorded estimates are what the formula gives now.
    for slug, recorded in settings["timing"]["estimates"].items():
        if slug.startswith("reference"):
            continue
        fresh = ts.estimate(slug, settings, train_rows=recorded["trainRows"])
        assert fresh["worstCaseMinutes"] == recorded["worstCaseMinutes"], slug


def test_the_weights_are_pinned(settings):
    w = settings["common"]["weights"]
    assert w["file"] == "resnet18-f37072fd.pth" and w["sha256"].startswith("f37072fd")


def test_gate_minimum_applies_the_per_class_floor(settings):
    m = ts.gate_minimum("breast-cancer", settings)
    assert m["minImages"] == 300 and m["minPositive"] >= settings["gate"]["perClassFloor"]


def test_one_finished_run_per_slug(tmp_path):
    ledger = tmp_path / "runs.jsonl"
    assert ts.start_decision("glaucoma", resume=False, rerun_reason=None, path=ledger)[0] == "start"
    ts.append_ledger({"event": "started", "slug": "glaucoma", "runId": "r1"}, ledger)
    # Started, not finished: resume it, or say why another run is needed.
    assert ts.start_decision("glaucoma", resume=False, rerun_reason=None, path=ledger)[0] == "refuse"
    assert ts.start_decision("glaucoma", resume=True, rerun_reason=None, path=ledger)[:3:2] == ("resume", "r1")
    ts.append_ledger({"event": "finished", "slug": "glaucoma", "runId": "r1"}, ledger)
    action, why, _ = ts.start_decision("glaucoma", resume=False, rerun_reason=None, path=ledger)
    assert action == "refuse" and "One training run per slug" in why
    assert ts.start_decision("glaucoma", resume=True, rerun_reason=None, path=ledger)[0] == "refuse"
    assert ts.start_decision("glaucoma", resume=False, rerun_reason="the run crashed the laptop", path=ledger)[0] == "start"
    # Other slugs are independent; a failed run needs no reason (it produced no model).
    ts.append_ledger({"event": "started", "slug": "cataract", "runId": "c1"}, ledger)
    ts.append_ledger({"event": "failed", "slug": "cataract", "runId": "c1"}, ledger)
    assert ts.start_decision("cataract", resume=False, rerun_reason=None, path=ledger)[0] == "start"
    assert set(ts.runs_of("glaucoma", ledger)) == {"r1"}


def test_youden_threshold_takes_the_lowest_of_tied_maxima():
    t, j = youden_threshold([0, 0, 1, 1], [0.1, 0.4, 0.35, 0.8])
    assert (t, j) == (0.35, 0.5)
    t, j = youden_threshold([0, 0, 0, 1, 1, 1], [0.1, 0.2, 0.3, 0.7, 0.8, 0.9])
    assert (t, j) == (0.7, 1.0)
    with pytest.raises(ValueError):
        youden_threshold([1, 1], [0.2, 0.9])


def test_the_folder_layout_keeps_its_old_command_line(monkeypatch, capsys):
    import train_imaging_transfer as trainer

    seen: dict = {}

    def fake_train_one(slug, **kw):
        seen.clear()
        seen.update(slug=slug, **kw)
        return {"slug": slug}

    monkeypatch.setattr(trainer, "train_one", fake_train_one)
    trainer.main(["--slug", "skin-cancer", "--layout", "folders"])
    assert seen == {
        "slug": "skin-cancer",
        "backbone": "mobilenet_v3_small",
        "epochs": 8,
        "batch_size": 16,
        "lr": 3e-4,
        "image_size": 224,
        "val_frac": 0.2,
        "patience": 3,
        "export_onnx": False,
        "pretrained": True,
        "seed": 42,
        "resume": False,
        "layout": "folders",
    }
    trainer.main(["--slug", "skin-cancer", "--layout", "folders", "--epochs", "3", "--backbone", "resnet18", "--no-pretrained"])
    assert seen["epochs"] == 3 and seen["backbone"] == "resnet18" and seen["pretrained"] is False


def test_task_wording_names_every_trained_slug():
    wording = ts.load_task_wording()
    for slug in SLUGS_TRAINED:
        assert wording[slug]["name"] and wording[slug]["positiveLabel"] and wording[slug]["negativeLabel"]
        # The frontend reads the input from the trailing parentheses (splitDiseaseName), so a name ends with
        # them, except where the user's exact wording itself ends in another parenthetical and the name drops
        # it on purpose (lung-cancer, the user's decision of 2026-10-08): then titleNote must say where it went.
        name = wording[slug]["name"].rstrip()
        if name.endswith(")") and " (" in name:
            continue
        assert wording[slug].get("titleNote"), f"{slug}: a name without a trailing parenthetical needs a titleNote"
        assert "(" not in name, f"{slug}: a parenthetical that is not at the end would not be the input label"
    assert "(one hospital)" not in wording["lung-cancer"]["name"] and "one hospital" in wording["lung-cancer"]["splitNote"].lower()
    assert "covid-19" not in wording
    assert "lesion" in wording["skin-cancer"]["splitNote"]

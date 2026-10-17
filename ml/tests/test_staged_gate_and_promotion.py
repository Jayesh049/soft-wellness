"""check_staged_gate, promote_staged_model and write_model_card on a synthetic world.

A tiny TorchScript model (the mean brightness as a logit) stands in for a trained
ResNet18, so the gate's re-score and the evaluation run in a second (skipped without
torch, as in CI). The slug is a real one, breast-cancer, because the summary builder
lists only real slugs; every path, the config, the settings, the ledger, the data root
and the tracked folders are temporary.
"""
from __future__ import annotations

import copy
import hashlib
import io
import json
import shutil
from datetime import datetime, timezone

import numpy as np
import pytest

torch = pytest.importorskip("torch")

import build_metrics_summary as summary  # noqa: E402
import check_duplicate_leakage as dup  # noqa: E402
import check_shortcut_leakage as shortcut  # noqa: E402
import check_staged_gate as gate_mod  # noqa: E402
import eval_imaging  # noqa: E402
import fetch_remote  # noqa: E402
import imaging_common as ic  # noqa: E402
import promote_staged_model as promo  # noqa: E402
import split_grouped as sg  # noqa: E402
import train_imaging_transfer as trainer  # noqa: E402
import training_settings as ts  # noqa: E402
import write_model_card as cards  # noqa: E402
from imaging_metrics import file_sha256, meta_sha256, read_predictions  # noqa: E402
from imaging_process import ManifestWriter, ProcessingSpec  # noqa: E402
from PIL import Image  # noqa: E402

SLUG = "breast-cancer"
RUN = "breast-cancer-run1-test"
DATASET = {
    "schemaVersion": 1,
    "slug": SLUG,
    "status": "ingested",
    "task": "bright vs dark synthetic test squares",
    "taskNote": "Synthetic images made by the test.",
    "modality": "synthetic greyscale squares",
    "sources": [
        {
            "id": "unit",
            "name": "Unit-test squares",
            "role": "train-and-holdout",
            "landingUrl": "local",
            "licence": "test licence",
            "licenceUrl": "local",
            "citation": "none",
            "citationVerified": True,
            "neverShow": False,
            "files": [{"name": "none"}],
        }
    ],
    "labels": {"source": "made by the test", "positive": {"values": ["bright"], "meaning": "bright"}, "negative": {"values": ["dark"], "meaning": "dark"}},
    "group": {"key": "g", "level": "case"},
    "processing": {"channels": "L", "format": "PNG"},
    "split": {"holdoutFraction": 0.2, "seed": 20261007},
    "neverShow": False,
}
WORDING = {"slugs": {SLUG: {"name": "Bright vs dark test squares", "positiveLabel": "bright", "negativeLabel": "dark"}}}


class TinyModel(torch.nn.Module):
    def forward(self, x: torch.Tensor) -> torch.Tensor:
        return (x[:, 0].mean(dim=(1, 2)) * 4.0).reshape(-1, 1)


def _png(arr: np.ndarray) -> bytes:
    buf = io.BytesIO()
    Image.fromarray(arr).save(buf, format="PNG")
    return buf.getvalue()


def _sha(path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


class World:
    pass


def _datasets_dir(path):
    path.mkdir(parents=True, exist_ok=True)
    (path / f"{SLUG}.json").write_text(json.dumps(DATASET), encoding="utf-8")
    (path / "task-wording.json").write_text(json.dumps(WORDING), encoding="utf-8")
    return path


@pytest.fixture(scope="module")
def base_data(tmp_path_factory):
    """The processed images, split.csv and both checks, made once; each test gets a copy."""
    base = tmp_path_factory.mktemp("phase4c-base")
    root = base / "swdata"
    with pytest.MonkeyPatch.context() as mp:
        # As the plenty_of_disk fixture does: the disk guard must not depend on this machine's free space.
        mp.setattr(fetch_remote, "free_bytes", lambda path=None: 10**12)
        mp.setenv("IMAGING_DATA_ROOT", str(root))
        mp.setattr(ic, "DATASETS_DIR", _datasets_dir(base / "datasets"))
        config = base / "config.json"
        config.write_text(json.dumps({"diseases": [{"slug": SLUG}]}), encoding="utf-8")
        mp.setattr(ic, "CONFIG_PATH", config)
        mp.setattr(dup, "TRACKED_TEST_ROOT", base / "tracked")
        # 60 cases of 2 images; bright cases are positive. The hold-out gets 12 cases (24 images).
        with ManifestWriter(SLUG, ProcessingSpec(channels="L"), source="unit") as mw:
            for g in range(60):
                label = g % 2
                for i in range(2):
                    rng = np.random.default_rng(1000 * g + i)
                    arr = rng.integers(120 if label else 0, 256 if label else 136, size=(36, 48), dtype=np.uint8)
                    mw.add_file(f"c{g:03d}/{i}.png", _png(arr), source_member=f"c{g}/{i}", group=f"case-{g:03d}", label=label)
        sg.split_slug(SLUG)
        assert dup.main(["--layout", "split", "--slug", SLUG]) == 0
        assert shortcut.main(["--layout", "split", "--slug", SLUG, "--json"]) == 0
        assert json.loads((ic.checks_dir(SLUG) / "duplicates.json").read_text())["verdict"] == "ok"
    return root


@pytest.fixture
def world(base_data, data_root, tmp_path, monkeypatch):
    w = World()
    w.root, w.data_root = tmp_path, data_root
    shutil.copytree(base_data, data_root)
    w.datasets = _datasets_dir(tmp_path / "datasets")
    monkeypatch.setattr(ic, "DATASETS_DIR", w.datasets)
    w.config = tmp_path / "imaging_disease_config.json"
    w.config.write_text(
        json.dumps(
            {
                "diseases": [
                    {
                        "slug": SLUG,
                        "positiveLabel": "mass_suspicious",
                        "withdrawn": {"reason": "The old model was withdrawn.", "since": "2026-10-07"},
                        "legacyTrainingManifest": {"sha256": "a" * 64, "images": 1, "pinnedOn": "2026-10-07"},
                        "sources": [{"dataset": "old/dataset"}],
                    }
                ]
            }
        ),
        encoding="utf-8",
    )
    monkeypatch.setattr(ic, "CONFIG_PATH", w.config)
    checks = ic.checks_dir(SLUG)

    settings = ts.load()
    settings["fixedAt"] = "2026-01-01T00:00:00+00:00"
    settings["gate"]["perClassFloor"] = 5
    settings["gate"]["slugs"][SLUG] = {"minImages": 20, "minGroups": 10, "minPositiveGroups": 5, "minPositive": 0, "minNegative": 0, "source": "test"}
    w.settings = tmp_path / "training-settings.json"
    w.settings.write_text(json.dumps(settings), encoding="utf-8")
    w.ledger = tmp_path / "training-runs.jsonl"

    w.staging = tmp_path / "staging"
    staged = w.staging / SLUG
    staged.mkdir(parents=True)
    torch.jit.script(TinyModel()).save(str(staged / "model.torchscript"))
    resolved = ts.resolve(SLUG, path=w.settings)
    train_shortcut = json.loads((checks / "shortcut.json").read_text())["train"]
    started = datetime.now(timezone.utc).isoformat(timespec="seconds")
    meta = {
        "slug": SLUG,
        "backbone": "tiny",
        "imageSize": 16,
        "mean": [0.5, 0.5, 0.5],
        "std": [0.25, 0.25, 0.25],
        "threshold": 0.5,
        "thresholdRule": "test threshold",
        "positiveLabel": "bright",
        "negativeLabel": "dark",
        "task": DATASET["task"],
        "validation": {"auc": 1.0, "atThreshold": {"auroc": 1.0, "sensitivity": 1.0, "specificity": 1.0, "youdenJ": 1.0}, "samples": {"val": 20, "valClusters": 10}},
        "sourceFingerprintRisk": train_shortcut["status"],
        "metadataOnlyAccuracy": train_shortcut.get("metadataOnlyAccuracy"),
        "trainingSettings": resolved,
        "trainingSettingsSha256": ts.canonical_sha256(resolved),
        "trainingSettingsFile": {"path": "training-settings.json", "sha256": ts.file_sha256(w.settings), "fixedAt": settings["fixedAt"]},
        "run": {"id": RUN, "startedAt": started, "durationSeconds": 1},
        "epochsRun": 2,
        "stoppedEarly": False,
        "trainingManifestSha256": trainer.split_training_manifest(trainer.split_training_set(SLUG)),
        "dataLayout": "split",
        "split": {"file": f"imaging/{SLUG}/split.csv", "sha256": _sha(ic.split_csv_path(SLUG))},
        "versions": {"torch": torch.__version__},
    }
    (staged / "torch-meta.json").write_text(json.dumps(meta, indent=2) + "\n", encoding="utf-8")
    ts.append_ledger({"event": "started", "slug": SLUG, "runId": RUN, "at": started}, w.ledger)
    ts.append_ledger(
        {
            "event": "finished",
            "slug": SLUG,
            "runId": RUN,
            "at": started,
            "artifactSha256": file_sha256(staged / "model.torchscript"),
            "metaSha256": meta_sha256(staged / "torch-meta.json"),
        },
        w.ledger,
    )

    monkeypatch.setattr(eval_imaging, "STAGING_ROOT", w.staging)
    assert eval_imaging.main(["--staged", "--slug", SLUG]) == 0
    w.metrics_path = staged / "eval" / "metrics.json"
    w.metrics = json.loads(w.metrics_path.read_text(encoding="utf-8"))

    w.art, w.test = tmp_path / "artifacts", tmp_path / "imaging-test"
    w.gitattributes = tmp_path / ".gitattributes"
    w.gitattributes.write_text(
        "ml/artifacts/imaging/*/model.torchscript filter=lfs diff=lfs merge=lfs -text\n"
        f"ml/artifacts/imaging/{SLUG}/model.torchscript !filter !diff !merge\n",
        encoding="utf-8",
    )
    w.paths = promo.PromotionPaths(
        staging_root=w.staging,
        art_root=w.art,
        test_root=w.test,
        config=w.config,
        gitattributes=w.gitattributes,
        cards_dir=tmp_path / "cards",
        datasets_dir=w.datasets,
        settings=w.settings,
        ledger=w.ledger,
        data_root=data_root,
    )

    def run_gate(dataset_config=None):
        return gate_mod.run_gate(SLUG, staging_root=w.staging, settings_path=w.settings, ledger_path=w.ledger, dataset_config=dataset_config or DATASET)

    w.run_gate = run_gate
    w.meta = meta
    # A bound baselines.json whose strongest baseline the tiny model clears (rule 1). The real
    # compute_baselines.py on these bright and dark squares is tested below: brightness alone
    # separates them, so the tiny model (a brightness score) cannot clear it.
    _write_baselines(w, strongest=0.6)
    return w


def _write_baselines(w, strongest: float, **data_overrides) -> dict:
    """checks/baselines.json bound to the world's split, manifest, hold-out and training images."""
    data = {
        "splitSha256": _sha(ic.split_csv_path(SLUG)),
        "manifestSha256": _sha(ic.manifest_csv_path(SLUG)),
        "holdoutManifestSha256": w.metrics["testManifestSha256"],
        "trainManifestSha256": w.meta["trainingManifestSha256"],
        "holdout": {"majorityRate": 0.5},
        **data_overrides,
    }
    entries = [
        {
            "id": set_id,
            "name": set_id,
            "status": "computed",
            "learner": "logistic regression",
            "holdout": {"auroc": strongest if set_id == "sharpness" else 0.5, "aurocCi95": [0.4, 0.6], "accuracy": 0.5},
            "countsTowardStrongest": True,
        }
        for set_id in summary.REQUIRED_BASELINE_SETS
    ]
    doc = {
        "schemaVersion": 1,
        "slug": SLUG,
        "data": data,
        "baselines": entries,
        "strongest": {"id": "sharpness", "name": "sharpness", "holdoutAuroc": strongest},
        "caveats": [],
    }
    (ic.checks_dir(SLUG) / summary.BASELINES_FILE).write_text(json.dumps(doc), encoding="utf-8")
    return doc


def _failing(result: dict) -> set[str]:
    return {c["name"] for c in result["checks"] if c["level"] == "gate" and not c["passed"]}


def test_the_staged_evaluation_never_touches_the_tracked_folders(world):
    m = world.metrics
    assert m["dataLayout"] == "split" and m["note"] == "held-out" and m["samples"] == 24
    assert m["artifactSha256"] == file_sha256(world.staging / SLUG / "model.torchscript")
    rows = read_predictions(world.metrics_path.with_name("predictions.csv"))
    assert all(r[0].startswith(f"imaging/{SLUG}/images/") for r in rows)
    cb = m["clusterBootstrap"]
    assert cb["clusters"] == 12 and cb["aurocCi95"] is not None and cb["resamplesUsed"]["accuracy"] == cb["resamples"]
    assert not any(ic.TRACKED_TEST_ROOT.iterdir())


def test_the_gate_passes_an_honest_staged_model(world):
    result = world.run_gate()
    assert result["passed"], _failing(result)
    names = {c["name"] for c in result["checks"]}
    assert {"slug", "staged files", "split", "settings", "one run", "hold-out", "hash binding", "recompute", "hold-out files", "re-score", "hold-out size", "duplicates", "shortcut", "better than chance"} <= names
    assert json.loads((world.staging / SLUG / "gate.json").read_text())["passed"] is True
    assert result["facts"]["holdout"]["images"] == 24 and result["facts"]["runs"]["runId"] == RUN


def _edit_json(path, change):
    data = json.loads(path.read_text(encoding="utf-8"))
    change(data)
    path.write_text(json.dumps(data), encoding="utf-8")


def _swap_model(w):
    """Another model under the staged name, with metrics.json re-bound to its hash by hand: only the re-score sees it."""
    path = w.staging / SLUG / "model.torchscript"
    torch.jit.script(torch.nn.Sequential(TinyModel(), torch.nn.Tanh())).save(str(path))
    _edit_json(w.metrics_path, lambda d: d.__setitem__("artifactSha256", file_sha256(path)))


class Constant(torch.nn.Module):
    def forward(self, x: torch.Tensor) -> torch.Tensor:
        return torch.zeros(x.shape[0], 1)


def _chance_model(w):
    """A model that says the same for every image, evaluated honestly: everything binds, but it is chance."""
    torch.jit.script(Constant()).save(str(w.staging / SLUG / "model.torchscript"))
    assert eval_imaging.main(["--staged", "--slug", SLUG]) == 0


BREAKS = {
    "better than chance": _chance_model,
    "settings": lambda w: _edit_json(w.settings, lambda d: d["common"].__setitem__("batchSize", 64)),
    "one run": lambda w: ts.append_ledger({"event": "finished", "slug": SLUG, "runId": "breast-cancer-run2-test"}, w.ledger),
    "recompute": lambda w: _edit_json(w.metrics_path, lambda d: d.__setitem__("accuracy", 0.5)),
    "hold-out files": lambda w: ic.split_labelled(SLUG, "holdout")[0][0].write_bytes(_png(np.full((36, 48), 200, dtype=np.uint8))),
    "duplicates": lambda w: _edit_json(ic.checks_dir(SLUG) / "duplicates.json", lambda d: d.__setitem__("verdict", "leaking")),
    "shortcut": lambda w: _edit_json(ic.checks_dir(SLUG) / "shortcut.json", lambda d: d["train"].__setitem__("status", "suspect")),
    "hold-out size": lambda w: _edit_json(w.settings, lambda d: d["gate"]["slugs"][SLUG].__setitem__("minImages", 10_000)),
    "split": lambda w: ic.split_csv_path(SLUG).write_bytes(ic.split_csv_path(SLUG).read_bytes() + b"\n"),
    "re-score": _swap_model,
    "staged files": lambda w: (w.staging / SLUG / "eval" / "predictions.csv").unlink(),
    "non-disease baselines": lambda w: _write_baselines(w, strongest=1.0),
}


@pytest.mark.parametrize("condition", sorted(BREAKS))
def test_the_gate_fails_on_each_broken_condition(world, condition):
    BREAKS[condition](world)
    result = world.run_gate()
    assert not result["passed"]
    assert condition in _failing(result), _failing(result)


def test_covid_19_never_passes(world):
    result = gate_mod.run_gate("covid-19", staging_root=world.staging, settings_path=world.settings, ledger_path=world.ledger)
    assert not result["passed"] and _failing(result) == {"slug"}


def test_promotion_refuses_when_the_gate_fails_and_changes_nothing(world):
    BREAKS["one run"](world)
    config_before = world.config.read_bytes()
    assert promo.promote(SLUG, world.paths, dataset_config=DATASET, log=lambda *a: None) == 1
    assert not world.art.exists() and not world.test.exists()
    assert world.config.read_bytes() == config_before
    assert "!filter" in world.gitattributes.read_text()


def _place_tracked_baselines(w):
    """Kept for the tests that call it. promote_staged_model.py now copies checks/baselines.json next to
    metrics.json itself (4c-promote, 2026-10-08), so placing it first is harmless: the promotion overwrites it."""
    (w.test / SLUG).mkdir(parents=True, exist_ok=True)
    shutil.copyfile(ic.checks_dir(SLUG) / summary.BASELINES_FILE, w.test / SLUG / summary.BASELINES_FILE)


def test_promotion_serves_the_model_and_ci_needs_no_image(world):
    # promote_staged_model.py copies checks/baselines.json next to metrics.json itself
    # (build_metrics_summary.py refuses a promoted rebuilt slug without it).
    (world.test / SLUG / summary.BASELINES_FILE).unlink(missing_ok=True)
    assert promo.promote(SLUG, world.paths, dataset_config=DATASET, log=lambda *a: None) == 0
    staged = world.staging / SLUG
    model_sha = file_sha256(staged / "model.torchscript")
    assert file_sha256(world.art / SLUG / "model.torchscript") == model_sha
    assert meta_sha256(world.art / SLUG / "torch-meta.json") == meta_sha256(staged / "torch-meta.json")
    for name in ("metrics.json", "predictions.csv"):
        assert (world.test / SLUG / name).read_bytes() == (staged / "eval" / name).read_bytes()
    for name in ("duplicates.json", summary.BASELINES_FILE):
        assert (world.test / SLUG / name).read_bytes() == (ic.checks_dir(SLUG) / name).read_bytes(), name

    entry = json.loads(world.config.read_text())["diseases"][0]
    assert entry["dataLayout"] == "split" and "withdrawn" not in entry and "sources" not in entry
    assert entry["retired"]["previous"]["withdrawn"]["reason"] == "The old model was withdrawn."
    assert entry["rebuilt"]["artifactSha256"] == model_sha and entry["rebuilt"]["name"] == "Bright vs dark test squares"
    assert "!filter" not in world.gitattributes.read_text() and "filter=lfs" in world.gitattributes.read_text()

    row = json.loads(world.paths.summary.read_text())["diseases"][SLUG]
    assert row["servable"] is True and row["artifactSha256"] == model_sha
    assert row["dataset"] == "Unit-test squares"
    assert row["task"]["name"] == "Bright vs dark test squares" and row["task"]["splitLevel"] == "case"
    assert row["task"]["positiveLabel"] == "bright"

    card = (world.root / "cards" / f"{SLUG}.md").read_text(encoding="utf-8")
    assert card.splitlines()[2].startswith("**Served.**") and "## Hold-out results" in card and "Audit" not in card
    assert str(world.metrics["accuracy"]) in card and "\u2014" not in card

    # CI checks out no image: --check recomputes everything from predictions.csv alone.
    shutil.rmtree(world.data_root)
    args = ["--art-root", str(world.art), "--test-root", str(world.test), "--config", str(world.config)]
    assert summary.main([*args, "--check"]) == 0


def test_promotion_copies_the_staged_holdout_subsets_next_to_the_metrics(world):
    # holdout_subsets.py writes eval/holdout-subsets.json in the staging folder. The served card may cite
    # only a tracked copy (CI has no staging folder), so promotion copies it next to metrics.json
    # (4c-promote, 2026-10-08) whenever it exists; a world without one gets no copy.
    staged = world.staging / SLUG
    subsets = staged / "eval" / cards.SUBSETS_FILE
    copied = world.test / SLUG / cards.SUBSETS_FILE
    assert not subsets.exists() and not copied.exists()
    subsets.write_text(
        json.dumps({"schema": 1, "slug": SLUG, "binding": {"artifactSha256": "another model"}}) + "\n", encoding="utf-8"
    )
    assert promo.promote(SLUG, world.paths, dataset_config=DATASET, log=lambda *a: None) == 0
    assert copied.read_bytes() == subsets.read_bytes()
    # The file is not bound to this model's evaluation, so the served card prints no subsets section.
    card = (world.root / "cards" / f"{SLUG}.md").read_text(encoding="utf-8")
    assert card.splitlines()[2].startswith("**Served.**") and "### Subsets of the same hold-out" not in card


def test_the_card_of_a_model_that_is_not_served_says_so_first(world):
    world.run_gate()
    card_paths = world.paths.card_paths()
    out = cards.write_card(SLUG, card_paths)
    text = out.read_text(encoding="utf-8")
    lines = text.splitlines()
    assert lines[0] == "# Model card: Bright vs dark test squares (breast-cancer)"
    assert lines[2].startswith("**NOT SERVED.**")
    audit = text.index("## Audit: hold-out results of a model that is NOT served")
    row = f"| Accuracy | {world.metrics['accuracy']} | {cards._v(world.metrics['accuracyCi95'])} |"
    assert row in text[audit:] and "| Accuracy |" not in text[:audit] and "## Hold-out results" not in text
    assert "test licence" in text and "Unit-test squares" in text and "\u2014" not in text
    for name in ("metrics.json", "torch-meta.json", "gate.json", "split-report.json", "duplicates.json", "shortcut.json"):
        assert name in text.split("## Sources")[1], name
    index = cards.write_index(card_paths).read_text(encoding="utf-8")
    assert "trained, NOT served" in index and "| Accuracy" not in index and "accuracy" not in index.lower().split("## how")[0]


# ── the user's rules of 2026-10-08: non-disease baselines (1) and content duplicate checks (2) ──


def _detail(result: dict, name: str) -> str:
    return next(c["detail"] for c in result["checks"] if c["name"] == name)


def test_a_model_above_the_strongest_baseline_passes(world):
    _write_baselines(world, strongest=0.9)
    result = world.run_gate()
    assert result["passed"], _failing(result)
    b = result["facts"]["baselines"]
    assert b["strongest"]["holdoutAuroc"] == 0.9 and b["modelLowerBound"] > 0.9 and b["margin"] > 0
    assert "is above the strongest non-disease baseline" in _detail(result, "non-disease baselines")


def test_a_model_whose_lower_bound_does_not_exceed_a_baseline_fails(world):
    # The tiny model's interval is [1.0, 1.0], so no baseline can sit strictly above its lower bound here;
    # a baseline equal to it must fail too (the bound has to be ABOVE). Strictly below: test_baseline_rule.py.
    lower = min(world.metrics["aurocCi95"][0], world.metrics["clusterBootstrap"]["aurocCi95"][0])
    _write_baselines(world, strongest=lower)
    result = world.run_gate()
    assert _failing(result) == {"non-disease baselines"}
    assert "is NOT above" in _detail(result, "non-disease baselines")


def test_the_real_baselines_of_a_brightness_world_stop_a_brightness_model(world):
    """compute_baselines.py on the bright and dark squares: brightness alone separates them, so the tiny
    model (a brightness score) does not clear the strongest baseline and the gate fails on that rule only."""
    import compute_baselines

    result = compute_baselines.compute(SLUG, log=lambda *a: None)
    compute_baselines.write(SLUG, result)
    assert {b["id"] for b in result["baselines"]} >= set(summary.REQUIRED_BASELINE_SETS)
    assert result["strongest"]["holdoutAuroc"] >= 0.99
    assert result["data"]["holdoutManifestSha256"] == world.metrics["testManifestSha256"]
    assert result["data"]["trainManifestSha256"] == world.meta["trainingManifestSha256"]
    gate = world.run_gate()
    assert _failing(gate) == {"non-disease baselines"}


@pytest.mark.parametrize(
    "change",
    ["missing file", "another hold-out", "another split", "a standard set left out", "strongest disagrees with the entries"],
)
def test_baselines_that_do_not_describe_this_data_fail(world, change):
    path = ic.checks_dir(SLUG) / summary.BASELINES_FILE
    if change == "missing file":
        path.unlink()
    elif change == "another hold-out":
        _write_baselines(world, strongest=0.6, holdoutManifestSha256="0" * 64)
    elif change == "another split":
        _write_baselines(world, strongest=0.6, splitSha256="0" * 64)
    elif change == "a standard set left out":
        _edit_json(path, lambda d: d.__setitem__("baselines", [b for b in d["baselines"] if b["id"] != "metadata"]))
    else:
        _edit_json(path, lambda d: d["baselines"][0]["holdout"].__setitem__("auroc", 0.7))
    result = world.run_gate()
    assert _failing(result) == {"non-disease baselines"}, _detail(result, "non-disease baselines")


def _inconclusive(w):
    _edit_json(ic.checks_dir(SLUG) / "duplicates.json", lambda d: d.update(verdict="inconclusive", note="the hash cannot judge these images"))


def _named(check_file: str = "checks/same-eye.json", **extra) -> dict:
    return {**DATASET, "duplicateContentCheck": {"file": check_file}, **extra}


def _same_eye(**over) -> None:
    doc = {
        "slug": SLUG,
        "verdict": "ok",
        "manifestSha256": _sha(ic.manifest_csv_path(SLUG)),
        "splitSha256": _sha(ic.split_csv_path(SLUG)),
        "unreviewed": [],
        **over,
    }
    (ic.checks_dir(SLUG) / "same-eye.json").write_text(json.dumps(doc), encoding="utf-8")


def test_an_inconclusive_hash_without_a_named_content_check_fails(world):
    _inconclusive(world)
    _same_eye()  # on disk, but the slug config does not name it
    result = world.run_gate()
    assert _failing(result) == {"duplicates"}
    assert "names no content check" in _detail(result, "duplicates")


def test_an_inconclusive_hash_with_a_named_ok_content_check_passes(world):
    _inconclusive(world)
    _same_eye()
    result = world.run_gate(_named())
    assert result["passed"], _failing(result)
    assert result["facts"]["contentCheck"]["file"] == "checks/same-eye.json"
    assert "accepted on the content check" in _detail(result, "duplicates")


@pytest.mark.parametrize("change", ["verdict review-needed", "another split", "another manifest", "pairs still to review", "file missing"])
def test_a_named_content_check_must_be_ok_and_describe_this_data(world, change):
    _inconclusive(world)
    if change == "verdict review-needed":
        _same_eye(verdict="review-needed")
    elif change == "another split":
        _same_eye(splitSha256="0" * 64)
    elif change == "another manifest":
        _same_eye(manifestSha256="0" * 64)
    elif change == "pairs still to review":
        _same_eye(unreviewed=[{"a": "x.png", "b": "y.png", "r": 0.7}])
    result = world.run_gate(_named())
    assert _failing(result) == {"duplicates"}, _detail(result, "duplicates")


def test_a_reviewed_volume_check_counts_only_for_a_patient_split(world):
    _inconclusive(world)
    path = ic.checks_dir(SLUG) / "volume-duplicates.json"
    doc = {
        "slug": SLUG,
        "checkedAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "patients": len({r.group for r in ic.read_split(SLUG)}),
        "duplicateSuspects": [{"a": "case-001", "b": "case-002", "r": 0.93}],
        "reviewed": [{"a": "case-002", "b": "case-001", "verdict": "different patients"}],
        "verdict": "no duplicate volume (1 suspect pair(s) reviewed as different patients)",
    }
    path.write_text(json.dumps(doc), encoding="utf-8")
    patient_split = _named("checks/volume-duplicates.json", group={"key": "g", "level": "patient"})
    assert world.run_gate(patient_split)["passed"]
    assert _failing(world.run_gate(_named("checks/volume-duplicates.json"))) == {"duplicates"}  # grouped by case
    doc["reviewed"] = []
    path.write_text(json.dumps(doc), encoding="utf-8")
    assert _failing(world.run_gate(patient_split)) == {"duplicates"}  # a suspect pair nobody looked at


def test_the_summary_applies_both_rules_to_a_promoted_rebuilt_slug(world):
    _place_tracked_baselines(world)
    assert promo.promote(SLUG, world.paths, dataset_config=DATASET, log=lambda *a: None) == 0
    paths = summary.Paths(art_root=world.art, test_root=world.test, config=world.config, out=world.paths.summary, datasets=world.datasets)

    def row() -> dict:
        built, problems = summary.build(paths)
        assert not problems
        return built["diseases"][SLUG]

    assert row()["servable"] is True and row()["baselineRule"]["passed"] is True
    tracked = world.test / SLUG / summary.BASELINES_FILE
    weak = tracked.read_text(encoding="utf-8")

    # Rule 1: a strongest baseline the model does not clear, then no baselines at all.
    def unbeatable(d):
        next(b for b in d["baselines"] if b["id"] == "sharpness")["holdout"]["auroc"] = 1.0
        d["strongest"]["holdoutAuroc"] = 1.0

    _edit_json(tracked, unbeatable)
    r = row()
    assert r["servable"] is False and r["notServedReason"] == "leakage" and r["baselineRule"]["passed"] is False
    assert not any(ch.isdigit() for ch in r["note"])  # no number in a note of a row that is not served
    tracked.unlink()
    assert row()["notServedReason"] == "not-evaluated"
    tracked.write_text(weak, encoding="utf-8")

    # Rule 2: an inconclusive hash counts only with a named content check, copied next to metrics.json, verdict ok.
    _edit_json(world.test / SLUG / "duplicates.json", lambda d: d.__setitem__("verdict", "inconclusive"))
    assert row()["notServedReason"] == "not-evaluated"
    (world.datasets / f"{SLUG}.json").write_text(json.dumps(_named()), encoding="utf-8")
    assert row()["notServedReason"] == "not-evaluated"  # named, but its copy is not in the tracked folder
    (world.test / SLUG / "same-eye.json").write_text(json.dumps({"slug": SLUG, "verdict": "ok", "unreviewed": []}), encoding="utf-8")
    r = row()
    assert r["servable"] is True and r["duplicates"]["verdict"] == "ok" and r["duplicates"]["hashVerdict"] == "inconclusive"
    assert r["duplicates"]["contentCheck"]["file"] == "same-eye.json"
    (world.test / SLUG / "same-eye.json").write_text(json.dumps({"slug": SLUG, "verdict": "review-needed"}), encoding="utf-8")
    assert row()["notServedReason"] == "not-evaluated"

    # Rule 2 whatever the hash says: the hash ok again, the named check still not ok.
    _edit_json(world.test / SLUG / "duplicates.json", lambda d: d.__setitem__("verdict", "ok"))
    assert row()["notServedReason"] == "not-evaluated"
    (world.test / SLUG / "same-eye.json").write_text(json.dumps({"slug": SLUG, "verdict": "ok", "unreviewed": []}), encoding="utf-8")
    assert row()["servable"] is True and row()["duplicates"]["contentCheck"]["file"] == "same-eye.json"

    # The rules follow the model's own evidence: without the config's rebuilt record the row fails closed.
    _edit_json(world.config, lambda d: d["diseases"][0].pop("rebuilt"))
    assert row()["notServedReason"] == "not-evaluated"


# ── review findings of 2026-10-08 (fix:gate-baselines) ──


def test_the_gate_recomputes_the_cluster_interval(world):
    """The lower of the image and cluster bounds decides rule 1, and CI cannot recompute the cluster one."""
    _edit_json(world.metrics_path, lambda d: d["clusterBootstrap"].__setitem__("aurocCi95", [0.99, 1.0]))
    result = world.run_gate()
    assert "recompute" in _failing(result) and "clusterBootstrap" in _detail(result, "recompute")
    _edit_json(world.metrics_path, lambda d: d.pop("clusterBootstrap"))
    result = world.run_gate()
    assert {"recompute", "non-disease baselines"} <= _failing(result)


def test_a_named_content_check_must_be_ok_even_when_the_hash_is_ok(world):
    _same_eye(verdict="review-needed")
    assert _failing(world.run_gate(_named())) == {"duplicates"}
    _same_eye(splitSha256="0" * 64)
    assert _failing(world.run_gate(_named())) == {"duplicates"}
    _same_eye()
    result = world.run_gate(_named())
    assert result["passed"], _failing(result)
    assert "is ok too: checks/same-eye.json" in _detail(result, "duplicates")


def test_images_a_content_check_cannot_judge_are_reported_in_the_gate_and_the_card(world):
    _inconclusive(world)
    _same_eye(lowStructureImages={"count": 5, "byLabelCode": {"1": 5}, "note": "no vessel is visible on these"})
    result = world.run_gate(_named())
    assert result["passed"], _failing(result)  # the user's rule accepts the check on its verdict
    assert "PARTIAL COVERAGE" in _detail(result, "duplicates") and result["facts"]["contentCheck"]["imagesNotJudged"] == 5
    assert any(c["name"] == "content check coverage" and c["level"] == "info" for c in result["checks"])
    (world.datasets / f"{SLUG}.json").write_text(json.dumps(_named()), encoding="utf-8")
    text = cards.write_card(SLUG, world.paths.card_paths()).read_text(encoding="utf-8")
    assert "Partial coverage: the check itself cannot judge 5 image(s)" in text and chr(0x2014) not in text


@pytest.mark.parametrize("change", ["a manifest set marked not applicable", "a standard set not counted"])
def test_a_standard_set_cannot_leave_the_bar(world, change):
    path = ic.checks_dir(SLUG) / summary.BASELINES_FILE
    if change == "a manifest set marked not applicable":
        # The script's own reason, but false here: manifest.csv has the saved width and height.
        na = {"id": "size-mode", "name": "size-mode", "status": "not-applicable", "reason": summary.NOT_APPLICABLE_REASON}
        _edit_json(path, lambda d: d["baselines"].__setitem__(1, na))
    else:
        _edit_json(path, lambda d: d["baselines"][4].__setitem__("countsTowardStrongest", False))
    result = world.run_gate()
    assert _failing(result) == {"non-disease baselines"}, _detail(result, "non-disease baselines")


def test_a_manifest_set_may_stay_out_of_the_bar_for_features_the_model_never_sees(world):
    """The user's decision of 2026-10-08: metadata (the source file's facts) at 1.0 does not set the bar when
    compute_baselines.py marks it unseen with its reason; the same entry counted, or out for other words, fails."""
    path = ic.checks_dir(SLUG) / summary.BASELINES_FILE
    unseen = {"countsTowardStrongest": False, "visibleToModel": False, "notCountedReason": summary.UNSEEN_REASON_PREFIX + ": sourceWidth, fileFormat (test)"}
    _edit_json(path, lambda d: d["baselines"][0].update(holdout={"auroc": 1.0, "aurocCi95": [1.0, 1.0], "accuracy": 1.0}, **unseen))
    result = world.run_gate()
    assert result["passed"], _detail(result, "non-disease baselines")
    assert result["facts"]["baselines"]["strongest"]["id"] == "sharpness"
    _edit_json(path, lambda d: d["baselines"][0].__setitem__("notCountedReason", "other words"))
    result = world.run_gate()
    assert _failing(result) == {"non-disease baselines"} and "only a set with features the model never sees" in _detail(result, "non-disease baselines")
    _edit_json(path, lambda d: d["baselines"][0].update(countsTowardStrongest=True, notCountedReason=unseen["notCountedReason"]))
    result = world.run_gate()
    assert _failing(result) == {"non-disease baselines"} and "although it holds features the model never sees" in _detail(result, "non-disease baselines")


def test_a_set_the_manifest_has_no_field_for_may_be_not_applicable(world):
    path = ic.checks_dir(SLUG) / summary.BASELINES_FILE
    na = {"id": "slice-position", "name": "slice position", "status": "not-applicable", "reason": summary.NOT_APPLICABLE_REASON}
    _edit_json(path, lambda d: d["baselines"].__setitem__(6, na))
    result = world.run_gate()
    assert result["passed"], _detail(result, "non-disease baselines")


def test_the_card_shows_the_strongest_baseline_the_margin_and_the_verdict(world):
    _write_baselines(world, strongest=0.6)
    world.run_gate()
    text = cards.write_card(SLUG, world.paths.card_paths()).read_text(encoding="utf-8")
    section = text.split("## Non-disease baselines")[1].split("## Gate")[0]
    assert "Strongest non-disease baseline: sharpness, hold-out AUROC 0.6" in section
    assert "Margin (model lower bound minus the strongest baseline)" in section
    assert "the model CLEARS the strongest non-disease baseline" in section
    assert "baselines.json" in text.split("## Sources")[1] and "\u2014" not in text
    _inconclusive(world)
    text = cards.write_card(SLUG, world.paths.card_paths()).read_text(encoding="utf-8")
    assert "names none (duplicateContentCheck)" in text


def test_the_card_lists_the_baselines_the_model_cannot_see_as_known_data_quirks(world):
    """The user's decision of 2026-10-08 on the card: the unseen baselines beside the bar, the strongest of them
    named, and a probe the user decided must count with its reason."""
    path = ic.checks_dir(SLUG) / summary.BASELINES_FILE

    def change(d: dict) -> None:
        d["schemaVersion"] = 3
        d["baselines"][0].update(
            holdout={"auroc": 0.97, "aurocCi95": [0.9, 1.0], "accuracy": 0.9},
            featureVisibility={"width": True, "sourceWidth": False, "fileFormat": False},
            countsTowardStrongest=False,
            visibleToModel=False,
            notCountedReason=summary.UNSEEN_REASON_PREFIX + ": sourceWidth, fileFormat (test)",
        )
        for e in d["baselines"][1:]:
            e.update(featureVisibility={f: True for f in ("greyMean", "greyStd")}, visibleToModel=True)
        d["baselines"][4].update(countedReason="user decision 2026-10-08: a model must clearly beat a crude test (test)")
        d["strongestUnseen"] = {"id": "metadata", "name": "metadata", "holdoutAuroc": 0.97}

    _edit_json(path, change)
    result = world.run_gate()
    assert result["passed"], _detail(result, "non-disease baselines")
    text = cards.write_card(SLUG, world.paths.card_paths()).read_text(encoding="utf-8")
    section = text.split("## Non-disease baselines")[1].split("## Gate")[0]
    assert "| Seen by the model | Counts toward the bar |" in section
    assert "| not fileFormat, sourceWidth | no: " + summary.UNSEEN_REASON_PREFIX in section
    assert "| all features | yes: user decision 2026-10-08: a model must clearly beat a crude test (test) |" in section
    assert "Known data quirks (baselines built from features the model never sees; recorded, not counted toward the bar): metadata 0.97" in section
    assert "Strongest of them: metadata at hold-out AUROC 0.97 (baselines.json strongestUnseen)" in section
    assert "Strongest non-disease baseline: sharpness, hold-out AUROC 0.6" in section and "\u2014" not in text


# \u2500\u2500 the user's decisions of 2026-10-08 applied by promote-lung-cancer (2026-10-13): a reasoned later run counts,
# and a one-off exception to a hold-out minimum \u2500\u2500


class TinyModel2(torch.nn.Module):
    """Another brightness model, so that a second run has other bytes than the first."""

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        return (x[:, 0].mean(dim=(1, 2)) * 5.0).reshape(-1, 1)


RUN2 = "breast-cancer-run2-test"


def _second_run(w, reason: str | None, *, stage_latest: bool = True) -> None:
    """A second training run in the ledger, started with `reason` (or none, as the trainer never allows) and
    finished. Its files are staged and evaluated once (stage_latest), or it is recorded with other hashes while
    run 1's files stay staged."""
    staged = w.staging / SLUG
    at = datetime.now(timezone.utc).isoformat(timespec="seconds")
    ts.append_ledger({"event": "started", "slug": SLUG, "runId": RUN2, "at": at, "rerunReason": reason}, w.ledger)
    if not stage_latest:
        ts.append_ledger({"event": "finished", "slug": SLUG, "runId": RUN2, "at": at, "artifactSha256": "b" * 64, "metaSha256": "c" * 64}, w.ledger)
        return
    torch.jit.script(TinyModel2()).save(str(staged / "model.torchscript"))
    _edit_json(staged / "torch-meta.json", lambda d: d["run"].__setitem__("id", RUN2))
    assert eval_imaging.main(["--staged", "--slug", SLUG]) == 0
    ts.append_ledger(
        {
            "event": "finished",
            "slug": SLUG,
            "runId": RUN2,
            "at": at,
            "artifactSha256": file_sha256(staged / "model.torchscript"),
            "metaSha256": meta_sha256(staged / "torch-meta.json"),
        },
        w.ledger,
    )


def test_a_later_run_with_a_recorded_reason_supersedes_the_first(world):
    """One run per slug, but a retrain the user ordered (started with --rerun-reason, which the trainer records on
    the started line) counts: the latest finished run is the model, and the gate compares the staged files
    against that run's ledger line, not against an empty one (lung-review finding 2, 2026-10-08)."""
    _second_run(world, "split changed: patients merged by user decision (test)")
    result = world.run_gate()
    assert result["passed"], _failing(result)
    detail = _detail(result, "one run")
    assert f"the latest, {RUN2}, supersedes ['{RUN}']" in detail and "split changed" in detail
    assert "the staged files are the ones that run wrote" in detail
    runs = result["facts"]["runs"]
    assert runs["runId"] == RUN2 and runs["latest"] == RUN2 and runs["superseded"] == [RUN]
    assert runs["rerunReasons"] == {RUN2: "split changed: patients merged by user decision (test)"}


def test_a_later_run_without_a_recorded_reason_fails_one_run(world):
    _second_run(world, None)
    result = world.run_gate()
    assert "one run" in _failing(result)
    assert "without a recorded --rerun-reason" in _detail(result, "one run")


def test_the_staged_files_must_be_the_latest_finished_run(world):
    # Run 2 finished with a reason, but run 1's files are still the staged ones: a superseded run never counts.
    _second_run(world, "retrained after a data fix (test)", stage_latest=False)
    result = world.run_gate()
    assert "one run" in _failing(result)
    detail = _detail(result, "one run")
    assert f"torch-meta.json run {RUN} is not the latest finished run {RUN2}" in detail
    assert "the staged files are NOT the ones the latest finished run recorded" in detail


def _short_by(w, by: int) -> None:
    """The fixed minImages raised so that the world's 24-image hold-out falls short by `by`."""
    _edit_json(w.settings, lambda d: d["gate"]["slugs"][SLUG].__setitem__("minImages", 24 + by))


def _merged_training_groups() -> tuple[str, str]:
    """Two training groups of the world's split: one pinned to training, one the merge 'moved' there (2 images)."""
    train = sorted({r.group for r in ic.read_split(SLUG) if r.split == "train"})
    return train[0], train[1]


def _exception_config(pinned: str, other: str, *, fixed: int, actual: int = 24, **over) -> dict:
    """DATASET with a decided merge of `pinned` + `other`, applied by split.mergeGroups, and the user's exception."""
    cfg = copy.deepcopy(DATASET)
    cfg["group"]["groupMerges"] = [{"groups": [pinned, other], "decidedOn": "2026-10-08", "decidedBy": "the user, in chat", "reason": "test"}]
    cfg["split"]["mergeGroups"] = [{"groups": [pinned, other], "reason": "test"}]
    cfg["split"]["fixedTrainGroups"] = [pinned]
    cfg["holdoutMinimumException"] = {
        "key": "minImages",
        "fixedMinimum": fixed,
        "actual": actual,
        "shortfall": fixed - actual,
        "decidedOn": "2026-10-08",
        "decidedBy": "the user, in chat",
        "reason": "the merge moved images to the training side (test)",
        "causedBy": {"merge": [pinned, other], "imagesMovedToTraining": 2},
        **over,
    }
    return cfg


def _report_used_merge(pinned: str, other: str) -> None:
    """split-report.json says the split was made with the merge (as split_grouped.py records its settings)."""
    _edit_json(ic.split_report_path(SLUG), lambda d: d.setdefault("settings", {}).__setitem__("merge_groups", [[pinned, other]]))


def test_the_holdout_minimum_exception_covers_a_shortfall_within_the_images_the_merge_moved(world):
    """The user's decision of 2026-10-08 (lung-cancer, n = 155 against 160): a hold-out short of the fixed minimum by
    at most the images the user's own merge moved to the training side is accepted as a one-off, printed as an
    exception in the condition, stated on an INFO line and recorded in gate.json."""
    pinned, other = _merged_training_groups()
    _short_by(world, 2)  # the merge's unpinned group has 2 images on the training side
    _report_used_merge(pinned, other)
    result = world.run_gate(_exception_config(pinned, other, fixed=26))
    assert result["passed"], _failing(result)
    detail = _detail(result, "hold-out size")
    assert detail.startswith("EXCEPTION: minImages 24 < 26, accepted as a one-off by the user, in chat on 2026-10-08")
    assert "the shortfall of 2 is at most the 2 images the recorded merge of" in detail and "(test)" in detail
    fact = result["facts"]["holdoutMinimumException"]
    assert fact["honoured"] is True and fact["shortfall"] == 2 and fact["imagesMovedToTraining"] == 2 and fact["problems"] == []
    assert any(c["name"] == "hold-out size exception" and c["level"] == "info" for c in result["checks"])
    assert json.loads((world.staging / SLUG / "gate.json").read_text())["facts"]["holdoutMinimumException"]["honoured"] is True


def test_the_holdout_minimum_exception_refuses_a_larger_shortfall(world):
    pinned, other = _merged_training_groups()
    _short_by(world, 3)
    _report_used_merge(pinned, other)
    result = world.run_gate(_exception_config(pinned, other, fixed=27))
    assert _failing(result) == {"hold-out size"}
    detail = _detail(result, "hold-out size")
    assert detail.startswith("minImages 24 < 27; the exception on record")
    assert "the shortfall 3 is more than the 2 images the merge moved to the training side" in detail
    assert result["facts"]["holdoutMinimumException"]["honoured"] is False
    assert not any(c["name"] == "hold-out size exception" for c in result["checks"])


def test_a_short_holdout_without_an_exception_entry_fails(world):
    _short_by(world, 2)
    result = world.run_gate()
    assert _failing(result) == {"hold-out size"}
    assert _detail(result, "hold-out size").startswith("minImages 24 < 26 (")
    assert "holdoutMinimumException" not in result["facts"]


@pytest.mark.parametrize(
    "change",
    ["another split", "other numbers", "a merge the split did not use", "a merge not decided", "a merge on the hold-out side", "no reason"],
)
def test_the_holdout_minimum_exception_must_name_this_split_and_a_recorded_merge(world, change):
    pinned, other = _merged_training_groups()
    _short_by(world, 2)
    _report_used_merge(pinned, other)
    cfg = _exception_config(pinned, other, fixed=26)
    if change == "another split":
        cfg["holdoutMinimumException"]["splitSha256"] = "0" * 64
    elif change == "other numbers":
        cfg["holdoutMinimumException"].update(fixedMinimum=30, actual=28)
    elif change == "a merge the split did not use":
        _edit_json(ic.split_report_path(SLUG), lambda d: d["settings"].__setitem__("merge_groups", []))
    elif change == "a merge not decided":
        cfg["group"]["groupMerges"] = []
    elif change == "a merge on the hold-out side":
        hold = sorted({r.group for r in ic.read_split(SLUG) if r.split == "holdout"})[0]
        for where in (cfg["holdoutMinimumException"]["causedBy"], cfg["group"]["groupMerges"][0], cfg["split"]["mergeGroups"][0]):
            where["merge" if "merge" in where else "groups"] = [pinned, hold]
        _report_used_merge(pinned, hold)
    else:
        cfg["holdoutMinimumException"]["reason"] = ""
    result = world.run_gate(cfg)
    assert _failing(result) == {"hold-out size"}, _detail(result, "hold-out size")
    assert result["facts"]["holdoutMinimumException"]["honoured"] is False

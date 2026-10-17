"""The data root and the split layout, wired into eval, both checks, the trainer and the ingest frame.

The folder layout (data/imaging, data/imaging-test) must keep working exactly as
before for every slug that is not configured "dataLayout": "split", which today is
every slug, so the served skin-cancer model keeps evaluating as it does now.
"""
from __future__ import annotations

import csv
import io
import json
import zipfile
from pathlib import Path

import check_duplicate_leakage as dup
import check_shortcut_leakage as shortcut
import imaging_common as ic
import numpy as np
import pytest
import split_grouped as sg
import train_imaging_transfer as trainer
from build_metrics_summary import SLUGS
from imaging_metrics import folder_manifest, manifest_sha256, read_predictions
from imaging_process import ManifestWriter, ProcessingSpec, read_manifest
from PIL import Image

SLUG = "demo-split"
SPEC = ProcessingSpec(channels="L")


def png(arr: np.ndarray) -> bytes:
    buf = io.BytesIO()
    Image.fromarray(arr).save(buf, format="PNG")
    return buf.getvalue()


def build_split_dataset(slug: str = SLUG, n_groups: int = 24, per_group: int = 2, *, sizes=None) -> None:
    """Noise images, label = group % 2, processed, manifested and split."""
    with ManifestWriter(slug, SPEC, source="unit") as w:
        for g in range(n_groups):
            label = g % 2
            h, wd = (sizes or {0: (48, 64), 1: (48, 64)})[label]
            for i in range(per_group):
                arr = np.random.default_rng(1000 * g + i).integers(0, 256, size=(h, wd), dtype=np.uint8)
                w.add_file(f"g{g:03d}/{i}.png", png(arr), source_member=f"src/g{g}/{i}", group=f"g{g:03d}", label=label)
    # The noise groups are not the real dataset's groups, so a real slug's split.mergeGroups
    # (for example skin-cancer's lesion_id pairs) cannot apply to them.
    sg.split_slug(slug, merge_groups=[])


# ── data root ──────────────────────────────────────────────────────────


def test_data_root_comes_from_the_environment_and_never_from_synced_folders(tmp_path, monkeypatch):
    monkeypatch.setenv("IMAGING_DATA_ROOT", str(tmp_path / "a"))
    assert ic.imaging_data_root() == (tmp_path / "a").resolve()
    with pytest.raises(ic.DataRootError, match="repository"):
        ic.imaging_data_root(ic.REPO / "data" / "x")
    with pytest.raises(ic.DataRootError, match="OneDrive"):
        ic.imaging_data_root(tmp_path / "OneDrive - Org" / "x")
    monkeypatch.setenv("OneDriveCommercial", str(tmp_path / "synced"))
    with pytest.raises(ic.DataRootError, match="OneDrive"):
        ic.imaging_data_root(tmp_path / "synced" / "data")
    monkeypatch.delenv("IMAGING_DATA_ROOT")
    assert ic.imaging_data_root() == ic.DEFAULT_DATA_ROOT.resolve()
    root = ic.ensure_data_root(tmp_path / "b")
    assert (root / "imaging").is_dir() and (root / "_tmp").is_dir()
    with pytest.raises(ic.DataRootError):
        ic.slug_data_dir("../escape", tmp_path / "b")


def test_only_promoted_slugs_are_on_the_split_layout():
    # Phase 4c switches a slug by promote_staged_model.py, which adds "dataLayout": "split"
    # together with the "rebuilt" record of the promoted model; nothing else may set it.
    for d in ic.load_config()["diseases"]:
        if d.get("dataLayout") == "split":
            assert isinstance(d.get("rebuilt"), dict) and d["rebuilt"].get("artifactSha256"), d["slug"]
            assert "withdrawn" not in d, d["slug"]
            assert ic.resolve_layout(d["slug"], "auto") == "split"
        else:
            assert ic.configured_layout(d["slug"]) == "folders"
            assert ic.resolve_layout(d["slug"], "auto") == "folders"
        assert ic.resolve_layout(d["slug"], "split") == "split"
    with pytest.raises(ic.DataRootError):
        ic.resolve_layout("skin-cancer", "sideways")
    assert ic.configured_layout("x", {"diseases": [{"slug": "x", "dataLayout": "split"}]}) == "split"


def test_a_split_csv_does_not_switch_a_served_slug(data_root, tmp_path, make_noise_tree, monkeypatch):
    # A slug configured on the folder layout (as skin-cancer is until it is promoted).
    config = tmp_path / "config.json"
    config.write_text(json.dumps({"diseases": [{"slug": "skin-cancer"}]}), encoding="utf-8")
    monkeypatch.setattr(ic, "CONFIG_PATH", config)
    build_split_dataset("skin-cancer", n_groups=10)
    assert ic.split_csv_path("skin-cancer").exists()
    train, test = tmp_path / "imaging", tmp_path / "imaging-test"
    make_noise_tree(train, "skin-cancer", per_class=10, seed_base=1)
    make_noise_tree(test, "skin-cancer", per_class=10, seed_base=50_000)
    assert dup.main(["--slug", "skin-cancer", "--train-root", str(train), "--test-root", str(test)]) == 0
    report = json.loads((test / "skin-cancer" / "duplicates.json").read_text(encoding="utf-8"))
    assert report["testManifestSha256"] == folder_manifest(test, "skin-cancer")[0]
    assert "layout" not in report  # the folder-layout file is exactly as before
    assert not ic.checks_dir("skin-cancer").exists()
    r = shortcut.main(["--slug", "skin-cancer", "--data-root", str(train), "--json"])
    assert r == 0 and not ic.checks_dir("skin-cancer").exists()


# ── duplicate and shortcut checks on split.csv ─────────────────────────


def test_duplicate_check_on_the_split_layout_writes_to_the_checks_folder(data_root, tmp_path):
    build_split_dataset()
    tracked = tmp_path / "tracked"
    assert dup.main(["--layout", "split", "--slug", SLUG, "--test-root", str(tracked), "--gate"]) == 0
    assert not tracked.exists()
    report = json.loads((ic.checks_dir(SLUG) / "duplicates.json").read_text(encoding="utf-8"))
    assert report["verdict"] == "ok" and report["layout"] == "split"
    assert report["exactCrossSplit"] == 0 and report["phashCrossSplit"] == 0
    assert report["manifestMismatches"] == 0 and report["splitMatchesManifest"] is True
    hold = [(rel, ic_sha(p), y) for p, rel, y in ic.split_labelled(SLUG, "holdout")]
    assert report["testManifestSha256"] == manifest_sha256(hold)
    assert all(rel.startswith(f"imaging/{SLUG}/images/") for rel, _, _ in hold)
    # The trainer records the same training manifest, so the summary can bind the two.
    assert report["trainManifestSha256"] == trainer.split_training_manifest(trainer.split_training_set(SLUG))


def ic_sha(path: Path) -> str:
    from imaging_metrics import file_sha256

    return file_sha256(path)


def test_a_changed_file_makes_the_split_check_inconclusive(data_root):
    build_split_dataset()
    victim = ic.split_labelled(SLUG, "train")[0][0]
    victim.write_bytes(png(np.full((40, 40), 7, dtype=np.uint8) + np.eye(40, dtype=np.uint8) * 90))
    r = dup.check_split(SLUG, 5)
    assert r["manifestMismatches"] == 1 and r["verdict"] == "inconclusive"


def test_a_hand_made_split_with_a_near_copy_across_it_is_leaking(data_root):
    with ManifestWriter(SLUG, SPEC, source="unit") as w:
        for g in range(40):
            arr = np.random.default_rng(g).integers(0, 256, size=(48, 64), dtype=np.uint8)
            w.add_file(f"g{g:02d}.png", png(arr), source_member=str(g), group=f"g{g:02d}", label=g % 2)
        base = np.random.default_rng(999).integers(0, 200, size=(48, 64), dtype=np.uint8)
        w.add_file("near_a.png", png(base), source_member="a", group="pa", label=0)
        w.add_file("near_b.png", png(base + 3), source_member="b", group="pb", label=0)  # other bytes, same picture
    report = sg.split_slug(SLUG)
    assert report["nearDuplicatePairsAcrossGroups"] >= 1
    rows = ic.read_split(SLUG)
    side = {r.path: r.split for r in rows}
    assert side["images/near_a.png"] == side["images/near_b.png"]  # split_grouped keeps them together
    # Now someone edits split.csv by hand to separate them under distinct cluster names.
    path = ic.split_csv_path(SLUG)
    lines = path.read_text(encoding="utf-8").splitlines()
    out = [lines[0]]
    for line in lines[1:]:
        rec = next(csv.reader([line]))
        if rec[0] == "images/near_a.png":
            rec[3], rec[4] = "train", "pa"
        if rec[0] == "images/near_b.png":
            rec[3], rec[4] = "holdout", "pb"
        out.append(",".join(rec))
    path.write_text("\n".join(out) + "\n", encoding="utf-8")
    r = dup.check_split(SLUG, 5)
    assert r["phashCrossSplit"] >= 1 and r["verdict"] == "leaking"


def test_shortcut_check_on_the_split_layout_reports_source_geometry(data_root):
    # Positives come from 64x48 sources and negatives from 80x60: after processing both are
    # 384x288, so the saved geometry hides it, but the manifest's source geometry does not.
    build_split_dataset(n_groups=60, sizes={0: (60, 80), 1: (48, 64)})  # at least 20 images per part
    assert shortcut.main(["--layout", "split", "--slug", SLUG, "--json"]) == 0
    data = json.loads((ic.checks_dir(SLUG) / "shortcut.json").read_text(encoding="utf-8"))
    for part in ("train", "holdout"):
        r = data[part]
        assert r["layout"] == "split" and r["part"] == part
        assert r["geometryOnlyAccuracy"] <= r["majorityClassRate"] + shortcut.SUSPECT_MARGIN
        assert r["sourceGeometryOnlyAccuracy"] == 1.0 and r["sourceGeometrySignal"] is True


# ── trainer ────────────────────────────────────────────────────────────


def test_trainer_reads_only_train_rows_and_validates_on_whole_clusters(data_root):
    build_split_dataset()
    train_set = trainer.split_training_set(SLUG)
    held = {rel for _, rel, _ in ic.split_labelled(SLUG, "holdout")}
    assert train_set and held and not held & {rel for _, rel, _, _ in train_set}
    tr, va = trainer.grouped_val_split(train_set, 0.2, 42)
    cluster_of = {p: c for p, _, _, c in train_set}
    assert not {cluster_of[p] for p, _ in tr} & {cluster_of[p] for p, _ in va}
    assert len(tr) + len(va) == len(train_set) and {y for _, y in va} == {0, 1}
    tr2, va2 = trainer.grouped_val_split(list(reversed(train_set)), 0.2, 42)
    assert (set(tr), set(va)) == (set(tr2), set(va2))  # the same clusters whatever the row order


# ── eval ───────────────────────────────────────────────────────────────


def test_eval_on_the_split_layout_and_its_output_guards(data_root, tmp_path, monkeypatch):
    torch = pytest.importorskip("torch")
    import eval_imaging

    class TinyModel(torch.nn.Module):
        def forward(self, x: torch.Tensor) -> torch.Tensor:
            return x[:, 0].mean(dim=(1, 2)).reshape(-1, 1)

    build_split_dataset()
    staged = tmp_path / "staging"
    (staged / SLUG).mkdir(parents=True)
    torch.jit.script(TinyModel()).save(str(staged / SLUG / "model.torchscript"))
    (staged / SLUG / "torch-meta.json").write_text(json.dumps({"backbone": "tiny", "imageSize": 16, "threshold": 0.5}), encoding="utf-8")
    tracked = tmp_path / "tracked"
    monkeypatch.setattr(eval_imaging, "TRACKED_TEST_ROOT", tracked)
    monkeypatch.setattr(eval_imaging, "ART_ROOT", tmp_path / "served")

    # A staged model on the new hold-out: written under checks/eval, never to the tracked folder.
    assert eval_imaging.main(["--layout", "split", "--slug", SLUG, "--art-root", str(staged)]) == 0
    out = ic.checks_dir(SLUG) / "eval"
    metrics = json.loads((out / "metrics.json").read_text(encoding="utf-8"))
    rows = read_predictions(out / "predictions.csv")
    assert metrics["dataLayout"] == "split" and metrics["note"] == "held-out" and len(rows) == metrics["samples"]
    assert all(r[0].startswith(f"imaging/{SLUG}/images/") for r in rows)
    assert {r[0] for r in rows} == {rel for _, rel, _ in ic.split_labelled(SLUG, "holdout")}
    dup.main(["--layout", "split", "--slug", SLUG])
    assert json.loads((ic.checks_dir(SLUG) / "duplicates.json").read_text())["testManifestSha256"] == metrics["testManifestSha256"]

    # Refused: the tracked folder for an unconfigured slug (even with the served model), or for
    # a model that is not the served one.
    import shutil

    monkeypatch.setattr(eval_imaging, "ART_ROOT", staged)
    other = tmp_path / "other-models"
    shutil.copytree(staged, other)
    assert eval_imaging.main(["--layout", "split", "--slug", SLUG, "--out-root", str(tracked)]) == 1
    assert eval_imaging.main(["--layout", "split", "--slug", SLUG, "--art-root", str(other), "--out-root", str(tracked)]) == 1
    assert not tracked.exists()

    # Once configured "split" (Phase 4c), the served model's numbers go to the tracked folder,
    # but still never another model's.
    monkeypatch.setattr(eval_imaging, "configured_layout", lambda slug: "split")
    assert eval_imaging.main(["--layout", "split", "--slug", SLUG, "--art-root", str(other)]) == 0
    assert not tracked.exists()
    assert eval_imaging.main(["--layout", "split", "--slug", SLUG]) == 0
    assert (tracked / SLUG / "metrics.json").exists()


# ── dataset configs and the ingest frame ───────────────────────────────

REQUIRED = ("schemaVersion", "slug", "status", "decision", "task", "sources", "labels", "group", "processing", "split", "neverShow")
# ml/datasets also holds the Phase 4c files shared by every slug; they are not dataset configs.
NOT_DATASET_CONFIGS = {"training-settings", "task-wording"}


def test_dataset_configs_follow_the_schema():
    files = sorted(p for p in ic.DATASETS_DIR.glob("*.json") if p.stem not in NOT_DATASET_CONFIGS)
    assert sorted(p.stem for p in files) == sorted(SLUGS)
    for path in files:
        cfg = json.loads(path.read_text(encoding="utf-8"))
        assert all(k in cfg for k in REQUIRED), path.name
        assert cfg["slug"] == path.stem and cfg["schemaVersion"] == 1
        ProcessingSpec.from_config(cfg["processing"])
        assert cfg["split"]["seed"] == 20261007 and 0 < cfg["split"]["holdoutFraction"] < 1
        for s in cfg["sources"]:
            assert s["id"] and "licence" in s and "licenceUrl" in s and isinstance(s["neverShow"], bool), path.name
            assert isinstance(s["files"], list) and s["files"], path.name
        assert "\u2014" not in path.read_text(encoding="utf-8")  # no em dashes
    alz = ic.load_dataset_config("alzheimers")
    assert alz["status"] == "waiting-for-access" and alz["neverShow"] is True and alz["sources"][0]["neverShow"] is True
    covid = ic.load_dataset_config("covid-19")
    assert covid["status"] == "no-acceptable-dataset" and covid["sources"] == []
    tb = ic.load_dataset_config("tuberculosis")
    shenzhen = next(s for s in tb["sources"] if s["id"] == "nlm-shenzhen")
    assert shenzhen["neverShow"] is True and "nlm-shenzhen" in tb["split"]["externalSources"]


def test_ingest_refuses_slugs_that_wait_for_a_decision(data_root):
    from imaging_ingest import Ingest, IngestRefused

    for slug in ("alzheimers", "covid-19"):
        with pytest.raises(IngestRefused):
            Ingest(slug)
    assert not (data_root / "imaging" / "alzheimers").exists()


def test_a_resumed_ingest_counts_the_rows_already_kept(data_root):
    from fetch_remote import FetchLog
    from imaging_ingest import Ingest

    cfg = {
        "slug": "_resume",
        "status": "planned",
        "sources": [{"id": "s", "licence": "test", "landingUrl": "local"}],
        "processing": {"channels": "L", "format": "PNG"},
    }
    imgs = [png(np.random.default_rng(i).integers(0, 256, size=(30, 40), dtype=np.uint8)) for i in range(5)]
    with Ingest("_resume", log=FetchLog(None), config=cfg) as job:
        for i in range(3):
            job.add_file(f"{i}.png", imgs[i], source_member=str(i), group=f"g{i}", label=i % 2)
        # no finish(): the run stops here, as after an error; close() keeps the rows
    with pytest.raises(FileExistsError):
        Ingest("_resume", log=FetchLog(None), config=cfg)
    assert not (data_root / "_tmp" / "_resume").exists()  # refused before anything was created
    with Ingest("_resume", log=FetchLog(None), config=cfg, resume=True) as job:
        assert job.has("0.png") and job.kept == {0: 2, 1: 1}
        for i in range(5):
            if not job.has(f"{i}.png"):
                job.add_file(f"{i}.png", imgs[i], source_member=str(i), group=f"g{i}", label=i % 2)
        out = job.finish(verified={"labels": "test labels", "group": "one image per group"})
    source = json.loads(out.read_text(encoding="utf-8"))
    assert source["kept"] == {"positive": 2, "negative": 3, "total": 5} and source["manifestRows"] == 5
    assert any(n.startswith("resumed: 3 manifest rows") for n in source["notes"])


def test_ingest_end_to_end_from_a_remote_zip(data_root, tmp_path, monkeypatch, file_server):
    from fetch_remote import FetchLog
    from imaging_ingest import Ingest

    datasets = tmp_path / "datasets"
    datasets.mkdir()
    (datasets / "demo-ingest.json").write_text(
        json.dumps(
            {
                "slug": "demo-ingest",
                "status": "planned",
                "sources": [{"id": "zipsrc", "licence": "test", "landingUrl": "local"}],
                "processing": {"channels": "L", "format": "PNG"},
                "split": {"holdoutFraction": 0.25},
            }
        ),
        encoding="utf-8",
    )
    monkeypatch.setattr(ic, "DATASETS_DIR", datasets)
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        for i in range(16):
            arr = np.random.default_rng(i).integers(0, 256, size=(40, 50), dtype=np.uint8)
            zf.writestr(f"imgs/{'pos' if i % 2 else 'neg'}_{i:02d}.png", png(arr))
        zf.writestr("imgs/mask_00.png", png(((np.arange(2000).reshape(40, 50) % 7) == 0).astype(np.uint8) * 255))
        zf.writestr("imgs/broken.png", b"not an image")
    file_server.files["d.zip"] = buf.getvalue()

    log = FetchLog(tmp_path / "log.md", "test")
    with Ingest("demo-ingest", log=log) as job:
        rz = job.remote_zip(file_server.url("files", "d.zip"), why="test images")
        for m, data in rz.iter_read():
            name = Path(m.name).name
            job.add_file(name, data, name=m.name, source_member=f"d.zip:{m.name}", group=name[:-4], label=int(name.startswith("pos")))
        with pytest.raises(ValueError):
            job.finish(verified={})
        out = job.finish(verified={"labels": "file name prefix pos/neg", "group": "one image per group (file stem)"})
    source = json.loads(out.read_text(encoding="utf-8"))
    assert source["kept"] == {"positive": 8, "negative": 8, "total": 16}
    assert source["dropped"] == {"segmentation mask (two pixel values or fewer)": 1, "unreadable or flat image": 1}
    assert source["fetched"][0]["how"] == "range reads" and source["fetched"][0]["bytes"] > 0
    assert source["verified"]["labels"] and source["processing"]["format"] == "PNG"
    assert not (data_root / "_tmp" / "demo-ingest").exists()
    assert len(read_manifest(ic.manifest_csv_path("demo-ingest"))) == 16
    assert "| command | GET http://127.0.0.1:" in (tmp_path / "log.md").read_text(encoding="utf-8")
    report = sg.split_slug("demo-ingest")
    assert report["counts"]["holdout"]["images"] == {"0": 2, "1": 2}

#!/usr/bin/env python3
"""
Transfer-learn a pretrained vision backbone per imaging disease slug.

Fine-tunes a torchvision ImageNet backbone (default: mobilenet_v3_small) with
augmentation, class weights, and early stopping on validation AUC. Exports
TorchScript (+ optional ONNX) for ml/serve_imaging.

The served files are never overwritten. The new model.torchscript and
torch-meta.json go to ml/artifacts/imaging-staging/<slug>/ (git-ignored); the
script prints how to promote them into ml/artifacts/imaging/<slug>/, after which
the model must be evaluated on the hold-out and checked for duplicates before the
summary lets it answer.

Per-epoch checkpoints go outside the repository (and outside OneDrive), to
TRAIN_CHECKPOINT_DIR, default %LOCALAPPDATA%/soft-wellness-train (or the system
temp folder). --resume continues from that checkpoint only when the training
images are byte-for-byte the ones it was started on and the settings match.

torch-meta.json records the seeds (python, numpy, torch), every hyperparameter,
library versions and trainingManifestSha256, the SHA-256 of the training-image
manifest (see imaging_metrics.py). validation.auc is the AUROC on a validation
split carved from the training tree, used for early stopping and the threshold;
it is not a held-out score.

CPU-first. On a machine without GPU this is slow; train one slug at a time.

Split layout (--layout split, or a slug configured "dataLayout": "split"; see
imaging_common): the training images are only the "train" rows of
<data root>/imaging/<slug>/split.csv; the hold-out rows are never read. The
validation split is carved from the training rows by cluster (the merged group of
split_grouped.py), stratified by cluster composition, seeded, so no patient or
near-duplicate cluster is in both training and validation. trainingManifestSha256
then covers the train rows, named relative to the data root, which is exactly what
check_duplicate_leakage.py --layout split records as trainManifestSha256.

The split layout trains with the settings fixed in ml/datasets/training-settings.json
(training_settings.resolve: ResNet18, 224 px, the modality's augmentation, early
stopping on validation AUROC, the threshold that maximises Youden's J on the
validation part) and refuses every hyperparameter flag on the command line, so a
setting cannot be tuned after a hold-out number was seen. Each run is recorded in
ml/datasets/training-runs.jsonl; a second run of a slug that already finished one is
refused unless --rerun-reason says why (one training run per slug in Phase 4c).
torch-meta.json then also records the resolved settings and their SHA-256, the
settings file hash, the run id, the dataset id and task wording from
ml/datasets/<slug>.json, the split.csv hash, the ImageNet weights file hash and
the validation metrics at the chosen threshold. Outputs go to
ml/artifacts/imaging-staging/<slug>/ only; promote_staged_model.py is the only way
into ml/artifacts/imaging/.

Usage:
  pip install -r ml/requirements-imaging-torch.txt
  python ml/scripts/train_imaging_transfer.py --slug pneumonia
  python ml/scripts/train_imaging_transfer.py --slug pneumonia --epochs 12 --export-onnx
  python ml/scripts/train_imaging_transfer.py --slug breast-cancer --layout split
  python ml/scripts/train_imaging_transfer.py --slug breast-cancer --layout split --resume
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import platform
import random
import sys
import tempfile
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
from imaging_common import (
    IMAGE_EXTS,
    REPO,
    DataRootError,
    disease_dir,
    load_config,
    load_dataset_config,
    resolve_layout,
    split_clusters,
    split_csv_path,
    split_labelled,
)
from imaging_metrics import auroc, compute_metrics, file_sha256, manifest_sha256, round_probability
from PIL import Image

ART_ROOT = REPO / "ml" / "artifacts" / "imaging"
STAGING_ROOT = REPO / "ml" / "artifacts" / "imaging-staging"
CHECKPOINT_ROOT = Path(
    os.environ.get("TRAIN_CHECKPOINT_DIR")
    or os.path.join(os.environ.get("LOCALAPPDATA") or tempfile.gettempdir(), "soft-wellness-train")
)
LIVE_STATUS_PATH = REPO / ".tools" / "imaging-task-status.json"
IMAGENET_MEAN = (0.485, 0.456, 0.406)
IMAGENET_STD = (0.229, 0.224, 0.225)
MIN_PER_CLASS = 8
# Fixed parts of the recipe, recorded in torch-meta.json with the CLI hyperparameters.
WARMUP_FROZEN_EPOCHS = 2
UNFROZEN_LR_DIVISOR = 5
WEIGHT_DECAY = 1e-4
EARLY_STOP_MIN_DELTA = 1e-4
THRESHOLD_GRID = (0.05, 0.95, 91)
AUGMENTATION = {
    "resize": "square, bilinear",
    "randomHorizontalFlip": 0.5,
    "randomAffine": {"degrees": 8, "translate": [0.04, 0.04], "scale": [0.92, 1.08]},
    "colorJitter": {"brightness": 0.15, "contrast": 0.15},
}


def _list_class(slug: str, label: str) -> list[Path]:
    folder = disease_dir(slug, label)
    if not folder.is_dir():
        return []
    return sorted(p for p in folder.rglob("*") if p.is_file() and p.suffix.lower() in IMAGE_EXTS)


def _update_live_status(slug: str, **fields: object) -> None:
    """Mirror training progress into .tools/imaging-task-status.json, for anyone watching a long run."""
    try:
        data: dict = {}
        if LIVE_STATUS_PATH.exists():
            data = json.loads(LIVE_STATUS_PATH.read_text(encoding="utf-8"))
        data.update(
            {
                "slug": slug,
                "task_completed": False,
                "phase": "training",
                **fields,
            }
        )
        LIVE_STATUS_PATH.parent.mkdir(parents=True, exist_ok=True)
        LIVE_STATUS_PATH.write_text(json.dumps(data, indent=2), encoding="utf-8")
    except Exception:
        pass


def split_training_set(slug: str, root: str | Path | None = None) -> list[tuple[Path, str, int, str]]:
    """(path, path relative to the data root, label, cluster) of the "train" rows of split.csv only."""
    clusters = split_clusters(slug, "train", root)
    return [(p, rel, label, clusters[rel]) for p, rel, label in split_labelled(slug, "train", root)]


def split_training_manifest(train_set: list[tuple[Path, str, int, str]]) -> str:
    """Manifest hash of the split-layout training rows (same format as the hold-out manifest)."""
    return manifest_sha256((rel, file_sha256(p), label) for p, rel, label, _ in train_set)


def grouped_val_split(
    train_set: list[tuple[Path, str, int, str]],
    val_frac: float,
    seed: int,
) -> tuple[list[tuple[Path, int]], list[tuple[Path, int]]]:
    """(train items, validation items), whole clusters on one side.

    Clusters are stratified by composition (negative, positive, mixed); in each
    stratum round(val_frac x clusters) of them (half up, at least one when there are
    two or more) go to validation, chosen by random.Random("<seed>:val:<stratum>").
    Only training rows are ever passed in, so the hold-out never shapes the model,
    its early stopping or its threshold.
    """
    labels_of: dict[str, set[int]] = {}
    for _, _, label, cluster in train_set:
        labels_of.setdefault(cluster, set()).add(label)
    strata: dict[str, list[str]] = {}
    for cluster, labels in labels_of.items():
        name = "mixed" if len(labels) > 1 else ("positive" if 1 in labels else "negative")
        strata.setdefault(name, []).append(cluster)
    val_clusters: set[str] = set()
    for name in sorted(strata):
        clusters = sorted(strata[name])
        n = len(clusters)
        k = max(1, int(val_frac * n + 0.5)) if n >= 2 and val_frac > 0 else 0
        random.Random(f"{seed}:val:{name}").shuffle(clusters)
        val_clusters.update(clusters[:k])
    train_items = [(p, label) for p, _, label, c in train_set if c not in val_clusters]
    val_items = [(p, label) for p, _, label, c in train_set if c in val_clusters]
    return train_items, val_items


def _split(paths: list[Path], val_frac: float, seed: int) -> tuple[list[Path], list[Path]]:
    rng = random.Random(seed)
    ordered = list(paths)
    rng.shuffle(ordered)
    n_val = max(1, int(len(ordered) * val_frac)) if len(ordered) > 4 else max(1, len(ordered) // 5)
    n_val = min(n_val, len(ordered) - 1) if len(ordered) > 1 else 0
    return ordered[n_val:], ordered[:n_val]


class FolderDataset:
    def __init__(self, items: list[tuple[Path, int]], size: int, train: bool):
        self.items = items
        self.size = size
        self.train = train

    def __len__(self) -> int:
        return len(self.items)

    def __getitem__(self, idx: int):
        import torch
        from torchvision import transforms

        path, y = self.items[idx]
        img = Image.open(path).convert("RGB")
        ops = [transforms.Resize((self.size, self.size))]
        if self.train:
            ops.extend(
                [
                    transforms.RandomHorizontalFlip(),
                    transforms.RandomAffine(degrees=8, translate=(0.04, 0.04), scale=(0.92, 1.08)),
                    transforms.ColorJitter(brightness=0.15, contrast=0.15),
                ]
            )
        ops.extend(
            [
                transforms.ToTensor(),
                transforms.Normalize(mean=IMAGENET_MEAN, std=IMAGENET_STD),
            ]
        )
        tensor = transforms.Compose(ops)(img)
        return tensor, torch.tensor(y, dtype=torch.float32)


def _build_model(backbone: str, pretrained: bool):
    import torch.nn as nn
    from torchvision import models

    name = backbone.lower()
    if name == "resnet18":
        weights = models.ResNet18_Weights.IMAGENET1K_V1 if pretrained else None
        model = models.resnet18(weights=weights)
        in_f = model.fc.in_features
        model.fc = nn.Linear(in_f, 1)
        head_name = "fc"
    elif name == "efficientnet_b0":
        weights = models.EfficientNet_B0_Weights.IMAGENET1K_V1 if pretrained else None
        model = models.efficientnet_b0(weights=weights)
        in_f = model.classifier[-1].in_features
        model.classifier[-1] = nn.Linear(in_f, 1)
        head_name = "classifier"
    else:
        weights = models.MobileNet_V3_Small_Weights.IMAGENET1K_V1 if pretrained else None
        model = models.mobilenet_v3_small(weights=weights)
        in_f = model.classifier[-1].in_features
        model.classifier[-1] = nn.Linear(in_f, 1)
        head_name = "classifier"
    return model, head_name


def _freeze_backbone(model, head_name: str, freeze: bool) -> None:
    for name, param in model.named_parameters():
        if freeze and not name.startswith(head_name):
            param.requires_grad = False
        else:
            param.requires_grad = True


def _roc_auc(y_true: np.ndarray, y_score: np.ndarray) -> float:
    """Validation AUROC with tied scores counted one half (imaging_metrics.auroc).

    0.5 when the split lacks a class, which _split prevents for any slug that
    passes MIN_PER_CLASS.
    """
    auc = auroc([int(y) for y in y_true], [float(s) for s in y_score])
    return 0.5 if auc is None else float(auc)


def _best_threshold(y_true: np.ndarray, y_score: np.ndarray) -> float:
    """Pick the score cutoff that maximizes validation accuracy."""
    if len(y_true) == 0:
        return 0.5
    best_t, best_acc = 0.5, -1.0
    for t in np.linspace(*THRESHOLD_GRID):
        acc = float(((y_score >= t) == y_true).mean())
        if acc > best_acc:
            best_acc, best_t = acc, float(t)
    return best_t


def _seed_everything(seed: int) -> None:
    """Seed python, numpy and torch (CPU and, when present, CUDA)."""
    import torch

    random.seed(seed)
    np.random.seed(seed)
    torch.manual_seed(seed)
    if torch.cuda.is_available():
        torch.cuda.manual_seed_all(seed)


def _training_manifest(slug: str, pos: list[Path], neg: list[Path]) -> tuple[str, int]:
    """(SHA-256 of the training-image manifest, image count), same format as the hold-out manifest."""
    base = disease_dir(slug, "positive").parent
    entries = [(p.relative_to(base).as_posix(), file_sha256(p), 1) for p in pos]
    entries += [(p.relative_to(base).as_posix(), file_sha256(p), 0) for p in neg]
    return manifest_sha256(entries), len(entries)


def resume_decision(ckpt: dict, *, slug: str, backbone: str, training_manifest: str, hyper: dict) -> tuple[str, str]:
    """("resume" | "fresh" | "refuse", why) for a checkpoint found with --resume.

    A checkpoint for another slug or backbone is ignored (fresh start). One whose
    training images or settings differ is refused: continuing it would mix two
    training sets or two recipes in one model, and its torch-meta.json would then
    describe neither.
    """
    if ckpt.get("slug") != slug or ckpt.get("backbone") != backbone:
        return "fresh", "checkpoint is for another slug or backbone"
    if ckpt.get("trainingManifestSha256") != training_manifest:
        return "refuse", (
            f"it was trained on images with manifest {str(ckpt.get('trainingManifestSha256'))[:12]}, but the "
            f"training tree now hashes to {training_manifest[:12]}. Delete the checkpoint or restore the images."
        )
    if ckpt.get("hyper") != hyper:
        return "refuse", "it was started with different settings; rerun with the same arguments or delete the checkpoint."
    return "resume", "same images and settings"


def _checkpoint_path(slug: str) -> Path:
    """Per-epoch checkpoint, outside the repository so OneDrive never syncs or locks it."""
    return CHECKPOINT_ROOT / slug / "train-checkpoint.pt"


def _staging_dir(slug: str) -> Path:
    """Where train_one writes model.torchscript, torch-meta.json and model.onnx.

    Never the served folder: a new model reaches ml/artifacts/imaging/<slug> only by
    an explicit promotion, and answers only after it is evaluated on the hold-out.
    train_one names no other output folder (ml/tests/test_train_imaging_transfer.py).
    """
    return STAGING_ROOT / slug


def _promotion_hint(slug: str, staged: Path) -> str:
    """How to promote a staged model by hand; the trainer itself never writes there."""
    served = ART_ROOT / slug
    return (
        "  The served model is unchanged. To promote this one, copy both files, then evaluate it:\n"
        f"    copy {staged.relative_to(REPO)}/model.torchscript and torch-meta.json into {served.relative_to(REPO)}/\n"
        f"    python ml/scripts/eval_imaging.py --test-root data/imaging-test --slug {slug}\n"
        f"    python ml/scripts/check_duplicate_leakage.py --slug {slug}\n"
        "    python ml/scripts/build_metrics_summary.py\n"
        "  Until all three have run, the summary marks the promoted model stale and it does not answer."
    )


def _save_checkpoint(
    path: Path,
    *,
    slug: str,
    backbone: str,
    model,
    epoch: int,
    total_epochs: int,
    best_auc: float,
    best_state: dict | None,
    stale: int,
    history: list[dict],
    hyper: dict,
    training_manifest: str,
) -> None:
    import torch

    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + ".tmp")
    torch.save(
        {
            "slug": slug,
            "backbone": backbone,
            "epoch": epoch,
            "total_epochs": total_epochs,
            "model_state": {k: v.detach().cpu() for k, v in model.state_dict().items()},
            "best_auc": best_auc,
            "best_state": best_state,
            "stale": stale,
            "history": history,
            "hyper": hyper,
            "trainingManifestSha256": training_manifest,
            # Restored on --resume so the remaining epochs draw the same random stream.
            "rng": {
                "python": random.getstate(),
                "numpy": np.random.get_state(),
                "torch": torch.get_rng_state(),
            },
        },
        tmp,
    )
    tmp.replace(path)


def train_one(
    slug: str,
    *,
    backbone: str,
    epochs: int,
    batch_size: int,
    lr: float,
    image_size: int,
    val_frac: float,
    patience: int,
    export_onnx: bool,
    pretrained: bool,
    seed: int,
    resume: bool = False,
    layout: str = "folders",
) -> dict | None:
    if layout == "split":
        # The rebuilt datasets train only with the settings fixed in
        # ml/datasets/training-settings.json; the arguments above are the folder-layout recipe.
        return train_split(slug, resume=resume, export_onnx=export_onnx)

    import torch
    import torchvision
    from torch.utils.data import DataLoader

    cfg = load_config()
    disease = next((d for d in cfg["diseases"] if d["slug"] == slug), None)
    if not disease:
        print(f"Unknown slug: {slug}", file=sys.stderr)
        return None

    pos = _list_class(slug, "positive")
    neg = _list_class(slug, "negative")
    print(f"\n[{slug}] transfer pos={len(pos)} neg={len(neg)} backbone={backbone} layout={layout}")
    if len(pos) < MIN_PER_CLASS or len(neg) < MIN_PER_CLASS:
        print(
            f"  SKIP: need >={MIN_PER_CLASS} images per class. Run: python ml/scripts/download_imaging_datasets.py --slug {slug}",
            file=sys.stderr,
        )
        return None

    training_manifest, n_training_images = _training_manifest(slug, pos, neg)
    print(f"  training manifest {training_manifest[:12]} ({n_training_images} images)", flush=True)

    _seed_everything(seed)
    seeds = {
        "python": seed,
        "numpy": seed,
        "torch": seed,
        "valSplitPositive": seed,
        "valSplitNegative": seed + 1,
        "trainShuffle": seed + 2,
    }
    pos_tr, pos_va = _split(pos, val_frac, seed=seeds["valSplitPositive"])
    neg_tr, neg_va = _split(neg, val_frac, seed=seeds["valSplitNegative"])
    train_items = [(p, 1) for p in pos_tr] + [(p, 0) for p in neg_tr]
    val_items = [(p, 1) for p in pos_va] + [(p, 0) for p in neg_va]
    random.Random(seeds["trainShuffle"]).shuffle(train_items)

    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    n_pos = sum(1 for _, y in train_items if y == 1)
    n_neg = len(train_items) - n_pos
    pos_weight = torch.tensor([n_neg / max(n_pos, 1)], device=device)

    train_loader = DataLoader(
        FolderDataset(train_items, image_size, train=True),
        batch_size=batch_size,
        shuffle=True,
        num_workers=0,
    )
    val_loader = DataLoader(
        FolderDataset(val_items, image_size, train=False),
        batch_size=batch_size,
        shuffle=False,
        num_workers=0,
    )

    model, head_name = _build_model(backbone, pretrained)
    model.to(device)
    criterion = torch.nn.BCEWithLogitsLoss(pos_weight=pos_weight)

    print(
        f"  device={device}  train={len(train_items)}  val={len(val_items)}  "
        f"epochs={epochs}  patience={patience}",
        flush=True,
    )
    ckpt_path = _checkpoint_path(slug)
    # Every setting that shapes the model. Recorded in torch-meta.json, and a resume
    # with different values is refused.
    hyper = {
        "backbone": backbone,
        "pretrained": pretrained,
        "epochs": epochs,
        "batch_size": batch_size,
        "lr": lr,
        "lr_unfrozen": lr / UNFROZEN_LR_DIVISOR,
        "warmup_frozen_epochs": WARMUP_FROZEN_EPOCHS if epochs > WARMUP_FROZEN_EPOCHS else 0,
        "optimizer": "AdamW",
        "weight_decay": WEIGHT_DECAY,
        "loss": "BCEWithLogitsLoss",
        "pos_weight": round(n_neg / max(n_pos, 1), 6),
        "image_size": image_size,
        "val_frac": val_frac,
        "patience": patience,
        "early_stop_metric": "validation AUROC",
        "early_stop_min_delta": EARLY_STOP_MIN_DELTA,
        "threshold_grid": {"start": THRESHOLD_GRID[0], "stop": THRESHOLD_GRID[1], "steps": THRESHOLD_GRID[2]},
        "threshold_rule": "maximise validation accuracy",
        "augmentation": AUGMENTATION,
        "normalisation": {"mean": list(IMAGENET_MEAN), "std": list(IMAGENET_STD)},
        "min_per_class": MIN_PER_CLASS,
        "seed": seed,
    }
    start_epoch = 0
    best_auc = -1.0
    best_state = None
    stale = 0
    history: list[dict] = []

    if resume and ckpt_path.exists():
        ckpt = torch.load(ckpt_path, map_location="cpu", weights_only=False)
        action, message = resume_decision(
            ckpt, slug=slug, backbone=backbone, training_manifest=training_manifest, hyper=hyper
        )
        if action == "fresh":
            print(f"  {message}, starting fresh", flush=True)
        elif action == "refuse":
            print(f"  REFUSED: {ckpt_path}: {message}", file=sys.stderr)
            return None
        else:
            model.load_state_dict(ckpt["model_state"])
            start_epoch = int(ckpt["epoch"])
            best_auc = float(ckpt["best_auc"])
            best_state = ckpt.get("best_state")
            stale = int(ckpt.get("stale", 0))
            history = list(ckpt.get("history", []))
            rng = ckpt.get("rng") or {}
            if rng:
                random.setstate(rng["python"])
                np.random.set_state(rng["numpy"])
                torch.set_rng_state(rng["torch"])
            print(f"  resumed from epoch {start_epoch}/{epochs}  best_val_auc={best_auc:.3f}", flush=True)

    _update_live_status(
        slug,
        epoch=start_epoch,
        total_epochs=epochs,
        val_acc=history[-1]["valAcc"] if history else None,
        val_auc=history[-1]["valAuc"] if history else None,
        best_val_auc=round(best_auc, 4) if best_auc >= 0 else None,
        message=(
            f"resumed at epoch {start_epoch}/{epochs}"
            if start_epoch
            else "starting first epoch (large datasets can take several minutes before epoch 1 prints)"
        ),
    )

    def run_epoch(loader, train: bool, *, epoch_label: str = "") -> tuple[float, np.ndarray, np.ndarray]:
        model.train(train)
        losses: list[float] = []
        ys: list[float] = []
        ps: list[float] = []
        n_batches = len(loader)
        for bi, (xb, yb) in enumerate(loader, start=1):
            xb = xb.to(device)
            yb = yb.to(device)
            if train:
                opt.zero_grad()
            logits = model(xb).flatten()
            loss = criterion(logits, yb)
            if train:
                loss.backward()
                opt.step()
            losses.append(float(loss.item()))
            ys.extend(yb.detach().cpu().numpy().tolist())
            ps.extend(torch.sigmoid(logits).detach().cpu().numpy().tolist())
            if train and n_batches >= 10 and (bi == 1 or bi % max(1, n_batches // 10) == 0 or bi == n_batches):
                pct = bi * 100 // n_batches
                print(f"    {epoch_label} batch {bi}/{n_batches} ({pct}%)", flush=True)
        return float(np.mean(losses) if losses else 0.0), np.array(ys), np.array(ps)

    # Head-only warmup, then unfreeze.
    warm = hyper["warmup_frozen_epochs"]
    phases = [(warm, True), (epochs - warm, False)] if warm else [(epochs, False)]
    epoch_i = 0
    for phase_epochs, freeze in phases:
        _freeze_backbone(model, head_name, freeze)
        opt = torch.optim.AdamW(
            (p for p in model.parameters() if p.requires_grad),
            lr=lr if freeze else hyper["lr_unfrozen"],
            weight_decay=WEIGHT_DECAY,
        )
        for _ in range(phase_epochs):
            epoch_i += 1
            if epoch_i <= start_epoch:
                continue
            ep_label = f"epoch {epoch_i:02d}/{epochs}"
            tr_loss, _, _ = run_epoch(train_loader, True, epoch_label=ep_label)
            va_loss, y_true, y_score = run_epoch(val_loader, False)
            auc = _roc_auc(y_true, y_score)
            acc = float(((y_score >= 0.5) == y_true).mean()) if len(y_true) else 0.0
            history.append(
                {
                    "epoch": epoch_i,
                    "trainLoss": round(tr_loss, 4),
                    "valLoss": round(va_loss, 4),
                    "valAuc": round(auc, 4),
                    "valAcc": round(acc, 4),
                    "frozen": freeze,
                }
            )
            print(
                f"  epoch {epoch_i:02d}/{epochs}  loss={tr_loss:.3f}/{va_loss:.3f}  "
                f"val_auc={auc:.3f}  val_acc={acc*100:.1f}%  frozen={freeze}",
                flush=True,
            )
            if auc > best_auc + EARLY_STOP_MIN_DELTA:
                best_auc = auc
                best_state = {k: v.detach().cpu().clone() for k, v in model.state_dict().items()}
                stale = 0
            else:
                stale += 1
                if stale >= patience:
                    print(f"  early stop at epoch {epoch_i} (best val AUC {best_auc:.3f})", flush=True)
                    break
            _update_live_status(
                slug,
                epoch=epoch_i,
                total_epochs=epochs,
                val_acc=round(acc, 4),
                val_auc=round(auc, 4),
                best_val_auc=round(best_auc, 4),
                message=f"epoch {epoch_i}/{epochs}  val_acc={acc*100:.1f}%",
            )
            _save_checkpoint(
                ckpt_path,
                slug=slug,
                backbone=backbone,
                model=model,
                epoch=epoch_i,
                total_epochs=epochs,
                best_auc=best_auc,
                best_state=best_state,
                stale=stale,
                history=history,
                hyper=hyper,
                training_manifest=training_manifest,
            )
        if stale >= patience:
            break

    if best_state is not None:
        model.load_state_dict(best_state)
    model.eval()

    _, val_y, val_score = run_epoch(val_loader, False)
    threshold = _best_threshold(val_y, val_score)
    val_acc_tuned = float(((val_score >= threshold) == val_y).mean()) if len(val_y) else 0.0
    print(f"  val threshold={threshold:.3f}  tuned_acc={val_acc_tuned*100:.1f}%", flush=True)

    model.to("cpu")

    # Never the served folder (see _staging_dir).
    art = _staging_dir(slug)
    art.mkdir(parents=True, exist_ok=True)

    scripted = torch.jit.script(model)
    ts_path = art / "model.torchscript"
    scripted.save(str(ts_path))

    onnx_path = None
    if export_onnx:
        try:
            dummy = torch.zeros(1, 3, image_size, image_size)
            onnx_path = art / "model.onnx"
            torch.onnx.export(
                model,
                dummy,
                str(onnx_path),
                input_names=["image"],
                output_names=["logits"],
                dynamo=False,
            )
        except Exception as exc:  # noqa: BLE001
            print(f"  ONNX export skipped: {exc}", file=sys.stderr)
            onnx_path = None

    validation = {
        "auc": round(float(best_auc), 4),
        "samples": {"train": len(train_items), "val": len(val_items)},
        "note": (
            "AUROC on a validation split carved from the training tree, used for early stopping and "
            "the threshold; not a held-out score (eval_imaging.py --test-root data/imaging-test measures that)"
        ),
    }
    # Record whether the training classes were separable from image metadata alone.
    # ml/serve_imaging refuses to serve a model flagged "suspect", because its accuracy
    # reflects which source archive an image came from rather than the pathology.
    try:
        from check_shortcut_leakage import check as leakage_check

        leak = leakage_check(slug, REPO / "data" / "imaging", limit=2000)
    except Exception as e:  # noqa: BLE001
        leak = {"status": "unchecked", "error": f"{type(e).__name__}: {e}"}
    if leak.get("status") == "suspect":
        print(
            f"  WARNING: classes are {leak['metadataOnlyAccuracy']*100:.1f}% separable from "
            f"image metadata alone (majority {leak['majorityClassRate']*100:.1f}%). "
            "This model will not be served; retrain on a single-source dataset."
        )

    torch_meta = {
        "slug": slug,
        "backbone": backbone,
        "imageSize": image_size,
        "mean": list(IMAGENET_MEAN),
        "std": list(IMAGENET_STD),
        "threshold": round(threshold, 4),
        "positiveLabel": disease.get("positiveLabel", "positive"),
        "negativeLabel": disease.get("negativeLabel", "negative"),
        "validation": validation,
        "sourceFingerprintRisk": leak.get("status"),
        "metadataOnlyAccuracy": leak.get("metadataOnlyAccuracy"),
        "trainedAt": datetime.now(timezone.utc).isoformat(),
        "history": history,
        "pretrained": pretrained,
        "seeds": seeds,
        "hyperparameters": hyper,
        "trainingManifestSha256": training_manifest,
        "trainingImages": {"total": n_training_images, "positive": len(pos), "negative": len(neg)},
        "versions": {
            "python": platform.python_version(),
            "torch": torch.__version__,
            "torchvision": torchvision.__version__,
            "numpy": np.__version__,
        },
    }
    with (art / "torch-meta.json").open("w", encoding="utf-8", newline="\n") as f:
        f.write(json.dumps(torch_meta, indent=2) + "\n")
    if ckpt_path.exists():
        ckpt_path.unlink()

    summary = {
        "slug": slug,
        "mode": "torch_transfer",
        "backbone": backbone,
        "validationAuc": validation["auc"],
        "nTrain": len(train_items),
        "nVal": len(val_items),
        "staged": str(ts_path.relative_to(REPO)),
        "onnx": str(onnx_path.relative_to(REPO)) if onnx_path else None,
        "trainingManifestSha256": training_manifest,
        "sourceFingerprintRisk": leak.get("status"),
        "metadataOnlyAccuracy": leak.get("metadataOnlyAccuracy"),
        "disclaimer": "Educational triage signal only, not a clinical diagnosis.",
    }
    print(f"  staged {ts_path.relative_to(REPO)} and torch-meta.json  validation_auc={best_auc:.3f}")
    print(_promotion_hint(slug, art))
    return summary


# ── split layout: the fixed Phase 4c settings ─────────────────────────


class RandomRot90:
    """A turn by 0, 90, 180 or 270 degrees (lossless on the square input), drawn from torch's generator."""

    TURNS = (None, Image.Transpose.ROTATE_90, Image.Transpose.ROTATE_180, Image.Transpose.ROTATE_270)

    def __call__(self, img: Image.Image) -> Image.Image:
        import torch

        k = int(torch.randint(0, 4, (1,)).item())
        return img if k == 0 else img.transpose(self.TURNS[k])

    def __repr__(self) -> str:
        return "RandomRot90()"


def build_transform(settings: dict, *, train: bool):
    """The preprocessing (and, for training, the augmentation) the settings describe.

    Every image is resized to inputSize x inputSize first, as eval_imaging.py and the
    sidecar resize it, then flipped, turned, shifted and colour-jittered (training
    part only), then normalised.
    """
    from torchvision import transforms

    size = int(settings["inputSize"])
    ops: list = [transforms.Resize((size, size))]
    if train:
        aug = settings["augmentation"]
        if aug.get("horizontalFlip"):
            ops.append(transforms.RandomHorizontalFlip(float(aug["horizontalFlip"])))
        if aug.get("verticalFlip"):
            ops.append(transforms.RandomVerticalFlip(float(aug["verticalFlip"])))
        if aug.get("rot90"):
            ops.append(RandomRot90())
        aff = aug.get("affine") or {}
        translate = tuple(float(t) for t in aff.get("translate") or (0.0, 0.0))
        scale = tuple(float(s) for s in aff.get("scale") or (1.0, 1.0))
        if aff and (float(aff.get("degrees", 0)) or any(translate) or scale != (1.0, 1.0)):
            ops.append(
                transforms.RandomAffine(
                    degrees=float(aff.get("degrees", 0)),
                    translate=translate if any(translate) else None,
                    scale=scale if scale != (1.0, 1.0) else None,
                )
            )
        jitter = {k: float(v) for k, v in (aug.get("colorJitter") or {}).items() if v}
        if jitter:
            ops.append(transforms.ColorJitter(**jitter))
    norm = settings["normalisation"]
    ops += [transforms.ToTensor(), transforms.Normalize(mean=list(norm["mean"]), std=list(norm["std"]))]
    return transforms.Compose(ops)


class SplitDataset:
    def __init__(self, items: list[tuple[Path, int]], transform):
        self.items = items
        self.transform = transform

    def __len__(self) -> int:
        return len(self.items)

    def __getitem__(self, idx: int):
        import torch

        path, y = self.items[idx]
        with Image.open(path) as im:
            img = im.convert("RGB")
        return self.transform(img), torch.tensor(y, dtype=torch.float32)


def youden_threshold(labels: list[int], probs: list[float]) -> tuple[float, float]:
    """(threshold, J): the validation probability that maximises sensitivity + specificity - 1.

    Positive means probability >= threshold, as everywhere else. Candidates are the
    distinct validation probabilities; a tie goes to the lowest (more sensitive) one.
    """
    y = np.asarray(labels, dtype=np.int64)
    p = np.asarray(probs, dtype=np.float64)
    n_pos, n_neg = int((y == 1).sum()), int((y == 0).sum())
    if not n_pos or not n_neg:
        raise ValueError("the validation part needs both classes to choose a threshold")
    pos_sorted = np.sort(p[y == 1])
    neg_sorted = np.sort(p[y == 0])
    best_t, best_j = None, -2.0
    for t in np.unique(p):
        tp = n_pos - int(np.searchsorted(pos_sorted, t, side="left"))  # positives with p >= t
        tn = int(np.searchsorted(neg_sorted, t, side="left"))  # negatives with p < t
        j = tp / n_pos + tn / n_neg - 1.0
        if j > best_j + 1e-12:
            best_t, best_j = float(t), j
    return float(best_t), round(float(best_j), 6)


def _weights_file(settings: dict) -> Path:
    import torch

    return Path(torch.hub.get_dir()) / "checkpoints" / settings["weights"]["file"]


def _build_resnet18(settings: dict):
    """ResNet18 with a one-unit head; the ImageNet weights only from the verified hub cache file."""
    import torch
    import torch.nn as nn
    from torchvision import models

    if settings["backbone"] != "resnet18":
        raise ValueError(f"the Phase 4c settings name backbone {settings['backbone']!r}; only resnet18 is wired")
    model = models.resnet18(weights=None)
    weights_info = None
    if settings.get("pretrained"):
        path = _weights_file(settings)
        if not path.exists():
            raise FileNotFoundError(f"{path} is not in the torch hub cache; the settings forbid a download during training")
        sha = file_sha256(path)
        if sha != settings["weights"]["sha256"]:
            raise ValueError(f"{path} has sha256 {sha}, not the {settings['weights']['sha256']} the settings pin")
        model.load_state_dict(torch.load(path, map_location="cpu", weights_only=True))
        weights_info = {"file": settings["weights"]["file"], "sha256": sha}
    model.fc = nn.Linear(model.fc.in_features, 1)
    return model, "fc", weights_info


def _dataset_record(slug: str, dataset_config: dict | None) -> tuple[dict | None, str | None]:
    """(dataset id, name, licence, config hash) and the task sentence, from ml/datasets/<slug>.json."""
    if not dataset_config:
        return None, None
    sources = [s for s in dataset_config.get("sources") or [] if s.get("role") == "train-and-holdout"]
    cfg_path = REPO / "ml" / "datasets" / f"{slug}.json"
    record = {
        "config": f"ml/datasets/{slug}.json",
        "configSha256": hashlib.sha256(cfg_path.read_bytes()).hexdigest() if cfg_path.exists() else None,
        "ids": [s.get("id") for s in sources],
        "names": [s.get("name") for s in sources],
        "licences": [s.get("licence") for s in sources],
        "groupLevel": (dataset_config.get("group") or {}).get("level"),
    }
    return record, dataset_config.get("task")


# A training run refuses to start with less free space than this on the drive of the
# repository (staged files) or of TRAIN_CHECKPOINT_DIR (per-epoch checkpoints).
MIN_FREE_BYTES = 2 * 1024**3


def _free_bytes(path: Path) -> int:
    import shutil

    probe = Path(path)
    while not probe.exists() and probe.parent != probe:
        probe = probe.parent
    return shutil.disk_usage(probe).free


def _labels_for(slug: str) -> tuple[str, str]:
    """The two answer names: task-wording.json for a rebuilt slug, else imaging_disease_config.json."""
    import training_settings as ts

    wording = ts.load_task_wording().get(slug) or {}
    disease = next((d for d in load_config().get("diseases", []) if d.get("slug") == slug), {}) or {}
    return (
        wording.get("positiveLabel") or disease.get("positiveLabel") or "positive",
        wording.get("negativeLabel") or disease.get("negativeLabel") or "negative",
    )


def train_split(
    slug: str,
    *,
    resume: bool = False,
    rerun_reason: str | None = None,
    export_onnx: bool = False,
    settings_path: str | Path | None = None,
    ledger_path: str | Path | None = None,
    data_root: str | Path | None = None,
    dataset_config: dict | None = None,
) -> dict | None:
    """Train one slug on the train rows of its split.csv with the fixed Phase 4c settings.

    Writes model.torchscript and torch-meta.json to ml/artifacts/imaging-staging/<slug>/
    only (_staging_dir), checkpoints to TRAIN_CHECKPOINT_DIR (_checkpoint_path), and one
    started and one finished (or failed) line to the run ledger. None when refused.
    """
    import torch
    import torchvision
    import training_settings as ts
    from torch.utils.data import DataLoader

    try:
        settings = ts.resolve(slug, path=settings_path)
    except ts.SettingsError as exc:
        print(f"[{slug}] REFUSED: {exc}", file=sys.stderr)
        return None
    if not settings["train"]:
        print(f"[{slug}] REFUSED: not trained in this phase: {settings.get('notTrainedBecause')}", file=sys.stderr)
        return None
    settings_sha = ts.canonical_sha256(settings)
    settings_file = Path(settings_path or ts.SETTINGS_PATH)
    settings_file_sha = ts.file_sha256(settings_file)
    fixed_at = ts.load(settings_file).get("fixedAt")
    if dataset_config is None:
        dataset_config = load_dataset_config(slug)

    try:
        train_set = split_training_set(slug, data_root)
    except DataRootError as exc:
        print(f"[{slug}] REFUSED: {exc}", file=sys.stderr)
        return None
    pos = [p for p, _, y, _ in train_set if y == 1]
    neg = [p for p, _, y, _ in train_set if y == 0]
    print(f"\n[{slug}] split layout, fixed settings {settings_sha[:12]}: train rows pos={len(pos)} neg={len(neg)}", flush=True)
    if len(pos) < MIN_PER_CLASS or len(neg) < MIN_PER_CLASS:
        print(f"  REFUSED: need >={MIN_PER_CLASS} train images per class", file=sys.stderr)
        return None
    split_sha = hashlib.sha256(split_csv_path(slug, data_root).read_bytes()).hexdigest()
    training_manifest = split_training_manifest(train_set)

    low = {str(p): _free_bytes(p) for p in (_staging_dir(slug), _checkpoint_path(slug).parent)}
    low = {p: free for p, free in low.items() if free < MIN_FREE_BYTES}
    if low:
        print(
            f"  REFUSED: less than {MIN_FREE_BYTES / 1024**3:.0f} GiB free for "
            + ", ".join(f"{p} ({free / 1024**3:.2f} GiB free)" for p, free in low.items())
            + "; free space first. Nothing was started and the ledger is unchanged.",
            file=sys.stderr,
        )
        return None

    action, why, open_run = ts.start_decision(slug, resume=resume, rerun_reason=rerun_reason, path=ledger_path)
    if action == "refuse":
        print(f"  REFUSED: {why}", file=sys.stderr)
        return None
    started_at = datetime.now(timezone.utc)
    previous = len(ts.runs_of(slug, ledger_path))
    run_id = open_run or f"{slug}-run{previous + 1}-{started_at.strftime('%Y%m%dT%H%M%SZ')}"
    if action == "start":
        ts.append_ledger(
            {
                "event": "started",
                "slug": slug,
                "runId": run_id,
                "at": started_at.isoformat(timespec="seconds"),
                "settingsSha256": settings_sha,
                "settingsFileSha256": settings_file_sha,
                "splitSha256": split_sha,
                "trainingManifestSha256": training_manifest,
                "trainRows": len(train_set),
                "rerunReason": rerun_reason,
            },
            ledger_path,
        )
    print(f"  run {run_id} ({why})", flush=True)

    try:
        return _train_split_run(
            slug,
            settings=settings,
            settings_sha=settings_sha,
            settings_file=settings_file,
            settings_file_sha=settings_file_sha,
            fixed_at=fixed_at,
            train_set=train_set,
            pos=pos,
            neg=neg,
            split_sha=split_sha,
            training_manifest=training_manifest,
            run_id=run_id,
            rerun_reason=rerun_reason,
            resume=action == "resume",
            started_at=started_at,
            export_onnx=export_onnx,
            ledger_path=ledger_path,
            data_root=data_root,
            dataset_config=dataset_config,
            torch=torch,
            torchvision=torchvision,
            DataLoader=DataLoader,
        )
    except BaseException as exc:
        # KeyboardInterrupt included: the ledger says the run stopped; --resume continues it.
        if not isinstance(exc, KeyboardInterrupt):
            ts.append_ledger(
                {
                    "event": "failed",
                    "slug": slug,
                    "runId": run_id,
                    "at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
                    "error": f"{type(exc).__name__}: {exc}"[:500],
                },
                ledger_path,
            )
        raise


def _train_split_run(
    slug: str,
    *,
    settings: dict,
    settings_sha: str,
    settings_file: Path,
    settings_file_sha: str,
    fixed_at: str | None,
    train_set: list,
    pos: list,
    neg: list,
    split_sha: str,
    training_manifest: str,
    run_id: str,
    rerun_reason: str | None,
    resume: bool,
    started_at: datetime,
    export_onnx: bool,
    ledger_path,
    data_root,
    dataset_config: dict | None,
    torch,
    torchvision,
    DataLoader,
) -> dict:
    import training_settings as ts

    seed = int(settings["seed"])
    val_seed = int(settings["validation"]["seed"])
    seeds = {"python": seed, "numpy": seed, "torch": seed, "valSplitGrouped": val_seed, "trainShuffle": seed + 2}
    _seed_everything(seed)
    train_items, val_items = grouped_val_split(train_set, float(settings["validation"]["fraction"]), val_seed)
    if len({y for _, y in val_items}) < 2 or len({y for _, y in train_items}) < 2:
        raise ValueError("the grouped validation part or the training part lacks a class; too few training clusters")
    random.Random(seeds["trainShuffle"]).shuffle(train_items)
    cluster_of = {p: c for p, _, _, c in train_set}
    val_clusters = len({cluster_of[p] for p, _ in val_items})

    device = torch.device("cpu")
    n_pos = sum(1 for _, y in train_items if y == 1)
    n_neg = len(train_items) - n_pos
    pos_weight_value = n_neg / max(n_pos, 1)
    criterion = torch.nn.BCEWithLogitsLoss(pos_weight=torch.tensor([pos_weight_value]))
    batch_size = int(settings["batchSize"])
    train_loader = DataLoader(
        SplitDataset(train_items, build_transform(settings, train=True)),
        batch_size=batch_size,
        shuffle=True,
        num_workers=0,
        generator=torch.Generator().manual_seed(seed + 2),
    )
    val_loader = DataLoader(
        SplitDataset(val_items, build_transform(settings, train=False)), batch_size=batch_size, shuffle=False, num_workers=0
    )
    model, head_name, weights_info = _build_resnet18(settings)
    model.to(device)

    max_epochs = int(settings["maxEpochs"])
    warm = int(settings["schedule"]["frozenWarmupEpochs"])
    patience = int(settings["earlyStopping"]["patience"])
    min_delta = float(settings["earlyStopping"]["minDelta"])
    opt_cfg = settings["optimiser"]
    print(
        f"  train part {len(train_items)} (pos {n_pos}), validation part {len(val_items)} in {val_clusters} clusters; "
        f"max {max_epochs} epochs, patience {patience}, batch {batch_size}, threads {torch.get_num_threads()}",
        flush=True,
    )

    ckpt_path = _checkpoint_path(slug)
    hyper = {"settingsSha256": settings_sha, "runId": run_id}
    start_epoch, best_auc, best_state, stale, history = 0, -1.0, None, 0, []
    if resume and ckpt_path.exists():
        ckpt = torch.load(ckpt_path, map_location="cpu", weights_only=False)
        action, message = resume_decision(ckpt, slug=slug, backbone="resnet18", training_manifest=training_manifest, hyper=hyper)
        if action != "resume":
            raise RuntimeError(f"{ckpt_path}: {message}")
        model.load_state_dict(ckpt["model_state"])
        start_epoch, best_auc = int(ckpt["epoch"]), float(ckpt["best_auc"])
        best_state, stale, history = ckpt.get("best_state"), int(ckpt.get("stale", 0)), list(ckpt.get("history", []))
        rng = ckpt.get("rng") or {}
        if rng:
            random.setstate(rng["python"])
            np.random.set_state(rng["numpy"])
            torch.set_rng_state(rng["torch"])
        print(f"  resumed from epoch {start_epoch}/{max_epochs}  best validation AUROC {best_auc:.4f}", flush=True)
    elif resume:
        print(f"  no checkpoint at {ckpt_path}; run {run_id} starts again from epoch 1", flush=True)

    def run_epoch(loader, train: bool, opt=None, label: str = "") -> tuple[float, list[int], list[float]]:
        model.train(train)
        losses, ys, ps = [], [], []
        n_batches = len(loader)
        with torch.set_grad_enabled(train):
            for bi, (xb, yb) in enumerate(loader, start=1):
                if train:
                    opt.zero_grad()
                logits = model(xb).flatten()
                loss = criterion(logits, yb)
                if train:
                    loss.backward()
                    opt.step()
                losses.append(float(loss.item()))
                ys.extend(int(v) for v in yb.tolist())
                ps.extend(float(v) for v in torch.sigmoid(logits).detach().tolist())
                if train and n_batches >= 10 and (bi == 1 or bi % max(1, n_batches // 5) == 0 or bi == n_batches):
                    print(f"    {label} batch {bi}/{n_batches}", flush=True)
        return float(np.mean(losses)) if losses else 0.0, ys, ps

    stopped_early = False
    epoch_i = 0
    for phase_epochs, freeze, lr in ((warm, True, float(settings["schedule"]["warmupLr"])), (max_epochs - warm, False, float(settings["schedule"]["fineTuneLr"]))):
        if phase_epochs <= 0:
            continue
        _freeze_backbone(model, head_name, freeze)
        opt = torch.optim.AdamW(
            (p for p in model.parameters() if p.requires_grad),
            lr=lr,
            weight_decay=float(opt_cfg["weightDecay"]),
            betas=tuple(opt_cfg["betas"]),
        )
        for _ in range(phase_epochs):
            epoch_i += 1
            if epoch_i <= start_epoch:
                continue
            t0 = datetime.now(timezone.utc)
            tr_loss, _, _ = run_epoch(train_loader, True, opt, f"epoch {epoch_i:02d}/{max_epochs}")
            va_loss, y_val, p_val = run_epoch(val_loader, False)
            auc = _roc_auc(np.array(y_val), np.array(p_val))
            seconds = round((datetime.now(timezone.utc) - t0).total_seconds(), 1)
            history.append(
                {"epoch": epoch_i, "frozen": freeze, "lr": lr, "trainLoss": round(tr_loss, 4), "valLoss": round(va_loss, 4), "valAuc": round(auc, 4), "seconds": seconds}
            )
            print(f"  epoch {epoch_i:02d}/{max_epochs}  loss {tr_loss:.4f}/{va_loss:.4f}  validation AUROC {auc:.4f}  frozen={freeze}  {seconds}s", flush=True)
            if auc > best_auc + min_delta:
                best_auc, stale = auc, 0
                best_state = {k: v.detach().cpu().clone() for k, v in model.state_dict().items()}
            else:
                stale += 1
            _update_live_status(slug, epoch=epoch_i, total_epochs=max_epochs, val_auc=round(auc, 4), best_val_auc=round(best_auc, 4), message=f"run {run_id} epoch {epoch_i}/{max_epochs}")
            _save_checkpoint(
                ckpt_path,
                slug=slug,
                backbone="resnet18",
                model=model,
                epoch=epoch_i,
                total_epochs=max_epochs,
                best_auc=best_auc,
                best_state=best_state,
                stale=stale,
                history=history,
                hyper=hyper,
                training_manifest=training_manifest,
            )
            if stale >= patience:
                stopped_early = True
                print(f"  early stop after epoch {epoch_i} (best validation AUROC {best_auc:.4f})", flush=True)
                break
        if stopped_early:
            break

    if settings["earlyStopping"].get("restoreBest", True) and best_state is not None:
        model.load_state_dict(best_state)
    model.eval()
    _, y_val, p_val = run_epoch(val_loader, False)
    p_val = [round_probability(p) for p in p_val]
    threshold, youden_j = youden_threshold(y_val, p_val)
    val_numbers = compute_metrics(y_val, p_val, threshold)
    print(
        f"  threshold {threshold} (Youden J {youden_j} on the validation part); validation AUROC {val_numbers['auroc']}, "
        f"sensitivity {val_numbers['sensitivity']}, specificity {val_numbers['specificity']}",
        flush=True,
    )

    art = _staging_dir(slug)
    art.mkdir(parents=True, exist_ok=True)
    model.to("cpu")
    ts_path = art / "model.torchscript"
    torch.jit.script(model).save(str(ts_path))
    onnx_path = None
    if export_onnx:
        try:
            onnx_path = art / "model.onnx"
            size = int(settings["inputSize"])
            torch.onnx.export(model, torch.zeros(1, 3, size, size), str(onnx_path), input_names=["image"], output_names=["logits"], dynamo=False)
        except Exception as exc:  # noqa: BLE001
            print(f"  ONNX export skipped: {exc}", file=sys.stderr)
            onnx_path = None

    try:
        from check_shortcut_leakage import check_split as split_leakage_check

        leak = split_leakage_check(slug, "train", root=data_root, limit=2000)
    except Exception as e:  # noqa: BLE001
        leak = {"status": "unchecked", "error": f"{type(e).__name__}: {e}"}

    dataset, task = _dataset_record(slug, dataset_config)
    positive_label, negative_label = _labels_for(slug)
    finished_at = datetime.now(timezone.utc)
    import PIL

    torch_meta = {
        "slug": slug,
        "backbone": "resnet18",
        "imageSize": int(settings["inputSize"]),
        "mean": list(settings["normalisation"]["mean"]),
        "std": list(settings["normalisation"]["std"]),
        "threshold": threshold,
        "thresholdRule": settings["threshold"]["detail"],
        "positiveLabel": positive_label,
        "negativeLabel": negative_label,
        "task": task,
        "dataset": dataset,
        "validation": {
            "auc": round(float(best_auc), 4),
            "atThreshold": {**val_numbers, "youdenJ": youden_j},
            "samples": {"train": len(train_items), "val": len(val_items), "valClusters": val_clusters},
            "note": (
                "validation part: whole split.csv clusters carved from the train rows (never the hold-out), used for "
                "early stopping and the threshold; not a held-out score"
            ),
        },
        "sourceFingerprintRisk": leak.get("status"),
        "metadataOnlyAccuracy": leak.get("metadataOnlyAccuracy"),
        "sourceGeometryOnlyAccuracy": leak.get("sourceGeometryOnlyAccuracy"),
        "sourceGeometrySignal": leak.get("sourceGeometrySignal"),
        "trainedAt": finished_at.isoformat(),
        "history": history,
        "epochsRun": len(history),
        "stoppedEarly": stopped_early,
        "pretrained": bool(settings.get("pretrained")),
        "weights": weights_info,
        "seeds": seeds,
        "hyperparameters": {"posWeight": round(pos_weight_value, 6), "batchSize": batch_size, "maxEpochs": max_epochs, "patience": patience},
        "trainingSettings": settings,
        "trainingSettingsSha256": settings_sha,
        "trainingSettingsFile": {
            "path": settings_file.relative_to(REPO).as_posix() if settings_file.is_relative_to(REPO) else str(settings_file),
            "sha256": settings_file_sha,
            "fixedAt": fixed_at,
        },
        "run": {
            "id": run_id,
            "ledger": "ml/datasets/training-runs.jsonl",
            "rerunReason": rerun_reason,
            "startedAt": started_at.isoformat(timespec="seconds"),
            "finishedAt": finished_at.isoformat(timespec="seconds"),
            "durationSeconds": round((finished_at - started_at).total_seconds()),
            "device": "cpu",
            "threads": torch.get_num_threads(),
        },
        "trainingManifestSha256": training_manifest,
        "trainingImages": {"total": len(train_set), "positive": len(pos), "negative": len(neg)},
        "dataLayout": "split",
        "split": {"file": f"imaging/{slug}/split.csv", "sha256": split_sha, "trainRows": len(train_set)},
        "versions": {
            "python": platform.python_version(),
            "torch": torch.__version__,
            "torchvision": torchvision.__version__,
            "numpy": np.__version__,
            "pillow": PIL.__version__,
        },
    }
    meta_path = art / "torch-meta.json"
    with meta_path.open("w", encoding="utf-8", newline="\n") as f:
        f.write(json.dumps(torch_meta, indent=2) + "\n")
    if ckpt_path.exists():
        ckpt_path.unlink()
    from imaging_metrics import meta_sha256

    ts.append_ledger(
        {
            "event": "finished",
            "slug": slug,
            "runId": run_id,
            "at": finished_at.isoformat(timespec="seconds"),
            "artifactSha256": file_sha256(ts_path),
            "metaSha256": meta_sha256(meta_path),
            "validationAuroc": round(float(best_auc), 4),
            "threshold": threshold,
            "epochsRun": len(history),
            "stoppedEarly": stopped_early,
            "durationSeconds": torch_meta["run"]["durationSeconds"],
        },
        ledger_path,
    )
    staged = ts_path.relative_to(REPO).as_posix() if ts_path.is_relative_to(REPO) else str(ts_path)
    print(f"  staged {staged} and torch-meta.json; nothing under ml/artifacts/imaging changed")
    print(
        "  Next (hold-out, then the gate):\n"
        f"    python ml/scripts/eval_imaging.py --staged --slug {slug}\n"
        f"    python ml/scripts/check_staged_gate.py --slug {slug}"
    )
    return {
        "slug": slug,
        "mode": "torch_transfer",
        "backbone": "resnet18",
        "runId": run_id,
        "validationAuc": round(float(best_auc), 4),
        "threshold": threshold,
        "nTrain": len(train_items),
        "nVal": len(val_items),
        "staged": staged,
        "onnx": str(onnx_path) if onnx_path else None,
        "trainingManifestSha256": training_manifest,
        "sourceFingerprintRisk": leak.get("status"),
    }


HYPER_FLAGS = ("backbone", "epochs", "batch_size", "lr", "image_size", "val_frac", "patience", "no_pretrained", "seed")
FOLDER_DEFAULTS = {
    "backbone": "mobilenet_v3_small",
    "epochs": 8,
    "batch_size": 16,
    "lr": 3e-4,
    "image_size": 224,
    "val_frac": 0.2,
    "patience": 3,
    "no_pretrained": False,
    "seed": 42,
}


def main(argv: list[str] | None = None) -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--slug", default="")
    # Folder layout only (defaults in FOLDER_DEFAULTS); the split layout refuses them.
    ap.add_argument("--backbone", default=None)
    ap.add_argument("--epochs", type=int, default=None)
    ap.add_argument("--batch-size", type=int, default=None)
    ap.add_argument("--lr", type=float, default=None)
    ap.add_argument("--image-size", type=int, default=None)
    ap.add_argument("--val-frac", type=float, default=None)
    ap.add_argument("--patience", type=int, default=None)
    ap.add_argument("--export-onnx", action="store_true")
    ap.add_argument("--no-pretrained", action="store_true", default=None)
    ap.add_argument("--seed", type=int, default=None, help="seeds python, numpy and torch; recorded in torch-meta.json")
    ap.add_argument(
        "--resume",
        action="store_true",
        help=(
            f"continue from {CHECKPOINT_ROOT}/<slug>/train-checkpoint.pt (TRAIN_CHECKPOINT_DIR); refused when the "
            "training images or settings differ from the ones it was started with"
        ),
    )
    ap.add_argument(
        "--layout",
        choices=("auto", "folders", "split"),
        default="auto",
        help="auto: the slug's dataLayout in imaging_disease_config.json (folders unless it says split)",
    )
    ap.add_argument("--rerun-reason", default=None, help="split layout: why a slug that already finished a run is trained again")
    args = ap.parse_args(argv)

    cfg = load_config()
    slugs = [args.slug] if args.slug else [d["slug"] for d in cfg["diseases"]]
    rows = []
    for slug in slugs:
        layout = resolve_layout(slug, args.layout)
        if layout == "split":
            given = [f"--{k.replace('_', '-')}" for k in HYPER_FLAGS if getattr(args, k) is not None]
            if given:
                print(
                    f"[{slug}] REFUSED: {', '.join(given)}: the split layout trains with the settings fixed in "
                    "ml/datasets/training-settings.json and takes no hyperparameter from the command line",
                    file=sys.stderr,
                )
                sys.exit(2)
            if not split_csv_path(slug).exists():
                print(f"[{slug}] SKIP: --layout split but there is no {split_csv_path(slug)}", file=sys.stderr)
                continue
            row = train_split(slug, resume=args.resume, rerun_reason=args.rerun_reason, export_onnx=args.export_onnx)
        else:
            values = {k: (getattr(args, k) if getattr(args, k) is not None else FOLDER_DEFAULTS[k]) for k in HYPER_FLAGS}
            row = train_one(
                slug,
                backbone=values["backbone"],
                epochs=values["epochs"],
                batch_size=values["batch_size"],
                lr=values["lr"],
                image_size=values["image_size"],
                val_frac=values["val_frac"],
                patience=values["patience"],
                export_onnx=args.export_onnx,
                pretrained=not values["no_pretrained"],
                seed=values["seed"],
                resume=args.resume,
                layout=layout,
            )
        if row:
            rows.append(row)
    if not rows:
        print("No models trained.", file=sys.stderr)
        sys.exit(1)
    print(json.dumps({"ok": True, "models": rows}, indent=2))


if __name__ == "__main__":
    main()

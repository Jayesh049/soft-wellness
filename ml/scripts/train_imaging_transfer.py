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

Usage:
  pip install -r ml/requirements-imaging-torch.txt
  python ml/scripts/train_imaging_transfer.py --slug pneumonia
  python ml/scripts/train_imaging_transfer.py --slug pneumonia --epochs 12 --export-onnx
"""
from __future__ import annotations

import argparse
import json
import os
import platform
import random
import sys
import tempfile
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
from imaging_common import IMAGE_EXTS, REPO, disease_dir, load_config
from imaging_metrics import auroc, file_sha256, manifest_sha256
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
) -> dict | None:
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
    print(f"\n[{slug}] transfer pos={len(pos)} neg={len(neg)} backbone={backbone}")
    if len(pos) < MIN_PER_CLASS or len(neg) < MIN_PER_CLASS:
        print(
            f"  SKIP: need >={MIN_PER_CLASS} images per class. "
            f"Run: python ml/scripts/download_imaging_datasets.py --slug {slug}",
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


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--slug", default="")
    ap.add_argument("--backbone", default="mobilenet_v3_small")
    ap.add_argument("--epochs", type=int, default=8)
    ap.add_argument("--batch-size", type=int, default=16)
    ap.add_argument("--lr", type=float, default=3e-4)
    ap.add_argument("--image-size", type=int, default=224)
    ap.add_argument("--val-frac", type=float, default=0.2)
    ap.add_argument("--patience", type=int, default=3)
    ap.add_argument("--export-onnx", action="store_true")
    ap.add_argument("--no-pretrained", action="store_true")
    ap.add_argument("--seed", type=int, default=42, help="seeds python, numpy and torch; recorded in torch-meta.json")
    ap.add_argument(
        "--resume",
        action="store_true",
        help=(
            f"continue from {CHECKPOINT_ROOT}/<slug>/train-checkpoint.pt (TRAIN_CHECKPOINT_DIR); refused when the "
            "training images or settings differ from the ones it was started with"
        ),
    )
    args = ap.parse_args()

    cfg = load_config()
    slugs = [args.slug] if args.slug else [d["slug"] for d in cfg["diseases"]]
    rows = []
    for slug in slugs:
        row = train_one(
            slug,
            backbone=args.backbone,
            epochs=args.epochs,
            batch_size=args.batch_size,
            lr=args.lr,
            image_size=args.image_size,
            val_frac=args.val_frac,
            patience=args.patience,
            export_onnx=args.export_onnx,
            pretrained=not args.no_pretrained,
            seed=args.seed,
            resume=args.resume,
        )
        if row:
            rows.append(row)
    if not rows:
        print("No models trained.", file=sys.stderr)
        sys.exit(1)
    print(json.dumps({"ok": True, "models": rows}, indent=2))


if __name__ == "__main__":
    main()

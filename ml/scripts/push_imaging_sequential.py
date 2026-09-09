#!/usr/bin/env python3
"""Run imaging slugs one-by-one (lowest accuracy first) with a visible completion flag.

Writes `.tools/imaging-task-status.json` and prints a banner after each slug:

  TASK_COMPLETED: YES   — pipeline finished (download → split → train → eval)
  TASK_COMPLETED: NO    — still running or failed

Usage:
  python ml/scripts/push_imaging_sequential.py --status          # read flag only
  python ml/scripts/push_imaging_sequential.py --slug bone-fracture --skip-download
  python ml/scripts/push_imaging_sequential.py --target 0.99     # all below target, in order
"""
from __future__ import annotations

import argparse
import json
import subprocess
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
PY = sys.executable
STATUS_PATH = REPO / ".tools" / "imaging-task-status.json"
META_ROOT = REPO / "src" / "diseases" / "models" / "imaging"

# Lowest-accuracy-first queue (extend as needed).
IMAGING_SLUGS = (
    "bone-fracture",
    "alzheimers",
    "skin-cancer",
    "glaucoma",
    "tuberculosis",
    "pneumonia",
    "lung-cancer",
    "cataract",
    "breast-cancer",
    "brain-tumor",
    "covid-19",
    "diabetic-retinopathy",
)


def measured_accuracy(slug: str) -> float | None:
    held = REPO / "data" / "imaging-test" / slug / "metrics.json"
    if held.exists():
        m = json.loads(held.read_text(encoding="utf-8"))
        if m.get("status") == "ok" and m.get("note") == "held-out":
            return float(m["accuracy"])
    p = META_ROOT / f"{slug}-meta.json"
    if p.exists():
        meta = json.loads(p.read_text(encoding="utf-8"))
        if "metrics" in meta:
            return (meta.get("metrics") or {}).get("testAccuracy")
        return meta.get("accuracy")
    return None


def write_status(payload: dict) -> None:
    STATUS_PATH.parent.mkdir(parents=True, exist_ok=True)
    STATUS_PATH.write_text(json.dumps(payload, indent=2), encoding="utf-8")


def read_status() -> dict | None:
    if not STATUS_PATH.exists():
        return None
    return json.loads(STATUS_PATH.read_text(encoding="utf-8"))


def banner(
    slug: str,
    completed: bool,
    *,
    accuracy: float | None,
    target: float,
    phase: str,
    error: str = "",
    status: dict | None = None,
) -> None:
    st = status or {}
    acc_txt = f"{accuracy * 100:.1f}%" if accuracy is not None else "n/a"
    met = accuracy is not None and accuracy >= target
    flag = "YES" if completed else "NO"
    epoch = st.get("epoch")
    total = st.get("total_epochs")
    epoch_txt = f"{epoch}/{total}" if epoch is not None and total else "n/a"
    val_acc = st.get("val_acc")
    val_auc = st.get("val_auc")
    best_auc = st.get("best_val_auc")
    val_acc_txt = f"{float(val_acc) * 100:.1f}%" if val_acc is not None else "n/a"
    val_auc_txt = f"{float(val_auc):.3f}" if val_auc is not None else "n/a"
    best_auc_txt = f"{float(best_auc):.3f}" if best_auc is not None else "n/a"
    msg = str(st.get("message") or "")
    print("\n" + "=" * 72, flush=True)
    print(f"  TASK SLUG       : {slug}", flush=True)
    print(f"  TASK_COMPLETED  : {flag}", flush=True)
    print(f"  PHASE           : {phase}", flush=True)
    print(f"  TRAINING_EPOCH  : {epoch_txt}", flush=True)
    print(f"  VAL_ACC         : {val_acc_txt}", flush=True)
    print(f"  VAL_AUC         : {val_auc_txt}", flush=True)
    print(f"  BEST_VAL_AUC    : {best_auc_txt}", flush=True)
    print(f"  HELD_OUT_ACC    : {acc_txt}", flush=True)
    print(f"  TARGET          : {target * 100:.0f}%", flush=True)
    print(f"  TARGET_MET      : {'YES' if met else 'NO'}", flush=True)
    if msg:
        print(f"  MESSAGE         : {msg}", flush=True)
    if error:
        print(f"  ERROR           : {error}", flush=True)
    print(f"  STATUS_FILE     : {STATUS_PATH}", flush=True)
    print("=" * 72 + "\n", flush=True)


def run(cmd: list[str]) -> None:
    print(f"\n>>> {' '.join(cmd)}", flush=True)
    env = {**dict(__import__("os").environ), "PYTHONUNBUFFERED": "1"}
    if cmd and Path(cmd[0]).name.lower().startswith("python"):
        cmd = [cmd[0], "-u", *cmd[1:]]
    subprocess.run(cmd, cwd=REPO, check=True, env=env)


def queue_slugs(target: float, only_slug: str) -> list[str]:
    if only_slug:
        return [only_slug]
    ranked = sorted(IMAGING_SLUGS, key=lambda s: measured_accuracy(s) or 0.0)
    return [s for s in ranked if (measured_accuracy(s) or 0.0) < target]


def merge_status(**updates: object) -> dict:
    base = read_status() or {}
    base.update(updates)
    return base


def run_slug(
    slug: str,
    *,
    target: float,
    max_per_class: int,
    epochs: int,
    backbone: str,
    patience: int,
    fresh: bool,
    skip_download: bool,
    resume: bool,
) -> dict:
    started = datetime.now(timezone.utc).isoformat()
    write_status(
        {
            "slug": slug,
            "task_completed": False,
            "phase": "starting",
            "target": target,
            "held_out_accuracy": measured_accuracy(slug),
            "started_at": started,
            "finished_at": None,
            "error": None,
        }
    )
    banner(slug, False, accuracy=measured_accuracy(slug), target=target, phase="starting", status=read_status())

    try:
        if not skip_download:
            write_status(merge_status(phase="download"))
            banner(slug, False, accuracy=measured_accuracy(slug), target=target, phase="download", status=read_status())
            dl = [
                PY,
                "ml/scripts/download_imaging_datasets.py",
                "--slug",
                slug,
                "--max-per-class",
                str(max_per_class),
            ]
            if fresh:
                dl.append("--fresh")
            run(dl)

        write_status(merge_status(phase="holdout-split"))
        banner(slug, False, accuracy=measured_accuracy(slug), target=target, phase="holdout-split", status=read_status())
        run([PY, "ml/scripts/split_imaging_holdout.py", "--slug", slug, "--frac", "0.2"])

        write_status(merge_status(phase="training"))
        banner(slug, False, accuracy=measured_accuracy(slug), target=target, phase="training", status=read_status())
        print(
            "  >> Training live: epoch lines print below; refresh summary anytime with:\n"
            "     python ml/scripts/push_imaging_sequential.py --status\n",
            flush=True,
        )
        run(
            [
                PY,
                "ml/scripts/train_imaging_transfer.py",
                "--slug",
                slug,
                "--epochs",
                str(epochs),
                "--backbone",
                backbone,
                "--patience",
                str(patience),
            ]
            + (["--resume"] if resume else [])
        )

        write_status(merge_status(phase="eval"))
        banner(slug, False, accuracy=measured_accuracy(slug), target=target, phase="eval", status=read_status())
        run(
            [
                PY,
                "ml/scripts/eval_imaging.py",
                "--slug",
                slug,
                "--test-root",
                "data/imaging-test",
            ]
        )
        run([PY, "ml/scripts/check_shortcut_leakage.py", "--slug", slug])

        acc = measured_accuracy(slug)
        finished = datetime.now(timezone.utc).isoformat()
        result = {
            "slug": slug,
            "task_completed": True,
            "phase": "done",
            "target": target,
            "held_out_accuracy": acc,
            "target_met": acc is not None and acc >= target,
            "started_at": started,
            "finished_at": finished,
            "error": None,
        }
        write_status(result)
        banner(slug, True, accuracy=acc, target=target, phase="done", status=result)
        return result
    except subprocess.CalledProcessError as exc:
        finished = datetime.now(timezone.utc).isoformat()
        err = f"exit {exc.returncode}"
        result = {
            "slug": slug,
            "task_completed": False,
            "phase": "failed",
            "target": target,
            "held_out_accuracy": measured_accuracy(slug),
            "target_met": False,
            "started_at": started,
            "finished_at": finished,
            "error": err,
        }
        write_status(result)
        banner(slug, False, accuracy=measured_accuracy(slug), target=target, phase="failed", error=err, status=result)
        return result


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--status", action="store_true", help="Print flag file and exit")
    ap.add_argument("--watch", action="store_true", help="Refresh status every 10s until task_completed")
    ap.add_argument("--watch-interval", type=float, default=10.0)
    ap.add_argument("--target", type=float, default=0.99)
    ap.add_argument("--max-per-class", type=int, default=4000)
    ap.add_argument("--epochs", type=int, default=40)
    ap.add_argument("--patience", type=int, default=10)
    ap.add_argument("--backbone", default="resnet18")
    ap.add_argument("--fresh", action="store_true")
    ap.add_argument("--skip-download", action="store_true")
    ap.add_argument("--resume", action="store_true", help="Resume training from checkpoint if available")
    ap.add_argument("--slug", default="", help="Run one slug only")
    args = ap.parse_args()

    if args.watch:
        print("Watching training status (Ctrl+C to stop watching)...", flush=True)
        try:
            while True:
                st = read_status()
                if not st:
                    print("No task status file yet.", flush=True)
                    time.sleep(args.watch_interval)
                    continue
                banner(
                    st.get("slug", "?"),
                    bool(st.get("task_completed")),
                    accuracy=st.get("held_out_accuracy"),
                    target=float(st.get("target", 0.99)),
                    phase=str(st.get("phase", "?")),
                    error=str(st.get("error") or ""),
                    status=st,
                )
                if st.get("task_completed"):
                    break
                time.sleep(args.watch_interval)
        except KeyboardInterrupt:
            print("\nStopped watching.", flush=True)
        return 0

    if args.status:
        st = read_status()
        if not st:
            print("No task status file yet.", file=sys.stderr)
            return 1
        banner(
            st.get("slug", "?"),
            bool(st.get("task_completed")),
            accuracy=st.get("held_out_accuracy"),
            target=float(st.get("target", 0.99)),
            phase=str(st.get("phase", "?")),
            error=str(st.get("error") or ""),
            status=st,
        )
        return 0

    slugs = queue_slugs(args.target, args.slug.strip())
    if not slugs:
        print(f"All slugs are at or above {args.target * 100:.0f}% held-out accuracy.")
        return 0

    print(f"Queue (lowest first, target {args.target * 100:.0f}%): {', '.join(slugs)}", flush=True)
    results: list[dict] = []
    for i, slug in enumerate(slugs):
        print(f"\n>>> STARTING {i + 1}/{len(slugs)}: {slug}", flush=True)
        results.append(
            run_slug(
                slug,
                target=args.target,
                max_per_class=args.max_per_class,
                epochs=args.epochs,
                backbone=args.backbone,
                patience=args.patience,
                fresh=args.fresh,
                skip_download=args.skip_download,
                resume=args.resume,
            )
        )
        if i + 1 < len(slugs):
            nxt = slugs[i + 1]
            print(f"\n>>> TASK_COMPLETED: YES for {slug} — next up: {nxt}\n", flush=True)

    print("\n=== ALL QUEUED TASKS FINISHED ===", flush=True)
    for r in results:
        acc = r.get("held_out_accuracy")
        acc_txt = f"{acc * 100:.1f}%" if acc is not None else "n/a"
        flag = "YES" if r.get("task_completed") else "NO"
        print(f"  {r['slug']:18} TASK_COMPLETED={flag}  acc={acc_txt}  target_met={r.get('target_met')}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

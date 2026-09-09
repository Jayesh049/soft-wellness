#!/usr/bin/env python3
"""Download, holdout-split, transfer-train, and held-out eval for slugs under a target accuracy."""
from __future__ import annotations

import argparse
import json
import subprocess
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
PY = sys.executable
META_ROOT = REPO / "src" / "diseases" / "models" / "imaging"

BELOW_95 = (
    "glaucoma",
    "bone-fracture",
    "alzheimers",
    "skin-cancer",
    "pneumonia",
    "breast-cancer",
)


def old_accuracy(slug: str) -> float | None:
    p = META_ROOT / f"{slug}-meta.json"
    if not p.exists():
        return None
    m = json.loads(p.read_text(encoding="utf-8"))
    if "metrics" in m:
        return (m.get("metrics") or {}).get("testAccuracy")
    return m.get("accuracy")


def measured_accuracy(slug: str) -> float | None:
    held = REPO / "data" / "imaging-test" / slug / "metrics.json"
    if held.exists():
        m = json.loads(held.read_text(encoding="utf-8"))
        if m.get("status") == "ok" and m.get("note") == "held-out":
            return m.get("accuracy")
    return old_accuracy(slug)


def run(cmd: list[str]) -> None:
    print(f"\n>>> {' '.join(cmd)}", flush=True)
    subprocess.run(cmd, cwd=REPO, check=True)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--target", type=float, default=0.95)
    ap.add_argument("--max-per-class", type=int, default=800)
    ap.add_argument("--epochs", type=int, default=12)
    ap.add_argument("--patience", type=int, default=5)
    ap.add_argument("--backbone", default="mobilenet_v3_small")
    ap.add_argument("--fresh", action="store_true", help="Clear slug image trees before download")
    ap.add_argument("--skip-download", action="store_true")
    ap.add_argument("--slug", default="")
    args = ap.parse_args()

    slugs = [args.slug] if args.slug else [s for s in BELOW_95 if (measured_accuracy(s) or 0) < args.target]
    if not slugs:
        print("No slugs below target accuracy.")
        return 0

    print(f"Slugs to fix (< {args.target*100:.0f}%): {', '.join(slugs)}")
    results: list[dict] = []

    for slug in slugs:
        print(f"\n{'='*60}\n{slug} (held-out acc={measured_accuracy(slug)})\n{'='*60}")
        try:
            if not args.skip_download:
                dl_cmd = [
                    PY,
                    "ml/scripts/download_imaging_datasets.py",
                    "--slug",
                    slug,
                    "--max-per-class",
                    str(args.max_per_class),
                ]
                if args.fresh:
                    dl_cmd.append("--fresh")
                run(dl_cmd)
            run([PY, "ml/scripts/split_imaging_holdout.py", "--slug", slug, "--frac", "0.2"])
            run(
                [
                    PY,
                    "ml/scripts/train_imaging_transfer.py",
                    "--slug",
                    slug,
                    "--epochs",
                    str(args.epochs),
                    "--backbone",
                    args.backbone,
                    "--patience",
                    str(args.patience),
                ]
            )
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
            metrics_path = REPO / "data" / "imaging-test" / slug / "metrics.json"
            if metrics_path.exists():
                results.append(json.loads(metrics_path.read_text(encoding="utf-8")))
        except subprocess.CalledProcessError as e:
            print(f"FAILED {slug}: exit {e.returncode}", file=sys.stderr)
            results.append({"slug": slug, "status": "failed", "exit": e.returncode})

    print("\n\n=== SUMMARY ===")
    for r in results:
        if r.get("status") == "ok":
            acc = r.get("accuracy", 0) * 100
            flag = r.get("sourceFingerprintRisk", "")
            print(
                f"  {r['slug']:18} {acc:6.1f}%  prec={r.get('precision',0)*100:.1f}%  "
                f"rec={r.get('recall',0)*100:.1f}%  risk={flag}"
            )
        else:
            print(f"  {r.get('slug','?'):18} FAILED")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

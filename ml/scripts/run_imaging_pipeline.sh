#!/usr/bin/env bash
# End-to-end imaging pipeline: download -> holdout split -> transfer train -> honest eval.
#
#   bash ml/scripts/run_imaging_pipeline.sh                 # every configured slug
#   SLUG=pneumonia bash ml/scripts/run_imaging_pipeline.sh  # one disease
#   MAX_PER_CLASS=500 bash ml/scripts/run_imaging_pipeline.sh
#
# Held-out accuracy is whatever the data supports. This script never rewrites a
# measured number, and a slug that underperforms stays flagged as such.
set -euo pipefail

cd "$(dirname "$0")/../.."

PY="${PYTHON:-python3}"
SLUG="${SLUG:-all}"
MAX_PER_CLASS="${MAX_PER_CLASS:-1200}"
HOLDOUT_FRAC="${HOLDOUT_FRAC:-0.2}"
EPOCHS="${EPOCHS:-12}"
SKIP_DOWNLOAD="${SKIP_DOWNLOAD:-0}"

slug_args=()
if [ "$SLUG" != "all" ]; then
  slug_args=(--slug "$SLUG")
fi

if [ "$SKIP_DOWNLOAD" != "1" ]; then
  echo "==> [1/4] downloading datasets (max ${MAX_PER_CLASS}/class)"
  # Synthetic bootstrap is off by default, so a failed download leaves the tree
  # short rather than filling it with generated images.
  "$PY" ml/scripts/download_imaging_datasets.py \
    --max-per-class "$MAX_PER_CLASS" \
    "${slug_args[@]}"
else
  echo "==> [1/4] download skipped (SKIP_DOWNLOAD=1)"
fi

echo "==> [2/4] carving held-out test set (frac=${HOLDOUT_FRAC})"
"$PY" ml/scripts/split_imaging_holdout.py --frac "$HOLDOUT_FRAC" "${slug_args[@]}"

echo "==> [3/4] transfer training"
"$PY" ml/scripts/train_imaging_transfer.py --epochs "$EPOCHS" "${slug_args[@]}"

echo "==> [4/6] held-out evaluation"
"$PY" ml/scripts/eval_imaging.py --test-root data/imaging-test "${slug_args[@]}"

echo "==> [5/6] source-fingerprint check"
"$PY" ml/scripts/check_shortcut_leakage.py "${slug_args[@]}"

echo "==> [6/6] train/holdout duplicate check"
"$PY" ml/scripts/check_duplicate_leakage.py "${slug_args[@]}"

echo
echo "Done. Per-disease metrics: data/imaging/<slug>/metrics.json"
echo "These are measured held-out numbers, not targets. Two things invalidate them:"
echo "  SUSPECT above  — classes separable by image geometry, so the score reflects which"
echo "                   source archive an image came from, not the disease."
echo "  LEAKING above  — the holdout contains transformed copies of training images, so"
echo "                   the score partly measures memorisation."

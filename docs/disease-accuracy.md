# Disease detection — accuracy & how it's measured

This project covers 20 diseases in three families. **Accuracy means different
things for each**, and it's important to be honest about it.

## TL;DR

| Family | Diseases | How it decides | Accuracy ceiling |
|---|---|---|---|
| **Clinical** | diabetes, heart, kidney, liver, hypertension, stroke | Validated formulas (ADA, CKD‑EPI, Framingham, NAFLD‑FS, ACC/AHA, CHA₂DS₂‑VASc) | **Exact** — deterministic, 100% faithful to the formula |
| **Signal** | parkinsons, sleep‑apnea | Rule scores (STOP‑BANG, voice features) | **Exact** — deterministic |
| **Lab report** | the Report Analyzer | Reference‑range flagging (printed range, else standard) | **Exact on parsed inputs**; **measured** extraction/flags on gold corpus — see [`report-reading-accuracy.md`](report-reading-accuracy.md) |
| **Imaging** | brain‑tumor, pneumonia, TB, COVID, skin, retinopathy, glaucoma, cataract, breast, lung, fracture, alzheimers | ML classifier (sklearn HOG+hist / HF / Flask) | **Measured, NOT 100%** |

> Medical‑image AI cannot reach 100% — claiming it would be dishonest and unsafe.
> When no model is loaded, the imaging pipeline returns a clearly‑labeled
> non‑diagnostic **stub** (brightness/contrast heuristic), never a real diagnosis.

## Measure the deterministic paths (should be 100%)

```bash
npm run test:disease-accuracy   # asserts formula bands for known inputs
npm run eval:disease            # per-disease report card (clinical + lab)
npm run test:report-accuracy    # lab reference-range flagging + inference
npm run report:score            # synthetic gold: extraction / flags / disease P-R
npm run report:score:gate       # CI gate on holdout extraction + flags
```

Formula / `interpretRow` paths are exact by construction given parsed inputs.
Parser recall on varied layouts is **measured** on the labeled corpus (train/holdout);
disease inference precision/recall is reported separately. Full policy:
[`report-reading-accuracy.md`](report-reading-accuracy.md).

## Measure imaging (honest, model‑bounded)

One command runs download → holdout split → transfer train → held-out eval:

```bash
SLUG=cataract bash ml/scripts/run_imaging_pipeline.sh
```

Or step by step:

```bash
python ml/scripts/download_imaging_datasets.py --slug cataract --max-per-class 1200
python ml/scripts/split_imaging_holdout.py --slug cataract --frac 0.2   # MOVES files out of train
python ml/scripts/train_imaging_transfer.py --slug cataract --epochs 8
python ml/scripts/eval_imaging.py --slug cataract --test-root data/imaging-test
```

`eval_imaging.py` writes `data/imaging/<slug>/metrics.json` (accuracy, precision,
recall, confusion, and a `model` field naming the artifact that produced them). It
prefers the TorchScript export from `train_imaging_transfer.py` and only falls back
to the legacy HOG+sklearn pipeline when no TorchScript model exists.

### The source-fingerprint trap (read before quoting any imaging number)

Most public "disease vs normal" collections are merges of separate archives: positives
from one dataset, normals from another. A CNN then scores near-perfectly by recognising
resolution or compression, not pathology. `check_shortcut_leakage.py` measures this by
training a decision tree on **metadata only** (width, height, greyscale flag, byte size):

```bash
python ml/scripts/check_shortcut_leakage.py
```

`eval_imaging.py` runs the same check and prints it as the `meta` column beside every
accuracy, flagging the row `SUSPECT` when metadata alone explains the score. Current
state: `tuberculosis` scores 96.8% but metadata alone scores 99.7% — every TB image is
512×512 and normals are mostly 232×232, so that model detects the archive, not the
disease. `cataract` scores 96.6% against an 88.4% metadata baseline, so it has some real
signal but 96.6% is not a clean detection rate. `lung-cancer` is the first clean
measurement: 96.5% held-out on LC25000 histopathology tiles (adenocarcinoma vs benign)
against a 50% geometry / 62.7% byte-size baseline — that gap is tissue signal, not
provenance. It is not a chest-CT nodule reader; the product slug said CT until this
run. `brain-tumor`, `covid-19`, `pneumonia`, `breast-cancer`, and
`diabetic-retinopathy` are all flagged suspect on the data on disk;
`alzheimers`, `bone-fracture`, `glaucoma`, and `skin-cancer` are clean.

The fix is data, not code: positives and negatives must come from the same archive and
imaging protocol. Until then these slugs stay flagged in
`data/imaging-test/metrics-summary.json`.

### What keeps these numbers honest

- The holdout split **moves** images; the trainer globs everything left in the train
  tree, so copying would leak the test set into training.
- Synthetic placeholder images are off unless `--allow-synthetic` is passed. A short
  download leaves the tree short instead of fabricating data.
- Multi-class sources set `"strictLabels": true` so unlisted classes are dropped
  rather than swept into the positive class by the numeric fallback.
- One-class-per-shard sources set `"maxPerLabel"` so the first positive shard cannot
  fill the class cap and hide a sibling label (this run's lung-cancer set is
  adenocarcinoma-only for that reason).
- Positives and negatives come from the same dataset, so accuracy cannot come from
  the model recognising which source an image came from.

### Verifying a dataset before configuring it

```bash
python ml/scripts/find_imaging_datasets.py "cataract"          # search + classify repos
python ml/scripts/find_imaging_datasets.py --inspect <repo-id> # columns + label counts
```

Class names come from the `dataset_info` block of the repo README. Current verified
sources: cataract = `nks9/NKS_EYE_DISEASE_CLASSIFICATION` (label 0 cataract vs 3
normal), lung-cancer = `Alwaly/Lung_and_Colon_Cancer` (`lung_aca` vs `lung_bnt` in
this run; `lung_scc` is configured with `maxPerLabel` so a clean re-download includes
both carcinomas; colon shards skipped by remote label peek), tuberculosis =
`fahmiaziz/pneumonia-covid-tuberculosis` (label 3 TB vs 0 normal).

Measured status per slug: `data/imaging-test/metrics-summary.json`. Slugs without a
measured run are marked `unevaluated` rather than given a placeholder number.

### Improving imaging accuracy
- Train on more labeled data per class (`download_imaging_datasets.py`).
- Retrain with `npm run imaging:pipeline`; a model is served only when
  `data/imaging-test/metrics-summary.json` marks it servable (held-out, not
  explained by image metadata) and the sidecar serves the evaluated file
  (`IMAGING_ML_URL`, `Dockerfile.imaging-ml`).

## Why clinical/lab can be exact but imaging can't
Clinical/signal/lab decisions are **closed‑form**: given the inputs, the
guideline defines exactly one answer, so we implement that formula and assert it.
Imaging is a **statistical** classification of pixels — there is irreducible
error, so the right goal is *measure and maximize*, with the stub clearly flagged
as non‑diagnostic in the UI.

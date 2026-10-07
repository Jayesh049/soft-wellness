# Disease detection: accuracy and how it is measured

This project covers 20 diseases in three families. **Accuracy means different
things for each**, and it is important to be honest about it.

## TL;DR

| Family | Diseases | How it decides | Accuracy |
|---|---|---|---|
| **Clinical** | diabetes, heart, kidney, liver, hypertension, stroke | Published formulas (ADA, CKD-EPI, Framingham, NAFLD-FS, ACC/AHA, CHA₂DS₂-VASc) | **Exact**: deterministic and faithful to the formula; reported as implementation tests, not as an accuracy |
| **Signal** | parkinsons, sleep-apnea | Rule scores (STOP-BANG, voice features) | **Exact**: deterministic |
| **Lab report** | the Report Analyzer | Reference-range flagging (printed range, else standard) | **Exact on parsed inputs**; extraction and flags are **measured** on a gold corpus, see [`report-reading-accuracy.md`](report-reading-accuracy.md) |
| **Imaging** | brain-tumor, pneumonia, TB, COVID, skin, retinopathy, glaucoma, cataract, breast, lung, fracture, alzheimers | A transfer-learned CNN exported to TorchScript and served by the imaging sidecar (`ml/serve_imaging/app.py`) | **Measured on held-out images, never 100%**, and shown only for a model that passes the serving gate |

> Medical-image AI cannot reach 100%; claiming it would be dishonest and unsafe.
> When an imaging model is not served, a prediction request answers
> `503 model_unavailable` with the reason. There is no stub and no fallback guess.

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

## Imaging: where the numbers are

Every imaging number comes from one file, `data/imaging-test/metrics-summary.json`,
built by `ml/scripts/build_metrics_summary.py` from the held-out evaluation. The API,
the disease pages and the Trust Center read it at runtime. This page does not copy
numbers from it, because a copy goes stale as soon as a model is re-evaluated. Each
row has `status`, `servable` and `notServedReason`; a row that is not servable keeps
its measured numbers for audit only, and the app shows none of them.

After Phase 4a (2026-10-07) only skin-cancer answers. alzheimers, bone-fracture,
lung-cancer and breast-cancer are withdrawn until they are retrained (wrong labels,
inverted labels, a test set that was not independent, segmentation masks in the
data); cataract, glaucoma, pneumonia and tuberculosis are not served because of
shortcut leakage; brain-tumor, covid-19 and diabetic-retinopathy have no model.
Phase 4b rebuilds the data and Phase 4c retrains. The summary and `CHANGELOG.md`
have the details.

### The serving gate

A model answers only when all of these hold. `build_metrics_summary.py` decides,
and `src/diseases/evaluation.ts` and the sidecar check again:

1. It was measured on its hold-out (`data/imaging-test/<slug>`), and every metric in
   its `metrics.json` agrees with a recompute from its `predictions.csv`.
2. The `model.torchscript` and `torch-meta.json` on disk are the files that were
   evaluated (`artifactSha256`, `metaSha256`), and the threshold in `metrics.json`
   is the one in `torch-meta.json`, which the sidecar decides with.
3. It is not withdrawn (a `withdrawn` entry in `ml/scripts/imaging_disease_config.json`).
4. The shortcut-leakage verdict is `ok` or `bytes-signal`.
5. The duplicate check is `ok`, with zero hold-out images byte-identical to a
   training image, run on the evaluated hold-out and on the images the model was
   trained on.

`notServedReason` names the condition that failed: `withdrawn`, `no-model`,
`not-evaluated`, `stale`, `leakage` or `duplicates`. Each has a fixed sentence the
app shows instead of a number.

### What is measured

`eval_imaging.py` runs the served file on every held-out image and writes
`data/imaging-test/<slug>/metrics.json` and `predictions.csv` (path, file SHA-256,
label, probability), both tracked in git:

- accuracy and n, with a Wilson 95% interval from the exact counts;
- AUROC (ties by average ranks) with a stratified bootstrap 95% interval (2000
  resamples, seed 20261007);
- sensitivity and specificity, each with a Wilson 95% interval;
- calibration: the Brier score and the expected calibration error (10 equal-width bins);
- the decision threshold from `torch-meta.json`;
- the metadata-only baseline and leakage verdict (below);
- the hashes that bind the numbers: `artifactSha256`, `metaSha256` and
  `testManifestSha256` (every hold-out image's path, SHA-256 and label).

An image that cannot be opened stops the run; nothing is skipped silently. CI's
`build_metrics_summary.py --check` recomputes the metrics from `predictions.csv`, so a
hand-edited `metrics.json` fails it. The metadata baseline needs the images, which
are not in git, so it is taken from the evaluation run as written.

`validation.auc` in a new model's `torch-meta.json` (`heldOut.valAuc` in the current
models) comes from a validation split of the training images that also chose the
epoch and the threshold. It is not a held-out score and is never shown.

### Run it

```bash
npm run imaging:setup                                      # Python requirements, torch included
SLUG=cataract bash ml/scripts/run_imaging_pipeline.sh      # download, split, train to staging, evaluate, checks, summary
SKIP_TRAIN=1 SLUG=cataract bash ml/scripts/run_imaging_pipeline.sh   # evaluate the served model only; no download, no re-split
```

Or step by step:

```bash
python ml/scripts/download_imaging_datasets.py --slug cataract --max-per-class 1200
python ml/scripts/split_imaging_holdout.py --slug cataract --frac 0.2   # MOVES files out of train
python ml/scripts/train_imaging_transfer.py --slug cataract --epochs 8  # writes ml/artifacts/imaging-staging/cataract/
# promote: copy model.torchscript and torch-meta.json into ml/artifacts/imaging/cataract/, then
python ml/scripts/eval_imaging.py --test-root data/imaging-test --slug cataract
python ml/scripts/check_duplicate_leakage.py --slug cataract
python ml/scripts/build_metrics_summary.py                # --check verifies without writing
```

The pipeline carves 20% (`HOLDOUT_FRAC`, default 0.2); `split_imaging_holdout.py`
on its own defaults to 15%, so pass `--frac 0.2`. The trainer never writes over the
served files: a staged model answers only after it is promoted, evaluated and
checked, and until then the summary marks it stale. The tests for all of this are in
`ml/tests` (`npm run imaging:test`).

### The source-fingerprint trap (read before quoting any imaging number)

Most public "disease vs normal" collections are merges of separate archives: positives
from one dataset, normals from another. A CNN then scores near-perfectly by recognising
resolution or compression, not pathology. `check_shortcut_leakage.py` measures this by
training a decision tree on **metadata only** (width, height, aspect, greyscale flag,
then byte size):

```bash
python ml/scripts/check_shortcut_leakage.py            # --gate exits 1 unless ok or bytes-signal
```

`eval_imaging.py` runs the same check on the hold-out and records it as
`metadataOnlyAccuracy` and a verdict; the trainer records the same check on the
training images in `torch-meta.json`. The summary takes the worse of the two:
`suspect` when geometry alone separates the classes, `bytes-signal` when only byte
size does (plausible content signal on a single-source set), `ok` when metadata
carries little class signal, and `invalid` when the held-out metadata baseline
reaches the model's own accuracy or comes within 0.02 of it. Only `ok` and `bytes-signal` can be served.
Which slugs fail, and by how much, is in the summary.

The fix is data, not code: positives and negatives must come from the same archive
and imaging protocol, which is what Phase 4b rebuilds.

### Duplicates across the split

`check_duplicate_leakage.py` writes `data/imaging-test/<slug>/duplicates.json`. It
counts hold-out images that are byte-identical to a training image (any one makes
the verdict `leaking`) and measures near-duplicates with a 256-bit average hash
over flips and 90-degree rotations, against a base rate measured inside the
hold-out. When the hash cannot tell look-alikes apart the verdict is `inconclusive`,
which is not a pass. A copy rotated by another angle or cropped hard is missed;
Phase 4b replaces the hash.

### What keeps these numbers honest

- The holdout split **moves** images; the trainer globs everything left in the train
  tree, so copying would leak the test set into training. A file name is never on
  both sides.
- Synthetic placeholder images are off unless `--allow-synthetic` is passed. A short
  download leaves the tree short instead of fabricating data.
- Multi-class sources set `"strictLabels": true` so unlisted classes are dropped
  rather than swept into the positive class by the numeric fallback.
- One-class-per-shard sources set `"maxPerLabel"` so the first positive shard cannot
  fill the class cap and hide a sibling label.
- A label mapping is only as good as the dataset card behind it. The Phase 4 survey
  found two mappings that contradict their cards (alzheimers and bone-fracture); the config's
  `labelAudit` notes record what each card says, and Phase 4b rebuilds both.
- Nothing retrains against the hold-out: the scripts that retrained until the
  hold-out score reached a target were removed in Phase 4a.

### Verifying a dataset before configuring it

```bash
python ml/scripts/find_imaging_datasets.py "cataract"          # search + classify repos
python ml/scripts/find_imaging_datasets.py --inspect <repo-id> # columns + label counts
```

Class names come from the `dataset_info` block of the repo README; check them against
the dataset card before trusting a numeric label. Sources, label mappings and the
licence recorded for each are in `ml/scripts/imaging_disease_config.json`.

## Why clinical/lab can be exact but imaging can't

Clinical/signal/lab decisions are **closed-form**: given the inputs, the
guideline defines exactly one answer, so we implement that formula and assert it.
Imaging is a **statistical** classification of pixels. There is irreducible
error, so the right goal is to *measure and report it honestly*, and to refuse to
answer when the measurement cannot be trusted.

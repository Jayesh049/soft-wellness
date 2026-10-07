# Imaging training data (12 diseases)

## Quick start

```powershell
npm run imaging:setup       # download, training and evaluation requirements (torch included)
npm run imaging:pipeline    # every slug: download, split, train to staging, evaluate, checks, summary
npm run dev
```

To re-evaluate the models that are served now without touching their data, run
`SKIP_TRAIN=1 bash ml/scripts/run_imaging_pipeline.sh` (Git Bash); it skips the
download, the split and the training.

Upload an image on `/diseases/<slug>`. The sidecar serves `ml/artifacts/imaging/<slug>/model.torchscript` only when `data/imaging-test/metrics-summary.json` marks it servable; otherwise the page says why and the API answers `503 model_unavailable`.

## Folder layout

```
data/imaging/<slug>/positive/*.jpg   # disease / finding present
data/imaging/<slug>/negative/*.jpg   # normal / absent
```

Images may also be PNG. No image here is tracked by git. Keep only images in these
folders: the untracked `metrics.json` copies that used to sit here had no hashes and
were removed in Phase 4a (the evaluated ones are in `data/imaging-test/<slug>/`).

| Slug | Modality |
|------|----------|
| brain-tumor | MRI |
| covid-19 | Chest X-ray |
| skin-cancer | Skin photo |
| diabetic-retinopathy | Fundus |
| glaucoma | Fundus |
| cataract | Fundus (cataract vs normal; never diabetic-retinopathy images) |
| breast-cancer | Breast ultrasound |
| lung-cancer | Lung histopathology (carcinoma vs benign lung tissue; never pneumonia X-rays) |
| tuberculosis | Chest X-ray (TB vs normal; pneumonia and covid excluded) |
| bone-fracture | X-ray |
| alzheimers | Brain MRI |
| pneumonia | Chest X-ray |

## Download sources

Configured in `ml/scripts/imaging_disease_config.json`:

- **hf_snapshot**: Hugging Face dataset files, labelled by folder or filename
- **hf_parquet**: Hugging Face parquet shards with an image column and a label column
- **hf_labeled_csv** / **hf_yolo** / **url_zip**: other public layouts

Each source records a `licence` and `licenceNote`. Only `Falah/Alzheimer_MRI`
(apache-2.0) is recorded so far; Phase 4b reads the rest from the dataset cards.

Before adding a dataset id, verify it with:

```powershell
python ml/scripts/find_imaging_datasets.py "cataract"          # search + classify
python ml/scripts/find_imaging_datasets.py --inspect <repo-id> # columns + label counts
```

This exists because a plausible-looking id is often a Kaggle slug that does not
resolve on the Hub, and because some repos are positives-only or carry labels that
do not encode the disease. Read the class names out of the repo README's
`dataset_info` block rather than assuming an ordering, and check them against the
dataset card. Two current mappings contradict their cards, and the models trained on
them are withdrawn: in `Falah/Alzheimer_MRI` label 0 means Mild Demented but is used
as the healthy class, and in `Hemg/bone-fracture-detection` label 0 means fractured
but is used as no fracture. The config's `labelAudit` notes record this; Phase 4b
rebuilds both with the cards' mappings.

### Multi-class sources need `strictLabels`

Most of these datasets have more than two classes. Set `"strictLabels": true` so only
the listed label values are kept. Without it, `label_to_class` falls back to "any
number >= 1 is positive", which on `{0 cataract, 1 diabetic_retinopathy, 2 glaucoma,
3 normal}` would file the two unrelated diseases as cataract positives.

Keep positives and negatives from the *same* source. Pairing one dataset's positives
with another's normals lets the model learn the source (scanner, resolution, padding)
instead of the disease and reports high accuracy for the wrong reason.

Check what the images are, not only their labels: the breast-cancer source mixes
segmentation masks in with the ultrasound scans (391 of its 1,038 images), which is
one reason that model is withdrawn.

## Accuracy expectations

- **Clinical use**: not validated; educational and decision support only.
- Synthetic placeholder images are **off by default**. `--allow-synthetic` exists only
  to smoke-test the pipeline; a model trained on them reports accuracy on generated
  noise. If a download comes up short the tree is left short.

Report **held-out** numbers only. Evaluating against this folder is in-sample and
flatters the model; `eval_imaging.py` prints such a run but never writes it.

```powershell
npm run imaging:split -- --slug cataract --frac 0.2          # MOVES 20% of each class into data/imaging-test
npm run imaging:train:transfer -- --slug cataract            # writes ml/artifacts/imaging-staging/cataract/
npm run imaging:eval:holdout -- --slug cataract              # evaluates the served model in ml/artifacts/imaging/
npm run imaging:duplicates -- --slug cataract                # writes data/imaging-test/cataract/duplicates.json
npm run imaging:summary                                      # rebuilds data/imaging-test/metrics-summary.json
```

The holdout step **moves** files rather than copying them; the trainer globs whatever
is left under `data/imaging/<slug>/`, so a copied holdout would still be trained on.
The current hold-outs were carved with 0.2, the pipeline's `HOLDOUT_FRAC` default;
`split_imaging_holdout.py` on its own defaults to 0.15, so pass `--frac 0.2`. Never
re-split a slug whose model is served; `SKIP_TRAIN=1` (above) evaluates the served
models without re-splitting.

The trainer never writes over a served model. A staged model answers only after its
two files are copied into `ml/artifacts/imaging/<slug>/`, it is evaluated, its
duplicates are checked and the summary is rebuilt; until then the summary marks it
stale.

Always check for source fingerprinting before quoting a score:

```powershell
python ml/scripts/check_shortcut_leakage.py
```

It reports the accuracy reachable from image metadata alone (size, greyscale, bytes).
If that is close to the model's accuracy, the classes came from different archives and
the model is separating sources rather than reading pathology. `eval_imaging.py`
records this as `metadataOnlyAccuracy` and a verdict, and the summary does not serve
a `suspect` or `invalid` model.

Measured results, and why each model does or does not answer, live in
`data/imaging-test/metrics-summary.json`. This README does not copy numbers from it.

## Manual data

Copy de-identified images into `positive/` or `negative/`, then:

```powershell
npm run imaging:train:transfer -- --slug brain-tumor
```

## Python env

- Works on Python 3.14. Parquet is read through **polars**, which has its own Rust
  reader (`pyarrow` has no 3.14 wheel and its source build needs cmake + MSVC).
  `pandas` + `pyarrow` are still used when present (`ml/requirements-imaging-parquet.txt`).
- Avoid `datasets.load_dataset` on 3.14; the download script uses `huggingface_hub` directly.
- `npm run imaging:setup` installs the download, training and evaluation requirements (torch included); `npm run imaging:setup:dev` adds the test requirements (`npm run imaging:test`).
- Env: `IMAGING_ML_URL` points the API at the sidecar; nothing runs Python from the API process.

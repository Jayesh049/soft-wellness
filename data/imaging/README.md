# Imaging training data (10 diseases)

## Quick start

```powershell
npm run train:imaging:setup
npm run train:imaging:download
npm run train:imaging
npm run dev
```

Upload an image on `/diseases/<slug>` — the sidecar serves `ml/artifacts/imaging/<slug>/model.torchscript` when `data/imaging-test/metrics-summary.json` marks it servable.

## Folder layout

```
data/imaging/<slug>/positive/*.jpg   # disease / finding present
data/imaging/<slug>/negative/*.jpg   # normal / absent
```

| Slug | Modality |
|------|----------|
| brain-tumor | MRI |
| covid-19 | Chest X-ray |
| skin-cancer | Skin photo |
| diabetic-retinopathy | Fundus |
| glaucoma | Fundus |
| cataract | Fundus (cataract vs normal; never diabetic-retinopathy images) |
| breast-cancer | Mammogram |
| lung-cancer | Lung histopathology (carcinoma vs benign lung tissue; never pneumonia X-rays) |
| tuberculosis | Chest X-ray (TB vs normal; pneumonia and covid excluded) |
| bone-fracture | X-ray |
| alzheimers | Brain MRI |
| pneumonia | Chest X-ray |

## Download sources

Configured in `ml/scripts/imaging_disease_config.json`:

- **hf_snapshot** — Hugging Face dataset files, labelled by folder or filename
- **hf_parquet** — Hugging Face parquet shards with an image column and a label column
- **hf_labeled_csv** / **hf_yolo** / **url_zip** — other public layouts

Before adding a dataset id, verify it with:

```powershell
python ml/scripts/find_imaging_datasets.py "cataract"          # search + classify
python ml/scripts/find_imaging_datasets.py --inspect <repo-id> # columns + label counts
```

This exists because a plausible-looking id is often a Kaggle slug that does not
resolve on the Hub, and because some repos are positives-only or carry labels that
do not encode the disease. Read the class names out of the repo README's
`dataset_info` block rather than assuming an ordering.

### Multi-class sources need `strictLabels`

Most of these datasets have more than two classes. Set `"strictLabels": true` so only
the listed label values are kept. Without it, `label_to_class` falls back to "any
number >= 1 is positive", which on `{0 cataract, 1 diabetic_retinopathy, 2 glaucoma,
3 normal}` would file the two unrelated diseases as cataract positives.

Keep positives and negatives from the *same* source. Pairing one dataset's positives
with another's normals lets the model learn the source (scanner, resolution, padding)
instead of the disease and reports high accuracy for the wrong reason.

## Accuracy expectations

- **Clinical use**: not validated — educational / decision-support only.
- Synthetic placeholder images are **off by default**. `--allow-synthetic` exists only
  to smoke-test the pipeline; a model trained on them reports accuracy on generated
  noise. If a download comes up short the tree is left short.

Report **held-out** numbers only. Evaluating against this folder is in-sample and
flatters the model:

```powershell
npm run train:imaging:transfer -- --slug cataract   # pretrained backbone
npm run train:imaging:holdout                       # MOVES 15% into data/imaging-test
npm run eval:imaging -- --test-root data/imaging-test
```

The holdout step **moves** files rather than copying them; the trainer globs whatever
is left under `data/imaging/<slug>/`, so a copied holdout would still be trained on.

Always check for source fingerprinting before quoting a score:

```powershell
python ml/scripts/check_shortcut_leakage.py
```

It reports the accuracy reachable from image metadata alone (size, greyscale, bytes).
If that is close to the model's accuracy, the classes came from different archives and
the model is separating sources rather than reading pathology. `eval_imaging.py` prints
this as the `meta` column and marks such rows `SUSPECT`.

Measured results live in `data/imaging-test/metrics-summary.json`. `lung-cancer` is the
first uncontaminated number: 96.5% held-out (100% precision, 92.9% recall, n=480)
against a 50% geometry / 62.7% byte-size baseline, on single-source LC25000
histopathology tiles (adenocarcinoma vs benign — not chest CT). `tuberculosis` (96.8%
vs 99.7% metadata) and `cataract` (96.6% vs 88.4%) stay flagged. Every other slug is
`unevaluated` rather than given a placeholder figure.

## Manual data

Copy de-identified images into `positive/` or `negative/`, then:

```powershell
npm run train:imaging -- --slug brain-tumor
```

## Python env

- Works on Python 3.14. Parquet is read through **polars**, which has its own Rust
  reader — `pyarrow` has no 3.14 wheel and its source build needs cmake + MSVC.
  `pandas` + `pyarrow` are still used when present (`ml/requirements-imaging-parquet.txt`).
- Avoid `datasets.load_dataset` on 3.14; the download script uses `huggingface_hub` directly.
- `npm run imaging:setup` installs the download, training and evaluation requirements (torch included).
- Env: `IMAGING_ML_URL` points the API at the sidecar; nothing runs Python from the API process.

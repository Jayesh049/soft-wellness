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

```bash
# 1. get labeled images per disease (≥5/class)
python ml/scripts/download_imaging_datasets.py        # all configured slugs
# 2. train the per-disease classifiers
npm run train:imaging
# 3. measure accuracy + confusion matrix per disease
npm run eval:imaging                                  # in-sample (optimistic)
python ml/scripts/eval_imaging.py --test-root data/imaging-test   # held-out (honest)
```

`eval_imaging.py` writes `data/imaging/<slug>/metrics.json` (accuracy, precision,
recall, confusion). For an honest number, evaluate on a **held‑out** folder the
model never trained on (`--test-root`).

### Improving imaging accuracy
- Train on more labeled data per class (`download_imaging_datasets.py`).
- Use a pretrained model: set `HF_API_TOKEN` (e.g. pneumonia ViT) — see
  `src/diseases/predictors/*HF.ts`.
- Run the Python ML sidecar and point the server at it via `DISEASE_ML_URL`
  (`Dockerfile.disease-ml`, `ml/flask_disease/`).

## Why clinical/lab can be exact but imaging can't
Clinical/signal/lab decisions are **closed‑form**: given the inputs, the
guideline defines exactly one answer, so we implement that formula and assert it.
Imaging is a **statistical** classification of pixels — there is irreducible
error, so the right goal is *measure and maximize*, with the stub clearly flagged
as non‑diagnostic in the UI.

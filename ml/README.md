# Python ML: imaging models, disease Wikipedia ETL, criticality demo

This folder holds three separate things: the imaging models (training, evaluation,
the serving gate and the sidecar), the disease Wikipedia ETL with its criticality
demo model, and the Flask disease-corpus service.

## Imaging models

Twelve imaging diseases share one pipeline. The code is here; the images are not in
git (`data/imaging/<slug>/` for training, `data/imaging-test/<slug>/` for the hold-out).

| Path | What it is |
|---|---|
| `scripts/imaging_disease_config.json` | Sources, label mappings, `withdrawn` entries, `labelAudit` notes, licences and the `legacyTrainingManifest` pins |
| `scripts/download_imaging_datasets.py` | Downloads into `data/imaging/<slug>/{positive,negative}` (`npm run imaging:download`) |
| `scripts/split_imaging_holdout.py` | Moves a hold-out into `data/imaging-test/<slug>/` (pass `--frac 0.2`; its own default is 0.15) |
| `scripts/train_imaging_transfer.py` | Fine-tunes a torchvision backbone and writes `artifacts/imaging-staging/<slug>/`, never the served folder |
| `scripts/eval_imaging.py` | Evaluates the served model on the hold-out (or `--staged`, a staged one); writes `metrics.json` and `predictions.csv` |
| `scripts/training_settings.py`, `scripts/check_staged_gate.py`, `scripts/write_model_card.py`, `scripts/promote_staged_model.py` | Phase 4c: fixed settings, the gate, model cards and promotion (below) |
| `scripts/check_shortcut_leakage.py` | Metadata-only baseline (`--gate` exits 1 unless `ok` or `bytes-signal`) |
| `scripts/check_duplicate_leakage.py` | Byte-identical and near-duplicate check across the split; writes `duplicates.json` (`--gate`) |
| `scripts/build_metrics_summary.py` | The serving gate; writes `data/imaging-test/metrics-summary.json` (`--check` verifies without writing, and CI runs it) |
| `scripts/imaging_metrics.py`, `scripts/imaging_common.py` | Shared metrics (AUROC, Wilson, Brier, ECE, bootstrap), manifest and meta hashes, image helpers |
| `scripts/run_imaging_pipeline.sh` | All of the above in order (`npm run imaging:pipeline`; `SKIP_TRAIN=1` evaluates the served models without downloading or re-splitting) |
| `serve_imaging/app.py` | The sidecar (port 8091) that serves `artifacts/imaging/<slug>/model.torchscript` |
| `tests/` | pytest suite for all of the above (`npm run imaging:test`) |

The served files are `artifacts/imaging/<slug>/model.torchscript` and
`torch-meta.json`. For the folder layout, promoting a staged model is a manual copy,
followed by `eval_imaging.py`, `check_duplicate_leakage.py` and
`build_metrics_summary.py`; until all three have run the summary marks it stale and
it does not answer.

### Phase 4c: rebuilt datasets (split layout)

A model trained on a rebuilt dataset (`split.csv` under the data root,
`C:\SoftWellnessData`) reaches the app only through these steps, per slug:

| Step | Command | Writes |
|---|---|---|
| Settings and time estimate | `python ml/scripts/training_settings.py --slug <slug>` | nothing |
| Train (one run per slug) | `python ml/scripts/train_imaging_transfer.py --slug <slug> --layout split` | `artifacts/imaging-staging/<slug>/`, `datasets/training-runs.jsonl` |
| Hold-out evaluation | `python ml/scripts/eval_imaging.py --staged --slug <slug>` | `artifacts/imaging-staging/<slug>/eval/` |
| Gate | `python ml/scripts/check_staged_gate.py --slug <slug>` | `artifacts/imaging-staging/<slug>/gate.json` |
| Model card | `python ml/scripts/write_model_card.py --slug <slug>` | `docs/model-cards/<slug>.md` |
| Promotion (only when the gate passes) | `python ml/scripts/promote_staged_model.py <slug>` | `artifacts/imaging/<slug>/`, `data/imaging-test/<slug>/`, the config, the summary, the card |

The settings are fixed in `datasets/training-settings.json` (`scripts/training_settings.py`
resolves them; the trainer refuses hyperparameters on the command line), the page
wording in `datasets/task-wording.json`. The hold-out is never read by the trainer.
New model files go through Git LFS (`.gitattributes`); the models committed before
Phase 4c stay plain blobs until their slug is promoted. Details: the docstrings of the
scripts above and [`../docs/model-cards/README.md`](../docs/model-cards/README.md).

`data/imaging-test/metrics-summary.json` is the only source of imaging numbers, and
only a row with `servable: true` answers. What is measured and how the gate decides:
[`../docs/disease-accuracy.md`](../docs/disease-accuracy.md). The data and its
sources: [`../data/imaging/README.md`](../data/imaging/README.md).

Setup: `npm run imaging:setup` installs the download, training and evaluation
requirements (torch included); `npm run imaging:setup:dev` installs the exact test
pins in `requirements-imaging-dev.txt`, which CI's `ml-tests` job uses on Python 3.12.

## Disease Wikipedia ETL + criticality demo model

Educational pipeline: fetches English Wikipedia summaries and selected sections for each disease **`slug`** in [`config/diseases.json`](config/diseases.json) (aligned with [`../src/diseases/registry.ts`](../src/diseases/registry.ts)), inserts into Postgres tables defined in [`../prisma/schema.prisma`](../prisma/schema.prisma), then optionally trains a small sklearn regressor on the stored text + metadata.

**Not for clinical decisions.** Content is from Wikipedia and heuristics; verify with qualified professionals.

## Flask disease corpus ML (sidecar)

Per-disease PDF/image ingest, DB-backed `formulaKey` (sklearn pipeline), train/predict over HTTP — see [`flask_disease/README.md`](flask_disease/README.md). Node MCP tools `disease_corpus_ml_*` require `DISEASE_ML_URL`.

## Prerequisites

- Python **3.11–3.13** recommended on **Windows** for `scikit-learn` wheels. Python **3.14** is OK for the **ETL** stack (`psycopg[binary]` needs **≥3.2.10** for wheels — see `requirements-etl.txt`).
- `DATABASE_URL` pointing at Postgres (same as Prisma), e.g. in repo-root `.env`
- Applied migration: `npm run db:migrate:deploy` (includes `20260512120000_disease_web_knowledge` and `20260512140000_disease_corpus_ml`)

## Wikimedia policy

Set a descriptive **User-Agent** (default in scripts includes project name). See [Wikimedia User-Agent policy](https://meta.wikimedia.org/wiki/User-Agent_policy). Scripts sleep ~350ms between requests to reduce load.

## Install

```bash
cd ml
python -m venv .venv
.venv\Scripts\activate   # Windows
# source .venv/bin/activate  # Linux/macOS
```

**ETL only** (no `scikit-learn` — avoids Windows compile errors):

```bash
pip install -r requirements-etl.txt
```

**Full stack** (ETL + training; needs compatible wheels for your Python):

```bash
pip install -r requirements.txt
```

If `scikit-learn` still tries to compile, stay on **`requirements-etl.txt`** for `fetch_and_insert.py`, and run training on Linux/CI or after installing [Build Tools for Visual Studio](https://visualstudio.microsoft.com/visual-cpp-build-tools/) with the C++ workload.

## Where the disease data lives

1. **Database (source of truth)** — After `fetch_and_insert.py`, rows are in Postgres:
   - `DiseaseWebInfo` (one row per `slug`: Wikipedia summary + metadata)
   - `DiseaseSpecialistInfo`, `DiseaseYogaPranayamInfo` (many rows per `slug`)
   - `DiseaseCriticalityProfile` (one row per `slug`)

2. **Optional files on disk** — Folder [`diseases/`](diseases/) can hold JSON exports (not committed by default). Generate with:

```bash
python ml/scripts/export_diseases_to_json.py
```

This writes `ml/diseases/{slug}.json` for every slug in `config/diseases.json` plus `ml/diseases/index.json`.

## Run ETL (fetch + insert)

From repo root (so `.env` resolves):

```bash
python ml/scripts/fetch_and_insert.py
```

Optional env:

- `WIKI_USER_AGENT` — override HTTP User-Agent string
- `ETL_SLEEP_SEC` — default `0.35` between Wikipedia calls

## Train demo criticality regressor

Requires ETL run first:

```bash
python ml/scripts/train_criticality.py
```

Writes `ml/artifacts/criticality_model.joblib` and `ml/artifacts/metrics.json` (ignored by git).

## Tables

| Prisma model | Purpose |
|--------------|---------|
| `DiseaseWebInfo` | One row per slug: summary + Wikipedia title + optional `sectionsJson` |
| `DiseaseSpecialistInfo` | Care-pathway bullets from Treatment/Management-style sections |
| `DiseaseYogaPranayamInfo` | Lifestyle/yoga/pranayama snippets or conservative templates |
| `DiseaseCriticalityProfile` | Single heuristic score 0–100 per slug + rationale |
| `DiseaseTrainingAsset` | Ingested PDF/image metadata + `extractedText` + optional `trainingLabel` |
| `DiseaseFunctionalityConfig` | `formulaKey` + `hyperparams` per `(diseaseSlug, functionality)` |
| `DiseaseTrainedModel` | Versioned joblib pointer + metrics |

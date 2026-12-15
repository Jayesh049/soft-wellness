# Public copy

This repository is the public copy of a private working repository. One edit made for the public copy changes recorded hashes, so it is written down here.

## The edit

Four promoted imaging models (brain-tumor, breast-cancer, lung-cancer and bone-fracture) record where their pretrained weights were cached, in `trainingSettings.weights.where` of `ml/artifacts/imaging/<slug>/torch-meta.json`. That path named the local Windows account of the training machine. The public copy replaces the account name with `user`, here and in the same text in `ml/datasets/training-settings.json`.

Nothing else in those files differs. The model weights, decision thresholds, preprocessing, labels and stored predictions are the same bytes as in the private repository. The edited text is provenance only: no code that serves or evaluates a model reads it.

## What the edit broke, and the fix (2026-12-15)

Each `metrics.json` records the SHA-256 of the `torch-meta.json` it was evaluated with, and CI checks that the file on disk still has that hash, so a model is never served with metadata it was not evaluated with. After the edit the four hashes no longer matched, and CI failed on `main`.

Evaluating again would only repeat the stored predictions, because the edited text is not read at inference. So the four evaluation records were bound to the public files instead:

| Model | `torch-meta.json` that was evaluated | `torch-meta.json` in this copy |
|---|---|---|
| brain-tumor | c2e9d2574fe1f8cbaa8330a54d9674571c1be406cf7b07d70498f6179fedbb08 | a63516f6689e6728a6a060a6984dfa4711350c94fbc95f973de62118411572dd |
| breast-cancer | 227eeeb7d733a69565fc23aa2462b15d1ce68d3cc458824b3c1eaa990df35d45 | 2d91760471d4c949a3362aa74db652558e77734a651de9482c3b62363fbaa15c |
| lung-cancer | 0ac0e9fb7e243ff7628941a196e6ff09dd99923c579ea39219a2177192e4be63 | 479b1217fae4b6f1d63ac0d9f2d1423f2c279bf278c1fd20f93acfda25eab71a |
| bone-fracture | 97a31e2bf3e7c13ebe03167deaf32cbf7f72ac00140b4c2438da6e531607d0ca | 8c2f0bf590a505154a5fc560677608582d3498a0e3c3afdf2569bdda8c48d4d2 |

Files changed by the re-binding, and nothing else in them:

- `data/imaging-test/<slug>/metrics.json`: `metaSha256`. No measured number changes.
- `data/imaging-test/brain-tumor/holdout-subsets.json` and `data/imaging-test/bone-fracture/holdout-subsets.json`: `binding.metaSha256` and the hash of `metrics.json` in `binding.inputs`.
- `data/imaging-test/metrics-summary.json`: written again by `python ml/scripts/build_metrics_summary.py`. Only `generatedAt` and the four `metaSha256` values change; all four models stay servable.
- `docs/model-cards/<slug>.md`: the Sources rows for `metrics.json` and `holdout-subsets.json`, plus a note under the table.

Kept as recorded at the time, so they will not recompute from the edited text:

- `trainingSettingsSha256` inside each `torch-meta.json`, and `ml/datasets/training-runs.jsonl`, written at training time.
- The model cards' rows for `ml/artifacts/imaging-staging/<slug>/torch-meta.json` and `ml/datasets/training-settings.json`, written at promotion.

## How to check

```bash
python ml/scripts/build_metrics_summary.py --check   # the summary matches every metrics.json and predictions.csv
npx tsx tests/test-evaluation.ts                     # every served model matches the files on disk
```

The change that made the re-binding moves hashes only; `git show` on it lists every line.

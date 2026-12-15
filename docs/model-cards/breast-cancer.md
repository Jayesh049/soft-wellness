# Model card: Benign vs malignant breast lesion (ultrasound) (breast-cancer)

**Served.** promoted on 2026-10-08T06:11:12+00:00; metrics-summary.json marks this exact file servable. The app answers with exactly this model.torchscript (SHA-256 7166d6ed6cd00fa81012dd6aaf3f072709fa2db1b25b35ea48bb14cec047f8c0).

Written by ml/scripts/write_model_card.py on 2026-10-08. Every number below names the file it was copied from; the Sources section lists those files with their SHA-256.

## Task

- Task: Biopsy-proven malignant vs benign breast lesion on an ultrasound image. (ml/datasets/breast-cancer.json task)
- About the task: There is no normal class: every image shows a lesion. All images come from one institution, the National Institute of Cancer in Rio de Janeiro, on four scanners (abstract of Gomez-Flores et al. 2024, doi 10.1002/mp.16812); PEB/COPPE-UFRJ holds the copyright and distributes the data on Zenodo. (ml/datasets/breast-cancer.json taskNote)
- Modality: breast ultrasound (single channel)
- Answers: malignant_lesion_likely when the model score is at or above the threshold, else benign_lesion_likely (torch-meta.json)

## Intended use and not intended use

- Intended: education and portfolio demonstration of an honestly evaluated image classifier for this task, on breast ultrasound (single channel) like those of the dataset below. Its answer is a triage signal for learning, never a diagnosis.
- Not intended: diagnosis, screening or any clinical decision; images of another modality, view or body part; images processed differently from the dataset (the model saw images that Phase 4b had first processed to a longest side of 384 px, lanczos (ml/datasets/breast-cancer.json processing), then resized to 224 x 224 without keeping the aspect ratio); patients or devices unlike the dataset's (see Known limits).

## Data

- Source: BUS-BRA on Zenodo (doi 10.5281/zenodo.8231412) (train-and-holdout), https://doi.org/10.5281/zenodo.8231412
  - Licence: CC BY 4.0 (Creative Commons Attribution 4.0 International) (https://doi.org/10.5281/zenodo.8231412)
  - Citation: Gomez-Flores W, Gregorio-Calas MJ, Coelho de Albuquerque Pereira W. BUS-BRA: A breast ultrasound dataset for assessing computer-aided diagnosis systems. Medical Physics 51:3110-3123 (2024), doi 10.1002/mp.16812.
  - May be shown: yes, with attribution (Validation Lab samples come from the hold-out)
- Positive: malignant: biopsy-proven malignant (Histology: invasive ductal carcinoma 520, invasive lobular 42, papillary 11, other carcinomas, lymphoma 6, malignant phyllodes 3)
- Negative: benign: biopsy-proven benign (Histology: fibroadenoma 835, cyst 142, fibrocystic changes 106, other benign findings)
- Labels read from: BUSBRA/bus_data.csv, column Pathology (values exactly 'benign' and 'malignant'; every row also has a non-empty Histology)
- Split: grouped by case (Case (column of BUSBRA/bus_data.csv); group id bus-case-NNNN), 0.2 of the groups held out, seed 20261007; exact and near-duplicate copies are merged into one cluster and kept on one side (split_grouped.py).

| Part | Negative images | Positive images | Groups | Clusters | From |
|---|---|---|---|---|---|
| train | 1017 | 485 | 851 | 849 | split-report.json counts.train |
| holdout | 251 | 122 | 213 | 212 | split-report.json counts.holdout |

## Training

- Settings fixed before training in ml/datasets/training-settings.json (fixed 2026-10-08T01:25:00+05:30); resolved block SHA-256 49c447580ef5882b932d489873c176e6a4bb78710d33a1b7a3be4ba718c66d36 (torch-meta.json).
- Model: resnet18 with torchvision ResNet18_Weights.IMAGENET1K_V1 weights, a one-unit head, input 224 x 224.
- Optimiser: AdamW, weight decay 0.0001; head only for 2 epochs at 0.001, then the whole network at 0.0001; batch 32.
- Epochs: at most 20, early stopping on validation AUROC with patience 4; this run trained 20 epochs (stopped early: False).
- Class weighting: pos_weight = negative / positive images of the training part (after the validation part is carved out); pos_weight 2.082474.
- Augmentation (breast-ultrasound): {"horizontalFlip": 0.5, "verticalFlip": 0, "rot90": false, "affine": {"degrees": 5, "translate": [0.05, 0.05], "scale": [0.95, 1.05]}, "colorJitter": {"brightness": 0.15, "contrast": 0.15, "saturation": 0, "hue": 0}}
- Validation: 0.2 of the train rows, whole split.csv clusters (the merged patient, case, lesion or subject groups), stratified by cluster composition (negative, positive, mixed), as split_grouped.py groups the split itself; 306 images in 170 clusters. The hold-out was never used for training, early stopping, the threshold or any training setting.
- Threshold: 0.20415, after training, the restored best model scores the validation part; the threshold is the validation probability (6 decimals) that maximises Youden's J = sensitivity + specificity - 1 with 'positive when probability >= threshold'; ties go to the lowest such probability (the more sensitive one). The hold-out is never used.
- Validation numbers at that threshold (not hold-out numbers): AUROC 0.9018, sensitivity 0.8454, specificity 0.8421, Youden J 0.687466 (torch-meta.json validation.atThreshold).
- Seed 20261007; versions {"python": "3.14.5", "torch": "2.13.0+cpu", "torchvision": "0.28.0+cpu", "numpy": "2.4.6", "pillow": "11.3.0"}; run breast-cancer-run1-20261008T013315Z, 12523 s of wall-clock time from start to finish (torch-meta.json run.durationSeconds); epoch 10 alone took 7318.2 s against a median epoch of 248.8 s (torch-meta.json history), so the process was paused during it (for example while the computer slept) and the wall-clock time overstates the compute time.
- How the settings were fixed (ml/datasets/training-settings.json fixedHistory): Written 2026-10-08 00:30 +05:30; gate.requireAurocAboveChance added 01:10 after a stand-in model passed the other conditions on the real breast-cancer hold-out; final 01:25. No model had been trained at any of these times (ml/datasets/training-runs.jsonl did not exist).
- Training runs of this slug in Phase 4c (ml/datasets/training-runs.jsonl): 1 finished, 0 failed.

## Hold-out results

| Measure | Value | 95% interval | Interval method | From |
|---|---|---|---|---|
| Hold-out images | 373 | | | data/imaging-test/breast-cancer/metrics.json samples |
| Accuracy | 0.7855 | [0.7411, 0.8242] | Wilson (images) | data/imaging-test/breast-cancer/metrics.json accuracy, accuracyCi95 |
| AUROC | 0.8846 | [0.8473, 0.9185] | stratified image bootstrap, 2000 resamples | data/imaging-test/breast-cancer/metrics.json auroc, aurocCi95 |
| Sensitivity | 0.8033 | [0.724, 0.8641] | Wilson (images) | data/imaging-test/breast-cancer/metrics.json sensitivity, sensitivityCi95 |
| Specificity | 0.7769 | [0.7214, 0.824] | Wilson (images) | data/imaging-test/breast-cancer/metrics.json specificity, specificityCi95 |
| Brier score | 0.1497 | | | data/imaging-test/breast-cancer/metrics.json brier |
| Expected calibration error | 0.1314 | | 10 equal-width bins | data/imaging-test/breast-cancer/metrics.json ece |
| Threshold | 0.20415 | | | data/imaging-test/breast-cancer/metrics.json threshold |
| Accuracy, cluster bootstrap | | [0.7412, 0.8307] | 212 clusters, 2000 resamples | data/imaging-test/breast-cancer/metrics.json clusterBootstrap.accuracyCi95 |
| AUROC, cluster bootstrap | | [0.8412, 0.9235] | 212 clusters | data/imaging-test/breast-cancer/metrics.json clusterBootstrap.aurocCi95 |
| Sensitivity, cluster bootstrap | | [0.7143, 0.8862] | 212 clusters | data/imaging-test/breast-cancer/metrics.json clusterBootstrap.sensitivityCi95 |
| Specificity, cluster bootstrap | | [0.7236, 0.8273] | 212 clusters | data/imaging-test/breast-cancer/metrics.json clusterBootstrap.specificityCi95 |

Confusion counts at the threshold (data/imaging-test/breast-cancer/metrics.json confusion): true positives 98, false negatives 24, true negatives 195, false positives 56.

The Wilson and image-bootstrap intervals treat every image as independent. Images of one patient, case, lesion or subject are not, so the cluster-bootstrap intervals (whole split.csv clusters resampled) are the more honest ones where a cluster holds several images.

## Leakage and duplicate checks

- Duplicates (<data root>/imaging/breast-cancer/checks/duplicates.json): verdict ok; byte-identical images across the split 0; pHash near copies across the split 0 (within 6 bits); files differing from manifest.csv 0; same-frame check checked (5 pairs, 0 across the split).
- Covered: exact copies (SHA-256); same-geometry near copies in any 90-degree turn or mirror image (16x16 average hash; DCT pHash of manifest.csv); re-cropped, rescaled or caliper-marked copies of one frame (check_same_frame.py, checks/same-frame.json).
- Shortcut check, train (<data root>/imaging/breast-cancer/checks/shortcut.json): ok; geometry-only accuracy 0.5484, metadata-only accuracy 0.5134, majority class 0.553, source-geometry signal False.
- Shortcut check, holdout (<data root>/imaging/breast-cancer/checks/shortcut.json): ok; geometry-only accuracy 0.6595, metadata-only accuracy 0.6083, majority class 0.6729, source-geometry signal False.
- Held-out metadata-only accuracy 0.6083 against the model's accuracy 0.7855 (data/imaging-test/breast-cancer/metrics.json).

## Non-disease baselines

Rule (the user's decision of 2026-10-08): a model trained on rebuilt data is served only when the lower bound of its hold-out AUROC 95% interval is above the hold-out AUROC of the strongest non-disease baseline. A baseline knows nothing about the disease: a logistic regression or a depth-3 decision tree trained on the training split on one set of image or file facts, scored on the same hold-out (<data root>/imaging/breast-cancer/checks/baselines.json, written by ml/scripts/compute_baselines.py).

| Baseline | Status | Learner | Hold-out AUROC | 95% interval | Hold-out accuracy | From |
|---|---|---|---|---|---|---|
| metadata only | computed | decision tree (depth 3) | 0.6081 | [0.5484, 0.6688] | 0.6729 | baselines.json baselines[metadata] |
| image size and mode | computed | decision tree (depth 3) | 0.6146 | [0.5592, 0.6711] | 0.6756 | baselines.json baselines[size-mode] |
| file size | computed | decision tree (depth 3) | 0.5297 | [0.4776, 0.5809] | 0.6729 | baselines.json baselines[file-size] |
| brightness and contrast | computed | decision tree (depth 3) | 0.5804 | [0.5251, 0.6386] | 0.6729 | baselines.json baselines[brightness-contrast] |
| sharpness or blur | computed | logistic regression | 0.6629 | [0.6023, 0.7171] | 0.6729 | baselines.json baselines[sharpness] |
| border or framing fraction | computed | decision tree (depth 3) | 0.523 | [0.4664, 0.5806] | 0.6729 | baselines.json baselines[border-framing] |
| slice position | not-applicable |  |  |  |  | baselines.json baselines[slice-position] |
| scanner alone (the 4b breast-cancer metadata probe) | computed | logistic regression | 0.549 | [0.4893, 0.6073] | 0.6729 | baselines.json baselines[probe:scanner] |

Hold-out majority-class rate 0.6729 (baselines.json data.holdout.majorityRate). Features and method per baseline: baselines.json baselines[].features, howComputed and method.

- Strongest non-disease baseline: sharpness or blur, hold-out AUROC 0.6629 (baselines.json).
- Model: lower bound of the hold-out AUROC 95% interval 0.8412 (metrics.json clusterBootstrap.aurocCi95 (whole clusters); the lower of the image and cluster bootstrap bounds).
- Margin (model lower bound minus the strongest baseline): 0.1783.
- Verdict: the model CLEARS the strongest non-disease baseline.

## Gate

check_staged_gate.py on 2026-10-08T06:11:12+00:00: PASSED (ml/artifacts/imaging-staging/breast-cancer/gate.json).

- pass: slug: ml/datasets/breast-cancer.json status 'ingested'
- pass: staged files: all four under ml/artifacts/imaging-staging/breast-cancer
- pass: split: split.csv db357694d739; torch-meta.json trained on db357694d739; split-report.json split db357694d739 from manifest 235993fe1215 (manifest.csv now 235993fe1215)
- pass: settings: recorded settings equal ml/datasets/training-settings.json; fixed 2026-10-08T01:25:00+05:30, run started 2026-10-08T01:33:15+00:00
- pass: one run: 1 finished run(s) ['breast-cancer-run1-20261008T013315Z'] in ml/datasets/training-runs.jsonl; torch-meta.json run breast-cancer-run1-20261008T013315Z; the staged files are the ones that run wrote
- pass: hold-out: status 'ok', note 'held-out', layout 'split', hold-out 'imaging/breast-cancer/split.csv'
- pass: hash binding: model 7166d6ed6cd0 (metrics.json 7166d6ed6cd0), torch-meta 227eeeb7d733 (metrics.json 227eeeb7d733), threshold 0.20415 (torch-meta 0.20415)
- pass: recompute: every number recomputes from predictions.csv, AUROC bootstrap included
- pass: hold-out files: 373 hold-out rows on disk hash to 833722a6b3e9 (metrics.json 833722a6b3e9); predictions.csv lists exactly them
- pass: re-score: 24 hold-out images re-scored by the staged model give exactly the probabilities in predictions.csv
- pass: hold-out size: at least the fixed minimum (images 373, positive 122, negative 251, groups 213; minimum {"minImages": 300, "minGroups": 170, "minPositiveGroups": 54, "minPositive": 30, "minNegative": 30}; plan section 4: about 375 hold-out images from about 213 patients, about 68 of them malignant)
- pass: duplicates: ok: 0 exact, 0 pHash copies across the split, same-frame checked, bound to this hold-out and training set
- pass: shortcut: shortcut.json train ok, shortcut.json holdout ok, metrics.json held-out ok, torch-meta.json training ok
- info: source geometry: source-geometry signal (report with any score): {'train': False, 'holdout': False}
- pass: better than chance: AUROC 95% interval [0.8473, 0.9185] lies above 0.5 (metrics.json aurocCi95)
- pass: non-disease baselines: model AUROC lower bound 0.8412 (metrics.json clusterBootstrap.aurocCi95 (whole clusters)) is above the strongest non-disease baseline, sharpness or blur at hold-out AUROC 0.6629 (margin +0.1783)
- info: cluster bootstrap: 212 clusters: AUROC [0.8412, 0.9235], accuracy [0.7412, 0.8307]

## Known limits

- There is no normal class: every image shows a lesion. All images come from one institution, the National Institute of Cancer in Rio de Janeiro, on four scanners (abstract of Gomez-Flores et al. 2024, doi 10.1002/mp.16812); PEB/COPPE-UFRJ holds the copyright and distributes the data on Zenodo. (ml/datasets/breast-cancer.json taskNote)
- Stratified by label and scanner (extra.device), so the hold-out keeps the scanner mix of the data. The malignant share differs by scanner (about 30% on the two GE scanners, 49% on Toshiba, 44% on U-Systems), but no scanner has mostly malignant images. mergeGroups joins the three Case pairs that hold one frame (all on GE Logiq 7, each pair one label), so each pair is one cluster on one side, and also within the trainer's validation split. (ml/datasets/breast-cancer.json splitNote)
- Case is the dataset's case key, not a proven patient key. check_same_frame.py found three lesions filed under two Cases each (0044+0065, 0056+0091, 0341+0356). split.mergeGroups joins them, so the split's unit is the cluster (1,061 after the merges). No other cross-Case copy was found (checks/same-frame.json). Different lesions of one patient under two Cases cannot be detected from the pixels and remain possible. (ml/datasets/breast-cancer.json group.levelNote)
- The hold-out comes from the same dataset as the training images. No external test set was used, so the numbers say nothing about other hospitals, devices or populations.
- No result per stratum is reported. Hold-out images per stratum (<data root>/imaging/breast-cancer/split-report.json strata): device=GE Logiq 5 @10-12MHz 98, device=GE Logiq 7 @10-14MHz 97, device=Toshiba Aplio 300 @12-14 MHz 14, device=U-Systems @10-14MHz 3. The hold-out numbers mostly describe the largest strata; a stratum with a handful of images says little on its own.
- The model saw images that Phase 4b had first processed to a longest side of 384 px, lanczos (ml/datasets/breast-cancer.json processing), then resized to 224 x 224 without keeping the aspect ratio, one image at a time. The sidecar resizes an upload straight to 224 x 224 without keeping the aspect ratio, so an image prepared differently from the dataset (another size, crop or compression) can score differently.
- The score is not a calibrated probability: no calibration step follows training, and the threshold is chosen on validation images; the hold-out expected calibration error is 0.1314 (data/imaging-test/breast-cancer/metrics.json ece), so scores near 0 or 1 are wrong more often than they look. The app shows the score from 0 to 1 with its risk band and the hold-out sensitivity, never a percentage confidence.
- An answer comes from one trained model's score, not a diagnosis; it can be confidently wrong.

## Sources

| File | SHA-256 |
|---|---|
| ml/artifacts/imaging-staging/breast-cancer/model.torchscript | 7166d6ed6cd00fa81012dd6aaf3f072709fa2db1b25b35ea48bb14cec047f8c0 |
| ml/artifacts/imaging-staging/breast-cancer/torch-meta.json | 227eeeb7d733a69565fc23aa2462b15d1ce68d3cc458824b3c1eaa990df35d45 |
| data/imaging-test/breast-cancer/metrics.json | 0f6063020ad16e580dc7eca7ba83df87410957fa83ccd6fa0664a91430db5a42 |
| data/imaging-test/breast-cancer/predictions.csv | 0d71f10e1ee3cbbd93aaf48b6acf457e2aae885ebe129e6e4070b8e6447e95e1 |
| ml/artifacts/imaging-staging/breast-cancer/gate.json | 2172d39a0b3973ba999c03355bd3a677aa5d7a337fd84b796d05f3d3a1f0e468 |
| ml/datasets/breast-cancer.json | ef26f63f14069510663a72ca8c0a52f9048d5a9d9e289b7aa99fd89027661eac |
| ml/datasets/training-settings.json | 3e8241752632b951795cceee9a6d10bea7b3448543230e1f1ba18b52cd8fbde4 |
| <data root>/imaging/breast-cancer/split-report.json | 5a91895335e7ac64331a5d75b838d524910bafbb2119cba6f5161f11dcf75d50 |
| <data root>/imaging/breast-cancer/checks/duplicates.json | 54617dc2bfc8e38cf41380aca72dd677614fc60fa890b5104340ccd2b7de03e4 |
| <data root>/imaging/breast-cancer/checks/shortcut.json | e4c93a36e2af1e709ed56aaec567a11b7a81d3c6736fe69b8718f8d404e1c249 |
| <data root>/imaging/breast-cancer/checks/same-frame.json | 31a091f4df32a2ab6c788d8c6d702bead6b399dbe8eb520bef3ae76b3e711f6c |
| <data root>/imaging/breast-cancer/checks/metadata-probe.json | 254c786b02d5142add5bbae0a06cf213cab37b5c5c013bdfb325c1918684e8c3 |
| <data root>/imaging/breast-cancer/checks/baselines.json | 9746439d8db2822f45ea3d9efd9c5dab48a5d8be8a656ee7c0f0cd821bb76cfb |

Public copy (2026-12-15): `trainingSettings.weights.where` in `ml/artifacts/imaging/breast-cancer/torch-meta.json` and `ml/datasets/training-settings.json` named the training machine's Windows account; this copy says `user` instead. Nothing the model reads changed. The served torch-meta.json now has SHA-256 2d91760471d4c949a3362aa74db652558e77734a651de9482c3b62363fbaa15c, and `metrics.json` was bound to it, so its row above is new. The rows for the staging torch-meta.json and for training-settings.json keep their hashes from promotion. See docs/public-copy.md.

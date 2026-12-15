# Model card: Glioma on a FLAIR MRI slice (brain MRI) (brain-tumor)

**Served.** promoted on 2026-10-13T15:02:39+00:00; metrics-summary.json marks this exact file servable. The app answers with exactly this model.torchscript (SHA-256 83511bbe3e2b85cacdcd969d6e640e6bdc8d809f484abbbb6d7ded47bfb7ef71).

Written by ml/scripts/write_model_card.py on 2026-10-13. Every number below names the file it was copied from; the Sources section lists those files with their SHA-256.

## Task

- Task: Glioma (GBM or lower-grade) abnormality visible on this axial FLAIR slice. (ml/datasets/brain-tumor.json task)
- About the task: Not a general brain-tumour detector. Inputs are skull-stripped and co-registered to one template, so ordinary uploads are out of distribution. Negative slices come from the same glioma patients (slices without annotated tumour, labelQualityCaveats), not from healthy people. (ml/datasets/brain-tumor.json taskNote)
- Modality: brain MRI, FLAIR (skull-stripped NIfTI volumes on a 1 mm template grid, sliced to 2-D)
- Answers: glioma_likely when the model score is at or above the threshold, else no_glioma_on_slice (torch-meta.json)

## Intended use and not intended use

- Intended: education and portfolio demonstration of an honestly evaluated image classifier for this task, on brain MRI, FLAIR (skull-stripped NIfTI volumes on a 1 mm template grid, sliced to 2-D) like those of the dataset below. Its answer is a triage signal for learning, never a diagnosis.
- Not intended: diagnosis, screening or any clinical decision; images of another modality, view or body part; images processed differently from the dataset (the model saw images that Phase 4b had first processed to a longest side of 384 px, lanczos (ml/datasets/brain-tumor.json processing), then resized to 224 x 224 without keeping the aspect ratio); patients or devices unlike the dataset's (see Known limits).

## Data

- Source: MedOtter/BraTS-TCGA on Hugging Face (train-and-holdout), https://huggingface.co/datasets/MedOtter/BraTS-TCGA
  - Licence: CC BY 3.0 (https://huggingface.co/datasets/MedOtter/BraTS-TCGA/raw/main/README.md)
  - Citation: Bakas S, et al. Advancing The Cancer Genome Atlas glioma MRI collections with expert segmentation labels and radiomic features. Sci Data 4, 170117 (2017), doi 10.1038/sdata.2017.117. Data: BraTS-TCGA-GBM doi 10.7937/K9/TCIA.2017.KLXWJJ1Q, BraTS-TCGA-LGG doi 10.7937/K9/TCIA.2017.GJQ7R0EF; https://www.cancerimagingarchive.net/analysis-result/brats-tcga-lgg/ and https://www.cancerimagingarchive.net/analysis-result/brats-tcga-gbm/. TCIA: Clark K, et al. J Digit Imaging 26(6):1045-1057 (2013).
  - May be shown: yes, with attribution (Validation Lab samples come from the hold-out)
- Positive: 50 or more non-zero mask voxels on the slice: glioma (tumour core or edema) visible on the slice
- Negative: no non-zero mask voxel on the slice: no annotated tumour or edema on the slice (same patients); this is 'no annotation here', not 'no lesion visible': see labelQualityCaveats
- Labels read from: derived per axial slice from the train.jsonl 'mask' file (README: values 1 necrotic/non-enhancing core, 2 peritumoral edema, 4 GD-enhancing tumour; 'Recommended GT = ManuallyCorrected when present'). There is no label column; the ingest checks that every mask holds only 0, 1, 2, 4 and lies on its FLAIR.
- Split: grouped by patient (TCGA patient barcode (train.jsonl patient_id = folder name TCGA-XX-XXXX)), 0.3 of the groups held out, seed 20261007; byte-identical copies (SHA-256) are merged into one cluster and kept on one side (split_grouped.py); the pHash merge of near copies was OFF for this split (max distance -1, split-report.json settings.max_distance; why: ml/datasets/brain-tumor.json split.nearDuplicateNote), so near copies are kept apart only by the group key and judged by the checks under Leakage and duplicate checks.
- Only for skull-stripped axial FLAIR slices registered to one 1 mm brain template, as in the dataset; an ordinary brain MRI image (another sequence or view, or one that still shows the skull) is outside what the model has seen. Every negative slice comes from a glioma patient (a slice of the same scans without annotated tumour), none from a healthy person, so this is not a general brain-tumour detector. Small tumour cross-sections are often missed (the model card gives the sensitivity by tumour size).

| Part | Negative images | Positive images | Groups | Clusters | From |
|---|---|---|---|---|---|
| train | 1156 | 2345 | 117 | 117 | split-report.json counts.train |
| holdout | 493 | 996 | 50 | 50 | split-report.json counts.holdout |

## Training

- Settings fixed before training in ml/datasets/training-settings.json (fixed 2026-10-08T01:25:00+05:30); resolved block SHA-256 a70f918f4d650b3ffafaade999bb37b617cf2781d120363f0f2e9b7e3a62ae9a (torch-meta.json).
- Model: resnet18 with torchvision ResNet18_Weights.IMAGENET1K_V1 weights, a one-unit head, input 224 x 224.
- Optimiser: AdamW, weight decay 0.0001; head only for 2 epochs at 0.001, then the whole network at 0.0001; batch 32.
- Epochs: at most 20, early stopping on validation AUROC with patience 4; this run trained 8 epochs (stopped early: True).
- Class weighting: pos_weight = negative / positive images of the training part (after the validation part is carved out); pos_weight 0.486356.
- Augmentation (brain-mri-slice): {"horizontalFlip": 0.5, "verticalFlip": 0, "rot90": false, "affine": {"degrees": 7, "translate": [0.05, 0.05], "scale": [0.95, 1.05]}, "colorJitter": {"brightness": 0.1, "contrast": 0.1, "saturation": 0, "hue": 0}}
- Validation: 0.2 of the train rows, whole split.csv clusters (the merged patient, case, lesion or subject groups), stratified by cluster composition (negative, positive, mixed), as split_grouped.py groups the split itself; 723 images in 24 clusters. The hold-out was never used for training, early stopping, the threshold or any training setting.
- Threshold: 0.10509, after training, the restored best model scores the validation part; the threshold is the validation probability (6 decimals) that maximises Youden's J = sensitivity + specificity - 1 with 'positive when probability >= threshold'; ties go to the lowest such probability (the more sensitive one). The hold-out is never used.
- Validation numbers at that threshold (not hold-out numbers): AUROC 0.966, sensitivity 0.9139, specificity 0.9636, Youden J 0.877428 (torch-meta.json validation.atThreshold).
- Seed 20261007; versions {"python": "3.14.5", "torch": "2.13.0+cpu", "torchvision": "0.28.0+cpu", "numpy": "2.4.6", "pillow": "11.3.0"}; run brain-tumor-run1-20261008T101024Z, 17354 s of wall-clock time from start to finish (torch-meta.json run.durationSeconds); epoch 6 took 3878.7 s, epoch 8 took 9285.0 s, against a median epoch of 869.05 s (torch-meta.json history), so the process was paused or slowed during those epochs (for example while the computer slept, while a disk-space guard suspended it, or while other jobs shared the CPU) and the wall-clock time overstates the compute time.
- Dataset config: torch-meta.json dataset.configSha256 556393c850789371ca4a2efb866205a46bd71e71ed3401ce842d7e418770c5b6 is ml/datasets/brain-tumor.json as it was when the run finished (train_imaging_transfer.py reads the config at the start of the run but hashes the file when it writes torch-meta.json); the file now hashes to f190ffca7bd5e3369931ac67a14e36fd195dfdf6138f9b016e98b7ba9ab4a21a (changed since; see the config changes on record).
- Config change on record (ml/datasets/brain-tumor.json configHistory[0]): 2026-10-08T17:39:14+05:30, by gate-decisions (Phase 4c label): added shortcutBaselines.barDecision20261008 (the user's bar decisions A and B of 2026-10-08) while the one training run brain-tumor-run1-20261008T101024Z was going (ledger: started 2026-10-08T10:10:24Z, finished 2026-10-08T14:59:37Z); no label, task, source, group, split, processing or slicing field changed. SHA-256 before bfb412ff49019a198a90b426559aa290a3a88a1da335ee26da25d981b71c4227, after 556393c850789371ca4a2efb866205a46bd71e71ed3401ce842d7e418770c5b6. sha256Before is the hash the training step recorded just before the run started (4c-train-brain-tumor log, 2026-10-08T15:39:20+05:30). Removing exactly the barDecision20261008 block from the file as of sha256After reproduces sha256Before byte for byte (checked by 4c-promote on 2026-10-08). The trainer reads this config once at the start (labels come from split.csv, whose hash the ledger binds) but hashes the file when it writes torch-meta.json, so torch-meta.json dataset.configSha256 is sha256After. This configHistory block was added afterwards by 4c-promote and changes the file's hash again; removing it gives sha256After.
- How the settings were fixed (ml/datasets/training-settings.json fixedHistory): Written 2026-10-08 00:30 +05:30; gate.requireAurocAboveChance added 01:10 after a stand-in model passed the other conditions on the real breast-cancer hold-out; final 01:25. No model had been trained at any of these times (ml/datasets/training-runs.jsonl did not exist).
- Training runs of this slug in Phase 4c (ml/datasets/training-runs.jsonl): 1 finished, 0 failed.

## Hold-out results

| Measure | Value | 95% interval | Interval method | From |
|---|---|---|---|---|
| Hold-out images | 1489 | | | data/imaging-test/brain-tumor/metrics.json samples |
| Accuracy | 0.9483 | [0.9358, 0.9584] | Wilson (images) | data/imaging-test/brain-tumor/metrics.json accuracy, accuracyCi95 |
| AUROC | 0.9837 | [0.9773, 0.9892] | stratified image bootstrap, 2000 resamples | data/imaging-test/brain-tumor/metrics.json auroc, aurocCi95 |
| Sensitivity | 0.9428 | [0.9266, 0.9556] | Wilson (images) | data/imaging-test/brain-tumor/metrics.json sensitivity, sensitivityCi95 |
| Specificity | 0.9594 | [0.9382, 0.9736] | Wilson (images) | data/imaging-test/brain-tumor/metrics.json specificity, specificityCi95 |
| Brier score | 0.0594 | | | data/imaging-test/brain-tumor/metrics.json brier |
| Expected calibration error | 0.0688 | | 10 equal-width bins | data/imaging-test/brain-tumor/metrics.json ece |
| Threshold | 0.10509 | | | data/imaging-test/brain-tumor/metrics.json threshold |
| Accuracy, cluster bootstrap | | [0.9337, 0.9617] | 50 clusters, 2000 resamples | data/imaging-test/brain-tumor/metrics.json clusterBootstrap.accuracyCi95 |
| AUROC, cluster bootstrap | | [0.9764, 0.9905] | 50 clusters | data/imaging-test/brain-tumor/metrics.json clusterBootstrap.aurocCi95 |
| Sensitivity, cluster bootstrap | | [0.9213, 0.9617] | 50 clusters | data/imaging-test/brain-tumor/metrics.json clusterBootstrap.sensitivityCi95 |
| Specificity, cluster bootstrap | | [0.9286, 0.9844] | 50 clusters | data/imaging-test/brain-tumor/metrics.json clusterBootstrap.specificityCi95 |

Confusion counts at the threshold (data/imaging-test/brain-tumor/metrics.json confusion): true positives 939, false negatives 57, true negatives 473, false positives 20.

The Wilson and image-bootstrap intervals treat every image as independent. Images of one patient, case, lesion or subject are not, so the cluster-bootstrap intervals (whole split.csv clusters resampled) are the more honest ones where a cluster holds several images.

Specificity per hold-out group of the negative class (data/imaging-test/brain-tumor/predictions.csv and <data root>/imaging/brain-tumor/split.csv, counted by write_model_card.py at the threshold 0.10509; images of one group are not independent, so these Wilson intervals are optimistic and the cluster-bootstrap specificity interval above is the honest one): TCGA-HT-7680 24 of 24 true negatives (specificity 1.0, Wilson 95% [0.862, 1.0]); TCGA-02-0102 20 of 20 true negatives (specificity 1.0, Wilson 95% [0.8389, 1.0]); TCGA-DU-A5TT 16 of 20 true negatives (specificity 0.8, Wilson 95% [0.584, 0.9193]); TCGA-DU-6404 17 of 17 true negatives (specificity 1.0, Wilson 95% [0.8157, 1.0]); TCGA-76-6191 16 of 16 true negatives (specificity 1.0, Wilson 95% [0.8064, 1.0]); TCGA-02-0006 15 of 15 true negatives (specificity 1.0, Wilson 95% [0.7961, 1.0]); TCGA-06-0646 12 of 14 true negatives (specificity 0.8571, Wilson 95% [0.6006, 0.9599]); TCGA-DU-7019 14 of 14 true negatives (specificity 1.0, Wilson 95% [0.7847, 1.0]); TCGA-FG-A4MT 14 of 14 true negatives (specificity 1.0, Wilson 95% [0.7847, 1.0]); TCGA-02-0027 13 of 13 true negatives (specificity 1.0, Wilson 95% [0.7719, 1.0]); TCGA-06-0187 13 of 13 true negatives (specificity 1.0, Wilson 95% [0.7719, 1.0]); TCGA-06-0188 13 of 13 true negatives (specificity 1.0, Wilson 95% [0.7719, 1.0]); and 37 more groups with 300 negative images. The negative side rests on 49 group(s) and 493 images; the largest, TCGA-HT-7680, gives 24 of them (0.0487).

### Subsets of the same hold-out

Re-cut from the same predictions.csv at the same threshold by ml/scripts/holdout_subsets.py (data/imaging-test/brain-tumor/holdout-subsets.json); nothing was scored again and nothing was chosen on these numbers. Asked for by: ml/datasets/brain-tumor.json shortcutBaselines.readThis: the z-matched AUROC next to the hold-out AUROC, and the score without the edge negatives; ml/datasets/brain-tumor.json labelQualityCaveats: the edge negatives listed in checks/metadata-probe.json edgeNegatives; ml/datasets/brain-tumor.json splitNote: the split is stratified by cohort (GBM, LGG); the Phase 4c review of brain-tumor (finding 3): sensitivity by tumour size on the slice.

- z-matched AUROC: 0.9812, patient-cluster bootstrap 95% [0.9718, 0.9896], over 31 levels and 13356 positive / negative pairs (data/imaging-test/brain-tumor/holdout-subsets.json allHoldout.zMatched). It compares positive and negative images of the same level only (axial slice index on the 1 mm template grid (manifest.csv extra.slice_index)), where anything that merely follows the slice position scores 0.5; the all-image AUROC is 0.9837.

| Subset | Images (positive / negative) | Groups | AUROC | AUROC, cluster bootstrap 95% | z-matched AUROC | z-matched, cluster bootstrap 95% | Sensitivity, Wilson 95% | Specificity, Wilson 95% | Sensitivity / specificity, cluster bootstrap 95% | From |
|---|---|---|---|---|---|---|---|---|---|---|
| All hold-out images | 1489 (996 / 493) | 50 | 0.9837 | [0.9764, 0.9905] | 0.9812 | [0.9718, 0.9896] | 0.9428 [0.9266, 0.9556] | 0.9594 [0.9382, 0.9736] | [0.9213, 0.9617] / [0.9286, 0.9844] | data/imaging-test/brain-tumor/holdout-subsets.json allHoldout |
| Without the edge negatives | 1410 (996 / 414) | 50 | 0.985 | [0.9779, 0.9915] | 0.9823 | [0.9724, 0.991] | 0.9428 [0.9266, 0.9556] | 0.9686 [0.947, 0.9816] | [0.9213, 0.9617] / [0.94, 0.992] | data/imaging-test/brain-tumor/holdout-subsets.json withoutEdgeNegatives |
| cohort gbm | 920 (628 / 292) | 31 | 0.9831 | [0.9732, 0.9917] | 0.9804 | [0.9644, 0.9914] | 0.9411 [0.9198, 0.957] | 0.9589 [0.9296, 0.9763] | [0.9161, 0.9634] / [0.9205, 0.9897] | data/imaging-test/brain-tumor/holdout-subsets.json byStratum.gbm |
| cohort lgg | 569 (368 / 201) | 19 | 0.9858 | [0.9753, 0.9941] | 0.9859 | [0.9718, 0.9967] | 0.9457 [0.9175, 0.9645] | 0.9602 [0.9234, 0.9797] | [0.9035, 0.9731] / [0.9091, 1.0] | data/imaging-test/brain-tumor/holdout-subsets.json byStratum.lgg |

- Edge negatives (checks/metadata-probe.json edgeNegatives; see Known limits, label quality): 79 in the hold-out. Called positive at the threshold: insideTumourZRange 0 of 18; past1mm 1 of 20; past2mm 3 of 14; past3mm 3 of 27; every other negative: 13 of 414 (rate 0.0314, Wilson 95% [0.0184, 0.053]) (data/imaging-test/brain-tumor/holdout-subsets.json edgeNegatives).

Sensitivity by lesion size (tumour voxels (non-zero mask) on the 240 x 240 source slice of the 1 mm template grid, so about square millimetres (manifest.csv extra.tumourPixels)):

| Size band | Positive images | Found | Sensitivity | Wilson 95% | Cluster bootstrap 95% | Groups | From |
|---|---|---|---|---|---|---|---|
| 50 to 199 | 64 | 29 | 0.4531 | [0.3373, 0.5743] | [0.3077, 0.5902] | 38 | data/imaging-test/brain-tumor/holdout-subsets.json sizeBands.bands[0] |
| 200 to 499 | 91 | 75 | 0.8242 | [0.7333, 0.8888] | [0.7396, 0.9043] | 43 | data/imaging-test/brain-tumor/holdout-subsets.json sizeBands.bands[1] |
| 500 to 999 | 169 | 166 | 0.9822 | [0.9491, 0.9939] | [0.9609, 1.0] | 50 | data/imaging-test/brain-tumor/holdout-subsets.json sizeBands.bands[2] |
| 1000 to 2999 | 518 | 515 | 0.9942 | [0.9831, 0.998] | [0.9821, 1.0] | 47 | data/imaging-test/brain-tumor/holdout-subsets.json sizeBands.bands[3] |
| 3000 or more | 154 | 154 | 1.0 | [0.9757, 1.0] | [1.0, 1.0] | 16 | data/imaging-test/brain-tumor/holdout-subsets.json sizeBands.bands[4] |

Missed positives: 57, in 31 groups; median size of a missed positive 148 against 1613.5 for all positives (data/imaging-test/brain-tumor/holdout-subsets.json sizeBands).

The Wilson intervals treat images as independent and are optimistic; the cluster-bootstrap intervals resample whole patients (groups) with the resamples of the hold-out table above (data/imaging-test/brain-tumor/holdout-subsets.json intervals).

## Leakage and duplicate checks

- Duplicates (<data root>/imaging/brain-tumor/checks/duplicates.json): verdict inconclusive; byte-identical images across the split 0; pHash near copies across the split 0 (within -1 bits); files differing from manifest.csv 0; same-frame check absent (not recorded pairs, not recorded across the split).
- Covered: exact copies (SHA-256); same-geometry near copies in any 90-degree turn or mirror image (16x16 average hash; DCT pHash of manifest.csv). Not covered: re-cropped or rescaled copies of one frame: no current checks/same-frame.json for this slug. In this check its pHash part ran at -1 bits, which compares nothing, so its 0 pHash near copies across the split hold by construction; its average-hash part is inconclusive (the verdict above), so it rules out no near copy either. Copies across the split are ruled out here by the group key (patient: no patient on both sides), the SHA-256 check and the content check named below (rule 2).
- Shortcut check, train (<data root>/imaging/brain-tumor/checks/shortcut.json): bytes-signal; geometry-only accuracy 0.5, metadata-only accuracy 0.6442, majority class 0.5, source-geometry signal False.
- Shortcut check, holdout (<data root>/imaging/brain-tumor/checks/shortcut.json): ok; geometry-only accuracy 0.549, metadata-only accuracy 0.6276, majority class 0.5489, source-geometry signal False.
- Held-out metadata-only accuracy 0.6998 against the model's accuracy 0.9483 (data/imaging-test/brain-tumor/metrics.json).
- Content duplicate check (the user's rule 2 of 2026-10-08): where the 256-bit average hash cannot judge the images (unrelated images already look alike to it), its verdict is inconclusive, and the gate accepts that only when ml/datasets/brain-tumor.json names a slug-specific content check and that check's verdict is ok; otherwise inconclusive fails. A content check the config names must be ok whatever the hash verdict. Hash verdict here: inconclusive. Named check: <data root>/imaging/brain-tumor/checks/volume-duplicates.json; volume check: 1 suspect pair(s), every one reviewed as different patients; accepted.

## Non-disease baselines

Rule (the user's decision of 2026-10-08): a model trained on rebuilt data is served only when the lower bound of its hold-out AUROC 95% interval is above the hold-out AUROC of the strongest non-disease baseline. A baseline knows nothing about the disease: a logistic regression or a depth-3 decision tree trained on the training split on one set of image or file facts, scored on the same hold-out (<data root>/imaging/brain-tumor/checks/baselines.json, written by ml/scripts/compute_baselines.py). Only features the model can see count toward the bar (the user's decision of 2026-10-08): the sidecar receives one image and nothing else, so a baseline built from facts of the source file, of the photographer's framing or of the dataset's fields is computed and listed below as a known data quirk, but stays out of the bar.

| Baseline | Status | Learner | Hold-out AUROC | 95% interval | Hold-out accuracy | Seen by the model | Counts toward the bar | From |
|---|---|---|---|---|---|---|---|---|
| metadata only | computed | logistic regression | 0.676 | [0.6466, 0.7054] | 0.6884 | not brainPixels, cohort, gtTier, relZ, site, sliceAxis, sliceCount, sliceIndex, source, sourceBits, sourceHeight, sourceMode, sourceWidth, upscaled, windowHigh, windowLow | no: features the model never sees: sourceWidth, sourceHeight, sourceBits, sourceMode, upscaled, relZ, sliceIndex, windowLow, windowHigh, source, cohort, site, gtTier, sliceCount, brainPixels, sliceAxis (the sidecar receives only the processed image, never the source file, the manifest or the photographer's framing; recorded as a known data quirk and not counted toward the bar by the user's decision of 2026-10-08) | baselines.json baselines[metadata] |
| image size and mode | computed | logistic regression | 0.5 | [0.5, 0.5] | 0.6689 | not sourceBits, sourceHeight, sourceMode, sourceWidth, upscaled | no: features the model never sees: sourceWidth, sourceHeight, sourceBits, sourceMode, upscaled (the sidecar receives only the processed image, never the source file, the manifest or the photographer's framing; recorded as a known data quirk and not counted toward the bar by the user's decision of 2026-10-08) | baselines.json baselines[size-mode] |
| file size | computed | logistic regression | 0.6948 | [0.668, 0.7222] | 0.7018 | all features | yes | baselines.json baselines[file-size] |
| brightness and contrast | computed | logistic regression | 0.861 | [0.8428, 0.8793] | 0.7898 | all features | yes | baselines.json baselines[brightness-contrast] |
| sharpness or blur | computed | logistic regression | 0.6852 | [0.6553, 0.7148] | 0.7065 | all features | yes | baselines.json baselines[sharpness] |
| border or framing fraction | computed | logistic regression | 0.691 | [0.6638, 0.7181] | 0.6844 | all features | yes | baselines.json baselines[border-framing] |
| slice position | computed | decision tree (depth 3) | 0.6763 | [0.6493, 0.7051] | 0.6864 | none of the features | no: features the model never sees: relZ, sliceIndex (the sidecar receives only the processed image, never the source file, the manifest or the photographer's framing; recorded as a known data quirk and not counted toward the bar by the user's decision of 2026-10-08) | baselines.json baselines[slice-position] |
| saved image facts (size, mode and bytes of the processed image) | computed | logistic regression | 0.6948 | [0.668, 0.7222] | 0.7018 | all features | yes | baselines.json baselines[saved-image] |
| brain area on the slice (the 4b brain-tumor probe) | computed | logistic regression | 0.7034 | [0.6753, 0.7304] | 0.7058 | not brainPixels | no: features the model never sees: brainPixels (the sidecar receives only the processed image, never the source file, the manifest or the photographer's framing; recorded as a known data quirk and not counted toward the bar by the user's decision of 2026-10-08) | baselines.json baselines[probe:brain-area] |
| FLAIR-bright pixel share (the 4b intensity finding) | computed | logistic regression | 0.9384 | [0.9264, 0.9493] | 0.8751 | all features | yes: user decision 2026-10-08: a model must clearly beat a crude bright-blob detector | baselines.json baselines[probe:bright-share] |
| 4b metadata probe, brainArea (recorded; features the model never sees) | recorded |  | 0.709 |  | 0.7038 | none of the features | no: features the model never sees: brainArea, fileBytes, fileBytesAndSlicePosition, fileBytesImageSizeAndMode, slicePosition, slicePositionAndBrainArea (the sidecar receives only the processed image, never the source file, the manifest or the photographer's framing; recorded as a known data quirk and not counted toward the bar by the user's decision of 2026-10-08) | baselines.json baselines[probe:4b-metadata-probe:unseen] |

Hold-out majority-class rate 0.6689 (baselines.json data.holdout.majorityRate). Features and method per baseline: baselines.json baselines[].features, howComputed and method; a recorded Phase 4b probe lists every probe family it read in baselines[].families.

Known data quirks (baselines built from features the model never sees; recorded, not counted toward the bar): 4b metadata probe, brainArea (recorded; features the model never sees) 0.709 (baselines.json baselines[probe:4b-metadata-probe:unseen]); brain area on the slice (the 4b brain-tumor probe) 0.7034 (baselines.json baselines[probe:brain-area]); slice position 0.6763 (baselines.json baselines[slice-position]); metadata only 0.676 (baselines.json baselines[metadata]); image size and mode 0.5 (baselines.json baselines[size-mode]). Strongest of them: 4b metadata probe, brainArea (recorded; features the model never sees) at hold-out AUROC 0.709 (baselines.json strongestUnseen). These numbers say how much the source files, the framing or the dataset's fields give away about the label in this dataset; the model cannot use them, so they do not set its bar, but an archive-level cue of this size means the hold-out numbers describe this archive, not the disease in general.

- Strongest non-disease baseline: FLAIR-bright pixel share (the 4b intensity finding), hold-out AUROC 0.9384 (baselines.json).
- Model: lower bound of the hold-out AUROC 95% interval 0.9764 (metrics.json clusterBootstrap.aurocCi95 (whole clusters); the lower of the image and cluster bootstrap bounds).
- Margin (model lower bound minus the strongest baseline): 0.038.
- Verdict: the model CLEARS the strongest non-disease baseline.
- Caveat: On FLAIR a glioma and its oedema are bright, so the brightness and contrast baseline and the FLAIR-bright pixel share measure part of the lesion itself (ml/datasets/brain-tumor.json shortcutBaselines.intensity). The user decided on 2026-10-08 that both count toward the bar: a model must clearly beat a crude bright-blob detector. (baselines.json caveats)
- Caveat: FLAIR-bright pixel share (the 4b intensity finding) (probe:bright-share) alone reaches hold-out AUROC 0.9384 on this hold-out and counts toward the bar: user decision 2026-10-08: a model must clearly beat a crude bright-blob detector. (baselines.json caveats)

## Gate

check_staged_gate.py on 2026-10-13T15:02:39+00:00: PASSED (ml/artifacts/imaging-staging/brain-tumor/gate.json).

- pass: slug: ml/datasets/brain-tumor.json status 'ingested'
- pass: staged files: all four under ml/artifacts/imaging-staging/brain-tumor
- pass: split: split.csv 205d947d3a2e; torch-meta.json trained on 205d947d3a2e; split-report.json split 205d947d3a2e from manifest 9ccbf766c041 (manifest.csv now 9ccbf766c041)
- pass: settings: recorded settings equal ml/datasets/training-settings.json; fixed 2026-10-08T01:25:00+05:30, run started 2026-10-08T10:10:24+00:00
- pass: one run: 1 finished run(s) ['brain-tumor-run1-20261008T101024Z'] in ml/datasets/training-runs.jsonl; torch-meta.json run brain-tumor-run1-20261008T101024Z; the staged files are the ones that run wrote
- pass: hold-out: status 'ok', note 'held-out', layout 'split', hold-out 'imaging/brain-tumor/split.csv'
- pass: hash binding: model 83511bbe3e2b (metrics.json 83511bbe3e2b), torch-meta c2e9d2574fe1 (metrics.json c2e9d2574fe1), threshold 0.10509 (torch-meta 0.10509)
- pass: recompute: every number recomputes from predictions.csv, AUROC bootstrap included, and clusterBootstrap from predictions.csv and the split.csv clusters
- pass: hold-out files: 1489 hold-out rows on disk hash to 3a0e79cb3fd1 (metrics.json 3a0e79cb3fd1); predictions.csv lists exactly them
- pass: re-score: 24 hold-out images re-scored by the staged model give exactly the probabilities in predictions.csv
- pass: hold-out size: at least the fixed minimum (images 1489, positive 996, negative 493, groups 50; minimum {"minImages": 1200, "minGroups": 40, "minPositive": 30, "minNegative": 30}; plan section 2: about 50 hold-out patients, about 1,500 slices)
- pass: duplicates: hash verdict inconclusive (aHash base rate 0.9919: the hash cannot judge these images), accepted on the content check named in ml/datasets/brain-tumor.json: checks/volume-duplicates.json (volume check: 1 suspect pair(s), every one reviewed as different patients); 0 exact, 0 pHash copies across the split, same-frame absent, bound to this hold-out and training set
- pass: shortcut: shortcut.json train bytes-signal, shortcut.json holdout ok, metrics.json held-out ok, torch-meta.json training ok
- info: source geometry: source-geometry signal (report with any score): {'train': False, 'holdout': False}
- pass: better than chance: AUROC 95% interval [0.9773, 0.9892] lies above 0.5 (metrics.json aurocCi95)
- pass: non-disease baselines: model AUROC lower bound 0.9764 (metrics.json clusterBootstrap.aurocCi95 (whole clusters)) is above the strongest non-disease baseline, FLAIR-bright pixel share (the 4b intensity finding) at hold-out AUROC 0.9384 (margin +0.0380)
- info: cluster bootstrap: 50 clusters: AUROC [0.9764, 0.9905], accuracy [0.9337, 0.9617]

## Known limits

- Not a general brain-tumour detector. Inputs are skull-stripped and co-registered to one template, so ordinary uploads are out of distribution. Negative slices come from the same glioma patients (slices without annotated tumour, labelQualityCaveats), not from healthy people. (ml/datasets/brain-tumor.json taskNote)
- 30% of patients held out, stratified by label mix and cohort (seed 20261007, nearDuplicateMaxDistance -1; every cluster is one patient). Binding split of 2026-10-08 (4,990 slices, 167 patients): train 2,345 positive + 1,156 negative slices from 117 patients (71 GBM, 46 LGG); hold-out 996 positive + 493 negative from 50 patients (31 GBM, 19 LGG; 920 and 569 slices), majority rate 0.669. Strata (clusters, hold-out / train): mixed GBM 30 / 70, mixed LGG 19 / 45, positive-only GBM 1 / 1, positive-only LGG 0 / 1. Verified after writing: every manifest row is in split.csv with its label and group, 0 patients and 0 SHA-256 values on both sides. Identical pHashes across the split (informational, not copies): 25 of 1,489 hold-out slices share their exact pHash with a training slice of another patient, against 22 that share it with another hold-out patient although the training side is 2.35 times larger. The plan's estimate was 50 patients and about 1,500 slices. The hold-out is never used for training, early stopping, threshold choice or model selection; the trainer's validation split comes from the training patients only. (ml/datasets/brain-tumor.json splitNote)
- 167 distinct patient_id values in train.jsonl, each equal to its folder, one scan date per patient, 167 distinct FLAIR SHA-256 values. extra.cohort = gbm or lgg (102 / 65) for stratification; TCGA tissue-source sites never mix cohorts (gbm: 02, 06, 08, 12, 14, 19, 76; lgg: CS, DU, FG, HT), so stratifying by cohort also spreads sites. (ml/datasets/brain-tumor.json group.note)
- Label quality: Edge negatives (review:brain-tumor finding 3, checked by fix:brain-tumor on 2026-10-08). A negative slice has an empty mask, but the annotation of a lesion can stop a few millimetres before the lesion does (the TCGA FLAIR series were acquired with thick slices and resampled to the 1 mm template). Of the 1,649 negatives, 220 lie 1 to 3 slices (mm) past their patient's mask z-range (80 at 1, 64 at 2, 76 at 3; 164 patients) and 20 lie inside it, in a gap of the mask (4 patients: TCGA-02-0106, TCGA-08-0360, TCGA-08-0520, TCGA-DU-6404, whose mask has stray voxels or a second component further along z). By eye on 45 seeded edge negatives next to the nearest positive slice, about 1 or 2 in 15 at each distance show a faint continuation of the lesion (TCGA-02-0046 z118, also found by the review with TCGA-14-3477 z106 and 2 of its own 18; TCGA-DU-6404 z79 shows the frontal lesion that its mask starts at z82), with no clear gradient from 1 to 3 mm; the rest show none, and within one level their bright-pixel share does not separate them from negatives 10 or more slices away (review: AUROC 0.47). So roughly 25 of 1,649 negatives (about 1.5%) are probably lesion-bearing. They are kept, not dropped: dropping every negative next to the tumour (240 slices, 15% of the negatives) would mostly remove correct and hard negatives and flatter the hold-out score, while keeping them can only cost a correct model a few false positives. checks/metadata-probe.json edgeNegatives lists every one with its split side (hold-out: 18 inside the range, 20 / 14 / 27 at 1 / 2 / 3 mm), so a hold-out score can be repeated without them as a sensitivity check. (ml/datasets/brain-tumor.json labelQualityCaveats.note)
- The hold-out comes from the same dataset as the training images. No external test set was used, so the numbers say nothing about other hospitals, devices or populations.
- Results per stratum are under Subsets of the same hold-out (data/imaging-test/brain-tumor/holdout-subsets.json byStratum). Hold-out clusters per stratum (<data root>/imaging/brain-tumor/split-report.json strata; a cluster is one group after duplicate merging, and split-report.json counts gives the images): cohort=gbm 31, cohort=lgg 19. The hold-out numbers mostly describe the largest strata; a stratum with a handful of clusters says little on its own.
- Sensitivity depends on lesion size (tumour voxels (non-zero mask) on the 240 x 240 source slice of the 1 mm template grid, so about square millimetres (manifest.csv extra.tumourPixels)): 50 to 199: 0.4531 (29 of 64); 200 to 499: 0.8242 (75 of 91); 500 to 999: 0.9822 (166 of 169); 1000 to 2999: 0.9942 (515 of 518); 3000 or more: 1.0 (154 of 154) (data/imaging-test/brain-tumor/holdout-subsets.json sizeBands). Small lesions are missed far more often than the overall sensitivity of 0.9428 suggests, which mostly describes the larger ones.
- The model saw images that Phase 4b had first processed to a longest side of 384 px, lanczos (ml/datasets/brain-tumor.json processing), then resized to 224 x 224 without keeping the aspect ratio, one image at a time. The sidecar resizes an upload straight to 224 x 224 without keeping the aspect ratio, so an image prepared differently from the dataset (another size, crop or compression) can score differently.
- The score is not a calibrated probability: no calibration step follows training, and the threshold is chosen on validation images; the hold-out expected calibration error is 0.0688 (data/imaging-test/brain-tumor/metrics.json ece). The app shows the score from 0 to 1 with its risk band and the hold-out sensitivity, never a percentage confidence.
- How often each risk band of the app held a positive image on the hold-out (data/imaging-test/brain-tumor/predictions.csv, counted by write_model_card.py; bands as in src/diseases/predictors/predictImaging.ts imagingBands): low band (score below 0.10509): 57 of 530 images positive (rate 0.1075, Wilson 95% [0.0839, 0.1368]), mean score 0.0139; medium band (0.10509 to below 0.552545): 61 of 78 images positive (rate 0.7821, Wilson 95% [0.6784, 0.8592]), mean score 0.3103; high band (0.552545 or above): 878 of 881 images positive (rate 0.9966, Wilson 95% [0.99, 0.9988]), mean score 0.9784. Where the mean score is far from the observed rate, the score overstates or understates how often the condition was present in that band; the rate also depends on how common the condition is in this hold-out.
- An answer comes from one trained model's score, not a diagnosis; it can be confidently wrong.

## Sources

| File | SHA-256 |
|---|---|
| ml/artifacts/imaging-staging/brain-tumor/model.torchscript | 83511bbe3e2b85cacdcd969d6e640e6bdc8d809f484abbbb6d7ded47bfb7ef71 |
| ml/artifacts/imaging-staging/brain-tumor/torch-meta.json | c2e9d2574fe1f8cbaa8330a54d9674571c1be406cf7b07d70498f6179fedbb08 |
| data/imaging-test/brain-tumor/metrics.json | 1c676c4f0a8ca3225ea5cf653605635d3eefa69664454f54b1b8b5d5958adfdc |
| data/imaging-test/brain-tumor/predictions.csv | c2d7552a148ce434c9bbca175aa3b74c85be07404ded29ce64192043d9aea0b0 |
| ml/artifacts/imaging-staging/brain-tumor/gate.json | 824f3fc9e7978f741c82e6e3e9dade487511d7bbb58183205f24955d135f42b8 |
| ml/datasets/brain-tumor.json | f190ffca7bd5e3369931ac67a14e36fd195dfdf6138f9b016e98b7ba9ab4a21a |
| ml/datasets/training-settings.json | 9810d157f083212cb93d211d88c981620ec8423b3785b36b26a218a01072ca0c |
| data/imaging-test/brain-tumor/holdout-subsets.json | 8484cd98060b8f47842a2435816e5c04bedf4b67b2ff18b60c191dabde96fdf3 |
| <data root>/imaging/brain-tumor/split-report.json | 7d6f140946eb70812e216412f57c2d0ee2d2076ed40809ca91396599b70b1454 |
| <data root>/imaging/brain-tumor/split.csv | 205d947d3a2ec2f69ab6ac5399d2c50bb67f5a64d4169249e565cbe92b3a0c75 |
| <data root>/imaging/brain-tumor/checks/duplicates.json | 8f749958735be2047a21c710572726776e140fc4bab6046940d7e091d05ae820 |
| <data root>/imaging/brain-tumor/checks/shortcut.json | 08a35ec1963762070c248d2a085d69524116654401c5e8296d6e3699fd6ce80b |
| <data root>/imaging/brain-tumor/checks/metadata-probe.json | 64e87ebcb358c0aa83223363695bffdf675f5a2b9cfe25c9227b75603ce444af |
| <data root>/imaging/brain-tumor/checks/volume-duplicates.json | bf503d851ab36f9e9d4cc6a016dd5c08d0e8d572b746bb01d92eb7901e4b8699 |
| <data root>/imaging/brain-tumor/checks/baselines.json | ffc48450a7e2ab93d798a31217320d4053046ca709f9c19b9d609ff515af792f |

Public copy (2026-12-15): `trainingSettings.weights.where` in `ml/artifacts/imaging/brain-tumor/torch-meta.json` and `ml/datasets/training-settings.json` named the training machine's Windows account; this copy says `user` instead. Nothing the model reads changed. The served torch-meta.json now has SHA-256 a63516f6689e6728a6a060a6984dfa4711350c94fbc95f973de62118411572dd, and `metrics.json` and `holdout-subsets.json` were bound to it, so their rows above are new. The rows for the staging torch-meta.json and for training-settings.json keep their hashes from promotion. See docs/public-copy.md.

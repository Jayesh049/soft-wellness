# Model card: Hazy retina view consistent with cataract (fundus photo) (cataract)

**NOT SERVED.** This model is not served: it FAILED the gate (check_staged_gate.py on 2026-10-08T08:34:12+00:00; failed: non-disease baselines), so it was not promoted (promote_staged_model.py refuses a model that fails the gate) and the app does not use it. The Gate section below gives the evidence. The app shows no number for it and gives no answer from it. Its hold-out numbers are recorded below under Audit only, so that nothing about the run is hidden.

Written by ml/scripts/write_model_card.py on 2026-10-08. Every number below names the file it was copied from; the Sources section lists those files with their SHA-256.

## Task

- Task: A hazy view of the retina consistent with cataract; blurry photos can also score high. (ml/datasets/cataract.json task)
- About the task: ODIR-5K training set as mirrored by bumbledeep/odir: fundus photographs from several Chinese hospitals and cameras (Canon, Zeiss, Kowa per the card), every file already cropped and resized to 512x512 upstream. One row per eye. Cataract here is a fundus-photograph finding (a hazy or washed-out view of the retina through an opaque lens), not a slit-lamp diagnosis. (ml/datasets/cataract.json taskNote)
- Modality: colour fundus photograph (RGB)
- Answers: hazy_view_consistent_with_cataract when the model score is at or above the threshold, else no_hazy_view_found (torch-meta.json)

## Intended use and not intended use

- Intended: education and portfolio demonstration of an honestly evaluated image classifier for this task, on colour fundus photograph (RGB) like those of the dataset below. Its answer is a triage signal for learning, never a diagnosis.
- Not intended: diagnosis, screening or any clinical decision; images of another modality, view or body part; images processed differently from the dataset (the model saw images that Phase 4b had first processed to a longest side of 384 px, lanczos (ml/datasets/cataract.json processing), then resized to 224 x 224 without keeping the aspect ratio); patients or devices unlike the dataset's (see Known limits).

## Data

- Source: bumbledeep/odir on Hugging Face (ODIR-5K training set, Kaggle 'ocular-disease-recognition-odir5k' preprocessed images) (train-and-holdout), https://huggingface.co/datasets/bumbledeep/odir
  - Licence: unspecified at source (accepted by the user on 2026-10-07) (https://www.kaggle.com/api/v1/datasets/view/andrewmvd/ocular-disease-recognition-odir5k)
  - Citation: Ocular Disease Intelligent Recognition (ODIR-2019), Peking University, the National Institute of Health Data Science and the Institute of Artificial Intelligence at Peking University, Shanggong Medical Technology Co., Ltd and the Advanced Institute of Information Technology at Peking University (https://odir2019.grand-challenge.org/dataset/); shared on Kaggle by Larxel (andrewmvd, ocular-disease-recognition-odir5k); mirror bumbledeep/odir on Hugging Face. (citation not verified against the source)
  - May be shown: yes, with attribution (Validation Lab samples come from the hold-out)
- Positive: 3: cataract
- Negative: 0: normal
- Labels read from: label_code column; the label column carries the matching text on every row (the card has no code table)
- Split: grouped by patient (patient_id; group id odir-pNNNN, or odir-pAAAA+pBBBB for patient IDs that share a photograph), 0.3 of the groups held out, seed 20261007; exact and near-duplicate copies are merged into one cluster and kept on one side (split_grouped.py).

| Part | Negative images | Positive images | Groups | Clusters | From |
|---|---|---|---|---|---|
| train | 2006 | 188 | 1395 | 1387 | split-report.json counts.train |
| holdout | 858 | 93 | 600 | 596 | split-report.json counts.holdout |

## Training

- Settings fixed before training in ml/datasets/training-settings.json (fixed 2026-10-08T01:25:00+05:30); resolved block SHA-256 7873e96f39f23da1d41200ec98c0611b75fe536020d1284029f0ef52a4b59621 (torch-meta.json).
- Model: resnet18 with torchvision ResNet18_Weights.IMAGENET1K_V1 weights, a one-unit head, input 224 x 224.
- Optimiser: AdamW, weight decay 0.0001; head only for 2 epochs at 0.001, then the whole network at 0.0001; batch 32.
- Epochs: at most 20, early stopping on validation AUROC with patience 4; this run trained 9 epochs (stopped early: True).
- Class weighting: pos_weight = negative / positive images of the training part (after the validation part is carved out); pos_weight 10.871622.
- Augmentation (fundus): {"horizontalFlip": 0.5, "verticalFlip": 0, "rot90": false, "affine": {"degrees": 10, "translate": [0.03, 0.03], "scale": [0.95, 1.05]}, "colorJitter": {"brightness": 0.15, "contrast": 0.15, "saturation": 0.1, "hue": 0}}
- Validation: 0.2 of the train rows, whole split.csv clusters (the merged patient, case, lesion or subject groups), stratified by cluster composition (negative, positive, mixed), as split_grouped.py groups the split itself; 437 images in 277 clusters. The hold-out was never used for training, early stopping, the threshold or any training setting.
- Threshold: 0.112519, after training, the restored best model scores the validation part; the threshold is the validation probability (6 decimals) that maximises Youden's J = sensitivity + specificity - 1 with 'positive when probability >= threshold'; ties go to the lowest such probability (the more sensitive one). The hold-out is never used.
- Validation numbers at that threshold (not hold-out numbers): AUROC 0.9897, sensitivity 1.0, specificity 0.9471, Youden J 0.947103 (torch-meta.json validation.atThreshold).
- Seed 20261007; versions {"python": "3.14.5", "torch": "2.13.0+cpu", "torchvision": "0.28.0+cpu", "numpy": "2.4.6", "pillow": "11.3.0"}; run cataract-run1-20261008T070322Z, 5044 s of wall-clock time from start to finish (torch-meta.json run.durationSeconds).
- How the settings were fixed (ml/datasets/training-settings.json fixedHistory): Written 2026-10-08 00:30 +05:30; gate.requireAurocAboveChance added 01:10 after a stand-in model passed the other conditions on the real breast-cancer hold-out; final 01:25. No model had been trained at any of these times (ml/datasets/training-runs.jsonl did not exist).
- Training runs of this slug in Phase 4c (ml/datasets/training-runs.jsonl): 1 finished, 0 failed.

## Audit: hold-out results of a model that is NOT served

These numbers are recorded for audit. The model is not served and the app shows none of them.

| Measure | Value | 95% interval | Interval method | From |
|---|---|---|---|---|
| Hold-out images | 951 | | | ml/artifacts/imaging-staging/cataract/eval/metrics.json samples |
| Accuracy | 0.9359 | [0.9185, 0.9497] | Wilson (images) | ml/artifacts/imaging-staging/cataract/eval/metrics.json accuracy, accuracyCi95 |
| AUROC | 0.9772 | [0.9581, 0.9921] | stratified image bootstrap, 2000 resamples | ml/artifacts/imaging-staging/cataract/eval/metrics.json auroc, aurocCi95 |
| Sensitivity | 0.9462 | [0.8803, 0.9768] | Wilson (images) | ml/artifacts/imaging-staging/cataract/eval/metrics.json sensitivity, sensitivityCi95 |
| Specificity | 0.9347 | [0.9162, 0.9494] | Wilson (images) | ml/artifacts/imaging-staging/cataract/eval/metrics.json specificity, specificityCi95 |
| Brier score | 0.0299 | | | ml/artifacts/imaging-staging/cataract/eval/metrics.json brier |
| Expected calibration error | 0.0238 | | 10 equal-width bins | ml/artifacts/imaging-staging/cataract/eval/metrics.json ece |
| Threshold | 0.112519 | | | ml/artifacts/imaging-staging/cataract/eval/metrics.json threshold |
| Accuracy, cluster bootstrap | | [0.9181, 0.9527] | 596 clusters, 2000 resamples | ml/artifacts/imaging-staging/cataract/eval/metrics.json clusterBootstrap.accuracyCi95 |
| AUROC, cluster bootstrap | | [0.958, 0.9926] | 596 clusters | ml/artifacts/imaging-staging/cataract/eval/metrics.json clusterBootstrap.aurocCi95 |
| Sensitivity, cluster bootstrap | | [0.8842, 0.9898] | 596 clusters | ml/artifacts/imaging-staging/cataract/eval/metrics.json clusterBootstrap.sensitivityCi95 |
| Specificity, cluster bootstrap | | [0.9156, 0.9524] | 596 clusters | ml/artifacts/imaging-staging/cataract/eval/metrics.json clusterBootstrap.specificityCi95 |

Confusion counts at the threshold (ml/artifacts/imaging-staging/cataract/eval/metrics.json confusion): true positives 88, false negatives 5, true negatives 802, false positives 56.

The Wilson and image-bootstrap intervals treat every image as independent. Images of one patient, case, lesion or subject are not, so the cluster-bootstrap intervals (whole split.csv clusters resampled) are the more honest ones where a cluster holds several images.

## Leakage and duplicate checks

- Duplicates (<data root>/imaging/cataract/checks/duplicates.json): verdict inconclusive; byte-identical images across the split 0; pHash near copies across the split 0 (within 0 bits); files differing from manifest.csv 0; same-frame check absent (not recorded pairs, not recorded across the split).
- Covered: exact copies (SHA-256); same-geometry near copies in any 90-degree turn or mirror image (16x16 average hash; DCT pHash of manifest.csv). Not covered: re-cropped or rescaled copies of one frame: no current checks/same-frame.json for this slug.
- Shortcut check, train (<data root>/imaging/cataract/checks/shortcut.json): ok; geometry-only accuracy 0.7614, metadata-only accuracy 0.8375, majority class 0.7614, source-geometry signal False.
- Shortcut check, holdout (<data root>/imaging/cataract/checks/shortcut.json): ok; geometry-only accuracy 0.8658, metadata-only accuracy 0.899, majority class 0.8658, source-geometry signal False.
- Held-out metadata-only accuracy 0.9107 against the model's accuracy 0.9359 (ml/artifacts/imaging-staging/cataract/eval/metrics.json).
- Content duplicate check (the user's rule 2 of 2026-10-08): where the 256-bit average hash cannot judge the images (unrelated images already look alike to it), its verdict is inconclusive, and the gate accepts that only when ml/datasets/cataract.json names a slug-specific content check and that check's verdict is ok; otherwise inconclusive fails. A content check the config names must be ok whatever the hash verdict. Hash verdict here: inconclusive. Named check: <data root>/imaging/cataract/checks/same-eye.json; verdict 'ok'; accepted. Partial coverage: the check itself cannot judge 123 image(s) (lowStructureImages, by label code {'0': 6, '2': 3, '3': 114}): no vessel is visible on these (mostly dense cataracts); the search cannot tell their copies from look-alikes, and the pixel test (exact colours) is all that covers them. For those images only the SHA-256 check and the pHash check (within 0 bits) rule out copies across the split. The rule accepts the check on its verdict, so this does not block; it is stated here so that it is not hidden.

## Non-disease baselines

Rule (the user's decision of 2026-10-08): a model trained on rebuilt data is served only when the lower bound of its hold-out AUROC 95% interval is above the hold-out AUROC of the strongest non-disease baseline. A baseline knows nothing about the disease: a logistic regression or a depth-3 decision tree trained on the training split on one set of image or file facts, scored on the same hold-out (<data root>/imaging/cataract/checks/baselines.json, written by ml/scripts/compute_baselines.py).

| Baseline | Status | Learner | Hold-out AUROC | 95% interval | Hold-out accuracy | Counts toward the bar | From |
|---|---|---|---|---|---|---|---|
| metadata only | computed | logistic regression | 0.9386 | [0.9191, 0.9558] | 0.918 | yes | baselines.json baselines[metadata] |
| image size and mode | computed | logistic regression | 0.5 | [0.5, 0.5] | 0.9022 | yes | baselines.json baselines[size-mode] |
| file size | computed | logistic regression | 0.93 | [0.9089, 0.9499] | 0.9148 | yes | baselines.json baselines[file-size] |
| brightness and contrast | computed | logistic regression | 0.7097 | [0.6465, 0.7698] | 0.9033 | yes | baselines.json baselines[brightness-contrast] |
| sharpness or blur | computed | logistic regression | 0.9765 | [0.9649, 0.9868] | 0.9579 | yes | baselines.json baselines[sharpness] |
| border or framing fraction | computed | decision tree (depth 3) | 0.594 | [0.5488, 0.6351] | 0.9022 | yes | baselines.json baselines[border-framing] |
| slice position | not-applicable |  |  |  |  | not applicable: the manifest records none of these fields for this slug | baselines.json baselines[slice-position] |
| green-channel disc sharpness (the 4b cataract probe) | computed | logistic regression | 0.9732 | [0.9596, 0.9848] | 0.9558 | yes | baselines.json baselines[probe:green-disc-sharpness] |
| 4b image probe, sharpness (recorded) | recorded |  | 0.9732 |  | 0.9527 | yes | baselines.json baselines[probe:4b-image-probe] |
| 4b metadata probe, savedBytes (recorded) | recorded |  | 0.8807 |  | 0.9253 | yes | baselines.json baselines[probe:4b-metadata-probe] |

Hold-out majority-class rate 0.9022 (baselines.json data.holdout.majorityRate). Features and method per baseline: baselines.json baselines[].features, howComputed and method; a recorded Phase 4b probe lists every probe family it read in baselines[].families.

- Strongest non-disease baseline: sharpness or blur, hold-out AUROC 0.9765 (baselines.json).
- Model: lower bound of the hold-out AUROC 95% interval 0.958 (metrics.json clusterBootstrap.aurocCi95 (whole clusters); the lower of the image and cluster bootstrap bounds).
- Margin (model lower bound minus the strongest baseline): -0.0185.
- Verdict: the model does NOT clear the strongest non-disease baseline, so it is not served.
- Caveat: A cataract blurs the view of the retina, so the sharpness baselines measure part of the disease itself. The user decided on 2026-10-08 that a cataract model must still clear them, and that the task reads 'a hazy view of the retina consistent with cataract'. (baselines.json caveats)

## Gate

check_staged_gate.py on 2026-10-08T08:34:12+00:00: FAILED (ml/artifacts/imaging-staging/cataract/gate.json).

- pass: slug: ml/datasets/cataract.json status 'ingested'
- pass: staged files: all four under ml/artifacts/imaging-staging/cataract
- pass: split: split.csv 7e440cf72c41; torch-meta.json trained on 7e440cf72c41; split-report.json split 7e440cf72c41 from manifest f902cf7db7aa (manifest.csv now f902cf7db7aa)
- pass: settings: recorded settings equal ml/datasets/training-settings.json; fixed 2026-10-08T01:25:00+05:30, run started 2026-10-08T07:03:22+00:00
- pass: one run: 1 finished run(s) ['cataract-run1-20261008T070322Z'] in ml/datasets/training-runs.jsonl; torch-meta.json run cataract-run1-20261008T070322Z; the staged files are the ones that run wrote
- pass: hold-out: status 'ok', note 'held-out', layout 'split', hold-out 'imaging/cataract/split.csv'
- pass: hash binding: model 5952c92c3c4f (metrics.json 5952c92c3c4f), torch-meta 67712d087138 (metrics.json 67712d087138), threshold 0.112519 (torch-meta 0.112519)
- pass: recompute: every number recomputes from predictions.csv, AUROC bootstrap included, and clusterBootstrap from predictions.csv and the split.csv clusters
- pass: hold-out files: 951 hold-out rows on disk hash to a2af84619212 (metrics.json a2af84619212); predictions.csv lists exactly them
- pass: re-score: 24 hold-out images re-scored by the staged model give exactly the probabilities in predictions.csv
- pass: hold-out size: at least the fixed minimum (images 951, positive 93, negative 858, groups 600; minimum {"minImages": 760, "minGroups": 0, "minPositive": 70, "minNegative": 689}; plan section 5: about 88 cataract and 862 normal hold-out eyes)
- pass: duplicates: hash verdict inconclusive (aHash base rate 0.266: the hash cannot judge these images), accepted on the content check named in ml/datasets/cataract.json: checks/same-eye.json (verdict 'ok'); 0 exact, 0 pHash copies across the split, same-frame absent, bound to this hold-out and training set; PARTIAL COVERAGE: checks/same-eye.json cannot judge 123 image(s) (lowStructureImages, by label code {'0': 6, '2': 3, '3': 114}); for them only the SHA-256 check and the pHash check (within 0 bits) rule out copies
- info: content check coverage: checks/same-eye.json cannot judge 123 image(s) (by label code {'0': 6, '2': 3, '3': 114}): no vessel is visible on these (mostly dense cataracts); the search cannot tell their copies from look-alikes, and the pixel test (exact colours) is all that covers them. The user's rule 2 accepts the check on its verdict, so this does not block; it is reported so that the gap is not hidden.
- pass: shortcut: shortcut.json train ok, shortcut.json holdout ok, metrics.json held-out ok, torch-meta.json training ok
- info: source geometry: source-geometry signal (report with any score): {'train': False, 'holdout': False}
- pass: better than chance: AUROC 95% interval [0.9581, 0.9921] lies above 0.5 (metrics.json aurocCi95)
- FAIL: non-disease baselines: model AUROC lower bound 0.958 (metrics.json clusterBootstrap.aurocCi95 (whole clusters)) is NOT above the strongest non-disease baseline, sharpness or blur at hold-out AUROC 0.9765 (margin -0.0185)
- info: cluster bootstrap: 596 clusters: AUROC [0.958, 0.9926], accuracy [0.9181, 0.9527]

## Known limits

- ODIR-5K training set as mirrored by bumbledeep/odir: fundus photographs from several Chinese hospitals and cameras (Canon, Zeiss, Kowa per the card), every file already cropped and resized to 512x512 upstream. One row per eye. Cataract here is a fundus-photograph finding (a hazy or washed-out view of the retina through an opaque lens), not a slit-lamp diagnosis. (ml/datasets/cataract.json taskNote)
- 30% of patient groups held out, stratified by label (as the plan says), seed 20261007, nearDuplicateMaxDistance 0. Binding split of 2026-10-08 (3,145 images, 1,995 groups; images and groups): train 2,006 normal (1,293 groups) and 188 cataract (135); hold-out 858 normal (553) and 93 cataract (62), majority rate 0.902. 7 clusters of identical pHashes merged (19 groups, largest 10 images, 0.3%); 0 exact copies; 0 groups and 0 patients on both sides; the 5 linked groups (odir-p2487+p3185, odir-p2365+p3047, odir-p0271+p0282, odir-p0031+p0105, odir-p1309+p3078) all fell in train. The plan estimated 88 cataract and 862 normal hold-out eyes. Compared on the same manifest (in memory, nothing written): at 2 bits the hold-out would hold 68 cataract eyes, and the share of hold-out cataract eyes with no visible vessel would fall from 0.376 to 0.279 (train 0.446), because one 124-image look-alike cluster (83 normal, 41 cataract) is pinned to train; at 4 bits refused (40.6%); at 6 bits refused (77.9%). pHash distances are always even here (32 of 64 bits set in every hash). Hold-out confidence: 93 positives in 62 groups give a sensitivity interval of roughly +-6 to 10 points. (ml/datasets/cataract.json splitNote)
- 3,358 patients in 6,392 rows; every image.path is <patient_id>_<left|right>.jpg with the same id; at most one left and one right eye per patient (3,034 with both, 164 left only, 160 right only); age and sex identical across a patient's rows. Rows 0 to 3,193 are right eyes and 3,194 to 6,391 left eyes, as the plan says. Patients 2487 and 3185 (both 63, male) have the same two photographs pixel for pixel: one person under two IDs, merged into one group with one copy of each eye kept. Correction of 2026-10-08 (review:cataract, fix:cataract): that was not the only one. Four more eyes sit under two patient IDs whose records differ (sameEyeCheck): 2365_left = 3047_left and 271_right = 282_right (the same photograph in another colour rendering), 105_right = 31_right (the same eye, another exposure), all normal; and 3078_left (normal) = 1309_left (glaucoma). The thumbnail test cannot see them. Each pair's patient IDs become one group; one image of each normal pair is kept; 3078_left and 1309_left are both dropped (the labels contradict each other). The age and sex of these linked records are not reliable (ageSexConflict on their rows). (ml/datasets/cataract.json group.note)
- Label quality: Known label-quality caveats, not relabelled (review:cataract finding 5, confirmed by fix:cataract on 2026-10-08 from a look at every image below). The labels equal the source on every row (the review re-derived all 3,149). But at least 10 of the 281 cataract-labelled eyes (3.6%) show a clear fundus with sharp vessels and a clear disc, so nothing in the photograph supports the label, and several normal-labelled eyes look hazy. ODIR's per-eye labels may come from the clinical record rather than from this photograph; that is undocumented. This limits the sensitivity and specificity any model can reach on these labels, and the model card must say that roughly 3 to 4% of cataract labels are not visible on the photograph. The list comes from a look at the 18 sharpest cataract-labelled and some of the haziest normal-labelled eyes, so it is a lower bound. checks/image-probe.json says on which side of the split each image sits. (ml/datasets/cataract.json labelQualityCaveats.note)
- Provenance: The cataract patients were numbered as one block: 216 of the 293 cataract eyes have patient IDs 2100 to 2249, and 32 of the 33 normal eyes with IDs 2000 to 2249 are fellow eyes of cataract patients (glaucoma likewise sits in 1000 to 1499). The IDs look assigned by diagnosis group. The light-frame capture format sits inside that block (2174 to 2182), so at least part of it came from a separate capture setup. The fundus-box geometry separates the block from the rest only weakly (AUROC 0.65 to 0.67), and the original camera resolution cannot be checked because every file was resized to 512x512 upstream. A patient-grouped hold-out draws its cataract eyes from the same block, so it cannot show how the model does on cataract photographs from other cameras. Pixel evidence (review:cataract finding 4, re-run by fix:cataract on the final 3,145 images): many photographs in the block carry the same lens-dust spots and central reflex at fixed frame positions across patients, also on fellow normal eyes (2143_left, 2149_left, 2190_left, 2191_left), so they mark a device, not the class. A dust template made from 6 seed images (2187_right, 2189_left, 2189_right, 2152_left, 2153_right, 2158_left; seed groups left out) ranks cataract over normal at AUROC 0.685 (0.696 on images with visible vessels, 0.764 on the hold-out); its top 2% (63 images) are 41 cataract and 22 normal (base rate 8.7%), 35 of them with IDs 2000 to 2249, 22 in the hold-out; among normal eyes it separates the block from the rest at AUROC 0.692. The same-eye search found the same marks: of the 24 different-eye pairs above its review bar, 17 share dust or a reflex (11 inside the slug, 6 with a pool glaucoma image), and 6 of the 11 sit across the split, all cataract eyes of neighbouring patients in the block (2112/2113, 2121/2122, 2151/2152/2153). A patient-grouped split cannot remove a device signature shared by many patients, and check_shortcut_leakage.py (geometry only) cannot see it. Phase 4c must report hold-out metrics separately for the 29 hold-out cataract eyes outside IDs 2100 to 2249 (sharpness baseline there AUROC 0.952) and the fellow-eye comparison (15 hold-out patients with one eye of each class; the sharpness baseline ranks the cataract eye higher in 93.3%), from checks/image-probe.json holdoutSubsets and fellowEyes. (ml/datasets/cataract.json provenanceNote)
- The hold-out comes from the same dataset as the training images. No external test set was used, so the numbers say nothing about other hospitals, devices or populations.
- The model saw images that Phase 4b had first processed to a longest side of 384 px, lanczos (ml/datasets/cataract.json processing), then resized to 224 x 224 without keeping the aspect ratio, one image at a time. The sidecar resizes an upload straight to 224 x 224 without keeping the aspect ratio, so an image prepared differently from the dataset (another size, crop or compression) can score differently.
- The score is not a calibrated probability: no calibration step follows training, and the threshold is chosen on validation images; the hold-out expected calibration error is 0.0238 (ml/artifacts/imaging-staging/cataract/eval/metrics.json ece). The app shows the score from 0 to 1 with its risk band and the hold-out sensitivity, never a percentage confidence.
- How often each risk band of the app held a positive image on the hold-out (ml/artifacts/imaging-staging/cataract/eval/predictions.csv, counted by write_model_card.py; bands as in src/diseases/predictors/predictImaging.ts imagingBands): low band (score below 0.112519): 5 of 807 images positive (rate 0.0062, Wilson 95% [0.0026, 0.0144]), mean score 0.0082; medium band (0.112519 to below 0.55626): 7 of 38 images positive (rate 0.1842, Wilson 95% [0.0922, 0.3342]), mean score 0.2765; high band (0.55626 or above): 81 of 106 images positive (rate 0.7642, Wilson 95% [0.675, 0.8348]), mean score 0.9248. Where the mean score is far from the observed rate, the score overstates or understates how often the condition was present in that band; the rate also depends on how common the condition is in this hold-out.
- An answer comes from one trained model's score, not a diagnosis; it can be confidently wrong.

## Sources

| File | SHA-256 |
|---|---|
| ml/artifacts/imaging-staging/cataract/model.torchscript | 5952c92c3c4fd1a0105f1c26af09585507755d8b5b14877dd285b658fe5b7b63 |
| ml/artifacts/imaging-staging/cataract/torch-meta.json | 67712d0871383478fec822100e7c1fe18b29303f907eefecb010fad7e643d4d9 |
| ml/artifacts/imaging-staging/cataract/eval/metrics.json | e80f5f594f335af74b053056d1798e5be8531aa0bd5ca2388dfc1d21b8c0da17 |
| ml/artifacts/imaging-staging/cataract/eval/predictions.csv | 1bec9266edbd605e24f54cd0a728dfb8a6334b8076fb253f1d1f7de9cae40513 |
| ml/artifacts/imaging-staging/cataract/gate.json | fcf37102aaa8b08494f3502b2447b1ac937022e2e8a000e5217d3675f28f457c |
| ml/datasets/cataract.json | 4c9812d4ef556fe73f724745e7ef4415830447f5bf7c12aa9c8ac0a0d19d9893 |
| ml/datasets/training-settings.json | 9810d157f083212cb93d211d88c981620ec8423b3785b36b26a218a01072ca0c |
| <data root>/imaging/cataract/split-report.json | 7597fb2b7fca428cffddbf4e27d8d17ffacfe4dde24fc22c3bc1ed12acc1150c |
| <data root>/imaging/cataract/checks/duplicates.json | eb03b089e2532ff1457825467ef2a32beb089545f1b30f79b576e5efec2557ef |
| <data root>/imaging/cataract/checks/shortcut.json | 1d151bc8bccdd18c87a2831bfc6bb8cbdb20f0d1ad024715acef03de32760db7 |
| <data root>/imaging/cataract/checks/metadata-probe.json | 654ca9862bd476c0b9b978816e6180fb4c2f9a704339ba42914bdaf25c7cd0d0 |
| <data root>/imaging/cataract/checks/same-eye.json | 6136c7b52597d81d505ef92a12f735f102368a60043a354df17f259ed9e35d51 |
| <data root>/imaging/cataract/checks/baselines.json | 2cabf030cb57e7e55680fe32c28ecb6e22ac77e5400b963080699f3f4276846b |

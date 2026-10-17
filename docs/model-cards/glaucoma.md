# Model card: Glaucomatous optic neuropathy (fundus photo) (glaucoma)

**NOT SERVED.** This model is not served: it FAILED the gate (check_staged_gate.py on 2026-10-08T15:50:43+00:00; failed: non-disease baselines), so it was not promoted (promote_staged_model.py refuses a model that fails the gate) and the app does not use it. The Gate section below gives the evidence. The app shows no number for it and gives no answer from it. Its hold-out numbers are recorded below under Audit only, so that nothing about the run is hidden.

**Decision of 2026-10-14 (the user):** glaucoma stays not served and is not retrained. A vessel-based optic-disc locator was built and tried on 2026-10-13; every version strong enough to fix the 17 crops that miss the disc broke 6 to 36 crops that were right, so the kept version only re-centres crops slightly, the same 17 still miss and the split is unchanged (ml/datasets/glaucoma.json preCrop.locatorReview). A second run would mostly have been a second try on the same hold-out.

Written by ml/scripts/write_model_card.py on 2026-10-08. Every number below names the file it was copied from; the Sources section lists those files with their SHA-256.

## Task

- Task: Glaucomatous optic neuropathy (GON) vs no GON on a colour fundus photograph. (ml/datasets/glaucoma.json task)
- About the task: One hospital (Hillel Yaffe Medical Center, Hadera, Israel, 2022 to 2024), one camera (TOPCON DRI OCT Triton, 45 degree field). GON- photographs come from patients seen in the same clinic for other causes. Ordinary phone or other-camera uploads are out of distribution. (ml/datasets/glaucoma.json taskNote)
- Modality: colour fundus photograph (RGB)
- Answers: glaucoma_suspected when the model score is at or above the threshold, else no_glaucoma_findings (torch-meta.json)

## Intended use and not intended use

- Intended: education and portfolio demonstration of an honestly evaluated image classifier for this task, on colour fundus photograph (RGB) like those of the dataset below. Its answer is a triage signal for learning, never a diagnosis.
- Not intended: diagnosis, screening or any clinical decision; images of another modality, view or body part; images processed differently from the dataset (the model saw images that Phase 4b had first processed to a longest side of 384 px, lanczos (ml/datasets/glaucoma.json processing), then resized to 224 x 224 without keeping the aspect ratio); patients or devices unlike the dataset's (see Known limits).

## Data

- Source: Hillel Yaffe Glaucoma Dataset (HYGD) v1.1.0 on PhysioNet (train-and-holdout), https://physionet.org/content/hillel-yaffe-glaucoma-dataset/1.1.0/
  - Licence: Open Data Commons Attribution License v1.0 (ODC-By 1.0) (https://physionet.org/content/hillel-yaffe-glaucoma-dataset/view-license/1.1.0/)
  - Citation: Abramovich O, Pizem H, Fhima J, Berkowitz E, Gofrit B, Baskin M, Meisel M, Van Eijgen J, Blumenthal E, Behar J. Hillel Yaffe Glaucoma Dataset (HYGD): A Gold-Standard Annotated Fundus Dataset for Glaucoma Detection (version 1.1.0). PhysioNet (2026). RRID:SCR_007345. https://doi.org/10.13026/m92s-0z95
  - May be shown: yes, with attribution (Validation Lab samples come from the hold-out)
- Positive: GON+: glaucomatous optic neuropathy, diagnosed by a full ophthalmic examination (visual acuity, IOP, gonioscopy, dilated fundus exam, OCT of the RNFL and macula, 24-2 and 10-2 visual fields) with follow-up. The project page states the follow-up two ways: the Labeling section says patients 'are followed up for at least a year', the Inclusion Criteria say 'Minimum follow-up period of 6 months with at least two follow-up examinations'. Quote both, or say 'at least 6 months (the page also says a year)', when the wording reaches the app in Phase 4c.
- Negative: GON-: no GON: patients examined in the same ophthalmology clinic for other causes, without a GON diagnosis
- Labels read from: Labels.csv column Label (values exactly 'GON+' and 'GON-')
- Split: grouped by patient (Labels.csv column Patient; group id hygd-pNNN, or hygd-pAAA+pBBB... for Patient IDs merged because they share a byte-identical image), 0.3 of the groups held out, seed 20261007; exact and near-duplicate copies are merged into one cluster and kept on one side (split_grouped.py).

| Part | Negative images | Positive images | Groups | Clusters | From |
|---|---|---|---|---|---|
| train | 135 | 387 | 198 | 198 | split-report.json counts.train |
| holdout | 62 | 153 | 85 | 85 | split-report.json counts.holdout |

## Input crop before the model

Every training and hold-out image was cut the same way before Phase 4b resized it, by the rule 'optic-disc' (ml/datasets/glaucoma.json preCrop.rule). An upload must get the same crop before the model scores it; the model has never seen an uncropped image.

- Decision: The user's decision of 2026-10-08 (question 'Glaucoma: full eye photos let a model cheat', answer 'Crop to the optic disc and re-check'): re-download HYGD, cut each photo to the optic-disc area, re-run the shortcut checks. Re-ingested on 2026-10-08 by build:glaucoma-crop. (ml/datasets/glaucoma.json preCrop.decision)
- Why: On the full field (rule fundus-disc of 2026-10-07) the photographer's framing predicted the label: GON+ photographs are mostly disc-centred, GON- mostly macula-centred, and the disc position alone reached hold-out AUROC 0.956 (shortcutBaselines.beforeDiscCrop.strongestRecordedThen). A crop centred on the optic disc removes where the disc sits from the pixels and keeps the part of the photograph where glaucomatous optic neuropathy shows (the disc, its cup and the rim around it). (ml/datasets/glaucoma.json preCrop.why)
- How: ml/scripts/ingest/glaucoma.py, the same steps for every image of both classes, before imaging_process: (1) fundus_crop: the fundus box from row and column profiles (at least 1% of pixels with luma above 10), the largest circle in that box shrunk to 97%, the square around it, black outside the circle (radius R); (2) locate_optic_disc (label-free; the label is not an argument): on that square resized to 512 px, the maximum inside 0.88 R and outside white glare (blurred blue / red above 0.65, grown by 41 px) of three z-scores, each clipped to +-4: a cleaned disc-sized bright blob (grey closing 11 px, opening 21 px, Difference of Gaussians 0.05 minus 0.18 R), a compact bright spot (the 4b Difference of Gaussians, 7 minus 21 px at 384 px) and 0.5 x the vessel density (black top-hat of the CLAHE green channel); (3) optic_disc_crop: the square of half-side 0.25 R (0.5 R across, about 2.2 optic-disc diameters, about 456 px of the source) centred on the located disc, cut from the full-resolution square without resampling, black where it leaves the square and outside the fundus circle, and black outside its own inscribed circle (the same mask for every crop); (4) imaging_process: Lanczos to 384 x 384, JPEG q95. manifest.csv extra keeps the source file's facts (fileWidth, fileHeight, fileFormat, fileBytes, qualityScore), the authors' fundus box (fundusBox) and where the saved crop sits in the file (discOrigin: its left and top in source pixels; discDiameter: its side in source pixels; the same keys the full-field crop used, which compute_baselines.py turns into the source framing). checks/disc-crop.csv holds, per crop, the located disc (shares of R), the locator's score and its parts, the 4b locator's second opinion (gap, disagree above 0.15 R), the fundus side and the share of the crop circle beyond the fundus edge. (ml/datasets/glaucoma.json preCrop.how)
- At serving: A model trained on these crops needs the same three steps on every upload before it is scored (fundus_crop, locate_optic_disc, optic_disc_crop); a photograph without a visible disc, or of another camera, is out of distribution. The locator misses the disc on about 2% of these photographs, most of them eyes with large peripapillary atrophy (locatorReview), and would miss it on such uploads too. (ml/datasets/glaucoma.json preCrop.serving)

Review of the crops (ml/datasets/glaucoma.json preCrop.locatorReview):

- Crops looked at on their source photograph: 737 (ml/datasets/glaucoma.json preCrop.locatorReview.looked). Three looks on 2026-10-08, each at the source photograph with the crop circle drawn (scratch contact sheets, viewed). build:glaucoma-crop: a seeded random sample, the images where the 4b locator disagrees by more than 0.15 R, the 24 lowest locator scores, then 32 saved crops. review:glaucoma-crop: its own seeded random sample of 192, with the source around each crop. fix:glaucoma-crop: every one of the 737 images (the whole field and a window 2.2 crop sides wide per image), closer views of 33 doubtful crops and, for the eyes with large peripapillary atrophy, a window 3 crop sides wide to find where the central vessels leave the eye (the disc centre). A crop counts as wrong when that disc centre lies outside the crop circle.
- Miss rate: Every image looked at: 17 of 737 crops miss the disc (2.3%): 14 of 540 GON+ (2.6%) and 3 of 197 GON- (1.5%). The two random samples together (226 distinct images, 14 in both) agree: 3 of 116 GON+ and 1 of 110 GON-. build:glaucoma-crop reported 3 misses and a bound of about 6% from its 48 random images; review:glaucoma-crop found 4 more (7 in all) and the look at every image 10 more (17 in all), 8 of those 10 in eyes with large atrophy. (ml/datasets/glaucoma.json preCrop.locatorReview.missRate)
- Crops that miss their target, 17 in all (ml/datasets/glaucoma.json preCrop.locatorReview.wrongCrops, ml/datasets/glaucoma.json preCrop.locatorReview.wrongCount):
  - GON+ (14): images/9_0.jpg, images/67_0.jpg, images/79_0.jpg, images/98_0.jpg, images/109_4.jpg, images/158_0.jpg, images/167_1.jpg, images/169_0.jpg, images/169_1.jpg, images/169_2.jpg, images/169_3.jpg, images/170_1.jpg, images/170_3.jpg, images/170_5.jpg
  - GON- (3): images/256_0.jpg, images/256_1.jpg, images/262_0.jpg
- By split: train GON+ 12, GON- 2; holdout GON+ 2, GON- 1 (ml/datasets/glaucoma.json preCrop.locatorReview.wrongBySplit). In the hold-out: images/98_0.jpg, images/167_1.jpg, images/262_0.jpg (ml/datasets/glaucoma.json preCrop.locatorReview.wrongBySplit.holdoutImages); the hold-out numbers below include these images as scored, on a crop that misses the intended region.
- Borderline: For 158_0, 169_1 and 169_2 the disc centre lies just past the crop edge (about 1.1 to 1.3 crop radii from the crop centre, judged by eye), so part of the disc is still in the crop; the others are 1.4 crop radii or more away. In eyes with large atrophy the disc margin is hard to see, so the atrophy count may be off by one or two either way. (ml/datasets/glaucoma.json preCrop.locatorReview.borderline)
- Off centre but inside: The disc centre is inside the circle but off centre (about 0.7 to 0.9 crop radii) in images/131_0.jpg, 36_5, 36_7, 170_0, 170_2, 170_4 and 238_0; counted as right. (ml/datasets/glaucoma.json preCrop.locatorReview.offCentreButInside)
- Label skew: Most misses are GON+ eyes with large peripapillary atrophy. Atrophy around the disc is itself more common in glaucoma, so such a crop still shows a glaucoma-related sign, but not the cup and rim the crop was meant to show; a model trained on these crops could learn the atrophy instead. The probes in image-probe.json score these crops like every other one: they measure what the saved crops give away, whatever a crop holds. (ml/datasets/glaucoma.json preCrop.locatorReview.labelSkew)
- Decision: Kept as they are: the rule is automatic and the same for every image, as it would be at serving, and no position was corrected by hand. If glaucoma is ever allowed to train on these crops, first either make the locator robust to large atrophy (for example weigh where the vessels converge above the brightest blob, checked on these 17) and re-ingest, or drop the 17 with the reason; the app's upload path would meet the same failure on eyes with large atrophy. (ml/datasets/glaucoma.json preCrop.locatorReview.decision)
- Why the locator missed (ml/datasets/glaucoma.json preCrop.locatorReview.why):
  - peripapillaryAtrophy: 9_0, 67_0, 158_0, 169_0 to 169_3, 170_1, 170_3 and 170_5 (GON+, patients 9, 67, 158, 169 and 170): a pale area of atrophy several disc diameters across, larger and brighter than the disc, wins the disc-sized blob score, so the crop sits on the atrophy and the disc (where the vessels leave the eye) lies at or past its edge. The other images of patient 170, and those of patient 36 with the same kind of atrophy, are right or off centre.
  - glareOrLesion: 167_1 (GON+): a yellow-white rim glare whose blue / red stays below the glare cut outshines a dim disc; 256_0 and 256_1 (GON-, one eye): a large pale central lesion while the disc sits at the field edge; 262_0 (GON-): a pale area beside the disc, the disc beyond the upper-left edge.
  - hazeOrMottling: 98_0 (GON+): mottled bright tissue beside a dull round disc; 109_4 (GON+): reddish haze, the disc below and right of the crop; 79_0 (GON+): the crop sits on the vessel trunk above a disc dimmed by haze.

## Training

- Settings fixed before training in ml/datasets/training-settings.json (fixed 2026-10-08T01:25:00+05:30); resolved block SHA-256 0d44429e391042a80b9a1dbf1a13e9d033e10830db8e0b25ea9f2dcd7effd768 (torch-meta.json).
- Model: resnet18 with torchvision ResNet18_Weights.IMAGENET1K_V1 weights, a one-unit head, input 224 x 224.
- Optimiser: AdamW, weight decay 0.0001; head only for 2 epochs at 0.001, then the whole network at 0.0001; batch 32.
- Epochs: at most 20, early stopping on validation AUROC with patience 4; this run trained 11 epochs (stopped early: True).
- Class weighting: pos_weight = negative / positive images of the training part (after the validation part is carved out); pos_weight 0.329073.
- Augmentation (fundus): {"horizontalFlip": 0.5, "verticalFlip": 0, "rot90": false, "affine": {"degrees": 10, "translate": [0.03, 0.03], "scale": [0.95, 1.05]}, "colorJitter": {"brightness": 0.15, "contrast": 0.15, "saturation": 0.1, "hue": 0}}
- Validation: 0.2 of the train rows, whole split.csv clusters (the merged patient, case, lesion or subject groups), stratified by cluster composition (negative, positive, mixed), as split_grouped.py groups the split itself; 106 images in 40 clusters. The hold-out was never used for training, early stopping, the threshold or any training setting.
- Threshold: 0.4018, after training, the restored best model scores the validation part; the threshold is the validation probability (6 decimals) that maximises Youden's J = sensitivity + specificity - 1 with 'positive when probability >= threshold'; ties go to the lowest such probability (the more sensitive one). The hold-out is never used.
- Validation numbers at that threshold (not hold-out numbers): AUROC 0.9122, sensitivity 0.9459, specificity 0.7812, Youden J 0.727196 (torch-meta.json validation.atThreshold).
- Seed 20261007; versions {"python": "3.14.5", "torch": "2.13.0+cpu", "torchvision": "0.28.0+cpu", "numpy": "2.4.6", "pillow": "11.3.0"}; run glaucoma-run1-20261008T150145Z, 2283 s of wall-clock time from start to finish (torch-meta.json run.durationSeconds); epoch 3 alone took 1456.4 s against a median epoch of 86.7 s (torch-meta.json history), so the process was paused during it (for example while the computer slept) and the wall-clock time overstates the compute time.
- How the settings were fixed (ml/datasets/training-settings.json fixedHistory): Written 2026-10-08 00:30 +05:30; gate.requireAurocAboveChance added 01:10 after a stand-in model passed the other conditions on the real breast-cancer hold-out; final 01:25. No model had been trained at any of these times (ml/datasets/training-runs.jsonl did not exist).
- Training runs of this slug in Phase 4c (ml/datasets/training-runs.jsonl): 1 finished, 0 failed.

## Audit: hold-out results of a model that is NOT served

These numbers are recorded for audit. The model is not served and the app shows none of them.

| Measure | Value | 95% interval | Interval method | From |
|---|---|---|---|---|
| Hold-out images | 215 | | | ml/artifacts/imaging-staging/glaucoma/eval/metrics.json samples |
| Accuracy | 0.8093 | [0.7515, 0.8562] | Wilson (images) | ml/artifacts/imaging-staging/glaucoma/eval/metrics.json accuracy, accuracyCi95 |
| AUROC | 0.8571 | [0.7996, 0.9099] | stratified image bootstrap, 2000 resamples | ml/artifacts/imaging-staging/glaucoma/eval/metrics.json auroc, aurocCi95 |
| Sensitivity | 0.8954 | [0.8369, 0.9346] | Wilson (images) | ml/artifacts/imaging-staging/glaucoma/eval/metrics.json sensitivity, sensitivityCi95 |
| Specificity | 0.5968 | [0.4725, 0.7098] | Wilson (images) | ml/artifacts/imaging-staging/glaucoma/eval/metrics.json specificity, specificityCi95 |
| Brier score | 0.1414 | | | ml/artifacts/imaging-staging/glaucoma/eval/metrics.json brier |
| Expected calibration error | 0.0996 | | 10 equal-width bins | ml/artifacts/imaging-staging/glaucoma/eval/metrics.json ece |
| Threshold | 0.4018 | | | ml/artifacts/imaging-staging/glaucoma/eval/metrics.json threshold |
| Accuracy, cluster bootstrap | | [0.7571, 0.8609] | 85 clusters, 2000 resamples | ml/artifacts/imaging-staging/glaucoma/eval/metrics.json clusterBootstrap.accuracyCi95 |
| AUROC, cluster bootstrap | | [0.7842, 0.9214] | 85 clusters | ml/artifacts/imaging-staging/glaucoma/eval/metrics.json clusterBootstrap.aurocCi95 |
| Sensitivity, cluster bootstrap | | [0.8381, 0.9508] | 85 clusters | ml/artifacts/imaging-staging/glaucoma/eval/metrics.json clusterBootstrap.sensitivityCi95 |
| Specificity, cluster bootstrap | | [0.4655, 0.7223] | 85 clusters | ml/artifacts/imaging-staging/glaucoma/eval/metrics.json clusterBootstrap.specificityCi95 |

Confusion counts at the threshold (ml/artifacts/imaging-staging/glaucoma/eval/metrics.json confusion): true positives 137, false negatives 16, true negatives 37, false positives 25.

The Wilson and image-bootstrap intervals treat every image as independent. Images of one patient, case, lesion or subject are not, so the cluster-bootstrap intervals (whole split.csv clusters resampled) are the more honest ones where a cluster holds several images.

Specificity per hold-out group of the negative class (ml/artifacts/imaging-staging/glaucoma/eval/predictions.csv and <data root>/imaging/glaucoma/split.csv, counted by write_model_card.py at the threshold 0.4018; images of one group are not independent, so these Wilson intervals are optimistic and the cluster-bootstrap specificity interval above is the honest one): hygd-p259 5 of 6 true negatives (specificity 0.8333, Wilson 95% [0.4365, 0.9699]); hygd-p214 2 of 4 true negatives (specificity 0.5, Wilson 95% [0.15, 0.85]); hygd-p189 1 of 3 true negatives (specificity 0.3333, Wilson 95% [0.0615, 0.7923]); hygd-p211 3 of 3 true negatives (specificity 1.0, Wilson 95% [0.4385, 1.0]); hygd-p241 2 of 3 true negatives (specificity 0.6667, Wilson 95% [0.2077, 0.9385]); hygd-p255 2 of 3 true negatives (specificity 0.6667, Wilson 95% [0.2077, 0.9385]); hygd-p276 3 of 3 true negatives (specificity 1.0, Wilson 95% [0.4385, 1.0]); hygd-p201 1 of 2 true negatives (specificity 0.5, Wilson 95% [0.0945, 0.9055]); hygd-p202 1 of 2 true negatives (specificity 0.5, Wilson 95% [0.0945, 0.9055]); hygd-p204 2 of 2 true negatives (specificity 1.0, Wilson 95% [0.3424, 1.0]); hygd-p208 0 of 2 true negatives (specificity 0.0, Wilson 95% [0.0, 0.6576]); hygd-p220 0 of 2 true negatives (specificity 0.0, Wilson 95% [0.0, 0.6576]); and 18 more groups with 27 negative images. The negative side rests on 30 group(s) and 62 images; the largest, hygd-p259, gives 6 of them (0.0968).

## Leakage and duplicate checks

- Duplicates (<data root>/imaging/glaucoma/checks/duplicates.json): verdict inconclusive; byte-identical images across the split 0; pHash near copies across the split 0 (within 0 bits); files differing from manifest.csv 0; same-frame check absent (not recorded pairs, not recorded across the split).
- Covered: exact copies (SHA-256); same-geometry near copies in any 90-degree turn or mirror image (16x16 average hash; DCT pHash of manifest.csv). Not covered: re-cropped or rescaled copies of one frame: no current checks/same-frame.json for this slug.
- Shortcut check, train (<data root>/imaging/glaucoma/checks/shortcut.json): ok; geometry-only accuracy 0.7414, metadata-only accuracy 0.7165, majority class 0.7414, source-geometry signal False.
- Shortcut check, holdout (<data root>/imaging/glaucoma/checks/shortcut.json): ok; geometry-only accuracy 0.7116, metadata-only accuracy 0.693, majority class 0.7116, source-geometry signal False.
- Held-out metadata-only accuracy 0.693 against the model's accuracy 0.8093 (ml/artifacts/imaging-staging/glaucoma/eval/metrics.json).
- Content duplicate check (the user's rule 2 of 2026-10-08): where the 256-bit average hash cannot judge the images (unrelated images already look alike to it), its verdict is inconclusive, and the gate accepts that only when ml/datasets/glaucoma.json names a slug-specific content check and that check's verdict is ok; otherwise inconclusive fails. A content check the config names must be ok whatever the hash verdict. Hash verdict here: inconclusive. Named check: <data root>/imaging/glaucoma/checks/same-eye.json; verdict 'ok'; accepted.

## Non-disease baselines

Rule (the user's decision of 2026-10-08): a model trained on rebuilt data is served only when the lower bound of its hold-out AUROC 95% interval is above the hold-out AUROC of the strongest non-disease baseline. A baseline knows nothing about the disease: a logistic regression or a depth-3 decision tree trained on the training split on one set of image or file facts, scored on the same hold-out (<data root>/imaging/glaucoma/checks/baselines.json, written by ml/scripts/compute_baselines.py). Only features the model can see count toward the bar (the user's decision of 2026-10-08): the sidecar receives one image and nothing else, so a baseline built from facts of the source file, of the photographer's framing or of the dataset's fields is computed and listed below as a known data quirk, but stays out of the bar.

| Baseline | Status | Learner | Hold-out AUROC | 95% interval | Hold-out accuracy | Seen by the model | Counts toward the bar | From |
|---|---|---|---|---|---|---|---|---|
| metadata only | computed | logistic regression | 0.9581 | [0.93, 0.9805] | 0.8512 | not cropOriginX, cropOriginY, cropSideShare, discDiameter, fileFormat, fileHeight, fileWidth, fundusMarginBottom, fundusMarginLeft, fundusMarginRight, fundusMarginTop, preCrop, qualityScore, source, sourceBits, sourceFileBytes, sourceHeight, sourceMode, sourceWidth, upscaled, windowHigh, windowLow | no: features the model never sees: sourceWidth, sourceHeight, sourceBits, sourceMode, upscaled, fileWidth, fileHeight, fileFormat, sourceFileBytes, windowLow, windowHigh, source, qualityScore, discDiameter, preCrop, fundusMarginLeft, fundusMarginTop, fundusMarginRight, fundusMarginBottom, cropOriginX, cropOriginY, cropSideShare (the sidecar receives only the processed image, never the source file, the manifest or the photographer's framing; recorded as a known data quirk and not counted toward the bar by the user's decision of 2026-10-08) | baselines.json baselines[metadata] |
| image size and mode | computed | logistic regression | 0.7705 | [0.7068, 0.8312] | 0.7302 | not fileFormat, fileHeight, fileWidth, sourceBits, sourceHeight, sourceMode, sourceWidth, upscaled | no: features the model never sees: sourceWidth, sourceHeight, sourceBits, sourceMode, upscaled, fileWidth, fileHeight, fileFormat (the sidecar receives only the processed image, never the source file, the manifest or the photographer's framing; recorded as a known data quirk and not counted toward the bar by the user's decision of 2026-10-08) | baselines.json baselines[size-mode] |
| file size | computed | logistic regression | 0.6228 | [0.5359, 0.7015] | 0.7302 | not sourceFileBytes | no: features the model never sees: sourceFileBytes (the sidecar receives only the processed image, never the source file, the manifest or the photographer's framing; recorded as a known data quirk and not counted toward the bar by the user's decision of 2026-10-08) | baselines.json baselines[file-size] |
| brightness and contrast | computed | decision tree (depth 3) | 0.5166 | [0.4396, 0.5885] | 0.7302 | all features | yes | baselines.json baselines[brightness-contrast] |
| sharpness or blur | computed | logistic regression | 0.7226 | [0.6484, 0.7954] | 0.707 | all features | yes | baselines.json baselines[sharpness] |
| border or framing fraction | computed | decision tree (depth 3) | 0.7637 | [0.6903, 0.8317] | 0.7953 | all features | yes | baselines.json baselines[border-framing] |
| slice position | not-applicable |  |  |  |  |  | not applicable: the manifest records none of these fields for this slug | baselines.json baselines[slice-position] |
| saved image facts (size, mode and bytes of the processed image) | computed | logistic regression | 0.6285 | [0.5412, 0.711] | 0.7163 | all features | yes | baselines.json baselines[saved-image] |
| 4b image probe, imageStatistics (all 28 global statistics of the crop) (recorded) | recorded |  | 0.827 |  | 0.8326 | all features | yes | baselines.json baselines[probe:4b-image-probe] |
| 4b metadata probe, savedImageMargins (pixels of the saved crop) (recorded) | recorded |  | 0.6346 |  | 0.786 | all features | yes | baselines.json baselines[probe:4b-metadata-probe] |
| 4b metadata probe, sourceFileMarginsFraming (source file facts, the authors' margins and the source framing together) (recorded; features the model never sees) | recorded |  | 0.979 |  | 0.9349 | none of the features | no: features the model never sees: authorsCropMargins, fileBytes, fileFormat, fileSizeImageSizeFormat, fileWidthHeight, fundusDiameter, qualityScore, sourceFileAll, sourceFileAndMargins, sourceFileMarginsFraming, sourceFraming (the sidecar receives only the processed image, never the source file, the manifest or the photographer's framing; recorded as a known data quirk and not counted toward the bar by the user's decision of 2026-10-08) | baselines.json baselines[probe:4b-metadata-probe:unseen] |

Hold-out majority-class rate 0.7116 (baselines.json data.holdout.majorityRate). Features and method per baseline: baselines.json baselines[].features, howComputed and method; a recorded Phase 4b probe lists every probe family it read in baselines[].families.

Known data quirks (baselines built from features the model never sees; recorded, not counted toward the bar): 4b metadata probe, sourceFileMarginsFraming (source file facts, the authors' margins and the source framing together) (recorded; features the model never sees) 0.979 (baselines.json baselines[probe:4b-metadata-probe:unseen]); metadata only 0.9581 (baselines.json baselines[metadata]); image size and mode 0.7705 (baselines.json baselines[size-mode]); file size 0.6228 (baselines.json baselines[file-size]). Strongest of them: 4b metadata probe, sourceFileMarginsFraming (source file facts, the authors' margins and the source framing together) (recorded; features the model never sees) at hold-out AUROC 0.979 (baselines.json strongestUnseen). These numbers say how much the source files, the framing or the dataset's fields give away about the label in this dataset; the model cannot use them, so they do not set its bar, but an archive-level cue of this size means the hold-out numbers describe this archive, not the disease in general.

- Strongest non-disease baseline: 4b image probe, imageStatistics (all 28 global statistics of the crop) (recorded), hold-out AUROC 0.827 (baselines.json).
- Model: lower bound of the hold-out AUROC 95% interval 0.7842 (metrics.json clusterBootstrap.aurocCi95 (whole clusters); the lower of the image and cluster bootstrap bounds).
- Margin (model lower bound minus the strongest baseline): -0.0428.
- Verdict: the model does NOT clear the strongest non-disease baseline, so it is not served.
- Caveat: Features the model never sees reach hold-out AUROC 0.979 (4b metadata probe, sourceFileMarginsFraming (source file facts, the authors' margins and the source framing together) (recorded; features the model never sees), probe:4b-metadata-probe:unseen), above the bar of 0.827: a known quirk of the source files, the photographer's framing or the dataset's fields, recorded and not counted (the user's decision of 2026-10-08: only features the model can see count toward the bar). (baselines.json caveats)

## Gate

check_staged_gate.py on 2026-10-08T15:50:43+00:00: FAILED (ml/artifacts/imaging-staging/glaucoma/gate.json).

- pass: slug: ml/datasets/glaucoma.json status 'ingested'
- pass: staged files: all four under ml/artifacts/imaging-staging/glaucoma
- pass: split: split.csv 682f0e00139f; torch-meta.json trained on 682f0e00139f; split-report.json split 682f0e00139f from manifest fef34b3833fe (manifest.csv now fef34b3833fe)
- pass: settings: recorded settings equal ml/datasets/training-settings.json; fixed 2026-10-08T01:25:00+05:30, run started 2026-10-08T15:01:45+00:00
- pass: one run: 1 finished run(s) ['glaucoma-run1-20261008T150145Z'] in ml/datasets/training-runs.jsonl; torch-meta.json run glaucoma-run1-20261008T150145Z; the staged files are the ones that run wrote
- pass: hold-out: status 'ok', note 'held-out', layout 'split', hold-out 'imaging/glaucoma/split.csv'
- pass: hash binding: model 7287995e65d3 (metrics.json 7287995e65d3), torch-meta 4d06f4b1213f (metrics.json 4d06f4b1213f), threshold 0.4018 (torch-meta 0.4018)
- pass: recompute: every number recomputes from predictions.csv, AUROC bootstrap included, and clusterBootstrap from predictions.csv and the split.csv clusters
- pass: hold-out files: 215 hold-out rows on disk hash to 252a5122ccb8 (metrics.json 252a5122ccb8); predictions.csv lists exactly them
- pass: re-score: 24 hold-out images re-scored by the staged model give exactly the probabilities in predictions.csv
- pass: hold-out size: at least the fixed minimum (images 215, positive 153, negative 62, groups 85; minimum {"minImages": 179, "minGroups": 0, "minPositive": 131, "minNegative": 48}; plan section 6 plan B: about 224 hold-out images, about 164 GON+ and 60 GON-)
- pass: duplicates: hash verdict inconclusive (aHash base rate 0.6326: the hash cannot judge these images), accepted on the content check named in ml/datasets/glaucoma.json: checks/same-eye.json (verdict 'ok'); 0 exact, 0 pHash copies across the split, same-frame absent, bound to this hold-out and training set
- pass: shortcut: shortcut.json train ok, shortcut.json holdout ok, metrics.json held-out ok, torch-meta.json training ok
- info: source geometry: source-geometry signal (report with any score): {'train': False, 'holdout': False}
- pass: better than chance: AUROC 95% interval [0.7996, 0.9099] lies above 0.5 (metrics.json aurocCi95)
- FAIL: non-disease baselines: model AUROC lower bound 0.7842 (metrics.json clusterBootstrap.aurocCi95 (whole clusters)) is NOT above the strongest non-disease baseline, 4b image probe, imageStatistics (all 28 global statistics of the crop) (recorded) at hold-out AUROC 0.827 (margin -0.0428)
- info: cluster bootstrap: 85 clusters: AUROC [0.7842, 0.9214], accuracy [0.7571, 0.8609]

## Known limits

- One hospital (Hillel Yaffe Medical Center, Hadera, Israel, 2022 to 2024), one camera (TOPCON DRI OCT Triton, 45 degree field). GON- photographs come from patients seen in the same clinic for other causes. Ordinary phone or other-camera uploads are out of distribution. (ml/datasets/glaucoma.json taskNote)
- Plan B: 30% of patient groups held out, stratified by label. HYGD has no external test set here; plan A (train on ODIR, test on all of HYGD) is not prepared. split.csv of the optic-disc crops (2026-10-08, build:glaucoma-crop): train 522 images (387 GON+ in 128 groups, 135 GON- in 70 groups; 198 clusters), hold-out 215 images (153 GON+ in 55 groups, 62 GON- in 30 groups; 85 clusters). The full-field split of the same day had train 500 / hold-out 237 (175 GON+ in 54 groups): its two identical-pHash clusters changed the seeded shuffle, so 31 of its 54 GON+ hold-out groups are in this hold-out; the 30 GON- hold-out groups are the same. The plan B estimate was 224 (164/60). The hold-out is never used for training, early stopping, threshold choice or model selection; the shortcut probes fit on train rows only. (ml/datasets/glaucoma.json splitNote)
- 288 Patient values: 0 to 288 without 182 (the README says IDs start at 1; the data starts at 0). The x of every x_y.jpg equals its Patient, and the image numbers of each patient run 0..n-1 (1 to 14 images per patient). GON+ patients are IDs 0 to 186 and GON- patients 187 to 288. SHA256SUMS.txt lists 10 repeated image hashes: 4 within one patient (56, 86, 94, 148) and 6 across two IDs (65_5 = 110_0, 81_1 = 110_1, 81_0 = 110_2, 81_2 = 180_2, all GON+; 187_0 = 197_0 and 239_0 = 257_0, GON-). So a Patient ID does not always mean a distinct person; the linked IDs are merged into one group (hygd-p065+p081+p110+p180, hygd-p187+p197, hygd-p239+p257), one copy of each repeated image is kept, split_grouped.py merges groups whose images share a pHash exactly (nearDuplicateMaxDistance 0: on the full field this joined hygd-p029+p071+p111 and hygd-p049+p119; on the optic-disc crops no two groups share a pHash, so no cluster is merged), and sameEyeCheck looks for one eye under two Patient IDs (none found on the full field after review, none on the crops). The page lists no laterality, so the two eyes of a patient cannot be told apart; both always stay on one side. (ml/datasets/glaucoma.json group.note)
- The hold-out comes from the same dataset as the training images. No external test set was used, so the numbers say nothing about other hospitals, devices or populations.
- Every image was cropped by the rule 'optic-disc' before the model saw it (section Input crop before the model); an upload that is not cropped the same way, or on which the crop's locator fails, is out of distribution, and the crops the review found to miss their target are listed there by name.
- The model saw images that Phase 4b had first processed to a longest side of 384 px, lanczos (ml/datasets/glaucoma.json processing), then resized to 224 x 224 without keeping the aspect ratio, one image at a time. The sidecar resizes an upload straight to 224 x 224 without keeping the aspect ratio, so an image prepared differently from the dataset (another size, crop or compression) can score differently.
- The score is not a calibrated probability: no calibration step follows training, and the threshold is chosen on validation images; the hold-out expected calibration error is 0.0996 (ml/artifacts/imaging-staging/glaucoma/eval/metrics.json ece). The app shows the score from 0 to 1 with its risk band and the hold-out sensitivity, never a percentage confidence.
- How often each risk band of the app held a positive image on the hold-out (ml/artifacts/imaging-staging/glaucoma/eval/predictions.csv, counted by write_model_card.py; bands as in src/diseases/predictors/predictImaging.ts imagingBands): low band (score below 0.4018): 16 of 53 images positive (rate 0.3019, Wilson 95% [0.1952, 0.4354]), mean score 0.1179; medium band (0.4018 to below 0.7009): 19 of 32 images positive (rate 0.5938, Wilson 95% [0.4226, 0.7448]), mean score 0.5505; high band (0.7009 or above): 118 of 130 images positive (rate 0.9077, Wilson 95% [0.8456, 0.9464]), mean score 0.9417. Where the mean score is far from the observed rate, the score overstates or understates how often the condition was present in that band; the rate also depends on how common the condition is in this hold-out.
- An answer comes from one trained model's score, not a diagnosis; it can be confidently wrong.

## Sources

| File | SHA-256 |
|---|---|
| ml/artifacts/imaging-staging/glaucoma/model.torchscript | 7287995e65d35aa9247eff567abfa3e32cf229157f1b9381e486fe63c4abf599 |
| ml/artifacts/imaging-staging/glaucoma/torch-meta.json | 4d06f4b1213f2302c6c3e746e87a8188b47f592d6276c28530d2884e5d1f9db7 |
| ml/artifacts/imaging-staging/glaucoma/eval/metrics.json | 809c162cb479d006c9a4a3f6608e14b85c7413146ccfd79a3d0d9770ed58989b |
| ml/artifacts/imaging-staging/glaucoma/eval/predictions.csv | 3cfa0aa5484e6b7920042bde04d2f47b13e9f805ebe1aac86a63a4638debfa47 |
| ml/artifacts/imaging-staging/glaucoma/gate.json | fddff926dec269a4c3b49117ff95e4782c5fca4af4d8152e4f078f6dabb22d9b |
| ml/datasets/glaucoma.json | 707566af8d878471ad0b2df8a1c412067a84fbae27c3d226fe807e2dc22ddfc3 |
| ml/datasets/training-settings.json | 9810d157f083212cb93d211d88c981620ec8423b3785b36b26a218a01072ca0c |
| <data root>/imaging/glaucoma/split-report.json | cd98195a05421759e851e4df668ec06f7b5aa180a2d60082ca5b8ff436cffd7a |
| <data root>/imaging/glaucoma/split.csv | 682f0e00139f4b57877208f4bb023ed09853aac8da65d9ced773a19e035f3940 |
| <data root>/imaging/glaucoma/checks/duplicates.json | 1c4cc9cd0c326a2f15dc5c42d5deb9b5ed8c01c5cc5eae3aee37080e394461cf |
| <data root>/imaging/glaucoma/checks/shortcut.json | 0838e64c3f2d22c16b333334cddf7e42a9b77d08d4e8c555c8347f806ba0ebff |
| <data root>/imaging/glaucoma/checks/metadata-probe.json | cf4af805bab139b3f35c1eafba0fa400688b8f0f015ff92005dc3d7c61d71ce1 |
| <data root>/imaging/glaucoma/checks/same-eye.json | c013bb94051c34588a3b84c0af4780ab9def06726e1aef8c7f855edaa39c8437 |
| <data root>/imaging/glaucoma/checks/baselines.json | 6662d02bc06fce943b9088b70d0bd55236ad722dcc55e8cabe327be716bed2d9 |

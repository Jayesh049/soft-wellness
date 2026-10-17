# Model card: Any diabetic retinopathy (fundus photo) (diabetic-retinopathy)

**NOT SERVED.** This model is not served: the user decided on 2026-10-15 to keep it not served (ml/datasets/diabetic-retinopathy.json servedDecision): its official hold-out (DeepDRiD Set-B and Set-C) has fewer images and fewer patients than the fixed hold-out minimum, and no recorded merge caused the shortfall, so no exception applies; the test set is too small to measure the model, so the hold-out was not evaluated. It has not been promoted (promote_staged_model.py) and the app does not use it. The app shows no number for it and gives no answer from it. Its hold-out was never evaluated, so this card gives no number measured on it (the Gate section gives only its size); the only scores below are validation numbers, from the validation part of the training patients.

Written by ml/scripts/write_model_card.py on 2026-10-16. Every number below names the file it was copied from; the Sources section lists those files with their SHA-256.

## Task

- Task: Any diabetic retinopathy (ICDR grade 1 to 4) vs none (grade 0) on a colour fundus photograph. (ml/datasets/diabetic-retinopathy.json task)
- Modality: colour fundus photograph, regular fundus images only (RGB)
- Answers: retinopathy_findings when the model score is at or above the threshold, else no_retinopathy_findings (torch-meta.json)

## Intended use and not intended use

- Intended: education and portfolio demonstration of an image classifier for this task, on colour fundus photograph, regular fundus images only (RGB) like those of the dataset below. Its answer is a triage signal for learning, never a diagnosis. This model was never evaluated on its hold-out and is not served, so the app gives no answer from it.
- Not intended: diagnosis, screening or any clinical decision; images of another modality, view or body part; images processed differently from the dataset (the model saw images that Phase 4b had first processed to a longest side of 384 px, lanczos (ml/datasets/diabetic-retinopathy.json processing), then resized to 224 x 224 without keeping the aspect ratio); patients or devices unlike the dataset's (see Known limits).

## Data

- Source: DeepDRiD (github.com/deepdrdoc/DeepDRiD), regular fundus images (train-and-holdout), https://github.com/deepdrdoc/DeepDRiD
  - Licence: CC BY-SA 4.0 (Creative Commons Attribution Share Alike 4.0 International) (https://github.com/deepdrdoc/DeepDRiD/blob/master/LICENSE)
  - Citation: Liu R, Wang X, Wu Q, et al. DeepDRiD: Diabetic Retinopathy - Grading and Image Quality Estimation Challenge. Patterns, article 100512, 2022. doi 10.1016/j.patter.2022.100512
  - May be shown: yes, with attribution (Validation Lab samples come from the hold-out)
- Positive: 1, 2, 3, 4: any diabetic retinopathy (ICDR 1 to 4); grades 2 to 4 can give a 'referable' variant (extra.grade keeps the grade)
- Negative: 0: no apparent retinopathy
- Labels read from: Set-A and Set-B: left_eye_DR_Level / right_eye_DR_Level of regular-fundus-training.csv and regular-fundus-validation.csv (the column of the image's own eye, by the l/r letter of image_id); Set-C: DR_Levels of Challenge1_labels.xlsx. Meanings from Readme.docx: 0 no apparent retinopathy, 1 mild NPDR, 2 moderate NPDR, 3 severe NPDR, 4 PDR, 5 cannot be graded.
- Split: grouped by patient (patient_id (the number before the underscore of image_id, and the image folder)), 0.4 of the groups held out, seed 20261007; byte-identical copies (SHA-256) and near copies (pHash within 0 bits, split-report.json settings.max_distance) are merged into one cluster and kept on one side (split_grouped.py).

| Part | Negative images | Positive images | Groups | Clusters | From |
|---|---|---|---|---|---|
| train | 231 | 342 | 195 | 194 | split-report.json counts.train |
| holdout | 148 | 214 | 131 | 131 | split-report.json counts.holdout |

## Input crop before the model

Every training and hold-out image was cut the same way before Phase 4b resized it, by the rule 'fundus-circle-fit' (ml/datasets/diabetic-retinopathy.json preCrop.rule). An upload must get the same crop before the model scores it; the model has never seen an uncropped image.

- Why: review:diabetic-retinopathy finding 3, confirmed 2026-10-08: text is burned into 142 source photographs outside the fundus circle. 126 photographs of the 1976x1984 camera (42 patients) carry white top-left text, a Chinese character and a two-digit number that read as part of a name and an age; 116 of them are DR. 16 Set-A photographs (2230x1725 and 2232x1727, patients 27, 96, 120, 130 and 330) have a white background with red text giving an eye code and a capture date; 10 are DR. It is personal data the app could show, and a marker that goes with the label. A detector of pixels that differ from the background beyond 1.04 R, run on the saved images before the mask, found the same 142 images as the review's. (ml/datasets/diabetic-retinopathy.json preCrop.why)
- How: ml/scripts/ingest/diabetic-retinopathy.py fundus_circle() and disc_crop(), before imaging_process, for every image of both classes: the background from the four corners (black, or white above luma 128); fundus pixels differ from it (black: luma more than blackOffset above it; white: more than whiteOffset away), measured on every n-th pixel (n = round(longest side / fitLongestSide)); an opening of openingPx removes text strokes; the largest connected component is the fundus; a least-squares circle through the vertices of its convex hull, refitted twice on the vertices within hullTrim of the radius (a dark periphery or the frame edge cuts a chord, which adds only two vertices). The square around the circle is cut out (black padding where it leaves the image) and everything outside circleShrink of the circle is black, so the saved image is a 384 x 384 disc. A fit with less than minFill of fundus pixels inside the circle, or a radius outside 0.2 to 0.8 of the longest side, drops the image as 'no fundus circle found'. The file's own size stays in extra (fileWidth, fileHeight); discCentre, discRadius, discSide and discOrigin record the cut; outsideDiscPx and overlayOutsideDisc record what lay outside the circle (beyond overlayRadius, more than overlayShare of the image area). (ml/datasets/diabetic-retinopathy.json preCrop.how)
- Limits: The mask removes the text and the background colour, and the square cut removes the aspect ratio that told the cameras apart (382x384 against 365x384 before). It does not remove what lies inside the circle: the camera's rim notch and dust, the colour and brightness of the fundus (shortcutBaselines.pixelProbe), or the flat top and bottom chords of the 16 white-background photographs. (ml/datasets/diabetic-retinopathy.json preCrop.limits)

## Training

- Settings fixed before training in ml/datasets/training-settings.json (fixed 2026-10-08T01:25:00+05:30); resolved block SHA-256 18465507994bc8c35f6b31a2eb4f8a11a15ab65b0485a3ccc779f4597f057c27 (torch-meta.json).
- Model: resnet18 with torchvision ResNet18_Weights.IMAGENET1K_V1 weights, a one-unit head, input 224 x 224.
- Optimiser: AdamW, weight decay 0.0001; head only for 2 epochs at 0.001, then the whole network at 0.0001; batch 32.
- Epochs: at most 20, early stopping on validation AUROC with patience 4; this run trained 9 epochs (stopped early: True).
- Class weighting: pos_weight = negative / positive images of the training part (after the validation part is carved out); pos_weight 0.663043.
- Augmentation (fundus): {"horizontalFlip": 0.5, "verticalFlip": 0, "rot90": false, "affine": {"degrees": 10, "translate": [0.03, 0.03], "scale": [0.95, 1.05]}, "colorJitter": {"brightness": 0.15, "contrast": 0.15, "saturation": 0.1, "hue": 0}}
- Validation: 0.2 of the train rows, whole split.csv clusters (the merged patient, case, lesion or subject groups), stratified by cluster composition (negative, positive, mixed), as split_grouped.py groups the split itself; 114 images in 38 clusters. The hold-out was never used for training, early stopping, the threshold or any training setting.
- Threshold: 0.167168, after training, the restored best model scores the validation part; the threshold is the validation probability (6 decimals) that maximises Youden's J = sensitivity + specificity - 1 with 'positive when probability >= threshold'; ties go to the lowest such probability (the more sensitive one). The hold-out is never used.
- Validation numbers at that threshold (from the validation part of the training patients only; not hold-out numbers, as the hold-out was never evaluated): AUROC 0.8851, sensitivity 0.803, specificity 0.8542, Youden J 0.657197 (torch-meta.json validation.atThreshold).
- Seed 20261007; versions {"python": "3.14.5", "torch": "2.13.0+cpu", "torchvision": "0.28.0+cpu", "numpy": "2.4.6", "pillow": "11.3.0"}; run diabetic-retinopathy-run1-20261014T165258Z, 1528 s of wall-clock time from start to finish (torch-meta.json run.durationSeconds); epoch 3 took 1002.2 s, against a median epoch of 73.0 s (torch-meta.json history), so the process was paused or slowed during that epoch (for example while the computer slept, while a disk-space guard suspended it, or while other jobs shared the CPU) and the wall-clock time overstates the compute time.
- Dataset config: torch-meta.json dataset.configSha256 ab4ae0145df0e87c73e638da5b11e5e78c7098257c66db90d734990dfb3f607f is ml/datasets/diabetic-retinopathy.json as it was when the run finished (train_imaging_transfer.py reads the config at the start of the run but hashes the file when it writes torch-meta.json); the file now hashes to 839e76be0b745fdae8d38e97a3d9f44dc7ab6934d2fe390b2baecf715db7f970 (changed since; ml/datasets/diabetic-retinopathy.json keeps no configHistory, so the changes are not itemised on this card).
- How the settings were fixed (ml/datasets/training-settings.json fixedHistory): Written 2026-10-08 00:30 +05:30; gate.requireAurocAboveChance added 01:10 after a stand-in model passed the other conditions on the real breast-cancer hold-out; final 01:25. No model had been trained at any of these times (ml/datasets/training-runs.jsonl did not exist).
- Training runs of this slug in Phase 4c (ml/datasets/training-runs.jsonl): 1 finished, 0 failed.

## Hold-out results: not evaluated

No hold-out number of this model exists: the user decided on 2026-10-15 to keep it not served without evaluating the hold-out (ml/datasets/diabetic-retinopathy.json servedDecision), and no evaluation of it is on record (no ml/artifacts/imaging-staging/diabetic-retinopathy/eval/metrics.json). The Gate section gives the hold-out size against the fixed minimum.

## Leakage and duplicate checks

- Duplicates (<data root>/imaging/diabetic-retinopathy/checks/duplicates.json): verdict ok; byte-identical images across the split 0; pHash near copies across the split 0 (within 0 bits); files differing from manifest.csv 0; same-frame check absent (not recorded pairs, not recorded across the split).
- Covered: exact copies (SHA-256); same-geometry near copies in any 90-degree turn or mirror image (16x16 average hash; DCT pHash of manifest.csv). Not covered: re-cropped or rescaled copies of one frame: no current checks/same-frame.json for this slug.
- Shortcut check, train (<data root>/imaging/diabetic-retinopathy/checks/shortcut.json): ok; geometry-only accuracy 0.5969, metadata-only accuracy 0.5777, majority class 0.5969, source-geometry signal True.
- Shortcut check, holdout (<data root>/imaging/diabetic-retinopathy/checks/shortcut.json): ok; its accuracies are scored on the hold-out and are not repeated here, because this card gives no number measured on the hold-out.

## Non-disease baselines

Rule (the user's decision of 2026-10-08): a model trained on rebuilt data is served only when the lower bound of its hold-out AUROC 95% interval is above the hold-out AUROC of the strongest non-disease baseline. A baseline knows nothing about the disease: a logistic regression or a depth-3 decision tree trained on the training split on one set of image or file facts, scored on the same hold-out (<data root>/imaging/diabetic-retinopathy/checks/baselines.json, written by ml/scripts/compute_baselines.py). Only features the model can see count toward the bar (the user's decision of 2026-10-08): the sidecar receives one image and nothing else, so a baseline built from facts of the source file, of the photographer's framing or of the dataset's fields is computed and listed below as a known data quirk, but stays out of the bar.

Not applied: the rule compares the model's hold-out AUROC with the baselines, and this model was never evaluated on the hold-out (ml/datasets/diabetic-retinopathy.json servedDecision). compute_baselines.py did score its baselines on this split's hold-out (<data root>/imaging/diabetic-retinopathy/checks/baselines.json); because this card gives no number measured on the hold-out, their numbers are not repeated here. They describe the data, not this model, and the file is listed with its SHA-256 under Sources.

## Gate

The gate has not been run on this model: it needs a hold-out evaluation, and none was made (the user's decision of 2026-10-15, ml/datasets/diabetic-retinopathy.json servedDecision).

Hold-out size against the fixed minimum (counted from <data root>/imaging/diabetic-retinopathy/split.csv hold-out rows as check_staged_gate.py counts them; minimum from ml/datasets/training-settings.json gate.slugs.diabetic-retinopathy with gate.perClassFloor): images 362 against minImages 640 (short by 278); positive 214 against minPositive 30; negative 148 against minNegative 30; groups 131 against minGroups 160 (short by 29). The hold-out size condition of the gate would fail on these counts. Where the minimum comes from: plan section 7: 800 hold-out images from 200 patients (Set-B and Set-C) (gate.slugs.diabetic-retinopathy.source).

## Known limits

- 2026-10-08: patient_id equals the image_id prefix and the folder name on every row; 500 patients numbered 1 to 500, Set-A 300, Set-B 100, Set-C 100, none in two sets by number (the adapter asserts it); 4 images per patient (2 per eye; ids end in 1 to 4). No byte-identical source files (2,000 distinct git blob SHA-1). A patient number is an enrolment, not a person: the full same-eye search (review:diabetic-retinopathy, confirmed by fix:diabetic-retinopathy) found the left eye of patient 222 (Set-A) again as the left eye of patient 486 (Set-C). See sameEyeCheck. (ml/datasets/diabetic-retinopathy.json group.note)
- The hold-out comes from the same dataset as the training images. No external test set was used, so the numbers say nothing about other hospitals, devices or populations.
- Every image was cropped by the rule 'fundus-circle-fit' before the model saw it (section Input crop before the model); an upload that is not cropped the same way, or on which the crop's locator fails, is out of distribution, and the crops the review found to miss their target are listed there by name.
- The model saw images that Phase 4b had first processed to a longest side of 384 px, lanczos (ml/datasets/diabetic-retinopathy.json processing), then resized to 224 x 224 without keeping the aspect ratio, one image at a time. The sidecar resizes an upload straight to 224 x 224 without keeping the aspect ratio, so an image prepared differently from the dataset (another size, crop or compression) can score differently.
- The score is not a calibrated probability: no calibration step follows training, and the threshold is chosen on validation images.
- The validation numbers under Training come from 114 images in 38 clusters carved from the training patients (torch-meta.json validation.samples). They chose the epoch and the threshold, so they are optimistic, and they are not a measure of how the model does on new patients.
- An answer comes from one trained model's score, not a diagnosis; it can be confidently wrong.

## Sources

| File | SHA-256 |
|---|---|
| ml/artifacts/imaging-staging/diabetic-retinopathy/model.torchscript | f0adc2b6fcc68b6afc903836334ef3082ac3c3d1d3afbb41c9558e445b9c0034 |
| ml/artifacts/imaging-staging/diabetic-retinopathy/torch-meta.json | ec5063eaa7df8fc00836d0b8522f5d18d35fd4665a4c1b472722aa08cc1f59eb |
| ml/datasets/diabetic-retinopathy.json | 839e76be0b745fdae8d38e97a3d9f44dc7ab6934d2fe390b2baecf715db7f970 |
| ml/datasets/training-settings.json | 9810d157f083212cb93d211d88c981620ec8423b3785b36b26a218a01072ca0c |
| <data root>/imaging/diabetic-retinopathy/split-report.json | a91b874052b43a36fad7e5d729e6ee759182a9467cd942a57afdabdec10522ca |
| <data root>/imaging/diabetic-retinopathy/split.csv | d5b7d6d01de734799e5fa533cc8d6a71da6347cea6e701a0da35e07b79c34652 |
| <data root>/imaging/diabetic-retinopathy/checks/duplicates.json | 7935395f20e7c92c613e55b4fbbcd2a7db6287861ebf0130d6a6c3309460d10d |
| <data root>/imaging/diabetic-retinopathy/checks/shortcut.json | b676a466523090888e29353dd70ed18eea0f8b02dd2b6676b5d96a519f169491 |
| <data root>/imaging/diabetic-retinopathy/checks/metadata-probe.json | 7b44a7a578979fc3da604ca6bb4fafd496860461aba3fb07ce2cdf7309cafff4 |
| <data root>/imaging/diabetic-retinopathy/checks/baselines.json | 646d2a2b1171549dd1bea2aec1862a6f9948ca94609576f366ae8b347dfafe09 |

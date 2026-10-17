# Dataset card: diabetic-retinopathy (DeepDRiD fundus photographs)

Data root: `C:\SoftWellnessData\imaging\diabetic-retinopathy\`. Config: `ml/datasets/diabetic-retinopathy.json`. Plan: `docs/phase-4/dataset-plan.md` section 7. This card describes the data only. A model was trained (one run, `diabetic-retinopathy-run1-20261014T165258Z` in `ml/datasets/training-runs.jsonl`), but the hold-out was never scored, so no hold-out number exists for it.

## Status

Not served: trained, but the official hold-out (362 images, 131 patients) is below the fixed minimum of 640 images and 160 patients, so it was NOT evaluated; the user kept it not served on 2026-10-15 (`ml/datasets/diabetic-retinopathy.json` servedDecision; `ml/datasets/training-settings.json` gate minimum; `.tools/phase4-log/eval-diabetic-retinopathy.md`).

## Source

- Dataset: DeepDRiD, regular fundus images only (the ultra-widefield images are not used).
- Version: GitHub commit `56d8af71319803150d0e7b90533e0918c7bf85ee` (2022-07-27). Files read one at a time from raw.githubusercontent.com at that commit; each file's size and git blob SHA-1 must equal the recursive tree listing. 935 images fetched, 534,622,760 bytes (`source.json` notes, revisions).
- URL: https://github.com/deepdrdoc/DeepDRiD
- Licence: CC BY-SA 4.0 (the repository's LICENSE file). Share-alike applies only to redistributed adaptations of the data (`ml/datasets/diabetic-retinopathy.json` licenceNote).
- Citation: Liu R, Wang X, Wu Q, et al. DeepDRiD: Diabetic Retinopathy - Grading and Image Quality Estimation Challenge. Patterns, article 100512, 2022. doi 10.1016/j.patter.2022.100512. Verified from the BibTeX in the repository README at the pinned commit (`citationVerified` true).
- Labels: ICDR grade per eye. Set-A and Set-B from the left or right eye column of `regular-fundus-training.csv` and `regular-fundus-validation.csv`; Set-C from `Challenge1_labels.xlsx`. Positive = grade 1 to 4 (any diabetic retinopathy), negative = grade 0. Grade 5 (cannot be graded) never occurs.

## What was kept and dropped

Listed at the pinned commit (`source.json` metadataSummary): 2,000 images from 500 patients, 4 images per patient (2 per eye). Set-A 1,200 (540 grade 0, 660 grade 1 to 4), Set-B 400 (174, 226), Set-C 400 (200, 200).

| Set | Side | Grade 0 kept | Grade 1 to 4 kept | Patients kept |
|---|---|---|---|---|
| Set-A | train | 231 | 342 | 195 |
| Set-B | hold-out | 62 | 120 | 65 |
| Set-C | hold-out | 86 | 94 | 66 |
| total | | 379 | 556 | 326 |

Kept by grade (`source.json` gradeHistogram): Set-A 231 / 74 / 126 / 108 / 34 (grades 0 to 4); Set-B 62 / 32 / 48 / 30 / 10; Set-C 86 / 22 / 44 / 22 / 6.

Dropped (`source.json` dropped, droppedBySetAndClass):

| Reason | Images |
|---|---|
| released quality label "Overall quality 0" (not good enough for diagnosis), the same rule for both classes: Set-A 306 grade 0 and 318 DR, Set-B 112 and 106, Set-C 114 and 106 | 1,062 |
| grade only in the other eye's column and the patient's two eyes give different labels (56_l3) | 1 |
| the same left eye under patient 222 (Set-A) and patient 486 (Set-C): the Set-A copies 222_l1 and 222_l2 | 2 |

After these drops 173 patients have no image left. Six side-conflict images whose patient's grades all give one label are kept and flagged (164_l3, 167_l3, 77_l3, 77_l4, 77_r3, 77_r4). No image was unreadable and none lacked a fundus circle (`ml/datasets/diabetic-retinopathy.json` ingestStatus).

Cleaning rules (`ml/datasets/diabetic-retinopathy.json` cleaning, preCrop):

1. Drop grade 5 and Overall quality 0 images with the released quality labels, the same rule for both classes.
2. Drop an image whose grade sits only in the other eye's column when the patient's eyes give different labels; keep it, flagged, when every grade of the patient gives one label.
3. Drop the images in `sameEyeCheck.crossSetDrops` (one eye under two patient numbers in two official sets); the patients stay in their sets.
4. Cut every image of both classes to its fitted fundus circle and black out everything outside it, so the 142 source photographs with burned-in text (a name fragment and an age, or an eye code and a capture date) never reach the saved image. Saved images are 384 x 384 discs, Lanczos, RGB, JPEG quality 95.
5. Cross-tabulate the source studies against the label (Set-C has no released source file) and what lay outside the circle against the label.
6. Before the split, run the same-eye search and look at every pair above the review bar; after it, run the split, duplicate, shortcut and probe checks.

Kept images by source study (`source.json` studyByClass): Set-A Nicheng 223 grade 0 / 324 DR, Nation 8 / 4, Shanghai 0 / 14; Set-B Nicheng 58 / 108, Nation 2 / 8, Shanghai 2 / 4; Set-C not released 86 / 94.

## Split

- Grouping key: `patient_id` (the number before the underscore of the image id, and the image folder), group id `deepdrid-pNNN`.
- Official sets, not a random split: every kept Set-A patient is pinned to train and every kept Set-B and Set-C patient to the hold-out (`fixedTrainGroups`, `fixedHoldoutGroups`), so the hold-out share setting (0.4) is unused. Seed 20261007; maximum merged cluster share 0.05 (`split-report.json` settings).
- Near-duplicate setting: `nearDuplicateMaxDistance` 0. Why: every group is pinned, so the distance cannot move an image; it only decides whether a look-alike pair pinned to opposite sides makes the split refuse. On the masked discs 6 bits joined 214 groups (70.3%) and was refused, 4 bits (16.5%) was refused, 2 bits was refused on 148_r1 (Set-A) and 388_r1 (Set-B), two different eyes. At 0 bits one identical-hash pair, 105_r1 and 20_r2 (both Set-A, different eyes), is merged into one train cluster (`ml/datasets/diabetic-retinopathy.json` split.nearDuplicateNote).
- `split.csv` SHA-256 `d5b7d6d01de7...`, made from `manifest.csv` SHA-256 `04acfb6ba21f...`.

| Side | Grade 1 to 4 images (groups) | Grade 0 images (groups) | Groups | Clusters |
|---|---|---|---|---|
| train (Set-A) | 342 (124) | 231 (93) | 195 | 194 |
| hold-out (Set-B and Set-C) | 214 (82) | 148 (60) | 131 | 131 |

A patient with eyes of both classes counts under both labels (22 such groups in train, 11 in the hold-out, `split-report.json` strata). Hold-out majority rate 0.5912 (`checks/baselines.json` data). 0 exact copies; 0 groups on both sides (`split-report.json`, recounted from `split.csv`). The plan expected 800 hold-out images from 200 patients; the fixed gate minimum is 640 images and 160 groups (`ml/datasets/training-settings.json` gate), so this hold-out is 278 images and 29 patients short.

## Checks

| Check | Verdict | File |
|---|---|---|
| Official sets | ok: Set-A train, Set-B and Set-C hold-out, no patient group in two sets (Set-A 195 groups, Set-B 65, Set-C 66) | `checks/official-split.json` |
| Same eye | ok: 935 images, 35,086 candidate pairs; 97.4% of the 463 known pairs of one eye are among the candidates (r median 0.5425); of 34,556 cross-patient pairs scored, 35 align at all, at r 0.118 and 13 inliers at most, so none reaches the review bar (r 0.2 or 15 inliers). The 222/486 eye was found by the review and resolved by dropping the Set-A copies | `checks/same-eye.json` |
| Duplicates across the split | ok: 0 exact copies, 0 pHash copies (0 bits); the 256-bit average hash matches 14.1% across the split against a 14.4% base rate | `checks/duplicates.json` |
| Same frame | not run for this slug (absent); re-cropped copies are covered by the same-eye search | `checks/duplicates.json` sameFrame |
| Metadata shortcut | ok on both sides: hold-out metadata-only accuracy 0.5525 against a majority rate of 0.5912 (362 images); train 0.5777 against 0.5969 (573), with a source-geometry (camera) signal on train at 0.7103 | `checks/shortcut.json` |
| Mask | the saved discs carry nothing outside the circle: grey beyond 1.02 R at most 8.2 (JPEG ringing) | `checks/pixel-probe.json` maskCheck |

The checks of the first, unmasked ingest and its refused split attempts are kept in `checks\superseded-before-disc-mask\`.

## Counted bar

Only features the model can see count (the user's decision of 2026-10-08). From `checks/baselines.json` (schema 4, written 2026-10-14, bound to this `split.csv` and `manifest.csv`):

- Counted bar: colour statistics (channel means and spreads, saturation, channel ratios of the saved image), logistic regression, hold-out AUROC 0.8785, 95% interval [0.842, 0.9101] (cluster interval [0.8264, 0.9224]), accuracy 0.8232, balanced accuracy 0.8077.
- Also counted, all below the bar: the 4b pixel probe (six colour and brightness statistics of the disc) 0.8712; brightness and contrast 0.6613 [0.6007, 0.7165]; sharpness or blur 0.6371 [0.5773, 0.6943]; border or framing 0.5441 [0.4821, 0.6051]; saved image facts 0.4426 [0.3827, 0.5031].
- Strongest recorded but not counted: the 4b metadata probe on the source file's bytes, the photograph size and the disc diameter (logisticAll), hold-out AUROC 0.8028, accuracy 0.7486 (recorded probe, no interval). The standard metadata set reaches 0.7954 [0.7465, 0.8391].

## Known limits

- The hold-out is too small to measure against the fixed minimum: 362 of 640 images and 131 of 160 patients. The shortfall comes from the released quality labels (1,062 of 2,000 images are Overall quality 0), not from a merge, so no exception applies. The optional DDR external test set (CC BY-NC-SA 4.0) was not adopted (`ml/datasets/diabetic-retinopathy.json` userDecisions, decision).
- Colour: grade 0 photographs are paler and pinker, DR photographs darker; median field red is 168 (train) and 170 (hold-out) for grade 0 against 122 to 133 and 128 to 143 for grades 1 to 4. The step lies between grade 0 and grade 1 and hardly grows with the grade, so it is more likely a population or acquisition difference than lesions; these data cannot separate the two (`ml/datasets/diabetic-retinopathy.json` shortcutBaselines.pixelProbe; `checks/baselines.json` caveats). The model was trained without extra colour normalisation (coordinator default of 2026-10-14).
- Camera: 1976 x 1984 photographs are 85% DR in Set-A (200 of 236) and 83% in the hold-out (114 of 138); 1736 x 1824 photographs are 41% (127 of 309) and 46% (100 of 217) (`ml/datasets/diabetic-retinopathy.json` shortcutBaselines.camera, preCrop.limits). The disc mask removes the text and the aspect ratio but not the camera's rim notch, dust or colour inside the circle, nor the flat chords of the 16 white-background photographs.
- Personal data: 142 source photographs carry burned-in text outside the fundus circle (126 of them DR). Any sample shown must come from the saved discs, never from the source photographs (`ml/datasets/diabetic-retinopathy.json` neverShowNote).
- A patient number is an enrolment, not a person: one left eye appears under patients 222 and 486. The same-eye search misses 2.6% of known same-eye pairs, and an eye photographed with very different framing may align poorly.
- The released quality labels are noisy in places: 208_r1 is Overall quality 1 with Clarity 4 (`.tools/phase4-log/review-diabetic-retinopathy.md`).
- Set-C has no released source-study file, so its images cannot be tied to a study.

## Files

In `C:\SoftWellnessData\imaging\diabetic-retinopathy\`: `source.json`, `manifest.csv`, `split.csv`, `split-report.json`, `checks\official-split.json`, `checks\same-eye.json`, `checks\duplicates.json`, `checks\shortcut.json`, `checks\pixel-probe.json`, `checks\metadata-probe.json`, `checks\baselines.json`, `checks\superseded-before-disc-mask\` (first ingest, kept for the record). In the repository: `ml/datasets/diabetic-retinopathy.json`, `ml/datasets/training-settings.json`, `ml/datasets/task-wording.json`.

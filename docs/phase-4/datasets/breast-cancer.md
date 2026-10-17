# Dataset card: breast-cancer (BUS-BRA breast ultrasound)

Task: biopsy-proven malignant vs benign breast lesion on an ultrasound image (`ml/datasets/breast-cancer.json` task).

This card describes the data only. Every number names the file it comes from. Model results (accuracy, AUROC, the threshold) live in `docs/model-cards/breast-cancer.md`. The data root is `C:\SoftWellnessData\imaging\breast-cancer\`.

## Status

Served: marked servable in `data/imaging-test/metrics-summary.json` (hold-out of 373 images) and answered by the imaging sidecar.

## Source

| Field | Value | From |
|---|---|---|
| Dataset | BUS-BRA, Zenodo record 8231412, version 1.0 (the only version; concept record 7730708) | `ml/datasets/breast-cancer.json` sources[0].filesNote; `source.json` notes |
| URL | https://doi.org/10.5281/zenodo.8231412 | config sources[0].landingUrl |
| File used | `BUSBRA.zip`, 133,917,740 bytes, md5 1f8b2be6476d58fc97bfb5e5a1ea9bab, downloaded whole on 2026-10-07 and deleted after the ingest | config sources[0].files; `source.json` fetched |
| Licence | CC BY 4.0 (Zenodo licence id cc-by-4.0). The archive's own `BUSBRA/LICENSE.txt` is MIT-style permission text that requires citing the article. | config sources[0].licence, licenceNote; `source.json` notes |
| Citation | Gomez-Flores W, Gregorio-Calas MJ, Coelho de Albuquerque Pereira W. BUS-BRA: A breast ultrasound dataset for assessing computer-aided diagnosis systems. Medical Physics 51:3110-3123 (2024), doi 10.1002/mp.16812. | config sources[0].citation (citationVerified true) |
| Origin | One institution, the National Institute of Cancer in Rio de Janeiro, four ultrasound scanners; PEB/COPPE-UFRJ holds the copyright and distributes the data | config taskNote, taskNoteSource |

## What was kept and dropped

Labels come from `BUSBRA/bus_data.csv`, column Pathology (exactly `benign` or `malignant`; every row also has a Histology). BI-RADS is the radiologist's assessment, not the biopsy result, so it is ignored as a label (config labels.drop).

| | Images | Cases | From |
|---|---|---|---|
| Kept, malignant (label 1) | 607 | 342 | `source.json` kept, metadataSummary.cases |
| Kept, benign (label 0) | 1,268 | 722 | `source.json` kept, metadataSummary.cases |
| Kept, total | 1,875 | 1,064 | `source.json` kept, manifestRows |
| Dropped: segmentation masks (`BUSBRA/Masks/`, not processed) | 1,875 files | | `source.json` dropped |

Kept images by scanner (benign / malignant): GE Logiq 5 566 / 243, GE Logiq 7 617 / 285, Toshiba Aplio 300 71 / 68, U-Systems 14 / 11. By side: left 546 / 265, right 546 / 265, single 176 / 77 (`source.json` metadataSummary).

Cleaning rules (config cleaning):

1. Drop the 1,875 segmentation masks; they are not processed.
2. Join every image to `bus_data.csv` by ID; stop if an image has no row, a row has no image, a Pathology is not benign or malignant, or a Case has two labels.
3. Record device, side, histology, BI-RADS, Case, the CSV size and the authors' fold numbers per image.
4. Process every image the same way: 384 px longest side, Lanczos, greyscale PNG, percentile window 0.5 to 99.5 (config processing; `source.json` processing). 907 of the 1,875 images were enlarged to reach 384 px (607 benign, 300 malignant; `checks/metadata-probe.json` upscaledByLabel).
5. Group near-duplicate frames by perceptual hash, each group on one side (split_grouped.py).
6. Find frames re-cropped or rescaled under another Case with `ml/scripts/check_same_frame.py`, look at each pair, list them in split.mergeGroups, split again and re-run the check.

## Split

| Setting | Value | From |
|---|---|---|
| Grouping key | Case (column of `bus_data.csv`), group id `bus-case-NNNN`; level case, not a proven patient key | config group |
| Merges | three Case pairs that hold one frame: 0044 + 0065, 0056 + 0091, 0341 + 0356 (split.mergeGroups), so 1,064 Cases form 1,061 clusters | config split.mergeGroups; `split-report.json` mergedClusters 3 |
| Seed | 20261007 | `split-report.json` settings.seed |
| Hold-out share | 0.2 of the clusters, stratified by label and scanner (extra.device) | `split-report.json` settings.fraction, stratify_extra |
| Near-duplicate setting | 6 bits of the 64-bit DCT pHash (8 orientations); it found 0 exact pairs and 0 near-duplicate pairs across groups | `split-report.json` settings.max_distance, exactDuplicatePairs, nearDuplicatePairsAcrossGroups |
| Why that setting | 6 is the pipeline default. The pHash cannot see a frame re-cropped and rescaled with calipers added: the confirmed same-frame pairs are 16 to 26 bits apart. That is why the same-frame check was added and its pairs are merged by Case. | config sameFrameCheck.note; `.tools/phase4-log/fix-breast-cancer.md` (2026-10-07T23:19:40) |
| Largest merged cluster | 4 images (share 0.0021), limit 0.05 | `split-report.json` largestMergedCluster; settings.max_merged_share |
| split.csv | sha256 db357694d739, written 2026-10-07 | `split-report.json` splitSha256 |

| Part | Benign images | Malignant images | Cases (benign / malignant) | Clusters |
|---|---|---|---|---|
| Train | 1,017 | 485 | 851 (578 / 273) | 849 |
| Hold-out | 251 | 122 | 213 (144 / 69) | 212 |

From `split-report.json` counts, recounted from `split.csv`: no Case and no cluster is on both sides. Hold-out images by scanner (benign / malignant, counted from `split.csv` joined to `manifest.csv` extra.device): GE Logiq 5 112 / 46, GE Logiq 7 121 / 60, Toshiba Aplio 300 14 / 14, U-Systems 4 / 2. The plan expected about 213 hold-out patients, about 375 images and about 68 malignant patients (`docs/phase-4/dataset-plan.md` section 4).

## Checks

| Check | Verdict | What it found | File |
|---|---|---|---|
| Duplicates | ok | 0 byte-identical images across the split; 256-bit average-hash cross-split rate 0.0 against a within-hold-out base rate of 0.0; 0 pHash near copies across the split within 6 bits; 0 files differing from `manifest.csv`; the same-frame file is bound (5 pairs, 0 across the split, 0 unmerged). Checked 2026-10-07T18:01:26Z. | `checks/duplicates.json` |
| Same frame (the slug's content check) | ok | SIFT, RANSAC and high-pass correlation over 1,875 images (30 candidates per image, r at least 0.7, at least 20 inliers, overlap at least 0.3): 50,976 candidate pairs, 5,015 cross-group pairs scored; 5 same-frame pairs at r 0.8733 to 0.9367, all in the three merged Case pairs; next cross-group r 0.4547; within-Case maximum r 0.0732; 0 pairs across the split. | `checks/same-frame.json` |
| Shortcut, train | ok | 1,085 images: geometry-only accuracy 0.5484, metadata-only 0.5134, majority rate 0.553; source-geometry signal false | `checks/shortcut.json` |
| Shortcut, hold-out | ok | 373 images: geometry-only accuracy 0.6595, metadata-only 0.6083, majority rate 0.6729; source-geometry signal false | `checks/shortcut.json` |
| Metadata probe (Phase 4b) | recorded | hold-out AUROC by family (the better of its two learners, a depth-4 tree and a forest): source file bytes 0.5975, source size and aspect 0.6141, saved file bytes 0.5156, saved size 0.5619, all file facts together 0.643, scanner 0.549, side 0.5081, white overlay pixels (calipers and burned-in text) 0.516 | `checks/metadata-probe.json` |

## Counted bar

The bar is the strongest non-disease baseline built from features the model can see (the user's decision of 2026-10-08). `checks/baselines.json` (schema 4, written 2026-10-14T06:51:58Z by `ml/scripts/compute_baselines.py`, on split db357694d739) gives:

- Counted bar: sharpness or blur, logistic regression, hold-out AUROC 0.6629, 95% interval [0.6023, 0.7171], cluster interval [0.5916, 0.7334], accuracy 0.6729 (the hold-out majority rate). This equals the bar set on 2026-10-08 (config shortcutBaselines.barDecision20261008).
- Also counted, all lower: saved size from the 4b probe 0.5619, brightness and contrast 0.5804 [0.5251, 0.6386], saved image facts 0.5362, file size 0.5297, border or framing 0.523. Colour statistics and slice position do not apply (greyscale images; no slice field).
- Strongest recorded but not counted: the 4b metadata probe's all-file-facts family at hold-out AUROC 0.643 (baselines.json strongestUnseen; a recorded probe value with no interval). Of the baselines computed with an interval, the strongest unseen one is image size and mode, 0.6146 [0.5592, 0.6711]; then metadata only 0.6081 [0.5484, 0.6688] and scanner alone 0.549 [0.4893, 0.6073]. These use facts of the source file or the dataset's fields, which the model never receives.

## Known limits

- There is no normal class: every image shows a biopsied lesion (config taskNote).
- One institution and four scanners. The malignant share differs by scanner: 243 of 809 images on GE Logiq 5 (30.0%), 285 of 902 on GE Logiq 7 (31.6%), 68 of 139 on Toshiba Aplio 300 (48.9%), 11 of 25 on U-Systems (44.0%) (`source.json` metadataSummary.imagesByDevice). The hold-out has only 28 Toshiba and 6 U-Systems images.
- Case is the dataset's case key, not a proven patient key. Three lesions filed under two Cases were found and merged; different lesions of one patient under two Cases cannot be found from the pixels and remain possible (config group.levelNote).
- The same-frame check finds re-crops and rescales with enough matching keypoints; every image had at least 55 keypoints and none fell below the 20-inlier rule (`checks/same-frame.json` keypointsPerImage, imagesBelowMinInliers).
- One frame carries two histologies: bus_0044 (fibroadenoma) and bus_0065 (sclerosing adenosis). Both are benign, so the binary label is unaffected (config labels.histologyConflicts).
- Burned-in text and calipers: the 4b review found the burned-in age text (ANOS) in 38 images, 28 benign and 10 malignant, all on GE Logiq 7, and judged it low and balanced (`.tools/phase4-log/review-breast-cancer.md`, 2026-10-07T22:38:07). White overlay pixels predict the label at hold-out AUROC 0.516 at most (`checks/metadata-probe.json`).
- 4 images have a pixel size different from the width and height in `bus_data.csv` (`source.json` sizeMismatchWithCsv).
- The hold-out comes from the same archive as the training images; there is no external test set.

## Files

All under `C:\SoftWellnessData\imaging\breast-cancer\` (sha256, first 12 characters, read 2026-10-16):

| File | sha256 | Used for |
|---|---|---|
| `manifest.csv` | 235993fe1215 | per-image scanner, side and processing fields |
| `split.csv` | db357694d739 | train and hold-out counts by label, Case and cluster |
| `split-report.json` | 5a91895335e7 | split settings, counts, merges, strata |
| `source.json` | c47c1972448a | kept and dropped counts, scanner and side mix, fetched file |
| `checks/duplicates.json` | 54617dc2bfc8 | duplicate verdict |
| `checks/same-frame.json` | 31a091f4df32 | same-frame verdict and pairs |
| `checks/shortcut.json` | e4c93a36e2af | shortcut verdicts |
| `checks/metadata-probe.json` | 254c786b02d5 | 4b probe families, enlarged images |
| `checks/baselines.json` | 9a67ceb29b3f | counted bar and the strongest baseline not counted |

Repository files: `ml/datasets/breast-cancer.json`, `docs/phase-4/dataset-plan.md` section 4, `.tools/phase4-log/review-breast-cancer.md`, `.tools/phase4-log/fix-breast-cancer.md`, `data/imaging-test/metrics-summary.json`.

# Dataset card: bone-fracture (GRAZPEDWRI-DX paediatric wrist radiographs)

Task: paediatric wrist fracture on a radiograph (`ml/datasets/bone-fracture.json` task).

This card describes the data only. Every number names the file it comes from. Model results (accuracy, AUROC, the threshold, results for initial and follow-up exams) live in `docs/model-cards/bone-fracture.md`. The data root is `C:\SoftWellnessData\imaging\bone-fracture\`.

## Status

Served: promoted on 2026-10-15 with the model review's fixes for 16-bit inputs (`ml/serve_imaging/app.py` DEEP_INPUT_WINDOWS), the answer text and the card's wall-clock time; marked servable in `data/imaging-test/metrics-summary.json` (hold-out of 678 images).

## Source

| Field | Value | From |
|---|---|---|
| Dataset | GRAZPEDWRI-DX, figshare article 14825193, version 2 (modified 2022-05-06T12:26:19Z), doi 10.6084/m9.figshare.14825193.v2 | `ml/datasets/bone-fracture.json` sources[0].datasetVersion; `source.json` notes |
| URL | https://figshare.com/articles/dataset/14825193 | config sources[0].landingUrl |
| Files used | `dataset.csv` (1,850,724 bytes, md5 f2e996300443654faa62983b7ef1b4c1, downloaded whole); the yolov5 label files of `folder_structure.zip` (10,899,362 bytes read by HTTP Range); the PNG members of `images_part1.zip` (4,046,496,654 bytes; each member read by Range and checked against its CRC-32 and size). `images_part2.zip` to `images_part4.zip` were not read. | config sources[0].files, filesNote; `source.json` fetched, notes |
| Licence | CC BY 4.0 (figshare licence field). The paper prohibits attempts to re-identify patients; that is honoured. | config sources[0].licence, licenceNote |
| Citation | Nagy E, Janisch M, Hrzic F, Sorantin E, Tschauner S (2022). GRAZPEDWRI-DX. figshare. Dataset. doi:10.6084/m9.figshare.14825193.v2. Paper: Nagy E, Janisch M, Hrzic F, Sorantin E, Tschauner S. A pediatric wrist trauma X-ray dataset (GRAZPEDWRI-DX) for machine learning. Sci Data 9, 222 (2022). doi:10.1038/s41597-022-01328-z (PMID 35595759, PMCID PMC9122976). | config sources[0].citation; the paper facts were read on Europe PMC (sources[0].paperFactsPending) |
| Origin | One hospital in Graz (Division of Paediatric Radiology, Medical University of Graz), 2008 to 2018; children and adolescents; Siemens (99.4%) and Agfa (0.6%) systems | config taskNote, notIntendedNote |

## What was kept and dropped

The label is image-level: positive when the image has at least one yolov5 class-3 fracture box. The 13,550 images with a box are exactly the `dataset.csv` rows with fracture_visible = 1 (config labels; `source.json` verified). The full dataset has 20,327 images of 6,091 patients; `images_part1.zip` holds 5,031 images of patients 0001 to 1499 and no other patient, so it is a whole-patient subset (config expected; `source.json` metadataSummary).

| Part 1, 5,031 images of 1,499 patients | Images | From |
|---|---|---|
| Kept, fracture box (label 1) | 1,851 | `source.json` kept |
| Kept, no fracture box (label 0) | 1,521 | `source.json` kept |
| Kept, total | 3,372 from 1,360 patients | `source.json` metadataSummary.keptPatients |
| Dropped: plaster cast (cast = 1) | 1,430 | `source.json` dropped |
| Dropped: diagnosis uncertain (diagnosis_uncertain = 1) | 112 | `source.json` dropped |
| Dropped: metal implant (metal = 1 or a metal box) | 108 | `source.json` dropped |
| Dropped: cast on another view of the same wrist in the same study | 6 | `source.json` dropped |
| Dropped: diagnosis uncertain on another view of the same wrist in the same study | 3 | `source.json` dropped |

Drops count each image under its first matching reason; 73 of the cast images also carry metal (`source.json` dropFlagOverlapsInPart1). The wrist-study rule dropped 9 images, 4 without and 5 with a fracture box. Kept images by exam: initial 2,571 (1,487 none, 1,084 fracture), follow-up 801 (34 none, 767 fracture). By projection: AP 1,668, lateral 1,694, oblique 10. By system: Siemens 3,354, Agfa 18. 120 kept negatives carry an AO fracture code, 110 of them with a fracture box on another view of the same study (`source.json` metadataSummary). Every source image is 16-bit (I;16) and spans 0 to 65,535, except 5 that reach 65,534 (`source.json` valueRange).

Cleaning rules (config cleaning, processing):

1. Drop diagnosis-uncertain, cast and metal images (first matching reason), then every other view of the same wrist in the same study as such an image (the wrist-study rule, added 2026-10-08).
2. Keep the label source for offline review: `source-metadata/dataset.csv` and `decisions.csv` (one row per part-1 image) next to `source.json`; `--check-offline` re-derives every decision from `dataset.csv` alone.
3. Keep initial and follow-up exams, with extra.initialExam, and report both.
4. Convert 16-bit PNG to 8 bits with one fixed window (0 to 65,535 onto 0 to 255) and one resize (384 px longest side, Lanczos) for every image.
5. Record study (patient_study) per image for study-level reporting.
6. Run the near-duplicate merge, the duplicate and shortcut checks on the split, and the metadata-only probe.

## Split

| Setting | Value | From |
|---|---|---|
| Grouping key | patient: the 4-digit number at the start of the file name (`graz-NNNN`); it equals `dataset.csv` patient_id on all 20,327 rows. A patient's studies and projections stay together. | config group |
| Seed | 20261007 | `split-report.json` settings.seed |
| Hold-out share | 0.2 of the clusters, stratified by label mix and by initial vs follow-up exam (extra.initialExam), because 95.8% of follow-up images show a fracture against 42.2% of initial ones | `split-report.json` settings; config split.stratifyNote |
| Near-duplicate setting | 6 bits of the 64-bit DCT pHash; it merged 109 cross-patient pairs (50 of them with different labels) into 70 clusters holding 174 patients; the largest is 26 images from 8 patients (share 0.0077, limit 0.05); 0 exact duplicates | `split-report.json` nearDuplicatePairsAcrossGroups, crossLabelNearDuplicatePairs, mergedClusters, groupsInMergedClusters, largestMergedCluster |
| Why that setting | 6 is the pipeline default. The closest merged pairs were looked at and are different wrists (look-alikes, not copies); merging them only keeps look-alikes on one side, at the cost of fewer clusters (1,360 patients form 1,256 clusters). | config splitStatus; `split-report.json` counts |
| split.csv | sha256 543f2ea93480, written 2026-10-08 15:11 | `split-report.json` splitSha256; config splitStatus |

| Part | No-fracture images | Fracture images | Patients (none only / fracture only / both) | Clusters |
|---|---|---|---|---|
| Train | 1,227 | 1,467 | 1,088 (474 / 489 / 125) | 1,005 |
| Hold-out | 294 | 384 | 272 (119 / 124 / 29) | 251 |

From `split-report.json` counts, recounted from `split.csv` joined to `manifest.csv` extra: no patient and no cluster is on both sides. By exam (none / fracture): hold-out initial 289 / 222, follow-up 5 / 162; train initial 1,198 / 862, follow-up 29 / 605. Hold-out images from Agfa systems: 6. The plan expected about 1,000 hold-out images before filtering with part 1 only (`docs/phase-4/dataset-plan.md` section 3).

## Checks

| Check | Verdict | What it found | File |
|---|---|---|---|
| Duplicates | ok | 0 byte-identical images across the split; 256-bit average-hash cross-split rate 0.0029 against a base rate of 0.0029; 0 pHash near copies across the split within 6 bits; 0 files differing from `manifest.csv`. No same-frame check is configured, so re-cropped or rescaled copies of one frame are not covered. Checked 2026-10-08T09:41:37Z. | `checks/duplicates.json` |
| Labels offline (the slug's own content check) | ok | all 5,031 part-1 decisions re-derived from `source-metadata/dataset.csv` alone (md5 checked) and compared row by row with `decisions.csv`, `manifest.csv` (3,372 rows) and `split.csv` (3,372 rows): 0 problems | `checks/labels-offline.json` |
| Shortcut, train | ok | 2,694 images: geometry-only accuracy 0.5319, metadata-only 0.5453, majority rate 0.5445; source-geometry signal false | `checks/shortcut.json` |
| Shortcut, hold-out | ok | 678 images: geometry-only accuracy 0.5354, metadata-only 0.5487, majority rate 0.5664; source-geometry signal false | `checks/shortcut.json` |
| Metadata probe (Phase 4b) | recorded | hold-out AUROC (a depth-4 tree and a forest): file and size families 0.4855 to 0.5394; system and pixel spacing 0.4982 to 0.5; projection and laterality 0.5138 to 0.514; age and sex 0.6687 to 0.6956. Reported outside the baselines because they follow the diagnosis: initial vs follow-up exam 0.7024, osteopenia tag 0.6328. | `checks/metadata-probe.json` probes, clinicalContextNotOffered |

## Counted bar

The bar is the strongest non-disease baseline built from features the model can see (the user's decision B of 2026-10-08). `checks/baselines.json` (schema 4, written 2026-10-14T07:32:24Z by `ml/scripts/compute_baselines.py`, on split 543f2ea93480) gives:

- Counted bar: sharpness or blur, logistic regression, hold-out AUROC 0.6161, 95% interval [0.5731, 0.6574], cluster interval [0.5661, 0.6662], accuracy 0.5855 against a majority rate of 0.5664.
- Also counted, all lower: brightness and contrast 0.5874 [0.5465, 0.6295], saved image facts 0.5652 [0.5206, 0.6074], the 4b saved-size family 0.5203, border or framing 0.5096 [0.49, 0.5309]. Colour statistics and slice position do not apply (greyscale images; no slice field).
- Strongest recorded but not counted: the 4b metadata probe's age and sex family at hold-out AUROC 0.6956 (baselines.json strongestUnseen; a recorded probe value with no interval). Of the baselines computed with an interval, the strongest unseen one is metadata only (system, pixel spacing, projection, laterality, age, sex, and file and image-size facts), 0.692 [0.6523, 0.7317]; then file size 0.5697 [0.5254, 0.6135] and image size and mode 0.5223. Both the age and sex family and the metadata set are above the counted bar; the model never receives these fields, but age also shows in the growth plates of a child's wrist, so part of that signal is in the pixels (baselines.json caveats).
- Caveat, recorded only: the counted bar is the strongest single family. The bone-fracture model review fitted the model-visible families together (brightness and contrast, sharpness, border and saved image facts: 30 features, logistic regression) and measured hold-out AUROC 0.6614 [0.62, 0.7036], cluster interval [0.6117, 0.714], so the single-family bar understates the visible statistics by about 0.045 (`.tools/phase4-log/model-review-bone-fracture.md`, 2026-10-15 08:00:49; not part of `checks/baselines.json`). The user decided on 2026-10-16 to record this as a caveat only: the counted bar stays 0.6161, nothing served changes, and a later phase may add a combined family for every slug (`.tools/phase4-log/coordinator.md`, 2026-10-16T20:38:44).

## Known limits

- Part 1 only: 1,499 of the 6,091 patients. The other three image archives (15,296 images of 4,592 patients) were not read (`source.json` notes).
- The label means "a fracture box is drawn on this image", not "the wrist is fractured": the AO fracture code belongs to the study and the box to the image, so 120 kept negatives carry an AO code, 110 of them with a box on another view of the same study (config taskNote; `source.json` metadataSummary).
- Wrists in a plaster cast or with metal implants were dropped before the split, so the data hold none. Residual casts were looked for: none in 72 random initial-exam images or 96 follow-up images; one positive (0190) shows a splint or bandage edge and one follow-up (1255 L1) a bandage edge; fine fibreglass mesh may be hard to see at thumbnail size (`.tools/phase4-log/review-bone-fracture.md`, 2026-10-08T14:40:45; `.tools/phase4-log/fix-bone-fracture.md`, 2026-10-08T15:00:10).
- Follow-up exams exist because a fracture was diagnosed: 767 of 801 kept follow-up images show a fracture. The hold-out has only 5 follow-up images without a fracture box, so ruling a fracture out on a follow-up is not measured (`source.json` metadataSummary; config notIntendedNote).
- Age and sex predict the label (4b probe hold-out AUROC 0.6956): fracture patients are younger, median 10.4 against 12.3 years (config checksStatus).
- The osteopenia tag follows the diagnosis: 499 of the 510 tagged images show a fracture (`source.json` metadataSummary.keptOsteopeniaByLabel; config shortcutBaselines.fieldClassification).
- One hospital, one paediatric population and 99.4% Siemens systems; the hold-out holds 6 Agfa images.
- The images are 16-bit and were stretched by the authors to the full 16-bit range; an 8-bit PNG or JPEG export of a radiograph is used as it is, so how well it matches depends on how it was exported (config servingNote).
- The hold-out comes from the same archive as the training images; there is no external test set.

## Files

All under `C:\SoftWellnessData\imaging\bone-fracture\` (sha256, first 12 characters, read 2026-10-16):

| File | sha256 | Used for |
|---|---|---|
| `manifest.csv` | dda18fb46b59 | per-image exam, system, projection and age fields |
| `split.csv` | 543f2ea93480 | train and hold-out counts by label, patient, cluster, exam and system |
| `split-report.json` | f6b9b7dc397e | split settings, counts, pHash merges, strata |
| `source.json` | e1a00381b807 | kept and dropped counts by reason, exam and projection mix, AO-coded negatives, value range |
| `decisions.csv` | 22ec3305d5c7 | one decision per part-1 image (bound by `checks/labels-offline.json`) |
| `source-metadata/dataset.csv` | 55a53cbe9673 (md5 f2e996300443654faa62983b7ef1b4c1) | the label source for the offline check |
| `checks/duplicates.json` | 4568495f5372 | duplicate verdict |
| `checks/labels-offline.json` | 632c308123e4 | offline label check |
| `checks/shortcut.json` | 68c510d6b4b3 | shortcut verdicts |
| `checks/metadata-probe.json` | 0be2a05c2284 | 4b probe families, clinical context not offered |
| `checks/baselines.json` | 6ab82fa12738 | counted bar and the strongest baseline not counted |

Repository files: `ml/datasets/bone-fracture.json`, `docs/phase-4/dataset-plan.md` section 3, `.tools/phase4-log/review-bone-fracture.md`, `.tools/phase4-log/fix-bone-fracture.md`, `.tools/phase4-log/model-review-bone-fracture.md`, `.tools/phase4-log/coordinator.md`, `data/imaging-test/metrics-summary.json`.

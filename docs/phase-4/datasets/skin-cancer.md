# Dataset card: skin-cancer (HAM10000)

Task: malignant (melanoma or basal cell carcinoma) versus benign skin lesion on a dermoscopy image. The split is by lesion, not by patient. Every number below is measured and names the file it comes from. This card holds no model accuracy; model numbers live in `docs/model-cards/` and `data/imaging-test/metrics-summary.json`.

## Status

Deferred: the HAM10000 data is ready and the replacement model's training is not finished. Run `skin-cancer-run1-20261014T172510Z` stopped at epoch 5 of 12 with its checkpoint kept, by the user's wrap decision of 2026-10-15 (`.tools/phase4-log/coordinator.md`; `ml/datasets/training-runs.jsonl` line 18 holds its started line and no finished line). The old Phase 4a model on the old data stays served until a replacement passes (`data/imaging-test/metrics-summary.json`, servable true; `docs/model-cards/README.md`).

## Source

| Field | Value |
|---|---|
| Dataset | HAM10000 on Harvard Dataverse, doi:10.7910/DVN/DBW86T |
| Version | Dataverse version 4.0, released 2023-02-07T10:10:46Z (`source.json` dataverse) |
| URL | https://doi.org/10.7910/DVN/DBW86T |
| Files read | `HAM10000_images_part_1.zip` (1,366,522,108 B, md5 4639bfa73ab251610530a97c898e6e46), `HAM10000_images_part_2.zip` (1,403,566,547 B, md5 da43d6cc50f6613013be07e8986b384b), `HAM10000_metadata` original CSV (690,218 B, md5 8f85fb1aa29d80a2797247e434deb79d). The zips are read member by member with HTTP Range requests; each member is checked against its CRC-32 and size. |
| Licence | CC BY-NC 4.0 (Creative Commons Attribution-NonCommercial 4.0 International Public License), stated in the record's termsOfUse field; the licence field is null |
| Citation | Tschandl P, Rosendahl C, Kittler H. The HAM10000 dataset, a large collection of multi-source dermatoscopic images of common pigmented skin lesions. Sci Data 5, 180161 (2018). doi:10.1038/sdata.2018.161 (verified against the Dataverse publication field on 2026-10-08) |
| Not used | the segmentations zip and the ISIC2018 test files (lesion overlap with training unknown) |

Sources: `ml/datasets/skin-cancer.json` sources, `source.json`.

## What was kept and dropped

The metadata holds 10,015 images of 7,470 lesions with exactly seven diagnosis codes (`source.json` metadataSummary).

| Class | Codes (images) | Images | Lesions |
|---|---|---|---|
| Malignant (label 1) | mel 1,113, bcc 514 | 1,627 | 941 |
| Benign (label 0) | nv 6,705, bkl 1,099, df 115, vasc 142 | 8,061 | 6,301 |
| Dropped before fetching | akiec 327 (actinic keratoses and intraepithelial carcinoma, pre-malignant) | 327 | 228 |

- Kept: 9,688 images from 7,242 lesions; 0 unreadable; `manifest.csv` sha256 f7a118bf8dee6f04e81a88c2a89631e029548d481a071a6746162ed9254aa7e6.
- Confirmation method (dx_type): malignant 1,627 of 1,627 histopathology (share 1.0); benign 3,386 histopathology, 3,704 follow-up, 902 consensus, 69 confocal (histopathology share 0.42).
- Acquisition source (metadata column dataset), benign / malignant images: rosendahl 1,326 / 638, vidir_modern 2,440 / 891, vidir_molemax 3,928 / 26, vienna_dias 367 / 72.
- Geometry: every source image is 600x450 RGB JPEG and every saved image 384x288 RGB JPEG q95, in both classes (`source.json` sourceGeometryByLabel, savedGeometryByLabel).

Cleaning rules (`ml/datasets/skin-cancer.json` cleaning):
1. Join images to the metadata by image_id and stop unless there are exactly 10,015.
2. Drop akiec before fetching: those zip members are never read.
3. Merge near-duplicates by pHash in the split (2 bits, see Split).
4. Join lesions that the pixels show to be one lesion under two lesion_ids (8 mergeGroups, all same label), after a same-frame search over every pair the hashes cannot see.
5. Record dx, dx_type and dataset per image; report the histopathology share per class.
6. Run the metadata probe, the duplicate check, the shortcut check, the baselines and an adversarial review on the written split.

## Split

| Setting | Value |
|---|---|
| Grouping key | lesion_id (lesion level; the data has no patient ID) |
| Seed | 20261007 |
| Hold-out share | 0.2 of the groups, stratified by label and acquisition source (dataset) |
| Near-duplicate setting | pHash within 2 bits |
| Merge groups | 8 pairs of lesion_ids joined (4 from the ingest's pHash review, 3 zoomed re-crops found by the same-frame check, 1 on alignment and outline evidence) |
| Merged-cluster cap | 0.05 of the images |

Why 2 bits (`checks/split-evidence.json`): 6 bits put 2,365 images (24.4%) in one cluster and 4 bits 775 images (8.0%), both refused by the 5% cap; 2 bits passes and is the widest passing setting (pHash distances are even here). It keeps the 288 cross-lesion pairs within 2 bits (53 with different labels) on one side.

Counts (`split-report.json`, recounted from `split.csv` and `manifest.csv` for this card):

| Side | Benign images | Malignant images | Total images | Lesions (benign / malignant) | Clusters |
|---|---|---|---|---|---|
| Train | 6,476 | 1,315 | 7,791 | 5,808 (5,054 / 754) | 5,687 |
| Hold-out | 1,585 | 312 | 1,897 | 1,434 (1,247 / 187) | 1,420 |

- Hold-out share: 19.6% of the images, 19.8% of the lesions; hold-out majority rate 0.8355; malignant share 0.1688 train and 0.1645 hold-out (`checks/split-review.json`).
- Hold-out by source, benign / malignant: rosendahl 260 / 120, vidir_modern 471 / 174, vidir_molemax 778 / 5, vienna_dias 76 / 13. Train: rosendahl 1,066 / 518, vidir_modern 1,969 / 717, vidir_molemax 3,150 / 21, vienna_dias 291 / 59.
- Hold-out by code: nv 1,345, bkl 182, df 26, vasc 32, mel 208, bcc 104.
- 35 merged clusters hold 170 lesions; the largest holds 134 images from 78 lesions (1.38%). 2 byte-identical pairs, each within one lesion.
- The hold-out clears the gate's floor for this slug (1,552 images, 260 malignant; `.tools/phase4-log/train-skin-cancer.md`).
- `split.csv` sha256 d5893417410699a53be328ad5438e85478d3df6f5c13f3f849ed8185c30e7683; the recount found 0 lesions and 0 clusters on both sides.

## Checks

| Check | Verdict | What it measured | File |
|---|---|---|---|
| Duplicates | ok | 0 exact copies across the split; 256-bit average-hash cross rate 2.48% against a within-hold-out base rate of 1.53%; 0 pHash pairs across the split at 2 bits; 0 manifest mismatches; same-frame bound (4 pairs, 0 across the split, 0 unmerged) | `checks/duplicates.json` |
| Same frame (the slug's content check) | ok | 9,688 images, dermoscopy settings (correlation 0.7, 10 inliers, overlap 0.3, overlay level 230); 186,078 candidate pairs, 130 cross-lesion and 1,693 within-lesion pairs scored; 4 same-frame pairs across lesion_ids, all benign, each in a merge group; 0 across the split; 2,698 images have fewer than 10 keypoints and cannot be matched | `checks/same-frame.json` |
| Shortcut | ok, both sides | train (600 per class): geometry 0.50 at the majority rate 0.50, with bytes 0.58; hold-out (912 images): geometry 0.6579 at the majority rate, with bytes 0.6623; no source-geometry signal | `checks/shortcut.json` |
| Metadata probe | below the majority rate | file size, image size and mode together: hold-out accuracy 0.8345 against 0.8355 (AUROC 0.6784, balanced accuracy 0.5071); geometry and mode are constant (AUROC 0.5); the acquisition source column alone reaches AUROC 0.7618 at the majority accuracy | `checks/metadata-probe.json` |
| Adversarial review | ok, no findings | 0 lesions, 0 clusters and 0 SHA-256 sets straddle; 288 pHash pairs within 2 bits, 0 straddle; 617 sampled files equal their manifest SHA-256; the config reproduces `split.csv`; 1,778 cross-lesion pairs at 3 or 4 bits (322 across the split) recorded as look-alikes, not copies | `checks/split-review.json` |

## Counted bar

From `checks/baselines.json` (schema 4, sha256 201695dbe9a4d73a4cba1b32c690eea1d2b841d7b872cc2f26245920d85f6e64, written 2026-10-14T04:32:12Z, bound to this `split.csv` and `manifest.csv`; only features of the processed image count):

- **Counted bar: colour statistics** (channel means and spreads, saturation, red/blue and green/blue ratios of the processed image), depth-3 tree: hold-out AUROC **0.7342**, 95% interval 0.7115 to 0.7561 (cluster interval 0.708 to 0.7599), accuracy 0.8355 (the majority rate), balanced accuracy 0.7065. A replacement model is served only when the lower bound of its hold-out AUROC interval is above 0.7342.
- Other counted baselines: sharpness 0.7179, brightness and contrast 0.7037, saved image facts 0.6288, the 4b saved-bytes probe 0.6175, border or framing 0.5886.
- **Strongest recorded but not counted: metadata only** (acquisition source, source bytes, saved bytes and the constant source fields), logistic regression: hold-out AUROC 0.8178, 95% interval 0.7951 to 0.8386 (cluster 0.7913 to 0.8423), accuracy 0.8324. The model never receives these fields. Next: the acquisition source alone 0.7618 (0.7399 to 0.7825).
- A second number to state: the review's colour-plus-corner baseline (the colour set plus four corner and vignette statistics) reached 0.7497 (bootstrap 0.7278 to 0.7705); those statistics are in no standard set (`ml/datasets/skin-cancer.json` shortcutBaselines.reviewFinding20261013.stillOpen).

## Known limits

- Lesion-disjoint, not patient-disjoint: one patient's other lesions can sit on both sides (`ml/datasets/skin-cancer.json` group.note; `ml/datasets/task-wording.json` splitNote).
- akiec (pre-malignant) is excluded, so the task does not cover it.
- Benign labels are 42% histopathology-confirmed; the others rest on follow-up, consensus or confocal review (`source.json`).
- The acquisition source is a model-visible confound: vidir_molemax holds 3,928 benign and 26 malignant images, and the review predicted the source from ten colour statistics at 82.3% hold-out accuracy; within each source the colour tree scores only 0.51 to 0.57. Results must be reported per source; the vidir_molemax hold-out holds 5 malignant images, so its own AUROC will be wide (`ml/datasets/skin-cancer.json` shortcutBaselines.acquisitionSourceQuirk, phase4cOpen).
- One lesion photographed twice under different lighting is beyond the pHash and the same-frame rule and is uncounted; 2,698 images (27.9%) have too few keypoints for the same-frame check (`ml/datasets/skin-cancer.json` group.knownGaps).
- Training is not finished: the ledger holds a started line and no finished line; no staging output exists under `ml/artifacts/imaging-staging/`; the hold-out has not been evaluated. Resume steps are in `docs/phase-4/RESUME.md` section 5.

## Files

Data root `C:\SoftWellnessData\imaging\skin-cancer\`:

- `manifest.csv` (sha256 f7a118bf8dee...), `split.csv` (sha256 d5893417...), `split-report.json`, `source.json`
- `checks\baselines.json`, `checks\duplicates.json`, `checks\same-frame.json`, `checks\shortcut.json`, `checks\metadata-probe.json`, `checks\split-review.json`, `checks\split-evidence.json`

Repository: `ml/datasets/skin-cancer.json`, `ml/datasets/task-wording.json`, `ml/datasets/training-runs.jsonl`, `docs/phase-4/dataset-plan.md` section 12, `.tools/phase4-log/coordinator.md`, `.tools/phase4-log/train-skin-cancer.md`.

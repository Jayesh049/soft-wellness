# Dataset card: pneumonia (RSNA Pneumonia Detection Challenge 2018)

Task: lung opacity suggestive of pneumonia versus a normal chest X-ray (not confirmed pneumonia). The split is by NIH patient. Every number below is measured and names the file it comes from. This card holds no model accuracy; model numbers live in `docs/model-cards/` and `data/imaging-test/metrics-summary.json`.

## Status

Deferred: the data is ready and training is not finished. Run `pneumonia-run1-20261014T010433Z` stopped at epoch 3 of at most 10 with its checkpoint kept, by the user's wrap decision of 2026-10-15 (`.tools/phase4-log/coordinator.md`). The ledger holds this open run (`ml/datasets/training-runs.jsonl` line 13: a started line, no finished or failed line); a later session continues it with `--resume` and never starts a new run id. No pneumonia model is served: the Phase 4a model on the old data stays withdrawn (`data/imaging-test/metrics-summary.json`, servable false, reason leakage).

## Source

| Field | Value |
|---|---|
| Dataset | RSNA Pneumonia Detection Challenge 2018, adjudicated Kaggle release, on RSNA's public S3 bucket east1.public.rsna.org |
| Version | the 2018 adjudicated Kaggle files (S3 Last-Modified 2019-01-29); RSNA publishes no checksum, so sizes, multipart ETags, the zip's 30,000 members and every member's CRC-32 are checked; SHA-256 of the three metadata files recorded by the audit of 2026-10-08 (`ml/datasets/pneumonia.json` provenance.metadataSha256) |
| URL | https://www.rsna.org/rsnai/ai-image-challenge/rsna-pneumonia-detection-challenge-2018 (files under https://s3.amazonaws.com/east1.public.rsna.org/AI/2018/) |
| Files read | `pneumonia-challenge-dataset-adjudicated-kaggle_2018.zip` (3,978,753,654 B; kept members only, 3,920,599,119 B in 87 Range requests), `pneumonia-challenge-annotations-adjudicated-kaggle_2018.json` (52,003,071 B), `pneumonia-challenge-dataset-mappings_2018.json` (17,587,143 B) (`source.json` fetched) |
| Licence | RSNA terms of use: academic research and education, and other commercial or non-commercial purposes, with no attempt to identify subjects and attribution to RSNA (Shih et al. 2019) and NIH (Wang et al. 2017); the description PDF lists non-commercial purpose, which the user accepted on 2026-10-07 |
| Citation | George Shih, Carol C. Wu, Safwan S. Halabi, et al. Augmenting the National Institutes of Health Chest Radiograph Dataset with Expert Annotations of Possible Pneumonia. Radiology: Artificial Intelligence, January 30, 2019. https://doi.org/10.1148/ryai.2019180041 (full author list in the config; verified against the RSNA terms PDF on 2026-10-08) |
| Metadata-only source | NIH ChestX-ray14 `Data_Entry_2017_v2020.csv` (9,003,499 B) from https://huggingface.co/datasets/alkzar90/NIH-Chest-X-ray-dataset at revision 36778e3b0e4f4b4fad31d1728d6190f3eda5b543, for the NIH Patient ID and checks only; no images. Licence: unrestricted use with attribution to the NIH Clinical Center. Citation: Xiaosong Wang, Yifan Peng, Le Lu, Zhiyong Lu, Mohammadhadi Bagheri, Ronald Summers. ChestX-ray8. IEEE CVPR 2017, pp. 3462-3471 |

Sources: `ml/datasets/pneumonia.json` sources and provenance, `source.json`.

## What was kept and dropped

The adjudicated JSON's final label group "Calculated" gives one class to each of 29,684 of the 30,000 mapped images (`source.json` metadataSummary; re-derived by `checks/metadata-audit.json`).

| Class | Images | AP / PA | Patients with an image of the class |
|---|---|---|---|
| Lung Opacity (label 1) | 7,106 | 5,492 / 1,614 | 2,631 |
| Normal (label 0) | 9,790 | 1,795 / 7,995 | 7,341 |
| Dropped before fetching: No Lung Opacity / Not Normal | 12,788 | | |
| Dropped before fetching: no Calculated class | 316 | | |

- Kept: 16,896 images from 9,188 NIH patients (of 12,274 in all); 784 patients have images of both classes; 1 to 55 images per patient, 6,478 patients with one; 0 unreadable; `manifest.csv` sha256 96cf9c7b9a9053c4efda9dfe24818d23b85621df53ee8a8b9831ccde43721a4c.
- Readers: Lung Opacity 1,919 several and 5,187 single; Normal 1,626 several and 8,164 single (`source.json` readersByLabel).
- Geometry: every source image is a 1024x1024 8-bit MONOCHROME2 JPEG Baseline DICOM and every saved image a 384x384 L PNG, in both classes; the 8-bit values are kept (0 to 255). DICOM ViewPosition equals the NIH CSV View Position for all 16,896.
- Label audit: `checks/metadata-audit.json` verdict ok (16,896 manifest rows re-derived from the source metadata, 0 mismatches); `checks/drops.csv` lists all 13,104 drops (sha256 65883bbeb8c5b4dbc67a538ae413008a784c22f2c9016f0e27a459daa1c61a14).

Cleaning rules (`ml/datasets/pneumonia.json` cleaning):
1. Count unique images, not box rows: one row per SOPInstanceUID with its single Calculated class.
2. Drop No Lung Opacity / Not Normal and the images with no Calculated class before fetching: those members are never read.
3. Record the view (DICOM ViewPosition, checked against the NIH CSV) and report results for AP and PA separately.
4. Measure pixel size, bit depth and format per class; resize every image the same way (Lanczos to 384x384 PNG).
5. Run the metadata-only probe, the label audit (`--audit`) and the label-free pixel probe (`--pixel-probe`).

## Split

| Setting | Value |
|---|---|
| Grouping key | NIH Patient ID (RSNA SOPInstanceUID to the mapping JSON's NIH image to the Data_Entry CSV Patient ID), written as nih-<8 digits>; patient level |
| Seed | 20261007 |
| Hold-out share | 0.2 of the groups, stratified by label and view (AP or PA) |
| Near-duplicate setting | pHash within 2 bits |
| Merge groups | none |
| Merged-cluster cap | 0.05 of the images |

Why 2 bits (`checks/split-refused-evidence.json` byMaxDistance): 6 bits put 11,169 images (66.1%) in one cluster and 4 bits 1,871 images (11.07%), both above the 5% cap; 2 bits gives 46 merged clusters, the largest merged one 30 images from 2 patients (0.18%, `split-report.json`). 2 is the widest passing setting (pHash distances are even here) and keeps all 47 cross-patient pairs within 2 bits (11 with different labels) on one side.

Counts (`split-report.json`, recounted from `split.csv` and `manifest.csv` for this card):

| Side | Normal images (AP / PA) | Lung Opacity images (AP / PA) | Total images | Patients (with Normal / with Lung Opacity) | Clusters |
|---|---|---|---|---|---|
| Train | 7,846 (1,441 / 6,405) | 5,631 (4,356 / 1,275) | 13,477 | 7,353 (5,874 / 2,107) | 7,314 |
| Hold-out | 1,944 (354 / 1,590) | 1,475 (1,136 / 339) | 3,419 | 1,835 (1,467 / 524) | 1,827 |

- A patient with both classes counts once in the patient total and once in each class column.
- Hold-out share 20.2% of the images; hold-out majority rate 0.5686; the AP share is 0.18 (Normal) and 0.77 (Lung Opacity) on both sides.
- 46 merged clusters hold 93 patients; the largest holds 30 images from 2 patients (0.18%); 0 exact duplicate pairs.
- The hold-out clears the gate's floor for this slug (2,400 images, at least 30 per class; `.tools/phase4-log/train-pneumonia.md`).
- `split.csv` sha256 c41be0dd45408a65392158f56172d4e6fb3f40fa41be56dc8632415eba2c4ebb; the recount found 0 patients and 0 clusters on both sides.

## Checks

| Check | Verdict | What it measured | File |
|---|---|---|---|
| Duplicates | ok | 0 exact copies across the split; 256-bit average-hash cross rate 0.09% against a base rate of 0.0%; 0 pHash pairs across the split at 2 bits; 0 manifest mismatches; no same-frame check is required or present, so re-cropped or rescaled copies are not covered | `checks/duplicates.json` |
| Texture content check (the slug's content check) | look-alikes, not copies | high-pass texture correlation (64x64) of every pair within 6 bits: 15,936 cross-patient pairs, median 0.186, none at 0.8 or above; 91 within-patient pairs, median 0.445, 2 at 0.8 or above; the 47 cross-patient pairs within 2 bits (128 px) median 0.224, maximum 0.604 | `checks/split-refused-evidence.json` |
| Shortcut | bytes-signal, both sides | 600 per class: geometry 0.50 at the majority rate 0.50; with bytes 0.6383 (train) and 0.6533 (hold-out); no source-geometry signal | `checks/shortcut.json` |
| Metadata probe | file size beyond the gate margin pooled, not within a view | file size alone: hold-out accuracy 0.6903 against 0.5686 (AUROC 0.7295); within AP 0.7604 against 0.7624 (AUROC 0.5092); within PA 0.8232 against 0.8243 (AUROC 0.573); the view alone 0.7973 (AUROC 0.794) | `checks/metadata-probe.json` |
| Pixel probe | non-disease signal recorded | label-free statistics of the saved PNG, hold-out AUROC pooled / within AP / within PA: border bands and corners (outside the lungs) 0.8188 / 0.7189 / 0.6508; whole-image histogram 0.8563 / 0.8034 / 0.7017; both 0.8644 / 0.8136 / 0.7095. A bright side band (mean grey 200 or more) occurs in 1.23% of Normal AP and 0.95% of Lung Opacity AP images, so the border signal is not a white frame | `checks/pixel-probe.json` |
| Label audit | ok | labels, groups and drops re-derived from the downloaded metadata; 0 mismatches over 16,896 rows | `checks/metadata-audit.json`, `checks/drops.csv` |

## Counted bar

From `checks/baselines.json` (schema 4, sha256 f90fd0a53290778a9377b09cb761f51cae37f7c3812a3da87ce10889eb2ab68a, written 2026-10-14T08:42:41Z, bound to this `split.csv` and `manifest.csv`; only features of the processed image count):

- **Counted bar: the 4b pixel probe's border-and-histogram family** (border bands and corners plus the whole-image histogram, gradient boosting, read from `checks/pixel-probe.json`): hold-out AUROC **0.8644**, accuracy 0.8055. It is a recorded probe, so the file carries no interval. A model is served only when the lower bound of its hold-out AUROC interval (the lower of the image and the cluster interval) is above 0.8644.
- Other counted baselines: the histogram family alone 0.8563, the border family alone 0.8188, sharpness 0.7795 (0.7634 to 0.7945), brightness and contrast 0.7578, saved image facts 0.6972, border or framing 0.6308; the colour set does not apply (greyscale images).
- **Strongest recorded but not counted: the same border-and-histogram family plus the view field**: hold-out AUROC 0.874, accuracy 0.8181 (recorded probe, no interval). The model never receives the view field, though its pixels show the view. The strongest computed one with an interval is metadata only (view, DICOM fields, NIH size and spacing, file sizes), logistic regression: 0.8047, 95% interval 0.7884 to 0.8197 (cluster 0.7804 to 0.8267).
- Per-view comparison numbers live in `checks/pixel-probe.json` withinView (AP 0.8136, PA 0.7095 for border and histogram); `compute_baselines.py` computes no per-view baseline, so the AP and PA comparison is a reporting step (`ml/datasets/pneumonia.json` shortcutBaselines.phase4cOpen).

## Known limits

- The task is opacity suggestive of pneumonia, not confirmed pneumonia; the 12,788 abnormal-but-not-opacity images are excluded, so the task says nothing about other abnormal films.
- The view is a strong confound: 77% of Lung Opacity images are AP against 18% of Normal ones (`source.json` viewByLabel). Stratifying keeps the mix equal on both sides but cannot remove it; results must be reported pooled, within AP and within PA, each against the matching baseline (`ml/datasets/pneumonia.json` split.stratifyNote).
- A device shortcut is unmeasured: the review saw ICU lines, tubes and ECG leads in the sampled Lung Opacity AP images, and no annotation exists to measure them (`ml/datasets/pneumonia.json` shortcutBaselines.unmeasured).
- Reading depth differs by class (several readers for 1,919 of 7,106 Lung Opacity images against 1,626 of 9,790 Normal ones); the readers field follows the label and is left out of every baseline (`checks/baselines.json` fieldClassification).
- No same-frame check exists for this slug: a re-cropped or rescaled copy under another patient would not be found by the hashes (`checks/duplicates.json` notCovered).
- The ingest run did not record SHA-256 of the metadata files; the audit of 2026-10-08 did, from files of the same size and ETag (`ml/datasets/pneumonia.json` provenance.note).
- Training is not finished: the commit-headroom guard stopped the resumed run on 2026-10-14 at 13:52, during the epoch 4 validation pass and before that checkpoint, so it resumes from the epoch 3 checkpoint; no staging output exists and the hold-out was never read (`.tools/phase4-log/train-pneumonia.md`). Resume steps are in `docs/phase-4/RESUME.md` section 5.

## Files

Data root `C:\SoftWellnessData\imaging\pneumonia\`:

- `manifest.csv` (sha256 96cf9c7b9a90...), `split.csv` (sha256 c41be0dd4540...), `split-report.json`, `source.json`
- `checks\baselines.json`, `checks\duplicates.json`, `checks\shortcut.json`, `checks\metadata-probe.json`, `checks\pixel-probe.json`, `checks\metadata-audit.json`, `checks\drops.csv`, `checks\split-refused-evidence.json`

Repository: `ml/datasets/pneumonia.json`, `ml/datasets/task-wording.json`, `ml/datasets/training-runs.jsonl`, `docs/phase-4/dataset-plan.md` section 9, `.tools/phase4-log/coordinator.md`, `.tools/phase4-log/train-pneumonia.md`.

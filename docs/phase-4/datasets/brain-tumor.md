# Dataset card: brain-tumor (BraTS-TCGA FLAIR slices)

Task: glioma (GBM or lower-grade) abnormality visible on this axial FLAIR slice (`ml/datasets/brain-tumor.json` task).

This card describes the data only. Every number names the file it comes from. Model results (accuracy, AUROC, the threshold, per-lesion-size sensitivity) live in `docs/model-cards/brain-tumor.md`. The data root is `C:\SoftWellnessData\imaging\brain-tumor\`.

## Status

Served: marked servable in `data/imaging-test/metrics-summary.json` (hold-out of 1,489 slices) and answered by the imaging sidecar.

## Source

| Field | Value | From |
|---|---|---|
| Dataset | MedOtter/BraTS-TCGA on Hugging Face, revision adbd2a9ec15b665e2bb0105fcc08d25aa9069aae (read 2026-10-08) | `ml/datasets/brain-tumor.json` sources[0]; `source.json` revisions |
| URL | https://huggingface.co/datasets/MedOtter/BraTS-TCGA | config sources[0].landingUrl |
| Files used | 167 FLAIR volumes (333,049,810 bytes) and one mask per patient (4,828,877 bytes): the manually corrected GlistrBoost mask for 159 patients, the automated GlistrBoost mask for 8; plus `train.jsonl` and `README.md`. Each file was checked by size and LFS SHA-256 and deleted once sliced. The T1, T1Gd and T2 volumes were not downloaded. | config sources[0].files, filesNote; `source.json` fetched |
| Licence | CC BY 3.0 (README front matter at the pinned revision) | config sources[0].licence, licenceNote |
| Citation | Bakas S, et al. Advancing The Cancer Genome Atlas glioma MRI collections with expert segmentation labels and radiomic features. Sci Data 4, 170117 (2017), doi 10.1038/sdata.2017.117. Data: BraTS-TCGA-GBM doi 10.7937/K9/TCIA.2017.KLXWJJ1Q, BraTS-TCGA-LGG doi 10.7937/K9/TCIA.2017.GJQ7R0EF. TCIA: Clark K, et al. J Digit Imaging 26(6):1045-1057 (2013). | config sources[0].citation (checked against the dataset card) |
| Patients | 167 TCGA patients: 102 GBM and 65 LGG, from 11 TCGA tissue-source sites that never mix cohorts | `source.json` metadataSummary; config group.note |

## What was kept and dropped

There is no label column. Each axial slice is labelled from its patient's tumour mask (values 0, 1, 2, 4; checked per volume): 50 or more non-zero mask voxels on the slice is positive, no non-zero voxel is negative (config labels).

| | Slices | From |
|---|---|---|
| Kept, positive (glioma on the slice) | 3,341 | `source.json` kept |
| Kept, negative (empty mask on the slice) | 1,649 | `source.json` kept |
| Kept, total | 4,990 from 167 patients (GBM 3,046, LGG 1,944) | `source.json` kept, patients |
| Dropped: 1 to 49 tumour pixels on the slice (too few to call) | 187 | `source.json` dropped |
| Dropped patients: mask does not line up with the FLAIR | 0 (all 167 patients have status ok; TCGA-DU-5872 was processed again after a first, fixed contrast rule wrongly dropped it) | `source.json` patients, notes; config labels.drop |

Cleaning rules (config cleaning, slicing, processing):

1. Keep axial slices at relative position 0.2 to 0.8, one slice in three (step 3).
2. Drop slices with 1 to 49 tumour pixels from training and evaluation. Slices with an empty mask stay negative even next to the tumour; the few that still show the lesion are counted and listed (Known limits).
3. Window FLAIR to 8 bits with one percentile window (0.5 to 99.5 of the brain voxels) per volume, used for every slice of that volume. FLAIR units differ between sites: the window's low end runs from 6 to 1,860 and its high end from 70 to 27,562 across volumes (`source.json` windowSpread).
4. 384 px longest side, Lanczos, greyscale PNG (source slices are 240 x 240 int16 on a 1 mm template grid).
5. Merge byte-identical slices by SHA-256 (none found) and compare whole volumes with the shared template removed (`checks/volume-duplicates.json`), in place of the pHash merge (see Split).

## Split

| Setting | Value | From |
|---|---|---|
| Grouping key | TCGA patient barcode (`train.jsonl` patient_id, equal to the folder name); level patient; 167 patients, one scan date each, 167 distinct FLAIR SHA-256 values | config group |
| Seed | 20261007 | `split-report.json` settings.seed |
| Hold-out share | 0.3 of the patients, stratified by label mix and cohort (GBM or LGG) | `split-report.json` settings.fraction, stratify_extra |
| Near-duplicate setting | -1: the pHash merge is turned off; byte-identical slices are still merged by SHA-256 (0 found) and every slice of a patient stays on one side through the group key | config split.nearDuplicateNote; `split-report.json` settings.max_distance, exactDuplicatePairs |
| Why that setting | Every FLAIR is registered to one template, so the 64-bit pHash sees the shared brain outline, not the patient. At 6 bits it joined all 167 patients (4,990 slices) into one cluster; even at 0 bits its largest cluster held 9 patients (273 slices, 5.5%, above the 5% limit). Slices of one patient 3 mm apart differ by a median of 4 bits. The first split attempt at 6 bits was refused for this reason. | `checks/split-refused-evidence.json` refusal, dryRuns, phashWithinPatientAdjacentSlices; config split.nearDuplicateNote |
| Merges | none; every cluster is one patient | `split-report.json` mergedClusters 0 |
| split.csv | sha256 205d947d3a2e, written 2026-10-08 by fix:brain-tumor | `split-report.json` splitSha256; config splitStatus |

| Part | Negative slices | Positive slices | Patients (GBM / LGG) | Clusters |
|---|---|---|---|---|
| Train | 1,156 | 2,345 | 117 (71 / 46) | 117 |
| Hold-out | 493 | 996 | 50 (31 / 19) | 50 |

From `split-report.json` counts, recounted from `split.csv` joined to `manifest.csv` extra.cohort: no patient is on both sides. Hold-out slices by cohort (negative / positive): GBM 292 / 628, LGG 201 / 368. Patient strata (hold-out / train): mixed GBM 30 / 70, mixed LGG 19 / 45, positive-only GBM 1 / 1, positive-only LGG 0 / 1 (`split-report.json` strata). The plan expected about 50 hold-out patients and about 1,500 slices (`docs/phase-4/dataset-plan.md` section 2).

## Checks

| Check | Verdict | What it found | File |
|---|---|---|---|
| Duplicates | inconclusive | 0 byte-identical slices across the split; 0 files differing from `manifest.csv`. The 256-bit average hash matches 99.19% of distinct hold-out slices to each other (cross-split rate 0.9906 against a base rate of 0.9919), so it cannot tell copies from look-alikes on template-registered MRI. Its pHash part ran at -1 bits and so compares nothing. Checked 2026-10-08T04:35:45Z. | `checks/duplicates.json` |
| Volume duplicates (the slug's content check) | ok: no duplicate volume | Each windowed FLAIR reduced to a 20 x 20 x 16 fingerprint and compared over 13,861 patient pairs. Raw r median 0.9018 (the shared template); with the template removed, median -0.0165, 99th percentile 0.6858, maximum 0.9247. The one pair above the 0.9 rule, TCGA-08-0520 and TCGA-19-0963, was reviewed as two different patients (different sites and scan dates; on 30 common slice levels the median pixel r is 0.65, against about 1.0 for one scan and 0.22 for 60 random patient pairs). The gate accepts the inconclusive hash verdict only because this named check is ok (the user's rule 2 of 2026-10-08). | `checks/volume-duplicates.json`; config duplicateContentCheck |
| Shortcut, train | bytes-signal | 1,200 slices: geometry-only accuracy 0.5 (majority rate 0.5), metadata-only (with the saved file size) 0.6442; source-geometry signal false | `checks/shortcut.json` |
| Shortcut, hold-out | ok | 1,093 slices: geometry-only accuracy 0.549 (majority rate 0.5489), metadata-only 0.6276; source-geometry signal false | `checks/shortcut.json` |
| Metadata probe (Phase 4b) | recorded | hold-out AUROC and z-matched AUROC (pairs on the same slice level only): file bytes 0.6862 to 0.6948, z-matched 0.4534 to 0.4678; slice position 0.7054, z-matched 0.5; brain area 0.6943 to 0.709, z-matched 0.4901 to 0.496. Image size and mode are the same for every slice. The size and area signals are slice position only. | `checks/metadata-probe.json` probes |

## Counted bar

The bar is the strongest non-disease baseline built from features the model can see (the user's decision B of 2026-10-08). `checks/baselines.json` (schema 4, written 2026-10-14T08:21:03Z by `ml/scripts/compute_baselines.py`, on split 205d947d3a2e) gives:

- Counted bar: the FLAIR-bright pixel share (share of pixels at 255 and share of foreground pixels brighter than 1.5 x the slice's foreground median), logistic regression, hold-out AUROC 0.9384, 95% interval [0.9264, 0.9493], cluster interval [0.9167, 0.9586], accuracy 0.8751 against a majority rate of 0.6689. It counts by the user's decision A of 2026-10-08: a model must clearly beat a crude bright-blob detector. On FLAIR a glioma and its oedema are bright, so this baseline measures part of the lesion itself (baselines.json caveats; config shortcutBaselines.intensity).
- Also counted, all lower: brightness and contrast 0.861 [0.8428, 0.8793], file size and saved image facts 0.6948 [0.668, 0.7222], border or framing 0.691 [0.6638, 0.7181], sharpness or blur 0.6852 [0.6553, 0.7148]. Colour statistics do not apply (greyscale images).
- Strongest recorded but not counted: the 4b metadata probe's brain-area family at hold-out AUROC 0.709 (baselines.json strongestUnseen; a recorded probe value with no interval). Of the baselines computed with an interval, the strongest unseen one is brain area on the slice, 0.7034 [0.6753, 0.7304]; then slice position 0.6763 [0.6493, 0.7051] and metadata only 0.676 [0.6466, 0.7054]. Image size and mode give 0.5. The model never receives the slice position, the brain-pixel count or the manifest fields.

## Known limits

- Not a general brain-tumour detector. Inputs are skull-stripped and registered to one template, so ordinary uploads are out of distribution; negative slices come from the same glioma patients, not from healthy people (config taskNote).
- Slice position predicts the class: the positive share is 0.1923 at z 31, 0.9193 at z 70 and 0.3987 at z 121 (`checks/metadata-probe.json` positiveShareByZ), and position alone reaches hold-out AUROC 0.7054. The 0.2 to 0.8 band did not remove this cue, so a hold-out AUROC should be read next to its z-matched AUROC (config shortcutBaselines.readThis).
- Edge negatives: of the 1,649 negatives, 20 lie inside their patient's mask z-range (a gap in the mask) and 220 lie 1 to 3 slices past it (80, 64 and 76). By eye about 1 or 2 in 15 still show a faint lesion, so roughly 25 negatives (about 1.5%) are probably lesion-bearing. They are kept. In the hold-out: 18 inside the range and 20, 14 and 27 at 1, 2 and 3 mm (config labelQualityCaveats; `checks/metadata-probe.json` edgeNegatives).
- 8 of the 167 masks are automated GlistrBoost masks, not manually corrected (5 GBM, 3 LGG; `source.json` metadataSummary.byTierAndCohort).
- The per-volume window puts pixels at 255 almost only on positive slices (mean share of brain pixels at 255: 0.0077 positive, 0.0007 negative). That is the FLAIR-bright lesion itself; a slice windowed on its own, for example an export from a viewer, maps grey levels differently from these training slices (config processing.windowNote).
- No hash can rule out copies between patients on this modality; that rests on the patient key, the SHA-256 check and the volume check above.
- The hold-out comes from the same archive as the training slices; there is no external test set.

## Files

All under `C:\SoftWellnessData\imaging\brain-tumor\` (sha256, first 12 characters, read 2026-10-16):

| File | sha256 | Used for |
|---|---|---|
| `manifest.csv` | 9ccbf766c041 | per-slice cohort and slice fields |
| `split.csv` | 205d947d3a2e | train and hold-out counts by label, patient and cohort |
| `split-report.json` | 7d6f140946eb | split settings, counts, strata |
| `source.json` | 592a46046c20 | kept and dropped counts, per-patient status, mask tiers, window spread |
| `checks/duplicates.json` | 8f749958735b | duplicate verdict and its base rate |
| `checks/volume-duplicates.json` | bf503d851ab3 | content check between patients |
| `checks/split-refused-evidence.json` | e5cbffd16f5e | why the pHash merge is off |
| `checks/shortcut.json` | 08a35ec19637 | shortcut verdicts |
| `checks/metadata-probe.json` | 64e87ebcb358 | 4b probe families, positive share by slice level, edge negatives |
| `checks/baselines.json` | 06cfde171c20 | counted bar and the strongest baseline not counted |

Repository files: `ml/datasets/brain-tumor.json`, `docs/phase-4/dataset-plan.md` section 2, `.tools/phase4-log/review-brain-tumor.md`, `.tools/phase4-log/fix-brain-tumor.md`, `data/imaging-test/metrics-summary.json`.

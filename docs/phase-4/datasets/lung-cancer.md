# Dataset card: lung-cancer (LungHist700 H&E histology)

Task: Adenocarcinoma or squamous cell carcinoma vs normal lung tissue on H&E slides (one hospital) (`ml/datasets/lung-cancer.json` task, the user's wording of 2026-10-08).

This card describes the data only. Every number names the file it comes from. Model results (accuracy, AUROC, specificity per normal patient, the comparison with the colour bar) live in `docs/model-cards/lung-cancer.md`. The data root is `C:\SoftWellnessData\imaging\lung-cancer\`.

## Status

Served, with two user decisions on record: a hold-out of 155 images against the fixed minimum of 160, accepted by the user on 2026-10-08 because their own p14 + p16 merge caused it (config holdoutMinimumException), and a tie with the colour-statistics baseline, kept served by the user's decision of 2026-10-15 (config colourBarTie, userDecisions); marked servable in `data/imaging-test/metrics-summary.json`.

## Source

| Field | Value | From |
|---|---|---|
| Dataset | LungHist700, read from the Hugging Face mirror marlygotti/lunghist700 at revision 6c07def17159ca50eb5f8590097428a3fb33b280; upstream data on figshare, doi 10.6084/m9.figshare.25459174.v1 | `ml/datasets/lung-cancer.json` sources[0]; `source.json` revisions |
| URL | https://huggingface.co/datasets/marlygotti/lunghist700 | config sources[0].landingUrl |
| Files used | `metadata.csv` (12,208 bytes) and 691 JPEGs in 7 class folders (691,479,156 bytes), fetched one by one with the listing's size and LFS SHA-256 and deleted once processed | config sources[0].files, filesNote |
| Fidelity to the original | The figshare original is a .rar file (670,356,405 bytes) the pipeline cannot read, so the mirror is checked against it by counts only: 691 images, 7 classes, 45 patients, 359 at 20x and 332 at 40x, as in the paper's Table 1 | config sources[0].filesNote |
| Licence | CC BY 4.0 (upstream figshare record, read 2026-10-08). The mirror's apache-2.0 tag is the mirror's own claim; the CC BY 3.0 ES of the university record covers only the article. | config sources[0].licence, licenceNote |
| Citation | Diosdado J, Gilabert P, Segui S, Borrego H. LungHist700: A dataset of histological images for deep learning in pulmonary pathology. Sci Data 2024. doi 10.1038/s41597-024-03944-3 (PMID 39368979, PMCID PMC11455975). Data: figshare doi 10.6084/m9.figshare.25459174.v1. | config sources[0].citation (citationVerified true) |
| Origin | One hospital (Hospital Clinico de Valladolid, 2023), one microscope (Leica DM 2000 with a Leica ICC50 W camera), H&E, 20x and 40x | config taskNote |

## What was kept and dropped

Labels come from `metadata.csv` columns superclass and subclass, joined to each file on superclass, subclass, resolution and image_id together (image_id alone is not unique); every file joins exactly one row (config labels).

| | Images | Patients | From |
|---|---|---|---|
| Kept, carcinoma (label 1): adenocarcinoma 280 (well 103, moderately 90, poorly 87 differentiated), squamous cell carcinoma 260 (99, 66, 95) | 540 | 40 | `source.json` kept, metadataSummary |
| Kept, normal lung tissue (label 0) | 151 | 13 | `source.json` kept, metadataSummary |
| Kept, total | 691 (20x: 85 normal, 274 carcinoma; 40x: 66 normal, 266 carcinoma) | 45 | `source.json` metadataSummary.imagesByMagnificationAndLabel |
| Dropped | 0 | | `source.json` dropped; config group.dropImages (empty) |

Of the 13 normal-tissue patients, 8 also have carcinoma images and 5 have normal tissue only; 32 patients have carcinoma only. Every source image is 1600 x 1200 RGB (`source.json` metadataSummary, sourceGeometry). One image, `aca_md/aca_md_20x_9.jpg`, was dropped by fix:lung-cancer on 2026-10-08 and restored the same day when the user chose to merge patients p14 and p16 instead (config group.dropImagesNote).

Cleaning rules (config cleaning, processing):

1. Check that every image joins to exactly one metadata row and every row to one image; the ingest stops otherwise.
2. Check the 20x and 40x mix on each side; record magnification per image.
3. Run the same-frame check and the adapter's field search (a 40x image can zoom into a 20x field, possibly under another patient), look at each pair and merge its two patients; then split, run the perceptual-hash check and the metadata-only probe.
4. An image whose own pixels contradict its patient_id, with no overlapping field, is never re-filed: it is dropped with the evidence, or the two patients are merged by the user's decision.
5. Process both classes the same way: EXIF orientation, 384 px longest side, Lanczos, JPEG quality 95 with 4:2:0 subsampling; 8-bit input is kept as it is (no window).

## Split

| Setting | Value | From |
|---|---|---|
| Grouping key | patient_id of `metadata.csv`, written `lh700-pNN`; level patient, but the key is not clean (Known limits) | config group |
| Merges | five patient pairs joined by split.mergeGroups: four that share a field of view (p05 + p06, p07 + p31, p20 + p21, p36 + p40) and p14 + p16 by the user's decision of 2026-10-08; 45 patients form 40 clusters | config split.mergeGroups; `split-report.json` mergedClusters 5 |
| Seed | 20261007 | `split-report.json` settings.seed |
| Hold-out share | 0.3. The normal-tissue patients are pinned by a rule on `metadata.csv` alone (no pixels, no model): 2 of the 8 mixed and 2 of the 5 normal-only patients, from the 58 of 280 combinations whose held-out normal images are within 5 of 45 with each magnification holding at least a third, picked with the seed string `20261007:lung-cancer:normal-holdout`. Hold-out: p06, p11, p43, p45. Training: the other 9. The carcinoma-only clusters are drawn by the split's seeded rule, 8 of 28. | config split.note, normalHoldoutRule; `split-report.json` settings |
| Near-duplicate setting | 6 bits of the 64-bit DCT pHash; on these images it joins nothing across patients (0 pairs within 6 bits and 0 within 10 bits; the only 2 near pairs are inside one patient each) | config split.maxMergedClusterShareNote; `split-report.json` exactDuplicatePairs 0, nearDuplicatePairsAcrossGroups 0 |
| Why that setting | 6 is the pipeline default. A same field seen at two magnifications or with a small overlap is invisible to a hash, so the same-frame check and the field search do that work (Checks). | config sameFrameCheck.note |
| Merged-cluster limit | 0.13 instead of the default 0.05, raised only as far as the largest configured merge needs: p14 + p16 is 87 images (0.1259 of 691) | config split.maxMergedClusterShareNote; `split-report.json` largestMergedCluster |
| split.csv | sha256 ee513c467c93, written 2026-10-08 after the p14 + p16 merge | `split-report.json` splitSha256 |

| Part | Normal images | Carcinoma images | Patients (carcinoma only / mixed / normal only) | Clusters |
|---|---|---|---|---|
| Train | 108 | 428 | 32 (23 / 6 / 3) | 28 |
| Hold-out | 43 | 112 | 13 (9 / 2 / 2) | 12 |

From `split-report.json` counts, recounted from `split.csv` joined to `manifest.csv` extra: no patient and no cluster is on both sides. Hold-out patients: p05, p06, p11, p18, p22, p26, p27, p30, p32, p37, p39, p43, p45. Hold-out images by class: aca_bd 35, aca_pd 15, scc_bd 38, scc_md 20, scc_pd 4, nor 43; no aca_md image. Held-out normal images by patient: p06 20 (10 at 20x, 10 at 40x), p45 10 (5 and 5), p11 8 (40x only), p43 5 (40x only). By magnification (normal / carcinoma): train 20x 70 / 208, 40x 38 / 220; hold-out 20x 15 / 66, 40x 28 / 46. The plan expected about 13 hold-out patients, about 200 images and about 45 normal images (`docs/phase-4/dataset-plan.md` section 8).

## Checks

| Check | Verdict | What it found | File |
|---|---|---|---|
| Duplicates | ok | 0 byte-identical images across the split; 256-bit average-hash cross-split rate 0.0 against a base rate of 0.0; 0 pHash near copies across the split within 6 bits; 0 files differing from `manifest.csv`; the same-frame file is bound (3 pairs, 0 across the split, 0 unmerged). Checked 2026-10-08T10:31:48Z. | `checks/duplicates.json` |
| Same frame (the slug's content check) | ok | 150 candidates per image, r at least 0.6, at least 20 inliers, overlap at least 0.25: 691 images, 3,550 candidate pairs; 3 cross-patient pairs pass: p05 and p06 (r 0.8986, scale 0.9985), p07 and p31 (r 0.984), p36 and p40 (r 0.6589, scale 2.0001, a 40x zoom into a 20x field); all merged; 0 across the split | `checks/same-frame.json` |
| Field search (the adapter's search for small overlaps at scales 0.5, 1 and 2) | ok | 230,519 cross-patient pairs, 25,904 candidates, 25,870 scored; exactly 4 same-field pairs, all merged: p05 and p06 (r 0.9064), p07 and p31 (r 0.9878), p20 and p21 (r 0.6931, 7.8% overlap), p36 and p40 (r 0.6556); the highest r of any other pair is 0.1507 (99th percentile 0.0211); 0 pairs outside the merges, 0 across the split | `checks/field-search.json` |
| Shortcut, train | ok | 536 images: geometry-only accuracy 0.7985 (the majority rate 0.7985), metadata-only 0.7781; source-geometry signal false | `checks/shortcut.json` |
| Shortcut, hold-out | ok | 155 images: geometry-only accuracy 0.7226 (the majority rate 0.7226), metadata-only 0.7419; source-geometry signal false | `checks/shortcut.json` |
| Metadata probe (Phase 4b) | recorded | hold-out AUROC of a depth-2 tree: source file bytes 0.3481, saved file bytes 0.3828, all file properties 0.4259, source and saved size 0.5, magnification 0.3798 (values below 0.5 mean the training direction reverses on the hold-out) | `checks/metadata-probe.json` |

## Counted bar

The bar is the strongest non-disease baseline built from features the model can see (the user's decision of 2026-10-08). `checks/baselines.json` (schema 4, written 2026-10-14T06:49:28Z by `ml/scripts/compute_baselines.py`, on split ee513c467c93) gives:

- Counted bar: colour statistics of the processed image (channel means and spreads, saturation, channel ratios), logistic regression, hold-out AUROC 0.8663, 95% interval [0.7973, 0.9273], cluster interval [0.7915, 0.9791], accuracy 0.8323 against a majority rate of 0.7226.
- Also counted, all lower: brightness and contrast 0.7238 [0.6371, 0.8047], sharpness or blur 0.6684 [0.5755, 0.7557], border or framing 0.5, the 4b saved-size family 0.5, saved image facts 0.3547 [0.2645, 0.4448]. Slice position does not apply.
- Strongest recorded but not counted: metadata only, 0.5015 [0.3989, 0.598] (baselines.json strongestUnseen); source file size 0.5008 and image size and mode 0.5 follow. No feature the model never sees carries signal here.
- Two baseline files exist. The tracked copy `data/imaging-test/lung-cancer/baselines.json` (schema 2, written 2026-10-08T10:34:09Z) predates the colour set; its strongest baseline is brightness and contrast at 0.7238, and `data/imaging-test/metrics-summary.json` baselineRule reads that copy. The data-root file above is the current one, with the colour bar. The model's comparison with the colour bar is a tie, recorded in config colourBarTie and on the model card.

## Known limits

- Specificity rests on 4 held-out normal-tissue patients and 43 normal images; p06 alone gives 20 of them (47%), and p06's patient key is known to be unclean (a field shared with p05) (config splitNote).
- Normal tissue comes from tumour-free areas of lung cancer patients, not from healthy lungs, all from one hospital and one microscope (config taskNote).
- Magnification shift: training normals are 65% 20x (70 of 108), hold-out normals 65% 40x (28 of 43) (counted from `split.csv` and `manifest.csv`; config split.note). The hold-out holds no moderately differentiated adenocarcinoma (aca_md) image.
- The hold-out has 155 images, below the fixed gate minimum of 160; the user accepted this once, for this split only (config holdoutMinimumException). The other minimums are met: 13 groups, 112 positive and 43 negative images.
- patient_id is not clean: four fields of view are filed under two patient ids each (merged). Images of one slide filed under another patient that neither overlap another image nor stand out by stain cannot be found from the pixels and remain possible. The field search does not cover a rotated or mirrored re-capture, or a pair with fewer than 3 agreeing correspondences (config group.levelNote, sameFrameCheck.note).
- The p14 + p16 merge is a data-safety choice, not a finding that they are one patient: one image filed under p16 matches p14 by stain and image_id run, and no field is shared (config group.groupMerges).
- Colour alone separates the classes well on this hold-out (colour bar 0.8663), so colour may explain much of what a model scores here (config userDecisions, 2026-10-15).
- The mirror's fidelity to the figshare original is checked by counts only.
- The hold-out comes from the same archive as the training images; there is no external test set.

## Files

All under `C:\SoftWellnessData\imaging\lung-cancer\` (sha256, first 12 characters, read 2026-10-16):

| File | sha256 | Used for |
|---|---|---|
| `manifest.csv` | b359ac4f0f28 | per-image class, magnification and patient fields |
| `split.csv` | ee513c467c93 | train and hold-out counts by label, patient, cluster, class and magnification |
| `split-report.json` | d789b2a9be54 | split settings, counts, strata, merged clusters |
| `source.json` | 879b4e98aab5 | kept counts, images per patient, normal hold-out choice, the group merge |
| `checks/duplicates.json` | 0de9dcabd0d1 | duplicate verdict |
| `checks/same-frame.json` | 1eb6bbb6d706 | same-frame verdict and pairs |
| `checks/field-search.json` | 5f125950c117 | field-search verdict and pairs |
| `checks/shortcut.json` | d9714edebafe | shortcut verdicts |
| `checks/metadata-probe.json` | 031d6168e7dc | 4b probe families |
| `checks/baselines.json` | f06d86e766d4 | counted bar and the strongest baseline not counted |

Repository files: `ml/datasets/lung-cancer.json`, `docs/phase-4/dataset-plan.md` section 8, `.tools/phase4-log/review-lung-cancer.md`, `.tools/phase4-log/lung-review.md`, `data/imaging-test/lung-cancer/baselines.json`, `data/imaging-test/metrics-summary.json`.

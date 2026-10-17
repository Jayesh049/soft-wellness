# Dataset card: glaucoma (HYGD fundus photographs, optic-disc crops)

Data root: `C:\SoftWellnessData\imaging\glaucoma\`. Config: `ml/datasets/glaucoma.json`. Plan: `docs/phase-4/dataset-plan.md` section 6 (plan B). This card describes the data only. The one trained model (run 1, `glaucoma-run1-20261008T150145Z` in `ml/datasets/training-runs.jsonl`, trained on the version 1 crops) and its hold-out numbers are in `docs/model-cards/glaucoma.md`.

## Status

Not served: run 1's hold-out AUROC lower bound 0.784 is below its 0.827 bar; the version 2 disc locator kept the same 17 misses, and the user chose no second run (`ml/datasets/glaucoma.json` decision, dated 2026-10-14; `docs/model-cards/glaucoma.md`).

## Source

- Dataset: Hillel Yaffe Glaucoma Dataset (HYGD) on PhysioNet.
- Version: 1.1.0. `Labels.csv` (SHA-256 `c2f4e6e756f6...`) and the 737 distinct image files (130,520,804 bytes) come from PhysioNet's open S3 bucket through a source copy under `C:\SoftWellnessData\_tmp\glaucoma-source`, each file's size and SHA-256 checked against the published `SHA256SUMS.txt` (`source.json` fetched).
- URL: https://physionet.org/content/hillel-yaffe-glaucoma-dataset/1.1.0/
- Licence: Open Data Commons Attribution License v1.0 (ODC-By 1.0); attribution only, sample images allowed (`ml/datasets/glaucoma.json` licence, licenceNote).
- Citation: Abramovich O, Pizem H, Fhima J, Berkowitz E, Gofrit B, Baskin M, Meisel M, Van Eijgen J, Blumenthal E, Behar J. Hillel Yaffe Glaucoma Dataset (HYGD): A Gold-Standard Annotated Fundus Dataset for Glaucoma Detection (version 1.1.0). PhysioNet (2026). RRID:SCR_007345. https://doi.org/10.13026/m92s-0z95. The project page also asks for the GONet paper (IEEE Transactions on Biomedical Engineering 73(1):32-39, 2026) and the standard PhysioNet citation (Pollard et al., Nature Health, 2026); the quality scores cite FundusQ-Net (2023). Verified from the project page on 2026-10-07 (`citationVerified` true).
- Images: one hospital (Hillel Yaffe Medical Center, Hadera, Israel, 2022 to 2024) and one camera (TOPCON DRI OCT Triton, 45 degree field). GON- photographs come from patients seen in the same clinic for other causes.
- Labels: `Labels.csv` column Label, GON+ (glaucomatous optic neuropathy, diagnosed by a full ophthalmic examination with follow-up) and GON- (no GON).

## What was kept and dropped

Source (`source.json` metadataSummaryAllRows): 747 images from 288 patients: GON+ 548 images (186 patients), GON- 199 images (102 patients). Patient IDs run 0 to 288 without 182.

| Label | Source images | Kept images | Patients with a kept image |
|---|---|---|---|
| GON+ | 548 | 540 | 185 |
| GON- | 199 | 197 | 101 |
| total | 747 | 737 | 286 |

Dropped (`source.json` dropped): 10 byte-identical copies of another HYGD image (same published SHA-256), one copy kept: 4 within one patient (56, 86, 94, 148) and 6 across two patient IDs (65_5 = 110_0, 81_1 = 110_1, 81_0 = 110_2, 81_2 = 180_2, all GON+; 187_0 = 197_0 and 239_0 = 257_0, GON-).

Cleaning rules (`ml/datasets/glaucoma.json` cleaning, preCrop):

1. Check `Labels.csv` against `SHA256SUMS.txt`: one row and one published SHA-256 per image; stop on any mismatch, unknown label, patient with two labels, or file name whose patient number differs from the Patient column.
2. Keep one copy of each byte-identical image and merge the patient IDs a copy links.
3. Cross-tabulate size, format and Quality Score against the label. Every source is square, 1,873 to 1,960 px; sizes above 1,910 px are GON+ only; 11 GON- files are PNG named .jpg; Quality Score means 5.838 (GON+) and 6.063 (GON-) on the kept images (`source.json` metadataSummaryKept).
4. Because the photographer's framing predicted the label on the full photograph, crop every image of both classes the same way to the optic disc (the user's decision of 2026-10-08): the fundus circle, then a label-free disc locator (version 2 of 2026-10-13), then a square of half-side 0.25 R around the located disc, black outside its inscribed circle. Then the same processing for all: 384 px, Lanczos, RGB, JPEG quality 95.
5. Look at every crop on its source photograph: 17 of 737 crops miss the disc (2.3%): 14 of 540 GON+ and 3 of 197 GON-, the same 17 under locator versions 1 and 2. They are kept as they are, because the rule is automatic and would behave the same at serving (`ml/datasets/glaucoma.json` preCrop.locatorReview).
6. Merge identical pHashes only (`nearDuplicateMaxDistance` 0) and search for one eye under two patient IDs by content (`glaucoma.py --same-eye`), looking at every pair above the review bar.

## Split

- Grouping key: `Labels.csv` Patient, group id `hygd-pNNN`, or merged IDs where they share a byte-identical image (hygd-p065+p081+p110+p180, hygd-p187+p197, hygd-p239+p257). HYGD lists no laterality, so both eyes of a patient always stay on one side.
- Seed 20261007; hold-out share 0.3 of patient groups, stratified by label; maximum merged cluster share 0.05 (`split-report.json` settings).
- Near-duplicate setting: `nearDuplicateMaxDistance` 0. Why: at the default 6 bits the pHash joined 195 groups (586 images, 79.5%) into one cluster on the full photographs and the split was refused; the closest cross-patient pairs, 0 to 2 bits apart, were different eyes. On the disc crops no two groups share a pHash, so nothing is merged (`ml/datasets/glaucoma.json` split.nearDuplicateNote; `split-report.json` mergedClusters 0).
- `split.csv` SHA-256 `682f0e00139f...`, made from `manifest.csv` SHA-256 `734bab2d3db9...` (version 2 crops). The split is byte-identical to the one run 1 used: every image is on the same side and the hold-out holds the same 85 clusters (`ml/datasets/glaucoma.json` splitStatus).

| Side | GON+ images (groups) | GON- images (groups) | Groups | Clusters |
|---|---|---|---|---|
| train | 387 (128) | 135 (70) | 198 | 198 |
| hold-out | 153 (55) | 62 (30) | 85 | 85 |

Hold-out majority rate 0.7116 (`checks/baselines.json` data). 0 exact copies across groups and 0 groups on both sides (`split-report.json`, recounted from `split.csv`). Three of the 17 crops that miss the disc are in the hold-out (98_0 and 167_1 GON+, 262_0 GON-). The plan B estimate was 224 hold-out images (164 GON+, 60 GON-).

## Checks

| Check | Verdict | File |
|---|---|---|
| Duplicates across the split | inconclusive: 0 exact copies and 0 pHash copies (0 bits); the 256-bit average hash matches 71.2% across the split against a 65.1% within-hold-out base rate, because every crop is a bright disc at the centre | `checks/duplicates.json` |
| Same eye (the named content check for this slug) | ok: 737 images, 20,080 candidate pairs; 432 of the 1,147 within-group pairs align (r median 0.364); no cross-group pair aligns at all, so none reaches the review bar (r 0.2 or 15 inliers) | `checks/same-eye.json` |
| Same frame | set aside as blind on these images: a mean of 16.6 keypoints per image, 506 of 737 below its 20-inlier rule; the same-eye search (1,000 keypoints per image) covers a re-cropped copy instead | `checks/same-frame-fundus-blind.json` |
| Metadata shortcut | ok on both sides: hold-out metadata-only accuracy 0.707 against a majority rate of 0.7116 (215 images); train 0.7146 against 0.7414 (522) | `checks/shortcut.json` |
| Disc locator record | per crop: located disc, locator score and its parts, the second opinion, the share of the crop outside the fundus | `checks/disc-crop.csv` |

## Counted bar

Only features the model can see count (the user's decision of 2026-10-08). From `checks/baselines.json` (schema 4, written 2026-10-14 on the version 2 crops, bound to this `split.csv` and `manifest.csv`):

- Counted bar on the current crops: the 4b image probe, all 28 global statistics of the crop (`checks/image-probe.json` imageStatistics), hold-out AUROC 0.8426, accuracy 0.8465. It is a recorded probe, so it has no interval.
- The bar run 1 was gated against, on the version 1 crops: the same family at hold-out AUROC 0.827, accuracy 0.8326 (`checks/baselines-v1-crop.json` strongest).
- Also counted on the current crops, all below the bar: border or framing 0.7673 [0.6929, 0.833]; sharpness or blur 0.6967 [0.6224, 0.7708]; the 4b metadata probe's saved-crop margins 0.6664; colour statistics 0.6322 [0.5408, 0.716]; saved image facts 0.6155 [0.5283, 0.6971]; brightness and contrast 0.5539 [0.4655, 0.6385].
- Strongest recorded but not counted: the 4b metadata probe's source file facts, the authors' fundus-box margins and where the disc sat in the full photograph together (sourceFileMarginsFraming), hold-out AUROC 0.9751, accuracy 0.9256 (recorded probe, no interval). The standard metadata set reaches 0.9602 [0.9325, 0.9819]. On the version 1 crops the same family was 0.979 (`checks/baselines-v1-crop.json` strongestUnseen).

## Known limits

- Facts the model never sees still predict the label at 0.9751: the source file's size, format and bytes, the authors' margins and the photographer's framing (GON+ photographs mostly disc-centred, GON- mostly macula-centred). The crop removed most of the framing from the pixels but cannot change these facts, so hold-out numbers describe this archive, not glaucoma in general (`checks/baselines.json` caveats; `ml/datasets/glaucoma.json` shortcutBaselines.readThis).
- Part of the 0.8426 pixel bar may be real (a pale, cupped disc is brighter) and part acquisition; these data cannot separate the two.
- 17 crops (2.3%) miss the disc, most of them GON+ eyes with large peripapillary atrophy. A model trained on them could learn the atrophy instead of the cup and rim, and the same locator would miss on such uploads.
- Serving would need the same three crop steps on every upload. One camera and one hospital: phone photographs or other cameras are out of distribution.
- A Patient ID does not always mean a distinct person (6 images repeat under a second ID), and there is no laterality field.
- The project page states the GON+ follow-up two ways: at least a year (labelling section) and at least 6 months with two follow-up examinations (inclusion criteria).
- Run 1 has already used this hold-out once. A second run on the version 2 crops would mostly be a second try on the same hold-out, which is why the user chose none (`ml/datasets/glaucoma.json` decision). Plan A (ODIR glaucoma as training data, all of HYGD as an external test) was not prepared.

## Files

In `C:\SoftWellnessData\imaging\glaucoma\`: `source.json`, `manifest.csv`, `split.csv`, `split-report.json`, `checks\duplicates.json`, `checks\same-eye.json`, `checks\same-frame-fundus-blind.json`, `checks\shortcut.json`, `checks\disc-crop.csv`, `checks\framing.csv`, `checks\image-probe.json`, `checks\metadata-probe.json`, `checks\baselines.json`, `checks\baselines-v1-crop.json` (the bar of the version 1 crops that run 1 was gated against). In the repository: `ml/datasets/glaucoma.json`, `ml/datasets/task-wording.json`.

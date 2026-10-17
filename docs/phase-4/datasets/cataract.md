# Dataset card: cataract (ODIR-5K fundus photographs)

Data root: `C:\SoftWellnessData\imaging\cataract\`. Config: `ml/datasets/cataract.json`. Plan: `docs/phase-4/dataset-plan.md` section 5. This card describes the data only. The trained model (one run, `cataract-run1-20261008T070322Z` in `ml/datasets/training-runs.jsonl`) and its hold-out numbers are in `docs/model-cards/cataract.md`.

## Status

Not served: the model fails its sharpness bar (hold-out AUROC 0.9765, `checks/baselines.json` strongest), so it failed the gate and was not promoted; the model's own numbers are in `docs/model-cards/cataract.md`.

## Source

- Dataset: ODIR-5K training set (Ocular Disease Intelligent Recognition, ODIR-2019), as mirrored on Hugging Face by bumbledeep/odir.
- Version: revision `dbae310f711abdd1d6429e8aebe344247728c2c4`, one file `data/train-00000-of-00001.parquet` (397,265,540 bytes, SHA-256 `336759f83439...`), downloaded whole, read with pyarrow and deleted after processing (`source.json` parquet, fetched).
- URL: https://huggingface.co/datasets/bumbledeep/odir
- Licence: unspecified at source, accepted by the user on 2026-10-07. The Hugging Face "license: mit" tag is the uploader's; the Kaggle upstream says the licence was not specified on source; the ODIR-2019 site states none (`ml/datasets/cataract.json` licence, licenceNote).
- Citation: Ocular Disease Intelligent Recognition (ODIR-2019), Peking University, the National Institute of Health Data Science and the Institute of Artificial Intelligence at Peking University, Shanggong Medical Technology Co., Ltd and the Advanced Institute of Information Technology at Peking University (https://odir2019.grand-challenge.org/dataset/); shared on Kaggle by Larxel (andrewmvd, ocular-disease-recognition-odir5k); mirror bumbledeep/odir on Hugging Face. No paper citation was verified (`citationVerified` false).
- Images: colour fundus photographs from several Chinese hospitals and cameras, every file already 512 x 512 8-bit RGB JPEG upstream. One row per eye.
- Task wording (`ml/datasets/task-wording.json`, decided 2026-10-08): "A hazy view of the retina consistent with cataract; blurry photos can also score high."

## What was kept and dropped

Source parquet (`source.json` metadataSummary): 6,392 eyes from 3,358 patients (3,034 with both eyes). Eyes by label code: 0 normal 2,873; 1 diabetes 1,608; 2 glaucoma 284; 3 cataract 293; 4 age-related macular degeneration 266; 5 hypertension 128; 6 pathological myopia 232; 7 other 708.

Kept (`source.json` kept, `manifest.csv` 3,145 rows):

| Label | Source eyes | Kept |
|---|---|---|
| cataract (code 3) | 293 | 281 |
| normal (code 0) | 2,873 | 2,864 |
| total | 3,166 | 3,145 |

Dropped (`source.json` dropped):

| Reason | Images |
|---|---|
| codes 1, 2, 4, 5, 6 and 7 (not cataract or normal: 1,608 + 284 + 266 + 128 + 232 + 708) | 3,226 |
| light frame: white background with black side arcs (12 cataract, 3 normal; patients 2174 to 2182 and 2957) | 15 |
| the same eye filed under another patient ID (reviewed vessel-pattern search); one image kept | 3 |
| copy of a photograph under another patient ID (pixel test, 2487 and 3185); one copy kept | 2 |
| the same eye under another patient ID with a different label (3078_left normal, its pair 1309_left glaucoma); whole set dropped | 1 |

Cleaning rules (`ml/datasets/cataract.json` cleaning):

1. Keep only cataract (code 3) and normal (code 0). Glaucoma and normal eyes were also processed into `C:\SoftWellnessData\imaging\_odir-glaucoma` for a possible later glaucoma plan; it is not used.
2. Drop every image whose 24 px corner has a mean grey above 40 (light frames), whatever its label.
3. Pixel copies: pairs within 12 pHash bits compared on 32 x 32 grey thumbnails in 8 orientations; a mean absolute difference of 1.0 or less is one photograph. One copy is kept and the patient IDs become one group. No source file is byte-identical to another.
4. The same eye under two patient IDs: a vessel-pattern search over every kept eye of codes 0, 2 and 3; every pair of two groups at or above r 0.55 was looked at (28 pairs, 4 judged the same eye). Same-eye pairs are linked like copies; a pair with two label codes is dropped whole.
5. Identical pHashes are merged onto one side at the split (`nearDuplicateMaxDistance` 0).
6. Processing for both classes alike: longest side 384 px, Lanczos, RGB, JPEG quality 95; the 8-bit input is kept as 0 to 255, no crop (`source.json` processing).

## Split

- Grouping key: `patient_id`, group id `odir-pNNNN`, or `odir-pAAAA+pBBBB` where two patient IDs share a photograph or an eye (5 linked groups: odir-p2487+p3185, odir-p2365+p3047, odir-p0271+p0282, odir-p0031+p0105, odir-p1309+p3078; all 5 fell in train, checked in `split.csv`).
- Seed 20261007; hold-out share 0.3 of patient groups, stratified by label; maximum merged cluster share 0.05 (`split-report.json` settings).
- Near-duplicate setting: `nearDuplicateMaxDistance` 0. Why: on these fundus photographs the 64-bit pHash cannot tell copies from look-alikes. At 6 bits it joined 1,499 groups (2,453 images, 77.9%) into one cluster and the split was refused (`checks/split-refused-evidence.json`); at 4 bits 40.6% was refused; at 2 bits one 124-image look-alike cluster (83 normal, 41 cataract) would be pinned to train. The real copies were handled before the split by SHA-256, the pixel test and the reviewed same-eye search (`ml/datasets/cataract.json` split.nearDuplicateNote).
- `split.csv` SHA-256 `7e440cf72c41...`, made from `manifest.csv` SHA-256 `f902cf7db7aa...`.

| Side | Cataract images (groups) | Normal images (groups) | Groups | Clusters |
|---|---|---|---|---|
| train | 188 (135) | 2,006 (1,293) | 1,395 | 1,387 |
| hold-out | 93 (62) | 858 (553) | 600 | 596 |

A patient with one eye of each class counts under both labels (36 such groups in train, 16 in the hold-out, `split-report.json` strata). Hold-out majority rate 0.9022 (`checks/baselines.json` data). At 0 bits, 7 clusters of identical pHashes were merged (19 groups, largest 10 images, share 0.0032); 0 exact copies; 0 groups on both sides (`split-report.json`, recounted from `split.csv`). The plan estimated 88 cataract and 862 normal hold-out eyes.

## Checks

| Check | Verdict | File |
|---|---|---|
| Duplicates across the split | inconclusive: 0 exact copies and 0 pHash copies (0 bits); the 256-bit average hash matches 32.9% across the split against a 26.6% within-hold-out base rate, so it cannot judge fundus photographs | `checks/duplicates.json` |
| Same eye (the named content check for this slug) | ok: every pair of two groups at or above r 0.55 has a reviewed verdict and none is the same eye (24 pairs on the final split); 3,145 slug and 283 pool glaucoma images searched | `checks/same-eye.json` |
| Same frame | not run for this slug (absent); re-cropped or rescaled copies of one frame are covered only by the same-eye search | `checks/duplicates.json` sameFrame |
| Metadata shortcut | ok on both sides: hold-out metadata-only accuracy 0.899 against a majority rate of 0.8658 (693 sampled images); train 0.8375 against 0.7614 (788) | `checks/shortcut.json` |
| Pixel probe (no model) | one unfitted sharpness number per image reaches hold-out AUROC 0.9732, accuracy 0.9527 against a majority rate of 0.9022 | `checks/image-probe.json` |

Coverage gap: 123 images show no vessel at all (114 cataract, 6 normal, 3 glaucoma), so the same-eye search cannot judge them; for those only the SHA-256 and the 0-bit pHash checks rule out copies (`checks/same-eye.json` lowStructureImages).

## Counted bar

Only features the model can see count (the user's decision of 2026-10-08). From `checks/baselines.json` (schema 4, written 2026-10-14, bound to this `split.csv` and `manifest.csv`):

- Counted bar: sharpness or blur, logistic regression, hold-out AUROC 0.9765, 95% interval [0.9649, 0.9868] (cluster interval [0.9635, 0.9877]), accuracy 0.9579.
- Also counted, all below the bar: green-channel disc sharpness 0.9732; saved image facts 0.9114; the 4b metadata probe's saved-image family 0.8807; colour statistics 0.7577 [0.7051, 0.8085]; brightness and contrast 0.7097; border or framing 0.594.
- Strongest recorded but not counted: metadata only (includes source file size, age, sex and eye, which the model never receives), logistic regression, hold-out AUROC 0.9386, 95% interval [0.9191, 0.9558], accuracy 0.918. File size of the source file alone reaches 0.93 [0.9089, 0.9499].

A cataract blurs the view of the retina, so the sharpness baseline measures part of the disease itself; the user decided on 2026-10-08 that a cataract model must still clear it (`checks/baselines.json` caveats).

## Known limits

- Labels: at least 10 of the 281 cataract-labelled eyes (3.6%) show a clear fundus with sharp vessels, and several normal-labelled eyes look hazy. This list comes from a look at the sharpest cataract and haziest normal eyes only, so it is a lower bound. How the per-eye labels were derived from ODIR's per-patient labels is undocumented (`ml/datasets/cataract.json` labelQualityCaveats, labels.note).
- Provenance: 216 of the 293 cataract eyes have patient IDs 2100 to 2249, and many photographs in that block share lens-dust spots and a central reflex at fixed frame positions, a device signature that a patient-grouped split cannot remove. A dust template ranks cataract over normal at AUROC 0.685 (0.764 on the hold-out). Only 29 hold-out cataract eyes sit outside that ID block; the sharpness baseline there reaches 0.9515 (`ml/datasets/cataract.json` provenanceNote, shortcutBaselines.holdoutSubsets).
- Blur: on these labels the task is close to "is the view of the retina blurred". Blurred, defocused, small-pupil or poor photographs of normal eyes will score as cataract (`ml/datasets/cataract.json` shortcutBaselines.readThis).
- Age: cataract median age 69, normal 58; 176 normal eyes are under 40. The sharpness baseline holds inside age bands (hold-out age 60 or over: 0.965). Six linked rows carry conflicting age or sex (ageSexConflict).
- Every file was resized to 512 x 512 upstream, so the original camera resolution cannot be checked.
- Hold-out size: 93 cataract eyes in 62 groups give a sensitivity interval of roughly plus or minus 6 to 10 points (`ml/datasets/cataract.json` splitNote).
- The licence is unspecified at source and the citation is not verified.

## Files

In `C:\SoftWellnessData\imaging\cataract\`: `source.json`, `manifest.csv`, `split.csv`, `split-report.json`, `checks\duplicates.json`, `checks\same-eye.json`, `checks\shortcut.json`, `checks\image-probe.json`, `checks\metadata-probe.json`, `checks\baselines.json`, `checks\baselines-before-colour.json` (the file of 2026-10-08, before the colour set was added), `checks\split-refused-evidence.json`. In the repository: `ml/datasets/cataract.json`, `ml/datasets/task-wording.json`.

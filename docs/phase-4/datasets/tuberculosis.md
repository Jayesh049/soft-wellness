# Dataset card: tuberculosis (TBX11K)

Task: active or latent tuberculosis versus a healthy chest X-ray. Each X-ray belongs to a unique person by the source's own statement, so the image split is a person split. Every number below is measured and names the file it comes from. This card holds no model accuracy; model numbers live in `docs/model-cards/` and `data/imaging-test/metrics-summary.json`.

## Status

Deferred: the data is ready and training has not started, by the user's wrap decision of 2026-10-15 (`.tools/phase4-log/coordinator.md`); `ml/datasets/training-runs.jsonl` holds no tuberculosis line. No tuberculosis model is served: the Phase 4a model on the old data stays withdrawn (`data/imaging-test/metrics-summary.json`, servable false, reason leakage).

## Source

| Field | Value |
|---|---|
| Dataset | TBX11K (Media Computing Lab, Nankai University): the healthy and TB X-rays on the train and val lists |
| Version | no version number is published; the archive is identified by its Google Drive file id 1r-oNYTPiPCOUzSjChjCIYTdkjBTugqxR, its size 3,306,757,175 B, 13,101 file members and Last-Modified Wed, 24 Jun 2020 14:42:12 GMT; no checksum is published, so every member is checked against its CRC-32 and size; README.md sha256 d867aaa57b41c4a78f77e4f3d6e51a8720cc0e37cf076c5261ef5c15972591e1 (`source.json` zip, readmeSha256) |
| URL | https://github.com/yun-liu/Tuberculosis (download: https://drive.usercontent.google.com/download?id=1r-oNYTPiPCOUzSjChjCIYTdkjBTugqxR&export=download&confirm=t; 2,271,847,397 B read in 44 Range requests, nothing stored outside the data root) |
| Licence | CC BY 4.0 per https://mmcheng.net/tb/; the GitHub CC BY-NC-SA licence covers the code. The archive's own COCO JSON files carry a pycococreator template block naming Attribution-NonCommercial-ShareAlike 2.0; the portfolio is non-commercial either way |
| Citation | Yun Liu, Yu-Huan Wu, Shi-Chen Zhang, Li Liu, Min Wu, Ming-Ming Cheng. Revisiting computer-aided tuberculosis diagnosis. IEEE TPAMI 46(4), 2023, pp. 2316-2332. And: Yun Liu, Yu-Huan Wu, Yunfeng Ban, Huifang Wang, Ming-Ming Cheng. Rethinking computer-aided tuberculosis diagnosis. IEEE/CVF CVPR 2020, pp. 2646-2655 (verified against TBX11K's README.md and the dataset page) |
| Optional external test | NLM Shenzhen, `CXR_png/` only: not downloaded (the user said not now on 2026-10-07); metrics only, its images are never shown or committed |

Sources: `ml/datasets/tuberculosis.json` sources, `source.json`.

## What was kept and dropped

Labels come from the folder and list of each image and the COCO boxes (`source.json` verified, metadataSummary).

| Class | Train list | Val list | Total | Detail |
|---|---|---|---|---|
| TB (label 1) | 600 | 200 | 800 | active 630, latent 139, active and latent 30, one TB image with no JSON box (tb1199, kept as TB by folder and list) |
| Healthy (label 0) | 3,000 | 800 | 3,800 | no boxes |
| Sick but non-TB (label 0, external, source tbx11k-sick) | 3,000 | 800 | 3,800 | never trained on, never in the hold-out |

- Manifest: 8,400 rows, 0 dropped, 0 unreadable; `manifest.csv` sha256 2e736ef0022fe9c89f8a1d5e541829b1b42bead055cc9022935753d2a869ad89.
- Never read: `imgs/test` (3,302 members, labels hidden) and `imgs/extra` (576 members of other datasets: DA, DB, Montgomery, Shenzhen). Uncertain TB (category 3) occurs 0 times on the train and val lists.
- Duplicates in the source: 126 byte-identical pairs of source PNGs, all inside the sick set (3,674 unique sick images); 0 among TB and healthy, 0 with different labels (`source.json` notes; `checks/split-verification.json` external).
- Geometry: every source image is 512x512 8-bit RGB and every saved image 384x384 L PNG, in every class and source; 8-bit values kept (0 to 255).
- Bytes, median source / saved: TB 371,536.5 / 70,393; healthy 339,318.5 / 63,917; sick 355,561 / 68,570 (`source.json` sourceBytesByLabel, savedBytesByLabel).

Cleaning rules (`ml/datasets/tuberculosis.json` cleaning):
1. Use only `lists/TBX11K_train.txt` and `TBX11K_val.txt`; never read `imgs/test` or `imgs/extra`.
2. Check file size and histograms per class and run the metadata-only probe before and after the split.
3. Keep exact and near-duplicate copies on one side (pHash merge in the split); record byte-identical source PNGs.
4. Split, then run the duplicate, shortcut, metadata, baseline and same-frame checks, then the duplicate check again so it binds the same-frame file.
5. Report the sick-but-non-TB set beside the hold-out, per unique image, with and without the 16 sick images within 2 pHash bits of a TB or healthy image.

## Split

| Setting | Value |
|---|---|
| Grouping key | the X-ray itself, tbx11k-<file stem> (image = person, stated in TBX11K_CVPR2020.pdf section 3.1.2; the data has no patient field) |
| Seed | 20261007 |
| Hold-out share | 0.2 of the clusters of each stratum (label by source) |
| Near-duplicate setting | pHash within 2 bits |
| External | tbx11k-sick (3,800 rows) and nlm-shenzhen (not downloaded) |
| Merged-cluster cap | 0.05 of the images |

Why 2 bits (`checks/split-evidence.json` splitByDistance and contentCheck): 6 bits put 3,170 images (68.9%) in one cluster and 4 bits 1,016 (22.1%), both refused by the cap; 2 bits passes with 99 merged clusters, the largest 9 images (0.2%). 2 is the widest passing setting and keeps every pair within 2 bits on one side. The content check shows those pairs are look-alikes of different people, not copies (see Checks).

Counts (`split-report.json`, recounted from `split.csv` and `manifest.csv` for this card):

| Side | Healthy images | TB images | Total images | Clusters | TB by type |
|---|---|---|---|---|---|
| Train | 3,041 | 641 | 3,682 | 3,558 | active 503, latent 113, both 24, no JSON box 1 |
| Hold-out | 759 | 159 | 918 | 890 | active 127, latent 26, both 6 |
| External (sick) | 3,800 | 0 | 3,800 | 3,800 | |

- Groups equal images (one group per X-ray). Hold-out share 19.96% of the 4,600 TB and healthy images and 20.0% of their clusters; hold-out majority rate 0.8268; TB share 0.1741 train and 0.1732 hold-out (`checks/split-verification.json`).
- By the authors' lists: hold-out 597 healthy and 119 TB from the train list, 162 and 40 from the val list; train 2,403 and 481, 638 and 160.
- 99 merged clusters hold 251 groups; the largest 9 images; 159 cross-group pairs within 2 bits (16 with different labels; 3 at 0 bits); 0 exact pairs among TB and healthy.
- The hold-out clears the gate's floor for this slug (736 images, 128 TB; `ml/datasets/tuberculosis.json` splitStatus).
- `split.csv` sha256 0cdf20af9d5f8f94ddc7f5e5635f4d4485f9758622d08033369f6fbb3e64eeb9; the recount found 0 groups and 0 clusters on two sides.

## Checks

| Check | Verdict | What it measured | File |
|---|---|---|---|
| Duplicates | ok | 0 exact copies across the split; 256-bit average-hash cross rate 0.11% against a base rate of 0.0%; 0 pHash pairs across the split at 2 bits; 0 manifest mismatches; same-frame bound (0 pairs). External block (not read by the gate): 0 exact copies, 15 sick images within 2 pHash bits of a training image, called leaking by its mechanical rule | `checks/duplicates.json` |
| Same frame | ok | rows main: the 4,600 TB and healthy images (the 3,800 sick rows left out); settings correlation 0.7, 20 inliers, overlap 0.3, overlay level 255, 250 features; 120,222 candidate pairs, 35,722 cross-group pairs scored; cross-group high-pass r median 0.0362, 99th percentile 0.1044, maximum 0.4442; 0 same-frame pairs; 2 images (tb0321, tb0476) below the inlier minimum | `checks/same-frame.json` |
| Texture content check (the slug's content check) | look-alikes, not copies | shift-tolerant high-pass correlation, best of 8 orientations: the 159 pairs within 2 bits median 0.0647, maximum 0.1147; 300 random cross-group pairs maximum 0.0997; synthetic copies (gamma change plus JPEG) 0.8372 to 0.9151; a 2% re-crop only 0.1057 to 0.2102, which is why the same-frame check is required | `checks/split-evidence.json` |
| Shortcut | bytes-signal in train, ok in the hold-out | train (600 per class): geometry 0.50, with bytes 0.7808; hold-out (759 images): geometry 0.7905 at the majority rate, with bytes 0.8867, inside the 10-point margin; no source-geometry signal | `checks/shortcut.json` |
| Metadata probe | above the majority rate, inside the gate margin | every file fact together: hold-out accuracy 0.915 against 0.8268 (AUROC 0.81); the saved PNG's bytes alone, the one file fact the model receives, 0.8954 (AUROC 0.7797) | `checks/metadata-probe.json` |
| Adversarial review | ok, 0 problems | split and manifest agree; 0 groups and 0 clusters on two sides; every pair within 2 bits on one side and in one cluster; the same processing for every class and source; probe and baseline files bound to this split | `checks/split-verification.json` |
| Single hold-out features (descriptive) | recorded | Laplacian variance AUROC 0.8914 (median 136.3 TB against 67.6 healthy), high-pass standard deviation 0.8222, mean absolute gradient 0.765, white share of the outer ring 0.7477, median grey 0.7395 (150 against 129), saved bytes 0.7124 | `checks/holdout-feature-aurocs.json` |

## Counted bar

From `checks/baselines.json` (schema 4, sha256 81d095fdfbcfe3f0bd7dcce8aec262186c7f26f4820ccd0edbf15403933882a0, written 2026-10-14T04:25:58Z, bound to this `split.csv`, `manifest.csv` and the hold-out the duplicate check hashes; only features of the processed image count):

- **Counted bar: sharpness or blur** (Laplacian variance, mean absolute gradient and two high-pass spreads), logistic regression: hold-out AUROC **0.9202**, 95% interval 0.8911 to 0.945 (cluster interval 0.8911 to 0.9462), accuracy 0.8932, balanced accuracy 0.8632. A model is served only when the lower bound of its hold-out AUROC interval is above 0.9202.
- Other counted baselines: brightness and contrast 0.9025, border or framing 0.8808, saved image facts 0.7916, the 4b saved-bytes probe 0.7797; the colour set does not apply (greyscale images).
- **Strongest recorded but not counted: metadata only** (every manifest fact: source and saved PNG bytes, the authors' list and the constant geometry fields), logistic regression: hold-out AUROC 0.8474, 95% interval 0.8031 to 0.8913 (cluster 0.8001 to 0.8897), accuracy 0.9129. The model never receives these fields. Next: file size with the source bytes 0.8436.

## Known limits

- The group key rests on the paper's statement that each X-ray belongs to a unique person; the data has no patient field. One merged pair (h1831 and h4788) shows similar surgical hardware and may be one person on two visits; it sits in one cluster (`ml/datasets/tuberculosis.json` split.nearDuplicateNote).
- An acquisition confound cannot be measured: whole-image sharpness, brightness and the black border reach 0.88 to 0.92 without finding a lesion, the TB images are sharper, brighter and less black-bordered, and the paper names cooperating hospitals without a per-class source (`ml/datasets/tuberculosis.json` shortcutBaselines.readThis).
- Sharpness counts toward the bar under the general rule although a lesion can also raise it; the user may decide otherwise, as for cataract (`ml/datasets/tuberculosis.json` shortcutBaselines.phase4cOpen).
- The sick-but-non-TB set: 126 byte-identical pairs inside it (3,674 unique images); 16 sick images within 2 pHash bits of a TB or healthy image (15 near training, 1 near the hold-out, 5 near a TB image; `checks/split-verification.json`), of which the content check scored 13 pairs at texture r 0.0674 at most, the level of unrelated pairs (`checks/split-evidence.json` externalWithin2BitsOfMain); its source files are as large as the TB files, so a model keyed on sharpness or brightness will call many of them TB; the same-frame check did not read it (`ml/datasets/tuberculosis.json` shortcutBaselines.sickSubset; `checks/split-verification.json`).
- Two images (tb0321, tb0476) have too few keypoints for the same-frame check; the hashes still cover their exact and same-geometry copies.
- The licence statements differ (CC BY 4.0 on the dataset page, a BY-NC-SA template block in the archive's JSON).
- The task wording is derived from the plan's label definition and is not in the plan's approved wording list (`ml/datasets/tuberculosis.json` taskWordingSource).
- Training has not started: no ledger line and no staging output exist. Steps for a later run are in `docs/phase-4/RESUME.md` section 5.

## Files

Data root `C:\SoftWellnessData\imaging\tuberculosis\`:

- `manifest.csv` (sha256 2e736ef0022f...), `split.csv` (sha256 0cdf20af9d5f...), `split-report.json`, `source.json`
- `checks\baselines.json`, `checks\duplicates.json`, `checks\same-frame.json`, `checks\shortcut.json`, `checks\metadata-probe.json`, `checks\split-verification.json`, `checks\split-evidence.json`, `checks\holdout-feature-aurocs.json`

Repository: `ml/datasets/tuberculosis.json`, `ml/datasets/task-wording.json`, `ml/datasets/training-runs.jsonl`, `docs/phase-4/dataset-plan.md` section 10, `.tools/phase4-log/coordinator.md`.

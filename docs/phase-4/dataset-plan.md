# Phase 4b dataset plan: one recommendation for each of the 12 diseases

Read-only research by 11 agents on 2026-10-07 (5 researchers, 5 skeptics who re-checked every claim against its page, 1 to combine them). Nothing has been downloaded. Raw logs: `.tools/phase4-log/research-*.md`, `verify-*.md`, `recommend.md`.

All 93 skeptic corrections are applied. Every fact comes from the research and verify results, with their URLs. Where I re-read a page, the URL is listed under "sources" at the end. Nothing was downloaded. The only file I wrote is the log `.tools/phase4-log/recommend.md` in the repo root, next to the other agent logs. The working directory is `frontend`, but the logs live in the root.

## Summary

| Disease | Verdict | Dataset | Download (MB) |
|---|---|---|---|
| alzheimers | rebuild, only if you file the OASIS access request; otherwise stays not served | OASIS-1, downloaded from OASIS itself (not from a Hugging Face mirror) | ~15,800 |
| brain-tumor | rebuild | MedOtter/BraTS-TCGA (FLAIR scans and tumour masks only) | ~350 |
| bone-fracture | rebuild | GRAZPEDWRI-DX on figshare (one image zip to start) | 4,075 (all four zips: 16,256) |
| breast-cancer | rebuild | BUS-BRA on Zenodo | 134 |
| cataract | rebuild, only if you accept that ODIR states no licence; otherwise stays not served | bumbledeep/odir | 397 |
| glaucoma | rebuild | HYGD on PhysioNet (plus ODIR if you accept its licence) | 119 |
| diabetic-retinopathy | rebuild | DeepDRiD on GitHub | ~1,373 |
| lung-cancer | rebuild, borderline | marlygotti/lunghist700 (LungHist700) | 691 |
| pneumonia | rebuild | RSNA Pneumonia Challenge 2018 files on RSNA's public S3, plus the NIH Data_Entry CSV | ~3,910 |
| tuberculosis | rebuild | TBX11K (Google Drive); NLM Shenzhen as an optional external test | ~3,000 (estimate) |
| covid-19 | no acceptable dataset (stays No model / not served) until the COVIDGR licence is confirmed | COVIDGR-1.0 if it is confirmed | (996) |
| skin-cancer | rebuild (retire Hemg) | HAM10000 on Harvard Dataverse | 2,771 |

Three new pieces of code are needed:
- **Volume slicing:** nibabel, to cut 3D brain volumes (NIfTI and Analyze files) into 2D slices. Alzheimer's and brain-tumor need it.
- **DICOM decoding:** for RSNA, if its images turn out to be DICOM.
- **Non-Hugging-Face sources:** the downloader reads Hugging Face parquet, snapshot and zip sources today. It still has to be checked against direct zip URLs on figshare, Zenodo, Dataverse, PhysioNet, GitHub and S3. TBX11K on Google Drive probably needs a one-time manual download.

---

## 1. alzheimers: rebuild, only if you submit the OASIS access request

**Download.** OASIS-1 cross-sectional, the 12 disc archives plus `oasis_cross-sectional.csv`, from the links on https://sites.wustl.edu/oasisbrains/home/oasis-1/ after submitting the access request.
- About 15,800 MB ("15.8 GB compressed" per the fact sheet).
- Every disc is needed, because the 198 usable subjects are spread across all of them.
- Do not use the mirrors minhy112/trifuse-ad-oasis1 or pzarzycki/mri-oasis-1-ixi-pre. The access page's data use agreement says: "User shall not share, distribute, or otherwise make available the OASIS data, in whole or in part, to any third party, including collaborators, without prior written permission from OASIS." Neither mirror claims that permission.
- Corrections:
  - The access request is documented. A login is not: the OASIS-1 page links straight to download.nrg.wustl.edu, and whether those links are gated is not stated.
  - The 2007 fact sheet's "freely available for distribution" is superseded by the current agreement.

**Licence.** "OASIS data are provided for non-commercial, academic research purposes only", plus the no-sharing clause above. Source: https://sites.wustl.edu/oasisbrains/home/access
- A non-commercial portfolio may show a model trained on OASIS and its metrics. That still needs your confirmation that model weights are not "the OASIS data".
- No OASIS image or derived slice may appear in the app, in Validation Lab samples, or in Git LFS in a public repo.
- The app must show the OASIS acknowledgement and cite doi 10.1162/jocn.2007.19.9.1498.

**Labels.** From the fact sheet: "CDR; 0= nondemented; 0.5 - very mild dementia; 1 = mild dementia; 2 = moderate dementia" and "All participants with dementia (CDR >0) were diagnosed with probable AD". Positive = CDR > 0, negative = CDR 0.

**Split.** Grouped by the OAS1_xxxx subject ID.

**Expected held-out set.** Only 198 subjects qualify (98 with CDR 0 and 100 with CDR above 0, all aged 60 or over).
- A 30% subject hold-out is about 60 subjects, or about 1,200 slices at 20 slices each. The subject-level 95% CI is about ±12 points.
- Subject-level 5-fold cross-validation would give out-of-fold predictions for all 198 subjects (about ±7), but the serving gate currently measures one fixed hold-out.
- A held-out set of 200 subjects cannot exist.

**Cleaning.**
1. Drop the 20 MR2 reliability rescans, keeping one session per OAS1 ID. Session totals disagree between official pages: the OASIS-1 page says 434, while the fact sheet implies 436.
2. Keep Age ≥ 60 and drop rows with no CDR.
3. Slice the T88_111 masked gain-field-corrected volume (176x208x176, 16-bit Analyze) over the same fixed axial band for every subject. Write every slice in the same 8-bit format and size.
4. Report subject-level metrics (mean slice probability per subject) and slice-level metrics with a subject-cluster bootstrap CI.

**Why not the current source.** Falah/Alzheimer_MRI has no subject IDs.
- arXiv 2410.02714 says the 6,400-image Kaggle set covers "individuals aged 18 to 96". So an age shortcut is stated in the source, not just possible.
- Its link to OASIS is supported by the OAS1 file name in kanaadlimaye/Alzheimers-Classification-Dataset. That dataset is gated, augmented, and tagged CC BY 4.0 against the OASIS terms, so it is rejected.
- The "176x208" provenance argument is unsupported.
- Expect a modest honest accuracy: 70 of the 100 positives are CDR 0.5. arXiv 2603.17304 reports 79.25% with a subject-level split against 99.19% with a leaky split.

## 2. brain-tumor: rebuild with MedOtter/BraTS-TCGA

**Download.** From https://huggingface.co/datasets/MedOtter/BraTS-TCGA, inside each `dataset/{gbm|lgg}/TCGA-XX-XXXX/` folder take only:
- `*_flair.nii.gz`
- `*_GlistrBoost_ManuallyCorrected.nii.gz` (159 patients), or `*_GlistrBoost.nii.gz` for the 8 patients without a manual mask
- `train.jsonl` (117,579 B), which holds cohort and mask tier

Size: one patient (TCGA-CS-4942) has a 2,000,843 B FLAIR file and 19 KB masks, so 167 patients come to about 350 MB (my estimate). The whole repo is 1.39 GB. The `dataset/lgg` listing shows 65 patient folders.

**Licence.** README: "CC BY 3.0". TCIA's BraTS-TCGA-LGG and BraTS-TCGA-GBM analysis-result pages put the processed, skull-stripped images and segmentations under CC BY 3.0.
- Any use with attribution, so fine for the portfolio, including sample images.
- Cite Bakas et al. 2017 (doi 10.1038/sdata.2017.117), https://www.cancerimagingarchive.net/analysis-result/brats-tcga-lgg/ and https://www.cancerimagingarchive.net/analysis-result/brats-tcga-gbm/.

**Labels.** Mask values: 1 = necrotic/non-enhancing core, 2 = peritumoral edema, 4 = enhancing tumour. A slice is positive when any mask voxel on it is non-zero, and negative when the mask is empty. This is derived, not a column.
- Task wording: "glioma (GBM or lower-grade) abnormality visible on this axial FLAIR slice".
- It is not a general brain-tumour detector. Skull-stripped inputs mean ordinary uploads are out of distribution.

**Split.** Grouped by the TCGA patient folder, stratified GBM/LGG (102/65).

**Expected held-out set.** 30% of patients is about 50. Taking every third slice in a central band, that is about 1,500 held-out slices (my estimate). The CI must be a patient-cluster bootstrap.

**Cleaning.**
1. Keep slices with relative position 0.2 to 0.8 so the slice position cannot give the class away. Check the class mix at each z level.
2. Drop slices with only a few tumour pixels (fewer than about 50) from training and evaluation, and say so.
3. Window FLAIR to 8-bit the same way for every slice. Take one slice in three to cut near-duplicates.
4. Hash-check for exact duplicates.

**Why not the alternatives.**
- **Fallback, only with your approval:** MedOtter/TCGA-LGG-Mask (`data` parquet, 293.8 MB, 110 patients, already 2D). Its licence is CC BY-NC-SA 4.0. Correction: TCIA's TCGA-LGG page lists the original images under the "NIH Controlled Data Access Policy", so this derivative sits on an upstream that is now controlled access. Do not combine it with BraTS-TCGA: the BraTS-TCGA README says "The same TCGA-LGG patients also appear in the 2D TCGA-LGG-Mask dataset."
- **Current source, rejected:** sartajbhuvaji. It has no IDs, widths from 174 to 1,375 px, and unknown provenance. The "glioma mislabelled" remark is the IEEE DataPort uploader's own judgement ("I think…").
- **Also rejected:**
  - gymprathap: 15,716 rows = 4 × 3,929, with images and masks mixed.
  - BraTS 2024 mirrors: Synapse research-only terms; the "post-treatment" claim was unsupported.
  - Nickparvar: no-tumour images come from a different source, Br35H.
  - figshare 1512427: no normal class.

## 3. bone-fracture: rebuild with GRAZPEDWRI-DX (figshare 14825193)

**Download.** Start with three files:
- `dataset.csv` (https://ndownloader.figshare.com/files/35026432, 1,850,724 B)
- `folder_structure.zip` (files/34268819, 26,304,897 B). That it holds the yolov5, pascalvoc and supervisely label folders is my inference; verify.
- `images_part1.zip` (files/34268828, 4,046,496,654 B)

Total: 4,075 MB. Parts 2 to 4 (files/34268849, 34268864, 34268891) add 12,181 MB, for 16,256 MB in all. The paper says 15.2 GB; figshare's byte counts sum to 16.2 GB. How images are spread over the four zips is not stated. A subset still keeps patients disjoint, because unseen images cannot leak.

**Licence.** figshare: "CC BY 4.0". Fine for the portfolio, including samples. Cite Nagy et al., Sci Data 2022.

**Labels.** No binary column is stated. The paper says only that 13,550 images (66.66%) contain at least one "fracture" object.
- Positive = at least one fracture object.
- Negative = no fracture object (6,777 by subtraction; not stated in the paper).
- Drop `diagnosis_uncertain` (537).
- Verify the counts from the CSV and label files.

**Split.** Grouped by the 4-digit patient number at the start of each file name, e.g. `4229_0020600143_02_WRI-L1_F010.png`. The authors' 15,327/4,000 split was random by image, so do not reuse it.

**Expected held-out set.** With part 1 only (about 5,000 images, my estimate), 20% of patients gives about 1,000 images before filtering. With all four zips, 15% of the 6,091 patients gives about 3,000.

**Cleaning.**
1. Drop the `cast` (5,776, 28.42%) and `metal` (708, 3.48%) images, or report a cast-free subset. Optionally keep only `initial_exam` images.
2. Convert 16-bit PNG to 8-bit with one fixed windowing and one resize for all images.
3. Report one image per study or study-level metrics.

**Scope.** "Paediatric wrist fracture", from one hospital in Graz, 2008 to 2018.

**Why not the alternatives.**
- **Fallback:** FracAtlas (figshare 22363012, 338 MB, CC BY 4.0). It has no patient IDs, so only an image-level split. Correction: the authors ship a fractured-only split (574/82/61), and the claim that both classes come from the same 3 hospitals is unsupported.
- **Current sources, withdrawn:**
  - Hemg: no licence. The augmented copies are an internal survey finding, not stated on the card.
  - JishnuSatwik: MURA "abnormal", not fracture; no licence.
  - A MURA-specific non-commercial licence and a MURA login requirement are both unsupported.

## 4. breast-cancer: rebuild with BUS-BRA (Zenodo 10.5281/zenodo.8231412)

**Download.** `BUSBRA.zip`, 133.9 MB, a direct download with no login.

**Licence.** Zenodo: "Creative Commons Attribution 4.0 International". Cite Gomez-Flores et al., Medical Physics 51:3110-3123 (2024), doi 10.1002/mp.16812. Fine for the portfolio.

**Labels.** Biopsy-proven benign (722 patients) or malignant (342 patients): malignant = 1, benign = 0. Ignore BI-RADS. There is no normal class, so the task is "benign vs malignant lesion". The CSV column names are not stated anywhere I read.

**Split.** Grouped by the patient or case key in the CSV; unverified.
- If the CSV has no patient key, stop and fall back. Do not split by image.
- Reuse the authors' 5- or 10-fold partitions only if they turn out to be patient-disjoint.

**Expected held-out set.** 20% of the 1,064 patients is about 213 patients and about 375 images, roughly 68 of them malignant patients.

**Cleaning.**
1. Drop the segmentation files. Correction: their format and naming are not stated, so inspect the archive first.
2. Check which of the four scanners each label comes from, and the image size by label.
3. Resize or crop everything to one size.
4. Group near-duplicate frames by perceptual hash, keeping each group on one side of the split.

**Fallbacks** (both mammography, a change of modality):
- dpetrini/cbis_ddsm_rev: 2,590 MB tar.bz2, patient ID P_xxxxx, licence tag MIT, TCIA CC BY 3.0. Correction: its EfficientNet-B3 AUC is 0.8212.
- MedOtter/TOMPEI-CMMD: 1,214 MB. Use cohort D1 only; the TCIA page says D2 is malignant-only. The CC BY 4.0 is stated only in the card text, with no YAML tag.

**Current source, rejected:** BUSI. It has masks, 155 copies (19%), 8 benign/malignant cross-labels and no patient IDs.
- Correction: the "281 annotated images" figure is unsupported. Table 2 lists text 126, overlay 16, measurement 127, doppler 11 and pictogram 15.
- The paper's Table 1 says benign 487 against 437 on the card. Count after download.

## 5. cataract: rebuild only if you accept that ODIR states no licence

**Download.** bumbledeep/odir `data/train-00000-of-00001.parquet` (397,265,540 B). The same file serves glaucoma plan A.

**Licence.**
- The Hugging Face tag "license: mit" is the uploader's.
- The Kaggle upstream says "License was not specified on source" (https://www.kaggle.com/api/v1/datasets/view/andrewmvd/ocular-disease-recognition-odir5k).
- The ODIR-2019 site states none.
- So the licence is unspecified. If you do not accept that, verdict = no acceptable dataset (stays No model / not served).

**Labels.** label_code 3 / "cataract" = positive; label_code 0 / "normal" = negative.
- Correction: the card has no code table; this mapping comes from the data rows.
- The labels are per eye. How they were derived from ODIR's per-patient labels is undocumented.

**Split.** Grouped by `patient_id`, so both eyes of a patient land on one side. The two eye blocks are rows 0 to 3,193 and 3,194 to 6,391.

**Expected held-out set.** 30% of patients gives about 88 cataract eyes and 862 normal eyes. The sensitivity CI is about ±6 to 10 points.

**Cleaning.**
1. Keep only cataract and normal.
2. Remove perceptual-hash duplicates before splitting.
3. Check byte size, brightness and border fraction by class, and run a metadata-only probe.
4. Corrections: all images are 512 wide according to the viewer statistics, but the card never mentions 512. The "7,000 eyes" figure appears on no page.

**Current source, rejected:** nks9. The claim that its negatives are all 512x512 comes only from our own survey, but it mixes sources (IDRiD, HRF, …) and has no IDs. CSDI (RainyNight/CSDI) has only 9 normal images and no IDs.

## 6. glaucoma: rebuild with HYGD

**Download.** HYGD v1.1.0 zip, 118.5 MB, from https://physionet.org/content/hillel-yaffe-glaucoma-dataset/ (wget or `aws s3 sync --no-sign-request`; no login).

**Licence.** "Open Data Commons Attribution License v1.0". Fine for the portfolio, including samples.

**Labels.** Labels.csv `Label`: "GON+" = 1, "GON-" = 0. These come from "a full ophthalmic examination, rather than being inferred solely from DFIs".

**Split.** Grouped by the Labels.csv `Patient` column (288 patients).

**Expected held-out set and plans.**
- **Plan A (if you accept the ODIR licence):** train on ODIR glaucoma vs normal, grouped by `patient_id`. Glaucoma = label_code 2 is inferred from the histogram; verify. Use all 747 HYGD images as an external test: specificity about ±6 on 199 negatives, sensitivity about ±3 on 548 positives.
- **Plan B (default otherwise):** HYGD only, holding out 30% of patients: about 224 images (about 164 GON+ and 60 GON-).

**Cleaning.**
1. Cross-tabulate resolution (2576x1934 or 1960x1934) and Quality Score against Label.
2. If resolution predicts the label, crop and resize every image the same way, and report a metadata-only baseline.
3. Run a perceptual-hash check across sources.

**Rejected.**
- AIROGS and AIROGS Lite: CC BY-NC-ND and no subject IDs. Correction: the AIROGS Lite test images are public (Zenodo 7178671) but without labels.
- JustRAIGS: conflicting licence statements; its 3,270/98,153 counts are unsupported.
- SMDG: the source predicts the class.
- PAPILA: only 87 glaucoma eyes.
- nks9.

## 7. diabetic-retinopathy: rebuild with DeepDRiD

**Download.** Archive of github.com/deepdrdoc/DeepDRiD master, about 1,373 MB (1,340,592 KB, including ultra-widefield images, which can be deleted). There is no `.gitattributes`, so the images are not in Git LFS. Needed:
- `regular_fundus_images/regular-fundus-training/` (Images/, regular-fundus-training.csv, regular-fundus-source-training.csv)
- `regular-fundus-validation/regular-fundus-validation.csv`
- `Online-Challenge1&2-Evaluation/Challenge1_labels.xlsx` and `Challenge2_labels.xlsx`. These are xlsx, not CSV (correction).

**Licence.** GitHub: "Creative Commons Attribution Share Alike 4.0 International". Fine for the portfolio. Share-alike applies only to redistributed adaptations of the data.

**Labels.** ICDR grade 0 = negative; grades 1 to 4 = positive (any DR). Grades 2 to 4 can be used for a "referable" variant. Column names are only in Readme.docx, and the grade distribution is unverified.

**Split.** One folder per patient. Train on the official Set-A (300 patients, 1,200 images). Hold out Set-B and Set-C (200 patients, 800 images). Correction: the paper gives the counts per set, but the sentence "The split was conducted by patient" is not in it. Assert in code that no patient appears in two sets.

**Expected held-out set.** 800 images from 200 patients, with a patient bootstrap CI.

**Cleaning.**
1. Drop ungradable or low-quality images, using the released quality labels, equally in both classes.
2. Cross-tabulate the three source studies against grade.

**Optional external test:** ctmedtech/DDR-dataset, `DR_grading/test` plus `test.txt` only; size not measured, the whole of DR_grading is 14,185 MB.
- Licence: CC BY-NC-SA 4.0 (the official licence; the mirror's CC BY 4.0 tag is wrong).
- Corrections: the mirror card misdescribes the dataset. There are 12,582 gradable images (6,320/2,503/3,759). The per-grade counts and the 9,598 patients / 147 hospitals / 42 cameras figures are unsupported.

**Current source, rejected:** Rami: unknown origin, no IDs. Also rejected:
- EyePACS mirrors: restricted terms. bumbledeep's comes from the Kaggle tanlikesmath resize. Only bumbledeep and Lelihu carry MIT tags.
- Messidor-2: the ADCIS page prohibits redistribution, and the official set has no DR ground truth.

## 8. lung-cancer: rebuild with LungHist700 (borderline)

**Download.** marlygotti/lunghist700, whole repo snapshot (7 class folders plus metadata.csv), 691 MB. The figshare original is a .rar file, which the downloader cannot read.

**Licence.** Upstream: "Creative Commons Attribution 4.0 International License" (https://api.figshare.com/v2/articles/25459174).
- The mirror's apache-2.0 tag is the mirror's own claim. The University of Barcelona record's CC BY 3.0 ES covers only the article.
- Cite Diosdado et al., Sci Data 2024, doi 10.1038/s41597-024-03944-3. Fine for the portfolio.

**Labels.** From the paper's Table 1:
- `nor` = 0, from areas "where the tumor has not spread".
- `aca_bd/md/pd` and `scc_bd/md/pd` = 1 (bd/md/pd = well, moderately and poorly differentiated). 151 normal against 540 carcinoma (274 at 20x, 266 at 40x; corrected).
- Task wording: "carcinoma vs non-tumour lung tissue on H&E". Everything comes from one hospital, Hospital Clínico de Valladolid (correction), with one microscope.

**Split.** Grouped by `patient_id`.
- Join on class, magnification and image_id together. metadata.csv has exactly 691 rows, and image_id alone is not unique (corrected).
- Correction: normal tissue comes from only 13 patients (6, 7, 11, 12, 14, 17, 21, 31, 41 to 45). Only 8 of them also have carcinoma images, and 32 patients have only carcinoma.

**Expected held-out set.** About 200 images from about 13 patients. Choose the held-out patients deliberately so they include about 4 normal-tissue patients with about 45 normal images, and fix the choice.
- The specificity CI then rests on about 4 patients. The held-out normal count could range from about 15 to 80, depending on which patients are drawn.
- Patient-grouped 5-fold cross-validation would cover all 691 images, but it needs a change to the serving gate.

**Cleaning.**
1. Check that every image joins to a metadata row.
2. Check the 20x/40x mix on each side; 183 image pairs appear at both magnifications.
3. Run a perceptual-hash check and a metadata-only probe. The file-size ranges come from partial listings only.
4. Use a patient-cluster bootstrap CI.

**Why not the alternatives.**
- **Current source, rejected:** LC25000 (Alwaly). It has 250 originals per class turned into 5,000 by rotation, so no honest split is possible.
- **LIDC patches:** only if the task is renamed "radiologist-suspected nodule". Corrections: 40,187 rows; 6 labels including Unknown (0 rows).
- **IQ-OTH/NCCD:** no case IDs.

## 9. pneumonia: rebuild with RSNA 2018

**Download.** From s3.amazonaws.com/east1.public.rsna.org/AI/2018/ (links on https://www.rsna.org/rsnai/ai-image-challenge/rsna-pneumonia-detection-challenge-2018):
- `pneumonia-challenge-dataset-adjudicated-kaggle_2018.zip`. Size not shown; plan for about 3,900 MB. The original zip is 3.3 GB and Kaggle re-uploads are 3,930 to 3,960 MB.
- `pneumonia-challenge-annotations-adjudicated-kaggle_2018.json`
- `pneumonia-challenge-dataset-mappings_2018.json`

Plus `data/Data_Entry_2017_v2020.csv` (9,003,499 B) from alkzar90/NIH-Chest-X-ray-dataset, for the NIH Patient ID (column names not read). Total about 3,910 MB.

**Licence.** RSNA page: "You may access and use the imaging datasets and annotations for the purposes of academic research and education, and other commercial or non-commercial purposes as long as you meet the following attribution requirements". The description PDF lists "Non-commercial purpose". NIH images are "unrestricted" with attribution. Fine for the portfolio with attribution to RSNA and NIH.

**Labels.** From arXiv 2005.13899 Table 1:
- "Lung Opacity" (Target 1) = positive.
- "Normal" ("data of healthy patients without any pathologies found") = negative.
- Drop "No Lung Opacity / Not Normal".
- Task wording: "opacity suggestive of pneumonia", not confirmed pneumonia.
- Corrections: training images were read by a single expert, not by 18 radiologists. The training-image counts 26,684 and about 6,012 Lung Opacity are unverified; count them. If the adjudicated JSON has only boxes and no Normal/Not-Normal class, stop and decide.

**Split.** RSNA patientId identifies an image. 30,000 images come from 12,274 patients. Map each image through the mapping JSON to the NIH image, then to the NIH Patient ID, and split by that patient.

**Expected held-out set.** 20% of patients, about 3,000 images.

**Cleaning.**
1. Count unique images, not box rows.
2. Report results separately for AP and PA views (54% PA overall).
3. Measure pixel size, bit depth and format per class. The 1024x1024 size is unsupported for the RSNA copy, and the images may be DICOM.
4. Resize every image the same way.

**Rejected.**
- Kermany: patient overlap between its official train and test sets. Corrections: train is 5,216 rows; the Mendeley naming sentence is about OCT images; the file-name patterns are unsupported.
- fahmiaziz (current): 4 classes, YAML count 6,461 against 4,615 rows. Rejected.
- The NIH parquet holds JPEG q95, not PNG.

## 10. tuberculosis: rebuild with TBX11K

**Download.** `TBX11K.zip` from Google Drive (file id 1r-oNYTPiPCOUzSjChjCIYTdkjBTugqxR) or Baidu.
- Size not shown anywhere; my rough guess is 1,000 to 3,000 MB, so plan for 3,000.
- Whether Drive needs a sign-in was not established. Expect a manual download.

**Optional external test:** NLM Shenzhen, `CXR_png/` only (662 PNGs), from data.lhncbc.nlm.nih.gov. Total not stated; at most 3,770 MB, the size of the full zip.

**Licence.**
- TBX11K: "This dataset belongs to the Media Computing Lab at Nankai University and is licensed under a Creative Commons Attribution 4.0 License." (https://mmcheng.net/tb/). The GitHub CC BY-NC-SA licence covers the code. Fine for the portfolio.
- Shenzhen: "We ask that requesters do not share the datasets outside of their research groups and organization" (https://qims.amegroups.org/article/view/5132/html). Use it for metrics only; never show or commit its images.

**Labels.** Use the train and val folders only; test labels are hidden.
- Positive = active, latent, or active-and-latent TB (800).
- Negative = healthy (3,800). Report "sick but non-TB" (3,800) as a separate negative set.
- Drop "uncertain".
- Shenzhen: file suffix `_1` = TB (336), `_0` = normal (326).

**Split.** The paper says "Each CXR image corresponds to a unique individual", so a stratified image split is a patient split. Add a hash-dedupe pass.

**Expected held-out set.** 20% of the 4,600 labelled TB and healthy images: about 920, 160 of them TB. Plus all 662 Shenzhen images as external.

**Cleaning.**
1. Check file size and histograms per class, and run a metadata-only probe. Correction: that TBX11K is "multi-source" is unsupported.
2. Shenzhen: read only `CXR_png/`. Correction: `Annotations/masks` holds PNG lesion masks with CHNCXR_* names. One image per patient is an assumption, not a stated fact.

## 11. covid-19: no acceptable dataset (stays No model / not served) until confirmed

**If the licence is confirmed:** COVIDGR-1.0 from github.com/ari-dasci/OD-covidgr/releases/download/1.0/: `COVIDGR_1.0.zip` (995,465,872 B), `CrossValidations.zip` (396,345 B) and `severity.csv` (17,576 B). About 996 MB.

**Licence.** The GitHub repo licence is null. The DASCI footer, "Contenidos bajo Licencia Creative Commons Attribution 4.0", covers site content. It is unclear for the data; ask the authors.

**Labels.**
- Positive: "A CXR image is annotated as COVID-19 positive if both RT-PCR test and expert radiologist confirm that decision within less than 24 hours" (426 images).
- Negative (426 images): not defined in the paper, README or release notes.

**Split.** No patient key is stated. Inspect the file names; if there is none, use perceptual-hash clusters.

**Expected held-out set.** 25% is about 213 images (about ±6), or out-of-fold predictions over all 852.

**Cleaning.** Correction: the released images are lung-cropped with U-Net (2.5% margin), so image size depends on the crop. Normalise every image to one size and format. The DASCI page also says "hospitales de Granada", plural.

**Rejected.**
- hawking32: mixes sources and, per hyper.ai, includes CT images.
- ieee8023: 17 normals.
- BIMCV: Google Form and data-use agreement; 389 GB. Corrected wording: "otros fines comerciales o no comerciales"; 2,428 studies.
- RICORD-1C: COVID-positive patients only; CC BY-NC 4.0 per TCIA.

## 12. skin-cancer: rebuild with HAM10000, retiring Hemg

**Download.** From Harvard Dataverse doi:10.7910/DVN/DBW86T:
- `HAM10000_images_part_1.zip` (1,366,522,108 B)
- `HAM10000_images_part_2.zip` (1,403,566,547 B)
- `HAM10000_metadata.tab` (830,428 B)

Total 2,771 MB; none of the files is restricted. Skip the segmentations zip, and skip the ISIC2018 test set because its lesion overlap with training is unknown. The Dataverse copy is preferred to marmal88 because marmal88 has 3,339 unexplained extra rows; whether they repeat image_ids is unconfirmed.

**Licence.** "Creative Commons Attribution-NonCommercial 4.0 International Public License". Fine for a non-commercial portfolio. Cite Tschandl et al., Sci Data 2018.

**Labels.** Card wording includes "Actinic keratoses and intraepithelial carcinoma / Bowen's disease (akiec) … melanoma (mel), melanocytic nevi (nv)…".
- Positive = mel + bcc (1,113 + 514 = 1,627).
- Negative = nv + bkl + df + vasc (8,061).
- Drop akiec (327), or keep it only if the app says "malignant or pre-malignant".

**Split.** Grouped by `lesion_id`. There is no patient ID, so the split is lesion-disjoint, not patient-disjoint; state that in the app.

**Expected held-out set.** 20% of lesions: about 1,940 images, about 325 malignant.

**Cleaning.**
1. Join images to the metadata by image_id and expect exactly 10,015 images.
2. Run a perceptual-hash check.
3. Report the histopathology-confirmed share per class (dx_type) and the histo-only accuracy.
4. Run a metadata-only probe. Width 600 is confirmed; height 450 was seen only in samples, and JPEG is not stated.

**Current source, retire:** Hemg: 69.9 MB, Benign 6,289 / Malignant 5,590, no IDs, unknown provenance; the match to its Kaggle upstream is weak. Also rejected:
- PAD-UFES-20: its splits are not shipped, though its README says they group by patient_id.
- ISIC_2020_small: tar.gz format, 128x128 stretched. That image size varies by institution is unsupported.

---

## Total download

| Group | Datasets | MB |
|---|---|---|
| Needed whatever you decide | BraTS-TCGA 350 + GRAZPEDWRI part 1 4,075 + BUS-BRA 134 + HYGD 119 + DeepDRiD 1,373 + LungHist700 691 + RSNA ~3,910 + TBX11K ~3,000 + HAM10000 2,771 | about 16,423 |
| Depends on your decisions | OASIS-1 ~15,800 + ODIR 397 + COVIDGR 996 | +17,193 |
| Planned total | | about 33,600 (33.6 GB) |
| Optional extras | GRAZPEDWRI parts 2 to 4 12,181; Shenzhen CXR_png ≤3,770; TCGA-LGG-Mask fallback 294; DDR test subset (not measured) | up to about 50,000 overall |

The RSNA adjudicated zip and TBX11K sizes are estimates, because neither page states them.

## Needs your decision

1. **OASIS-1 (alzheimers):** submit the OASIS access request and accept its agreement (non-commercial, no sharing), about 15.8 GB. Confirm that publishing a trained model and its metrics, with no images, is acceptable. Otherwise alzheimers stays not served.
2. **ODIR (cataract, and glaucoma plan A):** accept "licence unspecified at source" or not. If not, cataract stays not served and glaucoma uses HYGD only.
3. **COVIDGR (covid-19):** contact the authors about the data licence and how negatives were chosen, or keep covid-19 not served.
4. **lung-cancer:** accept a specificity that rests on about 4 normal-tissue patients, or allow patient-grouped cross-validation (a serving-gate change), or keep it not served.
5. **Non-commercial terms:** OASIS, HAM10000 (CC BY-NC), RSNA's PDF wording and the optional DDR (CC BY-NC-SA) keep the portfolio non-commercial.
6. **Data that must never be shown or committed:** OASIS and NLM Shenzhen, so no Validation Lab samples and nothing in public Git LFS. Every other chosen source allows samples with attribution.
7. **Narrower task wording to approve:**
   - paediatric wrist fracture
   - benign vs malignant breast lesion
   - glioma on a FLAIR slice
   - carcinoma vs non-tumour H&E
   - opacity suggestive of pneumonia
   - lesion-level (not patient-level) skin split
8. **Downloads outside Hugging Face:** figshare, Zenodo, Dataverse, PhysioNet, GitHub and RSNA S3 are direct with no login. TBX11K on Google Drive is likely a manual one-time download. Volume slicing (nibabel) and DICOM decoding are new code.
9. **Bone-fracture size:** one image zip (4.1 GB) or all four (16.3 GB).
10. **skin-cancer:** today's only served model (Hemg, n=320). Keep it served until the HAM10000 model passes the gate, or withdraw it now.
11. **Brain-tumor fallback:** only if you do not want slicing code. TCGA-LGG-Mask is a CC BY-NC-SA 4.0 derivative of TCGA-LGG images that TCIA now lists under the NIH Controlled Data Access Policy.

---

## sources
(Pages I read for this recommendation. All other facts cite the URLs in the research and verify results.)

- https://huggingface.co/api/datasets/MedOtter/BraTS-TCGA/tree/main | repo root layout, train.jsonl 117,579 B
- https://huggingface.co/datasets/MedOtter/BraTS-TCGA/raw/main/README.md | per-patient file names, "CC BY 3.0", overlap sentence
- https://huggingface.co/api/datasets/MedOtter/BraTS-TCGA/tree/main/dataset/lgg | 65 LGG patient folders
- https://huggingface.co/api/datasets/MedOtter/BraTS-TCGA/tree/main/data | metadata parquet 6,186,175 B
- https://huggingface.co/api/datasets/MedOtter/BraTS-TCGA/tree/main/dataset/lgg/TCGA-CS-4942 | per-file sizes (FLAIR 2,000,843 B, masks about 19 KB)
- https://huggingface.co/datasets/timm/nih-chest-xray-14/raw/main/README.md | image_id is the file stem; patient_id is a separate column
- https://github.com/yun-liu/Tuberculosis | TBX11K download links; no size or data licence
- https://drive.google.com/file/d/1r-oNYTPiPCOUzSjChjCIYTdkjBTugqxR/view | file name TBX11K.zip; size not shown
- WebSearch with the quoted phrase TBX11K.zip plus "size GB download" | nothing relevant
- https://pmc.ncbi.nlm.nih.gov/articles/PMC9122976/ | dataset.csv content, label folders; columns and zip grouping not stated
- https://api.figshare.com/v2/articles/14825193 | exact GRAZPEDWRI-DX file URLs and sizes
- https://www.rsna.org/rsnai/ai-image-challenge/rsna-pneumonia-detection-challenge-2018 | exact RSNA S3 file names, 3.3 GB original zip, terms quote
- https://huggingface.co/datasets/alkzar90/NIH-Chest-X-ray-dataset/tree/main | repo layout, 45.1 GB
- https://huggingface.co/api/datasets/alkzar90/NIH-Chest-X-ray-dataset/tree/main/data | Data_Entry_2017_v2020.csv 9,003,499 B
- https://dataverse.harvard.edu/api/datasets/:persistentId/?persistentId=doi:10.7910/DVN/DBW86T | HAM10000 file names, ids, sizes, segmentations zip, licence
- https://physionet.org/content/hillel-yaffe-glaucoma-dataset/ | HYGD zip 118.5 MB, access methods, ODC-By 1.0, resolutions

## commandsRun

- 2026-10-07T16:24:29 | PowerShell: `Get-Date; Get-Location; Get-ChildItem .tools/phase4-log; Get-ChildItem ../.tools/phase4-log` | clock and log location | logs are in the repo root `.tools/phase4-log`
- 2026-10-07T16:24:29 | Grep "label" in coordinator.md (wrong path, failed); Glob `**/phase-4b-dataset-research*.js` | find my label | script found
- 2026-10-07T16:24:29 | PowerShell: `Test-Path .tools/phase4-log; Test-Path ../.tools/phase4-log` | confirm the log folder | `../.tools/phase4-log`
- 2026-10-07T16:24:29 | Grep "label|combine|schema|sources|commandsRun" and Read lines 80 to 97 of `phase-4b-dataset-research-wf_dbc15709-ca4.js` | label and output contract | label "recommend", no schema
- 2026-10-07T16:26:58 | PowerShell: `git -C .. log -1 --format=%B 1ad4c59d; Get-Content ../.tools/phase4-log/coordinator.md -TotalCount 25` | which models are withdrawn or served | four withdrawn; only skin-cancer served (n=320)
- 2026-10-07T16:26:58 | PowerShell: `Set-Content -Path ../.tools/phase4-log/recommend.md -Encoding utf8` | create the log | created
- 2026-10-07T16:26:58 | ToolSearch `select:WebFetch,WebSearch` | load web tools | loaded
- 2026-10-07T16:27 to 16:33 | WebFetch of the 15 pages above, plus 1 WebSearch | exact files, sizes and licences | see sources
- 2026-10-07T16:33:10 | PowerShell: `Add-Content ../.tools/phase4-log/recommend.md` (first attempt failed on a quoting error; nothing written; re-run) | log the reads | appended
- 2026-10-07T16:34:56 | PowerShell: `Add-Content` closing lines, then a line count | close the log | 25 lines
- 2026-10-07T16:35 | Read and Edit of `../.tools/phase4-log/recommend.md` | fix the verdict count in the closing line (rebuild 11, not 9) | fixed

Log: `.tools/phase4-log/recommend.md`

## What happened (2026-10-07 to 2026-10-16)

What became of each recommendation above, in the same order. Each linked dataset card holds the measured counts, the split, the checks and the counted bar, and names the file behind every number; model results live in `docs/model-cards/<slug>.md`. The gate rules and the user's decisions are listed in `CHANGELOG.md` under Phase 4b and Phase 4c. How to continue a deferred model: `docs/phase-4/RESUME.md` section 5.

**1. alzheimers** ([dataset card](datasets/alzheimers.md)). Not started. OASIS-1 waits on the owner's access request, the OASIS mirrors stay forbidden, and nothing was downloaded. The Phase 4a model stays withdrawn, so the page shows no number.

**2. brain-tumor** ([dataset card](datasets/brain-tumor.md)). Built as planned from the 167 BraTS-TCGA patients: 4,990 FLAIR slices, split by patient (hold-out 1,489 slices from 50 patients). On these template-registered scans the planned pHash merge joined every patient into one cluster, so it was turned off and a whole-volume comparison took its place. Served since 2026-10-13: hold-out AUROC 0.9837 against the FLAIR-bright pixel bar of 0.9384.

**3. bone-fracture** ([dataset card](datasets/bone-fracture.md)). Built from `images_part1.zip` only (1,499 of the 6,091 patients), read member by member: 3,372 of 5,031 images from 1,360 patients were kept after dropping casts (1,430 images; 95.9% of cast images show a fracture), uncertain diagnoses, metal implants and 9 other views of the same wrists. Split by patient (hold-out 678 images). Served since 2026-10-15, after the model review's fixes (16-bit uploads windowed in the sidecar, the text of a negative answer, the card's run time): hold-out AUROC 0.9737 against the sharpness bar of 0.6161.

**4. breast-cancer** ([dataset card](datasets/breast-cancer.md)). Built from BUS-BRA: 1,875 images from 1,064 cases, with the 1,875 masks dropped. Three lesions were filed under two case numbers each, re-cropped with calipers so that the pHash could not see them; a new same-frame check found them and the case pairs were merged. Split by case (hold-out 373 images from 213 cases). Served since 2026-10-08: hold-out AUROC 0.8846 against the sharpness bar of 0.6629.

**5. cataract** ([dataset card](datasets/cataract.md)). Built from ODIR under the accepted "licence unspecified at source": 281 cataract and 2,864 normal eyes, with copies and eyes filed under two patient IDs linked into one group or dropped. One unfitted sharpness number separates the classes almost as well as a model, so the user set the wording "blurry photos can also score high" and required the model to beat sharpness. It did not: the lower bound of its hold-out AUROC is 0.958 against the bar of 0.9765. Not served.

**6. glaucoma** ([dataset card](datasets/glaucoma.md)). Plan B, HYGD only: 737 images from 286 patients. The photographer's framing predicted the label, so every image of both classes was cropped to the optic disc (the user's decision of 2026-10-08); 17 of the 737 crops miss the disc. Run 1 reached hold-out AUROC 0.8571 with a lower bound of 0.7842 against its bar of 0.827. A second disc locator kept the same 17 misses, and on 2026-10-14 the user chose no second run. Not served. Plan A (ODIR glaucoma as training data) was not prepared.

**7. diabetic-retinopathy** ([dataset card](datasets/diabetic-retinopathy.md)). Built from DeepDRiD's official sets. The released quality labels dropped 1,062 of the 2,000 images, so the official hold-out (Set-B and Set-C) holds 362 images from 131 patients, below the fixed minimum of 640 images and 160 patients. The model was trained but never evaluated, and on 2026-10-15 the user kept it not served. The optional DDR external test set was not adopted.

**8. lung-cancer** ([dataset card](datasets/lung-cancer.md)). Built from LungHist700: 691 images from 45 patients. Four fields of view were filed under two patients each and those pairs were merged; the user also merged p14 and p16. The hold-out holds 155 images from 13 patients, 4 of them with normal tissue, which the user accepted once against the minimum of 160. Served since 2026-10-13 with hold-out AUROC 0.9236. A colour baseline added on 2026-10-14 ties the model's lower bound (0.8663 against 0.8644); the user kept the model served on 2026-10-15 and the tie is stated on its card.

**9. pneumonia** ([dataset card](datasets/pneumonia.md)). Built from the RSNA 2018 adjudicated files, with patient IDs from the NIH table: 16,896 images from 9,188 patients, split by patient (hold-out 3,419 images). Pixels outside the lungs predict the class, so the bar is the border-and-histogram probe at 0.8644. Run 1 was stopped by the memory guard during epoch 4; its checkpoint after epoch 3 is kept, and the run is deferred by the user's wrap decision of 2026-10-15.

**10. tuberculosis** ([dataset card](datasets/tuberculosis.md)). Built from TBX11K: 800 TB and 3,800 healthy X-rays, plus 3,800 sick non-TB X-rays kept as an external set; NLM Shenzhen was not downloaded. Sharpness alone reaches hold-out AUROC 0.9202, which is the bar. The data is ready and training has not started, deferred by the wrap decision.

**11. covid-19** ([dataset card](datasets/covid-19.md)). Nothing was downloaded. The COVIDGR-1.0 data licence is unclear and its negative cases are undefined, so covid-19 stays without a model by decision.

**12. skin-cancer** ([dataset card](datasets/skin-cancer.md)). HAM10000 built as planned: 9,688 images from 7,242 lesions, split by lesion (hold-out 1,897 images). The review found that colour, which the grey-only baselines ignored, carries the acquisition source; a colour set was added and the bar is 0.7342. The replacement's run stopped after epoch 5 of 12 and is deferred; the Phase 4a model on the old data stays served until a replacement passes.

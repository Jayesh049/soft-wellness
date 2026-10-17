# Dataset card: alzheimers (no data: OASIS-1 planned, waiting for access)

Config: `ml/datasets/alzheimers.json` (status `waiting-for-access`). Plan: `docs/phase-4/dataset-plan.md` section 1. There is no data root: `C:\SoftWellnessData\imaging\alzheimers\` does not exist (checked 2026-10-16), so nothing below was measured. This card records what was planned and why it stopped.

## Status

Stopped, no model: blocked on the user's OASIS access request; nothing has been downloaded (`ml/datasets/alzheimers.json` decision of 2026-10-07; `docs/phase-4/RESUME.md` section 7).

## Source

Planned, not fetched:

- Dataset: OASIS-1 cross-sectional (Open Access Series of Imaging Studies): the 12 disc archives and `oasis_cross-sectional.csv`, about 15.8 GB compressed. All 12 discs are needed, because the usable subjects are spread across them.
- Version: none pinned. The OASIS-1 page links to download.nrg.wustl.edu; whether those links are gated is not stated, and the project uses them only after the user's access request (`ml/datasets/alzheimers.json` filesNote; plan section 1).
- URL: https://sites.wustl.edu/oasisbrains/home/oasis-1/
- Licence: the OASIS data use agreement, https://sites.wustl.edu/oasisbrains/home/access: non-commercial, academic research purposes only, and no sharing of the data, in whole or in part, with any third party without written permission from OASIS.
- Citation: Marcus DS, Wang TH, Parker J, Csernansky JG, Morris JC, Buckner RL. Open Access Series of Imaging Studies (OASIS): cross-sectional MRI data in young, middle aged, nondemented, and demented older adults. J Cogn Neurosci 2007;19(9):1498-1507. doi 10.1162/jocn.2007.19.9.1498. The app must also show the OASIS acknowledgement. The citation is not yet verified against the data (`citationVerified` false).
- Task wording (`ml/datasets/task-wording.json`): "Dementia, aged 60 or over (brain MRI slice)".

## What was kept and dropped

Nothing was kept or dropped: no file was downloaded. What was planned (`ml/datasets/alzheimers.json` labels, cleaning; plan section 1):

- Labels from the CDR column: positive CDR 0.5, 1 or 2 (very mild, mild or moderate dementia, all diagnosed as probable Alzheimer's disease), about 100 subjects; negative CDR 0 (nondemented), about 98 subjects. These are plan estimates from the OASIS fact sheet, not counted from data (`verifiedFromData` false).
- Drop rows with no CDR, and drop every subject under 60 (an age shortcut otherwise).
- Drop the 20 MR2 reliability rescans and keep one session per OAS1 ID (the official pages disagree on the session total, 434 against 436).
- Slice the T88_111 masked, gain-field-corrected volume (176 x 208 x 176, 16-bit Analyze) over the same fixed axial band for every subject, with one intensity window per volume, and save every slice the same way (greyscale PNG, longest side 384 px).
- Report subject-level metrics (mean slice probability per subject) and slice-level metrics with a subject-cluster bootstrap interval.

Why it stopped (`ml/datasets/alzheimers.json` decision, doNotUse; plan section 1):

- OASIS data come only through the user's own access request, which has not been submitted yet. The user accepted OASIS as the source on 2026-10-07 (`.tools/phase4-log/coordinator.md`); submitting the request is on the user's to-do list (`docs/phase-4/RESUME.md` section 7).
- The OASIS mirrors on Hugging Face (minhy112/trifuse-ad-oasis1, pzarzycki/mri-oasis-1-ixi-pre) must not be used: the agreement forbids sharing the data with third parties, and neither mirror claims OASIS's permission.
- The previous source, Falah/Alzheimer_MRI, has no subject IDs, and a paper describing the same Kaggle set (arXiv 2410.02714) says it covers people aged 18 to 96, so an age shortcut is stated in the source. Its model was withdrawn on 2026-10-07 because label 0 in that source means Mild Demented but was used as the healthy class (`data/imaging-test/metrics-summary.json` alzheimers withdrawn). kanaadlimaye/Alzheimers-Classification-Dataset was rejected too: gated, augmented, and tagged CC BY 4.0 against the OASIS terms.

## Split

None: there is no data, so no split exists. Planned (`ml/datasets/alzheimers.json` group, split, expected): grouped by the OAS1_xxxx subject ID, 30% of subjects held out, seed 20261007, near-duplicate distance 6 bits (the default). The plan expects about 198 subjects, about 60 of them held out, about 1,200 slices at 20 per subject, with a subject-level 95% interval of about plus or minus 12 points. The fixed gate minimum for this slug is 960 hold-out images and 48 groups (`ml/datasets/training-settings.json` gate).

## Checks

None run: there are no images. A duplicate check, a metadata shortcut check and `compute_baselines.py` would run after the split, as for every other slug.

## Counted bar

None: no `checks/baselines.json` exists, because there is no data.

## Known limits

- Never shown and never committed: no OASIS image or derived slice may appear in the app, in Validation Lab samples, or in Git LFS in a public repository. Before publishing any model trained on OASIS, the user must confirm that model weights are not "the OASIS data" (`ml/datasets/alzheimers.json` neverShowNote).
- Non-commercial terms keep the portfolio non-commercial.
- The plan notes that 70 of the 100 positive subjects are CDR 0.5 (very mild dementia) and expects a modest result for that reason.
- The hold-out would be small: about 60 subjects, so its interval would be wide.
- The fetch must stream one disc at a time, because the drive has only a few GB free (`ml/datasets/alzheimers.json` filesNote).

## Files

No data-root files exist. The planning record is in the repository: `ml/datasets/alzheimers.json`, `ml/datasets/task-wording.json`, `ml/datasets/training-settings.json` (gate minimum), `docs/phase-4/dataset-plan.md` section 1, and the skeptic re-check of the OASIS pages `.tools/phase4-log/verify-alzheimers-brain-tumor.md`.

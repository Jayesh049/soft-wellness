# Dataset card: covid-19 (no data: no acceptable dataset)

Config: `ml/datasets/covid-19.json` (status `no-acceptable-dataset`). Plan: `docs/phase-4/dataset-plan.md` section 11. There is no data root: `C:\SoftWellnessData\imaging\covid-19\` does not exist (checked 2026-10-16), so nothing below was measured. This card records what was planned and why it stopped.

## Status

Stopped, no model, by decision: no acceptable dataset, and nothing is downloaded until the candidate's data licence and its negative-case definition are confirmed by the authors (`ml/datasets/covid-19.json` decision of 2026-10-07; `docs/phase-4/RESUME.md` section 3).

## Source

No source was adopted (`ml/datasets/covid-19.json` sources is empty). The candidate if its licence is confirmed (`candidateIfLicenceConfirmed`):

- Dataset: COVIDGR-1.0, chest X-rays from hospitals in Granada.
- Version: release 1.0. Files `COVIDGR_1.0.zip` (995,465,872 bytes), `CrossValidations.zip` (396,345 bytes) and `severity.csv` (17,576 bytes), sizes read from the GitHub API on 2026-10-07 (`.tools/phase4-log/verify-pneumonia-tuberculosis-covid-19.md`). Download forbidden until the licence is confirmed.
- URL: https://github.com/ari-dasci/OD-covidgr
- Licence: unclear. The GitHub repository licence is null; the DASCI site footer's CC BY 4.0 covers the site content, not clearly the data.
- Citation: none recorded, because no source was adopted.
- Task as planned: "COVID-19 (RT-PCR and radiologist confirmed within 24 hours) vs negative on a chest X-ray". There is no approved app wording for this slug (`ml/datasets/task-wording.json` has no covid-19 entry).

## What was kept and dropped

Nothing was kept or dropped: no file was downloaded. What was planned (`ml/datasets/covid-19.json` candidateIfLicenceConfirmed; plan section 11):

- Positive: a chest X-ray is COVID-19 positive when both an RT-PCR test and an expert radiologist confirm it within 24 hours (426 images, as stated by the source).
- Negative: 426 images, but how they were chosen is not defined in the paper, the README or the release notes.
- Cleaning: the released images are already lung-cropped with a U-Net (2.5% margin), so their size depends on the crop; every image would be normalised to one size and format (greyscale PNG, longest side 384 px).

Why it stopped:

- The candidate's data licence is unclear, and its negative class is undefined, so the decision of 2026-10-07 recorded in the config keeps covid-19 without a model rather than train on it; asking the authors was the alternative the plan put to the user (plan, Needs your decision, item 3).
- The other sources were rejected in the plan: hawking32 (the old source) mixes sources and, per hyper.ai, includes CT images; ieee8023 has 17 normal images; BIMCV needs a form and a data-use agreement and is 389 GB; RICORD-1C has COVID-positive patients only and is CC BY-NC 4.0 per TCIA.
- No model was ever built for this slug: the summary lists it as no-model, "No transfer-learned model artifact exists" (`data/imaging-test/metrics-summary.json` covid-19).

## Split

None: there is no data, so no split exists. Planned (`ml/datasets/covid-19.json` split; plan section 11): 25% held out, seed 20261007, near-duplicate distance 6 bits (the default). The source states no patient key, so the plan was to inspect the file names and, failing that, group by perceptual-hash clusters. The plan expected about 213 hold-out images (an interval of about plus or minus 6), or out-of-fold predictions over all 852. `ml/datasets/training-settings.json` sets no gate minimum for this slug.

## Checks

None run: there are no images.

## Counted bar

None: no `checks/baselines.json` exists, because there is no data.

## Known limits

- The negative class is undefined, so it is unknown whether the 426 negatives are healthy chests, other disease, or images from other sources; a model's result could not be read as COVID-19 against any stated alternative.
- No patient key is stated, so a patient-grouped split cannot be guaranteed; perceptual-hash clusters would be a weaker substitute.
- The release notes state one type of equipment and PA views only (`.tools/phase4-log/verify-pneumonia-tuberculosis-covid-19.md`), so other views and devices would be out of distribution.

## Files

No data-root files exist. The planning record is in the repository: `ml/datasets/covid-19.json`, `ml/datasets/task-wording.json`, `docs/phase-4/dataset-plan.md` section 11, and the skeptic re-check of the COVIDGR pages `.tools/phase4-log/verify-pneumonia-tuberculosis-covid-19.md`.

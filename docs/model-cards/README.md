# Model cards (Phase 4c)

One card per imaging model trained on a rebuilt dataset. A card is written by ml/scripts/write_model_card.py from the evaluation, checks and settings files; every number in it names its file. This index shows no number: a model that is not served has its numbers only in its own card's Audit section, under a plain NOT SERVED notice (and none at all when its hold-out was never evaluated).

| Slug | Task | Status | Card |
|---|---|---|---|
| alzheimers | Dementia, aged 60 or over (brain MRI slice) | no rebuilt model trained yet | none |
| bone-fracture | Children's wrist fracture (X-ray) | served | [bone-fracture.md](bone-fracture.md) |
| brain-tumor | Glioma on a FLAIR MRI slice (brain MRI) | served | [brain-tumor.md](brain-tumor.md) |
| breast-cancer | Benign vs malignant breast lesion (ultrasound) | served | [breast-cancer.md](breast-cancer.md) |
| cataract | Hazy retina view consistent with cataract (fundus photo) | trained, NOT served: failed the gate (non-disease baselines) | [cataract.md](cataract.md) |
| covid-19 | covid-19 | no model in this phase | none |
| diabetic-retinopathy | Any diabetic retinopathy (fundus photo) | trained, NOT served: kept not served by the user's decision of 2026-10-15; hold-out not evaluated | [diabetic-retinopathy.md](diabetic-retinopathy.md) |
| glaucoma | Glaucomatous optic neuropathy (fundus photo) | trained, NOT served: failed the gate (non-disease baselines) | [glaucoma.md](glaucoma.md) |
| lung-cancer | Adenocarcinoma or squamous cell carcinoma vs normal lung tissue on H&E slides | served | [lung-cancer.md](lung-cancer.md) |
| pneumonia | Opacity suggesting pneumonia (chest X-ray) | no rebuilt model trained yet | none |
| skin-cancer | Malignant vs benign skin lesion (dermoscopy) | no rebuilt model trained yet; an older model from before Phase 4c is still served under the Phase 4a gate; the non-disease baseline rule of 2026-10-08 applies when its replacement arrives | none |
| tuberculosis | Tuberculosis (chest X-ray) | no rebuilt model trained yet | none |

## How a model gets here

Per slug, after Phase 4b has written its split.csv and checks under the data root (C:\SoftWellnessData):

```
python ml/scripts/training_settings.py --slug <slug>            # the fixed settings and the CPU time estimate
python ml/scripts/train_imaging_transfer.py --slug <slug> --layout split   # one run; writes ml/artifacts/imaging-staging/<slug>/
python ml/scripts/eval_imaging.py --staged --slug <slug>        # hold-out, into the staging folder only
python ml/scripts/check_staged_gate.py --slug <slug>            # every gate condition; exit 0 only when all pass
python ml/scripts/write_model_card.py --slug <slug>             # this card (NOT SERVED until promoted)
python ml/scripts/promote_staged_model.py <slug>                # refuses unless the gate passes; then serves it
```

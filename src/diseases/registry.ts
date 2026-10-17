import type { DiseaseConfig, DiseaseSummary } from "./types.js";
import {
  bandToRiskLevel,
  bool,
  buildGenericSolution,
  getTreatmentSteps,
  num
} from "./helpers.js";
import { clinicalRiskPredict } from "./riskBridge.js";
import { imagingMlPredict } from "./predictors/predictImaging.js";
import {
  imagingEvaluation,
  imagingTaskWording,
  ruleTestsEvaluation,
  taskSentence,
  type Evaluation,
  type TaskWording
} from "./evaluation.js";
import { UnsupportedMediaTypeError, ValidationError } from "./errors.js";

const IMAGE_MIMES = ["image/jpeg", "image/png", "image/webp"];

const PATIENT_ED_GENERIC = [
  "Discuss findings with your clinician before changing any treatment.",
  "Bring a list of current medications and recent labs/imaging to your next visit.",
  "Avoid self-diagnosis; this tool is for decision-support and education only."
];

export const diseases: DiseaseConfig[] = [
  // ---------- 1. Brain tumor (MRI) ----------
  {
    slug: "brain-tumor",
    name: "Brain tumor (MRI)",
    category: "imaging",
    modality: "imaging",
    description:
      "Detect likely tumor-vs-no-tumor patterns from a brain MRI image.",
    modelKind: "self-trained",
    modelNotes:
      "No evaluated model yet: the transfer-learning pipeline (npm run imaging:pipeline) has not been run for brain MRI. Predictions are unavailable until it is.",
    inputSpec: { kind: "image", acceptedMimeTypes: IMAGE_MIMES },
    predict: imagingMlPredict({
      slug: "brain-tumor",
      positiveLabel: "tumor_likely",
      negativeLabel: "no_tumor_detected",
      rationaleBase: "Brain tumor detection from MRI."
    }),
    treatments: [
      {
        forRiskLevel: "low",
        steps: [
          "No imaging features suggesting tumor; continue routine surveillance.",
          "Reassess if new neurological symptoms appear."
        ]
      },
      {
        forRiskLevel: "medium",
        steps: [
          "Refer for neurology evaluation.",
          "Consider repeat MRI with contrast within 4-6 weeks."
        ]
      },
      {
        forRiskLevel: "high",
        steps: [
          "Urgent neurology / neurosurgery referral.",
          "Order contrast-enhanced MRI; consider stereotactic biopsy planning."
        ]
      }
    ],
    buildSolution: (p) =>
      buildGenericSolution(p, [
        "Track and report new neurological symptoms (severe headaches, vision changes, weakness).",
        "Avoid driving if symptoms are unstable.",
        ...PATIENT_ED_GENERIC
      ])
  },

  // ---------- 2. Pneumonia (CXR) ----------
  {
    slug: "pneumonia",
    name: "Pneumonia (chest X-ray)",
    category: "imaging",
    modality: "imaging",
    description: "Identify likely pneumonia patterns from a chest X-ray image.",
    modelKind: "self-trained",
    modelNotes:
      "TorchScript ResNet18 transfer model on chest X-rays, evaluated on a held-out set. Image geometry alone separates the training classes (the two classes came from different archives), so the score is partly a source artifact; not served until retrained on a single-source dataset.",
    inputSpec: { kind: "image", acceptedMimeTypes: IMAGE_MIMES },
    predict: imagingMlPredict({
      slug: "pneumonia",
      positiveLabel: "pneumonia_likely",
      negativeLabel: "no_pneumonia_detected",
      rationaleBase: "Pneumonia screening from chest X-ray."
    }),
    treatments: [
      { forRiskLevel: "low", steps: ["No active infiltrates suggested. Routine care."] },
      {
        forRiskLevel: "medium",
        steps: [
          "Clinical correlation; consider sputum culture and CBC.",
          "Empiric oral antibiotics if clinically consistent with CAP."
        ]
      },
      {
        forRiskLevel: "high",
        steps: [
          "Urgent clinical review; assess oxygenation and severity score (CURB-65).",
          "Consider hospitalization if hypoxic or hemodynamically unstable."
        ]
      }
    ],
    buildSolution: (p) =>
      buildGenericSolution(p, [
        "Watch for fever, productive cough, shortness of breath; seek care if worsening.",
        "Stay hydrated and rest; complete any prescribed antibiotic course.",
        ...PATIENT_ED_GENERIC
      ])
  },

  // ---------- 3. Tuberculosis ----------
  {
    slug: "tuberculosis",
    name: "Tuberculosis (chest X-ray)",
    category: "imaging",
    modality: "imaging",
    description: "Screen chest X-ray for findings suggestive of tuberculosis.",
    modelKind: "self-trained",
    modelNotes:
      "TorchScript MobileNetV3 transfer model. On the held-out set, image metadata alone predicts the class as well as the model does, so it is not served until it is retrained on a single-source dataset.",
    inputSpec: { kind: "image", acceptedMimeTypes: IMAGE_MIMES },
    predict: imagingMlPredict({
      slug: "tuberculosis",
      positiveLabel: "tb_findings_likely",
      negativeLabel: "no_tb_findings",
      rationaleBase: "Tuberculosis screening from chest X-ray."
    }),
    treatments: [
      { forRiskLevel: "low", steps: ["No findings suggesting TB. Routine follow-up."] },
      {
        forRiskLevel: "medium",
        steps: [
          "Order sputum AFB smear and Xpert MTB/RIF.",
          "Implement airborne isolation precautions if symptoms present."
        ]
      },
      {
        forRiskLevel: "high",
        steps: [
          "Initiate isolation; refer to TB / infectious diseases service.",
          "Arrange contact tracing and public-health notification per local rules."
        ]
      }
    ],
    buildSolution: (p) =>
      buildGenericSolution(p, [
        "Watch for chronic cough (>2 weeks), weight loss, night sweats, hemoptysis.",
        "Cover mouth when coughing; seek care promptly if symptomatic.",
        ...PATIENT_ED_GENERIC
      ])
  },

  // ---------- 4. COVID-19 ----------
  {
    slug: "covid-19",
    name: "COVID-19 (chest X-ray)",
    category: "imaging",
    modality: "imaging",
    description: "Identify radiographic findings suggestive of COVID-19 pneumonia.",
    modelKind: "self-trained",
    modelNotes:
      "No evaluated model yet: the transfer-learning pipeline has not been run for COVID-19 chest X-rays. Predictions are unavailable until it is.",
    inputSpec: { kind: "image", acceptedMimeTypes: IMAGE_MIMES },
    predict: imagingMlPredict({
      slug: "covid-19",
      positiveLabel: "covid_findings",
      negativeLabel: "no_covid_findings",
      rationaleBase: "COVID-19 imaging finding detection."
    }),
    treatments: [
      { forRiskLevel: "low", steps: ["No suggestive findings; consider PCR if symptomatic."] },
      {
        forRiskLevel: "medium",
        steps: [
          "Confirmatory PCR/antigen testing.",
          "Symptomatic management; monitor SpO2 at home."
        ]
      },
      {
        forRiskLevel: "high",
        steps: [
          "Clinical evaluation for hypoxia and need for hospitalization.",
          "Consider antivirals per current guidelines for high-risk patients."
        ]
      }
    ],
    buildSolution: (p) =>
      buildGenericSolution(p, [
        "Isolate while symptomatic; wear a well-fitting mask around others.",
        "Seek urgent care if shortness of breath or persistent chest pain.",
        ...PATIENT_ED_GENERIC
      ])
  },

  // ---------- 5. Skin cancer (melanoma) ----------
  {
    slug: "skin-cancer",
    name: "Skin lesion (dermatology image)",
    category: "imaging",
    modality: "imaging",
    description: "Classify a dermatology image as benign vs likely malignant.",
    modelKind: "self-trained",
    modelNotes: "TorchScript ResNet18 transfer model on dermoscopy images, evaluated on a held-out set.",
    inputSpec: { kind: "image", acceptedMimeTypes: IMAGE_MIMES },
    predict: imagingMlPredict({
      slug: "skin-cancer",
      positiveLabel: "lesion_likely_malignant",
      negativeLabel: "lesion_likely_benign",
      rationaleBase: "Dermatology lesion classification."
    }),
    treatments: [
      { forRiskLevel: "low", steps: ["Likely benign; continue self-monitoring (ABCDE)."] },
      { forRiskLevel: "medium", steps: ["Schedule dermatology evaluation within 2-4 weeks."] },
      {
        forRiskLevel: "high",
        steps: [
          "Refer to dermatology urgently for dermoscopy and possible biopsy.",
          "Document size and photographs for tracking."
        ]
      }
    ],
    buildSolution: (p) =>
      buildGenericSolution(p, [
        "Check skin monthly using ABCDE rule (Asymmetry, Border, Color, Diameter, Evolving).",
        "Use sun protection (SPF 30+, reapply every 2 hours).",
        ...PATIENT_ED_GENERIC
      ])
  },

  // ---------- 6. Diabetic retinopathy ----------
  {
    slug: "diabetic-retinopathy",
    name: "Diabetic retinopathy (retina image)",
    category: "imaging",
    modality: "imaging",
    description: "Grade diabetic retinopathy severity from a retinal image.",
    modelKind: "self-trained",
    modelNotes: "No evaluated model yet: the transfer-learning pipeline has not been run for retinal fundus images. Predictions are unavailable until it is.",
    inputSpec: { kind: "image", acceptedMimeTypes: IMAGE_MIMES },
    predict: imagingMlPredict({
      slug: "diabetic-retinopathy",
      positiveLabel: "retinopathy_findings",
      negativeLabel: "no_retinopathy_findings",
      rationaleBase: "Diabetic retinopathy screening from retinal image."
    }),
    treatments: [
      {
        forRiskLevel: "low",
        steps: [
          "Maintain glycemic control; retina exam every 12 months.",
          "Reinforce smoking cessation and BP control."
        ]
      },
      {
        forRiskLevel: "medium",
        steps: [
          "Retinal specialist follow-up within 3-6 months.",
          "Reassess A1c, BP, lipids and tighten control."
        ]
      },
      {
        forRiskLevel: "high",
        steps: [
          "Urgent ophthalmology referral.",
          "Consider anti-VEGF therapy or photocoagulation per specialist decision."
        ]
      }
    ],
    buildSolution: (p) =>
      buildGenericSolution(p, [
        "Tight glycemic control reduces progression of retinopathy.",
        "Manage hypertension and lipids; avoid smoking.",
        ...PATIENT_ED_GENERIC
      ])
  },

  // ---------- 7. Glaucoma ----------
  {
    slug: "glaucoma",
    name: "Glaucoma (retina image)",
    category: "imaging",
    modality: "imaging",
    description: "Identify optic-disc patterns suggestive of glaucoma.",
    modelKind: "self-trained",
    modelNotes: "TorchScript ResNet18 transfer model. Image metadata alone separates the training classes, so the score is partly a source artifact; not served until retrained on a single-source dataset.",
    inputSpec: { kind: "image", acceptedMimeTypes: IMAGE_MIMES },
    predict: imagingMlPredict({
      slug: "glaucoma",
      positiveLabel: "glaucoma_suspected",
      negativeLabel: "no_glaucoma_findings",
      rationaleBase: "Glaucoma classification from fundus image."
    }),
    treatments: [
      { forRiskLevel: "low", steps: ["No glaucoma features; continue routine eye exams."] },
      { forRiskLevel: "medium", steps: ["Ophthalmology referral; consider OCT and IOP measurement."] },
      {
        forRiskLevel: "high",
        steps: [
          "Urgent ophthalmology evaluation.",
          "Initiate IOP-lowering therapy per specialist."
        ]
      }
    ],
    buildSolution: (p) =>
      buildGenericSolution(p, [
        "Annual eye exam after age 40; earlier with family history.",
        "Adhere to prescribed eye drops and follow-up schedule.",
        ...PATIENT_ED_GENERIC
      ])
  },

  // ---------- 8. Cataract ----------
  // Task wording decided by the user on 2026-10-08 (ml/datasets/cataract.json task,
  // ml/datasets/task-wording.json name); a promoted model's own wording replaces it.
  // The comment sits above the object: scripts/test-medical-hub.mjs reads slug, name and
  // category as adjacent fields.
  {
    slug: "cataract",
    name: "Hazy retina view consistent with cataract (fundus photo)",
    category: "imaging",
    modality: "imaging",
    description: "A hazy view of the retina consistent with cataract; blurry photos can also score high.",
    modelKind: "self-trained",
    modelNotes: "TorchScript MobileNetV3 transfer model. Image metadata alone separates the training classes, so the score is partly a source artifact; not served until retrained on a single-source dataset.",
    inputSpec: { kind: "image", acceptedMimeTypes: IMAGE_MIMES },
    predict: imagingMlPredict({
      slug: "cataract",
      positiveLabel: "cataract_likely",
      negativeLabel: "no_cataract_findings",
      rationaleBase: "Cataract detection from eye image."
    }),
    treatments: [
      { forRiskLevel: "low", steps: ["No cataract findings; routine review."] },
      { forRiskLevel: "medium", steps: ["Optometry/ophthalmology evaluation; assess visual impact."] },
      {
        forRiskLevel: "high",
        steps: [
          "Refer for surgical evaluation.",
          "Discuss IOL options and pre-op assessment."
        ]
      }
    ],
    buildSolution: (p) =>
      buildGenericSolution(p, [
        "Watch for blurry, faded vision and difficulty with night driving.",
        "Use UV-protective eyewear; manage diabetes if present.",
        ...PATIENT_ED_GENERIC
      ])
  },

  // ---------- 9. Breast cancer (ultrasound) ----------
  {
    slug: "breast-cancer",
    name: "Breast cancer (ultrasound)",
    category: "imaging",
    modality: "imaging",
    description: "Classify breast ultrasound images as benign vs likely malignant.",
    modelKind: "self-trained",
    modelNotes: "TorchScript ResNet18 transfer model on breast ultrasound images (not mammography).",
    inputSpec: { kind: "image", acceptedMimeTypes: IMAGE_MIMES },
    predict: imagingMlPredict({
      slug: "breast-cancer",
      positiveLabel: "mass_suspicious",
      negativeLabel: "benign_or_normal",
      rationaleBase: "Breast ultrasound lesion classification (benign or normal vs suspicious)."
    }),
    treatments: [
      { forRiskLevel: "low", steps: ["Continue routine screening per age-based guideline."] },
      { forRiskLevel: "medium", steps: ["Diagnostic mammography +/- ultrasound."] },
      {
        forRiskLevel: "high",
        steps: [
          "Urgent referral for tissue sampling (core biopsy).",
          "Multidisciplinary review (breast clinic) for staging if confirmed."
        ]
      }
    ],
    buildSolution: (p) =>
      buildGenericSolution(p, [
        "Adhere to screening schedule; report new lumps or skin changes.",
        "Discuss family history; consider genetic counseling if high risk.",
        ...PATIENT_ED_GENERIC
      ])
  },

  // ---------- 10. Lung cancer (histopathology) ----------
  {
    slug: "lung-cancer",
    name: "Lung cancer (histopathology)",
    category: "imaging",
    modality: "imaging",
    description:
      "Educational classifier for lung histopathology tiles (adenocarcinoma vs benign tissue). Not a chest-CT nodule reader.",
    modelKind: "self-trained",
    modelNotes:
      "TorchScript MobileNetV3 trained on LC25000 lung tiles. Not validated for clinical use.",
    inputSpec: { kind: "image", acceptedMimeTypes: IMAGE_MIMES },
    predict: imagingMlPredict({
      slug: "lung-cancer",
      positiveLabel: "lung_carcinoma",
      negativeLabel: "benign_lung_tissue",
      rationaleBase: "Lung histopathology tile classification (adenocarcinoma vs benign)."
    }),
    treatments: [
      { forRiskLevel: "low", steps: ["Educational signal only — this is not a pathology report."] },
      { forRiskLevel: "medium", steps: ["Have a pathologist review the original slide or report."] },
      {
        forRiskLevel: "high",
        steps: [
          "This tool does not replace histopathology review.",
          "Follow local oncology / pathology pathway."
        ]
      }
    ],
    buildSolution: (p) =>
      buildGenericSolution(p, [
        "This classifier reads histopathology tiles, not chest CT.",
        "A pathologist must review the original slide before any clinical decision.",
        ...PATIENT_ED_GENERIC
      ])
  },

  // ---------- 11. Bone fracture ----------
  {
    slug: "bone-fracture",
    name: "Bone fracture (X-ray)",
    category: "imaging",
    modality: "imaging",
    description: "Detect fractures on extremity X-rays.",
    modelKind: "self-trained",
    modelNotes: "TorchScript ResNet18 transfer model on bone X-rays.",
    inputSpec: { kind: "image", acceptedMimeTypes: IMAGE_MIMES },
    predict: imagingMlPredict({
      slug: "bone-fracture",
      positiveLabel: "fracture_detected",
      negativeLabel: "no_fracture",
      rationaleBase: "Fracture detection on plain radiograph."
    }),
    // The served model (run bone-fracture-run1-20261014T095634Z) answers only whether a
    // fracture box is likely on this one children's wrist X-ray. Its held-out misses:
    // 46 of 384 fractures (12%; data/imaging-test/bone-fracture/metrics.json confusion),
    // 40 of 222 on a first visit after an injury (18%; holdout-subsets.json byStratum
    // initialExam 1). A negative answer therefore never says "no fracture", and no step
    // implies the model grades a fracture's type or severity, which it cannot.
    treatments: [
      {
        forRiskLevel: "low",
        steps: [
          "No fracture was found on this X-ray, but that does not rule one out: in testing this model missed 12% of wrist fractures (18% on a first visit after an injury).",
          "Pain, swelling, tenderness over a bone or trouble using the wrist after an injury still needs a clinician, whatever this answer says."
        ]
      },
      {
        forRiskLevel: "medium",
        steps: ["The model leans towards a fracture on this X-ray, with a lower score: have a clinician look at the X-ray itself."]
      },
      {
        forRiskLevel: "high",
        steps: [
          "The model found signs of a fracture on this X-ray: keep the wrist still and have a clinician review the X-ray promptly.",
          "The model only says whether a fracture is likely on this image; it cannot tell the type, the position or how severe a fracture is."
        ]
      }
    ],
    buildSolution: (p) => {
      const solution = buildGenericSolution(p, [
        "This model reads children's wrist X-rays only; it was not tested on adults, on wrists in a cast or on wrists with metal implants.",
        "Rest, ice, compression, elevation as appropriate.",
        "Watch for compartment-syndrome signs (pain out of proportion, numbness).",
        ...PATIENT_ED_GENERIC
      ]);
      if (p.riskLevel === "low") {
        // Not "no urgent action": a negative answer misses some fractures (see the treatments above).
        solution.immediateActions = [
          "See a clinician if the wrist hurts, is swollen or cannot be used after an injury; a negative answer does not rule a fracture out."
        ];
        solution.followUp = ["If the pain or swelling does not settle, see a clinician again."];
      }
      return solution;
    }
  },

  // ---------- 12. Alzheimer's ----------
  {
    slug: "alzheimers",
    name: "Alzheimer's (brain MRI)",
    category: "imaging",
    modality: "imaging",
    description:
      "Identify atrophy patterns suggestive of Alzheimer's disease from brain MRI.",
    modelKind: "self-trained",
    modelNotes:
      "TorchScript ResNet18 transfer model on brain MRI slices.",
    inputSpec: { kind: "image", acceptedMimeTypes: IMAGE_MIMES },
    predict: imagingMlPredict({
      slug: "alzheimers",
      positiveLabel: "atrophy_pattern_suggestive",
      negativeLabel: "no_atrophy_pattern",
      rationaleBase: "Alzheimer's disease screening from brain MRI."
    }),
    treatments: [
      { forRiskLevel: "low", steps: ["No suggestive atrophy; cognitive monitoring at routine visits."] },
      { forRiskLevel: "medium", steps: ["Refer to memory clinic; full neuropsych assessment."] },
      {
        forRiskLevel: "high",
        steps: [
          "Specialist neurology evaluation.",
          "Discuss cognitive enhancers and caregiver support."
        ]
      }
    ],
    buildSolution: (p) =>
      buildGenericSolution(p, [
        "Engage in cognitive activities and physical exercise.",
        "Caregivers: plan for safety, finances, and advance directives.",
        ...PATIENT_ED_GENERIC
      ])
  },

  // ---------- 13. Diabetes ----------
  {
    slug: "diabetes",
    name: "Diabetes risk (clinical)",
    category: "clinical",
    modality: "clinical",
    description: "Risk-stratify type-2 diabetes from clinical features.",
    modelKind: "rule-based",
    modelNotes:
      "ADA 2024 diagnostic thresholds on fasting glucose and HbA1c (rule, not trained). BMI, age and family history only adjust the confidence.",
    inputSpec: {
      kind: "form",
      fields: [
        { name: "fastingGlucose", label: "Fasting glucose", kind: "number", unit: "mg/dL", min: 20, max: 800, helpText: "Give this or HbA1c" },
        { name: "a1c", label: "HbA1c", kind: "number", unit: "%", min: 3, max: 20, helpText: "Give this or fasting glucose" },
        { name: "age", label: "Age", kind: "number", min: 1, max: 120 },
        { name: "bmi", label: "BMI", kind: "number", min: 10, max: 60 },
        { name: "familyHistory", label: "Family history of diabetes", kind: "boolean" }
      ]
    },
    predict: clinicalRiskPredict("diabetes"),
    treatments: [
      { forRiskLevel: "low", steps: ["Lifestyle counseling; rescreen in 3 years."] },
      { forRiskLevel: "medium", steps: ["Initiate intensive lifestyle program; rescreen in 1 year."] },
      {
        forRiskLevel: "high",
        steps: [
          "Confirm with repeat A1c/fasting glucose; initiate metformin if confirmed.",
          "Refer for diabetes education and optometry baseline."
        ]
      }
    ],
    buildSolution: (p) =>
      buildGenericSolution(p, [
        "Aim for 5-7% body weight reduction if overweight.",
        "150 minutes/week of moderate aerobic activity.",
        ...PATIENT_ED_GENERIC
      ])
  },

  // ---------- 14. Heart disease ----------
  {
    slug: "heart-disease",
    name: "Heart disease risk (clinical)",
    category: "clinical",
    modality: "clinical",
    description: "Estimate ASCVD-style heart disease risk from clinical inputs.",
    modelKind: "rule-based",
    modelNotes: "Framingham-style 10-year risk formula with published coefficients (rule, not trained).",
    inputSpec: {
      kind: "form",
      fields: [
        { name: "age", label: "Age", kind: "number", min: 1, max: 120, required: true },
        { name: "sex", label: "Sex", kind: "select", options: ["male", "female"], required: true },
        { name: "totalCholesterol", label: "Total cholesterol", kind: "number", unit: "mg/dL", min: 50, max: 600, required: true },
        { name: "hdl", label: "HDL", kind: "number", unit: "mg/dL", min: 5, max: 200, required: true },
        { name: "systolicBp", label: "Systolic BP", kind: "number", unit: "mmHg", min: 50, max: 300, required: true },
        { name: "smoker", label: "Current smoker", kind: "boolean" },
        { name: "diabetic", label: "Diabetic", kind: "boolean" }
      ]
    },
    predict: clinicalRiskPredict("heart-disease"),
    treatments: [
      { forRiskLevel: "low", steps: ["Lifestyle reinforcement; reassess in 4-6 years."] },
      {
        forRiskLevel: "medium",
        steps: [
          "Lifestyle plus consider moderate-intensity statin per shared decision.",
          "BP target <130/80 if hypertensive."
        ]
      },
      {
        forRiskLevel: "high",
        steps: [
          "Initiate high-intensity statin per guidelines.",
          "Aggressive BP and glycemic control; cardiology consult if appropriate."
        ]
      }
    ],
    buildSolution: (p) =>
      buildGenericSolution(p, [
        "Mediterranean-style diet; reduce sodium and saturated fats.",
        "Smoking cessation has the largest single impact on risk.",
        ...PATIENT_ED_GENERIC
      ])
  },

  // ---------- 15. Kidney disease ----------
  {
    slug: "kidney-disease",
    name: "Chronic kidney disease (clinical)",
    category: "clinical",
    modality: "clinical",
    description: "Stage CKD from creatinine, eGFR, and proteinuria signals.",
    modelKind: "rule-based",
    modelNotes: "CKD-EPI 2021 eGFR with KDIGO staging (rule, not trained). Give a measured eGFR, or creatinine with age and sex.",
    inputSpec: {
      kind: "form",
      fields: [
        { name: "egfr", label: "eGFR", kind: "number", unit: "mL/min/1.73m²", min: 1, max: 200, helpText: "Give this, or creatinine with age and sex" },
        { name: "creatinine", label: "Serum creatinine", kind: "number", unit: "mg/dL", min: 0.1, max: 30 },
        { name: "age", label: "Age", kind: "number", min: 1, max: 120, helpText: "Needed to estimate eGFR from creatinine" },
        { name: "sex", label: "Sex", kind: "select", options: ["male", "female"] },
        { name: "uacr", label: "Urine ACR", kind: "number", unit: "mg/g", min: 0, max: 20000 }
      ]
    },
    predict: clinicalRiskPredict("kidney-disease"),
    treatments: [
      { forRiskLevel: "low", steps: ["Annual eGFR/UACR; manage BP and glucose."] },
      {
        forRiskLevel: "medium",
        steps: [
          "ACEi/ARB if albuminuria; review nephrotoxic medications.",
          "Tighter BP/glucose control."
        ]
      },
      {
        forRiskLevel: "high",
        steps: [
          "Nephrology referral.",
          "Discuss kidney replacement therapy planning if eGFR <20."
        ]
      }
    ],
    buildSolution: (p) =>
      buildGenericSolution(p, [
        "Hydration and avoidance of NSAIDs and contrast unless necessary.",
        "Monitor potassium and sodium intake per dietitian guidance.",
        ...PATIENT_ED_GENERIC
      ])
  },

  // ---------- 16. Liver disease ----------
  {
    slug: "liver-disease",
    name: "Liver disease (clinical)",
    category: "clinical",
    modality: "clinical",
    description: "Detect concerning liver-function patterns from labs.",
    modelKind: "rule-based",
    modelNotes:
      "Enzyme elevation over the upper limit of normal sets the band; the NAFLD fibrosis score (when age, BMI, platelets and albumin are given) can raise it (rule, not trained).",
    inputSpec: {
      kind: "form",
      fields: [
        { name: "alt", label: "ALT", kind: "number", unit: "U/L", min: 1, max: 5000, required: true },
        { name: "ast", label: "AST", kind: "number", unit: "U/L", min: 1, max: 5000, required: true },
        { name: "bilirubin", label: "Total bilirubin", kind: "number", unit: "mg/dL", min: 0, max: 60 },
        { name: "albumin", label: "Albumin", kind: "number", unit: "g/dL", min: 0.5, max: 7, helpText: "Needed for the fibrosis score" },
        { name: "platelets", label: "Platelets", kind: "number", unit: "×10⁹/L", min: 5, max: 2000, helpText: "Needed for the fibrosis score" },
        { name: "age", label: "Age", kind: "number", min: 1, max: 120, helpText: "Needed for the fibrosis score" },
        { name: "bmi", label: "BMI", kind: "number", min: 10, max: 60, helpText: "Needed for the fibrosis score" },
        { name: "diabetic", label: "Diabetes or impaired fasting glucose", kind: "boolean", helpText: "Part of the fibrosis score" }
      ]
    },
    predict: clinicalRiskPredict("liver-disease"),
    treatments: [
      { forRiskLevel: "low", steps: ["Routine monitoring; lifestyle reinforcement."] },
      {
        forRiskLevel: "medium",
        steps: [
          "Repeat LFTs in 4-8 weeks; review medications and alcohol use.",
          "Consider US abdomen if persistently abnormal."
        ]
      },
      {
        forRiskLevel: "high",
        steps: [
          "Hepatology referral; viral hepatitis screen.",
          "Avoid hepatotoxic agents and alcohol."
        ]
      }
    ],
    buildSolution: (p) =>
      buildGenericSolution(p, [
        "Avoid alcohol; review acetaminophen dosing carefully.",
        "Vaccinate for hepatitis A/B if indicated.",
        ...PATIENT_ED_GENERIC
      ])
  },

  // ---------- 17. Stroke ----------
  {
    slug: "stroke",
    name: "Stroke risk (clinical)",
    category: "clinical",
    modality: "clinical",
    description: "Estimate stroke risk from age/AFib/BP/smoking.",
    modelKind: "rule-based",
    modelNotes: "CHA₂DS₂-VASc point score (rule, not trained).",
    inputSpec: {
      kind: "form",
      fields: [
        { name: "age", label: "Age", kind: "number", min: 1, max: 120, required: true },
        { name: "sex", label: "Sex", kind: "select", options: ["male", "female"], required: true },
        { name: "afib", label: "Atrial fibrillation", kind: "boolean" },
        { name: "hypertension", label: "Hypertension", kind: "boolean" },
        { name: "diabetes", label: "Diabetes", kind: "boolean" },
        { name: "priorStroke", label: "Prior stroke / TIA", kind: "boolean" },
        { name: "smoker", label: "Current smoker", kind: "boolean" }
      ]
    },
    predict: clinicalRiskPredict("stroke"),
    treatments: [
      { forRiskLevel: "low", steps: ["Lifestyle measures; BP and glucose control."] },
      {
        forRiskLevel: "medium",
        steps: [
          "BP target <130/80; consider statin and antiplatelet per guidelines.",
          "If AFib: consider anticoagulation per CHA2DS2-VASc."
        ]
      },
      {
        forRiskLevel: "high",
        steps: [
          "Initiate anticoagulation if AFib (no contraindication).",
          "Aggressive BP and lipid management; neurology referral if symptomatic."
        ]
      }
    ],
    buildSolution: (p) =>
      buildGenericSolution(p, [
        "Recognize FAST symptoms (Face, Arm, Speech, Time).",
        "Adhere to anticoagulation if prescribed; avoid abrupt BP drops.",
        ...PATIENT_ED_GENERIC
      ])
  },

  // ---------- 18. Hypertension control ----------
  {
    slug: "hypertension",
    name: "Hypertension control",
    category: "clinical",
    modality: "clinical",
    description: "Assess BP control level using recent systolic/diastolic readings.",
    modelKind: "rule-based",
    modelNotes: "ACC/AHA 2017 blood-pressure stages (rule, not trained).",
    inputSpec: {
      kind: "form",
      fields: [
        { name: "systolic", label: "Systolic BP", kind: "number", unit: "mmHg", min: 50, max: 300, required: true },
        { name: "diastolic", label: "Diastolic BP", kind: "number", unit: "mmHg", min: 30, max: 200, required: true },
        { name: "ageOver60", label: "Age >60", kind: "boolean" }
      ]
    },
    predict: clinicalRiskPredict("hypertension"),
    treatments: [
      { forRiskLevel: "low", steps: ["Lifestyle reinforcement; rescreen annually."] },
      {
        forRiskLevel: "medium",
        steps: [
          "Lifestyle + initiate first-line agent (thiazide, ACEi/ARB or CCB).",
          "Home BP monitoring; recheck in 4 weeks."
        ]
      },
      {
        forRiskLevel: "high",
        steps: [
          "Combination therapy.",
          "If BP >=180/120 with symptoms: urgent evaluation for hypertensive emergency."
        ]
      }
    ],
    buildSolution: (p) =>
      buildGenericSolution(p, [
        "DASH diet, reduced sodium (<1500-2300 mg/day).",
        "Regular aerobic activity 150 min/week; limit alcohol.",
        ...PATIENT_ED_GENERIC
      ])
  },

  // ---------- 19. Parkinson's ----------
  {
    slug: "parkinsons",
    name: "Parkinson's (voice/signal features)",
    category: "signal",
    modality: "signal",
    description: "Predict Parkinson's risk from synthetic voice-feature inputs.",
    modelKind: "rule-based",
    modelNotes: "Heuristic on voice jitter, shimmer and HNR plus reported tremor (rule, not trained, not validated).",
    inputSpec: {
      kind: "form",
      fields: [
        { name: "jitter", label: "Voice jitter (%)", kind: "number", required: true },
        { name: "shimmer", label: "Voice shimmer (%)", kind: "number", required: true },
        { name: "hnr", label: "Harmonics-to-noise ratio (dB)", kind: "number", required: true },
        { name: "tremorReported", label: "Resting tremor reported", kind: "boolean" }
      ]
    },
    predict: (input) => {
      const f = input.form ?? {};
      for (const key of ["jitter", "shimmer", "hnr"]) {
        if (f[key] === undefined || f[key] === "") throw new ValidationError(`${key} is required.`);
      }
      let score = 0;
      score += Math.min(0.4, num(f, "jitter") / 5);
      score += Math.min(0.3, num(f, "shimmer") / 10);
      score += Math.max(0, (20 - num(f, "hnr")) / 40);
      if (bool(f, "tremorReported")) score += 0.2;
      score = Math.max(0, Math.min(1, score));

      return {
        classification:
          score >= 0.66
            ? "parkinsonism_likely"
            : score >= 0.33
              ? "uncertain_signal"
              : "low_signal",
        confidence: 0.6,
        riskLevel: bandToRiskLevel(score),
        signals: [
          { label: "Jitter", value: num(f, "jitter") },
          { label: "Shimmer", value: num(f, "shimmer") },
          { label: "HNR", value: num(f, "hnr") }
        ],
        rationale: "Heuristic on voice acoustic signals + reported tremor."
      };
    },
    treatments: [
      { forRiskLevel: "low", steps: ["No further action; reassess if motor symptoms appear."] },
      { forRiskLevel: "medium", steps: ["Refer to neurology for in-person assessment."] },
      {
        forRiskLevel: "high",
        steps: [
          "Movement-disorder neurology referral.",
          "Discuss medication initiation (levodopa, dopamine agonists) per specialist."
        ]
      }
    ],
    buildSolution: (p) =>
      buildGenericSolution(p, [
        "Regular physical exercise can slow motor decline.",
        "Speech and physical therapy referrals as symptoms progress.",
        ...PATIENT_ED_GENERIC
      ])
  },

  // ---------- 20. Sleep apnea ----------
  {
    slug: "sleep-apnea",
    name: "Sleep apnea risk (questionnaire)",
    category: "signal",
    modality: "signal",
    description: "STOP-BANG-style questionnaire risk estimate for OSA.",
    modelKind: "rule-based",
    modelNotes: "STOP-BANG questionnaire score (rule, not trained).",
    inputSpec: {
      kind: "form",
      fields: [
        { name: "snoring", label: "Loud snoring", kind: "boolean" },
        { name: "tired", label: "Tired during day", kind: "boolean" },
        { name: "observedApnea", label: "Observed apnea", kind: "boolean" },
        { name: "highBp", label: "High blood pressure", kind: "boolean" },
        { name: "bmiOver35", label: "BMI > 35", kind: "boolean" },
        { name: "ageOver50", label: "Age > 50", kind: "boolean" },
        { name: "neckOver40cm", label: "Neck circumference > 40 cm", kind: "boolean" },
        { name: "male", label: "Male sex", kind: "boolean" }
      ]
    },
    predict: (input) => {
      const f = input.form ?? {};
      const items = [
        "snoring",
        "tired",
        "observedApnea",
        "highBp",
        "bmiOver35",
        "ageOver50",
        "neckOver40cm",
        "male"
      ];
      const yes = items.filter((k) => bool(f, k)).length;
      const score = yes / items.length;
      const cls =
        yes >= 5 ? "high_risk_osa" : yes >= 3 ? "intermediate_risk_osa" : "low_risk_osa";
      return {
        classification: cls,
        confidence: 0.75,
        riskLevel: bandToRiskLevel(score),
        signals: [{ label: "STOP-BANG yes-count", value: yes }],
        rationale: "STOP-BANG yes-count thresholds for OSA risk stratification."
      };
    },
    treatments: [
      { forRiskLevel: "low", steps: ["Sleep hygiene; reassess if symptoms develop."] },
      { forRiskLevel: "medium", steps: ["Refer for home sleep apnea testing."] },
      {
        forRiskLevel: "high",
        steps: [
          "In-lab polysomnography.",
          "Initiate CPAP if confirmed; weight management."
        ]
      }
    ],
    buildSolution: (p) =>
      buildGenericSolution(p, [
        "Avoid alcohol/sedatives near bedtime; sleep on side.",
        "Weight loss reduces severity in many patients.",
        ...PATIENT_ED_GENERIC
      ])
  }
];

/** The published rule behind each form-based disease, for the evaluation note. */
const RULE_NAMES: Record<string, string> = {
  diabetes: "ADA 2024 thresholds",
  "heart-disease": "Framingham-style 10-year risk",
  "kidney-disease": "CKD-EPI 2021 with KDIGO staging",
  "liver-disease": "NAFLD fibrosis score and enzyme thresholds",
  stroke: "CHA₂DS₂-VASc",
  hypertension: "ACC/AHA 2017 blood-pressure stages",
  parkinsons: "Voice-feature heuristic",
  "sleep-apnea": "STOP-BANG"
};

function diseaseEvaluation(d: DiseaseConfig): Evaluation {
  if (d.category === "imaging") return imagingEvaluation(d.slug);
  return ruleTestsEvaluation(d.slug, RULE_NAMES[d.slug] ?? "Rule-based scoring");
}

/**
 * The page wording of an imaging model promoted from its rebuilt dataset (Phase 4c):
 * the approved title, the precise task, the dataset and how the test set was split.
 * Every other slug keeps the name, description and notes written above.
 */
export function promotedWording(task: TaskWording): { name: string; description: string; modelNotes: string } {
  const split = task.splitLevel
    ? ` Tested on held-out images split by ${task.splitLevel}: no ${task.splitLevel} is in both the training and the test images.`
    : "";
  return {
    name: task.name,
    description: `${taskSentence(task.task)} Trained and tested on ${task.dataset}.${split}${task.splitNote ? ` ${task.splitNote}` : ""}`,
    modelNotes:
      `TorchScript ResNet18 transfer model trained on ${task.dataset}${task.licence ? ` (${task.licence})` : ""}.` +
      (task.modelCard ? ` Model card: ${task.modelCard}.` : "")
  };
}

/** The name a disease is shown under: the promoted task's title when there is one. */
export function displayName(d: DiseaseConfig): string {
  if (d.category !== "imaging") return d.name;
  return imagingTaskWording(d.slug)?.name ?? d.name;
}

export function listDiseases(): DiseaseSummary[] {
  return diseases.map((d) => {
    const evaluation = diseaseEvaluation(d);
    const task = evaluation.kind === "held-out" || evaluation.kind === "not-served" ? evaluation.task : null;
    const wording = task ? promotedWording(task) : null;
    return {
      slug: d.slug,
      name: wording?.name ?? d.name,
      category: d.category,
      modality: d.modality,
      description: wording?.description ?? d.description,
      modelKind: d.modelKind,
      modelNotes: wording?.modelNotes ?? d.modelNotes,
      inputSpec: d.inputSpec,
      evaluation,
      // Only a served model has a held-out evaluation; a not-served one carries no number.
      accuracy: evaluation.kind === "held-out" ? evaluation.accuracy : null
    };
  });
}

/**
 * Required form fields must be present and in range. A missing value is a 400,
 * never something the formula silently fills in.
 */
/** Decoded image size the API accepts: 8 MB, like the PDF cap. */
const IMAGE_MAX_BYTES = 8 * 1024 * 1024;

/** What the first bytes say the file is, or null when it is none of the accepted formats. */
function sniffImageMime(head: Buffer): "image/jpeg" | "image/png" | "image/webp" | null {
  if (head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return "image/jpeg";
  if (head.length >= 8 && head.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (head.length >= 12 && head.subarray(0, 4).toString("ascii") === "RIFF" && head.subarray(8, 12).toString("ascii") === "WEBP") return "image/webp";
  return null;
}

/**
 * An uploaded image must be a real JPEG, PNG or WebP (checked from its bytes,
 * not its declared type) and under the size cap, before anything is sent to
 * the sidecar. A mismatch is a 415, too large is a 400.
 */
function validateImageInput(config: DiseaseConfig, input: Parameters<DiseaseConfig["predict"]>[0]): void {
  if (config.inputSpec.kind !== "image") return;
  const raw = typeof input.imageBase64 === "string" ? input.imageBase64.trim() : "";
  if (!raw) throw new ValidationError("An image is required for this condition.");
  const b64 = raw.startsWith("data:") && raw.includes(",") ? raw.slice(raw.indexOf(",") + 1) : raw;
  // base64 is 4/3 the decoded size; refuse before decoding anything.
  if (b64.length > Math.ceil((IMAGE_MAX_BYTES * 4) / 3) + 4) {
    throw new ValidationError(`Image is larger than ${Math.round(IMAGE_MAX_BYTES / 1024 / 1024)} MB.`);
  }
  const sniffed = sniffImageMime(Buffer.from(b64.slice(0, 64), "base64"));
  if (!sniffed) throw new UnsupportedMediaTypeError("The upload is not a JPEG, PNG or WebP image.");
  const accepted = config.inputSpec.acceptedMimeTypes ?? IMAGE_MIMES;
  if (!accepted.includes(sniffed)) throw new UnsupportedMediaTypeError(`${sniffed} is not accepted here (use ${accepted.join(", ")}).`);
  if (typeof input.imageMimeType === "string" && input.imageMimeType && input.imageMimeType !== sniffed) {
    throw new UnsupportedMediaTypeError(`The file is ${sniffed}, not ${input.imageMimeType}.`);
  }
  input.imageBase64 = b64;
  input.imageMimeType = sniffed;
}

function validateFormInput(config: DiseaseConfig, input: Parameters<DiseaseConfig["predict"]>[0]): void {
  if (config.inputSpec.kind !== "form") return;
  const form = input.form ?? {};
  for (const field of config.inputSpec.fields) {
    const raw = form[field.name];
    const missing = raw === undefined || raw === null || raw === "";
    if (missing) {
      if (field.required) throw new ValidationError(`${field.label} is required.`);
      continue;
    }
    if (field.kind === "number") {
      const n = typeof raw === "number" ? raw : Number(raw);
      if (!Number.isFinite(n)) throw new ValidationError(`${field.label} must be a number.`);
      if (field.min !== undefined && n < field.min) throw new ValidationError(`${field.label} must be at least ${field.min}.`);
      if (field.max !== undefined && n > field.max) throw new ValidationError(`${field.label} must be at most ${field.max}.`);
    }
    if (field.kind === "select" && field.options && !field.options.includes(String(raw))) {
      throw new ValidationError(`${field.label} must be one of: ${field.options.join(", ")}.`);
    }
  }
}

export function getDiseaseBySlug(slug: string): DiseaseConfig | undefined {
  return diseases.find((d) => d.slug === slug);
}

export async function runDiseasePipeline(
  slug: string,
  input: Parameters<DiseaseConfig["predict"]>[0]
) {
  const config = getDiseaseBySlug(slug);
  if (!config) throw new Error(`Unknown disease slug: ${slug}`);
  validateImageInput(config, input);
  validateFormInput(config, input);
  const prediction = await Promise.resolve(config.predict(input));
  const resolutionSteps = getTreatmentSteps(config.treatments, prediction.riskLevel);
  const solution = config.buildSolution(prediction);
  return {
    disease: { slug: config.slug, name: displayName(config) },
    detection: prediction,
    resolution: {
      forRiskLevel: prediction.riskLevel,
      steps: resolutionSteps
    },
    solution
  };
}

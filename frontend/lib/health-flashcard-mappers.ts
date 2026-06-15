import type { Affirmation, CarePlan, DiseaseHit, Doctor, Exercise, YogaPractice, YogaRecommendation } from "./types";

const PALETTE = ["#f97316", "#eab308", "#06b6d4", "#ec4899", "#8b5cf6", "#22c55e", "#ef4444", "#6366f1"];

const KEYWORD_ACRONYM: Record<string, { term: string; meaning: string }> = {
  alt: { term: "ALT", meaning: "Alanine aminotransferase — a liver enzyme. Elevated ALT suggests liver cell stress. Typical normal: 7–56 U/L." },
  ast: { term: "AST", meaning: "Aspartate aminotransferase — liver enzyme. AST/ALT ratio above 2 may suggest advanced fibrosis; near 1 may suggest fatty liver (NAFLD)." },
  bilirubin: { term: "Bilirubin", meaning: "Produced when red blood cells break down; processed by the liver. High levels may cause jaundice. Normal: 0.1–1.2 mg/dL." },
  cirrhosis: { term: "Cirrhosis", meaning: "Severe scarring of the liver replacing healthy tissue with scar tissue. Progression can often be slowed with treatment." },
  diabetes: { term: "Diabetes", meaning: "Impaired blood sugar regulation. Report references glucose or diabetes-related terms." },
  hba1c: { term: "HbA1c", meaning: "Average blood sugar over 2–3 months. Above 6.5% = diabetes; 5.7–6.4% = prediabetes. Target: below 7% for most adults." },
  a1c: { term: "A1c", meaning: "Short for HbA1c. Each 1% reduction may lower complication risk by ~14%." },
  tuberculosis: { term: "TB", meaning: "Tuberculosis — infectious disease often affecting the lungs. Clinical or imaging terms appeared in the report." },
  tb: { term: "TB", meaning: "Tuberculosis abbreviation matched in report text." },
  cad: { term: "CAD", meaning: "Coronary artery disease — plaque buildup in heart arteries. Linked to BP, diabetes, LDL, and smoking." },
  ascvd: { term: "ASCVD", meaning: "Atherosclerotic cardiovascular disease. Ten-year ASCVD score above 7.5% often warrants statin discussion." },
  creatinine: { term: "Creatinine", meaning: "Waste from muscle metabolism filtered by kidneys. Elevated = reduced filtration. Normal: 0.6–1.2 mg/dL." },
  proteinuria: { term: "Proteinuria", meaning: "Protein in urine — normally stays in blood. Leakage suggests kidney filter damage." },
  egfr: { term: "eGFR", meaning: "Estimated GFR — how well kidneys filter per minute. Normal > 90; CKD stage 3 = 30–59. Trend matters more than a single reading." },
  stroke: { term: "Stroke", meaning: "Interruption of blood flow to the brain. TIA (mini-stroke) or ischemic/hemorrhagic stroke terms matched." },
  tia: { term: "TIA", meaning: "Transient ischemic attack — brief stroke-like symptoms without permanent damage. Major warning sign of future stroke." },
  hemoglobin: { term: "Hemoglobin", meaning: "Oxygen-carrying protein in red blood cells. Low = anemia. Normal: Men 13.5–17.5 g/dL, Women 12–15.5 g/dL." },
  wbc: { term: "WBC", meaning: "White blood cell count — your immune army. Elevated may mean infection/inflammation; low may indicate immune suppression." },
  platelet: { term: "Platelet", meaning: "Clotting cells. Low = bleeding risk (thrombocytopenia); high = clotting risk. Normal: 150,000–400,000 per µL." },
  cholesterol: { term: "Cholesterol", meaning: "Blood lipid linked to cardiovascular risk. LDL < 100 mg/dL is ideal; HDL > 40 mg/dL (men) or 50 mg/dL (women) is protective." },
  ldl: { term: "LDL", meaning: "Low-density lipoprotein — 'bad' cholesterol. Ideal < 100 mg/dL; very high risk patients target < 70 mg/dL." },
  hdl: { term: "HDL", meaning: "High-density lipoprotein — 'good' cholesterol. Higher is better; below 40 mg/dL is a risk factor." },
  triglycerides: { term: "Triglycerides", meaning: "Blood fats linked to metabolic syndrome. Normal < 150 mg/dL; above 500 mg/dL risks pancreatitis." },
  tsh: { term: "TSH", meaning: "Thyroid-stimulating hormone. Low TSH = overactive thyroid; high TSH = underactive. Normal: 0.4–4.0 mIU/L." },
  urea: { term: "Urea / BUN", meaning: "Blood urea nitrogen — kidney waste product. Elevated = impaired kidney clearance. Normal: 7–20 mg/dL." },
  uric: { term: "Uric acid", meaning: "Byproduct of purine metabolism. High levels cause gout. Normal: Men < 7.0 mg/dL, Women < 6.0 mg/dL." },
  pneumonia: { term: "Pneumonia", meaning: "Lung infection causing air sac inflammation. Clinical or imaging evidence matched in the report." },
  covid: { term: "COVID-19", meaning: "SARS-CoV-2 infection. Report contains COVID-related clinical markers or history." },
  retinopathy: { term: "Retinopathy", meaning: "Damage to retinal blood vessels — common in long-standing diabetes. Screened via dilated eye exam." },
  glaucoma: { term: "Glaucoma", meaning: "Progressive optic nerve damage, usually from elevated eye pressure. Early detection prevents blindness." },
  cataract: { term: "Cataract", meaning: "Clouding of the eye's lens. Age-related but accelerated by diabetes, UV exposure, and steroids." },
  fracture: { term: "Fracture", meaning: "Break in bone continuity. Report contains imaging or clinical fracture-related terms." },
  apnea: { term: "Apnea", meaning: "Cessation of breathing during sleep. AHI > 15 = moderate sleep apnea; requires CPAP or positional therapy." },
  parkinson: { term: "Parkinson's", meaning: "Progressive neurodegenerative disease affecting movement. Dopamine-producing neurons in the brain decline." },
  alzheimer: { term: "Alzheimer's", meaning: "Most common form of dementia. Progressive memory and cognitive decline; managed with medication and structured care." }
};

const WORK_ON: Record<string, string[]> = {
  "liver-disease": [
    "ALT elevated — target below 56 U/L — recheck in 4–6 weeks.",
    "AST ÷ ALT ratio: above 2 is more serious; near 1 may suggest fatty liver (NAFLD).",
    "Control HbA1c, reduce refined carbs, walk 30 min daily for NAFLD support.",
    "If bilirubin is normal, that is reassuring — continue routine monitoring."
  ],
  diabetes: [
    "HbA1c control is the primary target — each 1% drop reduces complications risk.",
    "Poorly controlled diabetes worsens fatty liver — treat both together.",
    "Walk after meals and track fasting glucose weekly.",
    "Discuss targets with your clinician — typical goal under 7% for most adults."
  ],
  "heart-disease": [
    "Calculate ASCVD risk score with age, lipids, BP, diabetes, and smoking.",
    "Keep blood pressure under 130/80 mmHg — stage 2 hypertension needs prompt care.",
    "DASH-style diet and 150 minutes of moderate cardio per week.",
    "Discuss statin therapy if 10-year ASCVD risk is above 7.5%."
  ],
  "kidney-disease": [
    "Track eGFR trend — decline over 5 mL/min/year suggests progressive CKD.",
    "Tight BP and glucose control slow CKD progression best.",
    "Low sodium, moderated protein intake, avoid NSAIDs unless prescribed.",
    "Nephrology follow-up every 3–6 months as advised."
  ],
  hypertension: [
    "Target BP < 130/80 mmHg — most guidelines for adults with cardiovascular risk.",
    "DASH diet and reducing sodium below 2.3 g/day each lower systolic ~5 mmHg.",
    "Nadi Shodhana pranayama practiced 15 min 2x/day is clinically studied for BP reduction.",
    "Combine medication adherence with lifestyle — neither alone is usually enough."
  ],
  stroke: [
    "Secondary prevention is the priority — control BP, diabetes, cholesterol, and AFib.",
    "Antiplatelet or anticoagulant therapy depends on stroke type — confirm with neurologist.",
    "Rehabilitation starts early; neuroplasticity supports recovery up to 1–2 years post-stroke.",
    "Post-stroke depression is common — Yoga Nidra and psychiatric support help significantly."
  ],
  tuberculosis: [
    "Complete the full TB treatment course (6–9 months) — stopping early causes drug resistance.",
    "Nutritional support is critical — TB is a wasting disease; high-protein diet is essential.",
    "Pranayama and respiratory physiotherapy rebuild lung capacity during recovery.",
    "Contact tracing is important — household members should be screened."
  ],
  "lung-cancer": [
    "Staging determines treatment — confirm pathology type (small-cell vs. non-small-cell).",
    "Breathing exercises and pulmonary rehab improve outcomes and quality of life.",
    "Symptom tracking (dyspnea, weight loss, pain) helps your team adjust the plan.",
    "Palliative care consultation early improves quality of life — it is not giving up."
  ],
  "breast-cancer": [
    "Hormone receptor status (ER/PR) and HER2 guide which therapies apply.",
    "Lymphedema prevention: avoid cuts, burns, and tight clothing on the affected arm.",
    "Regular physical activity during treatment reduces fatigue and improves prognosis.",
    "Bone density monitoring needed if on aromatase inhibitors — discuss with oncologist."
  ],
  "skin-cancer": [
    "Type matters: BCC/SCC usually curable; melanoma requires staging and wider margins.",
    "Apply SPF 50+ sunscreen daily, wear UV-protective clothing — even on cloudy days.",
    "Skin self-examination monthly; annual full-body dermatology check.",
    "Immunotherapy side effects can mimic autoimmune conditions — report them promptly."
  ],
  "brain-tumor": [
    "Grade and type (glioma, meningioma, metastasis) determine urgency and approach.",
    "Symptom diary: headaches, vision changes, speech, weakness — patterns help neurologists.",
    "Yoga Nidra and meditation are evidence-based for improving quality of life in neuro-oncology.",
    "Caregiver support is essential — connect with a neuro-oncology social worker."
  ],
  alzheimers: [
    "Cognitive reserve: mental engagement (puzzles, reading, music) may slow decline.",
    "Routine and structured environment reduce confusion and agitation.",
    "Safety assessment: cooking, driving, medications — these need progressive oversight.",
    "Caregiver respite matters as much as patient care — schedule regular breaks."
  ],
  parkinsons: [
    "Movement is medicine — daily exercise significantly slows functional decline.",
    "Speech therapy early preserves swallowing and communication longer.",
    "Track 'on' and 'off' times relative to medication — timing adjustments make a big difference.",
    "Balance and fall prevention: Tai chi and yoga with wall support reduce injury risk."
  ],
  "sleep-apnea": [
    "AHI (apnea-hypopnea index) > 15 usually warrants CPAP therapy — adherence is key.",
    "Weight loss of 10% can reduce AHI by up to 25% in overweight patients.",
    "Side sleeping and avoiding alcohol before bed significantly reduce apneic events.",
    "Oropharyngeal exercises and Ujjayi pranayama train airway muscles for better tone."
  ],
  pneumonia: [
    "Complete the antibiotic course — stopping early risks relapse and resistance.",
    "Fever + breathing difficulty together warrant urgent evaluation, not watchful waiting.",
    "Hydration and rest accelerate clearance — increase fluids to thin secretions.",
    "Breathing exercises restore lung capacity post-pneumonia; start gentle pranayama early."
  ],
  "covid-19": [
    "Post-COVID fatigue may persist weeks to months — pacing prevents boom-bust cycles.",
    "Breathlessness that limits daily activity warrants cardiopulmonary evaluation.",
    "Anulom Vilom and Bhramari pranayama are being studied for long-COVID respiratory rehab.",
    "Vaccination remains effective at preventing severe re-infection — discuss with your doctor."
  ],
  "diabetic-retinopathy": [
    "HbA1c control is the strongest modifiable factor — each 1% drop reduces progression risk.",
    "Annual dilated fundus examination is essential even if vision seems normal.",
    "Blood pressure control matters as much as glucose for retinal vessel health.",
    "Trataka and palming (eye yoga) support ocular circulation — complement ophthalmology care."
  ],
  glaucoma: [
    "IOP control is the primary therapy — eye drops must be used consistently every day.",
    "Visual field loss in glaucoma is irreversible — adherence prevents further damage.",
    "No inversions (headstands, Sarvangasana) — they transiently raise IOP.",
    "Shavasana and Bhramari daily reduce stress hormones that elevate eye pressure."
  ],
  cataract: [
    "Surgery (phacoemulsification) is highly effective and safe — discuss timing with ophthalmologist.",
    "UV-protective eyewear and smoking cessation slow cataract progression.",
    "Antioxidant-rich diet (leafy greens, berries, fish) reduces oxidative lens damage.",
    "Trataka and palming support eye health pre- and post-surgery as adjuncts."
  ],
  "bone-fracture": [
    "Follow immobilization protocol — early weight-bearing timing is specific to fracture type.",
    "Calcium 1000–1200 mg/day and Vitamin D 800–1000 IU/day support bone healing.",
    "Smoking and alcohol significantly delay fracture healing — both should be minimized.",
    "Gentle yoga (Tadasana, Vrikshasana) rebuilds proprioception and prevents re-injury."
  ]
};

export type AcronymView = { term: string; meaning: string };

export type WorkItemView = {
  severity: "critical" | "improve" | "ok";
  label: string;
  title: string;
  desc: string;
};

export type DiseaseFlashView = {
  id: string;
  name: string;
  pct: number;
  risk: "high" | "medium" | "low";
  keywords: string[];
  color: string;
  badge: "high" | "moderate" | "low" | "teal";
  badgeText: string;
  icon: string;
  acronyms: AcronymView[];
  work: WorkItemView[];
  affirmation: string;
};

export type ExerciseFlashView = {
  id: string;
  icon: string;
  name: string;
  desc: string;
  freq: string;
  intensity: string;
  intensityBadge: "low" | "moderate" | "high" | "teal";
  doctorSpec: string;
  src: string;
  tip: string;
};

export type MedView = { name: string; dose: string };

export type DoctorFlashView = {
  id: string;
  name: string;
  spec: string;
  hospital: string;
  yrs: number;
  consultations: number;
  bio: string;
  meds: MedView[];
};

export type AffirmationFlashView = {
  id: string;
  sym: string;
  theme: string;
  quote: string;
};

function colorForSlug(slug: string, index: number): string {
  let h = 0;
  for (let i = 0; i < slug.length; i++) h = (h + slug.charCodeAt(i)) | 0;
  return PALETTE[Math.abs(h + index) % PALETTE.length];
}

function diseaseIcon(slug: string): string {
  if (slug.includes("liver")) return "🫀";
  if (slug === "diabetes" || slug.includes("retinopathy")) return "💧";
  if (slug.includes("heart")) return "❤️";
  if (slug.includes("kidney")) return "🫘";
  if (slug.includes("tuberculosis") || slug.includes("pneumonia") || slug.includes("lung") || slug.includes("covid") || slug.includes("apnea")) return "🫁";
  if (slug.includes("brain") || slug.includes("alzheimer") || slug.includes("parkinson") || slug.includes("stroke")) return "🧠";
  if (slug.includes("skin")) return "🩹";
  if (slug.includes("bone") || slug.includes("fracture")) return "🦴";
  if (slug.includes("breast")) return "🎗️";
  if (slug.includes("glaucoma") || slug.includes("cataract")) return "👁️";
  if (slug.includes("hypertension")) return "🩸";
  if (slug.includes("sleep")) return "😴";
  return "🔬";
}

function scoreToRisk(score: number): "high" | "medium" | "low" {
  if (score >= 0.75) return "high";
  if (score >= 0.5) return "medium";
  return "low";
}

function riskToBadge(risk: "high" | "medium" | "low"): { badge: DiseaseFlashView["badge"]; badgeText: string } {
  if (risk === "high") return { badge: "high", badgeText: "High risk" };
  if (risk === "medium") return { badge: "moderate", badgeText: "Medium risk" };
  return { badge: "low", badgeText: "Lower risk" };
}

function workSeverity(index: number, total: number): WorkItemView["severity"] {
  if (index === 0) return "critical";
  if (index < Math.max(2, total - 1)) return "improve";
  return "ok";
}

function workLabel(severity: WorkItemView["severity"]): string {
  if (severity === "critical") return "Critical";
  if (severity === "improve") return "Work on this";
  return "OK";
}

function exerciseIcon(name: string): string {
  const n = name.toLowerCase();
  if (n.includes("pranayama") || n.includes("anulom") || n.includes("bhramari") || n.includes("kapalabhati") || n.includes("ujjayi") || n.includes("sitali") || n.includes("nadi") || n.includes("bhastrika") || n.includes("sheetali")) return "🌬️";
  if (n.includes("asana") || n.includes("pose") || n.includes("mudra") || n.includes("trataka") || n.includes("shavasana") || n.includes("mandukasana") || n.includes("pawanmuktasana") || n.includes("tadasana") || n.includes("vrikshasana") || n.includes("dhanurasana") || n.includes("matsyasana") || n.includes("gomukhasana") || n.includes("sarvangasana") || n.includes("viparita") || n.includes("makarasana") || n.includes("palming")) return "🧘";
  if (n.includes("nidra") || n.includes("meditation")) return "🌙";
  if (n.includes("surya") || n.includes("namaskar") || n.includes("salutation")) return "☀️";
  if (n.includes("walk")) return "🚶";
  if (n.includes("breath") || n.includes("yoga") || n.includes("breathing")) return "🫁";
  if (n.includes("stretch") || n.includes("mobil")) return "🤸";
  if (n.includes("strength") || n.includes("resistance") || n.includes("training")) return "💪";
  if (n.includes("cycling") || n.includes("bike")) return "🚴";
  if (n.includes("swimming")) return "🏊";
  return "🏃";
}

function intensityBadge(level: Exercise["intensity"]): ExerciseFlashView["intensityBadge"] {
  if (level === "high") return "high";
  if (level === "moderate") return "moderate";
  return "low";
}

const AFFIRMATION_SYMS: Record<string, string> = {
  presence: "✦",
  agency: "◈",
  support: "⬡",
  compassion: "♡",
  hope: "◎",
  resilience: "◇",
  rest: "◌",
  trust: "✧",
  celebration: "◆",
  renewal: "∞",
  strength: "★"
};

export function mapDiseaseHits(hits: DiseaseHit[], carePlan: CarePlan | null): DiseaseFlashView[] {
  const primaryAff =
    carePlan?.affirmations[0]?.statement ?? "I take one mindful step toward better health each day.";

  return hits.map((h, i) => {
    const keywords = h.evidence?.length ? h.evidence : [h.slug.replace(/-/g, " ")];
    const acronyms: AcronymView[] = [];
    for (const kw of keywords.slice(0, 6)) {
      const key = kw.toLowerCase().trim();
      const known = KEYWORD_ACRONYM[key];
      if (known) {
        acronyms.push(known);
      } else if (kw.length <= 6) {
        acronyms.push({
          term: kw.toUpperCase(),
          meaning: h.evidenceSnippets?.[0] ?? "Term matched in extracted report text."
        });
      }
    }
    if (acronyms.length === 0) {
      acronyms.push({
        term: "Match",
        meaning: `Keyword-weighted score ${Math.round(h.score * 100)}% from report analysis.`
      });
    }

    const workStrings =
      WORK_ON[h.slug] ??
      (h.riskLevel === "high"
        ? [
            "Consult a specialist promptly.",
            "Repeat labs on your clinician's advice.",
            "Track symptoms daily.",
            "Maintain sleep, hydration, and follow-up visits."
          ]
        : [
            "Review results with your care team.",
            "Keep healthy sleep and hydration habits.",
            "Re-test on the schedule your doctor recommends.",
            "Note any new symptoms between visits."
          ]);

    const work: WorkItemView[] = workStrings.map((desc, wi) => {
      const severity = workSeverity(wi, workStrings.length);
      const parts = desc.split(" — ");
      return {
        severity,
        label: workLabel(severity),
        title: parts[0]?.slice(0, 48) ?? `Focus area ${wi + 1}`,
        desc: parts[1] ?? desc
      };
    });

    const risk = scoreToRisk(h.score);
    const { badge, badgeText } = riskToBadge(risk);
    const affirmation =
      carePlan && h.slug === carePlan.diseaseSlug
        ? (carePlan.affirmations[0]?.statement ?? primaryAff)
        : primaryAff;

    return {
      id: h.slug,
      name: h.name,
      pct: Math.round(h.score * 100),
      risk,
      keywords,
      color: colorForSlug(h.slug, i),
      badge,
      badgeText,
      icon: diseaseIcon(h.slug),
      acronyms,
      work,
      affirmation
    };
  });
}

const VEDIC_SOURCE_KEYWORDS = ["pranayama", "asana", "pose", "mudra", "trataka", "shavasana", "nadi", "anulom", "bhramari", "kapalabhati", "ujjayi", "sitali", "bhastrika", "sheetali", "nidra", "namaskar", "salutation", "mandukasana", "pawanmuktasana", "tadasana", "vrikshasana", "dhanurasana", "gomukhasana", "makarasana", "viparita", "sarvangasana", "palming", "brahma"];

function isVedicExercise(name: string): boolean {
  const n = name.toLowerCase();
  return VEDIC_SOURCE_KEYWORDS.some((kw) => n.includes(kw));
}

function yogaPracticeToFlash(
  p: YogaPractice,
  type: "asana" | "pranayama",
  index: number
): ExerciseFlashView {
  return {
    id: `yoga-${type}-${index}-${p.name.toLowerCase().replace(/\s+/g, "-")}`,
    icon: exerciseIcon(p.name),
    name: p.name,
    desc: p.purpose ?? (type === "pranayama" ? "Pranayama · breathing technique" : "Yoga asana · therapeutic posture"),
    freq: p.frequency ?? p.duration ?? (type === "pranayama" ? "5–10 min daily" : "10–15 min daily"),
    intensity: "Low",
    intensityBadge: "teal",
    doctorSpec: type === "pranayama" ? "Pranayama · breath therapy" : "Yoga therapy",
    src: "Vedic scripture · Hatha Yoga Pradipika · Charaka Samhita · evidence-based",
    tip: p.howTo ?? "Practice on an empty stomach, in a quiet space. Increase gradually."
  };
}

export function mapExercises(
  plan: CarePlan,
  doctors: Doctor[],
  yogaRec?: YogaRecommendation | null
): ExerciseFlashView[] {
  const yogaExercises: ExerciseFlashView[] = [];

  if (yogaRec) {
    yogaRec.asanas.forEach((p, i) => yogaExercises.push(yogaPracticeToFlash(p, "asana", i)));
    yogaRec.pranayama.forEach((p, i) => yogaExercises.push(yogaPracticeToFlash(p, "pranayama", i)));
  }

  const careExercises = plan.exercises.map((ex, i) => {
    const doc = doctors[i % Math.max(doctors.length, 1)];
    const vedic = isVedicExercise(ex.name);
    return {
      id: `${ex.name}-${i}`,
      icon: exerciseIcon(ex.name),
      name: ex.name,
      desc: ex.description,
      freq: ex.frequency,
      intensity: ex.intensity.charAt(0).toUpperCase() + ex.intensity.slice(1),
      intensityBadge: intensityBadge(ex.intensity),
      doctorSpec: doc?.specialty ?? "General practice",
      src: vedic
        ? `Vedic scripture · ${doc?.specialty ?? "Yoga therapy"} · evidence-based`
        : `${doc?.specialty ?? "Care plan"} · clinical guidelines`,
      tip: ex.cautions?.[0] ?? "Start gently and increase only if you feel well."
    };
  });

  // Yoga asanas/pranayama first, then care plan exercises
  return [...yogaExercises, ...careExercises];
}

export function mapDoctors(plan: CarePlan): DoctorFlashView[] {
  return plan.topDoctors.map((doc, i) => ({
    id: `${doc.name}-${i}`,
    name: doc.name,
    spec: doc.specialty,
    hospital: `${doc.hospital.name} · ${doc.hospital.city}`,
    yrs: doc.yearsOfExperience,
    consultations: 30 + ((doc.name.length + i * 7) % 40),
    bio: doc.bio,
    meds: doc.medications.slice(0, 6).map((m) => ({
      name: m.name,
      dose: `${m.dose} · ${m.schedule}`
    }))
  }));
}

export function mapAffirmations(plan: CarePlan): AffirmationFlashView[] {
  return plan.affirmations.map((a: Affirmation, i) => ({
    id: `aff-${a.theme}-${i}`,
    sym: AFFIRMATION_SYMS[a.theme.toLowerCase()] ?? "✨",
    theme: a.theme.charAt(0).toUpperCase() + a.theme.slice(1),
    quote: a.statement
  }));
}

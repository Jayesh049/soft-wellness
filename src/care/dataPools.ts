import type { Hospital } from "./types.js";

/**
 * Synthetic, fictional hospital list. NOT real institutions; do not use for clinical decisions.
 */
export const HOSPITAL_POOL: Hospital[] = [
  { name: "Aurora General Hospital", city: "Boston", country: "USA" },
  { name: "Banyan Tree Medical Center", city: "Bengaluru", country: "India" },
  { name: "Northwind Specialty Hospital", city: "Toronto", country: "Canada" },
  { name: "Lighthouse University Hospital", city: "London", country: "UK" },
  { name: "Cedarbrook Cancer Institute", city: "Seattle", country: "USA" },
  { name: "Riverstone Heart & Lung Center", city: "Sydney", country: "Australia" },
  { name: "Mountain View Memorial Hospital", city: "Denver", country: "USA" },
  { name: "Lotus Bay Multispecialty Hospital", city: "Singapore", country: "Singapore" },
  { name: "Greenfield Research Hospital", city: "Berlin", country: "Germany" },
  { name: "Sapphire Coast Medical College", city: "Mumbai", country: "India" },
  { name: "Apollo Hospitals", city: "Chennai", country: "India" },
  { name: "AIIMS", city: "New Delhi", country: "India" },
  { name: "Fortis Memorial Research Institute", city: "Gurugram", country: "India" },
  { name: "Narayana Health City", city: "Bengaluru", country: "India" },
  { name: "Tata Memorial Centre", city: "Mumbai", country: "India" },
  { name: "Medanta The Medicity", city: "Gurugram", country: "India" },
  { name: "Manipal Hospitals", city: "Bengaluru", country: "India" },
  { name: "PGI", city: "Chandigarh", country: "India" },
  { name: "Kokilaben Dhirubhai Ambani Hospital", city: "Mumbai", country: "India" },
  { name: "Max Super Speciality Hospital", city: "New Delhi", country: "India" }
];

export type FallbackDoctorSeed = {
  name: string;
  specialty: string;
  hospital: string;
  city: string;
  yearsOfExperience: number;
  bio: string;
};

/** Small static fallback — used only when the MedicalDoctor DB table is empty. */
export const FALLBACK_DOCTOR_SEEDS: FallbackDoctorSeed[] = [
  { name: "Dr. Rajesh Sharma",  specialty: "Cardiology",        hospital: "AIIMS",                        city: "New Delhi",  yearsOfExperience: 22, bio: "Preventive cardiology, cardiac rehabilitation, Yoga-based heart wellness." },
  { name: "Dr. Priyanka Nair",  specialty: "Endocrinology",     hospital: "Apollo Hospitals",             city: "Chennai",    yearsOfExperience: 16, bio: "Type 2 diabetes, thyroid disorders, metabolic syndrome, lifestyle medicine." },
  { name: "Dr. Arvind Kumar",   specialty: "Hepatology",        hospital: "Medanta The Medicity",         city: "Gurugram",   yearsOfExperience: 18, bio: "Fatty liver, hepatitis B/C, liver cirrhosis, Ayurvedic adjunct therapy." },
  { name: "Dr. Sunita Gupta",   specialty: "Nephrology",        hospital: "Fortis Memorial Research Institute", city: "Gurugram",  yearsOfExperience: 20, bio: "CKD progression slowing, dialysis planning, kidney transplant follow-up." },
  { name: "Dr. Kavita Patel",   specialty: "Neurology",         hospital: "AIIMS",                        city: "New Delhi",  yearsOfExperience: 19, bio: "Stroke recovery, Parkinson's disease, movement disorders, mind-body medicine." }
];

export type MedicationTemplate = {
  name: string;
  doseOptions: string[];
  schedule: string;
  rationale: string;
  cautions?: string[];
};

/**
 * Per-disease medication templates. Each entry below is a CANDIDATE pool;
 * the builder picks dose variants and assigns them to doctors. None of these
 * are clinical recommendations - they are placeholder education content.
 */
export const MEDICATION_POOL: Record<string, MedicationTemplate[]> = {
  "lung-cancer": [
    { name: "Pembrolizumab",   doseOptions: ["200 mg IV"],            schedule: "every 3 weeks", rationale: "Anti-PD-1 immunotherapy for eligible non-small-cell lung cancer.", cautions: ["Immune-related adverse events"] },
    { name: "Cisplatin",       doseOptions: ["75 mg/m^2 IV"],         schedule: "day 1 of 21-day cycle", rationale: "Platinum chemotherapy backbone." },
    { name: "Pemetrexed",      doseOptions: ["500 mg/m^2 IV"],        schedule: "day 1 of 21-day cycle", rationale: "Antifolate chemotherapy for non-squamous NSCLC." },
    { name: "Osimertinib",     doseOptions: ["80 mg PO"],             schedule: "once daily", rationale: "EGFR-TKI for EGFR-mutant disease." },
    { name: "Crizotinib",      doseOptions: ["250 mg PO"],            schedule: "twice daily", rationale: "ALK/ROS1 targeted therapy." },
    { name: "Bevacizumab",     doseOptions: ["15 mg/kg IV"],          schedule: "every 3 weeks", rationale: "Anti-VEGF; used with chemo in non-squamous NSCLC." },
    { name: "Dexamethasone",   doseOptions: ["4 mg PO", "8 mg PO"],   schedule: "with chemo cycles", rationale: "Antiemetic and anti-edema premedication." },
    { name: "Ondansetron",     doseOptions: ["8 mg PO"],              schedule: "before chemo", rationale: "5-HT3 antagonist for nausea." },
    { name: "Filgrastim",      doseOptions: ["5 mcg/kg SC"],          schedule: "daily for 5-7 days post-chemo", rationale: "G-CSF for febrile neutropenia prevention." },
    { name: "Morphine ER",     doseOptions: ["15 mg PO", "30 mg PO"], schedule: "every 12 hours", rationale: "Cancer-related pain control.", cautions: ["Constipation","Sedation"] },
    { name: "Albuterol",       doseOptions: ["2 puffs"],              schedule: "every 4-6 hours PRN", rationale: "Bronchospasm and dyspnea relief." },
    { name: "Lorazepam",       doseOptions: ["0.5 mg PO"],            schedule: "every 8 hours PRN", rationale: "Anxiety and dyspnea-related distress." }
  ],
  "breast-cancer": [
    { name: "Tamoxifen",       doseOptions: ["20 mg PO"], schedule: "once daily", rationale: "ER+ adjuvant endocrine therapy." },
    { name: "Anastrozole",     doseOptions: ["1 mg PO"],  schedule: "once daily", rationale: "Aromatase inhibitor for postmenopausal ER+ disease." },
    { name: "Trastuzumab",     doseOptions: ["6 mg/kg IV"], schedule: "every 3 weeks", rationale: "HER2-targeted therapy." },
    { name: "Doxorubicin",     doseOptions: ["60 mg/m^2 IV"], schedule: "every 3 weeks", rationale: "Anthracycline chemo." },
    { name: "Cyclophosphamide",doseOptions: ["600 mg/m^2 IV"], schedule: "every 3 weeks", rationale: "Alkylating chemo." },
    { name: "Paclitaxel",      doseOptions: ["80 mg/m^2 IV"], schedule: "weekly", rationale: "Taxane chemo." },
    { name: "Letrozole",       doseOptions: ["2.5 mg PO"], schedule: "once daily", rationale: "Aromatase inhibitor." },
    { name: "Palbociclib",     doseOptions: ["125 mg PO"], schedule: "21 days on / 7 off", rationale: "CDK4/6 inhibitor for HR+/HER2- disease." },
    { name: "Denosumab",       doseOptions: ["120 mg SC"], schedule: "every 4 weeks", rationale: "Bone-metastasis support." },
    { name: "Ondansetron",     doseOptions: ["8 mg PO"],   schedule: "before chemo", rationale: "Antiemetic." },
    { name: "Dexamethasone",   doseOptions: ["4 mg PO"],   schedule: "with chemo cycles", rationale: "Antiemetic premedication." },
    { name: "Tramadol",        doseOptions: ["50 mg PO"],  schedule: "every 6 hours PRN", rationale: "Mild-to-moderate pain." }
  ],
  "diabetes": [
    { name: "Metformin",       doseOptions: ["500 mg PO", "1000 mg PO"], schedule: "twice daily", rationale: "First-line therapy for type 2 diabetes." },
    { name: "Glipizide",       doseOptions: ["5 mg PO"],  schedule: "once daily", rationale: "Sulfonylurea adjunct.", cautions: ["Hypoglycemia"] },
    { name: "Sitagliptin",     doseOptions: ["100 mg PO"],schedule: "once daily", rationale: "DPP-4 inhibitor." },
    { name: "Empagliflozin",   doseOptions: ["10 mg PO"], schedule: "once daily", rationale: "SGLT2 inhibitor with cardio-renal benefit." },
    { name: "Dulaglutide",     doseOptions: ["1.5 mg SC"],schedule: "weekly", rationale: "GLP-1 receptor agonist." },
    { name: "Insulin glargine",doseOptions: ["10 units SC"],schedule:"once daily at bedtime", rationale: "Long-acting basal insulin." },
    { name: "Insulin aspart",  doseOptions: ["4 units SC"],schedule: "with meals", rationale: "Rapid-acting prandial insulin." },
    { name: "Atorvastatin",    doseOptions: ["20 mg PO"], schedule: "once daily", rationale: "ASCVD risk reduction." },
    { name: "Lisinopril",      doseOptions: ["10 mg PO"], schedule: "once daily", rationale: "BP control / renal protection in T2DM." },
    { name: "Aspirin",         doseOptions: ["81 mg PO"], schedule: "once daily", rationale: "Secondary cardiovascular prevention (case-by-case)." },
    { name: "Pioglitazone",    doseOptions: ["15 mg PO"], schedule: "once daily", rationale: "Insulin sensitizer." },
    { name: "Metoprolol",      doseOptions: ["25 mg PO"], schedule: "twice daily", rationale: "Cardio-protective in selected patients." }
  ],
  "heart-disease": [
    { name: "Aspirin",         doseOptions: ["81 mg PO"], schedule: "once daily", rationale: "Antiplatelet for ASCVD." },
    { name: "Clopidogrel",     doseOptions: ["75 mg PO"], schedule: "once daily", rationale: "Antiplatelet (DAPT)." },
    { name: "Atorvastatin",    doseOptions: ["40 mg PO"], schedule: "once daily", rationale: "High-intensity statin." },
    { name: "Metoprolol succinate", doseOptions: ["50 mg PO"], schedule: "once daily", rationale: "Beta-blocker for IHD/HF." },
    { name: "Lisinopril",      doseOptions: ["10 mg PO"], schedule: "once daily", rationale: "ACE inhibitor." },
    { name: "Spironolactone",  doseOptions: ["25 mg PO"], schedule: "once daily", rationale: "Aldosterone antagonist for HFrEF." },
    { name: "Furosemide",      doseOptions: ["20 mg PO"], schedule: "once daily", rationale: "Diuretic for volume overload." },
    { name: "Empagliflozin",   doseOptions: ["10 mg PO"], schedule: "once daily", rationale: "SGLT2 inhibitor in HF." },
    { name: "Nitroglycerin SL",doseOptions: ["0.4 mg SL"],schedule: "PRN angina", rationale: "Acute angina relief." },
    { name: "Amiodarone",      doseOptions: ["200 mg PO"],schedule: "once daily", rationale: "Antiarrhythmic (selected cases)." },
    { name: "Warfarin",        doseOptions: ["5 mg PO"],  schedule: "once daily", rationale: "Anticoagulation (INR-guided).", cautions: ["Bleeding"] },
    { name: "Sacubitril/valsartan", doseOptions: ["49/51 mg PO"], schedule: "twice daily", rationale: "ARNI for HFrEF." }
  ],
  "hypertension": [
    { name: "Amlodipine",      doseOptions: ["5 mg PO", "10 mg PO"], schedule: "once daily", rationale: "Calcium channel blocker." },
    { name: "Lisinopril",      doseOptions: ["10 mg PO", "20 mg PO"],schedule: "once daily", rationale: "ACE inhibitor." },
    { name: "Losartan",        doseOptions: ["50 mg PO"], schedule: "once daily", rationale: "ARB." },
    { name: "Hydrochlorothiazide", doseOptions: ["12.5 mg PO"], schedule: "once daily", rationale: "Thiazide diuretic." },
    { name: "Chlorthalidone",  doseOptions: ["25 mg PO"], schedule: "once daily", rationale: "Long-acting thiazide-like diuretic." },
    { name: "Metoprolol",      doseOptions: ["50 mg PO"], schedule: "twice daily", rationale: "Beta-blocker." },
    { name: "Carvedilol",      doseOptions: ["6.25 mg PO"],schedule: "twice daily", rationale: "Non-selective beta-blocker." },
    { name: "Spironolactone",  doseOptions: ["25 mg PO"], schedule: "once daily", rationale: "Resistant hypertension add-on." },
    { name: "Doxazosin",       doseOptions: ["2 mg PO"],  schedule: "at bedtime", rationale: "Alpha-blocker (selected cases)." },
    { name: "Aliskiren",       doseOptions: ["150 mg PO"],schedule: "once daily", rationale: "Direct renin inhibitor." },
    { name: "Atorvastatin",    doseOptions: ["20 mg PO"], schedule: "once daily", rationale: "ASCVD risk reduction." },
    { name: "Aspirin",         doseOptions: ["81 mg PO"], schedule: "once daily", rationale: "Secondary cardiovascular prevention (case-by-case)." }
  ],
  "kidney-disease": [
    { name: "Lisinopril",      doseOptions: ["10 mg PO"], schedule: "once daily", rationale: "ACE inhibitor for proteinuria." },
    { name: "Losartan",        doseOptions: ["50 mg PO"], schedule: "once daily", rationale: "ARB alternative." },
    { name: "Empagliflozin",   doseOptions: ["10 mg PO"], schedule: "once daily", rationale: "SGLT2 inhibitor for CKD progression." },
    { name: "Sevelamer",       doseOptions: ["800 mg PO"],schedule: "with meals", rationale: "Phosphate binder." },
    { name: "Calcitriol",      doseOptions: ["0.25 mcg PO"],schedule: "once daily", rationale: "Active vitamin D for CKD-MBD." },
    { name: "Erythropoietin",  doseOptions: ["50 units/kg SC"], schedule: "3x/week", rationale: "Anemia of CKD." },
    { name: "Furosemide",      doseOptions: ["40 mg PO"], schedule: "once daily", rationale: "Diuretic for volume control." },
    { name: "Sodium bicarbonate", doseOptions: ["650 mg PO"], schedule: "twice daily", rationale: "Metabolic acidosis correction." },
    { name: "Atorvastatin",    doseOptions: ["20 mg PO"], schedule: "once daily", rationale: "ASCVD risk reduction in CKD." },
    { name: "Allopurinol",     doseOptions: ["100 mg PO"],schedule: "once daily", rationale: "Hyperuricemia management." },
    { name: "Iron sucrose",    doseOptions: ["100 mg IV"], schedule: "weekly", rationale: "Iron repletion for renal anemia." },
    { name: "Pantoprazole",    doseOptions: ["40 mg PO"], schedule: "once daily", rationale: "Gastroprotection (selected cases)." }
  ],
  "stroke": [
    { name: "Aspirin",         doseOptions: ["81 mg PO"], schedule: "once daily", rationale: "Secondary prevention." },
    { name: "Clopidogrel",     doseOptions: ["75 mg PO"], schedule: "once daily", rationale: "Antiplatelet alternative." },
    { name: "Atorvastatin",    doseOptions: ["80 mg PO"], schedule: "once daily", rationale: "High-intensity statin post-stroke." },
    { name: "Apixaban",        doseOptions: ["5 mg PO"],  schedule: "twice daily", rationale: "DOAC for AFib-related stroke." },
    { name: "Warfarin",        doseOptions: ["5 mg PO"],  schedule: "once daily", rationale: "Alternative anticoagulant.", cautions: ["Bleeding"] },
    { name: "Lisinopril",      doseOptions: ["10 mg PO"], schedule: "once daily", rationale: "BP control after stroke." },
    { name: "Amlodipine",      doseOptions: ["5 mg PO"],  schedule: "once daily", rationale: "BP control." },
    { name: "Metformin",       doseOptions: ["500 mg PO"],schedule: "twice daily", rationale: "Diabetes management to reduce recurrent stroke risk." },
    { name: "Sertraline",      doseOptions: ["50 mg PO"], schedule: "once daily", rationale: "Post-stroke depression." },
    { name: "Gabapentin",      doseOptions: ["300 mg PO"],schedule: "three times daily", rationale: "Neuropathic pain." },
    { name: "Levetiracetam",   doseOptions: ["500 mg PO"],schedule: "twice daily", rationale: "Post-stroke seizure prophylaxis (case-by-case)." },
    { name: "Pantoprazole",    doseOptions: ["40 mg PO"], schedule: "once daily", rationale: "Gastroprotection on antiplatelets/anticoagulants." }
  ]
};

export type ExerciseTemplate = {
  name: string;
  description: string;
  frequency: string;
  intensity: "low" | "moderate" | "high";
  cautions?: string[];
};

/**
 * Per-disease exercise + yoga/pranayama programs. Sources: Hatha Yoga Pradipika, Gheranda Samhita,
 * Siva Samhita, Charaka Samhita, Sushruta Samhita, Vagbhata's Ashtanga Hridaya.
 */
export const EXERCISE_POOL: Record<string, ExerciseTemplate[]> = {
  "lung-cancer": [
    { name: "Diaphragmatic breathing",         description: "Slow nasal inhale 4s, hold 2s, exhale through pursed lips 6s.", frequency: "10 min, 3x/day", intensity: "low",      cautions: ["Stop if dyspneic at rest"] },
    { name: "Pursed-lip breathing walks",      description: "Short walks pacing 2 steps inhale, 4 steps exhale.",            frequency: "10-15 min, 2x/day", intensity: "low" },
    { name: "Seated upper-body stretches",     description: "Shoulder rolls, chest opener, side bends to expand the rib cage.", frequency: "5 min, 2x/day", intensity: "low" },
    { name: "Resistance band rows (light)",    description: "Open chest, strengthen scapular retractors to improve posture and breathing mechanics.", frequency: "2 sets x 10, 3x/week", intensity: "low", cautions: ["Avoid Valsalva"] },
    { name: "Stationary cycling (low load)",   description: "Aerobic conditioning while monitoring SpO2 and dyspnea.",       frequency: "10-20 min, 3-5x/week", intensity: "moderate", cautions: ["Stop if SpO2 < 88%"] },
    { name: "Mindful walking outdoors",        description: "Slow walking with attention to breath and surroundings.",        frequency: "20 min, daily as tolerated", intensity: "low" },
    { name: "Anulom Vilom Pranayama",          description: "Alternate nostril breathing — gentle lung strengthening without physical exertion (Hatha Yoga Pradipika Ch.2).", frequency: "10 min, 2x/day", intensity: "low" },
    { name: "Bhramari Pranayama (Humming Bee)", description: "Nasal humming vibration loosens secretions and reduces cancer-related anxiety.", frequency: "10 rounds, 2x/day", intensity: "low" }
  ],
  "breast-cancer": [
    { name: "Shoulder mobility (post-op)", description: "Gentle wall walks, pendulum swings to restore shoulder ROM.", frequency: "5 min, 3x/day", intensity: "low", cautions: ["Per surgeon clearance"] },
    { name: "Walking program",             description: "Low-impact aerobic activity to manage fatigue and lymphedema risk.", frequency: "20-30 min daily", intensity: "moderate" },
    { name: "Resistance training (light)", description: "Banded rows and presses to preserve lean mass.", frequency: "2-3 sets x 10, 2-3x/week", intensity: "moderate" },
    { name: "Yoga or pilates (modified)",  description: "Stress reduction and core/posture support.", frequency: "20-30 min, 2-3x/week", intensity: "low" },
    { name: "Gomukhasana (Cow Face Pose)", description: "Arm stretch restores ROM and lymphatic drainage post-mastectomy (Gheranda Samhita).", frequency: "Hold 30-60 sec each side, 2x", intensity: "low", cautions: ["Post-surgical clearance required"] },
    { name: "Sitali Pranayama (Cooling Breath)", description: "Inhale through rolled tongue to reduce treatment-related hot flashes and inflammation.", frequency: "10 rounds, 3x/day", intensity: "low" }
  ],
  "diabetes": [
    { name: "Brisk walking",          description: "Aerobic activity to improve glycemic control.",                    frequency: "30 min/day, 5x/week", intensity: "moderate" },
    { name: "Resistance training",    description: "Major muscle groups to improve insulin sensitivity.",              frequency: "2-3 sets x 10-12, 2-3x/week", intensity: "moderate" },
    { name: "Cycling or swimming",    description: "Low-impact aerobic alternatives.",                                  frequency: "30 min, 3-5x/week", intensity: "moderate" },
    { name: "Post-meal walks",        description: "10-minute walks after meals to blunt glucose spikes.",              frequency: "After each main meal", intensity: "low" },
    { name: "Mobility / stretching",  description: "Daily mobility for foot care and circulation.",                     frequency: "10 min daily", intensity: "low", cautions: ["Inspect feet daily"] },
    { name: "Mandukasana (Frog Pose)", description: "Press navel with fists while bending forward — stimulates pancreatic secretion (Charaka Samhita).", frequency: "Hold 30 sec, 3-5 reps", intensity: "low", cautions: ["Avoid in acute abdominal pain"] },
    { name: "Paschimottanasana (Forward Fold)", description: "Full forward bend massages abdominal organs and improves insulin sensitivity.", frequency: "Hold 30-60 sec, 3 reps", intensity: "low" },
    { name: "Kapalabhati Pranayama", description: "Rhythmic abdominal pumping energizes the pancreas and supports glucose metabolism (Hatha Yoga Pradipika).", frequency: "50 pumps, 2-3 rounds daily", intensity: "moderate", cautions: ["Avoid if BP > 160 systolic"] }
  ],
  "heart-disease": [
    { name: "Cardiac-rehab walking",  description: "Supervised walking to build aerobic capacity.",            frequency: "30 min, 3-5x/week", intensity: "moderate", cautions: ["Stop if chest pain"] },
    { name: "Light cycling",          description: "Stationary bike at conversational effort.",               frequency: "20-30 min, 3x/week", intensity: "moderate" },
    { name: "Resistance training",    description: "Light weights with controlled breathing.",                 frequency: "2 sets x 10, 2x/week", intensity: "low",      cautions: ["Avoid Valsalva"] },
    { name: "Bhramari Pranayama (Humming Bee Breath)", description: "Nasal humming reduces heart rate, blood pressure, and cardiac stress hormones (Hatha Yoga Pradipika).", frequency: "10 rounds, 2-3x/day", intensity: "low" },
    { name: "Anulom Vilom Pranayama", description: "Alternate nostril breathing balances autonomic nervous system and lowers BP (Siva Samhita).", frequency: "15 min, 2x/day", intensity: "low" },
    { name: "Shavasana (Corpse Pose)", description: "Complete conscious relaxation for post-exercise recovery and systemic stress relief.", frequency: "15-20 min daily", intensity: "low" }
  ],
  "hypertension": [
    { name: "Aerobic exercise",       description: "Walking, cycling, swimming.",                              frequency: "30 min, 5x/week",   intensity: "moderate" },
    { name: "Isometric handgrip",     description: "4 x 2-min handgrip holds at 30% MVC.",                     frequency: "3x/week",            intensity: "moderate" },
    { name: "Resistance training",    description: "Light-to-moderate full-body resistance.",                   frequency: "2-3x/week",          intensity: "moderate" },
    { name: "Shavasana (Corpse Pose)", description: "Complete relaxation reduces sympathetic tone and systolic blood pressure.", frequency: "20 min, 2x/day", intensity: "low" },
    { name: "Nadi Shodhana Pranayama", description: "Alternate nostril breathing — most studied breath for lowering hypertension (Gheranda Samhita Ch.5).", frequency: "15 min, 2x/day", intensity: "low" },
    { name: "Sitali Pranayama (Cooling Breath)", description: "Inhale through rolled tongue cools the body and calms the nervous system.", frequency: "10 rounds, 2x/day", intensity: "low" }
  ],
  "kidney-disease": [
    { name: "Low-impact aerobic",     description: "Walking or stationary cycling.",                            frequency: "20-30 min, 3-5x/week", intensity: "low" },
    { name: "Resistance training",    description: "Bodyweight or banded resistance.",                          frequency: "2-3x/week",            intensity: "low" },
    { name: "Balance work",           description: "Single-leg stands, tandem walks for fall prevention.",      frequency: "10 min, 3x/week",      intensity: "low" },
    { name: "Pawanmuktasana (Wind-Relieving Pose)", description: "Supine knee-to-chest gently massages kidneys and reduces lower-back tension (Sushruta Samhita).", frequency: "Hold 30 sec each side, 2x", intensity: "low" },
    { name: "Ardha Matsyendrasana (Half Spinal Twist)", description: "Seated twist stimulates kidney function and detoxification pathways.", frequency: "Hold 30 sec each side, 2x", intensity: "low" },
    { name: "Sheetali Pranayama", description: "Cooling breath reduces inflammation and oxidative stress in the kidneys.", frequency: "10 rounds, 2x/day", intensity: "low", cautions: ["Modify with Sheetkari if sinusitis present"] }
  ],
  "stroke": [
    { name: "Task-specific gait practice", description: "Repetitive stepping drills with assistance as needed.", frequency: "30 min, 5x/week", intensity: "moderate" },
    { name: "Upper-extremity reaching",    description: "Reach-grasp-release drills for fine motor recovery.",   frequency: "20 min, daily", intensity: "low" },
    { name: "Balance training",            description: "Sit-to-stand and tandem stance for fall prevention.",   frequency: "15 min, 5x/week", intensity: "low" },
    { name: "Aerobic conditioning",        description: "Recumbent bike to rebuild endurance.",                  frequency: "20 min, 3x/week", intensity: "moderate" },
    { name: "Nadi Shodhana Pranayama", description: "Re-balances hemispheric brain activity and reduces secondary stroke risk (Siva Samhita).", frequency: "15 min, 2x/day", intensity: "low" },
    { name: "Yoga Nidra (Yogic Sleep)", description: "Guided deep relaxation for neurological recovery and post-stroke depression management.", frequency: "30-45 min daily", intensity: "low" }
  ],
  "parkinsons": [
    { name: "Big-amplitude movement (LSVT BIG style)", description: "Large, exaggerated movements to counter bradykinesia.", frequency: "30 min, 4x/week", intensity: "moderate" },
    { name: "Boxing-style training",       description: "Footwork drills and pad work for agility.",               frequency: "45 min, 2x/week", intensity: "moderate" },
    { name: "Tai chi",                     description: "Slow flowing movements for balance.",                       frequency: "30 min, 2-3x/week", intensity: "low" },
    { name: "Tadasana (Mountain Pose)", description: "Standing postural alignment for proprioception and freeze-of-gait prevention (Goraksha Paddhati).", frequency: "Hold 60 sec, 3x/day", intensity: "low" },
    { name: "Nadi Shodhana Pranayama", description: "Alternate nostril breathing to calm tremors and reduce anxiety associated with Parkinson's.", frequency: "10 min, 2x/day", intensity: "low" },
    { name: "Stretching",                  description: "Daily ROM for hips, shoulders, neck.",                      frequency: "15 min daily", intensity: "low" }
  ],
  "alzheimers": [
    { name: "Daily walks",            description: "Outdoor walks with a caregiver for routine and safety.", frequency: "20-30 min daily", intensity: "low" },
    { name: "Music + movement",       description: "Familiar music with light dance/sway for mood and engagement.", frequency: "15 min, 5x/week", intensity: "low" },
    { name: "Chair-based exercises",  description: "Seated leg lifts and arm raises.",                          frequency: "10 min, 2x/day",  intensity: "low" },
    { name: "Cognitive games",        description: "Puzzles or memory cards for engagement.",                   frequency: "20 min daily",     intensity: "low" },
    { name: "Brahma Mudra (Four-direction Head Movement)", description: "Slow head rotations in all directions increase cerebral blood flow (Yoga Sutras of Patanjali).", frequency: "5 min, 2x/day", intensity: "low" },
    { name: "Bhramari Pranayama (Humming Bee)", description: "Vagus nerve stimulation via humming — reduces neuroinflammation linked to amyloid accumulation.", frequency: "10 rounds, 2x/day", intensity: "low" }
  ],
  "sleep-apnea": [
    { name: "Aerobic exercise",       description: "Walking or cycling to improve sleep quality.",        frequency: "30 min, 5x/week",   intensity: "moderate" },
    { name: "Oropharyngeal exercises",description: "Tongue press, soft palate exercises.",                 frequency: "10 min, 2x/day",     intensity: "low" },
    { name: "Side-sleep training",    description: "Positional therapy with side-sleep aids.",             frequency: "Nightly",            intensity: "low" },
    { name: "Ujjayi Pranayama (Ocean Breath)", description: "Trains upper-airway muscles to remain open during sleep, reducing apneic episodes (Gheranda Samhita).", frequency: "15 min before bedtime", intensity: "low" },
    { name: "Nadi Shodhana Pranayama", description: "Alternate nostril breathing reduces sympathetic activation before sleep.", frequency: "10 min before bedtime", intensity: "low" },
    { name: "Suptabaddhakonasana (Reclining Butterfly)", description: "Supported chest opening that optimizes airway anatomy and calms the mind before sleep.", frequency: "10-15 min before bed", intensity: "low" }
  ],
  "liver-disease": [
    { name: "Dhanurasana (Bow Pose)", description: "Lying back-bend massages the liver and stimulates digestive fire (Charaka Samhita).", frequency: "Hold 3-5 breaths, 2-3 reps", intensity: "moderate", cautions: ["Avoid in acute hepatitis or severe ascites"] },
    { name: "Ardha Matsyendrasana (Half Spinal Twist)", description: "Seated spinal twist that compresses and releases the liver, promoting detoxification.", frequency: "Hold 30 sec each side, 2x", intensity: "low" },
    { name: "Kapalbhati Pranayama", description: "Forced rhythmic exhalation stimulates agni (digestive fire) and liver function.", frequency: "50-100 pumps, 2 rounds daily", intensity: "moderate", cautions: ["Avoid in hernia; reduce if hypertensive"] },
    { name: "Pawanmuktasana (Wind-Relieving)", description: "Supine knee-to-chest compresses abdomen and stimulates liver and bowel.", frequency: "Hold 30 sec each side, 2x", intensity: "low" },
    { name: "Gentle walking", description: "Daily walks to improve metabolism, reduce hepatic fat, and support NAFLD management.", frequency: "30 min daily", intensity: "low" }
  ],
  "tuberculosis": [
    { name: "Ujjayi Pranayama (Ocean Breath)", description: "Slow nasal breathing with gentle throat constriction builds respiratory capacity (Hatha Yoga Pradipika Ch.2).", frequency: "10 min, 2x/day", intensity: "low" },
    { name: "Anulom Vilom Pranayama", description: "Alternate nostril breathing purifies the lungs and calms the nervous system.", frequency: "10 min, 2x/day", intensity: "low" },
    { name: "Viparita Karani (Legs-up-the-Wall)", description: "Restorative inversion promoting lymph drainage and immune support.", frequency: "10-15 min daily", intensity: "low" },
    { name: "Surya Namaskar — Gentle (3 rounds)", description: "Slow modified sun salutation to rebuild endurance during recovery.", frequency: "3-5 rounds in morning", intensity: "low", cautions: ["Reduce if active fever or extreme fatigue"] },
    { name: "Shatkarma breathing", description: "Controlled diaphragmatic breathing with extended exhale for respiratory cleansing.", frequency: "10 min, 2x/day", intensity: "low" }
  ],
  "pneumonia": [
    { name: "Bhastrika Pranayama (Bellows Breath)", description: "Forceful inhalation and exhalation oxygenates lungs and aids secretion clearance (Gheranda Samhita).", frequency: "Start 10 rounds, 2x/day", intensity: "moderate", cautions: ["Stop if dizzy; avoid during active fever"] },
    { name: "Anulom Vilom Pranayama", description: "Alternate nostril breathing improves lung capacity and balances prana flow.", frequency: "10 min, 2x/day", intensity: "low" },
    { name: "Matsyasana (Fish Pose)", description: "Opens the chest and throat, promotes lung expansion and postural drainage.", frequency: "Hold 20-30 sec, 2-3 reps", intensity: "low", cautions: ["Support neck with blanket"] },
    { name: "Postural drainage positions", description: "Side-lying yoga variants combined with breath to assist mucus clearance.", frequency: "10-15 min, 2-3x/day", intensity: "low" },
    { name: "Gentle walking", description: "Short supervised walks to maintain circulation and lung function during recovery.", frequency: "5-10 min, as tolerated", intensity: "low" }
  ],
  "covid-19": [
    { name: "Anulom Vilom Pranayama", description: "Alternate nostril breathing for lung recovery and nervous system rebalancing (Siva Samhita).", frequency: "15 min, 2x/day", intensity: "low" },
    { name: "Bhramari Pranayama (Humming Bee Breath)", description: "Nasal humming vibration reduces neuroinflammation and post-COVID anxiety.", frequency: "10 rounds, 2-3x/day", intensity: "low" },
    { name: "Ardha Matsyendrasana", description: "Gentle spinal twist improves circulation and digestive recovery post-COVID.", frequency: "Hold 20 sec each side, 2x", intensity: "low" },
    { name: "Proning exercise", description: "Lie face-down 30 min to improve oxygen saturation during acute recovery.", frequency: "3-4 sessions daily during acute phase", intensity: "low" },
    { name: "Shavasana (Corpse Pose)", description: "Full-body conscious relaxation for post-COVID fatigue syndrome and breathwork.", frequency: "20-30 min daily", intensity: "low" }
  ],
  "brain-tumor": [
    { name: "Shavasana (Corpse Pose)", description: "Complete conscious relaxation — reduces ICP-related symptoms and anxiety (Hatha Yoga Pradipika).", frequency: "20-30 min, 2x/day", intensity: "low", cautions: ["No inversions; keep head above heart"] },
    { name: "Nadi Shodhana Pranayama", description: "Alternate nostril breathing calms the nervous system without raising intracranial pressure.", frequency: "10-15 min, 2x/day", intensity: "low" },
    { name: "Yoga Nidra (Yogic Sleep)", description: "Guided deep relaxation audio for pain management and psychological wellbeing during treatment.", frequency: "30-45 min daily", intensity: "low" },
    { name: "Gentle supervised walking", description: "Short walks for mental clarity, circulation, and grounding.", frequency: "15-20 min daily", intensity: "low", cautions: ["Supervised; fall prevention"] },
    { name: "Seated mindfulness meditation", description: "Breath-focused awareness to reduce anxiety and cognitive overload.", frequency: "15 min, 2x/day", intensity: "low" }
  ],
  "skin-cancer": [
    { name: "Viparita Karani (Legs-up-the-Wall)", description: "Restorative inversion reduces systemic inflammation and supports immune function.", frequency: "15 min daily", intensity: "low" },
    { name: "Sarvangasana (Supported Shoulder Stand)", description: "Gentle inversion stimulates thyroid and lymphatic drainage.", frequency: "Hold 30-60 sec with support", intensity: "moderate", cautions: ["Avoid if radiation recently applied to neck"] },
    { name: "Sitali Pranayama (Cooling Breath)", description: "Inhaling through rolled tongue cools the body and reduces post-radiation inflammation (Hatha Yoga Pradipika).", frequency: "10 rounds, 2x/day", intensity: "low" },
    { name: "Walking (UV-protected)", description: "Morning or evening walks with SPF 50+ sun protection to maintain mood and immunity.", frequency: "30 min (avoid noon sun)", intensity: "low" },
    { name: "Shavasana", description: "Full conscious relaxation for stress reduction during treatment phases.", frequency: "20 min daily", intensity: "low" }
  ],
  "diabetic-retinopathy": [
    { name: "Trataka (Candle Gazing)", description: "Fixed-gaze practice strengthens ciliary muscles and improves ocular circulation (Siva Samhita).", frequency: "5-10 min daily", intensity: "low", cautions: ["Consult ophthalmologist first; avoid in active retinal bleeding"] },
    { name: "Palming (Eye Yoga)", description: "Rub palms to generate warmth, cup over closed eyes — relieves eye fatigue and improves circulation.", frequency: "5 min, 3-4x/day", intensity: "low" },
    { name: "Nadi Shodhana Pranayama", description: "Alternate nostril breathing balances nervous system and may reduce ocular pressure.", frequency: "15 min, 2x/day", intensity: "low" },
    { name: "Gentle walking", description: "Controls blood sugar — the primary driver of retinal vessel damage.", frequency: "30 min, 5x/week", intensity: "low" },
    { name: "Shavasana", description: "Full-body relaxation reduces systemic inflammation affecting retinal microvasculature.", frequency: "20 min daily", intensity: "low" }
  ],
  "glaucoma": [
    { name: "Shavasana (Corpse Pose)", description: "Complete relaxation reduces sympathetic tone that elevates intraocular pressure.", frequency: "20-30 min, 2x/day", intensity: "low" },
    { name: "Bhramari Pranayama (Humming Bee Breath)", description: "Humming vibration reduces stress hormones that drive IOP elevation (Gheranda Samhita).", frequency: "10 rounds, 2x/day", intensity: "low" },
    { name: "Makarasana (Crocodile Pose)", description: "Prone rest with gentle abdominal breathing reduces systemic and ocular stress.", frequency: "10-15 min daily", intensity: "low", cautions: ["Horizontal head position only — no inversions"] },
    { name: "Chair-based gentle movement", description: "Light seated aerobic movement to improve aqueous drainage without head lowering.", frequency: "20 min daily", intensity: "low" }
  ],
  "cataract": [
    { name: "Trataka (Candle Gazing)", description: "Sustained visual attention exercises the ciliary muscles and stimulates lens clarity (Hatha Yoga Pradipika).", frequency: "5-10 min daily", intensity: "low" },
    { name: "Chandra Namaskar (Moon Salutation)", description: "Gentle flowing sequence that promotes overall health without straining the eyes.", frequency: "5 rounds, morning or evening", intensity: "low" },
    { name: "Palming", description: "Warm-hand eye covering increases ocular circulation and reduces lens oxidative stress.", frequency: "5 min, 3-4x/day", intensity: "low" },
    { name: "Anulom Vilom Pranayama", description: "Balanced breathing improves systemic oxygenation and reduces oxidative stress on the crystalline lens.", frequency: "10 min, 2x/day", intensity: "low" },
    { name: "Gentle walking", description: "Cardiovascular health supports lens clarity by improving microcirculation.", frequency: "20-30 min daily", intensity: "low" }
  ],
  "bone-fracture": [
    { name: "Tadasana (Mountain Pose)", description: "Standing postural alignment distributes weight evenly and improves proprioception (Siva Samhita).", frequency: "Hold 60 sec, 3x/day", intensity: "low" },
    { name: "Vrikshasana (Tree Pose)", description: "Single-leg balance strengthens periosteum and stabilizing muscles around healing bone.", frequency: "Hold 30 sec each side, 3x", intensity: "low", cautions: ["Use wall support until balance improves"] },
    { name: "Ujjayi Pranayama (Ocean Breath)", description: "Slow ocean breath for pain management and cortisol reduction during fracture recovery.", frequency: "10-15 min, 2x/day", intensity: "low" },
    { name: "Gentle range-of-motion", description: "Joint circles and physiotherapy-guided mobilization within pain-free range.", frequency: "10 min, 2-3x/day", intensity: "low", cautions: ["Within pain-free range only"] },
    { name: "Resistance training (unaffected limbs)", description: "Maintain strength in uninvolved limbs to support overall recovery.", frequency: "3x/week", intensity: "moderate" }
  ]
};

export const GENERIC_EXERCISE_POOL: ExerciseTemplate[] = [
  { name: "Walking program",        description: "Low-impact aerobic walks at a conversational pace.", frequency: "20-30 min, 5x/week", intensity: "moderate" },
  { name: "Strength basics",        description: "Sit-to-stands, wall push-ups, banded rows.",          frequency: "2-3 sets x 10, 2-3x/week", intensity: "low" },
  { name: "Mobility & stretching",  description: "Full-body stretches focused on hips, shoulders, neck.", frequency: "10 min daily", intensity: "low" },
  { name: "Anulom Vilom Pranayama", description: "Alternate nostril breathing for balance, calm, and stress reduction.", frequency: "10 min, 2x/day", intensity: "low" },
  { name: "Shavasana (Corpse Pose)", description: "Full conscious relaxation — foundation of all yoga-based healing.", frequency: "15-20 min daily", intensity: "low" }
];

/**
 * A child's activity, by age group. Sources: WHO guidelines on physical
 * activity, sedentary behaviour and sleep for children under 5 years of age
 * (2019) and WHO guidelines on physical activity and sedentary behaviour (2020,
 * ages 5 to 17). No adult exercise prescription and no yoga breathing
 * technique: forceful breathing such as Kapalabhati is not for children.
 */
const ACTIVITY_INFANT: ExerciseTemplate[] = [
  { name: "Tummy time", description: "While awake and watched, lay the baby on the tummy to strengthen the neck, shoulders and back (WHO 2019).", frequency: "At least 30 minutes a day in short spells, building up from a few minutes", intensity: "low", cautions: ["Always supervised", "Put the baby to sleep on the back, never on the tummy"] },
  { name: "Floor play", description: "Interactive play on a safe floor: reaching, rolling, kicking and grasping (WHO 2019).", frequency: "Several times a day", intensity: "low" },
  { name: "Talking, singing and reading together", description: "Face-to-face time while the baby is calm and alert supports development; no screen time under 1 year (WHO 2019).", frequency: "Every day", intensity: "low" },
  { name: "Good sleep", description: "Plenty of sleep, naps included: 14 to 17 hours a day up to 3 months, 12 to 16 hours from 4 to 11 months (WHO 2019).", frequency: "Every day", intensity: "low" }
];
const ACTIVITY_UNDER_5: ExerciseTemplate[] = [
  { name: "Active play", description: "Physical activity of any intensity spread through the day: crawling, walking, climbing, ball play; for ages 3 to 4, at least 60 minutes of it energetic (WHO 2019).", frequency: "At least 180 minutes a day in total", intensity: "moderate", cautions: ["Follow the paediatrician's advice for the child's condition"] },
  { name: "Less sitting still", description: "Not restrained for more than 1 hour at a time (pram, high chair); no screen time under 2 years and at most 1 hour a day from 2 to 4 (WHO 2019).", frequency: "Every day", intensity: "low" },
  { name: "Good sleep", description: "Regular sleep and wake times: 11 to 14 hours a day from 1 to 2 years, 10 to 13 hours from 3 to 4, naps included (WHO 2019).", frequency: "Every day", intensity: "low" }
];
const ACTIVITY_5_TO_17: ExerciseTemplate[] = [
  { name: "Active play and sport", description: "Moderate to vigorous activity, mostly aerobic: running games, cycling, swimming, dance, team sport (WHO 2020).", frequency: "An average of 60 minutes a day", intensity: "moderate", cautions: ["Follow the paediatrician's advice for the child's condition"] },
  { name: "Strong muscles and bones", description: "Vigorous activity and play that strengthens muscles and bones: climbing, jumping, skipping (WHO 2020).", frequency: "At least 3 days a week", intensity: "moderate" },
  { name: "Less screen time", description: "Limit time sitting still, especially recreational screen time (WHO 2020).", frequency: "Every day", intensity: "low" }
];

/** Which WHO activity plan applies: under 1 year, 1 to 4 years (WHO 2019), or 5 to 17 years (WHO 2020). */
export type ChildActivityGroup = "under-1" | "1-to-4" | "5-to-17";

export function childActivityGroup(ageYears: number): ChildActivityGroup {
  if (ageYears < 1) return "under-1";
  return ageYears < 5 ? "1-to-4" : "5-to-17";
}

export const CHILD_ACTIVITY: Record<ChildActivityGroup, ExerciseTemplate[]> = {
  "under-1": ACTIVITY_INFANT,
  "1-to-4": ACTIVITY_UNDER_5,
  "5-to-17": ACTIVITY_5_TO_17
};

/** Affirmations for the parent or caregiver of a child. */
export const CAREGIVER_AFFIRMATIONS = [
  { theme: "presence", statement: "I can care for my child one day at a time." },
  { theme: "support", statement: "Asking the paediatrician questions is part of good care." },
  { theme: "trust", statement: "I trust the care team and share what I notice about my child." },
  { theme: "rest", statement: "Looking after myself helps me look after my child." }
];

export const GENERIC_AFFIRMATIONS = [
  { theme: "presence",     statement: "I take this one breath, one moment at a time." },
  { theme: "agency",       statement: "I am an active participant in my own care, not a passive observer." },
  { theme: "support",      statement: "I let trusted people walk beside me on this path." },
  { theme: "compassion",   statement: "I extend the same kindness to myself that I would to a dear friend." },
  { theme: "hope",         statement: "Healing is not linear; small steps still count." },
  { theme: "rest",         statement: "Resting is part of getting better, not the opposite of it." },
  { theme: "trust",        statement: "I trust the team and the process even when it is hard." },
  { theme: "celebration",  statement: "I notice and celebrate every small improvement." }
];

/**
 * Per-disease affirmations enriched with Vedic wisdom from yoga scriptures.
 * Sources: Yoga Sutras of Patanjali, Hatha Yoga Pradipika, Gheranda Samhita, Bhagavad Gita.
 */
export const AFFIRMATION_POOL: Record<string, { theme: string; statement: string }[]> = {
  "lung-cancer": [
    { theme: "Breath",       statement: "Each breath I take is a gentle act of healing — prana flows where attention goes." },
    { theme: "Strength",     statement: "My body has carried me this far; I trust it to keep showing up." },
    { theme: "Support",      statement: "I let my care team and loved ones share this load with me." },
    { theme: "Presence",     statement: "Today I focus on this hour, not the whole journey." },
    { theme: "Agency",       statement: "I make informed choices and ask the questions I need to ask." },
    { theme: "Rest",         statement: "Rest is treatment too; I let myself slow down without guilt." },
    { theme: "Hope",         statement: "Hope and realism can live in me at the same time." },
    { theme: "Celebration",  statement: "I notice every small win — a steady walk, a calm night, a clear scan." }
  ],
  "breast-cancer": [
    { theme: "Wholeness",  statement: "I am whole regardless of what changes my body goes through." },
    { theme: "Support",    statement: "I am surrounded by people who want me to thrive." },
    { theme: "Courage",    statement: "Brave is something I get to be in small daily ways." },
    { theme: "Rest",       statement: "Sleep and slow days are part of my recovery, not detours from it." },
    { theme: "Sitali",     statement: "Like the cooling breath, I release heat — fear has no home in a calm body." }
  ],
  "diabetes": [
    { theme: "Agency",       statement: "I make one healthy choice at a time, and they add up." },
    { theme: "Compassion",   statement: "A tough number is information, not a verdict on me." },
    { theme: "Consistency",  statement: "Small consistent actions outperform perfect ones." },
    { theme: "Hope",         statement: "My health is something I can keep building, day by day." },
    { theme: "Agni",         statement: "I tend my inner fire with food and movement — Kapalabhati stokes what medicines support." }
  ],
  "heart-disease": [
    { theme: "Calm",       statement: "My heart responds well to calm breathing and gentle movement." },
    { theme: "Rhythm",     statement: "I create a daily rhythm my body can rely on — steady as a heartbeat." },
    { theme: "Support",    statement: "Asking for help is part of how I take care of myself." },
    { theme: "Prana",      statement: "With Anulom Vilom, I breathe balance into every chamber of my heart." }
  ],
  "hypertension": [
    { theme: "Shanti",     statement: "Shanti (peace) begins in my breath; with each exhale I release pressure." },
    { theme: "Stillness",  statement: "I return to stillness — the ground state where healing begins." },
    { theme: "Pranayama",  statement: "Nadi Shodhana is my daily medicine — free, accessible, always with me." },
    { theme: "Sitali",     statement: "The cooling breath reminds me: I can lower my temperature, my pressure, my anxiety." }
  ],
  "kidney-disease": [
    { theme: "Jala",       statement: "Jala tattva — the water element — flows through me, purifying as it goes." },
    { theme: "Saucha",     statement: "Saucha (cleanliness) is my daily practice — I nourish my kidneys with clean food and water." },
    { theme: "Patience",   statement: "Each small healing step honors the intelligence of my body." },
    { theme: "Flow",       statement: "Like water finding its path, I adapt and keep moving forward." }
  ],
  "liver-disease": [
    { theme: "Agni",       statement: "Agni (digestive fire) is renewed when I eat with intention and rest with gratitude." },
    { theme: "Courage",    statement: "The liver is the seat of courage — I face each day with steady resolve." },
    { theme: "Release",    statement: "I release what no longer serves me, just as the liver processes what the body doesn't need." },
    { theme: "Renewal",    statement: "The liver regenerates — I believe in my body's capacity to renew itself." }
  ],
  "tuberculosis": [
    { theme: "Prana",      statement: "Prana fills my lungs with each breath — I am renewed with every cycle." },
    { theme: "Immunity",   statement: "My immune system is intelligent; I support it with rest, nourishment, and breath." },
    { theme: "Patience",   statement: "Recovery is a journey I walk one breath at a time — Ujjayi keeps me present." },
    { theme: "Resilience", statement: "Like the ancient texts say: where prana flows freely, disease cannot take root." }
  ],
  "pneumonia": [
    { theme: "Clearing",   statement: "My lungs are clearing; I breathe in healing with every gentle inhale." },
    { theme: "Rest",       statement: "Rest and nourishment are the two wings that carry me back to health." },
    { theme: "Prana",      statement: "Bhastrika stokes the inner fire that burns away what shouldn't be there." },
    { theme: "Expansion",  statement: "With each breath I take, I reclaim space in my lungs and in my life." }
  ],
  "covid-19": [
    { theme: "Prana",      statement: "Prana — life force — moves through me, restoring what was depleted." },
    { theme: "Rebuilding", statement: "I am rebuilding, layer by layer, breath by breath." },
    { theme: "Patience",   statement: "Patience is my medicine; I allow healing to unfold in its own time." },
    { theme: "Bhramari",   statement: "The humming bee breath is my daily reset — calm in, calm out." }
  ],
  "brain-tumor": [
    { theme: "Awareness",  statement: "The mind is vaster than any diagnosis; stillness reveals my deepest strength." },
    { theme: "Yoga Nidra", statement: "Yoga Nidra calms the nervous system and creates space for my body to heal." },
    { theme: "Identity",   statement: "I am not defined by what is happening in my body — I am the awareness that watches." },
    { theme: "Presence",   statement: "This breath, this moment — I am here, and that is enough." }
  ],
  "skin-cancer": [
    { theme: "Protection", statement: "My skin is renewed daily; I protect it with mindful care and gratitude." },
    { theme: "Cooling",    statement: "Like Sitali pranayama, I breathe in cool clarity and breathe out fear." },
    { theme: "Consistency",statement: "I move toward health with consistency, one sun-protected walk at a time." },
    { theme: "Resilience", statement: "My body has strength and wisdom — I work with it, not against it." }
  ],
  "diabetic-retinopathy": [
    { theme: "Trataka",    statement: "My eyes receive focused care — Trataka teaches me to see with intention." },
    { theme: "Control",    statement: "By managing blood sugar with discipline, I protect the windows of my soul." },
    { theme: "Clarity",    statement: "Palming warms my eyes with kindness — gentle care every day adds up." },
    { theme: "Vigilance",  statement: "Each HbA1c check is an act of self-love, not a verdict." }
  ],
  "glaucoma": [
    { theme: "Release",    statement: "I release the pressure I hold internally — breath by breath, it eases." },
    { theme: "Shavasana",  statement: "Shavasana calms the optic nerves; I rest fully and trust the process." },
    { theme: "Bhramari",   statement: "The humming bee breath is my pressure valve — I use it daily." },
    { theme: "Stillness",  statement: "In stillness, my body finds its balance — and so do my eyes." }
  ],
  "cataract": [
    { theme: "Clarity",    statement: "Clarity comes in layers — I am patient with the process of seeing more clearly." },
    { theme: "Palming",    statement: "Palming warms my eyes; these small acts of care accumulate into healing." },
    { theme: "Trataka",    statement: "My gaze, focused and steady, trains the muscles behind my sight." },
    { theme: "Hope",       statement: "Modern medicine and ancient yoga work together to restore my vision." }
  ],
  "bone-fracture": [
    { theme: "Healing",    statement: "My bones are living tissue — they heal, and I support that healing every day." },
    { theme: "Patience",   statement: "Patience builds strength; I move gently and trust the process of recovery." },
    { theme: "Tadasana",   statement: "Mountain pose reminds me: I am rooted, stable, and growing stronger." },
    { theme: "Ujjayi",     statement: "The ocean breath keeps me steady when the discomfort tries to rush me." }
  ],
  "sleep-apnea": [
    { theme: "Sleep",      statement: "Sleep is sacred medicine; I honor it by preparing well each evening." },
    { theme: "Ujjayi",     statement: "My breath is my anchor; Ujjayi trains me to breathe more fully and freely." },
    { theme: "Rest",       statement: "I create the conditions for deep rest — and then I let myself rest deeply." },
    { theme: "Suptabaddha",statement: "The reclining butterfly opens my chest, my heart, and my airway each night." }
  ],
  "parkinsons": [
    { theme: "Intention",  statement: "Each intentional movement is a message to my nervous system: I am here." },
    { theme: "BIG",        statement: "I move with big energy and big intention — Parkinson's does not have the last word." },
    { theme: "Tadasana",   statement: "Mountain pose is my morning affirmation: I am upright, rooted, and present." },
    { theme: "Breath",     statement: "Nadi Shodhana calms the tremor within — the nervous system listens to the breath." }
  ],
  "stroke": [
    { theme: "Patience",   statement: "Recovery is slow, and slow is still moving forward." },
    { theme: "Agency",     statement: "Every rep, every step, every word — they all count toward my comeback." },
    { theme: "Support",    statement: "My therapists and family are partners in this journey." },
    { theme: "Nadi",       statement: "Nadi Shodhana re-balances both hemispheres — I breathe my way back to wholeness." }
  ],
  "alzheimers": [
    { theme: "Presence",   statement: "I cherish this moment exactly as it is." },
    { theme: "Love",       statement: "I am loved for who I am, not for what I remember." },
    { theme: "Routine",    statement: "Familiar routines are a kind of safety I get to enjoy." },
    { theme: "Brahma",     statement: "Brahma Mudra brings gentle blood flow to my mind — I move with care and joy." }
  ]
};

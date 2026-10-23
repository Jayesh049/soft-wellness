/**
 * Element-level nutrition: for every lab result (an organ-panel `elementKey` and its direction),
 * why it is low or high, how much diet can help (the help level and its source), the foods that
 * fit it, the go-easy list, one doctor line and the questions to ask. nutritionForElement is the
 * one resolution function every surface calls (journal, Lab results, /care/foods,
 * /care/elements, Body Health Lab, the organ steps, the consult share), with the same report
 * context, so a result shows the same foods, help level and doctor line everywhere.
 *
 * Content, first cut of the data contract (DESIGN 2026-10-23, section 9 step 1):
 *  - today's entries keep their foods, with the help level of Appendix A and the doctor line and
 *    questions of the evidence audit (LEGACY_FIX with LEGACY_META);
 *  - results that had no foods (the old "treated medically" note) and results with no entry of
 *    their own get the evidence entry of Appendix A (EVIDENCE_FIX);
 *  - the hormone results show the evidence entry to a woman, and a sex-neutral or male version
 *    otherwise (decision A12).
 * The content port (DESIGN 4.2) replaces LEGACY_FIX and LEGACY_META with the evidence content.
 *
 * Educational only. With the report context, every answer passes the safety pipeline of
 * nutrition-context.ts (milk only under 6 months; no honey, whole nuts, tea, alcohol or herbal
 * preparations below their ages; pregnancy, kidney, potassium, sodium, iron, warfarin, diabetes
 * and Veg only rules) and is never an empty list.
 */
import type { FoodItem, FoodRole, FoodTag, HelpInfo, HelpLevel } from "./nutrition-kb";
import type { ReportPatient } from "./types";
import { applyContext, contextFromPatient, type NutritionContext } from "./nutrition-context";
import {
  B12,
  BALANCED,
  BALANCED_GOEASY,
  ELECTRO,
  FEMALE,
  FEMALE_GOEASY,
  FLUIDS,
  GE,
  HEART,
  HEART_GOEASY,
  HIGH_CA,
  HIGH_CA_GOEASY,
  HYPO,
  HYPO_GOEASY,
  IMMUNE,
  IMMUNE_GOEASY,
  INR,
  INR_GOEASY,
  IRON,
  IRON_GOEASY,
  IRON_OVER,
  IRON_OVER_GOEASY,
  KIDNEY,
  KIDNEY_GOEASY,
  LIPID,
  LIPID_GOEASY,
  LOW_COUNT_GOEASY,
  LUNG,
  LUNG_GOEASY,
  MALE,
  MALE_GOEASY,
  MALE_FERTILITY,
  MUSCLE,
  NA_LOW_GOEASY,
  PROTEIN,
  PROTEIN_GOEASY,
  REPRO,
  REPRO_GOEASY,
  SEMEN_SHARED_NOTE,
  SUGAR,
  SUGAR_GOEASY,
  THY_HYPER,
  THY_HYPER_GOEASY,
  THY_HYPO,
  THY_HYPO_GOEASY,
  ZINC,
  FOLATE,
  ORGAN_SYSTEM_NAME,
  organSupportFor
} from "./nutrition-bundles";

/* ── the data contract (DESIGN section 2) ─────────────────────────────────── */
/** The ONE doctor message of a result. The UI raises `urgency` to the analyzer's when that is higher. */
export type DoctorLine = { text: string; urgency?: "routine" | "soon" | "urgent" };

/** A version of an entry for one kind of patient or report, applied in this order (child last). */
export type FixVariant = "male" | "female" | "pregnancy" | "normalMotility" | "child";

/** The fields a version replaces; `doctor: null` removes the doctor line. */
export type FixPatch = Partial<Pick<ElementFix, "why" | "help" | "eat" | "goEasy" | "askDoctor" | "note" | "noteSources" | "sharedNote">> & {
  doctor?: DoctorLine | null;
};

export type ElementFix = {
  why: string;
  /** Required on every direction: the plain help level and its source. */
  help: HelpInfo;
  /** Never empty after resolution (the pipeline tops it up). */
  eat: FoodItem[];
  goEasy?: FoodItem[];
  /** The ONE doctor message; absent for "not a concern". */
  doctor?: DoctorLine;
  /** Questions, shown collapsed inside the same doctor box. */
  askDoctor?: string[];
  /** A diet note only, never a doctor instruction. */
  note?: string;
  /** The note's own sources (the statin and grapefruit line: FDA_GRAPEFRUIT). */
  noteSources?: string[];
  /** A note a body system shares (the semen 3-month note): shown once per group. */
  sharedNote?: string;
  sources?: string[];
  variants?: Partial<Record<FixVariant, FixPatch>>;
};

export type ElementFixSet = { low?: ElementFix; high?: ElementFix; maintain?: ElementFix };

/** A food as shown for this report: child wording applied, with the context notes (pregnancy, kidneys, warfarin). */
export type ResolvedFood = FoodItem & { contextNotes?: string[] };

/** A food removed for safety, with the plain reason (UI: "Left out for your safety"). */
export type LeftOut = {
  foodName: string;
  reason: "age" | "pregnancy" | "kidney" | "potassium" | "low-sodium" | "fluid-limit" | "iron" | "clash" | "diabetes";
  text: string;
  sourceRefs: string[];
};

export type ResolvedElementFix = Omit<ElementFix, "eat" | "goEasy" | "help" | "variants" | "sources"> & {
  direction: "low" | "high" | "maintain";
  /** Null only for the informational answer (no range, so no help chip). */
  help: HelpInfo | null;
  /** The "reported for information only" answer: no foods, no chip, no doctor line. */
  informational?: boolean;
  eat: ResolvedFood[];
  goEasy: ResolvedFood[];
  /** Help is "little effect" or "not a concern": the UI words the list as support for the body system. */
  supportOnly: boolean;
  leftOut: LeftOut[];
  /** Everyday foods of the body system were added to reach the minimum. */
  toppedUp: boolean;
  /** Egg and non-veg foods hidden by Veg only. */
  vegHidden: number;
  /** Set when fewer than 2 vegetarian foods remain with Veg only. */
  vegNote?: string;
  /** The one child note by age band (DESIGN 6.4), set under 18; the journal shows it once per page. */
  ageNote?: string;
  /** The versions applied, in order. */
  variants: FixVariant[];
  /** Plain lines from the report's context for this list: weak kidneys (D4), high iron stores (D3), an empty list. */
  warnings: string[];
  /** Every source id behind the answer (help level, note, foods). */
  sources: string[];
};

export type ElementStatusInput = "low" | "normal" | "high" | "abnormal" | "informational" | "not-found";

/** `ctx` wins over `patient`; without `ctx`, a context is built from the patient alone (no report rows). */
export type NutritionOptions = { ctx?: NutritionContext; vegOnly?: boolean; organSlug?: string };

/* ── helpers ──────────────────────────────────────────────────────────────── */
const H = (level: HelpLevel, sourceRefs: string[], text?: string): HelpInfo => ({ level, sourceRefs, ...(text ? { text } : {}) });
const pick = (bundle: FoodItem[], ...index: number[]): FoodItem[] => index.map((i) => bundle[i]).filter((f): f is FoodItem => Boolean(f));

/** Kebab-case id from a food name (the same rule as nutrition-bundles.ts, so shared foods share an id). */
function slugId(name: string): string {
  return name
    .split("(")[0]
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/^(.{1,48})-.*$/, (m, head: string) => (m.length > 48 ? head : m));
}

/* ── shared notes of the evidence (DESIGN 4.2): a body system shows each once ── */
const LIVER_SHARED_NOTE =
  "If the cause is fatty liver, losing 5 percent of body weight lowers liver fat and 7 to 10 percent lowers inflammation, with a Mediterranean-like diet and about 150 minutes of activity a week (EASL). If the cause is a virus or a medicine, food does not fix it.";
const KIDNEY_SHARED_NOTE =
  "KDIGO advises a mostly plant-based diet, fewer ultra-processed foods and under 2 g sodium (5 g salt) a day; adults with CKD G3 to G5 keep protein near 0.8 g per kg a day and avoid more than 1.3 g per kg; children are not protein-restricted; a renal dietitian sets potassium and phosphorus limits.";
const CHILD_KIDNEY_SHARED_NOTE =
  "Children with kidney disease are not put on a protein limit (KDIGO); the pediatric kidney team sets salt, potassium and phosphorus.";
const CHILD_LIVER_SHARED_NOTE = "For a child, the pediatrician sets any weight goal; the whole family eating the same healthy way helps.";
const CHILD_SUGAR_SHARED_NOTE = "For a child, the pediatrician sets the plan; healthy family meals and daily play help.";
const SUGAR_SHARED_NOTE =
  "If you are overweight, losing 5 to 7 percent of body weight improves blood sugar (ADA 5.12). Methi and karela are fine as vegetables; herb or spice supplements are not recommended for sugar (ADA 5.16). Medicines may still be needed.";
/** Non-motile or non-progressive high while total and progressive motility are in range (DESIGN 4.2). */
const NORMAL_MOTILITY: FixPatch = {
  help: H(
    "not-a-concern",
    ["EAU2025", "CLINICAL"],
    "Diet has little effect on this result; your total and progressive motility are in range, and those two are what the semen reference values judge, so on its own this is usually not a concern"
  ),
  doctor: null
};

/* ── generated from the evidence:diet audit (data-entries.cjs); the content port (DESIGN 4.2) replaces it ── */
const EVIDENCE_FIX: Record<string, ElementFixSet> = {
  "alt": {
    low: {
      why: "A low ALT is usually not a concern. Very low values are sometimes seen with low muscle mass or low vitamin B6.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: BALANCED,
      goEasy: BALANCED_GOEASY,
      askDoctor: ["Does this result need a repeat test, or is it fine as it is?"],
      note: "No diet change is needed for this result; these are everyday foods for the same body system."
    }
  },
  "ast": {
    low: {
      why: "A low AST is not a concern.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: BALANCED,
      goEasy: BALANCED_GOEASY,
      askDoctor: ["Does this result need a repeat test, or is it fine as it is?"],
      note: "No diet change is needed for this result; these are everyday foods for the same body system."
    }
  },
  "alp": {
    low: {
      why: "A low ALP is usually not a concern. Repeatedly low values can go with low zinc or magnesium, poor nutrition, an underactive thyroid or a rare bone disorder.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: ZINC,
      goEasy: BALANCED_GOEASY,
      askDoctor: ["Does this result need a repeat test, or is it fine as it is?"],
      note: "Show a repeatedly low ALP to your doctor; zinc-rich foods help only if zinc is low."
    }
  },
  "ggt": {
    low: {
      why: "A low GGT is not a concern.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: BALANCED,
      goEasy: BALANCED_GOEASY,
      askDoctor: ["Does this result need a repeat test, or is it fine as it is?"],
      note: "No diet change is needed for this result; these are everyday foods for the same body system."
    }
  },
  "bilirubin": {
    low: {
      why: "A low bilirubin is not a concern.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: BALANCED,
      goEasy: BALANCED_GOEASY,
      askDoctor: ["Does this result need a repeat test, or is it fine as it is?"],
      note: "No diet change is needed for this result; these are everyday foods for the same body system."
    }
  },
  "direct-bilirubin": {
    low: {
      why: "A low direct bilirubin is not a concern.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: BALANCED,
      goEasy: BALANCED_GOEASY,
      askDoctor: ["Does this result need a repeat test, or is it fine as it is?"],
      note: "No diet change is needed for this result; these are everyday foods for the same body system."
    }
  },
  "indirect-bilirubin": {
    low: {
      why: "A low indirect bilirubin is not a concern.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: BALANCED,
      goEasy: BALANCED_GOEASY,
      askDoctor: ["Does this result need a repeat test, or is it fine as it is?"],
      note: "No diet change is needed for this result; these are everyday foods for the same body system."
    }
  },
  "total-protein": {
    high: {
      why: "High total protein comes from dehydration or from high globulins, which rise with long-standing infection or inflammation and, rarely, a blood disorder such as myeloma.",
      help: H("little-effect", ["CLINICAL"]),
      eat: [...pick(FLUIDS, 0, 3), ...pick(BALANCED, 0, 2, 5)],
      goEasy: BALANCED_GOEASY,
      doctor: { text: "If it stays high when you are well hydrated, ask your doctor whether globulins need checking (protein electrophoresis).", urgency: "routine" },
      askDoctor: ["Does my globulin need checking?"]
    }
  },
  "creatinine": {
    low: {
      why: "Low creatinine usually reflects low muscle mass; it is normal in pregnancy and in children.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: MUSCLE,
      goEasy: BALANCED_GOEASY,
      askDoctor: ["Does this result need a repeat test, or is it fine as it is?"],
      note: "If you are losing weight or muscle, enough protein and activity help."
    }
  },
  "egfr": {
    high: {
      why: "A high eGFR is usually not a concern. It can be seen in early diabetes, pregnancy or with low muscle mass.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: BALANCED,
      goEasy: BALANCED_GOEASY,
      askDoctor: ["Does this result need a repeat test, or is it fine as it is?"],
      note: "No diet change is needed for this result; these are everyday foods for the same body system."
    }
  },
  "urea": {
    low: {
      why: "Low urea comes from a low-protein diet, pregnancy, drinking a lot of water or, less often, liver disease.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: PROTEIN,
      goEasy: PROTEIN_GOEASY,
      askDoctor: ["Does this result need a repeat test, or is it fine as it is?"],
      note: "If your diet is low in protein, dal, milk or eggs help."
    }
  },
  "bun": {
    high: {
      why: "High BUN comes from dehydration, a very high-protein diet, bleeding in the gut or reduced kidney clearance.",
      help: H("a-little", ["KDIGO2024","CLINICAL"]),
      eat: KIDNEY,
      goEasy: KIDNEY_GOEASY,
      doctor: { text: "Ask your doctor to read it with creatinine; black stools with a high BUN need urgent care.", urgency: "routine" },
      askDoctor: ["Is my creatinine also high?"],
      note: "Drinking enough and avoiding very high protein help if those are the cause.",
      sharedNote: KIDNEY_SHARED_NOTE,
      variants: { child: { sharedNote: CHILD_KIDNEY_SHARED_NOTE } }
    },
    low: {
      why: "Low BUN comes from a low-protein diet, pregnancy, drinking a lot of water or, less often, liver disease.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: PROTEIN,
      goEasy: PROTEIN_GOEASY,
      askDoctor: ["Does this result need a repeat test, or is it fine as it is?"],
      note: "If your diet is low in protein, dal, milk or eggs help."
    }
  },
  "uric-acid": {
    low: {
      why: "Low uric acid is rarely a problem; some medicines and rare kidney conditions cause it.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: BALANCED,
      goEasy: BALANCED_GOEASY,
      askDoctor: ["Does this result need a repeat test, or is it fine as it is?"],
      note: "No diet change is needed for this result; these are everyday foods for the same body system."
    }
  },
  "chloride": {
    low: {
      why: "Chloride moves with sodium and with the body's acid balance; a low chloride usually follows vomiting or water pills.",
      help: H("little-effect", ["CLINICAL"]),
      eat: ELECTRO,
      goEasy: pick(NA_LOW_GOEASY, 1),
      doctor: { text: "Your doctor reads chloride together with sodium and bicarbonate.", urgency: "routine" },
      askDoctor: ["What do my sodium and bicarbonate show?"],
      note: "If you have been vomiting or have diarrhea, ask about oral rehydration salts (ORS)."
    },
    high: {
      why: "High chloride usually goes with dehydration, diarrhea or a kidney acid problem.",
      help: H("little-effect", ["CLINICAL"]),
      eat: FLUIDS,
      goEasy: [GE.saltySnacks],
      doctor: { text: "Your doctor reads chloride together with sodium and bicarbonate.", urgency: "routine" },
      askDoctor: ["What do my sodium and bicarbonate show?"]
    }
  },
  "bicarbonate": {
    low: {
      why: "Low bicarbonate means the blood is more acidic (metabolic acidosis), from kidney disease, diarrhea or uncontrolled diabetes.",
      help: H("little-effect", ["KDIGO2024"]),
      eat: KIDNEY,
      goEasy: KIDNEY_GOEASY,
      doctor: { text: "Ask your doctor about the cause; a very low value needs prompt care.", urgency: "routine" },
      askDoctor: ["Do I need bicarbonate tablets?"],
      note: "In kidney disease, KDIGO says acidosis is treated with medicine, with or without diet; more vegetables and fruit (within potassium limits) lower the acid load a little."
    },
    high: {
      why: "High bicarbonate (metabolic alkalosis) usually follows vomiting, water pills, or regular baking soda or antacid use.",
      help: H("little-effect", ["CLINICAL"]),
      eat: ELECTRO,
      goEasy: [GE.bakingSoda, GE.mulethi],
      doctor: { text: "Your doctor looks for the cause with sodium, potassium and chloride.", urgency: "routine" },
      askDoctor: ["Could my antacid or water pill explain this?"]
    }
  },
  "ldl": {
    low: {
      why: "Low LDL is usually good. Very low values can come with an overactive thyroid, liver disease, poor intake or cholesterol medicine.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: BALANCED,
      goEasy: BALANCED_GOEASY,
      askDoctor: ["Does this result need a repeat test, or is it fine as it is?"],
      note: "No diet change is needed for this result; these are everyday foods for the same body system."
    }
  },
  "hdl": {
    high: {
      why: "A high HDL is usually not a concern.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: LIPID,
      goEasy: LIPID_GOEASY,
      askDoctor: ["Does this result need a repeat test, or is it fine as it is?"],
      note: "No diet change is needed for this result; these are everyday foods for the same body system."
    }
  },
  "triglycerides": {
    low: {
      why: "Low triglycerides are usually not a concern.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: BALANCED,
      goEasy: BALANCED_GOEASY,
      askDoctor: ["Does this result need a repeat test, or is it fine as it is?"],
      note: "No diet change is needed for this result; these are everyday foods for the same body system."
    }
  },
  "total-cholesterol": {
    low: {
      why: "Low total cholesterol is usually not a concern; very low values can come with an overactive thyroid, liver disease or poor intake.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: BALANCED,
      goEasy: BALANCED_GOEASY,
      askDoctor: ["Does this result need a repeat test, or is it fine as it is?"],
      note: "No diet change is needed for this result; these are everyday foods for the same body system."
    }
  },
  "troponin": {
    high: {
      why: "Raised troponin means heart muscle has been injured, for example by a heart attack, inflammation or strain. It is a medical emergency, not a diet matter.",
      help: H("little-effect", ["CLINICAL"]),
      eat: HEART,
      goEasy: HEART_GOEASY,
      doctor: { text: "If you have chest pain, breathlessness, sweating or fainting, go to an emergency department now.", urgency: "urgent" },
      askDoctor: ["Do I need an ECG or a repeat troponin today?"],
      note: "Once a doctor has seen this, these everyday heart-friendly foods support recovery; they do not lower troponin."
    },
    low: {
      why: "A low troponin is normal.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: HEART,
      goEasy: HEART_GOEASY,
      askDoctor: ["Does this result need a repeat test, or is it fine as it is?"],
      note: "No diet change is needed for this result; these are everyday foods for the same body system."
    }
  },
  "homocysteine": {
    low: {
      why: "A low homocysteine is not a concern.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: BALANCED,
      goEasy: BALANCED_GOEASY,
      askDoctor: ["Does this result need a repeat test, or is it fine as it is?"],
      note: "No diet change is needed for this result; these are everyday foods for the same body system."
    }
  },
  "lipoprotein-a": {
    low: {
      why: "A low Lp(a) is good.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: LIPID,
      goEasy: LIPID_GOEASY,
      askDoctor: ["Does this result need a repeat test, or is it fine as it is?"],
      note: "No diet change is needed for this result; these are everyday foods for the same body system."
    }
  },
  "bnp": {
    high: {
      why: "High BNP or NT-proBNP means the heart is under strain, as in heart failure; kidney disease and age raise it too.",
      help: H("little-effect", ["AHA2021","NHLBI_DASH","CLINICAL"]),
      eat: HEART,
      goEasy: HEART_GOEASY,
      doctor: { text: "See your doctor soon; with breathlessness, leg swelling or fast weight gain, go the same day.", urgency: "soon" },
      askDoctor: ["Do I need an echo of the heart?","Should I limit fluids?"],
      note: "In heart failure, less salt helps symptoms; follow any fluid limit your doctor sets."
    },
    low: {
      why: "A low BNP is normal.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: HEART,
      goEasy: HEART_GOEASY,
      askDoctor: ["Does this result need a repeat test, or is it fine as it is?"],
      note: "No diet change is needed for this result; these are everyday foods for the same body system."
    }
  },
  "fasting-glucose": {
    low: {
      why: "Low fasting glucose can come from diabetes medicines (insulin, sulfonylureas), a missed meal, alcohol, or less often a hormone or liver problem. A delay before the sample is tested can also lower the reading.",
      help: H("a-little", ["ADA_HYPO","ADA_SOC"]),
      eat: HYPO,
      goEasy: HYPO_GOEASY,
      doctor: { text: "If you take diabetes medicine, tell your doctor about this result; low sugar with confusion or fainting is an emergency.", urgency: "soon" },
      askDoctor: ["Does my diabetes medicine dose need a change?"],
      note: "First aid for a low: 15 g fast sugar, recheck in 15 minutes, repeat if still low, then eat a meal (ADA 15-15 rule).",
      variants: { child: { note: "If your child has signs of low sugar (shaking, sweating, confusion, drowsiness), follow the pediatrician's plan and get care now.", doctor: { text: "Tell the pediatrician about this result today.", urgency: "urgent" } } }
    }
  },
  "hba1c": {
    low: {
      why: "A low HbA1c is usually not a concern; anemia, blood loss, a recent transfusion or frequent low sugars can lower it.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: BALANCED,
      goEasy: BALANCED_GOEASY,
      askDoctor: ["Does this result need a repeat test, or is it fine as it is?"],
      note: "If you take diabetes medicine, mention frequent lows to your doctor."
    }
  },
  "post-prandial-glucose": {
    low: {
      why: "A low sugar 2 hours after eating can be reactive low sugar: a fast rise then a fall after a sugary or refined meal.",
      help: H("a-little", ["ADA_HYPO","CLINICAL"]),
      eat: HYPO,
      goEasy: HYPO_GOEASY,
      doctor: { text: "If you get shaky or sweaty after meals, tell your doctor.", urgency: "routine" },
      askDoctor: ["Is this reactive low sugar?"],
      note: "Smaller meals with dal, vegetables and whole grains and less sugar keep it steadier.",
      variants: { child: { note: "If your child has signs of low sugar (shaking, sweating, confusion, drowsiness), follow the pediatrician's plan and get care now.", doctor: { text: "Tell the pediatrician about this result today.", urgency: "urgent" } } }
    }
  },
  "fasting-insulin": {
    low: {
      why: "Low insulin with normal sugar is often normal in a lean, fit person; low insulin with high sugar means the pancreas makes too little (type 1 or long-standing type 2 diabetes).",
      help: H("little-effect", ["CLINICAL"]),
      eat: SUGAR,
      goEasy: SUGAR_GOEASY,
      doctor: { text: "If your glucose is also high, see your doctor soon: you may need insulin.", urgency: "routine" },
      askDoctor: ["Is my glucose also high?"]
    }
  },
  "c-peptide": {
    low: {
      why: "Low C-peptide means the pancreas is making little insulin, as in type 1 or long-standing type 2 diabetes.",
      help: H("little-effect", ["CLINICAL"]),
      eat: SUGAR,
      goEasy: SUGAR_GOEASY,
      doctor: { text: "If your glucose is high, see your doctor soon: you may need insulin.", urgency: "routine" },
      askDoctor: ["Do I need insulin?"]
    }
  },
  "t4": {
    high: {
      why: "High T4 means too much thyroid hormone: an overactive thyroid, thyroid inflammation or too high a tablet dose.",
      help: H("little-effect", ["ATA_IODINE","CLINICAL"]),
      eat: THY_HYPER,
      goEasy: THY_HYPER_GOEASY,
      doctor: { text: "See your doctor: an overactive thyroid needs medical treatment.", urgency: "routine" },
      askDoctor: ["Is my thyroid tablet dose too high?"],
      note: "An overactive thyroid is treated with medicine; diet only protects bones and weight. Normal iodized salt is fine; avoid kelp and iodine supplements (ATA)."
    }
  },
  "free-t4": {
    high: {
      why: "High T4 means too much thyroid hormone: an overactive thyroid, thyroid inflammation or too high a tablet dose.",
      help: H("little-effect", ["ATA_IODINE","CLINICAL"]),
      eat: THY_HYPER,
      goEasy: THY_HYPER_GOEASY,
      doctor: { text: "See your doctor: an overactive thyroid needs medical treatment.", urgency: "routine" },
      askDoctor: ["Is my thyroid tablet dose too high?"],
      note: "An overactive thyroid is treated with medicine; diet only protects bones and weight. Normal iodized salt is fine; avoid kelp and iodine supplements (ATA)."
    }
  },
  "t3": {
    high: {
      why: "High T3 means too much thyroid hormone, usually an overactive thyroid.",
      help: H("little-effect", ["ATA_IODINE","CLINICAL"]),
      eat: THY_HYPER,
      goEasy: THY_HYPER_GOEASY,
      doctor: { text: "See your doctor: an overactive thyroid needs medical treatment.", urgency: "routine" },
      askDoctor: ["What does my TSH show?"],
      note: "An overactive thyroid is treated with medicine; diet only protects bones and weight. Normal iodized salt is fine; avoid kelp and iodine supplements (ATA)."
    }
  },
  "free-t3": {
    high: {
      why: "High T3 means too much thyroid hormone, usually an overactive thyroid.",
      help: H("little-effect", ["ATA_IODINE","CLINICAL"]),
      eat: THY_HYPER,
      goEasy: THY_HYPER_GOEASY,
      doctor: { text: "See your doctor: an overactive thyroid needs medical treatment.", urgency: "routine" },
      askDoctor: ["What does my TSH show?"],
      note: "An overactive thyroid is treated with medicine; diet only protects bones and weight. Normal iodized salt is fine; avoid kelp and iodine supplements (ATA)."
    }
  },
  "anti-tpo": {
    low: {
      why: "A low anti-TPO is normal.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: THY_HYPO,
      goEasy: THY_HYPO_GOEASY,
      askDoctor: ["Does this result need a repeat test, or is it fine as it is?"],
      note: "No diet change is needed for this result; these are everyday foods for the same body system."
    }
  },
  "hemoglobin": {
    high: {
      why: "High hemoglobin can come from smoking, dehydration, living at altitude, sleep apnea, testosterone use or, rarely, a marrow condition.",
      help: H("little-effect", ["CLINICAL"]),
      eat: [...pick(FLUIDS, 0), ...pick(BALANCED, 0, 1, 2, 5)],
      goEasy: [GE.ironNoTest, GE.smoking],
      doctor: { text: "If it stays high when you are well hydrated, ask your doctor to look for the cause.", urgency: "routine" },
      askDoctor: ["Could smoking or sleep apnea explain this?"]
    }
  },
  "rbc": {
    high: {
      why: "A high red-cell count comes from dehydration, smoking, altitude, or thalassemia trait (many small cells); rarely a marrow condition.",
      help: H("little-effect", ["CLINICAL"]),
      eat: [...pick(FLUIDS, 0), ...pick(BALANCED, 0, 1, 2, 5)],
      goEasy: [GE.ironNoTest, GE.smoking],
      doctor: { text: "Ask your doctor to read it with MCV and hemoglobin.", urgency: "routine" },
      askDoctor: ["Could this be thalassemia trait?"],
      note: "In thalassemia trait the count is often high with small cells; iron does not help unless ferritin is low."
    }
  },
  "hematocrit": {
    high: {
      why: "High hematocrit usually means dehydration; smoking, altitude and testosterone use are other causes.",
      help: H("little-effect", ["CLINICAL"]),
      eat: [...pick(FLUIDS, 0), ...pick(BALANCED, 0, 1, 2, 5)],
      goEasy: [GE.ironNoTest, GE.smoking],
      doctor: { text: "If it stays high when you are well hydrated, ask your doctor to look for the cause.", urgency: "routine" },
      askDoctor: ["Should I repeat it after drinking normally?"]
    }
  },
  "mch": {
    high: {
      why: "High MCH goes with large red cells, from low B12 or folate, alcohol, thyroid or liver causes.",
      help: H("a-little", ["MLP_B12","MLP_FOLATE"]),
      eat: [...pick(B12, 0, 1, 3, 4, 5), ...pick(FOLATE, 0, 1)],
      goEasy: [GE.alcohol],
      doctor: { text: "Ask your doctor to check B12 and folate.", urgency: "routine" },
      askDoctor: ["Do I need a B12 supplement?"],
      note: "Vegetarians get B12 only from dairy, eggs or fortified foods; many need a supplement. Folate comes from greens, dals and citrus."
    }
  },
  "rdw-cv": {
    low: {
      why: "A low RDW is not a concern.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: BALANCED,
      goEasy: BALANCED_GOEASY,
      askDoctor: ["Does this result need a repeat test, or is it fine as it is?"],
      note: "No diet change is needed for this result; these are everyday foods for the same body system."
    }
  },
  "neutrophils": {
    low: {
      why: "Low neutrophils can follow a viral illness or some medicines.",
      help: H("little-effect", ["CLINICAL"]),
      eat: IMMUNE,
      goEasy: [...LOW_COUNT_GOEASY, ...pick(IMMUNE_GOEASY, 1)],
      doctor: { text: "With fever, see a doctor the same day.", urgency: "routine" },
      askDoctor: ["Could a medicine cause this?"],
      note: "Food does not raise the count; safe, freshly cooked food lowers infection risk."
    },
    high: {
      why: "High neutrophils usually mean a bacterial infection, inflammation, steroids or stress.",
      help: H("little-effect", ["CLINICAL"]),
      eat: IMMUNE,
      goEasy: IMMUNE_GOEASY,
      doctor: { text: "With fever or pain, see your doctor to find the cause.", urgency: "routine" },
      askDoctor: ["Is this an infection?"],
      note: "Food does not treat an infection; these foods support recovery."
    }
  },
  "absolute-neutrophils": {
    low: {
      why: "A low neutrophil count can follow a viral illness or some medicines; very low counts raise infection risk.",
      help: H("little-effect", ["CLINICAL"]),
      eat: IMMUNE,
      goEasy: [...LOW_COUNT_GOEASY, ...pick(IMMUNE_GOEASY, 1)],
      doctor: { text: "With fever, see a doctor the same day.", urgency: "routine" },
      askDoctor: ["Could a medicine cause this?"],
      note: "Food does not raise the count; safe, freshly cooked food lowers infection risk."
    },
    high: {
      why: "A high neutrophil count usually means a bacterial infection, inflammation, steroids or stress.",
      help: H("little-effect", ["CLINICAL"]),
      eat: IMMUNE,
      goEasy: IMMUNE_GOEASY,
      doctor: { text: "With fever or pain, see your doctor to find the cause.", urgency: "routine" },
      askDoctor: ["Is this an infection?"],
      note: "Food does not treat an infection; these foods support recovery."
    }
  },
  "lymphocytes": {
    low: {
      why: "Low lymphocytes can follow an infection, stress or steroid medicines.",
      help: H("little-effect", ["CLINICAL"]),
      eat: IMMUNE,
      goEasy: [...LOW_COUNT_GOEASY, ...pick(IMMUNE_GOEASY, 1)],
      doctor: { text: "With fever, see a doctor the same day.", urgency: "routine" },
      askDoctor: ["Could a medicine cause this?"],
      note: "Food does not raise the count; safe, freshly cooked food lowers infection risk."
    },
    high: {
      why: "High lymphocytes often mean a viral infection.",
      help: H("little-effect", ["CLINICAL"]),
      eat: IMMUNE,
      goEasy: IMMUNE_GOEASY,
      doctor: { text: "With fever or pain, see your doctor to find the cause.", urgency: "routine" },
      askDoctor: ["Is this an infection?"],
      note: "Food does not treat an infection; these foods support recovery."
    }
  },
  "absolute-lymphocytes": {
    low: {
      why: "A low lymphocyte count can follow an infection, stress or steroid medicines.",
      help: H("little-effect", ["CLINICAL"]),
      eat: IMMUNE,
      goEasy: [...LOW_COUNT_GOEASY, ...pick(IMMUNE_GOEASY, 1)],
      doctor: { text: "With fever, see a doctor the same day.", urgency: "routine" },
      askDoctor: ["Could a medicine cause this?"],
      note: "Food does not raise the count; safe, freshly cooked food lowers infection risk."
    },
    high: {
      why: "A high lymphocyte count often means a viral infection.",
      help: H("little-effect", ["CLINICAL"]),
      eat: IMMUNE,
      goEasy: IMMUNE_GOEASY,
      doctor: { text: "With fever or pain, see your doctor to find the cause.", urgency: "routine" },
      askDoctor: ["Is this an infection?"],
      note: "Food does not treat an infection; these foods support recovery."
    }
  },
  "monocytes": {
    low: {
      why: "A low value of this white-cell type is usually not a concern on its own.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: IMMUNE,
      goEasy: IMMUNE_GOEASY,
      askDoctor: ["Does this result need a repeat test, or is it fine as it is?"],
      note: "No diet change is needed for this result; these are everyday foods for the same body system."
    },
    high: {
      why: "High monocytes can follow a chronic infection or inflammation.",
      help: H("little-effect", ["CLINICAL"]),
      eat: IMMUNE,
      goEasy: IMMUNE_GOEASY,
      doctor: { text: "With fever or pain, see your doctor to find the cause.", urgency: "routine" },
      askDoctor: ["Is this an infection?"],
      note: "Food does not treat an infection; these foods support recovery."
    }
  },
  "absolute-monocytes": {
    low: {
      why: "A low value of this white-cell type is usually not a concern on its own.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: IMMUNE,
      goEasy: IMMUNE_GOEASY,
      askDoctor: ["Does this result need a repeat test, or is it fine as it is?"],
      note: "No diet change is needed for this result; these are everyday foods for the same body system."
    },
    high: {
      why: "A high monocyte count can follow a chronic infection or inflammation.",
      help: H("little-effect", ["CLINICAL"]),
      eat: IMMUNE,
      goEasy: IMMUNE_GOEASY,
      doctor: { text: "With fever or pain, see your doctor to find the cause.", urgency: "routine" },
      askDoctor: ["Is this an infection?"],
      note: "Food does not treat an infection; these foods support recovery."
    }
  },
  "eosinophils": {
    low: {
      why: "A low value of this white-cell type is usually not a concern on its own.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: IMMUNE,
      goEasy: IMMUNE_GOEASY,
      askDoctor: ["Does this result need a repeat test, or is it fine as it is?"],
      note: "No diet change is needed for this result; these are everyday foods for the same body system."
    }
  },
  "absolute-eosinophils": {
    low: {
      why: "A low value of this white-cell type is usually not a concern on its own.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: IMMUNE,
      goEasy: IMMUNE_GOEASY,
      askDoctor: ["Does this result need a repeat test, or is it fine as it is?"],
      note: "No diet change is needed for this result; these are everyday foods for the same body system."
    },
    high: {
      why: "A high eosinophil count usually means allergy, asthma or worms.",
      help: H("little-effect", ["CLINICAL"]),
      eat: IMMUNE,
      goEasy: IMMUNE_GOEASY,
      doctor: { text: "Ask your doctor about allergy or a deworming tablet.", urgency: "routine" },
      askDoctor: ["Do I need a stool test or deworming?"],
      note: "Wash fruit and vegetables well and drink safe water; food does not lower the count."
    }
  },
  "basophils": {
    low: {
      why: "A low value of this white-cell type is usually not a concern on its own.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: IMMUNE,
      goEasy: IMMUNE_GOEASY,
      askDoctor: ["Does this result need a repeat test, or is it fine as it is?"],
      note: "No diet change is needed for this result; these are everyday foods for the same body system."
    },
    high: {
      why: "High basophils are uncommon, usually from allergy or inflammation.",
      help: H("little-effect", ["CLINICAL"]),
      eat: IMMUNE,
      goEasy: IMMUNE_GOEASY,
      doctor: { text: "With fever or pain, see your doctor to find the cause.", urgency: "routine" },
      askDoctor: ["Is this an infection?"],
      note: "Food does not treat an infection; these foods support recovery."
    }
  },
  "absolute-basophils": {
    low: {
      why: "A low value of this white-cell type is usually not a concern on its own.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: IMMUNE,
      goEasy: IMMUNE_GOEASY,
      askDoctor: ["Does this result need a repeat test, or is it fine as it is?"],
      note: "No diet change is needed for this result; these are everyday foods for the same body system."
    },
    high: {
      why: "A high basophil count is uncommon, usually from allergy or inflammation.",
      help: H("little-effect", ["CLINICAL"]),
      eat: IMMUNE,
      goEasy: IMMUNE_GOEASY,
      doctor: { text: "With fever or pain, see your doctor to find the cause.", urgency: "routine" },
      askDoctor: ["Is this an infection?"],
      note: "Food does not treat an infection; these foods support recovery."
    }
  },
  "pt-inr": {
    high: {
      why: "A high INR means blood takes longer to clot. On warfarin it usually means the effect is too strong; without warfarin it can mean liver disease or low vitamin K.",
      help: H("little-effect", ["MLP_WARFARIN"]),
      eat: INR,
      goEasy: INR_GOEASY,
      doctor: { text: "If you take warfarin, call your doctor about the dose today; any bleeding needs urgent care.", urgency: "soon" },
      askDoctor: ["Does my warfarin dose need a change?"],
      note: "Do not change your greens to correct the INR yourself; keep them steady and let your doctor adjust the dose (MedlinePlus)."
    },
    low: {
      why: "A low INR (below your target on warfarin) means blood clots faster than intended; a sudden rise in greens or a missed dose can cause it.",
      help: H("little-effect", ["MLP_WARFARIN"]),
      eat: INR,
      goEasy: INR_GOEASY,
      doctor: { text: "If you take warfarin, call your doctor about the dose.", urgency: "routine" },
      askDoctor: ["Did I miss doses or change my diet?"],
      note: "Do not change your greens to correct the INR yourself; keep them steady and let your doctor adjust the dose (MedlinePlus)."
    }
  },
  "aptt": {
    high: {
      why: "A long aPTT usually comes from heparin or a clotting-factor problem.",
      help: H("little-effect", ["CLINICAL"]),
      eat: BALANCED,
      goEasy: [GE.alcohol, GE.heparinNote],
      doctor: { text: "Your doctor decides the next test; report any unusual bleeding.", urgency: "routine" },
      askDoctor: ["Am I on heparin, or do I need a factor test?"],
      note: "Food does not change the aPTT."
    },
    low: {
      why: "A short aPTT is often a sample effect; it is read by the doctor with other clotting tests.",
      help: H("little-effect", ["CLINICAL"]),
      eat: BALANCED,
      goEasy: BALANCED_GOEASY,
      doctor: { text: "Your doctor reads it with your other clotting tests.", urgency: "routine" },
      askDoctor: ["Does this need repeating?"]
    }
  },
  "fibrinogen": {
    high: {
      why: "High fibrinogen rises with inflammation, infection, pregnancy and smoking, and adds to heart risk.",
      help: H("little-effect", ["AHA2021","CLINICAL"]),
      eat: HEART,
      goEasy: [...HEART_GOEASY, GE.smoking],
      doctor: { text: "Your doctor looks for the cause of inflammation.", urgency: "routine" },
      askDoctor: ["Is there an infection or inflammation?"],
      note: "A heart-healthy diet and not smoking lower long-term risk; they do not quickly change fibrinogen."
    },
    low: {
      why: "Low fibrinogen can come from liver disease or a serious clotting problem.",
      help: H("little-effect", ["CLINICAL"]),
      eat: BALANCED,
      goEasy: [GE.alcohol, GE.heparinNote],
      doctor: { text: "This needs a doctor's review, urgently if you are bleeding.", urgency: "soon" },
      askDoctor: ["Do I need more clotting tests?"]
    }
  },
  "spo2": {
    high: {
      why: "An SpO2 of 100 percent is normal, or seen when breathing extra oxygen.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: LUNG,
      goEasy: LUNG_GOEASY,
      askDoctor: ["Does this result need a repeat test, or is it fine as it is?"],
      note: "No diet change is needed for this result; these are everyday foods for the same body system."
    }
  },
  "vitamin-d": {
    high: {
      why: "High vitamin D almost always comes from taking too much in supplements or injections, not from food or sun.",
      help: H("little-effect", ["MLP_VITD"]),
      eat: HIGH_CA,
      goEasy: HIGH_CA_GOEASY,
      doctor: { text: "Stop vitamin D supplements and ask your doctor to check your calcium.", urgency: "routine" },
      askDoctor: ["Should my calcium be checked?"]
    }
  },
  "crp": {
    low: {
      why: "A low CRP is normal.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: IMMUNE,
      goEasy: IMMUNE_GOEASY,
      askDoctor: ["Does this result need a repeat test, or is it fine as it is?"],
      note: "No diet change is needed for this result; these are everyday foods for the same body system."
    }
  },
  "esr": {
    low: {
      why: "A low ESR is not a concern.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: IMMUNE,
      goEasy: IMMUNE_GOEASY,
      askDoctor: ["Does this result need a repeat test, or is it fine as it is?"],
      note: "No diet change is needed for this result; these are everyday foods for the same body system."
    }
  },
  "procalcitonin": {
    high: {
      why: "High procalcitonin suggests a bacterial infection.",
      help: H("little-effect", ["CLINICAL"]),
      eat: IMMUNE,
      goEasy: IMMUNE_GOEASY,
      doctor: { text: "This needs a doctor today.", urgency: "urgent" },
      askDoctor: ["Do I need antibiotics?"],
      note: "Food does not treat a bacterial infection; these foods support recovery."
    },
    low: {
      why: "A low procalcitonin is normal.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: IMMUNE,
      goEasy: IMMUNE_GOEASY,
      askDoctor: ["Does this result need a repeat test, or is it fine as it is?"],
      note: "No diet change is needed for this result; these are everyday foods for the same body system."
    }
  },
  "iron-serum": {
    low: {
      why: "Low serum iron can mean iron deficiency, but it also drops during infection or inflammation and changes through the day; ferritin is the better test of iron stores.",
      help: H("a-little", ["MLP_IRON","CLINICAL"]),
      eat: IRON,
      goEasy: IRON_GOEASY,
      doctor: { text: "Ask your doctor to read it with ferritin and TIBC.", urgency: "routine" },
      askDoctor: ["What does my ferritin show?"],
      note: "Food helps keep iron up; an established anemia usually needs iron tablets from your doctor, and the cause must be found (heavy periods, bleeding, worms, poor intake)."
    },
    high: {
      why: "High serum iron can follow iron tablets or a recent iron-rich meal, liver disease or iron overload (hemochromatosis, repeated transfusions).",
      help: H("little-effect", ["MLP_HEMOCHROM","CLINICAL"]),
      eat: IRON_OVER,
      goEasy: IRON_OVER_GOEASY,
      doctor: { text: "If it stays high with a high transferrin saturation or ferritin, ask your doctor about iron overload.", urgency: "routine" },
      askDoctor: ["Was I taking iron tablets?"]
    }
  },
  "uibc": {
    high: {
      why: "High UIBC means the blood has spare room to carry iron, a sign of low iron.",
      help: H("a-little", ["MLP_IRON","CLINICAL"]),
      eat: IRON,
      goEasy: IRON_GOEASY,
      doctor: { text: "Ask your doctor to read it with ferritin.", urgency: "routine" },
      askDoctor: ["Am I iron deficient?"],
      note: "Food helps keep iron up; an established anemia usually needs iron tablets from your doctor, and the cause must be found (heavy periods, bleeding, worms, poor intake)."
    },
    low: {
      why: "Low UIBC means the iron carrier is nearly full, as in iron overload, or low because of inflammation or liver disease.",
      help: H("little-effect", ["CLINICAL"]),
      eat: IRON_OVER,
      goEasy: IRON_OVER_GOEASY,
      doctor: { text: "Ask your doctor to read it with ferritin and transferrin saturation.", urgency: "routine" },
      askDoctor: ["Is my iron too high?"]
    }
  },
  "tibc": {
    high: {
      why: "High TIBC usually means low iron stores (the body makes more iron carrier).",
      help: H("a-little", ["MLP_IRON","CLINICAL"]),
      eat: IRON,
      goEasy: IRON_GOEASY,
      doctor: { text: "Ask your doctor to read it with ferritin.", urgency: "routine" },
      askDoctor: ["Am I iron deficient?"],
      note: "Food helps keep iron up; an established anemia usually needs iron tablets from your doctor, and the cause must be found (heavy periods, bleeding, worms, poor intake)."
    },
    low: {
      why: "Low TIBC is seen with long-standing inflammation, liver disease, low protein intake or iron overload.",
      help: H("little-effect", ["CLINICAL"]),
      eat: BALANCED,
      goEasy: [GE.ironNoTest],
      doctor: { text: "Ask your doctor to read it with ferritin and albumin.", urgency: "routine" },
      askDoctor: ["Is my iron or protein the issue?"]
    }
  },
  "vitamin-b12": {
    high: {
      why: "High B12 is not caused by food. It usually reflects supplements or injections; when you take none, liver disease or some blood conditions can raise it.",
      help: H("little-effect", ["CLINICAL"]),
      eat: BALANCED,
      goEasy: [GE.b12Pills],
      doctor: { text: "If you take no B12 supplements, ask your doctor why it is high.", urgency: "routine" },
      askDoctor: ["Should I stop my B12 supplement?"]
    }
  },
  "folate": {
    high: {
      why: "High folate comes from supplements or fortified foods and is not harmful in itself, but high folic acid can hide a low B12.",
      help: H("not-a-concern", ["MLP_FOLATE"]),
      eat: BALANCED,
      goEasy: [GE.folicPills],
      askDoctor: ["Should my B12 be checked?"],
      note: "Ask your doctor to check B12 if you take folic acid."
    }
  },
  "sperm-concentration": {
    high: {
      why: "A value above the reference is good and not a concern.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: MALE,
      goEasy: MALE_GOEASY,
      askDoctor: ["Does this result need a repeat test, or is it fine as it is?"],
      note: "Keep the same habits.",
      sharedNote: SEMEN_SHARED_NOTE
    }
  },
  "total-sperm-count": {
    high: {
      why: "A value above the reference is good and not a concern.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: MALE,
      goEasy: MALE_GOEASY,
      askDoctor: ["Does this result need a repeat test, or is it fine as it is?"],
      note: "Keep the same habits.",
      sharedNote: SEMEN_SHARED_NOTE
    }
  },
  "total-motility": {
    high: {
      why: "A value above the reference is good and not a concern.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: MALE,
      goEasy: MALE_GOEASY,
      askDoctor: ["Does this result need a repeat test, or is it fine as it is?"],
      note: "Keep the same habits.",
      sharedNote: SEMEN_SHARED_NOTE
    }
  },
  "progressive-motility": {
    high: {
      why: "A value above the reference is good and not a concern.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: MALE,
      goEasy: MALE_GOEASY,
      askDoctor: ["Does this result need a repeat test, or is it fine as it is?"],
      note: "Keep the same habits.",
      sharedNote: SEMEN_SHARED_NOTE
    }
  },
  "sperm-morphology": {
    high: {
      why: "A value above the reference is good and not a concern.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: MALE,
      goEasy: MALE_GOEASY,
      askDoctor: ["Does this result need a repeat test, or is it fine as it is?"],
      note: "Keep the same habits.",
      sharedNote: SEMEN_SHARED_NOTE
    }
  },
  "sperm-vitality": {
    high: {
      why: "A value above the reference is good and not a concern.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: MALE,
      goEasy: MALE_GOEASY,
      askDoctor: ["Does this result need a repeat test, or is it fine as it is?"],
      note: "Keep the same habits.",
      sharedNote: SEMEN_SHARED_NOTE
    }
  },
  "non-progressive-motility": {
    high: {
      why: "A high share of sperm that move without going forward means fewer progressive sperm.",
      help: H("a-little", ["EAU2025"]),
      eat: MALE,
      goEasy: MALE_GOEASY,
      doctor: { text: "Read this with progressive motility; ask an andrologist if it stays high on a repeat test.", urgency: "routine" },
      askDoctor: ["What does my progressive motility show?"],
      sharedNote: SEMEN_SHARED_NOTE,
      variants: { normalMotility: NORMAL_MOTILITY }
    },
    low: {
      why: "A low value here is good (more sperm are moving forward).",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: MALE,
      goEasy: MALE_GOEASY,
      askDoctor: ["Does this result need a repeat test, or is it fine as it is?"],
      note: "Keep the same habits.",
      sharedNote: SEMEN_SHARED_NOTE
    }
  },
  "non-motile": {
    high: {
      why: "A high share of sperm that do not move means fewer moving sperm.",
      help: H("a-little", ["EAU2025"]),
      eat: MALE,
      goEasy: MALE_GOEASY,
      doctor: { text: "Read this with progressive motility; ask an andrologist if it stays high on a repeat test.", urgency: "routine" },
      askDoctor: ["What does my progressive motility show?"],
      sharedNote: SEMEN_SHARED_NOTE,
      variants: { normalMotility: NORMAL_MOTILITY }
    },
    low: {
      why: "A low value here is good (more sperm are moving forward).",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: MALE,
      goEasy: MALE_GOEASY,
      askDoctor: ["Does this result need a repeat test, or is it fine as it is?"],
      note: "Keep the same habits.",
      sharedNote: SEMEN_SHARED_NOTE
    }
  },
  "semen-volume": {
    high: {
      why: "A high volume is usually from a long abstinence and is not a concern.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: MALE,
      goEasy: MALE_GOEASY,
      askDoctor: ["Does this result need a repeat test, or is it fine as it is?"],
      note: "No diet change is needed for this result; these are everyday foods for the same body system.",
      sharedNote: SEMEN_SHARED_NOTE
    }
  },
  "semen-round-cells": {
    high: {
      why: "Round cells are white blood cells or immature sperm. Many white cells (leukocytospermia) can mean an infection or inflammation; EAU found no proof that treating white cells alone improves pregnancy rates, but an infection should be treated.",
      help: H("little-effect", ["EAU2025"]),
      eat: MALE,
      goEasy: MALE_GOEASY,
      doctor: { text: "Ask your doctor whether the round cells are white cells (a peroxidase test) and whether you need a urine or semen culture.", urgency: "routine" },
      askDoctor: ["Are these white cells?","Do I need a culture?"],
      note: "Food does not clear round cells; these foods support sperm health in general.",
      sharedNote: SEMEN_SHARED_NOTE
    },
    low: {
      why: "Few round cells is normal.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: MALE,
      goEasy: MALE_GOEASY,
      askDoctor: ["Does this result need a repeat test, or is it fine as it is?"],
      note: "No diet change is needed for this result; these are everyday foods for the same body system.",
      sharedNote: SEMEN_SHARED_NOTE
    }
  },
  "semen-ph": {
    high: {
      why: "Semen pH rises the longer a sample waits before testing. A truly high pH can go with an infection of the prostate or seminal vesicles. Food does not change semen pH.",
      help: H("little-effect", ["EAU2025","CLINICAL"], "Diet has little effect on this result; a delay before testing can raise it, and your doctor decides whether it needs treatment"),
      eat: MALE,
      goEasy: MALE_GOEASY,
      doctor: { text: "Ask whether the sample was tested within an hour; if the pH is high again, your doctor may check for infection.", urgency: "routine" },
      askDoctor: ["Was the sample tested within an hour?","Do I need a culture?"],
      note: "These foods support sperm health in general; they do not change pH.",
      sharedNote: SEMEN_SHARED_NOTE
    },
    low: {
      why: "An acidic pH, especially with a low volume, can mean the ducts that carry seminal fluid are blocked or the seminal vesicles are missing.",
      help: H("little-effect", ["EAU2025"]),
      eat: MALE,
      goEasy: MALE_GOEASY,
      doctor: { text: "This needs a doctor's review; EAU advises a transrectal ultrasound when a low volume and acidic pH come with a low or zero count.", urgency: "routine" },
      askDoctor: ["Do I need a transrectal ultrasound?"],
      note: "These foods support sperm health in general; they do not change pH.",
      sharedNote: SEMEN_SHARED_NOTE
    }
  },
  "amh": {
    low: {
      why: "This hormone result is read with your sex, age and other hormones. The app has no food advice written for this result yet, so these are everyday foods for your reproductive system.",
      help: H("little-effect", ["CLINICAL"]),
      eat: REPRO,
      goEasy: REPRO_GOEASY,
      askDoctor: ["What does this mean for my age and plans?"],
      variants: { male: { help: H("not-a-concern", ["CLINICAL"], "Diet has little effect on this result; ask your doctor why it was measured"), doctor: null, eat: MALE, goEasy: MALE_GOEASY }, female: { why: "AMH reflects the number of eggs left in the ovaries; it falls with age. Diet does not raise it.", help: H("little-effect", ["CLINICAL","MLP_FOLATE"]), eat: FEMALE, goEasy: FEMALE_GOEASY, doctor: { text: "If you are planning a pregnancy, see a fertility specialist soon.", urgency: "routine" }, askDoctor: ["How does this affect my plans for pregnancy?"], note: "If you could become pregnant, ask your doctor about a folic acid tablet and the dose." } }
    },
    high: {
      why: "This hormone result is read with your sex, age and other hormones. The app has no food advice written for this result yet, so these are everyday foods for your reproductive system.",
      help: H("little-effect", ["CLINICAL"]),
      eat: REPRO,
      goEasy: REPRO_GOEASY,
      askDoctor: ["What does this mean for my age and plans?"],
      variants: { male: { help: H("not-a-concern", ["CLINICAL"], "Diet has little effect on this result; ask your doctor why it was measured"), doctor: null, eat: MALE, goEasy: MALE_GOEASY }, female: { why: "High AMH is common in PCOS.", help: H("a-little", ["PCOS2023"]), eat: FEMALE, goEasy: FEMALE_GOEASY, doctor: { text: "Ask your doctor whether you have PCOS.", urgency: "routine" }, askDoctor: ["Do I have PCOS?"], note: "In PCOS, healthy eating and activity are recommended for everyone, and weight loss helps if you are overweight (2023 PCOS guideline)." } }
    }
  },
  "fsh": {
    high: {
      why: "High FSH in a woman means the ovaries are slowing (perimenopause, menopause or early ovarian insufficiency); in a man it can mean the testes are making fewer sperm.",
      help: H("little-effect", ["CLINICAL"]),
      eat: REPRO,
      goEasy: REPRO_GOEASY,
      doctor: { text: "Ask your doctor what it means for your age and plans.", urgency: "routine" },
      askDoctor: ["What does this mean for my age and plans?"],
      variants: {
        male: { why: "In a man, a high FSH can mean the testes are making fewer sperm.", help: H("little-effect", ["EAU2025", "CLINICAL"]), eat: MALE, goEasy: MALE_GOEASY, doctor: { text: "Ask your doctor to read it with your semen analysis and testosterone.", urgency: "routine" }, askDoctor: ["Do I need a semen analysis?"] },
        female: { why: "High FSH in a woman means the ovaries are slowing (perimenopause, menopause or early ovarian insufficiency).", help: H("little-effect", ["CLINICAL"], "Diet has little effect on this result; it can be a normal change (the day of the cycle or menopause), so ask your doctor what it means for you"), eat: FEMALE, goEasy: FEMALE_GOEASY, doctor: { text: "Ask your doctor what it means for your age and plans.", urgency: "routine" }, askDoctor: ["Is this menopause or something else?"], note: "Diet does not lower FSH; calcium and vitamin D foods protect bones after menopause." }
      }
    },
    low: {
      why: "Low FSH can come from the pituitary gland, very low body weight, heavy exercise or hormone medicines.",
      help: H("little-effect", ["CLINICAL"]),
      eat: REPRO,
      goEasy: REPRO_GOEASY,
      doctor: { text: "Ask your doctor to read it with LH and estradiol.", urgency: "routine" },
      askDoctor: ["Could my weight or exercise explain this?"],
      note: "If you are underweight or eating very little, eating enough helps restore hormones.",
      variants: { male: { eat: MALE, goEasy: MALE_GOEASY }, female: { eat: FEMALE, goEasy: FEMALE_GOEASY } }
    }
  },
  "lh": {
    high: {
      why: "This hormone result is read with your sex, age and other hormones. The app has no food advice written for this result yet, so these are everyday foods for your reproductive system.",
      help: H("little-effect", ["CLINICAL"]),
      eat: REPRO,
      goEasy: REPRO_GOEASY,
      askDoctor: ["What does this mean for my age and plans?"],
      variants: { male: { eat: MALE, goEasy: MALE_GOEASY }, female: { why: "High LH is seen in PCOS and around menopause; at mid-cycle a high LH is normal (the LH surge).", help: H("little-effect", ["PCOS2023","CLINICAL"], "Diet has little effect on this result; it can be a normal change (the day of the cycle or menopause), so ask your doctor what it means for you"), eat: FEMALE, goEasy: FEMALE_GOEASY, doctor: { text: "Ask your doctor to read it with the day of your cycle and FSH.", urgency: "routine" }, askDoctor: ["Which day of my cycle was this?"], note: "In PCOS, healthy eating, activity and weight loss if overweight help (2023 PCOS guideline)." } }
    },
    low: {
      why: "Low LH can come from the pituitary, very low body weight, heavy exercise, stress or hormone medicines.",
      help: H("little-effect", ["CLINICAL"]),
      eat: REPRO,
      goEasy: REPRO_GOEASY,
      doctor: { text: "Ask your doctor to read it with FSH and your other hormones.", urgency: "routine" },
      askDoctor: ["Could weight or stress explain this?"],
      note: "If you are underweight, eating enough helps.",
      variants: { male: { eat: MALE, goEasy: MALE_GOEASY }, female: { eat: FEMALE, goEasy: FEMALE_GOEASY } }
    }
  },
  "estradiol": {
    high: {
      why: "This hormone result is read with your sex, age and other hormones. The app has no food advice written for this result yet, so these are everyday foods for your reproductive system.",
      help: H("little-effect", ["CLINICAL"]),
      eat: REPRO,
      goEasy: REPRO_GOEASY,
      askDoctor: ["What does this mean for my age and plans?"],
      variants: { male: { eat: MALE, goEasy: MALE_GOEASY }, female: { why: "Estradiol changes through the cycle; a high value can be normal near ovulation, or come from hormone medicines or ovarian cysts.", help: H("little-effect", ["CLINICAL"], "Diet has little effect on this result; it can be a normal change (the day of the cycle or menopause), so ask your doctor what it means for you"), eat: FEMALE, goEasy: FEMALE_GOEASY, doctor: { text: "Ask your doctor to read it with the day of your cycle.", urgency: "routine" }, askDoctor: ["Which day of my cycle was this?"], note: "Diet does not change estradiol in a useful way." } }
    },
    low: {
      why: "This hormone result is read with your sex, age and other hormones. The app has no food advice written for this result yet, so these are everyday foods for your reproductive system.",
      help: H("little-effect", ["CLINICAL"]),
      eat: REPRO,
      goEasy: REPRO_GOEASY,
      askDoctor: ["What does this mean for my age and plans?"],
      variants: { male: { help: H("not-a-concern", ["CLINICAL"], "Diet has little effect on this result; ask your doctor why it was measured"), doctor: null, eat: MALE, goEasy: MALE_GOEASY }, female: { why: "Low estradiol is normal early in the cycle and after menopause; very low body weight or heavy exercise can lower it.", help: H("little-effect", ["CLINICAL"], "Diet has little effect on this result; it can be a normal change (the day of the cycle or menopause), so ask your doctor what it means for you"), eat: FEMALE, goEasy: FEMALE_GOEASY, doctor: { text: "Ask your doctor to read it with the day of your cycle.", urgency: "routine" }, askDoctor: ["Is this menopause?"], note: "Calcium and vitamin D foods protect bones when estradiol is low." } }
    }
  },
  "progesterone": {
    low: {
      why: "This hormone result is read with your sex, age and other hormones. The app has no food advice written for this result yet, so these are everyday foods for your reproductive system.",
      help: H("little-effect", ["CLINICAL"]),
      eat: REPRO,
      goEasy: REPRO_GOEASY,
      askDoctor: ["What does this mean for my age and plans?"],
      variants: { male: { help: H("not-a-concern", ["CLINICAL"], "Diet has little effect on this result; ask your doctor why it was measured"), doctor: null, eat: MALE, goEasy: MALE_GOEASY }, female: { why: "Progesterone depends on the day of your cycle; a low value is meaningful only in the second half (around day 21), where it can mean no ovulation.", help: H("little-effect", ["CLINICAL"], "Diet has little effect on this result; it can be a normal change (the day of the cycle or menopause), so ask your doctor what it means for you"), eat: FEMALE, goEasy: FEMALE_GOEASY, doctor: { text: "Ask your doctor whether the test was on the right day.", urgency: "routine" }, askDoctor: ["Did I ovulate this cycle?"], note: "If you could become pregnant, ask your doctor about a folic acid tablet and the dose." } }
    },
    high: {
      why: "This hormone result is read with your sex, age and other hormones. The app has no food advice written for this result yet, so these are everyday foods for your reproductive system.",
      help: H("little-effect", ["CLINICAL"]),
      eat: REPRO,
      goEasy: REPRO_GOEASY,
      askDoctor: ["What does this mean for my age and plans?"],
      variants: { male: { help: H("not-a-concern", ["CLINICAL"], "Diet has little effect on this result; ask your doctor why it was measured"), doctor: null, eat: MALE, goEasy: MALE_GOEASY }, female: { why: "High progesterone is normal after ovulation and in pregnancy.", help: H("little-effect", ["CLINICAL"], "Diet has little effect on this result; it can be a normal change (the day of the cycle or menopause), so ask your doctor what it means for you"), eat: FEMALE, goEasy: FEMALE_GOEASY, doctor: { text: "Ask your doctor whether a pregnancy test is needed.", urgency: "routine" }, askDoctor: ["Could I be pregnant?"] }, pregnancy: { help: H("not-a-concern", ["CLINICAL"], "Diet has little effect on this result; it is normal in pregnancy"), doctor: null } }
    }
  },
  "prolactin": {
    high: {
      why: "High prolactin can come from stress, some medicines (for acidity, nausea or mental health), an underactive thyroid or a small pituitary growth.",
      help: H("little-effect", ["CLINICAL"]),
      eat: REPRO,
      goEasy: REPRO_GOEASY,
      doctor: { text: "Ask your doctor to repeat it and check TSH.", urgency: "routine" },
      askDoctor: ["Could my medicines raise prolactin?"],
      note: "Food does not lower prolactin.",
      variants: { male: { eat: MALE, goEasy: MALE_GOEASY }, female: { eat: FEMALE, goEasy: FEMALE_GOEASY } }
    },
    low: {
      why: "A low prolactin is usually not a concern.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: REPRO,
      goEasy: REPRO_GOEASY,
      askDoctor: ["Does this result need a repeat test, or is it fine as it is?"],
      note: "No diet change is needed for this result; these are everyday foods for the same body system.",
      variants: { male: { eat: MALE, goEasy: MALE_GOEASY }, female: { eat: FEMALE, goEasy: FEMALE_GOEASY } }
    }
  },
  "testosterone": {
    low: {
      why: "In men, low testosterone goes with obesity, poor sleep, heavy alcohol, long illness, some medicines and pituitary or testicular problems. In women a low value is usually not a concern.",
      help: H("a-little", ["EAU2025"]),
      eat: REPRO,
      goEasy: REPRO_GOEASY,
      doctor: { text: "Ask your doctor whether to repeat it with a morning sample.", urgency: "routine" },
      askDoctor: ["Should I repeat it in the morning?"],
      variants: {
        male: { eat: MALE, goEasy: MALE_GOEASY, doctor: { text: "Repeat a morning test; if still low, your doctor checks LH and FSH. Do not take testosterone if you want children (EAU).", urgency: "routine" }, note: "Losing extra weight, sleeping well, regular exercise and cutting heavy drinking can raise testosterone a little." },
        female: { why: "In women a low testosterone is usually not a concern.", help: H("not-a-concern", ["CLINICAL"], "Diet has little effect on this result; in women a low value is usually not a concern"), eat: FEMALE, goEasy: FEMALE_GOEASY, doctor: null }
      }
    },
    high: {
      why: "In women, high testosterone is most often PCOS; in men it usually comes from testosterone or steroid use.",
      help: H("a-little", ["PCOS2023"]),
      eat: REPRO,
      goEasy: REPRO_GOEASY,
      doctor: { text: "Ask your doctor whether this is PCOS, or tell them about any testosterone or steroid use.", urgency: "routine" },
      askDoctor: ["Do I have PCOS?"],
      note: "In PCOS, healthy eating, activity and weight loss if overweight help (2023 PCOS guideline). If you take testosterone or steroids, tell your doctor.",
      variants: {
        male: { why: "In men, a high testosterone usually comes from testosterone or steroid use.", help: H("little-effect", ["EAU2025"]), eat: MALE, goEasy: MALE_GOEASY, doctor: { text: "Tell your doctor about any testosterone or steroid use.", urgency: "routine" }, askDoctor: ["Could testosterone or steroid use explain this?"], note: "Testosterone and steroids also stop sperm production; ask your doctor before you stop or change them." },
        female: { why: "In women, high testosterone is most often PCOS.", help: H("a-little", ["PCOS2023"]), eat: FEMALE, goEasy: FEMALE_GOEASY, doctor: { text: "Ask your doctor whether this is PCOS.", urgency: "routine" }, askDoctor: ["Do I have PCOS?"], note: "In PCOS, healthy eating, activity and weight loss if overweight help (2023 PCOS guideline)." }
      }
    }
  },
  "dheas": {
    high: {
      why: "This hormone result is read with your sex, age and other hormones. The app has no food advice written for this result yet, so these are everyday foods for your reproductive system.",
      help: H("little-effect", ["CLINICAL"]),
      eat: REPRO,
      goEasy: REPRO_GOEASY,
      askDoctor: ["What does this mean for my age and plans?"],
      variants: { male: { eat: MALE, goEasy: MALE_GOEASY }, female: { why: "High DHEA-S comes from the adrenal glands; PCOS is the commonest cause, rarely an adrenal growth.", help: H("little-effect", ["PCOS2023","CLINICAL"]), eat: FEMALE, goEasy: FEMALE_GOEASY, doctor: { text: "Ask your doctor to read it with testosterone; a very high value needs a scan.", urgency: "routine" }, askDoctor: ["Is this PCOS?"], note: "In PCOS, healthy eating and activity help." } }
    },
    low: {
      why: "DHEA-S falls with age; steroid medicines also lower it. On its own a low value is usually not a concern.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: REPRO,
      goEasy: REPRO_GOEASY,
      askDoctor: ["Does this result need a repeat test, or is it fine as it is?"],
      note: "DHEA supplements are not foods; ask your doctor first.",
      variants: { male: { help: H("not-a-concern", ["CLINICAL"], "Diet has little effect on this result; ask your doctor why it was measured"), doctor: null, eat: MALE, goEasy: MALE_GOEASY }, female: { eat: FEMALE, goEasy: FEMALE_GOEASY } }
    }
  }
};

/* ── help level (Appendix A), doctor line and questions for today's entries ── */
const LEGACY_META: Record<string, Partial<Record<"low" | "high", LegacyMeta>>> = {
  "alt": {
    high: { help: H("a-lot", ["EASL2024"]), doctor: { text: "If it stays high on a repeat test, your doctor checks for fatty liver, hepatitis or a medicine effect.", urgency: "routine" }, askDoctor: ["Is this fatty liver, or do I need tests for hepatitis or a medicine effect?","How much weight should I aim to lose?"], sharedNote: LIVER_SHARED_NOTE, variants: { child: { sharedNote: CHILD_LIVER_SHARED_NOTE } } }
  },
  "ast": {
    high: { help: H("a-little", ["EASL2024","CLINICAL"]), doctor: { text: "Ask whether the liver or muscle is the source; a repeat test with ALT and CK can tell.", urgency: "routine" }, askDoctor: ["Could exercise or a muscle injury explain this?"], sharedNote: LIVER_SHARED_NOTE, variants: { child: { sharedNote: CHILD_LIVER_SHARED_NOTE } } }
  },
  "alp": {
    high: { help: H("little-effect", ["CLINICAL"], "Diet has little effect on this result; it is normally high in growing children and in pregnancy"), doctor: { text: "Your doctor decides whether the ALP comes from the liver or bone (GGT, vitamin D or an ALP isoenzyme test).", urgency: "routine" }, askDoctor: ["Is this from my liver or my bones?","Should my vitamin D be checked?"], variants: { pregnancy: { help: H("not-a-concern", ["CLINICAL"], "Diet has little effect on this result; it is normally high in pregnancy"), doctor: null }, child: { help: H("not-a-concern", ["CLINICAL"], "Diet has little effect on this result; it is normally high in growing children"), doctor: null } } }
  },
  "ggt": {
    high: { help: H("a-lot", ["EASL2024"]), doctor: { text: "If it stays high after stopping alcohol, ask your doctor to check the liver and bile ducts.", urgency: "routine" }, askDoctor: ["Could my medicines raise GGT?"], sharedNote: LIVER_SHARED_NOTE, variants: { child: { sharedNote: CHILD_LIVER_SHARED_NOTE } } }
  },
  "bilirubin": {
    high: { help: H("little-effect", ["CLINICAL"]), doctor: { text: "See a doctor soon if your eyes or skin turn yellow, your urine is dark or your stools are pale.", urgency: "routine" }, askDoctor: ["Is this Gilbert's syndrome?"] }
  },
  "direct-bilirubin": {
    high: { help: H("little-effect", ["CLINICAL"]), doctor: { text: "See your doctor soon: a high direct bilirubin needs tests, often an ultrasound, to find the cause.", urgency: "soon" }, askDoctor: ["Do I need an ultrasound of the liver and gallbladder?"] }
  },
  "indirect-bilirubin": {
    high: { help: H("little-effect", ["CLINICAL"]), doctor: { text: "Ask your doctor whether this is Gilbert's syndrome or red-cell breakdown (a blood count and reticulocyte count tell).", urgency: "routine" }, askDoctor: ["Is this Gilbert's syndrome or hemolysis?"] }
  },
  "albumin": {
    low: { help: H("a-little", ["IJMR_DGI","KDIGO2024","CLINICAL"]), doctor: { text: "If albumin stays low, ask your doctor to check the liver and the urine for protein.", urgency: "routine" }, askDoctor: ["Should my urine be checked for protein?"] },
    high: { help: H("a-little", ["CLINICAL"]), askDoctor: ["Should I repeat the test after drinking normally?"] }
  },
  "total-protein": {
    low: { help: H("a-little", ["IJMR_DGI","KDIGO2024","CLINICAL"]), doctor: { text: "If it stays low, ask your doctor to look for the cause.", urgency: "routine" }, askDoctor: ["Do I need a urine protein test?"] }
  },
  "creatinine": {
    high: { help: H("a-little", ["KDIGO2024"]), doctor: { text: "Ask your doctor to repeat it with eGFR and a urine albumin test; kidney disease needs a doctor's plan.", urgency: "routine" }, askDoctor: ["What is my eGFR and stage?","Do I need potassium or phosphorus limits?"], sharedNote: KIDNEY_SHARED_NOTE, variants: { child: { sharedNote: CHILD_KIDNEY_SHARED_NOTE } } }
  },
  "egfr": {
    low: { help: H("a-little", ["KDIGO2024"]), doctor: { text: "Kidney disease needs a doctor's plan; ask about a urine albumin test and your blood pressure target.", urgency: "routine" }, askDoctor: ["Do I need potassium or phosphorus limits?","Which of my medicines need a dose change?"], sharedNote: KIDNEY_SHARED_NOTE, variants: { child: { sharedNote: CHILD_KIDNEY_SHARED_NOTE } } }
  },
  "urea": {
    high: { help: H("a-little", ["KDIGO2024","CLINICAL"]), doctor: { text: "Ask your doctor to read it with creatinine; black stools with a high urea need urgent care.", urgency: "routine" }, askDoctor: ["Is my creatinine also high?"], sharedNote: KIDNEY_SHARED_NOTE, variants: { child: { sharedNote: CHILD_KIDNEY_SHARED_NOTE } } }
  },
  "uric-acid": {
    high: { help: H("a-little", ["ACR_GOUT2020"]), doctor: { text: "If you have had gout or kidney stones, ask your doctor about urate-lowering medicine.", urgency: "routine" }, askDoctor: ["Do I need medicine, or diet and weight first?"] }
  },
  "sodium": {
    low: { help: H("little-effect", ["MLP_HYPONA"]), doctor: { text: "See your doctor soon, at once with confusion, headache, vomiting or a fit; treatment depends on the cause and may include limiting water.", urgency: "soon" }, askDoctor: ["Could one of my medicines cause this?","Should I limit how much water I drink?"] },
    high: { help: H("a-little", ["CLINICAL"]), doctor: { text: "Very high sodium, or high sodium in a baby or an older person, needs a doctor promptly.", urgency: "routine" }, askDoctor: ["Should I repeat the test after drinking normally?"] }
  },
  "potassium": {
    low: { help: H("a-little", ["WHO_HD","CLINICAL"]), doctor: { text: "Below 3.0, or with weakness or palpitations, see your doctor soon; potassium tablets may be needed.", urgency: "routine" }, askDoctor: ["Is a water pill causing this?"] },
    high: { help: H("a-little", ["KDIGO2024"]), doctor: { text: "High potassium can affect the heartbeat: confirm it with a repeat test soon, at once if it is 6.0 or above.", urgency: "soon" }, askDoctor: ["Could this be a sample error?","Do my medicines need a change?"] }
  },
  "phosphorus": {
    low: { help: H("a-little", ["CLINICAL"]), doctor: { text: "A very low phosphorus, or a low phosphorus after restarting eating, needs a doctor.", urgency: "routine" }, askDoctor: ["Should my vitamin D be checked?"] },
    high: { help: H("a-little", ["KDIGO2024"]), doctor: { text: "Ask your doctor to check kidney function, calcium and PTH together.", urgency: "routine" }, askDoctor: ["Do I need a phosphate binder?"] }
  },
  "ldl": {
    high: { help: H("a-lot", ["AHA2021","NHLBI_DASH"]), doctor: { text: "If LDL is 190 mg/dL or higher, or you have diabetes or heart disease, ask your doctor about medicine.", urgency: "routine" }, askDoctor: ["What is my 10-year heart risk?"], variants: { child: { doctor: { text: "Ask the pediatrician whether the family needs a cholesterol check.", urgency: "routine" } } } }
  },
  "hdl": {
    low: { help: H("a-little", ["AHA2021","CLINICAL"]), askDoctor: ["How does my HDL change my heart risk?"] }
  },
  "triglycerides": {
    high: { help: H("a-lot", ["AHA2021","ADA_SOC"]), doctor: { text: "Triglycerides above 500 mg/dL need a doctor soon (risk of pancreatitis).", urgency: "routine" }, askDoctor: ["Was this a fasting sample?"], variants: { child: { doctor: { text: "Ask the pediatrician to read this result; a very high value needs a doctor soon.", urgency: "routine" } } } }
  },
  "total-cholesterol": {
    high: { help: H("a-lot", ["AHA2021","NHLBI_DASH"]), askDoctor: ["What are my LDL and HDL?"] }
  },
  "homocysteine": {
    high: { help: H("a-little", ["MLP_B12","MLP_FOLATE"]), doctor: { text: "Ask your doctor to check B12 and folate levels.", urgency: "routine" }, askDoctor: ["Do I need a B12 or folic acid supplement?"] }
  },
  "lipoprotein-a": {
    high: { help: H("little-effect", ["AHA2021","CLINICAL"]), doctor: { text: "Ask your doctor how this changes your heart-risk plan and whether family members should be tested.", urgency: "routine" }, askDoctor: ["Should my LDL target be lower because of this?"] }
  },
  "fasting-glucose": {
    high: { help: H("a-lot", ["ADA_SOC"]), doctor: { text: "A fasting glucose of 126 mg/dL or more on two tests means diabetes; see your doctor.", urgency: "routine" }, askDoctor: ["Do I have prediabetes or diabetes?","Do I need an HbA1c test?"], sharedNote: SUGAR_SHARED_NOTE, variants: { child: { sharedNote: CHILD_SUGAR_SHARED_NOTE } } }
  },
  "hba1c": {
    high: { help: H("a-lot", ["ADA_SOC"]), doctor: { text: "An HbA1c of 6.5 percent or more means diabetes; see your doctor for a treatment plan.", urgency: "routine" }, askDoctor: ["What HbA1c target should I aim for?"], sharedNote: SUGAR_SHARED_NOTE, variants: { child: { sharedNote: CHILD_SUGAR_SHARED_NOTE } } }
  },
  "post-prandial-glucose": {
    high: { help: H("a-lot", ["ADA_SOC"]), doctor: { text: "A 2-hour value of 200 mg/dL or more needs a doctor to confirm diabetes.", urgency: "routine" }, askDoctor: ["Do I need an HbA1c test?"], sharedNote: SUGAR_SHARED_NOTE, variants: { child: { sharedNote: CHILD_SUGAR_SHARED_NOTE } } }
  },
  "fasting-insulin": {
    high: { help: H("a-lot", ["ADA_SOC"]), askDoctor: ["Am I at risk of diabetes?"], sharedNote: SUGAR_SHARED_NOTE, variants: { child: { sharedNote: CHILD_SUGAR_SHARED_NOTE } } }
  },
  "c-peptide": {
    high: { help: H("a-lot", ["ADA_SOC"]), askDoctor: ["Am I at risk of diabetes?"], sharedNote: SUGAR_SHARED_NOTE, variants: { child: { sharedNote: CHILD_SUGAR_SHARED_NOTE } } }
  },
  "tsh": {
    high: { help: H("a-little", ["ATA_HYPO","ATA_IODINE"]), doctor: { text: "Ask your doctor whether you need treatment; repeat the test if it was done during an illness.", urgency: "routine" }, askDoctor: ["Do I need levothyroxine?","Should anti-TPO be checked?"] },
    low: { help: H("little-effect", ["ATA_IODINE","CLINICAL"]), doctor: { text: "See your doctor: an overactive thyroid needs treatment, and a high tablet dose needs adjusting; sooner with palpitations, weight loss or tremor.", urgency: "routine" }, askDoctor: ["Is my thyroid tablet dose too high?"] }
  },
  "t4": {
    low: { help: H("a-little", ["ATA_HYPO","ATA_IODINE"]), doctor: { text: "Ask your doctor to read it with TSH; treatment is levothyroxine.", urgency: "routine" }, askDoctor: ["What does my TSH show?"] }
  },
  "free-t4": {
    low: { help: H("a-little", ["ATA_HYPO","ATA_IODINE"]), doctor: { text: "Ask your doctor to read it with TSH; treatment is levothyroxine.", urgency: "routine" }, askDoctor: ["What does my TSH show?"] }
  },
  "t3": {
    low: { help: H("little-effect", ["CLINICAL"]), doctor: { text: "Ask your doctor to read it with TSH and T4.", urgency: "routine" }, askDoctor: ["Was I unwell or fasting when this was tested?"] }
  },
  "free-t3": {
    low: { help: H("little-effect", ["CLINICAL"]), doctor: { text: "Ask your doctor to read it with TSH and T4.", urgency: "routine" }, askDoctor: ["Was I unwell or fasting when this was tested?"] }
  },
  "anti-tpo": {
    high: { help: H("little-effect", ["ATA_IODINE","ATA_HYPO"]), doctor: { text: "Ask your doctor how often to check TSH.", urgency: "routine" }, askDoctor: ["How often should TSH be checked?"] }
  },
  "hemoglobin": {
    low: { help: H("a-little", ["MLP_IRON"]), doctor: { text: "Ask your doctor to check ferritin, B12 and folate; see a doctor soon if hemoglobin is below 8 g/dL or you are breathless.", urgency: "routine" }, askDoctor: ["Is this iron, B12 or folate deficiency?","Do I need iron tablets?"], variants: { child: { doctor: { text: "Ask the pediatrician to check iron; see a doctor the same day if your child is breathless, very pale or very tired.", urgency: "routine" } } } }
  },
  "rbc": {
    low: { help: H("a-little", ["MLP_IRON"]), doctor: { text: "Ask your doctor to check ferritin, B12 and folate.", urgency: "routine" }, askDoctor: ["What type of anemia is this?"] }
  },
  "hematocrit": {
    low: { help: H("a-little", ["MLP_IRON"]), doctor: { text: "Ask your doctor to check ferritin, B12 and folate.", urgency: "routine" }, askDoctor: ["What type of anemia is this?"] }
  },
  "mcv": {
    low: { help: H("a-little", ["MLP_IRON","CLINICAL"]), doctor: { text: "Ask your doctor for a ferritin test, and a hemoglobin electrophoresis if ferritin is normal.", urgency: "routine" }, askDoctor: ["Could this be thalassemia trait?"] },
    high: { help: H("a-little", ["MLP_B12","MLP_FOLATE"]), doctor: { text: "Ask your doctor to check B12, folate and thyroid.", urgency: "routine" }, askDoctor: ["Do I need a B12 supplement?"] }
  },
  "mch": {
    low: { help: H("a-little", ["MLP_IRON","CLINICAL"]), doctor: { text: "Ask your doctor for a ferritin test before taking iron.", urgency: "routine" }, askDoctor: ["Could this be thalassemia trait?"] }
  },
  "rdw-cv": {
    high: { help: H("a-little", ["MLP_IRON","MLP_B12"]), doctor: { text: "Ask your doctor to check ferritin, B12 and folate.", urgency: "routine" }, askDoctor: ["Which deficiency is it?"] }
  },
  "platelets": {
    low: { help: H("little-effect", ["PAPAYA_SR","CLINICAL"]), doctor: { text: "Below 50,000, or with bleeding gums, blood in urine or stools, or red spots on the skin, see a doctor urgently.", urgency: "routine" }, askDoctor: ["How often should the count be repeated?"] },
    high: { help: H("little-effect", ["CLINICAL"]), doctor: { text: "If very high or still high on a repeat test, ask your doctor about the cause.", urgency: "routine" }, askDoctor: ["Is my iron low?"] }
  },
  "wbc": {
    low: { help: H("little-effect", ["CLINICAL"]), doctor: { text: "With fever, see a doctor the same day.", urgency: "routine" }, askDoctor: ["Could a medicine cause this?"] },
    high: { help: H("little-effect", ["CLINICAL"]), doctor: { text: "With fever or pain, see your doctor to find the cause.", urgency: "routine" }, askDoctor: ["Do I need treatment for an infection?"] }
  },
  "eosinophils": {
    high: { help: H("little-effect", ["CLINICAL"]), doctor: { text: "Ask your doctor about allergy or a deworming tablet.", urgency: "routine" }, askDoctor: ["Do I need a stool test or deworming?"] }
  },
  "spo2": {
    low: { help: H("little-effect", ["OCC_SPO2","CLINICAL"]), doctor: { text: "An SpO2 below 94 percent at rest, or any drop with breathlessness, needs a doctor promptly; below 90 percent is an emergency.", urgency: "soon" }, askDoctor: ["Do I need oxygen or a chest check?"] }
  },
  "calcium": {
    low: { help: H("a-little", ["IJMR_DGI","MLP_VITD","CLINICAL"]), doctor: { text: "Ask your doctor to check vitamin D, albumin and magnesium; tingling or cramps need prompt care.", urgency: "routine" }, askDoctor: ["Is my corrected calcium low?"] },
    high: { help: H("little-effect", ["MLP_VITD","CLINICAL"]), doctor: { text: "This needs a doctor to find the cause; very high values with thirst, confusion or vomiting are urgent.", urgency: "soon" }, askDoctor: ["Should my PTH and vitamin D be checked?"] }
  },
  "vitamin-d": {
    low: { help: H("a-little", ["MLP_VITD"]), doctor: { text: "Ask your doctor whether you need a vitamin D supplement and at what dose.", urgency: "routine" }, askDoctor: ["What dose should I take and for how long?"] }
  },
  "crp": {
    high: { help: H("little-effect", ["CLINICAL"]), doctor: { text: "With fever or pain, see your doctor to find the cause; a very high CRP needs prompt care.", urgency: "routine" }, askDoctor: ["Where is the inflammation?"] }
  },
  "esr": {
    high: { help: H("little-effect", ["CLINICAL"]), doctor: { text: "ESR alone is not a diagnosis; your doctor reads it with your symptoms.", urgency: "routine" }, askDoctor: ["Do I need other tests?"] }
  },
  "ferritin": {
    low: { help: H("a-little", ["MLP_IRON"]), doctor: { text: "Ask your doctor about iron tablets and the cause (heavy periods, poor intake, bleeding).", urgency: "routine" }, askDoctor: ["Do I need iron tablets, and for how long?"] },
    high: { help: H("little-effect", ["MLP_HEMOCHROM","CLINICAL"]), doctor: { text: "Ask your doctor to check transferrin saturation, which shows whether iron is truly overloaded.", urgency: "routine" }, askDoctor: ["Is this inflammation or iron overload?"] }
  },
  "vitamin-b12": {
    low: { help: H("a-little", ["MLP_B12","ADA_SOC"]), doctor: { text: "Ask your doctor about B12 tablets or injections, sooner with tingling, numbness or memory problems.", urgency: "routine" }, askDoctor: ["Do I need tablets or injections?"] }
  },
  "folate": {
    low: { help: H("a-lot", ["MLP_FOLATE"]), doctor: { text: "Ask your doctor to check B12 too before taking folic acid alone (high folic acid can hide a low B12).", urgency: "routine" }, askDoctor: ["Should I take folic acid, and how much?"] }
  },
  "sperm-concentration": {
    low: { help: H("a-little", ["EAU2025"]), doctor: { text: "If the repeat test is also low, ask a urologist or andrologist to examine you and check your hormones.", urgency: "routine" }, askDoctor: ["Should I see an andrologist?","Do I have a varicocele?"] }
  },
  "total-sperm-count": {
    low: { help: H("a-little", ["EAU2025"]), doctor: { text: "If the repeat test is also low, ask a urologist or andrologist to examine you and check your hormones.", urgency: "routine" }, askDoctor: ["Should I see an andrologist?","Do I have a varicocele?"] }
  },
  "total-motility": {
    low: { help: H("a-little", ["EAU2025"]), doctor: { text: "If the repeat test is also low, ask a urologist or andrologist to examine you and check your hormones.", urgency: "routine" }, askDoctor: ["Should I see an andrologist?","Do I have a varicocele?"] }
  },
  "progressive-motility": {
    low: { help: H("a-little", ["EAU2025"]), doctor: { text: "If the repeat test is also low, ask a urologist or andrologist to examine you and check your hormones.", urgency: "routine" }, askDoctor: ["Should I see an andrologist?","Do I have a varicocele?"] }
  },
  "sperm-morphology": {
    low: { help: H("a-little", ["EAU2025"]), doctor: { text: "If the repeat test is also low, ask a urologist or andrologist to examine you and check your hormones.", urgency: "routine" }, askDoctor: ["Should I see an andrologist?","Do I have a varicocele?"] }
  },
  "sperm-vitality": {
    low: { help: H("a-little", ["EAU2025"]), doctor: { text: "If the repeat test is also low, ask a urologist or andrologist to examine you and check your hormones.", urgency: "routine" }, askDoctor: ["Should I see an andrologist?","Do I have a varicocele?"] }
  },
  "semen-volume": {
    low: { help: H("little-effect", ["EAU2025"], "Diet has little effect on this result; it often comes from how the sample was collected, so a repeat test comes first"), doctor: { text: "Repeat the test with a complete sample after 2 to 5 days of abstinence; low volume with acidic pH needs a scan for duct blockage (EAU).", urgency: "routine" }, askDoctor: ["Was my sample complete?","Do I need a scan?"] }
  }
};

/** The organ of every organ-panel key (src/report/organPanels.ts), for the top-up and the unknown-key answer. */
export const ELEMENT_ORGAN: Record<string, string> = {
  "alt": "liver", "ast": "liver", "alp": "liver", "ggt": "liver", "bilirubin": "liver", "albumin": "liver", "direct-bilirubin": "liver", "indirect-bilirubin": "liver", "total-protein": "liver",
  "creatinine": "kidney", "egfr": "kidney", "urea": "kidney", "bun": "kidney", "uric-acid": "kidney", "sodium": "kidney", "potassium": "kidney", "chloride": "kidney", "bicarbonate": "kidney",
  "ldl": "heart", "hdl": "heart", "triglycerides": "heart", "total-cholesterol": "heart", "troponin": "heart", "homocysteine": "heart", "lipoprotein-a": "heart", "bnp": "heart",
  "fasting-glucose": "pancreas", "hba1c": "pancreas", "post-prandial-glucose": "pancreas", "fasting-insulin": "pancreas", "c-peptide": "pancreas",
  "tsh": "thyroid", "t4": "thyroid", "t3": "thyroid", "free-t4": "thyroid", "free-t3": "thyroid", "anti-tpo": "thyroid",
  "hemoglobin": "blood", "wbc": "blood", "rbc": "blood", "platelets": "blood", "hematocrit": "blood", "mcv": "blood", "mch": "blood", "rdw-cv": "blood", "neutrophils": "blood", "lymphocytes": "blood", "monocytes": "blood", "eosinophils": "blood", "basophils": "blood", "absolute-neutrophils": "blood", "absolute-lymphocytes": "blood", "absolute-monocytes": "blood", "absolute-eosinophils": "blood", "absolute-basophils": "blood", "pt-inr": "blood", "aptt": "blood", "fibrinogen": "blood",
  "spo2": "lungs",
  "calcium": "bone", "vitamin-d": "bone", "phosphorus": "bone",
  "crp": "immune", "esr": "immune", "procalcitonin": "immune", "iron-serum": "immune", "uibc": "immune", "tibc": "immune", "ferritin": "immune",
  "vitamin-b12": "brain", "folate": "brain",
  "semen-volume": "reproductive", "sperm-concentration": "reproductive", "total-sperm-count": "reproductive", "total-motility": "reproductive", "progressive-motility": "reproductive", "non-progressive-motility": "reproductive", "non-motile": "reproductive", "sperm-morphology": "reproductive", "semen-round-cells": "reproductive", "semen-ph": "reproductive", "amh": "reproductive", "fsh": "reproductive", "lh": "reproductive", "estradiol": "reproductive", "progesterone": "reproductive", "prolactin": "reproductive", "testosterone": "reproductive", "dheas": "reproductive", "sperm-vitality": "reproductive"
};

/* ── today's content (kept until the content port; DESIGN 4.2 replaces it) ────────────────
 * Curated "how to eat" per legacy food, keyed by its display name so F() attaches it. */
const HOW_TO_EAT: Record<string, string> = {
  "Spinach & dark greens": "Serve lightly cooked or sautéed. Add lemon after cooking to improve plant-iron absorption.",
  Beetroot: "Serve boiled, roasted, or in a salad two to three times per week.",
  Pomegranate: "Use fresh seeds as a morning or daytime snack.",
  "Dates & jaggery": "Use dates as a small snack. Keep jaggery portions modest because it is still added sugar.",
  "Citrus / amla": "Serve fresh with an iron-rich meal; avoid prolonged cooking because vitamin C is heat-sensitive.",
  "Lean meat / liver":
    "Cook thoroughly and keep portions moderate; for a young child (from 6 months), mash or mince it finely. Liver may not suit pregnancy or some medical conditions.",
  Eggs: "Serve boiled, poached, or lightly cooked as part of breakfast or another balanced meal.",
  "Milk & curd": "Use milk or unsweetened curd as part of a meal or snack, according to tolerance.",
  Fish: "Choose steamed, baked, or grilled fish instead of deep-fried fish.",
  "Fortified cereals / nutritional yeast": "Check the label for vitamin B12 fortification and follow the serving size.",
  "Leafy greens": "Serve lightly cooked in dal, soup, or vegetables on most days.",
  "Beans & legumes": "Soak when appropriate and cook thoroughly; include as dal, beans, or a mixed meal.",
  "Citrus & berries": "Use fresh fruit as a snack or alongside a meal.",
  "Sunlight (10 to 20 min)": "Safe sun exposure varies by skin type, season, location, and medical advice.",
  "Fatty fish (salmon, sardine)": "Choose grilled, baked, or steamed fish in moderate portions.",
  "Egg yolk": "Serve well cooked as part of a balanced meal.",
  "Sun-exposed mushrooms": "Cook mushrooms thoroughly and use them in a meal.",
  "Fortified milk": "Check the label for vitamin D and calcium fortification and follow the serving size.",
  "Paneer / cheese": "Choose fresh paneer or a modest portion of cheese, preferably without deep frying.",
  "Sesame (til) & ragi": "Use sesame in meals and ragi as porridge, roti, or dosa.",
  "Drumstick & methi greens": "Cook in vegetables, dal, sambar, or soup.",
  "Oats / whole grains": "Use porridge, overnight oats, or minimally processed whole grains.",
  "Nuts (almond, walnut)": "Use a small unsalted handful as a snack or meal topping.",
  "Flax & chia seeds": "Use ground flaxseed or soaked chia in a modest daily serving.",
  Garlic: "Use in regular cooking; raw garlic may irritate the stomach in some people.",
  "Bitter gourd (karela)": "Use cooked bitter gourd as part of a balanced meal; do not replace diabetes treatment with juice.",
  "Fenugreek (methi)": "Use methi leaves in meals or a small amount of soaked seed if medically suitable.",
  "Jamun (black plum)": "Choose fresh seasonal fruit in a moderate portion.",
  "Barley & millets": "Use minimally processed barley or millet in roti, porridge, or mixed meals.",
  "Whole pulses / moong": "Soak when appropriate, cook thoroughly, and serve as dal or a mixed meal.",
  Turmeric: "Use as a culinary spice. Supplements need clinician review because they can interact with medicines.",
  "Amla (Indian gooseberry)": "Use fresh amla or an unsweetened preparation as part of a meal or snack.",
  "Green tea": "Use unsweetened between meals if tolerated; avoid excessive intake.",
  "Moong dal": "Serve well-cooked as a light dal, khichdi, or soup.",
  "Bottle gourd (lauki)": "Use cooked in soup or vegetables. Discard any bitter-tasting bottle gourd or its juice.",
  Apple: "Use one whole fruit with the peel when tolerated.",
  Berries: "Use a small serving of fresh or unsweetened frozen berries.",
  "Ginger, garlic, tulsi": "Use normal culinary amounts in meals or an unsweetened infusion.",
  "Ginger & tulsi": "Use as an unsweetened infusion if tolerated.",
  "Honey + warm water": "Honey is added sugar; keep the portion small and do not use it for children under one year.",
  "Turmeric milk": "Use a small culinary amount of turmeric in unsweetened milk if tolerated.",
  "Brahmi & turmeric": "Herbal preparations may interact with medicines; use only after qualified clinical review.",
  "Warm milk + nuts": "Use unsweetened milk with a small portion of unsalted nuts if tolerated.",
  "Coconut water": "Use a moderate serving only when potassium and fluid intake are not medically restricted.",
  Banana: "Use one small fruit as a snack when potassium intake is not restricted.",
  "Colorful vegetables": "Aim for a varied mix of lightly cooked vegetables across meals.",
  "Curd (probiotic)": "Choose fresh, unsweetened curd as part of a meal if tolerated."
};

const ROLE_BY_GROUP: Record<FoodItem["group"], FoodRole> = { fruit: "snack", vegetable: "main", grain: "main", protein: "main", drink: "drink", herb: "habit" };
const LEGACY_ROLE: Record<string, FoodRole> = {
  Eggs: "breakfast", "Egg yolk": "breakfast", "Eggs & protein foods": "breakfast", "Milk & curd": "breakfast", "Milk & paneer": "breakfast",
  "Fortified milk": "breakfast", "Dairy / curd": "breakfast", Dairy: "breakfast", "Curd (probiotic)": "breakfast",
  "Fortified cereals / nutritional yeast": "breakfast", "Oats / whole grains": "breakfast",
  "Nuts (almond, walnut)": "snack", "Nuts & seeds": "snack", "Flax & chia seeds": "snack", "Brazil nuts & seeds (selenium)": "snack",
  "Fenugreek (methi)": "main", "Ginger, garlic, tulsi": "habit", Turmeric: "habit", Garlic: "habit", "Olive oil": "habit",
  "Light salt + balanced fluids": "habit", "Iodized salt (in moderation)": "habit", "Sunlight (10 to 20 min)": "habit", "Balanced plate": "habit"
};
/** Safety tags of the legacy foods, so the report context reads them like the evidence foods. */
const LEGACY_TAGS: Record<string, FoodTag[]> = {
  "Spinach & dark greens": ["vitK"], "Leafy greens": ["vitK"], "Drumstick & methi greens": ["vitK"], "Calcium & antioxidant greens": ["vitK"],
  "Dates & jaggery": ["kHigh", "addedSugar"], "Citrus / amla": ["vitCWithMeal"], "Lean meat / liver": ["ironBoost", "liver", "highProtein"],
  Eggs: ["highProtein"], "Eggs & protein foods": ["highProtein"], "Milk & curd": ["pRich"], "Fortified milk": ["pRich"], "Paneer / cheese": ["pRich"],
  "Dairy / curd": ["pRich"], Dairy: ["pRich"], "Milk & paneer": ["pRich"], "Beans & legumes": ["pRich", "kRich"], "Beans & lentils": ["pRich", "kRich"],
  "Pulses & dal": ["highProtein", "kRich"], "Soy / tofu": ["highProtein"], "Fish / chicken": ["fish", "highProtein"],
  Fish: ["fish"], "Fatty fish (salmon, sardine)": ["fish"], "Small fish with bones": ["fish"], "Fatty fish (omega-3)": ["fish"], "Fish & seafood (iodine)": ["fish"],
  "Nuts (almond, walnut)": ["nut"], "Nuts & seeds": ["nut", "seed", "pRich"], "Brazil nuts & seeds (selenium)": ["nut"], "Flax & chia seeds": ["seed"],
  "Sesame (til) & ragi": ["seed"], Avocado: ["kRich"], "Green tea": ["caffeine"], "Papaya (incl. leaf juice)": ["herbal"],
  Banana: ["kHigh", "kRich"], "Banana (vitamin B6)": ["kHigh", "kRich"], "Coconut water": ["kHigh", "kRich", "juice"], Orange: ["kHigh", "kRich"],
  "Potato & sweet potato": ["kHigh", "kRich"],
  // Light salt is potassium chloride: a concentrated potassium source, so a high potassium hides it.
  "Light salt + balanced fluids": ["kHigh", "kRich"],
  "Adequate water": ["fluidPush"], "Plenty of water": ["fluidPush"], "Water & fluids": ["fluidPush"], Water: ["fluidPush"], "Water & whole foods": ["fluidPush"]
};
/** Go-easy legacy items that limit an eat food of another result (the clash rule, step 6). */
const LEGACY_LIMITS: Record<string, string[]> = {
  "Banana, coconut water, potato": ["banana", "coconut-water", "potato-and-sweet-potato", "tomato-potato-and-sweet-potato", "banana-and-potato", "light-salt-balanced-fluids"],
  "Sugar & sweets": ["dates-and-jaggery"],
  Sugar: ["dates-and-jaggery"],
  "Red & organ meat": ["lean-meat-liver", "liver-small-portion"]
};

/** A legacy eat food (role, tags and how to eat attached by name). */
const F = (emoji: string, name: string, group: FoodItem["group"], why: string, sourceRefs: string[], diet?: FoodItem["diet"]): FoodItem => ({
  id: slugId(name),
  emoji,
  name,
  group,
  why,
  sourceRefs,
  role: LEGACY_ROLE[name] ?? ROLE_BY_GROUP[group],
  ...(LEGACY_TAGS[name] ? { tags: LEGACY_TAGS[name] } : {}),
  ...(diet ? { diet } : {}),
  ...(HOW_TO_EAT[name] ? { howToEat: HOW_TO_EAT[name] } : {})
});
/** A legacy go-easy item: no meal role. */
const G = (emoji: string, name: string, group: FoodItem["group"], why: string, sourceRefs: string[], diet?: FoodItem["diet"]): FoodItem => ({
  id: slugId(name),
  emoji,
  name,
  group,
  why,
  sourceRefs,
  ...(LEGACY_LIMITS[name] ? { limits: LEGACY_LIMITS[name] } : {}),
  ...(diet ? { diet } : {})
});

const ADA = "ADA";
const NIN = "ICMR-NIN";
const WHO = "WHO";
const HARV = "HARVARD";
const NIH = "NIH";
const CHARAKA = "charaka_samhita_sharma_1949";
const BHAVA = "bhavaprakasha_nighantu_1933";
const DHANV = "dhanvantari_nighantu_1896";

const IRON_RAISE: FoodItem[] = [
  F("🥬", "Spinach & dark greens", "vegetable", "plant iron + folate", [NIN]),
  F("🫘", "Beetroot", "vegetable", "folate & iron support", [DHANV]),
  F("🍎", "Pomegranate", "fruit", "classical blood-builder (raktavardhaka)", [BHAVA]),
  F("🌰", "Dates & jaggery", "fruit", "iron-rich", [BHAVA]),
  F("🍋", "Citrus / amla", "fruit", "vitamin C boosts iron absorption", [NIN]),
  F("🍗", "Lean meat / liver", "protein", "heme iron, best absorbed", [NIH], "nonveg")
];
const LEGACY_IRON_GOEASY: FoodItem[] = [G("☕", "Tea/coffee with meals", "drink", "tannins block iron absorption", [NIN])];

const B12_FOLATE: FoodItem[] = [
  F("🥚", "Eggs", "protein", "vitamin B12 + protein", [NIH], "egg"),
  F("🥛", "Milk & curd", "protein", "B12 source", [NIH]),
  F("🐟", "Fish", "protein", "rich in B12", [NIH], "nonveg"),
  F("🌾", "Fortified cereals / nutritional yeast", "grain", "plant B12 for vegetarians", [NIH]),
  F("🥬", "Leafy greens", "vegetable", "folate", [NIN]),
  F("🫘", "Beans & legumes", "protein", "folate", [NIN]),
  F("🍊", "Citrus & berries", "fruit", "folate + vitamin C", [HARV])
];

const VIT_D: FoodItem[] = [
  F("🌞", "Sunlight (10 to 20 min)", "herb", "skin makes vitamin D", [WHO]),
  F("🐟", "Fatty fish (salmon, sardine)", "protein", "richest food source", [NIH], "nonveg"),
  F("🥚", "Egg yolk", "protein", "vitamin D", [NIH], "egg"),
  F("🍄", "Sun-exposed mushrooms", "vegetable", "plant vitamin D", [HARV]),
  F("🥛", "Fortified milk", "protein", "vitamin D + calcium", [NIN])
];

const LEGACY_CALCIUM: FoodItem[] = [
  F("🥛", "Milk & curd", "protein", "calcium", [NIN]),
  F("🧀", "Paneer / cheese", "protein", "calcium + protein", [NIN]),
  F("🌰", "Sesame (til) & ragi", "grain", "very calcium-rich (classical)", [BHAVA]),
  F("🥬", "Drumstick & methi greens", "vegetable", "calcium & vitamin K", [NIN]),
  F("🐟", "Small fish with bones", "protein", "calcium + vitamin D", [NIH], "nonveg")
];

const LIPID_LOWER: FoodItem[] = [
  F("🌾", "Oats / whole grains", "grain", "soluble fiber lowers LDL", [HARV]),
  F("🥜", "Nuts (almond, walnut)", "protein", "good fats", [HARV]),
  F("🐟", "Fatty fish (omega-3)", "protein", "lowers triglycerides", [HARV], "nonveg"),
  F("🌱", "Flax & chia seeds", "protein", "plant omega-3 (ALA)", [HARV]),
  F("🥬", "Leafy greens", "vegetable", "fiber & antioxidants", [NIN]),
  F("🧄", "Garlic", "herb", "supports cholesterol", [BHAVA])
];
const LEGACY_LIPID_GOEASY: FoodItem[] = [
  G("🍟", "Fried / trans fats", "protein", "raise LDL", [WHO]),
  G("🍬", "Refined carbs & sweets", "grain", "raise triglycerides", [ADA])
];

const HDL_RAISE: FoodItem[] = [
  F("🐟", "Fatty fish (omega-3)", "protein", "raises good (HDL) cholesterol", [HARV], "nonveg"),
  F("🌱", "Flax & chia seeds", "protein", "plant omega-3 raises HDL", [HARV]),
  F("🥜", "Nuts & seeds", "protein", "good fats", [HARV]),
  F("🫒", "Olive oil", "protein", "unsaturated fat", [HARV]),
  F("🥑", "Avocado", "fruit", "monounsaturated fat", [HARV])
];
const HDL_GOEASY: FoodItem[] = [G("🚬", "Smoking", "herb", "lowers HDL", [WHO]), G("🍬", "Refined carbs", "grain", "lower HDL", [ADA])];

const SUGAR_LOWER: FoodItem[] = [
  F("🥒", "Bitter gourd (karela)", "vegetable", "traditionally used to help steady blood sugar", [CHARAKA, BHAVA]),
  F("🌱", "Fenugreek (methi)", "herb", "slows sugar absorption", [CHARAKA]),
  F("🫐", "Jamun (black plum)", "fruit", "a classical fruit for steadier blood sugar", [BHAVA, DHANV]),
  F("🌾", "Barley & millets", "grain", "low-GI grains", [CHARAKA]),
  F("🫛", "Whole pulses", "protein", "low-GI protein + fiber", [NIN])
];
const LEGACY_SUGAR_GOEASY: FoodItem[] = [
  G("🍚", "White rice & maida", "grain", "spike blood sugar", [ADA]),
  G("🍬", "Sugar & sweets", "grain", "raise HbA1c", [ADA]),
  G("🥤", "Sugary drinks", "drink", "rapid glucose spike", [WHO])
];

const LIVER_SOOTHE: FoodItem[] = [
  F("🥬", "Leafy greens", "vegetable", "ease liver fat & inflammation", [HARV]),
  F("🟡", "Turmeric", "herb", "curcumin may ease liver inflammation", [DHANV]),
  F("🫐", "Amla", "fruit", "vitamin C; traditionally used for the liver", [BHAVA]),
  F("🍵", "Green tea", "drink", "polyphenols may help lower liver fat", [HARV]),
  F("🫛", "Moong dal", "protein", "light, easy on the liver", [CHARAKA])
];
const LEGACY_LIVER_GOEASY: FoodItem[] = [
  G("🍺", "Alcohol", "drink", "harms liver cells", [WHO]),
  G("🍟", "Fried & oily food", "protein", "adds liver fat", [HARV]),
  G("🍬", "Sugar", "grain", "drives fatty liver", [ADA])
];

const KIDNEY_EASE: FoodItem[] = [
  F("💧", "Adequate water", "drink", "keeps filtration smooth", [WHO]),
  F("🥒", "Bottle gourd (lauki)", "vegetable", "cooling, gentle diuretic", [BHAVA]),
  F("🍎", "Apple", "fruit", "low-potassium, fiber", [NIN]),
  F("🫐", "Berries", "fruit", "antioxidants, low potassium", [HARV])
];
const LEGACY_KIDNEY_GOEASY: FoodItem[] = [
  G("🧂", "Salt & pickles", "vegetable", "raise BP, strain kidney", [WHO]),
  G("🥩", "Excess protein", "protein", "raises creatinine/urea load", [NIN], "nonveg")
];

const URIC_LOWER: FoodItem[] = [
  F("💧", "Plenty of water", "drink", "helps the kidneys clear uric acid", [WHO]),
  F("🍒", "Cherries & berries", "fruit", "lower uric acid", [HARV]),
  F("🍋", "Citrus / amla", "fruit", "vitamin C lowers urate", [NIH]),
  F("🥬", "Vegetables", "vegetable", "alkalizing, low purine", [NIN])
];
const LEGACY_URIC_GOEASY: FoodItem[] = [
  G("🥩", "Red & organ meat", "protein", "high purine", [NIH], "nonveg"),
  G("🍺", "Alcohol / beer", "drink", "raises uric acid", [WHO]),
  G("🥤", "Fructose drinks", "drink", "raise urate", [HARV])
];

const THYROID_HYPO: FoodItem[] = [
  F("🐟", "Fish & seafood (iodine)", "protein", "iodine for hormone synthesis", [NIN], "nonveg"),
  F("🧂", "Iodized salt (in moderation)", "herb", "vegetarian iodine source", [NIN, WHO]),
  F("🥜", "Brazil nuts & seeds (selenium)", "protein", "selenium supports thyroid", [HARV]),
  F("🥛", "Dairy / curd", "protein", "iodine & vitamin D", [NIN]),
  F("🫐", "Amla", "fruit", "vitamin C, rasayana", [BHAVA])
];
const THYROID_GOEASY: FoodItem[] = [G("🥦", "Excess raw cruciferous", "vegetable", "goitrogens: cook them", [HARV])];

const PROTEIN_ALBUMIN: FoodItem[] = [
  F("🥚", "Eggs", "protein", "complete protein", [NIH], "egg"),
  F("🫛", "Pulses & dal", "protein", "plant protein", [NIN]),
  F("🥛", "Milk & paneer", "protein", "protein + calcium", [NIN]),
  F("🫘", "Soy / tofu", "protein", "complete plant protein", [HARV]),
  F("🐟", "Fish / chicken", "protein", "lean protein", [NIH], "nonveg"),
  F("🌰", "Nuts & seeds", "protein", "protein + good fats", [HARV])
];

const PLATELET_RAISE: FoodItem[] = [
  F("🍈", "Papaya (incl. leaf juice)", "fruit", "supports platelet recovery", [NIH]),
  F("🥬", "Leafy greens", "vegetable", "folate & vitamin K", [NIN]),
  F("🍎", "Pomegranate", "fruit", "blood-building", [BHAVA]),
  F("🎃", "Pumpkin", "vegetable", "vitamin A supports platelets", [HARV])
];

const IMMUNE_ANTI: FoodItem[] = [
  F("🫐", "Amla & citrus", "fruit", "vitamin C", [BHAVA]),
  F("🫚", "Ginger, garlic, tulsi", "herb", "classical immunity herbs", [CHARAKA]),
  F("🟡", "Turmeric", "herb", "anti-inflammatory", [DHANV]),
  F("🥦", "Colorful vegetables", "vegetable", "antioxidants and zinc", [HARV]),
  F("🥛", "Curd (probiotic)", "protein", "gut immunity", [NIN])
];

const POTASSIUM_RAISE: FoodItem[] = [
  F("🍌", "Banana", "fruit", "potassium-rich", [HARV]),
  F("🥥", "Coconut water", "drink", "natural potassium", [NIN]),
  F("🍊", "Orange", "fruit", "potassium + vitamin C", [HARV]),
  F("🥔", "Potato & sweet potato", "vegetable", "potassium", [NIN])
];

const GENERIC_MAINTAIN: FoodItem[] = [
  F("🥗", "Balanced plate", "vegetable", "half veg/fruit, whole grains, protein", [HARV]),
  F("🥬", "Vegetables & fruit", "vegetable", "vitamins, minerals, fiber", [NIN]),
  F("💧", "Water & whole foods", "drink", "keep it steady", [WHO])
];

type LegacyFix = Omit<ElementFix, "help">;
type LegacySet = { low?: LegacyFix; high?: LegacyFix; maintain?: ElementFix };
type LegacyMeta = { help: HelpInfo; doctor?: DoctorLine; askDoctor?: string[]; sharedNote?: string; variants?: ElementFix["variants"] };

/** A normal row: in range, so diet has little effect on it. */
const IN_RANGE_HELP = H("not-a-concern", ["CLINICAL"], "Diet has little effect on this result; it is in range");

/* Semen parameters: the male fertility plan (MALE_FERTILITY) with a per-marker "why". The
 * 3-month retest and the herb note are the group's shared note, shown once. */
const shukraFix = (why: string, note?: string): LegacySet => ({
  low: { why, eat: MALE_FERTILITY.eat, goEasy: MALE_FERTILITY.goEasy, ...(note ? { note } : {}), sharedNote: SEMEN_SHARED_NOTE },
  maintain: {
    why: "It is within the WHO reference limit. Keep the same diet and habits going.",
    help: IN_RANGE_HELP,
    eat: MALE_FERTILITY.eat.slice(0, 6)
  }
});

/** Today's entries with foods. The old "treated medically" entries are replaced by EVIDENCE_FIX. */
const LEGACY_FIX: Record<string, LegacySet> = {
  // ── Liver ──
  alt: { high: { why: "Raised ALT usually means liver-cell stress, from fatty liver, alcohol, medicines or viral hepatitis.", eat: LIVER_SOOTHE, goEasy: LEGACY_LIVER_GOEASY } },
  ast: { high: { why: "Raised AST points to liver (or muscle) cell injury, for example from fatty liver, alcohol or medication.", eat: LIVER_SOOTHE, goEasy: LEGACY_LIVER_GOEASY } },
  alp: { high: { why: "High ALP can come from the liver/bile ducts or growing/repairing bone.", eat: LIVER_SOOTHE, goEasy: LEGACY_LIVER_GOEASY } },
  ggt: { high: { why: "High GGT tracks alcohol intake and bile-duct/fatty-liver stress.", eat: LIVER_SOOTHE, goEasy: LEGACY_LIVER_GOEASY } },
  bilirubin: { high: { why: "High bilirubin means the liver is clearing it slowly, or red cells are breaking down faster.", eat: LIVER_SOOTHE, goEasy: LEGACY_LIVER_GOEASY } },
  "direct-bilirubin": { high: { why: "High direct (conjugated) bilirubin suggests bile flow is obstructed or the liver is inflamed.", eat: LIVER_SOOTHE, goEasy: LEGACY_LIVER_GOEASY } },
  "indirect-bilirubin": { high: { why: "High indirect bilirubin often means faster red-cell breakdown or Gilbert's syndrome.", eat: IRON_RAISE, goEasy: LEGACY_LIVER_GOEASY } },
  albumin: {
    low: { why: "Low albumin comes from low protein intake, liver disease, inflammation or kidney loss.", eat: PROTEIN_ALBUMIN },
    high: { why: "High albumin usually means dehydration: drink more water.", eat: [F("💧", "Water & fluids", "drink", "rehydrate", [WHO]), F("🥥", "Coconut water", "drink", "rehydrates with natural electrolytes", [NIN])] }
  },
  "total-protein": { low: { why: "Low total protein reflects poor protein intake, malabsorption or liver/kidney loss.", eat: PROTEIN_ALBUMIN } },

  // ── Kidney ──
  creatinine: { high: { why: "High creatinine means the kidneys are filtering less well, often from diabetes, high blood pressure, dehydration or substances that harm the kidneys.", eat: KIDNEY_EASE, goEasy: LEGACY_KIDNEY_GOEASY } },
  egfr: { low: { why: "Low eGFR means reduced kidney filtration, usually from long-standing diabetes or high blood pressure.", eat: KIDNEY_EASE, goEasy: LEGACY_KIDNEY_GOEASY, note: "If eGFR is low, ask your doctor about potassium/protein limits." } },
  urea: { high: { why: "High urea (BUN) comes from dehydration, high protein intake or reduced kidney clearance.", eat: KIDNEY_EASE, goEasy: LEGACY_KIDNEY_GOEASY } },
  "uric-acid": { high: { why: "High uric acid builds up from purine-rich food, alcohol, fructose or reduced excretion (gout risk).", eat: URIC_LOWER, goEasy: LEGACY_URIC_GOEASY } },

  // ── Electrolytes ──
  sodium: {
    low: { why: "Low sodium often reflects fluid balance, certain medicines or kidney/hormone causes.", eat: [F("🧂", "Light salt + balanced fluids", "vegetable", "restore balance gently", [WHO]), F("🥥", "Coconut water", "drink", "electrolytes", [NIN])], note: "Don't over-drink plain water; review medicines with your doctor." },
    high: { why: "High sodium usually means dehydration or too much salt.", eat: [F("💧", "Water", "drink", "rehydrate", [WHO]), F("🥬", "Fresh vegetables & fruit", "vegetable", "potassium balances sodium", [NIN])], goEasy: [G("🧂", "Salt, pickles, papad", "vegetable", "cut added salt", [WHO])] }
  },
  potassium: {
    low: { why: "Low potassium comes from vomiting/diarrhea, diuretics or low intake.", eat: POTASSIUM_RAISE },
    high: { why: "High potassium can come from kidney issues or some blood pressure medicines, and it needs care.", eat: [F("🍎", "Apple & berries", "fruit", "lower-potassium fruit", [NIN]), F("🍚", "White rice & refined grains", "grain", "low-potassium staple while levels settle", [NIN])], goEasy: [G("🍌", "Banana, coconut water, potato", "fruit", "high in potassium: limit", [WHO])] }
  },
  phosphorus: {
    low: { why: "Low phosphorus comes from poor intake, vitamin-D deficiency or malabsorption.", eat: [F("🥛", "Dairy", "protein", "phosphorus + calcium", [NIN]), F("🌰", "Nuts & seeds", "protein", "phosphorus", [HARV]), F("🫛", "Beans & lentils", "protein", "phosphorus", [NIN])] },
    high: { why: "High phosphorus usually relates to reduced kidney clearance.", eat: KIDNEY_EASE, goEasy: [G("🥤", "Cola & processed food", "drink", "added phosphates", [HARV])] }
  },

  // ── Heart / lipids ──
  ldl: { high: { why: "High LDL ('bad' cholesterol) comes from saturated/trans fat, refined carbs, low fiber, low activity or genetics.", eat: LIPID_LOWER, goEasy: LEGACY_LIPID_GOEASY } },
  "total-cholesterol": { high: { why: "High total cholesterol reflects diet (saturated fat), weight, activity and genetics.", eat: LIPID_LOWER, goEasy: LEGACY_LIPID_GOEASY } },
  hdl: { low: { why: "Low HDL ('good' cholesterol) comes from inactivity, smoking, excess refined carbs or extra weight.", eat: HDL_RAISE, goEasy: HDL_GOEASY } },
  triglycerides: { high: { why: "High triglycerides come from sugar/refined carbs, alcohol, excess calories or uncontrolled diabetes.", eat: LIPID_LOWER, goEasy: LEGACY_SUGAR_GOEASY } },
  "lipoprotein-a": { high: { why: "Lipoprotein(a) is largely genetic; a heart-healthy diet still helps overall risk.", eat: LIPID_LOWER, goEasy: LEGACY_LIPID_GOEASY } },
  homocysteine: { high: { why: "High homocysteine usually means low B12, folate or B6.", eat: [...B12_FOLATE, F("🍌", "Banana (vitamin B6)", "fruit", "vitamin B6", [HARV])] } },

  // ── Pancreas / sugar ──
  "fasting-glucose": { high: { why: "High fasting glucose means insulin isn't keeping morning sugar in range (prediabetes/diabetes).", eat: SUGAR_LOWER, goEasy: LEGACY_SUGAR_GOEASY } },
  hba1c: { high: { why: "High HbA1c reflects high average blood glucose over about 3 months, from insulin resistance or diabetes.", eat: SUGAR_LOWER, goEasy: LEGACY_SUGAR_GOEASY } },
  "post-prandial-glucose": { high: { why: "High post-meal glucose means meals raise sugar too much, often from refined carbs and large portions.", eat: SUGAR_LOWER, goEasy: LEGACY_SUGAR_GOEASY } },
  "fasting-insulin": { high: { why: "High fasting insulin signals insulin resistance: the body needs more insulin to manage sugar.", eat: SUGAR_LOWER, goEasy: LEGACY_SUGAR_GOEASY } },
  "c-peptide": { high: { why: "High C-peptide tracks high insulin output (insulin resistance).", eat: SUGAR_LOWER, goEasy: LEGACY_SUGAR_GOEASY } },

  // ── Thyroid ──
  tsh: {
    high: { why: "High TSH means an underactive thyroid (hypothyroid): the body asks for more hormone.", eat: THYROID_HYPO, goEasy: THYROID_GOEASY, note: "Take thyroid medicine on an empty stomach, away from calcium/iron." },
    low: { why: "Low TSH means an overactive thyroid (hyperthyroid).", eat: [F("🥬", "Calcium & antioxidant greens", "vegetable", "support bones during hyperthyroid", [NIN]), F("🥛", "Dairy", "protein", "calcium", [NIN])], goEasy: [G("🧂", "Excess iodine / kelp", "protein", "can worsen hyperthyroid", [NIH])], note: "Hyperthyroid needs medical treatment; diet only supports it." }
  },
  t4: { low: { why: "Low T4 reflects an underactive thyroid.", eat: THYROID_HYPO, goEasy: THYROID_GOEASY } },
  t3: { low: { why: "Low T3 reflects an underactive thyroid or illness.", eat: THYROID_HYPO, goEasy: THYROID_GOEASY } },
  "free-t4": { low: { why: "Low free T4 reflects an underactive thyroid.", eat: THYROID_HYPO, goEasy: THYROID_GOEASY } },
  "free-t3": { low: { why: "Low free T3 reflects an underactive thyroid or illness.", eat: THYROID_HYPO, goEasy: THYROID_GOEASY } },
  "anti-tpo": { high: { why: "High anti-TPO means the immune system is targeting the thyroid (autoimmune thyroiditis).", eat: IMMUNE_ANTI, goEasy: THYROID_GOEASY, note: "Autoimmune thyroid is managed medically; anti-inflammatory foods support overall health." } },

  // ── Blood / CBC ──
  hemoglobin: { low: { why: "Low hemoglobin (anemia) is usually iron, vitamin B12 or folate deficiency, or blood loss (periods, GI).", eat: IRON_RAISE, goEasy: LEGACY_IRON_GOEASY } },
  hematocrit: { low: { why: "Low hematocrit goes with anemia, from iron, B12 or folate deficiency or blood loss.", eat: IRON_RAISE, goEasy: LEGACY_IRON_GOEASY } },
  rbc: { low: { why: "Low red-cell count reflects anemia, from nutrient deficiency or blood loss.", eat: IRON_RAISE, goEasy: LEGACY_IRON_GOEASY } },
  mch: { low: { why: "Low MCH tracks iron-deficiency anemia (paler, low-hemoglobin cells).", eat: IRON_RAISE, goEasy: LEGACY_IRON_GOEASY } },
  mcv: {
    low: { why: "Low MCV (small red cells) points to iron deficiency or thalassemia trait.", eat: IRON_RAISE, goEasy: LEGACY_IRON_GOEASY },
    high: { why: "High MCV (large red cells) points to vitamin B12/folate deficiency, alcohol or thyroid.", eat: B12_FOLATE, goEasy: [G("🍺", "Alcohol", "drink", "raises MCV", [WHO])] }
  },
  "rdw-cv": { high: { why: "High RDW means red cells vary in size, often from an early or mixed deficiency of iron, B12 or folate.", eat: [...IRON_RAISE.slice(0, 4), ...B12_FOLATE.slice(0, 2)], goEasy: LEGACY_IRON_GOEASY } },
  platelets: {
    low: { why: "Low platelets can follow viral infection (e.g. dengue), B12/folate deficiency, or immune/marrow causes.", eat: PLATELET_RAISE },
    high: { why: "High platelets often follow infection/inflammation or iron deficiency.", eat: IMMUNE_ANTI }
  },
  wbc: {
    low: { why: "Low white cells (leukopenia) can follow viral infection, some medicines or nutrient deficiency.", eat: [...IMMUNE_ANTI, F("🥚", "Eggs & protein foods", "protein", "build immune cells", [NIH], "egg")] },
    high: { why: "High white cells usually mean the body is fighting an infection or inflammation.", eat: IMMUNE_ANTI }
  },
  eosinophils: { high: { why: "High eosinophils usually mean allergy, asthma or a parasite.", eat: IMMUNE_ANTI } },

  // ── Oxygen ──
  spo2: { low: { why: "Low SpO₂ means blood oxygen is low, from a breathing or lung issue (or anemia).", eat: IRON_RAISE } },

  // ── Bone / vitamins ──
  calcium: {
    low: { why: "Low calcium comes from low intake, vitamin-D deficiency, or parathyroid/kidney issues.", eat: LEGACY_CALCIUM },
    high: { why: "High calcium can come from the parathyroid gland, vitamin-D excess or other causes.", eat: [F("💧", "Plenty of water", "drink", "helps clear excess calcium", [WHO]), F("🍉", "Watermelon & hydrating fruit", "fruit", "fluid-rich, helps flushing", [NIN])] }
  },
  "vitamin-d": { low: { why: "Low vitamin D comes from little sun exposure, darker skin, low intake or malabsorption.", eat: VIT_D } },
  "vitamin-b12": { low: { why: "Low B12 comes from low animal-food intake (vegetarian/vegan), or poor absorption (age, metformin, pernicious anemia).", eat: B12_FOLATE, note: "Strict vegetarians often need a B12 supplement. Ask your doctor." } },
  folate: { low: { why: "Low folate comes from too few greens/legumes, alcohol, or pregnancy demands.", eat: B12_FOLATE } },

  // ── Inflammation / infection ──
  crp: { high: { why: "High CRP signals inflammation or infection somewhere in the body.", eat: IMMUNE_ANTI, goEasy: [G("🍟", "Ultra-processed food", "protein", "pro-inflammatory", [HARV])] } },
  esr: { high: { why: "High ESR is a non-specific sign of inflammation or infection.", eat: IMMUNE_ANTI } },
  ferritin: {
    low: { why: "Low ferritin means low iron stores, the earliest sign of iron deficiency.", eat: IRON_RAISE, goEasy: LEGACY_IRON_GOEASY },
    high: { why: "High ferritin can mean inflammation or iron overload.", eat: IMMUNE_ANTI }
  },

  // ── Semen analysis (higher is better for these; "high" comes from the evidence entries) ──
  "sperm-concentration": shukraFix(
    "Low concentration (oligozoospermia) means fewer sperm per milliliter. Ayurveda calls this kshina shukra (depleted shukra dhatu). Modern studies link a Mediterranean-style diet with zinc, folate, selenium and antioxidants to better sperm quality.",
    "Heat, smoking, alcohol and untreated varicocele are the biggest reversible causes."
  ),
  "total-sperm-count": shukraFix(
    "Total count is concentration × volume, so it reflects overall production by the testes. The same eating pattern applies, along with sleep and stress control that support the hormones driving production."
  ),
  "total-motility": shukraFix(
    "Low motility (asthenozoospermia) means fewer sperm are moving. Motility depends on energy and is harmed by oxidative stress, so antioxidant-rich foods (lycopene, vitamin C and E) and omega-3 fats support it."
  ),
  "progressive-motility": shukraFix(
    "Progressive motility is forward, straight-line movement: the movement that actually reaches the egg, and the most fertility-relevant of the motility measures. The same antioxidant-rich eating pattern supports it.",
    "This is the number to watch on the repeat test."
  ),
  "sperm-morphology": shukraFix(
    "Low normal forms (teratozoospermia) means more sperm are abnormally shaped. Shape is set during maturation, so it is the slowest parameter to change and the most sensitive to oxidative damage and heat."
  ),
  "sperm-vitality": shukraFix(
    "Vitality is the share of sperm that are alive. Low vitality with low motility points to oxidative stress or a genital-tract infection worth ruling out."
  ),
  "semen-volume": shukraFix(
    "Low volume (hypospermia) usually reflects hydration, a short abstinence period, or an incomplete collection before it reflects anything structural.",
    "Check that the sample was complete and that 2 to 5 days of abstinence were kept."
  )
};

/* maintain notes for the most-viewed markers (normal rows) */
const MAINTAIN: Record<string, ElementFix> = {
  hemoglobin: { why: "It is in range: keep iron and B12/folate steady.", help: IN_RANGE_HELP, eat: IRON_RAISE.slice(0, 4) },
  ldl: { why: "It is in range: keep fiber up and saturated fat low.", help: IN_RANGE_HELP, eat: LIPID_LOWER.slice(0, 3) },
  hba1c: { why: "Blood sugar is in range: keep low-GI meals and movement.", help: IN_RANGE_HELP, eat: SUGAR_LOWER.slice(0, 3) },
  "vitamin-d": { why: "It is in range: keep some sun and vitamin-D foods.", help: IN_RANGE_HELP, eat: VIT_D.slice(0, 3) },
  calcium: { why: "It is in range: keep calcium foods coming.", help: IN_RANGE_HELP, eat: LEGACY_CALCIUM.slice(0, 3) }
};

const GENERIC: ElementFix = { why: "This result is in range.", help: IN_RANGE_HELP, eat: GENERIC_MAINTAIN };

/* ── ELEMENT_FIX: the evidence entries, then today's entries with their help level and doctor line ── */
function buildElementFix(): Record<string, ElementFixSet> {
  const out: Record<string, ElementFixSet> = {};
  for (const [key, set] of Object.entries(EVIDENCE_FIX)) out[key] = { ...set };
  for (const [key, set] of Object.entries(LEGACY_FIX)) {
    const into = (out[key] ??= {});
    for (const dir of ["low", "high"] as const) {
      const fix = set[dir];
      if (!fix) continue;
      const meta = LEGACY_META[key]?.[dir];
      into[dir] = {
        ...fix,
        help: meta?.help ?? H("little-effect", ["CLINICAL"]),
        ...(meta?.doctor ? { doctor: meta.doctor } : {}),
        ...(meta?.askDoctor ? { askDoctor: meta.askDoctor } : {}),
        ...(meta?.sharedNote && !fix.sharedNote ? { sharedNote: meta.sharedNote } : {}),
        ...(meta?.variants ? { variants: meta.variants } : {})
      };
    }
    if (set.maintain) into.maintain = set.maintain;
  }
  return out;
}

export const ELEMENT_FIX: Record<string, ElementFixSet> = buildElementFix();

/* ── resolution (DESIGN section 3) ────────────────────────────────────────── */
const INFORMATIONAL_WHY =
  "This test is reported for information only: it has no reference range, so it cannot be labeled low or high. Review it with your doctor alongside the other results.";

/**
 * Step 1: the entry for a result. `abnormal` takes high, then low; `normal` takes the maintain
 * entry. Null when the key has no entry for that direction (the caller then uses the body
 * system's everyday foods).
 */
export function pickEntry(
  elementKey: string,
  status: Exclude<ElementStatusInput, "informational" | "not-found">
): { fix: ElementFix; direction: "low" | "high" | "maintain" } | null {
  const set = ELEMENT_FIX[elementKey];
  if (status === "low") return set?.low ? { fix: set.low, direction: "low" } : null;
  if (status === "high") return set?.high ? { fix: set.high, direction: "high" } : null;
  if (status === "abnormal") {
    if (set?.high) return { fix: set.high, direction: "high" };
    if (set?.low) return { fix: set.low, direction: "low" };
    return null;
  }
  return { fix: set?.maintain ?? MAINTAIN[elementKey] ?? GENERIC, direction: "maintain" };
}

/** A key with no entry (a future key): the body system's everyday foods, help "little effect". */
function unknownKeyEntry(organSlug: string | undefined, ctx: NutritionContext): ElementFix {
  const support = organSupportFor(organSlug, ctx.sex);
  const system = (organSlug && ORGAN_SYSTEM_NAME[organSlug]) || "body";
  return {
    why: `This test is not in this app's food guide yet; these are everyday foods for your ${system}.`,
    help: H("little-effect", ["CLINICAL"]),
    eat: support.eat,
    goEasy: support.goEasy
  };
}

/**
 * The per-result answer every surface shows: the entry for the result (step 1) passed through the
 * report's context (steps 2 to 15, nutrition-context.ts). Old three-argument calls keep working;
 * without `opts.ctx`, a context is built from the patient alone. Null only for "not-found".
 */
export function nutritionForElement(
  elementKey: string,
  status: ElementStatusInput,
  patient?: ReportPatient | null,
  opts: NutritionOptions = {}
): ResolvedElementFix | null {
  if (!elementKey || status === "not-found") return null;
  if (status === "informational") {
    return {
      why: INFORMATIONAL_WHY,
      help: null,
      informational: true,
      direction: "maintain",
      eat: [],
      goEasy: [],
      supportOnly: false,
      leftOut: [],
      toppedUp: false,
      vegHidden: 0,
      variants: [],
      warnings: [],
      sources: []
    };
  }
  const ctx = opts.ctx ?? contextFromPatient(patient);
  const organSlug = opts.organSlug ?? ELEMENT_ORGAN[elementKey];
  const picked = pickEntry(elementKey, status);
  const fix = picked?.fix ?? unknownKeyEntry(organSlug, ctx);
  const direction = picked?.direction ?? (status === "low" ? "low" : "high");
  return applyContext(fix, { key: elementKey, direction, organSlug }, ctx, { vegOnly: opts.vegOnly });
}

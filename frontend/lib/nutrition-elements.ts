/**
 * Element-level nutrition: for every lab result (an organ-panel `elementKey` and its direction),
 * why it is low or high, how much diet can help (the help level and its source), the foods that
 * fit it, the go-easy list, one doctor line and the questions to ask. nutritionForElement is the
 * one resolution function every surface calls (journal, Lab results, /care/foods,
 * /care/elements, Body Health Lab, the organ steps, the consult share), with the same report
 * context, so a result shows the same foods, help level and doctor line everywhere.
 *
 * Content (DESIGN 2026-10-23, section 4.2): every entry is the evidence:diet audit's entry
 * (2026-10-18), ported by scripts/nutrition/port-entries.cjs into the generated block below:
 *  - the 180 key-directions of the organ-panel keys and sperm vitality (Appendix A);
 *  - the tests the analyzer does not read yet (Appendix B and B2) and the other reference-range
 *    keys, inert until the analyzer emits the key;
 *  - the versions of each entry: hormones are sex-neutral with a man's and a woman's version
 *    (A12), a child never gets an adult amount, a weight-loss percentage or an adult-only
 *    threshold, results that can be a normal body change say so, a known pregnancy and normal
 *    total motility get their own wording.
 * The full provenance of every claim is docs/nutrition/EVIDENCE-2026-10-18.md.
 *
 * Educational only. With the report context, every answer passes the safety pipeline of
 * nutrition-context.ts (milk only under 6 months; no honey, whole nuts, tea, alcohol or herbal
 * preparations below their ages; pregnancy, kidney, potassium, sodium, iron, warfarin, diabetes
 * and Veg only rules) and is never an empty list.
 */
import type { FoodItem, HelpInfo, HelpLevel } from "./nutrition-kb";
import type { ReportPatient } from "./types";
import { applyContext, contextFromPatient, SEMEN_KEY, type NutritionContext } from "./nutrition-context";
import * as BUNDLES from "./nutrition-bundles";
import { ORGAN_SYSTEM_NAME, organSupportFor } from "./nutrition-bundles";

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

/* ── the entries (DESIGN 4.2) ─────────────────────────────────────────────── */
// BEGIN GENERATED by scripts/nutrition/port-entries.cjs from scripts/nutrition/evidence (do not edit by hand; edit the script and run it)
const { B12, BALANCED, BALANCED_GOEASY, CALCIUM, ELECTRO, FEMALE, FEMALE_GOEASY, FLUIDS, FOLATE, GE, HEART, HEART_GOEASY, HIGH_CA, HIGH_CA_GOEASY, HYPO, HYPO_GOEASY, IMMUNE, IMMUNE_GOEASY, INR, INR_GOEASY, IRON, IRON_GOEASY, IRON_OVER, IRON_OVER_GOEASY, KIDNEY, KIDNEY_GOEASY, K_LOWER, K_LOWER_GOEASY, K_RAISE, LIPID, LIPID_GOEASY, LIVER, LIVER_GOEASY, LIVER_LIGHT, LIVER_LIGHT_GOEASY, LOW_COUNT_GOEASY, LUNG, LUNG_GOEASY, MAGNESIUM, MALE, MALE_GOEASY, MUSCLE, NA_LOW_GOEASY, PANCREAS_GOEASY, PANCREAS_LIGHT, PLT_LOW, PLT_LOW_GOEASY, PROTEIN, PROTEIN_GOEASY, REPRO, REPRO_GOEASY, SEMEN_SHARED_NOTE, SUGAR, SUGAR_GOEASY, TG, TG_GOEASY, THY_HYPER, THY_HYPER_GOEASY, THY_HYPO, THY_HYPO_GOEASY, URIC, URIC_GOEASY, URINE, URINE_GOEASY, VITA, VITB, VITD, ZINC } = BUNDLES;

/* ── shared notes (DESIGN 4.2): a body system shows each once; a child gets its own words ── */
const LIVER_SHARED_NOTE =
  "If the cause is fatty liver, losing 5 percent of body weight lowers liver fat and 7 to 10 percent lowers inflammation, with a Mediterranean-like diet and about 150 minutes of activity a week (EASL). If the cause is a virus or a medicine, food does not fix it.";
const KIDNEY_SHARED_NOTE =
  "KDIGO advises a mostly plant-based diet, fewer ultra-processed foods and under 2 g sodium (5 g salt) a day; adults with CKD G3 to G5 keep protein near 0.8 g per kg a day and avoid more than 1.3 g per kg; children are not protein-restricted; a renal dietitian sets potassium and phosphorus limits.";
const SUGAR_SHARED_NOTE =
  "If you are overweight, losing 5 to 7 percent of body weight improves blood sugar (ADA 5.12). Methi and karela are fine as vegetables; herb or spice supplements are not recommended for sugar (ADA 5.16). Medicines may still be needed.";
const CHILD_LIVER_SHARED_NOTE = "For a child, the pediatrician sets any weight goal; the whole family eating the same healthy way helps.";
const CHILD_KIDNEY_SHARED_NOTE =
  "Children with kidney disease are not put on a protein limit (KDIGO); the pediatric kidney team sets salt, potassium and phosphorus.";
const CHILD_SUGAR_SHARED_NOTE = "For a child, the pediatrician sets the plan; healthy family meals and daily play help.";
/** In pregnancy a shared note never advises weight loss (review 2026-10-24, ADA Standards of Care section 15). */
const PREG_SUGAR_SHARED_NOTE =
  "In pregnancy, your obstetrician or diabetes team sets the eating plan; do not try to lose weight (ADA). Methi and karela are fine as vegetables; herb or spice supplements are not recommended for sugar (ADA 5.16).";
const PREG_LIVER_SHARED_NOTE =
  "In pregnancy, do not try to lose weight; your obstetrician looks for the cause of a liver result, and food does not fix a virus or a medicine effect.";
/** A man's hormone result that is rarely measured in men (DESIGN 4.2, clinical reasoning). */
const NC_MALE_HELP = H("not-a-concern", ["CLINICAL"], "Diet has little effect on this result; ask your doctor why it was measured");
/** Non-motile or non-progressive high while total and progressive motility are in range (DESIGN 4.2). */
const NORMAL_MOTILITY: FixPatch = {
  help: H(
    "not-a-concern",
    ["EAU2025", "CLINICAL"],
    "Diet has little effect on this result; your total and progressive motility are in range, and those two are what the semen reference values judge, so on its own this is usually not a concern"
  ),
  doctor: null
};

/** Appendix A: the organ-panel keys and sperm vitality, both directions (180 key-directions). */
const PANEL_FIX: Record<string, ElementFixSet> = {
  "alt": {
    high: {
      why: "Raised ALT usually means liver cells are under stress. The commonest cause is fatty liver; alcohol, medicines and viral hepatitis are others.",
      help: H("a-lot", ["EASL2024"]),
      eat: LIVER,
      goEasy: LIVER_GOEASY,
      doctor: { text: "If it stays high on a repeat test, your doctor checks for fatty liver, hepatitis or a medicine effect.", urgency: "routine" },
      askDoctor: ["Is this fatty liver, or do I need tests for hepatitis or a medicine effect?", "How much weight should I aim to lose?"],
      noteSources: ["EASL2024"],
      sharedNote: LIVER_SHARED_NOTE,
      variants: {
        pregnancy: { sharedNote: PREG_LIVER_SHARED_NOTE },
        child: { sharedNote: CHILD_LIVER_SHARED_NOTE, askDoctor: ["Is this fatty liver, or does my child need other tests?"] }
      }
    },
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
    high: {
      why: "Raised AST points to liver-cell stress, but AST also comes from muscle, so hard exercise or a muscle injury can raise it.",
      help: H("a-little", ["EASL2024","CLINICAL"]),
      eat: LIVER,
      goEasy: LIVER_GOEASY,
      doctor: { text: "Ask whether the liver or muscle is the source; a repeat test with ALT and CK can tell.", urgency: "routine" },
      askDoctor: ["Could exercise or a muscle injury explain this?"],
      noteSources: ["EASL2024"],
      sharedNote: LIVER_SHARED_NOTE,
      variants: { pregnancy: { sharedNote: PREG_LIVER_SHARED_NOTE }, child: { sharedNote: CHILD_LIVER_SHARED_NOTE } }
    },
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
    high: {
      why: "ALP comes from the bile ducts of the liver and from bone. It is normally high in growing children and in pregnancy. In adults a high value is checked for bile-duct or bone causes, including low vitamin D.",
      help: H("little-effect", ["CLINICAL"], "Diet has little effect on this result; it is normally high in growing children and in pregnancy"),
      eat: [...pick(CALCIUM, 0, 2, 4), ...pick(VITD, 1), ...pick(LIVER, 1), ...pick(VITD, 4)],
      goEasy: LIVER_LIGHT_GOEASY,
      doctor: { text: "Your doctor decides whether the ALP comes from the liver or bone (GGT, vitamin D or an ALP isoenzyme test).", urgency: "routine" },
      askDoctor: ["Is this from my liver or my bones?", "Should my vitamin D be checked?"],
      note: "In children and teenagers a high ALP is usually normal growth. Calcium and vitamin D foods help only if the cause is low vitamin D.",
      variants: {
        pregnancy: { help: H("not-a-concern", ["CLINICAL"], "Diet has little effect on this result; it is normally high in pregnancy"), doctor: null },
        child: { help: H("not-a-concern", ["CLINICAL"], "Diet has little effect on this result; it is normally high in growing children"), doctor: null }
      }
    },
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
    high: {
      why: "GGT rises with alcohol and with fatty liver; some medicines raise it too.",
      help: H("a-lot", ["EASL2024"]),
      eat: LIVER,
      goEasy: LIVER_GOEASY,
      doctor: { text: "If it stays high after stopping alcohol, ask your doctor to check the liver and bile ducts.", urgency: "routine" },
      askDoctor: ["Could my medicines raise GGT?"],
      note: "Stopping alcohol usually brings GGT down within weeks (clinical experience).",
      noteSources: ["EASL2024"],
      sharedNote: LIVER_SHARED_NOTE,
      variants: {
        pregnancy: { sharedNote: PREG_LIVER_SHARED_NOTE },
        child: {
          sharedNote: CHILD_LIVER_SHARED_NOTE,
          why: "In a child, GGT can rise with fatty liver, a bile duct problem or some medicines.",
          doctor: { text: "Ask the pediatrician to read this result with your child's other liver tests.", urgency: "routine" },
          askDoctor: ["Could a medicine raise my child's GGT?"],
          note: ""
        }
      }
    },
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
    high: {
      why: "Bilirubin is a yellow pigment from old red cells that the liver clears. A mildly high value with normal liver enzymes is often Gilbert's syndrome, which is harmless; other causes are faster red-cell breakdown or a liver or bile-duct problem.",
      help: H("little-effect", ["CLINICAL"]),
      eat: LIVER_LIGHT,
      goEasy: LIVER_LIGHT_GOEASY,
      doctor: { text: "See a doctor soon if your eyes or skin turn yellow, your urine is dark or your stools are pale.", urgency: "routine" },
      askDoctor: ["Is this Gilbert's syndrome?"],
      note: "With Gilbert's syndrome, long fasting and dehydration raise bilirubin, so eat regular meals and drink enough."
    },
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
    high: {
      why: "High direct bilirubin means bile is not draining well (for example a stone in the bile duct) or the liver is inflamed. Food does not clear it.",
      help: H("little-effect", ["CLINICAL"]),
      eat: LIVER_LIGHT,
      goEasy: LIVER_LIGHT_GOEASY,
      doctor: { text: "See your doctor soon: a high direct bilirubin needs tests, often an ultrasound, to find the cause.", urgency: "soon" },
      askDoctor: ["Do I need an ultrasound of the liver and gallbladder?"],
      note: "Light, low-fat meals are easier while bile flow is poor. Turmeric is only a cooking spice here, not a treatment."
    },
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
    high: {
      why: "High indirect bilirubin usually means red cells are breaking down faster (hemolysis) or Gilbert's syndrome. It is not a sign of iron deficiency.",
      help: H("little-effect", ["CLINICAL"]),
      eat: [...pick(FOLATE, 0, 1, 2), ...pick(LIVER_LIGHT, 0, 3), ...pick(B12, 4)],
      goEasy: [GE.ironNoTest, ...pick(LIVER_LIGHT_GOEASY, 0)],
      doctor: {
        text: "Ask your doctor whether this is Gilbert's syndrome or red-cell breakdown (a blood count and reticulocyte count tell).",
        urgency: "routine"
      },
      askDoctor: ["Is this Gilbert's syndrome or hemolysis?"],
      note: "Regular meals help if the cause is Gilbert's syndrome. With hemolysis the body uses more folate, so folate foods support new red cells."
    },
    low: {
      why: "A low indirect bilirubin is not a concern.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: BALANCED,
      goEasy: BALANCED_GOEASY,
      askDoctor: ["Does this result need a repeat test, or is it fine as it is?"],
      note: "No diet change is needed for this result; these are everyday foods for the same body system."
    }
  },
  "albumin": {
    low: {
      why: "Low albumin can come from too little protein in the diet, but more often from inflammation, liver disease or protein lost in the urine.",
      help: H("a-little", ["IJMR_DGI","KDIGO2024","CLINICAL"]),
      eat: PROTEIN,
      goEasy: PROTEIN_GOEASY,
      doctor: { text: "If albumin stays low, ask your doctor to check the liver and the urine for protein.", urgency: "routine" },
      askDoctor: ["Should my urine be checked for protein?"],
      note: "Eating more protein helps only when intake is the problem. With kidney disease (CKD G3 to G5), adults keep protein near 0.8 g per kg body weight a day; children are not restricted (KDIGO).",
      noteSources: ["KDIGO2024"],
      variants: {
        child: { note: "Children are not put on a protein limit; the pediatrician decides how much protein your child needs.", noteSources: ["KDIGO2024"] }
      }
    },
    high: {
      why: "High albumin almost always means the blood is concentrated from too little water (dehydration). Diet does not raise albumin otherwise.",
      help: H("a-little", ["CLINICAL"]),
      eat: FLUIDS,
      goEasy: [GE.sugaryNotWater],
      askDoctor: ["Should I repeat the test after drinking normally?"],
      variants: {
        child: {
          note: "Babies under 6 months: breast milk or formula only. From 6 months: small sips of water with meals; no juice or coconut water before 1 year."
        }
      }
    }
  },
  "total-protein": {
    low: {
      why: "Low total protein reflects low intake, poor absorption, liver disease or protein loss through the kidneys.",
      help: H("a-little", ["IJMR_DGI","KDIGO2024","CLINICAL"]),
      eat: PROTEIN,
      goEasy: PROTEIN_GOEASY,
      doctor: { text: "If it stays low, ask your doctor to look for the cause.", urgency: "routine" },
      askDoctor: ["Do I need a urine protein test?"],
      note: "Eating more protein helps only when intake is the problem. With kidney disease (CKD G3 to G5), adults keep protein near 0.8 g per kg body weight a day; children are not restricted (KDIGO).",
      noteSources: ["KDIGO2024"],
      variants: {
        child: { note: "Children are not put on a protein limit; the pediatrician decides how much protein your child needs.", noteSources: ["KDIGO2024"] }
      }
    },
    high: {
      why: "High total protein comes from dehydration or from high globulins, which rise with long-standing infection or inflammation and, rarely, a blood disorder such as myeloma.",
      help: H("little-effect", ["CLINICAL"]),
      eat: [...pick(FLUIDS, 0, 3), ...pick(BALANCED, 0, 2, 5)],
      goEasy: BALANCED_GOEASY,
      doctor: {
        text: "If it stays high when you are well hydrated, ask your doctor whether globulins need checking (protein electrophoresis).",
        urgency: "routine"
      },
      askDoctor: ["Does my globulin need checking?"]
    }
  },
  "creatinine": {
    high: {
      why: "Creatinine is a muscle waste the kidneys clear. A high value can mean the kidneys filter less well; dehydration, a large meat meal or creatine supplements before the test can also raise it.",
      help: H("a-little", ["KDIGO2024"]),
      eat: KIDNEY,
      goEasy: KIDNEY_GOEASY,
      doctor: { text: "Ask your doctor to repeat it with eGFR and a urine albumin test; kidney disease needs a doctor's plan.", urgency: "routine" },
      askDoctor: ["What is my eGFR and stage?", "Do I need potassium or phosphorus limits?"],
      noteSources: ["KDIGO2024"],
      sharedNote: KIDNEY_SHARED_NOTE,
      variants: { child: { sharedNote: CHILD_KIDNEY_SHARED_NOTE } }
    },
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
    low: {
      why: "Low eGFR means the kidneys filter less. Long-standing diabetes and high blood pressure are the commonest causes.",
      help: H("a-little", ["KDIGO2024"]),
      eat: KIDNEY,
      goEasy: KIDNEY_GOEASY,
      doctor: { text: "Kidney disease needs a doctor's plan; ask about a urine albumin test and your blood pressure target.", urgency: "routine" },
      askDoctor: ["Do I need potassium or phosphorus limits?", "Which of my medicines need a dose change?"],
      noteSources: ["KDIGO2024"],
      sharedNote: KIDNEY_SHARED_NOTE,
      variants: { child: { sharedNote: CHILD_KIDNEY_SHARED_NOTE } }
    },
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
    high: {
      why: "High urea comes from dehydration, a very high-protein diet, bleeding in the gut or reduced kidney clearance.",
      help: H("a-little", ["KDIGO2024","CLINICAL"]),
      eat: KIDNEY,
      goEasy: KIDNEY_GOEASY,
      doctor: { text: "Ask your doctor to read it with creatinine; black stools with a high urea need urgent care.", urgency: "routine" },
      askDoctor: ["Is my creatinine also high?"],
      note: "Drinking enough and avoiding very high protein help if those are the cause.",
      noteSources: ["KDIGO2024"],
      sharedNote: KIDNEY_SHARED_NOTE,
      variants: { child: { sharedNote: CHILD_KIDNEY_SHARED_NOTE } }
    },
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
      noteSources: ["KDIGO2024"],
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
    high: {
      why: "Uric acid rises with alcohol (especially beer), purine-rich meat and seafood, sugary drinks, extra weight, some medicines and weaker kidneys.",
      help: H("a-little", ["ACR_GOUT2020"]),
      eat: URIC,
      goEasy: URIC_GOEASY,
      doctor: { text: "If you have had gout or kidney stones, ask your doctor about urate-lowering medicine.", urgency: "routine" },
      askDoctor: ["Do I need medicine, or diet and weight first?"],
      note: "Diet lowers uric acid only modestly; gout attacks and stones need medicine (ACR 2020). Weight loss helps if you are overweight.",
      noteSources: ["ACR_GOUT2020"]
    },
    low: {
      why: "Low uric acid is rarely a problem; some medicines and rare kidney conditions cause it.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: BALANCED,
      goEasy: BALANCED_GOEASY,
      askDoctor: ["Does this result need a repeat test, or is it fine as it is?"],
      note: "No diet change is needed for this result; these are everyday foods for the same body system."
    }
  },
  "sodium": {
    low: {
      why: "Low blood sodium usually reflects water balance, not salt intake: water pills (diuretics), vomiting or diarrhea, heart, liver or kidney conditions, or a hormone problem (SIADH).",
      help: H("little-effect", ["MLP_HYPONA"]),
      eat: ELECTRO,
      goEasy: NA_LOW_GOEASY,
      doctor: {
        text: "See your doctor soon, at once with confusion, headache, vomiting or a fit; treatment depends on the cause and may include limiting water.",
        urgency: "soon"
      },
      askDoctor: ["Could one of my medicines cause this?", "Should I limit how much water I drink?"],
      note: "Food does not correct a low sodium; these are everyday foods for fluid balance."
    },
    high: {
      why: "High blood sodium almost always means the body is short of water (not drinking enough, fever, diarrhea). Eating salt rarely raises blood sodium when thirst and kidneys work normally.",
      help: H("a-little", ["CLINICAL"]),
      eat: FLUIDS,
      goEasy: [GE.saltySnacks, GE.sugaryNotWater],
      doctor: { text: "Very high sodium, or high sodium in a baby or an older person, needs a doctor promptly.", urgency: "routine" },
      askDoctor: ["Should I repeat the test after drinking normally?"]
    }
  },
  "potassium": {
    low: {
      why: "Low potassium usually comes from vomiting or diarrhea or water pills (diuretics); less often from low intake.",
      help: H("a-little", ["WHO_HD","CLINICAL"]),
      eat: K_RAISE,
      goEasy: [GE.mulethi],
      doctor: { text: "Below 3.0, or with weakness or palpitations, see your doctor soon; potassium tablets may be needed.", urgency: "routine" },
      askDoctor: ["Is a water pill causing this?"],
      note: "Potassium-rich foods help a mild low; a very low value needs tablets or a drip."
    },
    high: {
      why: "High potassium can come from weak kidneys, some blood pressure medicines (ACE inhibitors, ARBs, spironolactone) or a sample that broke down before testing.",
      help: H("a-little", ["KDIGO2024"]),
      eat: K_LOWER,
      goEasy: K_LOWER_GOEASY,
      doctor: { text: "High potassium can affect the heartbeat: confirm it with a repeat test soon, at once if it is 6.0 or above.", urgency: "soon" },
      askDoctor: ["Could this be a sample error?", "Do my medicines need a change?"],
      note: "KDIGO advises limiting foods rich in absorbable potassium (processed foods, salt substitutes, juices) rather than cutting all fruit and vegetables.",
      noteSources: ["KDIGO2024"]
    }
  },
  "chloride": {
    low: {
      why: "Chloride moves with sodium and with the body's acid balance; a low chloride usually follows vomiting or water pills.",
      help: H("little-effect", ["CLINICAL"]),
      eat: ELECTRO,
      goEasy: [...pick(NA_LOW_GOEASY, 1)],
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
      note: "In kidney disease, KDIGO says acidosis is treated with medicine, with or without diet; more vegetables and fruit (within potassium limits) lower the acid load a little.",
      noteSources: ["KDIGO2024"]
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
  "phosphorus": {
    low: {
      why: "Low phosphorus comes from poor intake, heavy alcohol use, low vitamin D, some antacids, or restarting food after a long fast.",
      help: H("a-little", ["CLINICAL"]),
      eat: [...pick(PROTEIN, 0, 1, 3, 4, 5), ...pick(LIPID, 0)],
      goEasy: [GE.alcohol, GE.phosAntacid],
      doctor: { text: "A very low phosphorus, or a low phosphorus after restarting eating, needs a doctor.", urgency: "routine" },
      askDoctor: ["Should my vitamin D be checked?"],
      note: "Dairy, dals, nuts and eggs are the main phosphorus foods."
    },
    high: {
      why: "High phosphorus usually means the kidneys are not clearing it; it is normally higher in children.",
      help: H("a-little", ["KDIGO2024"]),
      eat: [...pick(KIDNEY, 0, 1, 3), ...pick(K_LOWER, 2), ...pick(B12, 4)],
      goEasy: [GE.phosAdditives, GE.dairyNutsBeyond],
      doctor: { text: "Ask your doctor to check kidney function, calcium and PTH together.", urgency: "routine" },
      askDoctor: ["Do I need a phosphate binder?"],
      note: "KDIGO: low-phosphorus diets and binder medicines are used to lower phosphate; a renal dietitian sets portions.",
      noteSources: ["KDIGO2024"]
    }
  },
  "ldl": {
    high: {
      why: "High LDL comes from saturated and trans fats, low fiber, extra weight, low activity and inherited factors.",
      help: H("a-lot", ["AHA2021","NHLBI_DASH"]),
      eat: LIPID,
      goEasy: LIPID_GOEASY,
      doctor: { text: "If LDL is 190 mg/dL or higher, or you have diabetes or heart disease, ask your doctor about medicine.", urgency: "routine" },
      askDoctor: ["What is my 10-year heart risk?"],
      note: "Diet lowers LDL; whether you also need a statin depends on your overall heart risk, which your doctor works out. If you take simvastatin or atorvastatin, ask before eating grapefruit, Seville orange or pomelo (FDA).",
      noteSources: ["AHA2021", "FDA_GRAPEFRUIT"],
      variants: {
        child: {
          doctor: { text: "Ask the pediatrician whether the family needs a cholesterol check.", urgency: "routine" },
          note: "Diet lowers cholesterol; for a child, the pediatrician decides whether any other test or treatment is needed.",
          askDoctor: ["Does my child need a repeat test?"]
        }
      }
    },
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
    low: {
      why: "Low HDL goes with smoking, low activity, extra weight and a diet high in refined carbohydrate and sugar.",
      help: H("a-little", ["AHA2021","CLINICAL"]),
      eat: LIPID,
      goEasy: [GE.smoking, ...pick(TG_GOEASY, 0, 1)],
      askDoctor: ["How does my HDL change my heart risk?"],
      note: "Food changes HDL only a little; regular activity, stopping smoking and losing extra weight raise it more."
    },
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
    high: {
      why: "High triglycerides come from sugar and refined carbohydrates, alcohol, extra calories and weight, and uncontrolled diabetes. A non-fasting sample reads higher.",
      help: H("a-lot", ["AHA2021","ADA_SOC"]),
      eat: TG,
      goEasy: TG_GOEASY,
      doctor: { text: "Triglycerides above 500 mg/dL need a doctor soon (risk of pancreatitis).", urgency: "routine" },
      askDoctor: ["Was this a fasting sample?"],
      note: "Cutting sugar, sweet drinks, refined grains and alcohol lowers triglycerides within weeks.",
      variants: { child: { doctor: { text: "Ask the pediatrician to read this result; a very high value needs a doctor soon.", urgency: "routine" } } }
    },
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
    high: {
      why: "High total cholesterol reflects saturated and trans fats, weight, activity and inherited factors; the LDL and HDL split matters more than the total.",
      help: H("a-lot", ["AHA2021","NHLBI_DASH"]),
      eat: LIPID,
      goEasy: LIPID_GOEASY,
      askDoctor: ["What are my LDL and HDL?"],
      note: "Diet lowers LDL; whether you also need a statin depends on your overall heart risk, which your doctor works out. If you take simvastatin or atorvastatin, ask before eating grapefruit, Seville orange or pomelo (FDA).",
      noteSources: ["AHA2021", "FDA_GRAPEFRUIT"],
      variants: {
        child: {
          note: "Diet lowers cholesterol; for a child, the pediatrician decides whether any other test or treatment is needed.",
          askDoctor: ["Does my child need a repeat test?"],
          doctor: { text: "Ask the pediatrician whether the family needs a cholesterol check.", urgency: "routine" }
        }
      }
    },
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
    high: {
      why: "High homocysteine usually means too little vitamin B12, folate or B6; kidney disease and an underactive thyroid also raise it.",
      help: H("a-little", ["MLP_B12","MLP_FOLATE"]),
      eat: [...pick(B12, 0, 1, 3, 4, 5), ...pick(FOLATE, 0, 1)],
      goEasy: [GE.alcohol],
      doctor: { text: "Ask your doctor to check B12 and folate levels.", urgency: "routine" },
      askDoctor: ["Do I need a B12 or folic acid supplement?"],
      note: "Strict vegetarians often run low on B12; a supplement may be needed."
    },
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
    high: {
      why: "Lipoprotein(a) is set mostly by your genes; diet and exercise barely change it.",
      help: H("little-effect", ["AHA2021","CLINICAL"]),
      eat: LIPID,
      goEasy: LIPID_GOEASY,
      doctor: { text: "Ask your doctor how this changes your heart-risk plan and whether family members should be tested.", urgency: "routine" },
      askDoctor: ["Should my LDL target be lower because of this?"],
      note: "The same heart-healthy diet still lowers your overall heart risk, which is what matters with a high Lp(a)."
    },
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
      askDoctor: ["Do I need an echo of the heart?", "Should I limit fluids?"],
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
    high: {
      why: "High fasting glucose means the body is not keeping overnight sugar in range: prediabetes or diabetes.",
      help: H("a-lot", ["ADA_SOC"]),
      eat: SUGAR,
      goEasy: SUGAR_GOEASY,
      doctor: { text: "A fasting glucose of 126 mg/dL or more on two tests means diabetes; see your doctor.", urgency: "routine" },
      askDoctor: ["Do I have prediabetes or diabetes?", "Do I need an HbA1c test?"],
      noteSources: ["ADA_SOC"],
      sharedNote: SUGAR_SHARED_NOTE,
      variants: {
        pregnancy: {
          sharedNote: PREG_SUGAR_SHARED_NOTE,
          doctor: { text: "In pregnancy, a fasting glucose of 92 mg/dL or more can mean gestational diabetes; see your obstetrician soon.", urgency: "soon" },
          askDoctor: ["Do I have gestational diabetes?", "Do I need a glucose tolerance test?"]
        },
        child: { sharedNote: CHILD_SUGAR_SHARED_NOTE }
      }
    },
    low: {
      why: "Low fasting glucose can come from diabetes medicines (insulin, sulfonylureas), a missed meal, alcohol, or less often a hormone or liver problem. A delay before the sample is tested can also lower the reading.",
      help: H("a-little", ["ADA_HYPO","ADA_SOC"]),
      eat: HYPO,
      goEasy: HYPO_GOEASY,
      doctor: {
        text: "If you take diabetes medicine, tell your doctor about this result; low sugar with confusion or fainting is an emergency.",
        urgency: "soon"
      },
      askDoctor: ["Does my diabetes medicine dose need a change?"],
      note: "First aid for a low: 15 g of fast-acting sugar, recheck in 15 minutes, repeat if still low, then eat a meal (ADA 15-15 rule).",
      noteSources: ["ADA_HYPO"],
      variants: {
        child: {
          note: "If your child has signs of low sugar (shaking, sweating, confusion, drowsiness), follow the pediatrician's plan and get care now.",
          noteSources: ["CLINICAL"],
          doctor: { text: "Tell the pediatrician about this result today.", urgency: "urgent" },
          why: "Low fasting glucose in a child can come from a long gap without food, an illness, insulin for diabetes or, less often, a hormone or liver problem. A delay before the sample is tested can also lower the reading."
        }
      }
    }
  },
  "hba1c": {
    high: {
      why: "High HbA1c means high average blood sugar over about 3 months, from insulin resistance or diabetes.",
      help: H("a-lot", ["ADA_SOC"]),
      eat: SUGAR,
      goEasy: SUGAR_GOEASY,
      doctor: { text: "An HbA1c of 6.5 percent or more means diabetes; see your doctor for a treatment plan.", urgency: "routine" },
      askDoctor: ["What HbA1c target should I aim for?"],
      noteSources: ["ADA_SOC"],
      sharedNote: SUGAR_SHARED_NOTE,
      variants: {
        pregnancy: {
          sharedNote: PREG_SUGAR_SHARED_NOTE,
          doctor: { text: "In pregnancy, a high HbA1c needs your obstetrician or diabetes team soon.", urgency: "soon" },
          askDoctor: ["Do I have gestational diabetes?", "Do I need a glucose tolerance test?"]
        },
        child: { sharedNote: CHILD_SUGAR_SHARED_NOTE }
      }
    },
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
    high: {
      why: "High sugar 2 hours after a meal means meals raise sugar too much, often with refined carbohydrates, large portions and insulin resistance.",
      help: H("a-lot", ["ADA_SOC"]),
      eat: SUGAR,
      goEasy: SUGAR_GOEASY,
      doctor: { text: "A 2-hour value of 200 mg/dL or more needs a doctor to confirm diabetes.", urgency: "routine" },
      askDoctor: ["Do I need an HbA1c test?"],
      noteSources: ["ADA_SOC"],
      sharedNote: SUGAR_SHARED_NOTE,
      variants: {
        pregnancy: {
          sharedNote: PREG_SUGAR_SHARED_NOTE,
          doctor: {
            text: "In pregnancy, a high glucose after a meal needs your obstetrician soon; ask whether you need a glucose tolerance test.",
            urgency: "soon"
          },
          askDoctor: ["Do I have gestational diabetes?", "Do I need a glucose tolerance test?"]
        },
        child: { sharedNote: CHILD_SUGAR_SHARED_NOTE }
      }
    },
    low: {
      why: "A low sugar 2 hours after eating can be reactive low sugar: a fast rise then a fall after a sugary or refined meal.",
      help: H("a-little", ["ADA_HYPO","CLINICAL"]),
      eat: HYPO,
      goEasy: HYPO_GOEASY,
      doctor: { text: "If you get shaky or sweaty after meals, tell your doctor.", urgency: "routine" },
      askDoctor: ["Is this reactive low sugar?"],
      note: "Smaller meals with dal, vegetables and whole grains and less sugar keep it steadier.",
      variants: {
        child: {
          note: "If your child has signs of low sugar (shaking, sweating, confusion, drowsiness), follow the pediatrician's plan and get care now.",
          noteSources: ["CLINICAL"],
          doctor: { text: "Tell the pediatrician about this result today.", urgency: "urgent" }
        }
      }
    }
  },
  "fasting-insulin": {
    high: {
      why: "High fasting insulin signals insulin resistance: the body needs more insulin to keep sugar normal.",
      help: H("a-lot", ["ADA_SOC"]),
      eat: SUGAR,
      goEasy: SUGAR_GOEASY,
      askDoctor: ["Am I at risk of diabetes?"],
      noteSources: ["ADA_SOC"],
      sharedNote: SUGAR_SHARED_NOTE,
      variants: { pregnancy: { sharedNote: PREG_SUGAR_SHARED_NOTE }, child: { sharedNote: CHILD_SUGAR_SHARED_NOTE } }
    },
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
    high: {
      why: "High C-peptide tracks high insulin output, usually insulin resistance.",
      help: H("a-lot", ["ADA_SOC"]),
      eat: SUGAR,
      goEasy: SUGAR_GOEASY,
      askDoctor: ["Am I at risk of diabetes?"],
      noteSources: ["ADA_SOC"],
      sharedNote: SUGAR_SHARED_NOTE,
      variants: { pregnancy: { sharedNote: PREG_SUGAR_SHARED_NOTE }, child: { sharedNote: CHILD_SUGAR_SHARED_NOTE } }
    },
    low: {
      why: "Low C-peptide means the pancreas is making little insulin, as in type 1 or long-standing type 2 diabetes.",
      help: H("little-effect", ["CLINICAL"]),
      eat: SUGAR,
      goEasy: SUGAR_GOEASY,
      doctor: { text: "If your glucose is high, see your doctor soon: you may need insulin.", urgency: "routine" },
      askDoctor: ["Do I need insulin?"]
    }
  },
  "tsh": {
    high: {
      why: "High TSH means the thyroid is underactive. The commonest cause is autoimmune (Hashimoto's); low iodine is less common where iodized salt is used.",
      help: H("a-little", ["ATA_HYPO","ATA_IODINE"]),
      eat: THY_HYPO,
      goEasy: THY_HYPO_GOEASY,
      doctor: { text: "Ask your doctor whether you need treatment; repeat the test if it was done during an illness.", urgency: "routine" },
      askDoctor: ["Do I need levothyroxine?", "Should anti-TPO be checked?"],
      note: "Levothyroxine treats an underactive thyroid; food cannot replace it. Iodized salt gives enough iodine; extra iodine does not help and can harm (ATA).",
      noteSources: ["ATA_IODINE", "ATA_HYPO"],
      variants: {
        pregnancy: {
          doctor: {
            text: "In pregnancy, a high TSH needs your obstetrician or doctor soon; thyroid treatment is often started or changed in pregnancy.",
            urgency: "soon"
          },
          goEasy: pick(THY_HYPO_GOEASY, 1),
          note: "Levothyroxine treats an underactive thyroid; food cannot replace it. In pregnancy, ask your obstetrician whether your prenatal vitamin contains iodine, and avoid kelp and seaweed supplements (ATA).",
          noteSources: ["ATA_IODINE", "ATA_HYPO"]
        }
      }
    },
    low: {
      why: "Low TSH usually means the thyroid is overactive, or the thyroid tablet dose is too high.",
      help: H("little-effect", ["ATA_IODINE","CLINICAL"]),
      eat: THY_HYPER,
      goEasy: THY_HYPER_GOEASY,
      doctor: {
        text: "See your doctor: an overactive thyroid needs treatment, and a high tablet dose needs adjusting; sooner with palpitations, weight loss or tremor.",
        urgency: "routine"
      },
      askDoctor: ["Is my thyroid tablet dose too high?"],
      note: "An overactive thyroid is treated with medicine; diet only protects bones and weight. Normal iodized salt is fine; avoid kelp and iodine supplements (ATA).",
      noteSources: ["ATA_IODINE"]
    }
  },
  "t4": {
    low: {
      why: "Low T4 means the thyroid is underactive, usually with a high TSH.",
      help: H("a-little", ["ATA_HYPO","ATA_IODINE"]),
      eat: THY_HYPO,
      goEasy: THY_HYPO_GOEASY,
      doctor: { text: "Ask your doctor to read it with TSH; treatment is levothyroxine.", urgency: "routine" },
      askDoctor: ["What does my TSH show?"],
      note: "Levothyroxine treats an underactive thyroid; food cannot replace it. Iodized salt gives enough iodine; extra iodine does not help and can harm (ATA).",
      noteSources: ["ATA_IODINE", "ATA_HYPO"],
      variants: {
        pregnancy: {
          doctor: { text: "In pregnancy, a low T4 needs your obstetrician or doctor soon.", urgency: "soon" },
          goEasy: pick(THY_HYPO_GOEASY, 1),
          note: "Levothyroxine treats an underactive thyroid; food cannot replace it. In pregnancy, ask your obstetrician whether your prenatal vitamin contains iodine, and avoid kelp and seaweed supplements (ATA).",
          noteSources: ["ATA_IODINE", "ATA_HYPO"]
        }
      }
    },
    high: {
      why: "High T4 means too much thyroid hormone: an overactive thyroid, thyroid inflammation or too high a tablet dose.",
      help: H("little-effect", ["ATA_IODINE","CLINICAL"]),
      eat: THY_HYPER,
      goEasy: THY_HYPER_GOEASY,
      doctor: { text: "See your doctor: an overactive thyroid needs medical treatment.", urgency: "routine" },
      askDoctor: ["Is my thyroid tablet dose too high?"],
      note: "An overactive thyroid is treated with medicine; diet only protects bones and weight. Normal iodized salt is fine; avoid kelp and iodine supplements (ATA).",
      noteSources: ["ATA_IODINE"]
    }
  },
  "free-t4": {
    low: {
      why: "Low T4 means the thyroid is underactive, usually with a high TSH.",
      help: H("a-little", ["ATA_HYPO","ATA_IODINE"]),
      eat: THY_HYPO,
      goEasy: THY_HYPO_GOEASY,
      doctor: { text: "Ask your doctor to read it with TSH; treatment is levothyroxine.", urgency: "routine" },
      askDoctor: ["What does my TSH show?"],
      note: "Levothyroxine treats an underactive thyroid; food cannot replace it. Iodized salt gives enough iodine; extra iodine does not help and can harm (ATA).",
      noteSources: ["ATA_IODINE", "ATA_HYPO"],
      variants: {
        pregnancy: {
          doctor: { text: "In pregnancy, a low T4 needs your obstetrician or doctor soon.", urgency: "soon" },
          goEasy: pick(THY_HYPO_GOEASY, 1),
          note: "Levothyroxine treats an underactive thyroid; food cannot replace it. In pregnancy, ask your obstetrician whether your prenatal vitamin contains iodine, and avoid kelp and seaweed supplements (ATA).",
          noteSources: ["ATA_IODINE", "ATA_HYPO"]
        }
      }
    },
    high: {
      why: "High T4 means too much thyroid hormone: an overactive thyroid, thyroid inflammation or too high a tablet dose.",
      help: H("little-effect", ["ATA_IODINE","CLINICAL"]),
      eat: THY_HYPER,
      goEasy: THY_HYPER_GOEASY,
      doctor: { text: "See your doctor: an overactive thyroid needs medical treatment.", urgency: "routine" },
      askDoctor: ["Is my thyroid tablet dose too high?"],
      note: "An overactive thyroid is treated with medicine; diet only protects bones and weight. Normal iodized salt is fine; avoid kelp and iodine supplements (ATA).",
      noteSources: ["ATA_IODINE"]
    }
  },
  "t3": {
    low: {
      why: "Low T3 with a normal TSH is often caused by a recent illness, fasting or very low calorie intake, not by thyroid disease.",
      help: H("little-effect", ["CLINICAL"]),
      eat: THY_HYPO,
      goEasy: THY_HYPO_GOEASY,
      doctor: { text: "Ask your doctor to read it with TSH and T4.", urgency: "routine" },
      askDoctor: ["Was I unwell or fasting when this was tested?"],
      note: "Eat regular, adequate meals; crash diets lower T3.",
      variants: { pregnancy: { goEasy: pick(THY_HYPO_GOEASY, 1) } }
    },
    high: {
      why: "High T3 means too much thyroid hormone, usually an overactive thyroid.",
      help: H("little-effect", ["ATA_IODINE","CLINICAL"]),
      eat: THY_HYPER,
      goEasy: THY_HYPER_GOEASY,
      doctor: { text: "See your doctor: an overactive thyroid needs medical treatment.", urgency: "routine" },
      askDoctor: ["What does my TSH show?"],
      note: "An overactive thyroid is treated with medicine; diet only protects bones and weight. Normal iodized salt is fine; avoid kelp and iodine supplements (ATA).",
      noteSources: ["ATA_IODINE"]
    }
  },
  "free-t3": {
    low: {
      why: "Low T3 with a normal TSH is often caused by a recent illness, fasting or very low calorie intake, not by thyroid disease.",
      help: H("little-effect", ["CLINICAL"]),
      eat: THY_HYPO,
      goEasy: THY_HYPO_GOEASY,
      doctor: { text: "Ask your doctor to read it with TSH and T4.", urgency: "routine" },
      askDoctor: ["Was I unwell or fasting when this was tested?"],
      note: "Eat regular, adequate meals; crash diets lower T3.",
      variants: { pregnancy: { goEasy: pick(THY_HYPO_GOEASY, 1) } }
    },
    high: {
      why: "High T3 means too much thyroid hormone, usually an overactive thyroid.",
      help: H("little-effect", ["ATA_IODINE","CLINICAL"]),
      eat: THY_HYPER,
      goEasy: THY_HYPER_GOEASY,
      doctor: { text: "See your doctor: an overactive thyroid needs medical treatment.", urgency: "routine" },
      askDoctor: ["What does my TSH show?"],
      note: "An overactive thyroid is treated with medicine; diet only protects bones and weight. Normal iodized salt is fine; avoid kelp and iodine supplements (ATA).",
      noteSources: ["ATA_IODINE"]
    }
  },
  "anti-tpo": {
    high: {
      why: "High anti-TPO means the immune system is targeting the thyroid (Hashimoto's). It raises the chance of an underactive thyroid later.",
      help: H("little-effect", ["ATA_IODINE","ATA_HYPO"]),
      eat: THY_HYPO,
      goEasy: THY_HYPO_GOEASY,
      doctor: { text: "Ask your doctor how often to check TSH.", urgency: "routine" },
      askDoctor: ["How often should TSH be checked?"],
      note: "No diet removes these antibodies. Avoid iodine and kelp supplements: people with thyroid disease are more sensitive to excess iodine (ATA).",
      noteSources: ["ATA_IODINE"],
      variants: { pregnancy: { goEasy: pick(THY_HYPO_GOEASY, 1) } }
    },
    low: {
      why: "A low anti-TPO is normal.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: THY_HYPO,
      goEasy: THY_HYPO_GOEASY,
      askDoctor: ["Does this result need a repeat test, or is it fine as it is?"],
      note: "No diet change is needed for this result; these are everyday foods for the same body system.",
      variants: { pregnancy: { goEasy: pick(THY_HYPO_GOEASY, 1) } }
    }
  },
  "hemoglobin": {
    low: {
      why: "Low hemoglobin (anemia) is most often iron deficiency, then low vitamin B12 or folate, blood loss (heavy periods, piles, stomach bleeding) or an inherited condition such as thalassemia.",
      help: H("a-little", ["MLP_IRON"]),
      eat: IRON,
      goEasy: IRON_GOEASY,
      doctor: {
        text: "Ask your doctor to check ferritin, B12 and folate; see a doctor soon if hemoglobin is below 8 g/dL or you are breathless.",
        urgency: "routine"
      },
      askDoctor: ["Is this iron, B12 or folate deficiency?", "Do I need iron tablets?"],
      note: "Food helps keep iron up; once anemia is established, food alone is usually not enough.",
      variants: {
        child: {
          doctor: {
            text: "Ask the pediatrician to check iron; see a doctor the same day if your child is breathless, very pale or very tired.",
            urgency: "routine"
          },
          why: "Low hemoglobin (anemia) in a child is most often iron deficiency; worms, blood loss or an inherited condition such as thalassemia are other causes.",
          askDoctor: ["Is this iron deficiency?", "Does my child need iron medicine?"]
        }
      }
    },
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
    low: {
      why: "A low red-cell count reflects anemia, most often from iron, B12 or folate deficiency or blood loss.",
      help: H("a-little", ["MLP_IRON"]),
      eat: IRON,
      goEasy: IRON_GOEASY,
      doctor: { text: "Ask your doctor to check ferritin, B12 and folate.", urgency: "routine" },
      askDoctor: ["What type of anemia is this?"],
      note: "Food helps keep iron up; once anemia is established, food alone is usually not enough."
    },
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
    low: {
      why: "Low hematocrit goes with anemia, from iron, B12 or folate deficiency or blood loss.",
      help: H("a-little", ["MLP_IRON"]),
      eat: IRON,
      goEasy: IRON_GOEASY,
      doctor: { text: "Ask your doctor to check ferritin, B12 and folate.", urgency: "routine" },
      askDoctor: ["What type of anemia is this?"],
      note: "Food helps keep iron up; once anemia is established, food alone is usually not enough."
    },
    high: {
      why: "High hematocrit usually means dehydration; smoking, altitude and testosterone use are other causes.",
      help: H("little-effect", ["CLINICAL"]),
      eat: [...pick(FLUIDS, 0), ...pick(BALANCED, 0, 1, 2, 5)],
      goEasy: [GE.ironNoTest, GE.smoking],
      doctor: { text: "If it stays high when you are well hydrated, ask your doctor to look for the cause.", urgency: "routine" },
      askDoctor: ["Should I repeat it after drinking normally?"]
    }
  },
  "mcv": {
    low: {
      why: "Small red cells (low MCV) point to iron deficiency or thalassemia trait.",
      help: H("a-little", ["MLP_IRON","CLINICAL"]),
      eat: IRON,
      goEasy: IRON_GOEASY,
      doctor: { text: "Ask your doctor for a ferritin test, and a hemoglobin electrophoresis if ferritin is normal.", urgency: "routine" },
      askDoctor: ["Could this be thalassemia trait?"],
      note: "Small red cells come from iron deficiency or thalassemia trait. Iron foods help only the first; ask for a ferritin test before taking iron tablets."
    },
    high: {
      why: "Large red cells (high MCV) come from low vitamin B12 or folate, alcohol, an underactive thyroid or liver disease.",
      help: H("a-little", ["MLP_B12","MLP_FOLATE"]),
      eat: [...pick(B12, 0, 1, 3, 4, 5), ...pick(FOLATE, 0, 1)],
      goEasy: [GE.alcohol],
      doctor: { text: "Ask your doctor to check B12, folate and thyroid.", urgency: "routine" },
      askDoctor: ["Do I need a B12 supplement?"],
      note: "Vegetarians get B12 only from dairy, eggs or fortified foods; many need a supplement. Folate comes from greens, dals and citrus."
    }
  },
  "mch": {
    low: {
      why: "Low MCH (pale red cells) points to iron deficiency or thalassemia trait.",
      help: H("a-little", ["MLP_IRON","CLINICAL"]),
      eat: IRON,
      goEasy: IRON_GOEASY,
      doctor: { text: "Ask your doctor for a ferritin test before taking iron.", urgency: "routine" },
      askDoctor: ["Could this be thalassemia trait?"],
      note: "Small red cells come from iron deficiency or thalassemia trait. Iron foods help only the first; ask for a ferritin test before taking iron tablets."
    },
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
    high: {
      why: "High RDW means red cells vary in size, often an early or mixed shortage of iron, B12 or folate.",
      help: H("a-little", ["MLP_IRON","MLP_B12"]),
      eat: [...pick(IRON, 0, 1, 2, 3, 5, 6), ...pick(B12, 0, 3)],
      goEasy: IRON_GOEASY,
      doctor: { text: "Ask your doctor to check ferritin, B12 and folate.", urgency: "routine" },
      askDoctor: ["Which deficiency is it?"],
      note: "Food helps keep iron up; once anemia is established, food alone is usually not enough."
    },
    low: {
      why: "A low RDW is not a concern.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: BALANCED,
      goEasy: BALANCED_GOEASY,
      askDoctor: ["Does this result need a repeat test, or is it fine as it is?"],
      note: "No diet change is needed for this result; these are everyday foods for the same body system."
    }
  },
  "platelets": {
    low: {
      why: "Low platelets often follow a viral fever such as dengue; other causes are low B12 or folate, some medicines, an immune condition or a marrow problem.",
      help: H("little-effect", ["PAPAYA_SR","CLINICAL"]),
      eat: PLT_LOW,
      goEasy: PLT_LOW_GOEASY,
      doctor: { text: "Below 50,000, or with bleeding gums, blood in urine or stools, or red spots on the skin, see a doctor urgently.", urgency: "routine" },
      askDoctor: ["How often should the count be repeated?"],
      note: "Food does not raise platelets quickly; in dengue, fluids matter most."
    },
    high: {
      why: "High platelets usually follow infection, inflammation, iron deficiency or surgery; rarely a marrow condition.",
      help: H("little-effect", ["CLINICAL"]),
      eat: IMMUNE,
      goEasy: IMMUNE_GOEASY,
      doctor: { text: "If very high or still high on a repeat test, ask your doctor about the cause.", urgency: "routine" },
      askDoctor: ["Is my iron low?"],
      note: "If iron is low, iron foods help the count settle as iron recovers."
    }
  },
  "wbc": {
    low: {
      why: "Low white cells can follow a viral infection or some medicines; low B12 or folate, or an immune or marrow condition are other causes.",
      help: H("little-effect", ["CLINICAL"]),
      eat: IMMUNE,
      goEasy: [...LOW_COUNT_GOEASY, ...pick(IMMUNE_GOEASY, 1)],
      doctor: { text: "With fever, see a doctor the same day.", urgency: "routine" },
      askDoctor: ["Could a medicine cause this?"],
      note: "Food does not raise the count; safe, freshly cooked food lowers infection risk."
    },
    high: {
      why: "High white cells usually mean the body is fighting an infection or inflammation; steroids, smoking and stress raise it too.",
      help: H("little-effect", ["CLINICAL"]),
      eat: IMMUNE,
      goEasy: IMMUNE_GOEASY,
      doctor: { text: "With fever or pain, see your doctor to find the cause.", urgency: "routine" },
      askDoctor: ["Do I need treatment for an infection?"],
      note: "Food does not treat an infection; these foods support recovery."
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
    },
    high: {
      why: "High eosinophils usually mean allergy, asthma or worms.",
      help: H("little-effect", ["CLINICAL"]),
      eat: IMMUNE,
      goEasy: IMMUNE_GOEASY,
      doctor: { text: "Ask your doctor about allergy or a deworming tablet.", urgency: "routine" },
      askDoctor: ["Do I need a stool test or deworming?"],
      note: "Wash fruit and vegetables well and drink safe water; food does not lower the count."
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
      note: "Do not change your greens to correct the INR yourself; keep them steady and let your doctor adjust the dose (MedlinePlus).",
      noteSources: ["MLP_WARFARIN"]
    },
    low: {
      why: "A low INR (below your target on warfarin) means blood clots faster than intended; a sudden rise in greens or a missed dose can cause it.",
      help: H("little-effect", ["MLP_WARFARIN"]),
      eat: INR,
      goEasy: INR_GOEASY,
      doctor: { text: "If you take warfarin, call your doctor about the dose.", urgency: "routine" },
      askDoctor: ["Did I miss doses or change my diet?"],
      note: "Do not change your greens to correct the INR yourself; keep them steady and let your doctor adjust the dose (MedlinePlus).",
      noteSources: ["MLP_WARFARIN"]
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
    low: {
      why: "Low oxygen saturation means the lungs or heart are not getting enough oxygen into the blood. It is not caused by anemia: the reading is a percentage and can stay normal even when hemoglobin is low.",
      help: H("little-effect", ["OCC_SPO2","CLINICAL"]),
      eat: LUNG,
      goEasy: LUNG_GOEASY,
      doctor: {
        text: "An SpO2 below 94 percent at rest, or any drop with breathlessness, needs a doctor promptly; below 90 percent is an emergency.",
        urgency: "soon"
      },
      askDoctor: ["Do I need oxygen or a chest check?"],
      note: "Food does not raise oxygen levels; small meals make breathing easier."
    },
    high: {
      why: "An SpO2 of 100 percent is normal, or seen when breathing extra oxygen.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: LUNG,
      goEasy: LUNG_GOEASY,
      askDoctor: ["Does this result need a repeat test, or is it fine as it is?"],
      note: "No diet change is needed for this result; these are everyday foods for the same body system."
    }
  },
  "calcium": {
    low: {
      why: "Low blood calcium is usually from low vitamin D, low magnesium, a parathyroid or kidney problem, or low albumin (the lab may need a corrected calcium); diet alone is rarely the cause.",
      help: H("a-little", ["IJMR_DGI","MLP_VITD","CLINICAL"]),
      eat: CALCIUM,
      goEasy: [GE.cola],
      doctor: { text: "Ask your doctor to check vitamin D, albumin and magnesium; tingling or cramps need prompt care.", urgency: "routine" },
      askDoctor: ["Is my corrected calcium low?"],
      note: "Calcium foods help bones; the blood level is set by vitamin D, parathyroid and kidneys."
    },
    high: {
      why: "High calcium usually comes from an overactive parathyroid gland or too much vitamin D or calcium from supplements; other causes are rarer.",
      help: H("little-effect", ["MLP_VITD","CLINICAL"]),
      eat: HIGH_CA,
      goEasy: HIGH_CA_GOEASY,
      doctor: { text: "This needs a doctor to find the cause; very high values with thirst, confusion or vomiting are urgent.", urgency: "soon" },
      askDoctor: ["Should my PTH and vitamin D be checked?"]
    }
  },
  "vitamin-d": {
    low: {
      why: "Low vitamin D comes from little sun on the skin, darker skin, covering clothes, being indoors, obesity or poor absorption.",
      help: H("a-little", ["MLP_VITD"]),
      eat: VITD,
      doctor: { text: "Ask your doctor whether you need a vitamin D supplement and at what dose.", urgency: "routine" },
      askDoctor: ["What dose should I take and for how long?"],
      note: "Sun on the arms and legs for a short time most days makes most of the body's vitamin D. Food alone rarely corrects a low level. Do not take high doses without a test: too much vitamin D almost always comes from supplements (MedlinePlus).",
      noteSources: ["MLP_VITD"]
    },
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
    high: {
      why: "High CRP means inflammation or infection somewhere in the body; it does not tell where.",
      help: H("little-effect", ["CLINICAL"]),
      eat: IMMUNE,
      goEasy: IMMUNE_GOEASY,
      doctor: { text: "With fever or pain, see your doctor to find the cause; a very high CRP needs prompt care.", urgency: "routine" },
      askDoctor: ["Where is the inflammation?"],
      note: "Food does not lower CRP during an infection; once well, vegetables, whole grains, dals, a healthy weight and not smoking keep long-term inflammation lower."
    },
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
    high: {
      why: "High ESR is a general sign of inflammation or infection; it also rises with age, anemia and pregnancy.",
      help: H("little-effect", ["CLINICAL"]),
      eat: IMMUNE,
      goEasy: IMMUNE_GOEASY,
      doctor: { text: "ESR alone is not a diagnosis; your doctor reads it with your symptoms.", urgency: "routine" },
      askDoctor: ["Do I need other tests?"],
      note: "Food does not lower ESR."
    },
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
      note: "Food helps keep iron up; once anemia is established, food alone is usually not enough."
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
      note: "Food helps keep iron up; once anemia is established, food alone is usually not enough."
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
      note: "Food helps keep iron up; once anemia is established, food alone is usually not enough."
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
  "ferritin": {
    low: {
      why: "Low ferritin means low iron stores, the earliest sign of iron deficiency.",
      help: H("a-little", ["MLP_IRON"]),
      eat: IRON,
      goEasy: IRON_GOEASY,
      doctor: { text: "Ask your doctor about iron tablets and the cause (heavy periods, poor intake, bleeding).", urgency: "routine" },
      askDoctor: ["Do I need iron tablets, and for how long?"],
      note: "Food helps keep iron up; once anemia is established, food alone is usually not enough.",
      variants: {
        child: {
          doctor: { text: "Ask the pediatrician about the cause and whether your child needs iron medicine.", urgency: "routine" },
          askDoctor: ["Does my child need iron medicine, and for how long?"]
        }
      }
    },
    high: {
      why: "High ferritin most often reflects inflammation, fatty liver, alcohol or obesity; less often true iron overload.",
      help: H("little-effect", ["MLP_HEMOCHROM","CLINICAL"]),
      eat: IRON_OVER,
      goEasy: IRON_OVER_GOEASY,
      doctor: { text: "Ask your doctor to check transferrin saturation, which shows whether iron is truly overloaded.", urgency: "routine" },
      askDoctor: ["Is this inflammation or iron overload?"]
    }
  },
  "vitamin-b12": {
    low: {
      why: "Low B12 comes from eating little or no animal food (common in vegetarians), poor absorption with age, metformin, acid-reducing tablets, gut surgery or pernicious anemia.",
      help: H("a-little", ["MLP_B12","ADA_SOC"]),
      eat: B12,
      goEasy: [GE.alcohol],
      doctor: { text: "Ask your doctor about B12 tablets or injections, sooner with tingling, numbness or memory problems.", urgency: "routine" },
      askDoctor: ["Do I need tablets or injections?"],
      note: "Leafy greens, dals and fruit do not contain B12. Many people need a supplement; on metformin, B12 should be checked regularly (ADA).",
      noteSources: ["ADA_SOC", "MLP_B12"]
    },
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
    low: {
      why: "Low folate comes from eating few greens, dals and fruit, from alcohol, from pregnancy needs and from some medicines.",
      help: H("a-lot", ["MLP_FOLATE"]),
      eat: FOLATE,
      goEasy: [GE.alcohol, GE.overcookGreens],
      doctor: { text: "Ask your doctor to check B12 too before taking folic acid alone (high folic acid can hide a low B12).", urgency: "routine" },
      askDoctor: ["Should I take folic acid, and how much?"],
      note: "If you could become pregnant, ask your doctor about a folic acid tablet and the dose, which is higher in pregnancy (MedlinePlus).",
      noteSources: ["MLP_FOLATE"],
      variants: {
        male: { why: "Low folate comes from eating few greens, dals and fruit, from alcohol and from some medicines.", note: "" },
        pregnancy: { note: "In pregnancy, ask your doctor about the folic acid dose (MedlinePlus).", noteSources: ["MLP_FOLATE"] }
      }
    },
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
    low: {
      why: "Low concentration means fewer sperm per milliliter. Causes include heat, smoking, heavy alcohol, obesity, a varicocele, infection, hormone problems and genetic causes.",
      help: H("a-little", ["EAU2025"]),
      eat: MALE,
      goEasy: MALE_GOEASY,
      doctor: { text: "If the repeat test is also low, ask a urologist or andrologist to examine you and check your hormones.", urgency: "routine" },
      askDoctor: ["Should I see an andrologist?", "Do I have a varicocele?"],
      noteSources: ["EAU2025"],
      sharedNote: SEMEN_SHARED_NOTE
    },
    high: {
      why: "A value above the reference is good and not a concern.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: MALE,
      goEasy: MALE_GOEASY,
      askDoctor: ["Does this result need a repeat test, or is it fine as it is?"],
      note: "Keep the same habits.",
      noteSources: ["EAU2025"],
      sharedNote: SEMEN_SHARED_NOTE
    }
  },
  "total-sperm-count": {
    low: {
      why: "A low total count means the testes are producing fewer sperm overall (concentration times volume).",
      help: H("a-little", ["EAU2025"]),
      eat: MALE,
      goEasy: MALE_GOEASY,
      doctor: { text: "If the repeat test is also low, ask a urologist or andrologist to examine you and check your hormones.", urgency: "routine" },
      askDoctor: ["Should I see an andrologist?", "Do I have a varicocele?"],
      noteSources: ["EAU2025"],
      sharedNote: SEMEN_SHARED_NOTE
    },
    high: {
      why: "A value above the reference is good and not a concern.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: MALE,
      goEasy: MALE_GOEASY,
      askDoctor: ["Does this result need a repeat test, or is it fine as it is?"],
      note: "Keep the same habits.",
      noteSources: ["EAU2025"],
      sharedNote: SEMEN_SHARED_NOTE
    }
  },
  "total-motility": {
    low: {
      why: "Low motility means fewer sperm are moving; heat, smoking, infection and oxidative stress lower it.",
      help: H("a-little", ["EAU2025"]),
      eat: MALE,
      goEasy: MALE_GOEASY,
      doctor: { text: "If the repeat test is also low, ask a urologist or andrologist to examine you and check your hormones.", urgency: "routine" },
      askDoctor: ["Should I see an andrologist?", "Do I have a varicocele?"],
      noteSources: ["EAU2025"],
      sharedNote: SEMEN_SHARED_NOTE
    },
    high: {
      why: "A value above the reference is good and not a concern.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: MALE,
      goEasy: MALE_GOEASY,
      askDoctor: ["Does this result need a repeat test, or is it fine as it is?"],
      note: "Keep the same habits.",
      noteSources: ["EAU2025"],
      sharedNote: SEMEN_SHARED_NOTE
    }
  },
  "progressive-motility": {
    low: {
      why: "Low progressive motility means fewer sperm swim forward, the movement that reaches the egg.",
      help: H("a-little", ["EAU2025"]),
      eat: MALE,
      goEasy: MALE_GOEASY,
      doctor: { text: "If the repeat test is also low, ask a urologist or andrologist to examine you and check your hormones.", urgency: "routine" },
      askDoctor: ["Should I see an andrologist?", "Do I have a varicocele?"],
      noteSources: ["EAU2025"],
      sharedNote: SEMEN_SHARED_NOTE
    },
    high: {
      why: "A value above the reference is good and not a concern.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: MALE,
      goEasy: MALE_GOEASY,
      askDoctor: ["Does this result need a repeat test, or is it fine as it is?"],
      note: "Keep the same habits.",
      noteSources: ["EAU2025"],
      sharedNote: SEMEN_SHARED_NOTE
    }
  },
  "sperm-morphology": {
    low: {
      why: "Few normal forms means more sperm are abnormally shaped; it is the slowest result to change.",
      help: H("a-little", ["EAU2025"]),
      eat: MALE,
      goEasy: MALE_GOEASY,
      doctor: { text: "If the repeat test is also low, ask a urologist or andrologist to examine you and check your hormones.", urgency: "routine" },
      askDoctor: ["Should I see an andrologist?", "Do I have a varicocele?"],
      noteSources: ["EAU2025"],
      sharedNote: SEMEN_SHARED_NOTE
    },
    high: {
      why: "A value above the reference is good and not a concern.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: MALE,
      goEasy: MALE_GOEASY,
      askDoctor: ["Does this result need a repeat test, or is it fine as it is?"],
      note: "Keep the same habits.",
      noteSources: ["EAU2025"],
      sharedNote: SEMEN_SHARED_NOTE
    }
  },
  "sperm-vitality": {
    low: {
      why: "Low vitality means fewer sperm are alive; with low motility it can point to infection or oxidative stress.",
      help: H("a-little", ["EAU2025"]),
      eat: MALE,
      goEasy: MALE_GOEASY,
      doctor: { text: "If the repeat test is also low, ask a urologist or andrologist to examine you and check your hormones.", urgency: "routine" },
      askDoctor: ["Should I see an andrologist?", "Do I have a varicocele?"],
      noteSources: ["EAU2025"],
      sharedNote: SEMEN_SHARED_NOTE
    },
    high: {
      why: "A value above the reference is good and not a concern.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: MALE,
      goEasy: MALE_GOEASY,
      askDoctor: ["Does this result need a repeat test, or is it fine as it is?"],
      note: "Keep the same habits.",
      noteSources: ["EAU2025"],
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
      noteSources: ["EAU2025"],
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
      noteSources: ["EAU2025"],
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
      noteSources: ["EAU2025"],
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
      noteSources: ["EAU2025"],
      sharedNote: SEMEN_SHARED_NOTE
    }
  },
  "semen-volume": {
    low: {
      why: "Low volume most often comes from an incomplete collection or a short abstinence (under 2 days). Less often the semen goes back into the bladder (retrograde) or the ducts are blocked.",
      help: H("little-effect", ["EAU2025"], "Diet has little effect on this result; it often comes from how the sample was collected, so a repeat test comes first"),
      eat: MALE,
      goEasy: MALE_GOEASY,
      doctor: {
        text: "Repeat the test with a complete sample after 2 to 5 days of abstinence; low volume with acidic pH needs a scan for duct blockage (EAU).",
        urgency: "routine"
      },
      askDoctor: ["Was my sample complete?", "Do I need a scan?"],
      note: "These foods support sperm health in general; they do not change semen volume.",
      noteSources: ["EAU2025"],
      sharedNote: SEMEN_SHARED_NOTE
    },
    high: {
      why: "A high volume is usually from a long abstinence and is not a concern.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: MALE,
      goEasy: MALE_GOEASY,
      askDoctor: ["Does this result need a repeat test, or is it fine as it is?"],
      note: "No diet change is needed for this result; these are everyday foods for the same body system.",
      noteSources: ["EAU2025"],
      sharedNote: SEMEN_SHARED_NOTE
    }
  },
  "semen-round-cells": {
    high: {
      why: "Round cells are white blood cells or immature sperm. Many white cells (leukocytospermia) can mean an infection or inflammation; EAU found no proof that treating white cells alone improves pregnancy rates, but an infection should be treated.",
      help: H("little-effect", ["EAU2025"]),
      eat: MALE,
      goEasy: MALE_GOEASY,
      doctor: {
        text: "Ask your doctor whether the round cells are white cells (a peroxidase test) and whether you need a urine or semen culture.",
        urgency: "routine"
      },
      askDoctor: ["Are these white cells?", "Do I need a culture?"],
      note: "Food does not clear round cells; these foods support sperm health in general.",
      noteSources: ["EAU2025"],
      sharedNote: SEMEN_SHARED_NOTE
    },
    low: {
      why: "Few round cells is normal.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: MALE,
      goEasy: MALE_GOEASY,
      askDoctor: ["Does this result need a repeat test, or is it fine as it is?"],
      note: "No diet change is needed for this result; these are everyday foods for the same body system.",
      noteSources: ["EAU2025"],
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
      askDoctor: ["Was the sample tested within an hour?", "Do I need a culture?"],
      note: "These foods support sperm health in general; they do not change pH.",
      noteSources: ["EAU2025"],
      sharedNote: SEMEN_SHARED_NOTE
    },
    low: {
      why: "An acidic pH, especially with a low volume, can mean the ducts that carry seminal fluid are blocked or the seminal vesicles are missing.",
      help: H("little-effect", ["EAU2025"]),
      eat: MALE,
      goEasy: MALE_GOEASY,
      doctor: {
        text: "This needs a doctor's review; EAU advises a transrectal ultrasound when a low volume and acidic pH come with a low or zero count.",
        urgency: "routine"
      },
      askDoctor: ["Do I need a transrectal ultrasound?"],
      note: "These foods support sperm health in general; they do not change pH.",
      noteSources: ["EAU2025"],
      sharedNote: SEMEN_SHARED_NOTE
    }
  },
  "amh": {
    low: {
      why: "AMH is a hormone read with your age and your other hormones, usually as part of a fertility check. Diet does not raise it.",
      help: H("little-effect", ["CLINICAL"]),
      eat: REPRO,
      goEasy: REPRO_GOEASY,
      doctor: { text: "Ask your doctor what this result means for your age and plans.", urgency: "routine" },
      askDoctor: ["What does this mean for my age and plans?"],
      variants: {
        male: {
          why: "AMH is rarely needed in a man, and diet does not change it.",
          help: NC_MALE_HELP,
          eat: MALE,
          goEasy: MALE_GOEASY,
          doctor: null,
          askDoctor: ["Why was this test done?"]
        },
        female: {
          why: "AMH reflects the number of eggs left in the ovaries; it falls with age. Diet does not raise it.",
          help: H("little-effect", ["CLINICAL","MLP_FOLATE"]),
          eat: FEMALE,
          goEasy: FEMALE_GOEASY,
          doctor: { text: "If you are planning a pregnancy, see a fertility specialist soon.", urgency: "routine" },
          askDoctor: ["How does this affect my plans for pregnancy?"],
          note: "If you could become pregnant, ask your doctor about a folic acid tablet and the dose."
        },
        child: {
          why: "In a child, AMH is read with age, stage of puberty and the other hormone results.",
          help: H("little-effect", ["CLINICAL"], "Diet has little effect on this result; before puberty a low value is often normal for age"),
          eat: BALANCED,
          goEasy: BALANCED_GOEASY,
          doctor: { text: "Ask the pediatrician to read this result for your child's age and stage of puberty.", urgency: "routine" },
          askDoctor: ["Is this result expected for my child's age?"],
          note: "",
          noteSources: ["CLINICAL"]
        }
      }
    },
    high: {
      why: "A high AMH is read with your age, your other hormones and sometimes an ultrasound. Diet does not lower it directly.",
      help: H("little-effect", ["CLINICAL"]),
      eat: REPRO,
      goEasy: REPRO_GOEASY,
      doctor: { text: "Ask your doctor what this result means for you.", urgency: "routine" },
      askDoctor: ["What does this mean for my age and plans?"],
      variants: {
        male: {
          why: "AMH is rarely needed in a man, and diet does not change it.",
          help: NC_MALE_HELP,
          eat: MALE,
          goEasy: MALE_GOEASY,
          doctor: null,
          askDoctor: ["Why was this test done?"]
        },
        female: {
          why: "High AMH is common in PCOS.",
          help: H("a-little", ["PCOS2023"]),
          eat: FEMALE,
          goEasy: FEMALE_GOEASY,
          doctor: { text: "Ask your doctor whether you have PCOS.", urgency: "routine" },
          askDoctor: ["Do I have PCOS?"],
          note: "In PCOS, healthy eating and activity are recommended for everyone, and weight loss helps if you are overweight (2023 PCOS guideline).",
          noteSources: ["PCOS2023"]
        },
        child: {
          why: "In a child, AMH is read with age, stage of puberty and the other hormone results.",
          help: H("little-effect", ["CLINICAL"], "Diet has little effect on this result; in a child it is read with age and stage of puberty"),
          eat: BALANCED,
          goEasy: BALANCED_GOEASY,
          doctor: { text: "Ask the pediatrician to read this result for your child's age and stage of puberty.", urgency: "routine" },
          askDoctor: ["Is this result expected for my child's age?"],
          note: "",
          noteSources: ["CLINICAL"]
        }
      }
    }
  },
  "fsh": {
    high: {
      why: "High FSH in a woman means the ovaries are slowing (perimenopause, menopause or early ovarian insufficiency); in a man it can mean the testes are making fewer sperm.",
      help: H("little-effect", ["CLINICAL"], "Diet has little effect on this result; it can be a normal change (the day of the cycle or menopause), so ask your doctor what it means for you"),
      eat: REPRO,
      goEasy: REPRO_GOEASY,
      doctor: { text: "Ask your doctor what it means for your age and plans.", urgency: "routine" },
      askDoctor: ["What does this mean for my age and plans?"],
      note: "Diet does not lower FSH.",
      variants: {
        male: {
          why: "In a man, a high FSH can mean the testes are making fewer sperm.",
          help: H("little-effect", ["EAU2025","CLINICAL"]),
          eat: MALE,
          goEasy: MALE_GOEASY,
          doctor: { text: "Ask your doctor to read it with your semen analysis and testosterone.", urgency: "routine" },
          askDoctor: ["Do I need a semen analysis?"]
        },
        female: {
          why: "High FSH in a woman means the ovaries are slowing (perimenopause, menopause or early ovarian insufficiency).",
          help: H("little-effect", ["CLINICAL"], "Diet has little effect on this result; it can be a normal change (the day of the cycle or menopause), so ask your doctor what it means for you"),
          eat: FEMALE,
          goEasy: FEMALE_GOEASY,
          doctor: { text: "Ask your doctor what it means for your age and plans.", urgency: "routine" },
          askDoctor: ["Is this menopause or something else?"],
          note: "Diet does not lower FSH; calcium and vitamin D foods protect bones after menopause."
        },
        child: {
          why: "In a child, FSH is read with age, stage of puberty and the other hormone results.",
          help: H("little-effect", ["CLINICAL"], "Diet has little effect on this result; in a child it is read with age and stage of puberty"),
          eat: BALANCED,
          goEasy: BALANCED_GOEASY,
          doctor: { text: "Show this result to the pediatrician soon; it is read with your child's age and stage of puberty.", urgency: "soon" },
          askDoctor: ["Is this result expected for my child's age?", "Does my child need to see a hormone specialist for children?"],
          note: "",
          noteSources: ["CLINICAL"]
        }
      }
    },
    low: {
      why: "Low FSH can come from the pituitary gland, very low body weight, heavy exercise or hormone medicines.",
      help: H("little-effect", ["CLINICAL"]),
      eat: REPRO,
      goEasy: REPRO_GOEASY,
      doctor: { text: "Ask your doctor to read it with LH and your other hormones.", urgency: "routine" },
      askDoctor: ["Could my weight or exercise explain this?"],
      note: "If you are underweight or eating very little, eating enough helps restore hormones.",
      variants: {
        male: {
          why: "In a man, a low FSH can come from the pituitary gland, very low body weight, heavy exercise, or testosterone or steroid use.",
          help: H("little-effect", ["CLINICAL"]),
          eat: MALE,
          goEasy: MALE_GOEASY,
          doctor: { text: "Ask your doctor to read it with your testosterone and LH.", urgency: "routine" },
          askDoctor: ["Could testosterone or steroid use explain this?"]
        },
        female: {
          why: "Low FSH can come from the pituitary gland, very low body weight, heavy exercise or hormone medicines.",
          help: H("little-effect", ["CLINICAL"]),
          eat: FEMALE,
          goEasy: FEMALE_GOEASY,
          doctor: { text: "Ask your doctor to read it with LH and estradiol.", urgency: "routine" },
          askDoctor: ["Could my weight or exercise explain this?"],
          note: "If you are underweight or eating very little, eating enough helps restore hormones."
        },
        child: {
          why: "In a child, FSH is read with age, stage of puberty and the other hormone results.",
          help: H("little-effect", ["CLINICAL"], "Diet has little effect on this result; before puberty a low value is often normal for age"),
          eat: BALANCED,
          goEasy: BALANCED_GOEASY,
          doctor: { text: "Ask the pediatrician to read this result for your child's age and stage of puberty.", urgency: "routine" },
          askDoctor: ["Is this result expected for my child's age?"],
          note: "",
          noteSources: ["CLINICAL"]
        }
      }
    }
  },
  "lh": {
    high: {
      why: "LH is read with your sex, age and other hormones; a high value can be a normal body change or a sign that needs a closer look.",
      help: H("little-effect", ["CLINICAL"], "Diet has little effect on this result; it can be a normal change (the day of the cycle or menopause), so ask your doctor what it means for you"),
      eat: REPRO,
      goEasy: REPRO_GOEASY,
      doctor: { text: "Ask your doctor to read it with FSH and your other hormones.", urgency: "routine" },
      askDoctor: ["What does this mean for my age and plans?"],
      variants: {
        male: {
          why: "In a man, a high LH can mean the testes are making less testosterone.",
          help: H("little-effect", ["EAU2025","CLINICAL"]),
          eat: MALE,
          goEasy: MALE_GOEASY,
          doctor: { text: "Ask your doctor to read it with your testosterone and FSH.", urgency: "routine" },
          askDoctor: ["Should my testosterone be checked?"]
        },
        female: {
          why: "High LH is seen in PCOS and around menopause; at mid-cycle a high LH is normal (the LH surge).",
          help: H("little-effect", ["PCOS2023","CLINICAL"], "Diet has little effect on this result; it can be a normal change (the day of the cycle or menopause), so ask your doctor what it means for you"),
          eat: FEMALE,
          goEasy: FEMALE_GOEASY,
          doctor: { text: "Ask your doctor to read it with the day of your cycle and FSH.", urgency: "routine" },
          askDoctor: ["Which day of my cycle was this?"],
          note: "In PCOS, healthy eating, activity and weight loss if overweight help (2023 PCOS guideline).",
          noteSources: ["PCOS2023"]
        },
        child: {
          why: "In a child, LH is read with age, stage of puberty and the other hormone results.",
          help: H("little-effect", ["CLINICAL"], "Diet has little effect on this result; in a child it is read with age and stage of puberty"),
          eat: BALANCED,
          goEasy: BALANCED_GOEASY,
          doctor: { text: "Show this result to the pediatrician soon; it is read with your child's age and stage of puberty.", urgency: "soon" },
          askDoctor: ["Is this result expected for my child's age?", "Does my child need to see a hormone specialist for children?"],
          note: "",
          noteSources: ["CLINICAL"]
        }
      }
    },
    low: {
      why: "Low LH can come from the pituitary, very low body weight, heavy exercise, stress or hormone medicines.",
      help: H("little-effect", ["CLINICAL"]),
      eat: REPRO,
      goEasy: REPRO_GOEASY,
      doctor: { text: "Ask your doctor to read it with FSH and your other hormones.", urgency: "routine" },
      askDoctor: ["Could weight or stress explain this?"],
      note: "If you are underweight, eating enough helps.",
      variants: {
        male: {
          why: "In a man, a low LH can come from the pituitary gland, very low body weight, heavy exercise, stress, or testosterone or steroid use.",
          help: H("little-effect", ["CLINICAL"]),
          eat: MALE,
          goEasy: MALE_GOEASY,
          doctor: { text: "Ask your doctor to read it with your testosterone and FSH.", urgency: "routine" },
          askDoctor: ["Could testosterone or steroid use explain this?"]
        },
        female: {
          why: "Low LH can come from the pituitary, very low body weight, heavy exercise, stress or hormone medicines.",
          help: H("little-effect", ["CLINICAL"]),
          eat: FEMALE,
          goEasy: FEMALE_GOEASY,
          doctor: { text: "Ask your doctor to read it with FSH and your other hormones.", urgency: "routine" },
          askDoctor: ["Could weight or stress explain this?"],
          note: "If you are underweight, eating enough helps."
        },
        child: {
          why: "In a child, LH is read with age, stage of puberty and the other hormone results.",
          help: H("little-effect", ["CLINICAL"], "Diet has little effect on this result; before puberty a low value is often normal for age"),
          eat: BALANCED,
          goEasy: BALANCED_GOEASY,
          doctor: { text: "Ask the pediatrician to read this result for your child's age and stage of puberty.", urgency: "routine" },
          askDoctor: ["Is this result expected for my child's age?"],
          note: "",
          noteSources: ["CLINICAL"]
        }
      }
    }
  },
  "estradiol": {
    high: {
      why: "Estradiol is read with your sex, age and other hormones; it changes with normal body changes, and hormone medicines can raise it.",
      help: H("little-effect", ["CLINICAL"], "Diet has little effect on this result; it can be a normal change (the day of the cycle or menopause), so ask your doctor what it means for you"),
      eat: REPRO,
      goEasy: REPRO_GOEASY,
      doctor: { text: "Ask your doctor what this result means for you.", urgency: "routine" },
      askDoctor: ["What does this mean for my age and plans?"],
      note: "Diet does not change estradiol in a useful way.",
      variants: {
        male: {
          why: "In a man, a high estradiol often comes from extra body fat, liver disease or testosterone use.",
          help: H("little-effect", ["CLINICAL"]),
          eat: MALE,
          goEasy: MALE_GOEASY,
          doctor: { text: "Ask your doctor to read it with your testosterone.", urgency: "routine" },
          askDoctor: ["Could my weight or any testosterone use explain this?"]
        },
        female: {
          why: "Estradiol changes through the cycle; a high value can be normal near ovulation, or come from hormone medicines or ovarian cysts.",
          help: H("little-effect", ["CLINICAL"], "Diet has little effect on this result; it can be a normal change (the day of the cycle or menopause), so ask your doctor what it means for you"),
          eat: FEMALE,
          goEasy: FEMALE_GOEASY,
          doctor: { text: "Ask your doctor to read it with the day of your cycle.", urgency: "routine" },
          askDoctor: ["Which day of my cycle was this?"],
          note: "Diet does not change estradiol in a useful way."
        },
        child: {
          why: "In a child, estradiol is read with age, stage of puberty and the other hormone results.",
          help: H("little-effect", ["CLINICAL"], "Diet has little effect on this result; in a child it is read with age and stage of puberty"),
          eat: BALANCED,
          goEasy: BALANCED_GOEASY,
          doctor: { text: "Show this result to the pediatrician soon; it is read with your child's age and stage of puberty.", urgency: "soon" },
          askDoctor: ["Is this result expected for my child's age?", "Does my child need to see a hormone specialist for children?"],
          note: "",
          noteSources: ["CLINICAL"]
        }
      }
    },
    low: {
      why: "Estradiol is read with your sex, age and other hormones; a low value can be a normal body change.",
      help: H("little-effect", ["CLINICAL"], "Diet has little effect on this result; it can be a normal change (the day of the cycle or menopause), so ask your doctor what it means for you"),
      eat: REPRO,
      goEasy: REPRO_GOEASY,
      doctor: { text: "Ask your doctor what this result means for you.", urgency: "routine" },
      askDoctor: ["What does this mean for my age and plans?"],
      note: "Calcium and vitamin D foods protect bones when estradiol is low.",
      variants: {
        male: {
          why: "In a man, a low estradiol is usually not a concern on its own.",
          help: NC_MALE_HELP,
          eat: MALE,
          goEasy: MALE_GOEASY,
          doctor: null,
          askDoctor: ["Why was this test done?"],
          note: ""
        },
        female: {
          why: "Low estradiol is normal early in the cycle and after menopause; very low body weight or heavy exercise can lower it.",
          help: H("little-effect", ["CLINICAL"], "Diet has little effect on this result; it can be a normal change (the day of the cycle or menopause), so ask your doctor what it means for you"),
          eat: FEMALE,
          goEasy: FEMALE_GOEASY,
          doctor: { text: "Ask your doctor to read it with the day of your cycle.", urgency: "routine" },
          askDoctor: ["Is this menopause?"],
          note: "Calcium and vitamin D foods protect bones when estradiol is low."
        },
        child: {
          why: "In a child, estradiol is read with age, stage of puberty and the other hormone results.",
          help: H("little-effect", ["CLINICAL"], "Diet has little effect on this result; before puberty a low value is often normal for age"),
          eat: BALANCED,
          goEasy: BALANCED_GOEASY,
          doctor: { text: "Ask the pediatrician to read this result for your child's age and stage of puberty.", urgency: "routine" },
          askDoctor: ["Is this result expected for my child's age?"],
          note: "",
          noteSources: ["CLINICAL"]
        }
      }
    }
  },
  "progesterone": {
    low: {
      why: "Progesterone is read with your sex and, in women, the day of the cycle; a low value can be a normal body change.",
      help: H("little-effect", ["CLINICAL"], "Diet has little effect on this result; it can be a normal change (the day of the cycle or menopause), so ask your doctor what it means for you"),
      eat: REPRO,
      goEasy: REPRO_GOEASY,
      doctor: { text: "Ask your doctor whether the test was done at the right time.", urgency: "routine" },
      askDoctor: ["What does this mean for my age and plans?"],
      variants: {
        male: {
          why: "Progesterone is rarely needed in a man, and a low value is not a concern on its own.",
          help: NC_MALE_HELP,
          eat: MALE,
          goEasy: MALE_GOEASY,
          doctor: null,
          askDoctor: ["Why was this test done?"]
        },
        female: {
          why: "Progesterone depends on the day of your cycle; a low value is meaningful only in the second half (around day 21), where it can mean no ovulation.",
          help: H("little-effect", ["CLINICAL"], "Diet has little effect on this result; it can be a normal change (the day of the cycle or menopause), so ask your doctor what it means for you"),
          eat: FEMALE,
          goEasy: FEMALE_GOEASY,
          doctor: { text: "Ask your doctor whether the test was on the right day.", urgency: "routine" },
          askDoctor: ["Did I ovulate this cycle?"],
          note: "If you could become pregnant, ask your doctor about a folic acid tablet and the dose."
        },
        child: {
          why: "In a child, progesterone is read with age, stage of puberty and the other hormone results.",
          help: H("little-effect", ["CLINICAL"], "Diet has little effect on this result; before puberty a low value is often normal for age"),
          eat: BALANCED,
          goEasy: BALANCED_GOEASY,
          doctor: { text: "Ask the pediatrician to read this result for your child's age and stage of puberty.", urgency: "routine" },
          askDoctor: ["Is this result expected for my child's age?"],
          note: "",
          noteSources: ["CLINICAL"]
        }
      }
    },
    high: {
      why: "Progesterone is read with your sex and, in women, the day of the cycle; a high value can be a normal body change.",
      help: H("little-effect", ["CLINICAL"], "Diet has little effect on this result; it can be a normal change (the day of the cycle or menopause), so ask your doctor what it means for you"),
      eat: REPRO,
      goEasy: REPRO_GOEASY,
      doctor: { text: "Ask your doctor what this result means for you.", urgency: "routine" },
      askDoctor: ["What does this mean for my age and plans?"],
      variants: {
        male: {
          why: "Progesterone is rarely measured in a man, and diet does not change it.",
          help: NC_MALE_HELP,
          eat: MALE,
          goEasy: MALE_GOEASY,
          doctor: null,
          askDoctor: ["Why was this test done?"]
        },
        female: {
          why: "High progesterone is normal after ovulation and in pregnancy.",
          help: H("little-effect", ["CLINICAL"], "Diet has little effect on this result; it can be a normal change (the day of the cycle or menopause), so ask your doctor what it means for you"),
          eat: FEMALE,
          goEasy: FEMALE_GOEASY,
          doctor: { text: "Ask your doctor whether a pregnancy test is needed.", urgency: "routine" },
          askDoctor: ["Could I be pregnant?"],
          note: ""
        },
        pregnancy: {
          why: "High progesterone is normal in pregnancy.",
          help: H("not-a-concern", ["CLINICAL"], "Diet has little effect on this result; it is normal in pregnancy"),
          doctor: null,
          askDoctor: []
        },
        child: {
          why: "In a child, progesterone is read with age, stage of puberty and the other hormone results.",
          help: H("little-effect", ["CLINICAL"], "Diet has little effect on this result; in a child it is read with age and stage of puberty"),
          eat: BALANCED,
          goEasy: BALANCED_GOEASY,
          doctor: { text: "Show this result to the pediatrician soon; it is read with your child's age and stage of puberty.", urgency: "soon" },
          askDoctor: ["Is this result expected for my child's age?", "Does my child need to see a hormone specialist for children?"],
          note: "",
          noteSources: ["CLINICAL"]
        }
      }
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
      variants: {
        male: {
          why: "In a man, a high prolactin can lower testosterone and sex drive; stress, some medicines and a small pituitary growth are causes.",
          help: H("little-effect", ["EAU2025","CLINICAL"]),
          eat: MALE,
          goEasy: MALE_GOEASY,
          doctor: { text: "Ask your doctor to repeat it and to check your testosterone and TSH.", urgency: "routine" }
        },
        female: {
          why: "High prolactin can come from stress, some medicines (for acidity, nausea or mental health), an underactive thyroid or a small pituitary growth.",
          help: H("little-effect", ["CLINICAL"]),
          eat: FEMALE,
          goEasy: FEMALE_GOEASY,
          doctor: { text: "Ask your doctor to repeat it and check TSH.", urgency: "routine" },
          askDoctor: ["Could my medicines raise prolactin?"],
          note: "Food does not lower prolactin."
        },
        child: {
          why: "In a child, prolactin is read with age, stage of puberty and the other hormone results.",
          help: H("little-effect", ["CLINICAL"], "Diet has little effect on this result; in a child it is read with age and stage of puberty"),
          eat: BALANCED,
          goEasy: BALANCED_GOEASY,
          doctor: { text: "Show this result to the pediatrician soon; it is read with your child's age and stage of puberty.", urgency: "soon" },
          askDoctor: ["Is this result expected for my child's age?", "Does my child need to see a hormone specialist for children?"],
          note: "",
          noteSources: ["CLINICAL"]
        }
      }
    },
    low: {
      why: "A low prolactin is usually not a concern.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: REPRO,
      goEasy: REPRO_GOEASY,
      askDoctor: ["Does this result need a repeat test, or is it fine as it is?"],
      note: "No diet change is needed for this result; these are everyday foods for the same body system.",
      variants: {
        male: { eat: MALE, goEasy: MALE_GOEASY },
        female: { eat: FEMALE, goEasy: FEMALE_GOEASY },
        child: {
          why: "In a child, prolactin is read with age, stage of puberty and the other hormone results.",
          help: H("little-effect", ["CLINICAL"], "Diet has little effect on this result; before puberty a low value is often normal for age"),
          eat: BALANCED,
          goEasy: BALANCED_GOEASY,
          doctor: { text: "Ask the pediatrician to read this result for your child's age and stage of puberty.", urgency: "routine" },
          askDoctor: ["Is this result expected for my child's age?"],
          note: "",
          noteSources: ["CLINICAL"]
        }
      }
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
        male: {
          why: "In men, low testosterone goes with obesity, poor sleep, heavy alcohol, long illness, some medicines and pituitary or testicular problems.",
          eat: MALE,
          goEasy: MALE_GOEASY,
          doctor: {
            text: "Repeat a morning test; if still low, your doctor checks LH and FSH. Do not take testosterone if you want children (EAU).",
            urgency: "routine"
          },
          note: "Losing extra weight, sleeping well, regular exercise and cutting heavy drinking can raise testosterone a little.",
          noteSources: ["EAU2025"]
        },
        female: {
          why: "In women a low testosterone is usually not a concern.",
          help: H("not-a-concern", ["CLINICAL"], "Diet has little effect on this result; in women a low value is usually not a concern"),
          eat: FEMALE,
          goEasy: FEMALE_GOEASY,
          doctor: null,
          askDoctor: []
        },
        child: {
          why: "In a child, testosterone is read with age, stage of puberty and the other hormone results.",
          help: H("little-effect", ["CLINICAL"], "Diet has little effect on this result; before puberty a low value is often normal for age"),
          eat: BALANCED,
          goEasy: BALANCED_GOEASY,
          doctor: { text: "Ask the pediatrician to read this result for your child's age and stage of puberty.", urgency: "routine" },
          askDoctor: ["Is this result expected for my child's age?"],
          note: "",
          noteSources: ["CLINICAL"]
        }
      }
    },
    high: {
      why: "In women, high testosterone is most often PCOS; in men it usually comes from testosterone or steroid use.",
      help: H("a-little", ["PCOS2023"]),
      eat: REPRO,
      goEasy: REPRO_GOEASY,
      doctor: { text: "Ask your doctor whether this is PCOS, or tell them about any testosterone or steroid use.", urgency: "routine" },
      askDoctor: ["What could be causing this?"],
      note: "In PCOS, healthy eating, activity and weight loss if overweight help (2023 PCOS guideline). If you take testosterone or steroids, tell your doctor.",
      noteSources: ["PCOS2023"],
      variants: {
        male: {
          why: "In men, a high testosterone usually comes from testosterone or steroid use.",
          help: H("little-effect", ["EAU2025"]),
          eat: MALE,
          goEasy: MALE_GOEASY,
          doctor: { text: "Tell your doctor about any testosterone or steroid use.", urgency: "routine" },
          askDoctor: ["Could testosterone or steroid use explain this?"],
          note: "Testosterone and steroids also stop sperm production; ask your doctor before you stop or change them.",
          noteSources: ["EAU2025"]
        },
        female: {
          why: "In women, high testosterone is most often PCOS.",
          help: H("a-little", ["PCOS2023"]),
          eat: FEMALE,
          goEasy: FEMALE_GOEASY,
          doctor: { text: "Ask your doctor whether this is PCOS.", urgency: "routine" },
          askDoctor: ["Do I have PCOS?"],
          note: "In PCOS, healthy eating, activity and weight loss if overweight help (2023 PCOS guideline).",
          noteSources: ["PCOS2023"]
        },
        child: {
          why: "In a child, testosterone is read with age, stage of puberty and the other hormone results.",
          help: H("little-effect", ["CLINICAL"], "Diet has little effect on this result; in a child it is read with age and stage of puberty"),
          eat: BALANCED,
          goEasy: BALANCED_GOEASY,
          doctor: { text: "Show this result to the pediatrician soon; it is read with your child's age and stage of puberty.", urgency: "soon" },
          askDoctor: ["Is this result expected for my child's age?", "Does my child need to see a hormone specialist for children?"],
          note: "",
          noteSources: ["CLINICAL"]
        }
      }
    }
  },
  "dheas": {
    high: {
      why: "DHEA-S comes from the adrenal glands; it is read with your sex, age and other hormones.",
      help: H("little-effect", ["CLINICAL"]),
      eat: REPRO,
      goEasy: REPRO_GOEASY,
      doctor: { text: "Ask your doctor to read it with testosterone; a very high value needs a scan.", urgency: "routine" },
      askDoctor: ["What could be causing this?"],
      variants: {
        male: {
          why: "In a man, a high DHEA-S can come from supplements, steroid use or, rarely, an adrenal growth.",
          eat: MALE,
          goEasy: MALE_GOEASY,
          doctor: { text: "Ask your doctor to read it with your other hormones, and tell them about any supplements or steroids.", urgency: "routine" },
          askDoctor: ["Could a supplement explain this?"]
        },
        female: {
          why: "High DHEA-S comes from the adrenal glands; PCOS is the commonest cause, rarely an adrenal growth.",
          help: H("little-effect", ["PCOS2023","CLINICAL"]),
          eat: FEMALE,
          goEasy: FEMALE_GOEASY,
          doctor: { text: "Ask your doctor to read it with testosterone; a very high value needs a scan.", urgency: "routine" },
          askDoctor: ["Is this PCOS?"],
          note: "In PCOS, healthy eating and activity help."
        },
        child: {
          why: "In a child, DHEA-S is read with age, stage of puberty and the other hormone results.",
          help: H("little-effect", ["CLINICAL"], "Diet has little effect on this result; in a child it is read with age and stage of puberty"),
          eat: BALANCED,
          goEasy: BALANCED_GOEASY,
          doctor: { text: "Show this result to the pediatrician soon; it is read with your child's age and stage of puberty.", urgency: "soon" },
          askDoctor: ["Is this result expected for my child's age?", "Does my child need to see a hormone specialist for children?"],
          note: "",
          noteSources: ["CLINICAL"]
        }
      }
    },
    low: {
      why: "DHEA-S falls with age; steroid medicines also lower it. On its own a low value is usually not a concern.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: REPRO,
      goEasy: REPRO_GOEASY,
      askDoctor: ["Does this result need a repeat test, or is it fine as it is?"],
      note: "DHEA supplements are not foods; ask your doctor first.",
      variants: {
        male: { help: NC_MALE_HELP, eat: MALE, goEasy: MALE_GOEASY },
        female: { eat: FEMALE, goEasy: FEMALE_GOEASY },
        child: {
          why: "In a child, DHEA-S is read with age, stage of puberty and the other hormone results.",
          help: H("little-effect", ["CLINICAL"], "Diet has little effect on this result; before puberty a low value is often normal for age"),
          eat: BALANCED,
          goEasy: BALANCED_GOEASY,
          doctor: { text: "Ask the pediatrician to read this result for your child's age and stage of puberty.", urgency: "routine" },
          askDoctor: ["Is this result expected for my child's age?"],
          note: "",
          noteSources: ["CLINICAL"]
        }
      }
    }
  }
};

/** Appendix B (tests the analyzer does not read yet), Appendix B2 and the other reference-range keys: inert until the analyzer emits the key. */
const FUTURE_FIX: Record<string, ElementFixSet> = {
  "urine-ph": {
    high: {
      why: "Alkaline urine can come from a vegetable-rich diet, a urine infection or a sample left standing.",
      help: H("little-effect", ["CLINICAL"]),
      eat: URINE,
      goEasy: URINE_GOEASY,
      doctor: { text: "With burning or fever, ask for a urine culture.", urgency: "routine" },
      note: "Diet shifts urine pH a little; it is read with the rest of the urine test."
    },
    low: {
      why: "Acidic urine comes with a high-meat diet, fasting, dehydration or uncontrolled diabetes.",
      help: H("little-effect", ["CLINICAL"]),
      eat: URINE,
      goEasy: URINE_GOEASY,
      doctor: { text: "Ask your doctor to read it with urine sugar and ketones.", urgency: "routine" }
    }
  },
  "urine-specific-gravity": {
    high: { why: "Concentrated urine usually means you need more water.", help: H("a-little", ["CLINICAL"]), eat: FLUIDS, goEasy: [GE.sugaryNotWater] },
    low: {
      why: "Dilute urine usually means you drank a lot; repeatedly low values with thirst need a doctor.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: URINE,
      goEasy: URINE_GOEASY
    }
  },
  "urine-pus-cells": {
    high: {
      why: "Pus cells in urine suggest a urine infection or inflammation.",
      help: H("little-effect", ["CLINICAL"]),
      eat: URINE,
      goEasy: URINE_GOEASY,
      doctor: { text: "Ask for a urine culture; with fever, back pain or burning, see a doctor the same day.", urgency: "routine" },
      note: "Water helps flush the bladder; it does not treat an infection."
    },
    low: {
      why: "A low or negative value is normal for this urine test.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: URINE,
      goEasy: URINE_GOEASY,
      askDoctor: ["Does this result need a repeat test, or is it fine as it is?"],
      note: "No diet change is needed for this result; these are everyday foods for the same body system."
    }
  },
  "urine-rbc": {
    high: {
      why: "Red cells in urine can come from a stone, an infection, hard exercise, a period, or kidney or bladder disease.",
      help: H("little-effect", ["CLINICAL"]),
      eat: URINE,
      goEasy: URINE_GOEASY,
      doctor: { text: "This needs a repeat test and a doctor's review.", urgency: "routine" },
      note: "This is a urine finding, not a blood count: it must not be shown as blood RBC."
    },
    low: {
      why: "A low or negative value is normal for this urine test.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: URINE,
      goEasy: URINE_GOEASY,
      askDoctor: ["Does this result need a repeat test, or is it fine as it is?"],
      note: "No diet change is needed for this result; these are everyday foods for the same body system."
    }
  },
  "urine-bacteria": {
    high: {
      why: "Bacteria in urine can mean an infection or a contaminated sample.",
      help: H("little-effect", ["CLINICAL"]),
      eat: URINE,
      goEasy: URINE_GOEASY,
      doctor: { text: "Ask your doctor whether a culture is needed.", urgency: "routine" }
    },
    low: {
      why: "A low or negative value is normal for this urine test.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: URINE,
      goEasy: URINE_GOEASY,
      askDoctor: ["Does this result need a repeat test, or is it fine as it is?"],
      note: "No diet change is needed for this result; these are everyday foods for the same body system."
    }
  },
  "urine-epithelial": {
    high: {
      why: "Epithelial cells usually come from the skin around the urethra during collection.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: URINE,
      goEasy: URINE_GOEASY,
      note: "A clean-catch midstream sample avoids this."
    },
    low: {
      why: "A low or negative value is normal for this urine test.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: URINE,
      goEasy: URINE_GOEASY,
      askDoctor: ["Does this result need a repeat test, or is it fine as it is?"],
      note: "No diet change is needed for this result; these are everyday foods for the same body system."
    }
  },
  "magnesium": {
    low: {
      why: "Low magnesium comes from diarrhea, alcohol, water pills, acid-reducing tablets or poor intake.",
      help: H("a-little", ["CLINICAL"]),
      eat: MAGNESIUM,
      goEasy: [GE.alcohol],
      doctor: { text: "Very low magnesium needs tablets or a drip; ask your doctor.", urgency: "routine" }
    },
    high: {
      why: "High magnesium usually comes from antacids, laxatives or supplements, especially when the kidneys are weak.",
      help: H("little-effect", ["CLINICAL"]),
      eat: BALANCED,
      goEasy: [GE.magAntacid],
      doctor: { text: "Stop magnesium products and ask your doctor to check kidney function.", urgency: "routine" }
    }
  },
  "zinc": {
    low: {
      why: "Low zinc comes from low intake, diarrhea, alcohol or diets high in unsoaked grains.",
      help: H("a-little", ["CLINICAL"]),
      eat: ZINC,
      goEasy: [GE.alcohol],
      doctor: { text: "Ask your doctor whether you need a supplement.", urgency: "routine" }
    },
    high: {
      why: "High zinc almost always comes from supplements; too much zinc lowers copper.",
      help: H("little-effect", ["CLINICAL"]),
      eat: BALANCED,
      goEasy: [GE.suppGeneric],
      doctor: { text: "Stop zinc supplements and tell your doctor.", urgency: "routine" }
    }
  },
  "copper": {
    low: {
      why: "Low copper can come from high zinc supplements, gut surgery or, rarely, Wilson disease.",
      help: H("little-effect", ["CLINICAL"]),
      eat: BALANCED,
      goEasy: [GE.suppGeneric],
      doctor: { text: "Ask your doctor to read it with ceruloplasmin.", urgency: "routine" }
    },
    high: {
      why: "High copper is seen in pregnancy, with the pill, with inflammation and with liver disease.",
      help: H("little-effect", ["CLINICAL"]),
      eat: BALANCED,
      goEasy: [GE.suppGeneric],
      doctor: { text: "Ask your doctor to read it with liver tests.", urgency: "routine" }
    }
  },
  "vitamin-b6": {
    low: {
      why: "Low B6 comes with alcohol, some medicines (isoniazid) and poor intake.",
      help: H("a-little", ["CLINICAL"]),
      eat: VITB,
      goEasy: [GE.alcohol],
      doctor: { text: "Ask your doctor about a supplement.", urgency: "routine" }
    },
    high: {
      why: "High B6 comes from supplements and can damage nerves.",
      help: H("little-effect", ["CLINICAL"]),
      eat: BALANCED,
      goEasy: [GE.suppGeneric],
      doctor: { text: "Stop B6 supplements and tell your doctor, especially with tingling.", urgency: "routine" }
    }
  },
  "vitamin-b1": {
    low: {
      why: "Low thiamine is common with heavy alcohol use and diets based on polished rice.",
      help: H("a-little", ["CLINICAL"]),
      eat: VITB,
      goEasy: [GE.alcohol],
      doctor: { text: "Low thiamine with confusion or unsteady walking is urgent.", urgency: "routine" }
    },
    high: {
      why: "A high thiamine usually reflects supplements and is not harmful.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: BALANCED,
      goEasy: BALANCED_GOEASY
    }
  },
  "vitamin-a": {
    low: {
      why: "Low vitamin A comes from low intake of colored vegetables, fruit and dairy, or from poor fat absorption.",
      help: H("a-little", ["CLINICAL"]),
      eat: VITA,
      doctor: { text: "Ask your doctor about a supplement for a child or with night blindness.", urgency: "routine" }
    },
    high: {
      why: "High vitamin A usually comes from supplements or eating liver often; it can harm the liver and, in pregnancy, the baby.",
      help: H("little-effect", ["CLINICAL"]),
      eat: BALANCED,
      goEasy: [GE.suppGeneric],
      doctor: { text: "Stop vitamin A supplements; in pregnancy tell your doctor now.", urgency: "routine" }
    }
  },
  "vitamin-e": {
    low: {
      why: "Low vitamin E is rare and usually means poor fat absorption.",
      help: H("little-effect", ["CLINICAL"]),
      eat: [...pick(LIPID, 3, 4, 0, 2)],
      doctor: { text: "Ask your doctor to look for a fat-absorption problem.", urgency: "routine" }
    },
    high: {
      why: "High vitamin E comes from supplements and can raise bleeding risk.",
      help: H("little-effect", ["CLINICAL"]),
      eat: BALANCED,
      goEasy: [GE.suppGeneric],
      doctor: { text: "Stop vitamin E supplements, especially on blood thinners.", urgency: "routine" }
    }
  },
  "transferrin-saturation": {
    low: {
      why: "Low transferrin saturation means little iron is available for making blood.",
      help: H("a-little", ["MLP_IRON"]),
      eat: IRON,
      goEasy: IRON_GOEASY,
      doctor: { text: "Ask your doctor to read it with ferritin.", urgency: "routine" },
      note: "Food helps keep iron up; once anemia is established, food alone is usually not enough."
    },
    high: {
      why: "High transferrin saturation can mean iron overload (hemochromatosis) or recent iron tablets.",
      help: H("little-effect", ["MLP_HEMOCHROM"]),
      eat: IRON_OVER,
      goEasy: IRON_OVER_GOEASY,
      doctor: { text: "A repeated high value needs a doctor to check for hemochromatosis.", urgency: "routine" }
    }
  },
  "estimated-average-glucose": {
    high: {
      why: "eAG is the HbA1c shown as a sugar value; a high value means high average sugar.",
      help: H("a-lot", ["ADA_SOC"]),
      eat: SUGAR,
      goEasy: SUGAR_GOEASY,
      doctor: { text: "Read it with HbA1c; see your doctor for a plan.", urgency: "routine" },
      noteSources: ["ADA_SOC"],
      sharedNote: SUGAR_SHARED_NOTE,
      variants: {
        pregnancy: {
          sharedNote: PREG_SUGAR_SHARED_NOTE,
          doctor: { text: "In pregnancy, a high HbA1c needs your obstetrician or diabetes team soon.", urgency: "soon" },
          askDoctor: ["Do I have gestational diabetes?", "Do I need a glucose tolerance test?"]
        },
        child: { sharedNote: CHILD_SUGAR_SHARED_NOTE }
      }
    },
    low: {
      why: "A low eAG is usually not a concern; anemia, blood loss or frequent low sugars can lower it.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: BALANCED,
      goEasy: BALANCED_GOEASY,
      askDoctor: ["Does this result need a repeat test, or is it fine as it is?"],
      note: "No diet change is needed for this result; these are everyday foods for the same body system."
    }
  },
  "non-hdl-cholesterol": {
    high: {
      why: "A high value means more of the cholesterol that clogs arteries.",
      help: H("a-lot", ["AHA2021","NHLBI_DASH"]),
      eat: LIPID,
      goEasy: LIPID_GOEASY,
      doctor: { text: "Ask your doctor about your overall heart risk.", urgency: "routine" },
      note: "Diet lowers LDL; whether you also need a statin depends on your overall heart risk, which your doctor works out. If you take simvastatin or atorvastatin, ask before eating grapefruit, Seville orange or pomelo (FDA).",
      noteSources: ["AHA2021", "FDA_GRAPEFRUIT"],
      variants: {
        child: {
          note: "Diet lowers cholesterol; for a child, the pediatrician decides whether any other test or treatment is needed.",
          askDoctor: ["Does my child need a repeat test?"],
          doctor: { text: "Ask the pediatrician whether the family needs a cholesterol check.", urgency: "routine" }
        }
      }
    },
    low: {
      why: "A low value is good for heart risk and is not a concern.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: LIPID,
      goEasy: LIPID_GOEASY,
      askDoctor: ["Does this result need a repeat test, or is it fine as it is?"],
      note: "No diet change is needed for this result; these are everyday foods for the same body system."
    }
  },
  "chol-hdl-ratio": {
    high: {
      why: "A high value means more of the cholesterol that clogs arteries.",
      help: H("a-lot", ["AHA2021","NHLBI_DASH"]),
      eat: LIPID,
      goEasy: LIPID_GOEASY,
      doctor: { text: "Ask your doctor about your overall heart risk.", urgency: "routine" },
      note: "Diet lowers LDL; whether you also need a statin depends on your overall heart risk, which your doctor works out. If you take simvastatin or atorvastatin, ask before eating grapefruit, Seville orange or pomelo (FDA).",
      noteSources: ["AHA2021", "FDA_GRAPEFRUIT"],
      variants: {
        child: {
          note: "Diet lowers cholesterol; for a child, the pediatrician decides whether any other test or treatment is needed.",
          askDoctor: ["Does my child need a repeat test?"],
          doctor: { text: "Ask the pediatrician whether the family needs a cholesterol check.", urgency: "routine" }
        }
      }
    },
    low: {
      why: "A low value is good for heart risk and is not a concern.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: LIPID,
      goEasy: LIPID_GOEASY,
      askDoctor: ["Does this result need a repeat test, or is it fine as it is?"],
      note: "No diet change is needed for this result; these are everyday foods for the same body system."
    }
  },
  "ldl-hdl-ratio": {
    high: {
      why: "A high value means more of the cholesterol that clogs arteries.",
      help: H("a-lot", ["AHA2021","NHLBI_DASH"]),
      eat: LIPID,
      goEasy: LIPID_GOEASY,
      doctor: { text: "Ask your doctor about your overall heart risk.", urgency: "routine" },
      note: "Diet lowers LDL; whether you also need a statin depends on your overall heart risk, which your doctor works out. If you take simvastatin or atorvastatin, ask before eating grapefruit, Seville orange or pomelo (FDA).",
      noteSources: ["AHA2021", "FDA_GRAPEFRUIT"],
      variants: {
        child: {
          note: "Diet lowers cholesterol; for a child, the pediatrician decides whether any other test or treatment is needed.",
          askDoctor: ["Does my child need a repeat test?"],
          doctor: { text: "Ask the pediatrician whether the family needs a cholesterol check.", urgency: "routine" }
        }
      }
    },
    low: {
      why: "A low value is good for heart risk and is not a concern.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: LIPID,
      goEasy: LIPID_GOEASY,
      askDoctor: ["Does this result need a repeat test, or is it fine as it is?"],
      note: "No diet change is needed for this result; these are everyday foods for the same body system."
    }
  },
  "apolipoprotein-b": {
    high: {
      why: "A high value means more of the cholesterol that clogs arteries.",
      help: H("a-lot", ["AHA2021","NHLBI_DASH"]),
      eat: LIPID,
      goEasy: LIPID_GOEASY,
      doctor: { text: "Ask your doctor about your overall heart risk.", urgency: "routine" },
      note: "Diet lowers LDL; whether you also need a statin depends on your overall heart risk, which your doctor works out. If you take simvastatin or atorvastatin, ask before eating grapefruit, Seville orange or pomelo (FDA).",
      noteSources: ["AHA2021", "FDA_GRAPEFRUIT"],
      variants: {
        child: {
          note: "Diet lowers cholesterol; for a child, the pediatrician decides whether any other test or treatment is needed.",
          askDoctor: ["Does my child need a repeat test?"],
          doctor: { text: "Ask the pediatrician whether the family needs a cholesterol check.", urgency: "routine" }
        }
      }
    },
    low: {
      why: "A low value is good for heart risk and is not a concern.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: LIPID,
      goEasy: LIPID_GOEASY,
      askDoctor: ["Does this result need a repeat test, or is it fine as it is?"],
      note: "No diet change is needed for this result; these are everyday foods for the same body system."
    }
  },
  "globulin": {
    high: {
      why: "High globulin rises with long-standing infection, inflammation, liver disease or, rarely, myeloma.",
      help: H("little-effect", ["CLINICAL"]),
      eat: BALANCED,
      goEasy: BALANCED_GOEASY,
      doctor: { text: "Ask your doctor whether a protein electrophoresis is needed.", urgency: "routine" }
    },
    low: {
      why: "Low globulin can mean low antibody levels or protein loss.",
      help: H("little-effect", ["CLINICAL"]),
      eat: PROTEIN,
      goEasy: PROTEIN_GOEASY,
      doctor: { text: "Ask your doctor to read it with albumin.", urgency: "routine" }
    }
  },
  "ag-ratio": {
    low: {
      why: "A low A/G ratio means low albumin or high globulin; see those results.",
      help: H("little-effect", ["CLINICAL"]),
      eat: PROTEIN,
      goEasy: PROTEIN_GOEASY,
      doctor: { text: "Ask your doctor to read it with albumin and globulin.", urgency: "routine" }
    },
    high: {
      why: "A high A/G ratio is usually not a concern; it can come with a low globulin.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: BALANCED,
      goEasy: BALANCED_GOEASY,
      askDoctor: ["Does this result need a repeat test, or is it fine as it is?"],
      note: "No diet change is needed for this result; these are everyday foods for the same body system."
    }
  },
  "bun-creatinine-ratio": {
    high: {
      why: "A high ratio often means dehydration, a high-protein diet or bleeding in the gut.",
      help: H("a-little", ["CLINICAL"]),
      eat: FLUIDS,
      goEasy: [GE.sugaryNotWater],
      doctor: { text: "Black stools with a high ratio need urgent care.", urgency: "routine" }
    },
    low: {
      why: "A low BUN to creatinine ratio is usually not a concern; it can come with a low-protein diet or liver disease.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: PROTEIN,
      goEasy: PROTEIN_GOEASY,
      askDoctor: ["Does this result need a repeat test, or is it fine as it is?"],
      note: "No diet change is needed for this result; these are everyday foods for the same body system."
    }
  },
  "rheumatoid-factor": {
    high: {
      why: "Rheumatoid factor can be positive in rheumatoid arthritis, other autoimmune conditions, infections and some healthy older people.",
      help: H("little-effect", ["CLINICAL"]),
      eat: IMMUNE,
      goEasy: IMMUNE_GOEASY,
      doctor: { text: "Ask your doctor to read it with your joint symptoms (and anti-CCP).", urgency: "routine" },
      note: "No food lowers rheumatoid factor."
    },
    low: {
      why: "A low rheumatoid factor is normal.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: IMMUNE,
      goEasy: IMMUNE_GOEASY,
      askDoctor: ["Does this result need a repeat test, or is it fine as it is?"],
      note: "No diet change is needed for this result; these are everyday foods for the same body system."
    }
  },
  "ck-total": {
    high: {
      why: "High CK comes from hard exercise, a muscle injury, an injection or some statins.",
      help: H("little-effect", ["CLINICAL"]),
      eat: MUSCLE,
      goEasy: [GE.heavyExercise],
      doctor: { text: "With muscle pain or dark urine, see a doctor promptly.", urgency: "routine" }
    },
    low: {
      why: "A low CK is usually not a concern; it can come with low muscle mass.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: MUSCLE,
      goEasy: BALANCED_GOEASY,
      askDoctor: ["Does this result need a repeat test, or is it fine as it is?"],
      note: "No diet change is needed for this result; these are everyday foods for the same body system."
    }
  },
  "ck-mb": {
    high: {
      why: "High CK-MB can mean heart-muscle injury; it is read with troponin.",
      help: H("little-effect", ["CLINICAL"]),
      eat: HEART,
      goEasy: HEART_GOEASY,
      doctor: { text: "With chest pain, go to an emergency department now.", urgency: "routine" }
    },
    low: {
      why: "A low CK-MB is not a concern.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: HEART,
      goEasy: HEART_GOEASY,
      askDoctor: ["Does this result need a repeat test, or is it fine as it is?"],
      note: "No diet change is needed for this result; these are everyday foods for the same body system."
    }
  },
  "ldh": {
    high: {
      why: "LDH is a general marker of cell damage (blood, liver, muscle and others).",
      help: H("little-effect", ["CLINICAL"]),
      eat: BALANCED,
      goEasy: BALANCED_GOEASY,
      doctor: { text: "Your doctor reads it with your other results.", urgency: "routine" }
    },
    low: {
      why: "A low LDH is not a concern.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: BALANCED,
      goEasy: BALANCED_GOEASY,
      askDoctor: ["Does this result need a repeat test, or is it fine as it is?"],
      note: "No diet change is needed for this result; these are everyday foods for the same body system."
    }
  },
  "d-dimer": {
    high: {
      why: "A high D-dimer can mean a clot, but also rises with infection, pregnancy, surgery and age.",
      help: H("little-effect", ["CLINICAL"]),
      eat: HEART,
      goEasy: HEART_GOEASY,
      doctor: { text: "With leg swelling, chest pain or breathlessness, go to an emergency department now.", urgency: "routine" }
    },
    low: {
      why: "A low D-dimer is normal.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: BALANCED,
      goEasy: BALANCED_GOEASY,
      askDoctor: ["Does this result need a repeat test, or is it fine as it is?"],
      note: "No diet change is needed for this result; these are everyday foods for the same body system."
    }
  },
  "cortisol-am": {
    high: {
      why: "High morning cortisol can come from stress, illness, steroid medicines or the pill; rarely a hormone disorder.",
      help: H("little-effect", ["CLINICAL"]),
      eat: BALANCED,
      goEasy: BALANCED_GOEASY,
      doctor: { text: "Ask your doctor whether further tests are needed.", urgency: "routine" }
    },
    low: {
      why: "Low morning cortisol can come from steroid medicines or an adrenal or pituitary problem.",
      help: H("little-effect", ["CLINICAL"]),
      eat: BALANCED,
      goEasy: BALANCED_GOEASY,
      doctor: { text: "With weakness, dizziness or vomiting, see a doctor promptly.", urgency: "routine" }
    }
  },
  "pth": {
    high: {
      why: "High PTH most often follows low vitamin D or calcium, or kidney disease; an overactive parathyroid is another cause.",
      help: H("little-effect", ["MLP_VITD","CLINICAL"]),
      eat: [...pick(CALCIUM, 0, 1, 2, 4), ...pick(VITD, 1, 4)],
      doctor: { text: "Ask your doctor to read it with calcium and vitamin D.", urgency: "routine" },
      note: "Calcium and vitamin D foods help only when those are low."
    },
    low: {
      why: "Low PTH can follow neck surgery or come with high calcium from another cause.",
      help: H("little-effect", ["CLINICAL"]),
      eat: HIGH_CA,
      goEasy: HIGH_CA_GOEASY,
      doctor: { text: "Ask your doctor to read it with calcium.", urgency: "routine" }
    }
  },
  "shbg": {
    high: {
      why: "High SHBG is seen with an overactive thyroid, liver disease, the pill and aging in men.",
      help: H("little-effect", ["CLINICAL"]),
      eat: BALANCED,
      goEasy: BALANCED_GOEASY,
      doctor: { text: "Ask your doctor to read it with testosterone.", urgency: "routine" }
    },
    low: {
      why: "Low SHBG goes with insulin resistance, obesity and PCOS.",
      help: H("a-little", ["PCOS2023"]),
      eat: SUGAR,
      goEasy: SUGAR_GOEASY,
      doctor: { text: "Ask your doctor to read it with testosterone and glucose.", urgency: "routine" },
      note: "Weight loss and activity raise SHBG."
    }
  },
  "psa": {
    high: {
      why: "PSA rises with prostate enlargement, infection, recent ejaculation or cycling, and prostate cancer.",
      help: H("little-effect", ["CLINICAL"]),
      eat: BALANCED,
      goEasy: BALANCED_GOEASY,
      doctor: { text: "Ask your doctor whether to repeat it or see a urologist.", urgency: "routine" },
      note: "No food reliably lowers PSA."
    },
    low: {
      why: "A low PSA is not a concern.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: BALANCED,
      goEasy: BALANCED_GOEASY,
      askDoctor: ["Does this result need a repeat test, or is it fine as it is?"],
      note: "No diet change is needed for this result; these are everyday foods for the same body system."
    }
  },
  "cea": {
    high: {
      why: "Tumor markers can rise with cancer but also with many harmless conditions (smoking, liver or gut inflammation, periods, pregnancy).",
      help: H("little-effect", ["CLINICAL"]),
      eat: BALANCED,
      goEasy: BALANCED_GOEASY,
      doctor: { text: "This needs a doctor's review; it is not a diagnosis on its own.", urgency: "routine" },
      note: "No food changes these markers."
    },
    low: {
      why: "A low CEA is not a concern.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: BALANCED,
      goEasy: BALANCED_GOEASY,
      askDoctor: ["Does this result need a repeat test, or is it fine as it is?"],
      note: "No diet change is needed for this result; these are everyday foods for the same body system."
    }
  },
  "afp": {
    high: {
      why: "Tumor markers can rise with cancer but also with many harmless conditions (smoking, liver or gut inflammation, periods, pregnancy).",
      help: H("little-effect", ["CLINICAL"]),
      eat: BALANCED,
      goEasy: BALANCED_GOEASY,
      doctor: { text: "This needs a doctor's review; it is not a diagnosis on its own.", urgency: "routine" },
      note: "No food changes these markers."
    },
    low: {
      why: "A low AFP is usually not a concern on its own.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: BALANCED,
      goEasy: BALANCED_GOEASY,
      askDoctor: ["Does this result need a repeat test, or is it fine as it is?"],
      note: "No diet change is needed for this result; these are everyday foods for the same body system."
    }
  },
  "ca-125": {
    high: {
      why: "Tumor markers can rise with cancer but also with many harmless conditions (smoking, liver or gut inflammation, periods, pregnancy).",
      help: H("little-effect", ["CLINICAL"]),
      eat: BALANCED,
      goEasy: BALANCED_GOEASY,
      doctor: { text: "This needs a doctor's review; it is not a diagnosis on its own.", urgency: "routine" },
      note: "No food changes these markers."
    },
    low: {
      why: "A low CA-125 is not a concern.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: BALANCED,
      goEasy: BALANCED_GOEASY,
      askDoctor: ["Does this result need a repeat test, or is it fine as it is?"],
      note: "No diet change is needed for this result; these are everyday foods for the same body system."
    }
  },
  "ca-19-9": {
    high: {
      why: "Tumor markers can rise with cancer but also with many harmless conditions (smoking, liver or gut inflammation, periods, pregnancy).",
      help: H("little-effect", ["CLINICAL"]),
      eat: BALANCED,
      goEasy: BALANCED_GOEASY,
      doctor: { text: "This needs a doctor's review; it is not a diagnosis on its own.", urgency: "routine" },
      note: "No food changes these markers."
    },
    low: {
      why: "A low CA 19-9 is not a concern.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: BALANCED,
      goEasy: BALANCED_GOEASY,
      askDoctor: ["Does this result need a repeat test, or is it fine as it is?"],
      note: "No diet change is needed for this result; these are everyday foods for the same body system."
    }
  },
  "ca-15-3": {
    high: {
      why: "Tumor markers can rise with cancer but also with many harmless conditions (smoking, liver or gut inflammation, periods, pregnancy).",
      help: H("little-effect", ["CLINICAL"]),
      eat: BALANCED,
      goEasy: BALANCED_GOEASY,
      doctor: { text: "This needs a doctor's review; it is not a diagnosis on its own.", urgency: "routine" },
      note: "No food changes these markers."
    },
    low: {
      why: "A low CA 15-3 is not a concern.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: BALANCED,
      goEasy: BALANCED_GOEASY,
      askDoctor: ["Does this result need a repeat test, or is it fine as it is?"],
      note: "No diet change is needed for this result; these are everyday foods for the same body system."
    }
  },
  "beta-hcg": {
    high: {
      why: "A raised beta-hCG usually means pregnancy.",
      help: H("little-effect", ["MLP_FOLATE","FDA_FISH","ATA_IODINE"], "Diet has little effect on this result; your doctor confirms what it means"),
      eat: REPRO,
      goEasy: REPRO_GOEASY,
      doctor: { text: "See your doctor to confirm the pregnancy and start antenatal care.", urgency: "routine" },
      note: "In pregnancy: ask your doctor about the folic acid dose; eat 2 to 3 servings a week of low-mercury fish only, no liver and no alcohol; use iodized salt; take no herbal preparation without your doctor.",
      variants: {
        male: {
          why: "In a man, a raised beta-hCG can come from the testes and needs tests.",
          help: H("little-effect", ["CLINICAL"]),
          eat: MALE,
          goEasy: MALE_GOEASY,
          doctor: { text: "See your doctor soon about this result.", urgency: "soon" },
          note: "",
          noteSources: []
        },
        female: { eat: FEMALE, goEasy: FEMALE_GOEASY },
        pregnancy: { help: H("not-a-concern", ["MLP_FOLATE","CLINICAL"], "Diet has little effect on this result; it is normal in pregnancy"), doctor: null }
      }
    },
    low: {
      why: "A low beta-hCG is normal when you are not pregnant; in pregnancy your doctor reads it against the weeks of pregnancy.",
      help: H("little-effect", ["CLINICAL"]),
      eat: REPRO,
      goEasy: REPRO_GOEASY,
      doctor: { text: "Ask your doctor what this result means for you.", urgency: "routine" },
      variants: {
        male: { why: "A low beta-hCG is normal in a man.", help: H("not-a-concern", ["CLINICAL"]), eat: MALE, goEasy: MALE_GOEASY, doctor: null },
        female: { eat: FEMALE, goEasy: FEMALE_GOEASY },
        pregnancy: {
          help: H("little-effect", ["CLINICAL"]),
          doctor: { text: "Ask your obstetrician what this result means for your pregnancy.", urgency: "soon" }
        }
      }
    }
  },
  "amylase": {
    high: {
      why: "High amylase can mean pancreatitis, a salivary gland problem or a kidney cause.",
      help: H("little-effect", ["CLINICAL"]),
      eat: PANCREAS_LIGHT,
      goEasy: PANCREAS_GOEASY,
      doctor: { text: "With severe belly pain or vomiting, go to a doctor the same day.", urgency: "routine" }
    },
    low: {
      why: "A low amylase is usually not a concern on its own.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: BALANCED,
      goEasy: BALANCED_GOEASY,
      askDoctor: ["Does this result need a repeat test, or is it fine as it is?"],
      note: "No diet change is needed for this result; these are everyday foods for the same body system."
    }
  },
  "lipase": {
    high: {
      why: "High lipase points to an inflamed pancreas.",
      help: H("little-effect", ["CLINICAL"]),
      eat: PANCREAS_LIGHT,
      goEasy: PANCREAS_GOEASY,
      doctor: { text: "With severe belly pain or vomiting, go to a doctor the same day.", urgency: "routine" }
    },
    low: {
      why: "A low lipase is usually not a concern on its own.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: BALANCED,
      goEasy: BALANCED_GOEASY,
      askDoctor: ["Does this result need a repeat test, or is it fine as it is?"],
      note: "No diet change is needed for this result; these are everyday foods for the same body system."
    }
  },
  "blood-ph": {
    low: {
      why: "Acidic blood (low pH) has a lung or metabolic cause.",
      help: H("little-effect", ["CLINICAL"]),
      eat: LUNG,
      goEasy: LUNG_GOEASY,
      doctor: { text: "Blood-gas results are read by a doctor, usually in hospital.", urgency: "routine" },
      note: "Food does not change blood gases."
    },
    high: {
      why: "Alkaline blood (high pH) has a lung or metabolic cause.",
      help: H("little-effect", ["CLINICAL"]),
      eat: LUNG,
      goEasy: LUNG_GOEASY,
      doctor: { text: "Blood-gas results are read by a doctor, usually in hospital.", urgency: "routine" },
      note: "Food does not change blood gases."
    }
  },
  "po2": {
    low: {
      why: "Low blood oxygen means the lungs are not getting enough oxygen into the blood.",
      help: H("little-effect", ["CLINICAL"]),
      eat: LUNG,
      goEasy: LUNG_GOEASY,
      doctor: { text: "Blood-gas results are read by a doctor, usually in hospital.", urgency: "routine" },
      note: "Food does not change blood gases."
    },
    high: {
      why: "A high pO2 usually comes from breathing extra oxygen.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: LUNG,
      goEasy: LUNG_GOEASY,
      askDoctor: ["Does this result need a repeat test, or is it fine as it is?"],
      note: "No diet change is needed for this result; these are everyday foods for the same body system."
    }
  },
  "urine-acr": {
    high: {
      why: "Albumin in the urine is an early sign of kidney stress, often from diabetes or high blood pressure.",
      help: H("a-little", ["KDIGO2024"]),
      eat: KIDNEY,
      goEasy: KIDNEY_GOEASY,
      doctor: { text: "Ask your doctor to repeat it and to check your blood pressure, blood sugar and eGFR.", urgency: "routine" },
      note: "Less salt helps; blood pressure and sugar control matter most.",
      sharedNote: KIDNEY_SHARED_NOTE,
      noteSources: ["KDIGO2024"],
      variants: { child: { sharedNote: CHILD_KIDNEY_SHARED_NOTE } }
    },
    low: {
      why: "A low or negative value is normal for this urine test.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: URINE,
      goEasy: URINE_GOEASY,
      askDoctor: ["Does this result need a repeat test, or is it fine as it is?"],
      note: "No diet change is needed for this result; these are everyday foods for the same body system."
    }
  },
  "homa-ir": {
    high: {
      why: "HOMA-IR is a calculated sign of insulin resistance, read like a high fasting insulin.",
      help: H("a-lot", ["ADA_SOC"]),
      eat: SUGAR,
      goEasy: SUGAR_GOEASY,
      askDoctor: ["Am I at risk of diabetes?"],
      sharedNote: SUGAR_SHARED_NOTE,
      noteSources: ["ADA_SOC"],
      variants: { pregnancy: { sharedNote: PREG_SUGAR_SHARED_NOTE }, child: { sharedNote: CHILD_SUGAR_SHARED_NOTE } }
    },
    low: {
      why: "A low HOMA-IR means the body responds well to insulin; it is not a concern.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: BALANCED,
      goEasy: BALANCED_GOEASY,
      askDoctor: ["Does this result need a repeat test, or is it fine as it is?"],
      note: "No diet change is needed for this result; these are everyday foods for the same body system."
    }
  },
  "mchc": {
    low: {
      why: "A low MCHC means pale red cells, usually with iron deficiency.",
      help: H("a-little", ["MLP_IRON","CLINICAL"]),
      eat: IRON,
      goEasy: IRON_GOEASY,
      doctor: { text: "Ask your doctor for a ferritin test before taking iron tablets.", urgency: "routine" },
      askDoctor: ["Is this iron deficiency?"],
      note: "Small, pale red cells come from iron deficiency or thalassemia trait. Iron foods help only the first; a ferritin test comes first."
    },
    high: {
      why: "A high MCHC is often a sample effect; rarely it comes from spherocytosis or red-cell breakdown.",
      help: H("little-effect", ["CLINICAL"]),
      eat: BALANCED,
      goEasy: BALANCED_GOEASY,
      doctor: { text: "The lab or your doctor may repeat it.", urgency: "routine" }
    }
  },
  "urine-protein": {
    high: {
      why: "Protein in the urine needs a urine albumin test and a kidney check; food does not clear it.",
      help: H("little-effect", ["KDIGO2024"]),
      eat: KIDNEY,
      goEasy: KIDNEY_GOEASY,
      doctor: { text: "Ask your doctor for a urine albumin test and a kidney check.", urgency: "routine" },
      sharedNote: KIDNEY_SHARED_NOTE,
      noteSources: ["KDIGO2024"],
      variants: { child: { sharedNote: CHILD_KIDNEY_SHARED_NOTE } }
    },
    low: {
      why: "A low or negative value is normal for this urine test.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: URINE,
      goEasy: URINE_GOEASY,
      askDoctor: ["Does this result need a repeat test, or is it fine as it is?"],
      note: "No diet change is needed for this result; these are everyday foods for the same body system."
    }
  },
  "urine-glucose": {
    high: {
      why: "Sugar spills into the urine when blood sugar is high; it is read with fasting glucose and HbA1c.",
      help: H("a-little", ["ADA_SOC"]),
      eat: SUGAR,
      goEasy: SUGAR_GOEASY,
      doctor: { text: "Ask your doctor to check your fasting glucose and HbA1c.", urgency: "routine" },
      sharedNote: SUGAR_SHARED_NOTE,
      noteSources: ["ADA_SOC"],
      variants: { pregnancy: { sharedNote: PREG_SUGAR_SHARED_NOTE }, child: { sharedNote: CHILD_SUGAR_SHARED_NOTE } }
    },
    low: {
      why: "A low or negative value is normal for this urine test.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: URINE,
      goEasy: URINE_GOEASY,
      askDoctor: ["Does this result need a repeat test, or is it fine as it is?"],
      note: "No diet change is needed for this result; these are everyday foods for the same body system."
    }
  },
  "urine-nitrite": {
    high: {
      why: "A positive nitrite points to a urine infection.",
      help: H("little-effect", ["CLINICAL"]),
      eat: URINE,
      goEasy: URINE_GOEASY,
      doctor: { text: "Ask your doctor whether you need a urine culture; with fever, back pain or burning, see a doctor the same day.", urgency: "routine" },
      note: "Water helps flush the bladder; it does not treat an infection."
    },
    low: {
      why: "A low or negative value is normal for this urine test.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: URINE,
      goEasy: URINE_GOEASY,
      askDoctor: ["Does this result need a repeat test, or is it fine as it is?"],
      note: "No diet change is needed for this result; these are everyday foods for the same body system."
    }
  },
  "urine-leukocyte-esterase": {
    high: {
      why: "Leukocyte esterase shows white cells in the urine, often from an infection.",
      help: H("little-effect", ["CLINICAL"]),
      eat: URINE,
      goEasy: URINE_GOEASY,
      doctor: { text: "Ask your doctor whether you need a urine culture; with fever, back pain or burning, see a doctor the same day.", urgency: "routine" },
      note: "Water helps flush the bladder; it does not treat an infection."
    },
    low: {
      why: "A low or negative value is normal for this urine test.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: URINE,
      goEasy: URINE_GOEASY,
      askDoctor: ["Does this result need a repeat test, or is it fine as it is?"],
      note: "No diet change is needed for this result; these are everyday foods for the same body system."
    }
  },
  "ammonia": {
    high: {
      why: "A high ammonia in liver disease can affect the brain.",
      help: H("little-effect", ["CLINICAL"]),
      eat: LIVER_LIGHT,
      goEasy: LIVER_LIGHT_GOEASY,
      doctor: { text: "High ammonia needs a doctor the same day.", urgency: "urgent" },
      note: "Do not cut protein on your own; your doctor or dietitian sets it."
    },
    low: {
      why: "A low ammonia is not a concern.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: LIVER_LIGHT,
      goEasy: LIVER_LIGHT_GOEASY,
      askDoctor: ["Does this result need a repeat test, or is it fine as it is?"],
      note: "No diet change is needed for this result; these are everyday foods for the same body system."
    }
  },
  "myoglobin": {
    high: {
      why: "Myoglobin is released by injured muscle, including heart muscle.",
      help: H("little-effect", ["CLINICAL"]),
      eat: [...MUSCLE, ...pick(FLUIDS, 0)],
      goEasy: [GE.heavyExercise],
      doctor: { text: "This needs a doctor's review; drink fluids as your doctor advises.", urgency: "soon" }
    },
    low: {
      why: "A low myoglobin is not a concern.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: MUSCLE,
      goEasy: BALANCED_GOEASY,
      askDoctor: ["Does this result need a repeat test, or is it fine as it is?"],
      note: "No diet change is needed for this result; these are everyday foods for the same body system."
    }
  },
  "free-psa-ratio": {
    low: {
      why: "A low free to total PSA ratio raises the question of a prostate check.",
      help: H("little-effect", ["CLINICAL"]),
      eat: BALANCED,
      goEasy: BALANCED_GOEASY,
      doctor: { text: "Ask your doctor whether you need a prostate check by a urologist.", urgency: "routine" },
      note: "No food reliably changes the PSA ratio."
    },
    high: {
      why: "A high free to total PSA ratio is reassuring.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: BALANCED,
      goEasy: BALANCED_GOEASY,
      askDoctor: ["Does this result need a repeat test, or is it fine as it is?"],
      note: "No diet change is needed for this result; these are everyday foods for the same body system."
    }
  },
  "vldl": {
    high: {
      why: "VLDL carries triglycerides; it rises with sugar and refined carbohydrates, alcohol, extra weight and uncontrolled diabetes.",
      help: H("a-lot", ["AHA2021","ADA_SOC"]),
      eat: TG,
      goEasy: TG_GOEASY,
      doctor: { text: "Ask your doctor to read it with your triglycerides and LDL.", urgency: "routine" },
      note: "Cutting sugar, sweet drinks, refined grains and alcohol lowers triglycerides within weeks."
    },
    low: {
      why: "A low VLDL is usually not a concern.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: BALANCED,
      goEasy: BALANCED_GOEASY,
      askDoctor: ["Does this result need a repeat test, or is it fine as it is?"],
      note: "No diet change is needed for this result; these are everyday foods for the same body system."
    }
  },
  "mpv": {
    high: {
      why: "MPV is the average platelet size; it is read with the platelet count and on its own is usually not a concern.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: BALANCED,
      goEasy: BALANCED_GOEASY,
      askDoctor: ["Does this result need a repeat test, or is it fine as it is?"],
      note: "No diet change is needed for this result; these are everyday foods for the same body system."
    },
    low: {
      why: "MPV is the average platelet size; it is read with the platelet count and on its own is usually not a concern.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: BALANCED,
      goEasy: BALANCED_GOEASY,
      askDoctor: ["Does this result need a repeat test, or is it fine as it is?"],
      note: "No diet change is needed for this result; these are everyday foods for the same body system."
    }
  },
  "pdw": {
    high: {
      why: "PDW shows how much platelet sizes vary; it is read with the platelet count and on its own is usually not a concern.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: BALANCED,
      goEasy: BALANCED_GOEASY,
      askDoctor: ["Does this result need a repeat test, or is it fine as it is?"],
      note: "No diet change is needed for this result; these are everyday foods for the same body system."
    },
    low: {
      why: "PDW shows how much platelet sizes vary; it is read with the platelet count and on its own is usually not a concern.",
      help: H("not-a-concern", ["CLINICAL"]),
      eat: BALANCED,
      goEasy: BALANCED_GOEASY,
      askDoctor: ["Does this result need a repeat test, or is it fine as it is?"],
      note: "No diet change is needed for this result; these are everyday foods for the same body system."
    }
  },
  "pt": {
    high: {
      why: "A long prothrombin time (PT) means blood takes longer to clot. On warfarin it is read as the INR; without warfarin it can mean liver disease or low vitamin K.",
      help: H("little-effect", ["MLP_WARFARIN"]),
      eat: INR,
      goEasy: INR_GOEASY,
      doctor: { text: "If you take warfarin, ask your doctor about your INR and dose today; any bleeding needs urgent care.", urgency: "routine" },
      note: "Do not change your greens to correct the PT yourself; keep them steady and let your doctor adjust the dose (MedlinePlus).",
      noteSources: ["MLP_WARFARIN"]
    },
    low: {
      why: "A short prothrombin time (PT) is usually not a concern on its own; on warfarin, your doctor reads the INR.",
      help: H("little-effect", ["MLP_WARFARIN"]),
      eat: INR,
      goEasy: INR_GOEASY,
      doctor: { text: "If you take warfarin, ask your doctor to read your INR.", urgency: "routine" },
      note: "Do not change your greens to correct the PT yourself; keep them steady and let your doctor adjust the dose (MedlinePlus).",
      noteSources: ["MLP_WARFARIN"]
    }
  },
  "pco2": {
    high: {
      why: "A high pCO2 means the lungs are not clearing carbon dioxide well; it is read with the blood pH.",
      help: H("little-effect", ["CLINICAL"]),
      eat: LUNG,
      goEasy: LUNG_GOEASY,
      doctor: { text: "Blood-gas results are read by a doctor, usually in hospital.", urgency: "routine" },
      note: "Food does not change blood gases."
    },
    low: {
      why: "A low pCO2 usually means fast breathing; it is read with the blood pH.",
      help: H("little-effect", ["CLINICAL"]),
      eat: LUNG,
      goEasy: LUNG_GOEASY,
      doctor: { text: "Blood-gas results are read by a doctor, usually in hospital.", urgency: "routine" },
      note: "Food does not change blood gases."
    }
  }
};

/** Reference-range keys that are the same test as another entry (src/report/referenceRanges.ts). */
const FIX_ALIASES: Record<string, string> = { "hs-crp": "crp", "nt-probnp": "bnp", "troponin-t": "troponin" };

/** The organ of each key outside the panels: a proposal for the analyzer; the top-up reads it. */
const FUTURE_ORGAN: Record<string, string> = {
  "urine-ph": "kidney",
  "urine-specific-gravity": "kidney",
  "urine-pus-cells": "kidney",
  "urine-rbc": "kidney",
  "urine-bacteria": "kidney",
  "urine-epithelial": "kidney",
  "urine-acr": "kidney",
  "urine-protein": "kidney",
  "urine-glucose": "kidney",
  "urine-nitrite": "kidney",
  "urine-leukocyte-esterase": "kidney",
  "bun-creatinine-ratio": "kidney",
  magnesium: "kidney",
  pth: "bone",
  zinc: "immune",
  copper: "immune",
  "vitamin-b6": "brain",
  "vitamin-b1": "brain",
  "vitamin-a": "brain",
  "vitamin-e": "brain",
  "transferrin-saturation": "immune",
  "estimated-average-glucose": "pancreas",
  "homa-ir": "pancreas",
  amylase: "pancreas",
  lipase: "pancreas",
  "non-hdl-cholesterol": "heart",
  "chol-hdl-ratio": "heart",
  "ldl-hdl-ratio": "heart",
  "apolipoprotein-b": "heart",
  vldl: "heart",
  "ck-mb": "heart",
  "d-dimer": "blood",
  "ck-total": "heart",
  myoglobin: "heart",
  "nt-probnp": "heart",
  "troponin-t": "heart",
  globulin: "liver",
  "ag-ratio": "liver",
  ammonia: "liver",
  ldh: "liver",
  mchc: "blood",
  mpv: "blood",
  pdw: "blood",
  pt: "blood",
  "rheumatoid-factor": "immune",
  "hs-crp": "immune",
  cea: "liver",
  afp: "liver",
  "ca-125": "reproductive",
  "ca-19-9": "pancreas",
  "ca-15-3": "reproductive",
  "cortisol-am": "brain",
  shbg: "reproductive",
  psa: "reproductive",
  "free-psa-ratio": "reproductive",
  "beta-hcg": "reproductive",
  "blood-ph": "lungs",
  po2: "lungs",
  pco2: "lungs"
};
// END GENERATED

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
  "semen-volume": "reproductive", "sperm-concentration": "reproductive", "total-sperm-count": "reproductive", "total-motility": "reproductive", "progressive-motility": "reproductive", "non-progressive-motility": "reproductive", "non-motile": "reproductive", "sperm-morphology": "reproductive", "semen-round-cells": "reproductive", "semen-ph": "reproductive", "amh": "reproductive", "fsh": "reproductive", "lh": "reproductive", "estradiol": "reproductive", "progesterone": "reproductive", "prolactin": "reproductive", "testosterone": "reproductive", "dheas": "reproductive", "sperm-vitality": "reproductive",
  ...FUTURE_ORGAN
};

/* ── results in range (status normal): diet has little effect on them ── */
const IN_RANGE_HELP = H("not-a-concern", ["CLINICAL"], "Diet has little effect on this result; it is in range");
const MAINTAIN: Record<string, ElementFix> = {
  hemoglobin: { why: "It is in range: keep iron-rich foods in a balanced diet.", help: IN_RANGE_HELP, eat: pick(BUNDLES.IRON, 0, 1, 2, 5) },
  ldl: { why: "It is in range: keep fiber up and saturated fat low.", help: IN_RANGE_HELP, eat: pick(BUNDLES.LIPID, 0, 1, 3) },
  hba1c: { why: "Blood sugar is in range: keep whole grains, vegetables and regular activity.", help: IN_RANGE_HELP, eat: pick(BUNDLES.SUGAR, 0, 1, 2) },
  "vitamin-d": { why: "It is in range: keep some sun and vitamin D foods.", help: IN_RANGE_HELP, eat: BUNDLES.VITD },
  calcium: { why: "It is in range: keep calcium foods coming.", help: IN_RANGE_HELP, eat: pick(BUNDLES.CALCIUM, 0, 1, 2) }
};

/** The in-range answer for a key without its own: the semen plan for a semen result, else the body system's everyday foods. */
function maintainFor(elementKey: string): ElementFix {
  const own = ELEMENT_FIX[elementKey]?.maintain ?? MAINTAIN[elementKey];
  if (own) return own;
  if (SEMEN_KEY.test(elementKey)) {
    return { why: "It is within the reference limit. Keep the same diet and habits going.", help: IN_RANGE_HELP, eat: BUNDLES.MALE, goEasy: BUNDLES.MALE_GOEASY };
  }
  const organ = ELEMENT_ORGAN[elementKey];
  const support = organ && organ !== "reproductive" ? organSupportFor(organ, null) : organSupportFor(undefined, null);
  return { why: "This result is in range.", help: IN_RANGE_HELP, eat: support.eat, goEasy: support.goEasy };
}

/* ── ELEMENT_FIX: every key and direction with an entry ── */
function buildElementFix(): Record<string, ElementFixSet> {
  const out: Record<string, ElementFixSet> = { ...FUTURE_FIX, ...PANEL_FIX };
  for (const [alias, key] of Object.entries(FIX_ALIASES)) if (!out[alias] && out[key]) out[alias] = out[key];
  return out;
}

export const ELEMENT_FIX: Record<string, ElementFixSet> = buildElementFix();

/* ── resolution (DESIGN section 3) ────────────────────────────────────────── */
const INFORMATIONAL_WHY =
  "This test is reported for information only: it has no reference range, so it cannot be labeled low or high. Review it with your doctor alongside the other results.";

/**
 * Step 1: the entry for a result. `abnormal` takes high, then low; `normal` takes the in-range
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
  return { fix: maintainFor(elementKey), direction: "maintain" };
}

/**
 * A key with no entry (a future key), or a direction of a known test that has none: the body
 * system's everyday foods, help "little effect", worded honestly as not yet in the food guide.
 */
function unknownKeyEntry(organSlug: string | undefined, ctx: NutritionContext, knownTest: boolean, direction: "low" | "high"): ElementFix {
  const support = organSupportFor(organSlug, ctx.sex);
  const system = (organSlug && ORGAN_SYSTEM_NAME[organSlug]) || "body";
  if (knownTest) {
    return {
      why: `This app's food guide has no advice written for a ${direction} value of this test; these are everyday foods for your ${system}.`,
      help: H("little-effect", ["CLINICAL"], "Diet has little effect on this result; ask your doctor what it means for you"),
      eat: support.eat,
      goEasy: support.goEasy
    };
  }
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
  const direction = picked?.direction ?? (status === "low" ? "low" : "high");
  const fix = picked?.fix ?? unknownKeyEntry(organSlug, ctx, Boolean(ELEMENT_FIX[elementKey]), direction === "low" ? "low" : "high");
  return applyContext(fix, { key: elementKey, direction, organSlug }, ctx, { vegOnly: opts.vegOnly });
}

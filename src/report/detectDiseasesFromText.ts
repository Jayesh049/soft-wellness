import { listDiseases } from "../diseases/registry.js";
import { getTbWeightedKeywords } from "./tbLexicon.js";

export type ReportRiskLevel = "low" | "medium" | "high";

export type DiseaseHit = {
  slug: string;
  name: string;
  score: number; // 0..1
  riskLevel: ReportRiskLevel;
  evidence: string[];
  evidenceSnippets: string[];
  /** "risk": a guideline risk state (ADA prediabetes), shown as a risk range, never as the diagnosis. */
  tier?: "risk";
  /** "lab-defined": a report condition outside the disease registry, so it has no disease page and no care plan. */
  kind?: "lab-defined";
};

/** `notAfter`: a word that, right before the term, makes it another condition. */
type WeightedTerm = { term: string; weight: number; notAfter?: string };

/** Keyword weights — specific terms score higher; vague terms score lower. */
const WEIGHTED_KEYWORDS: Record<string, WeightedTerm[]> = {
  "brain-tumor": [
    { term: "intracranial mass", weight: 0.4 },
    { term: "glioma", weight: 0.5 },
    { term: "meningioma", weight: 0.5 },
    { term: "brain tumor", weight: 0.5 },
    { term: "pituitary tumor", weight: 0.4 },
    { term: "pituitary adenoma", weight: 0.4 }
  ],
  pneumonia: [
    { term: "pneumonia", weight: 0.5 },
    { term: "lobar consolidation", weight: 0.4 },
    { term: "pulmonary infiltrate", weight: 0.35 },
    { term: "consolidation", weight: 0.25 },
    { term: "infiltrate", weight: 0.2 },
    { term: "opacity", weight: 0.15 }
  ],
  // tuberculosis: loaded from TB.pdf-trained lexicon (see npm run train:tb)
  "covid-19": [
    { term: "covid-19", weight: 0.5 },
    { term: "sars-cov-2", weight: 0.5 },
    { term: "covid", weight: 0.35 },
    { term: "ground glass opacity", weight: 0.35 },
    { term: "ground glass", weight: 0.25 },
    { term: "ggo", weight: 0.2 }
  ],
  "skin-cancer": [
    { term: "melanoma", weight: 0.5 },
    { term: "skin cancer", weight: 0.5 },
    { term: "basal cell carcinoma", weight: 0.45 },
    { term: "squamous cell carcinoma", weight: 0.45 },
    { term: "basal cell", weight: 0.3 }
  ],
  "diabetic-retinopathy": [
    { term: "diabetic retinopathy", weight: 0.5 },
    { term: "proliferative retinopathy", weight: 0.45 },
    { term: "npdr", weight: 0.35 },
    { term: "pdr", weight: 0.35 }
  ],
  glaucoma: [
    { term: "glaucoma", weight: 0.5 },
    { term: "intraocular pressure", weight: 0.35 },
    { term: "cup-to-disc", weight: 0.35 },
    { term: "iop", weight: 0.2 }
  ],
  cataract: [
    { term: "cataract", weight: 0.5 },
    { term: "lens opacity", weight: 0.4 },
    { term: "phacoemulsification", weight: 0.35 }
  ],
  "breast-cancer": [
    { term: "breast cancer", weight: 0.5 },
    { term: "breast carcinoma", weight: 0.5 },
    { term: "birads", weight: 0.4 },
    { term: "malignancy", weight: 0.3 }
  ],
  "lung-cancer": [
    { term: "lung cancer", weight: 0.5 },
    { term: "pulmonary nodule", weight: 0.4 },
    { term: "nsclc", weight: 0.45 },
    { term: "small cell lung", weight: 0.45 },
    { term: "nodule", weight: 0.15 }
  ],
  "bone-fracture": [
    { term: "fracture", weight: 0.45 },
    { term: "displaced fracture", weight: 0.4 },
    { term: "non-displaced", weight: 0.25 }
  ],
  alzheimers: [
    { term: "alzheimer", weight: 0.5 },
    { term: "dementia", weight: 0.35 },
    { term: "memory clinic", weight: 0.3 },
    { term: "mci", weight: 0.25 }
  ],
  diabetes: [
    { term: "diabetes mellitus", weight: 0.5 },
    { term: "type 2 diabetes", weight: 0.5 },
    { term: "type 1 diabetes", weight: 0.5 },
    { term: "hyperglycemia", weight: 0.3 },
    { term: "diabetes", weight: 0.35 },
    { term: "diabetic", weight: 0.3 }
  ],
  "heart-disease": [
    { term: "coronary artery disease", weight: 0.5 },
    { term: "myocardial infarction", weight: 0.5 },
    { term: "angina pectoris", weight: 0.4 },
    { term: "ascvd", weight: 0.3 },
    { term: "ischemia", weight: 0.3 },
    { term: "coronary", weight: 0.25 },
    { term: "cad", weight: 0.25 }
  ],
  "kidney-disease": [
    { term: "chronic kidney disease", weight: 0.5 },
    { term: "ckd stage", weight: 0.45 },
    { term: "proteinuria", weight: 0.35 },
    { term: "creatinine elevated", weight: 0.3 },
    { term: "chronic kidney", weight: 0.4 },
    { term: "uacr", weight: 0.25 },
    // Standard names for kidney failure (KDIGO G5) and its treatment.
    { term: "end-stage renal disease", weight: 0.5 },
    { term: "end stage renal disease", weight: 0.5 },
    { term: "end-stage kidney disease", weight: 0.5 },
    { term: "end stage kidney disease", weight: 0.5 },
    { term: "esrd", weight: 0.45 },
    { term: "eskd", weight: 0.45 },
    // "Acute kidney/renal failure" is acute kidney injury, a separate condition
    // from chronic kidney disease (KDIGO 2012 AKI and CKD guidelines).
    { term: "kidney failure", weight: 0.45, notAfter: "acute" },
    { term: "renal failure", weight: 0.45, notAfter: "acute" },
    { term: "hemodialysis", weight: 0.35 },
    { term: "haemodialysis", weight: 0.35 },
    { term: "uremia", weight: 0.35 },
    { term: "uraemia", weight: 0.35 }
  ],
  "liver-disease": [
    { term: "liver cirrhosis", weight: 0.5 },
    { term: "hepatitis", weight: 0.45 },
    { term: "fatty liver", weight: 0.4 },
    { term: "portal hypertension", weight: 0.45 },
    { term: "cirrhosis", weight: 0.45 },
    { term: "elevated alt", weight: 0.3 },
    { term: "elevated ast", weight: 0.3 },
    // A newborn's raised bilirubin is usually physiological jaundice, judged by the paediatrician.
    { term: "hyperbilirubinemia", weight: 0.35, notAfter: "neonatal" },
    // Standard names for fatty liver disease (NAFLD, renamed MASLD in 2023).
    { term: "non-alcoholic fatty liver disease", weight: 0.5 },
    { term: "nafld", weight: 0.45 },
    { term: "masld", weight: 0.45 },
    { term: "hepatic steatosis", weight: 0.4 },
    { term: "steatohepatitis", weight: 0.4 },
    { term: "nash", weight: 0.35 }
  ],
  hypertension: [
    { term: "hypertension", weight: 0.5 },
    { term: "stage 2 hypertension", weight: 0.5 },
    { term: "stage 1 hypertension", weight: 0.45 },
    { term: "blood pressure elevated", weight: 0.35 },
    { term: "hypertensive", weight: 0.4 }
  ],
  stroke: [
    { term: "ischemic stroke", weight: 0.5 },
    { term: "cerebrovascular accident", weight: 0.5 },
    { term: "intracranial hemorrhage", weight: 0.45 },
    { term: "thrombolysis", weight: 0.4 },
    { term: "stroke", weight: 0.4 },
    { term: "cva", weight: 0.35 },
    { term: "tia", weight: 0.35 }
  ],
  parkinsons: [
    { term: "parkinson", weight: 0.5 },
    { term: "bradykinesia", weight: 0.4 },
    { term: "levodopa", weight: 0.35 },
    { term: "rigidity", weight: 0.25 }
  ],
  "sleep-apnea": [
    { term: "sleep apnea", weight: 0.5 },
    { term: "obstructive sleep apnea", weight: 0.5 },
    { term: "stop-bang", weight: 0.4 },
    { term: "cpap", weight: 0.35 },
    { term: "ahi", weight: 0.3 }
  ]
};

/**
 * Conditions a lab report names from its values that are not prediction models
 * in the disease registry: no disease page, no care plan. Their hits carry
 * kind "lab-defined". The slugs are the ones src/care/organSpecialties.ts
 * already routes to Hematology and Endocrinology.
 */
export const REPORT_CONDITIONS: Array<{ slug: string; name: string; terms: WeightedTerm[] }> = [
  {
    slug: "anemia",
    name: "Anemia (lab finding)",
    terms: [
      { term: "iron deficiency anemia", weight: 0.5 },
      { term: "iron deficiency anaemia", weight: 0.5 },
      { term: "iron-deficiency anemia", weight: 0.5 },
      { term: "iron-deficiency anaemia", weight: 0.5 },
      { term: "megaloblastic anemia", weight: 0.5 },
      { term: "megaloblastic anaemia", weight: 0.5 },
      { term: "anemia", weight: 0.35 },
      { term: "anaemia", weight: 0.35 }
    ]
  },
  {
    slug: "thyroid",
    name: "Thyroid disorder (lab finding)",
    terms: [
      { term: "subclinical hypothyroidism", weight: 0.45 },
      { term: "hypothyroidism", weight: 0.45 },
      { term: "hyperthyroidism", weight: 0.45 },
      { term: "thyrotoxicosis", weight: 0.45 },
      { term: "hashimoto", weight: 0.45 },
      { term: "graves disease", weight: 0.45 },
      { term: "thyroiditis", weight: 0.4 },
      { term: "goitre", weight: 0.3 },
      { term: "goiter", weight: 0.3 }
    ]
  }
];

function normalize(s: string): string {
  return s.toLowerCase().replace(/\s+/g, " ").trim();
}

/**
 * Like normalize, but a whitespace run that holds a line break becomes "\n"
 * instead of a space, so the negation check can see where a line ends. Every
 * whitespace run is still one character, so terms match exactly as before.
 * A line that ends on a word that cannot end a sentence ("no evidence of",
 * "negative for") is a wrapped sentence, so that break is read as a space.
 * A line ending in "no" or "not" is not joined: "Smoker: No" is a whole answer,
 * and joining it would negate the next line's finding.
 */
function normalizeKeepLines(s: string): string {
  return s
    .toLowerCase()
    .replace(/\s*\n\s*/g, "\n")
    .replace(/[^\S\n]+/g, " ")
    .replace(/\b(of|for|with|in|to|and|or|without|any|the|a|an|from|by|on|at)\n/g, "$1 ")
    .trim();
}

/**
 * Substring matching turned short abbreviations into noise: `a1c` matched
 * inside `hba1c`, `cad` inside `cadmium`, `tia` inside `initial`. Terms are
 * matched on word boundaries instead, with `-` and `/` treated as separators
 * so `cup-to-disc` and `sars-cov-2` still resolve. A "non-" prefix negates the
 * word ("non-diabetic", "non hypertensive"), so it is not a mention.
 */
const termMatchers = new Map<string, RegExp>();
function termRegex({ term, notAfter }: WeightedTerm): RegExp {
  const key = `${term}|${notAfter ?? ""}`;
  let re = termMatchers.get(key);
  if (!re) {
    // A space in the term matches the one space or line break that each
    // whitespace run becomes in the normalized haystack.
    const escaped = normalize(term).replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "\\s");
    const notAfterWord = notAfter ? `(?<!\\b${notAfter}\\s)` : "";
    re = new RegExp(`(?<![a-z0-9])(?<!\\bnon[- ])${notAfterWord}${escaped}(?![a-z0-9])`, "gi");
    termMatchers.set(key, re);
  }
  re.lastIndex = 0;
  return re;
}

/**
 * Clause-level negation, a small NegEx (Chapman 2001). A mention does not count
 * when a cue ("no", "not", "without", "negative for", "denies", "ruled out")
 * stands at most 5 words before it in the same clause, or when "ruled out",
 * "not seen" (detected, present, found), "absent", "negative" or "non reactive"
 * follows it within 3 words: "No cirrhosis.", "ESRD ruled out." and "Hepatic
 * steatosis: absent." are not findings. A clause ends at . , ; : ! ? a line
 * break, or "but" / "however", so "Sample not fasting, known diabetic" still
 * counts the diabetes; a cue after the term may follow a label of up to two
 * words and one separator ("NAFLD: absent", "hypothyroidism screen: negative").
 * NegEx pseudo-negations ("cannot be ruled out", "no change in", "not
 * compliant with") say the condition is there, so they are never cues.
 * "No" followed by a number is the abbreviation ("Lab No 4512"), not a cue.
 *
 * Two more cue kinds follow NegEx and ConText (Harkema 2009), in the same clause
 * scope: a condition being ruled out ("to rule out", "r/o") is a question, not
 * the patient's diagnosis; and a relative's condition belongs to someone else
 * when the text says so: "family history of", or a relative as the subject of
 * a verb ("mother has", "father had", "sister with", "mother's"). A relative
 * word alone is not a cue: "maternal" on an antenatal report is the patient
 * herself, "Mother of two with type 2 diabetes" is the patient's own diagnosis,
 * and "parents counselled regarding type 1 diabetes" is about the child. A line
 * labelled as family history, a relative or a rule-out ("Family history:
 * diabetes", "Mother: gestational diabetes", "R/O: hypothyroidism") is read the
 * same way, up to the end of that sentence.
 * A "negative" or "non reactive" after the term counts only when no other
 * test's name stands between them: in "Hypothyroidism TPO antibody negative"
 * the antibody is negative, not the diagnosis.
 */
const CLAUSE_END = /[.,;:!?\n]|\b(?:but|however)\b/;
const RELATIVE = String.raw`(?:grand)?(?:father|mother)|brothers?|sisters?|siblings?|parents?|uncles?|aunts?`;
const NEGATION_BEFORE = new RegExp(
  String.raw`\b(?:no(?!\s*\d)|not|without|negative for|denies|ruled out|(?:to )?rule out|r\/o|family (?:history|h\/o) of|f\/h of|(?:${RELATIVE})(?:'s|\s+(?:has|had|have|was|is|with|diagnosed|suffer(?:s|ed|ing)?|died)))(?![a-z0-9])`,
  "g"
);
const NEGATION_AFTER =
  /\b(?:ruled out|not (?:seen|detected|present|found|identified|demonstrated|visuali[sz]ed)|absent|negative(?!\s+for)|non[- ]?reactive)\b/;
/** Words that name another test: a "negative" after one of them is that test's result, not the diagnosis. */
const OTHER_TEST_NAME =
  /\b(?:antibod(?:y|ies)|antigen|abs?|ags?|afb|coombs|tpo|gad|ana|culture|smear|sputum|ig[gm]|pcr)\b/;
const PSEUDO_NEGATION =
  /\b(?:no (?:significant |interval )?(?:change|increase|improvement|worsening)|not (?:only|necessarily|compliant|adherent|(?:well )?controlled)|non[- ]?compliant|(?:not|cannot|can not|can't|could not|has not|have not|had not)(?: been| be)? ruled out|(?:cannot|can not|can't|could not|unable to) rule out)\b/g;
/** A line whose label names family history, a relative or a rule-out: what follows is not the patient's diagnosis. */
const OTHER_PERSON_OR_RULE_OUT_LABEL =
  /^\s*(?:family (?:history|h\/o)|f\/h|fh|history in (?:the )?family|(?:grand)?(?:father|mother)(?:'s)?(?: history)?|paternal (?:history|h\/o)|(?:to )?rule out|r\/o)\b[^:\n]{0,20}[:-]/;
/** The end of a sentence (not a decimal point): a line label's scope stops here. */
const SENTENCE_END = /[;!?]|\.(?=\s|$)/;
/** Most words a cue may stand before / after the term it negates. */
const SCOPE_BEFORE = 5;
const SCOPE_AFTER = 3;
/** Longest clause the check looks across, in characters. */
const CLAUSE_WINDOW = 250;

const wordCount = (s: string): number => s.split(/\s+/).filter((w) => /[a-z0-9]/.test(w)).length;

function isNegated(haystack: string, start: number, end: number): boolean {
  const lineStart = haystack.lastIndexOf("\n", start - 1) + 1;
  const label = OTHER_PERSON_OR_RULE_OUT_LABEL.exec(haystack.slice(lineStart, start));
  // "Mother: 28 Y. Child diagnosed with type 1 diabetes": the label covers its own sentence only.
  if (label && !SENTENCE_END.test(haystack.slice(lineStart + label[0].length, start))) return true;

  const before = (haystack.slice(Math.max(0, start - CLAUSE_WINDOW), start).split(CLAUSE_END).pop() ?? "").replace(PSEUDO_NEGATION, " ");
  let cueEnd = -1;
  for (const m of before.matchAll(NEGATION_BEFORE)) cueEnd = m.index + m[0].length;
  if (cueEnd >= 0 && wordCount(before.slice(cueEnd)) <= SCOPE_BEFORE) return true;

  const tail = haystack.slice(end, end + CLAUSE_WINDOW).replace(/^((?:[^\S\n]+[a-z]+){0,2})[^\S\n]*\)?[^\S\n]*[:-]\s*/, "$1 ");
  const after = (tail.split(CLAUSE_END)[0] ?? "").replace(PSEUDO_NEGATION, " ");
  const cue = NEGATION_AFTER.exec(after);
  if (cue === null || wordCount(after.slice(0, cue.index)) > SCOPE_AFTER) return false;
  return !(/^(?:negative|non[- ]?reactive)/.test(cue[0]) && OTHER_TEST_NAME.test(after.slice(0, cue.index)));
}

/**
 * A hepatitis serology test ("HBsAg (Hepatitis B surface antigen)", "Hepatitis
 * C antibody", "Hepatitis B virus DNA") names the test, not a diagnosis, and a
 * hepatitis vaccine line names a vaccine. Such a mention counts only when its
 * own line reports a reactive, positive or detected result: a non-reactive or
 * negative result, or no result at all, is not hepatitis.
 */
const HEPATITIS_TEST_NAME =
  /^[^\S\n]*(?:[a-e]\b[^\S\n]*)?(?:virus\b[^\S\n]*)?(?:\([^)\n]{0,12}\)[^\S\n]*)?(?:(?:surface|core|envelope|e)\b[^\S\n]*)?(?:antigen|antibod(?:y|ies)|ab\b|ag\b|ig[gm]\b|total\b|serology|screen(?:ing)?|panel|profile|markers?|rna|dna|viral load|pcr|test)/;
const HEPATITIS_VACCINE = /^[^\S\n]*(?:[a-e]\b)?[^\S\n]*(?:vaccin|immuni[sz])/;
const NON_REACTIVE = /\b(?:non[- ]?reactive|negative|not detected|undetectable|absent|nil)\b/g;
const REACTIVE = /\b(?:reactive|positive|detected)\b/;

function isHepatitisTestOrVaccine(haystack: string, start: number, end: number): "test" | "vaccine" | undefined {
  if (!/^hepatitis$/i.test(haystack.slice(start, end))) return undefined;
  const after = haystack.slice(end, end + 80);
  if (HEPATITIS_VACCINE.test(after)) return "vaccine";
  return HEPATITIS_TEST_NAME.test(after) ? "test" : undefined;
}

function reportsReactiveResult(haystack: string, end: number): boolean {
  const lineEnd = haystack.indexOf("\n", end);
  const rest = haystack.slice(end, lineEnd < 0 ? undefined : lineEnd).replace(NON_REACTIVE, " ");
  return REACTIVE.test(rest);
}

/**
 * A reference legend states a cut-off ("G5 < 15 Kidney failure", "Diabetes:
 * >= 6.5 %", "Urea above 200 mg/dL is seen in uraemia"), or is a thyroid
 * interpretation key that pairs TSH, T3 or T4 directions with no measured value
 * ("High TSH, low FT4: primary hypothyroidism"). It describes a criterion, not
 * this patient, whose own values the lab rules judge against it, so a term in
 * such a statement does not count. A statement ends at a line break, | ; ! ?
 * or a full stop (not a decimal point). A statement headed as this patient's
 * impression or diagnosis ("Impression: CKD stage 4 (eGFR < 30)", "Diagnosis:
 * subclinical hypothyroidism, raised TSH") is a finding, never a legend.
 */
const STATEMENT_END = /[\n|;!?]|\.(?=\s|$)/;
const CUT_OFF = /(?:[<>\u2264\u2265]=?|=[<>]|\b(?:above|below|less than|greater than)\b)\s*\d/;
const THYROID_DIRECTION = /\b(?:high|low|normal|raised|elevated|increased|decreased|reduced)\b/;
const THYROID_ANALYTE = /\b(?:tsh|f?t3|f?t4)\b/;
const MEASURED_VALUE = /(?<![a-z0-9.])\d+(?:\.\d+)?(?![a-z0-9])/;
const PATIENT_FINDING_HEADING = /\b(?:impression|diagnosis)\s*:/;

function inReferenceLegend(haystack: string, start: number, end: number): boolean {
  const before = haystack.slice(Math.max(0, start - CLAUSE_WINDOW), start).split(STATEMENT_END).pop() ?? "";
  if (PATIENT_FINDING_HEADING.test(before)) return false;
  const after = haystack.slice(end, end + CLAUSE_WINDOW).split(STATEMENT_END)[0] ?? "";
  const statement = before + haystack.slice(start, end) + after;
  if (CUT_OFF.test(statement)) return true;
  return THYROID_ANALYTE.test(statement) && THYROID_DIRECTION.test(statement) && !MEASURED_VALUE.test(statement);
}

/**
 * True when the term appears at least once outside a negated clause and outside
 * a reference legend, and is not a hepatitis test name without a reactive
 * result or a hepatitis vaccine.
 */
function affirmedMention(haystack: string, term: WeightedTerm): boolean {
  const re = termRegex(term);
  for (let m = re.exec(haystack); m; m = re.exec(haystack)) {
    const end = m.index + m[0].length;
    if (isNegated(haystack, m.index, end) || inReferenceLegend(haystack, m.index, end)) continue;
    const hepatitis = isHepatitisTestOrVaccine(haystack, m.index, end);
    if (hepatitis === "vaccine" || (hepatitis === "test" && !reportsReactiveResult(haystack, end))) continue;
    return true;
  }
  return false;
}

function scoreToRiskLevel(score: number): ReportRiskLevel {
  if (score >= 0.55) return "high";
  if (score >= 0.28) return "medium";
  return "low";
}

function makeSnippet(text: string, needle: string, radius: number): string | null {
  const t = normalize(text);
  const n = normalize(needle);
  const idx = t.indexOf(n);
  if (idx < 0) return null;
  const start = Math.max(0, idx - radius);
  const end = Math.min(t.length, idx + n.length + radius);
  const prefix = start > 0 ? "…" : "";
  const suffix = end < t.length ? "…" : "";
  return `${prefix}${t.slice(start, end)}${suffix}`;
}

export function detectDiseasesFromText(text: string): DiseaseHit[] {
  const t = normalizeKeepLines(text);
  const diseases = [...listDiseases(), ...REPORT_CONDITIONS];
  const nameBySlug = new Map(diseases.map((d) => [d.slug, d.name]));
  const reportTerms = new Map(REPORT_CONDITIONS.map((c) => [c.slug, c.terms]));

  const hits: DiseaseHit[] = [];

  for (const d of diseases) {
    const kwList =
      d.slug === "tuberculosis"
        ? getTbWeightedKeywords()
        : WEIGHTED_KEYWORDS[d.slug] ?? reportTerms.get(d.slug);
    if (!kwList?.length) continue;

    let totalWeight = 0;
    let highWeightHit = false;
    const evidence: string[] = [];
    const evidenceSnippets: string[] = [];

    for (const kw of kwList) {
      const { term, weight } = kw;
      if (affirmedMention(t, kw)) {
        totalWeight += weight;
        if (weight >= 0.4) highWeightHit = true;
        evidence.push(term);
        const snip = makeSnippet(text, term, 60);
        if (snip && !evidenceSnippets.includes(snip)) {
          evidenceSnippets.push(snip);
        }
      }
    }

    if (evidence.length < 2 && !highWeightHit) continue;

    const score = Math.min(0.95, totalWeight);
    hits.push({
      slug: d.slug,
      name: nameBySlug.get(d.slug) ?? d.slug,
      score,
      riskLevel: scoreToRiskLevel(score),
      evidence,
      evidenceSnippets,
      ...(reportTerms.has(d.slug) ? { kind: "lab-defined" as const } : {})
    });
  }

  hits.sort((a, b) => b.score - a.score);
  return hits.slice(0, 5);
}

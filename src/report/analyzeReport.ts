import { buildCarePlan } from "../care/carePlan.js";
import type { CarePlan } from "../care/types.js";
import { detectDiseasesFromText, REPORT_CONDITIONS, type DiseaseHit } from "./detectDiseasesFromText.js";
import { inferDiseasesFromLabs } from "./inferDiseasesFromLabs.js";
import { clinicalRisksAndGaps, type ClinicalRiskGap } from "./labsToClinicalForm.js";
import { getDiseaseBySlug, listDiseases } from "../diseases/registry.js";
import { buildOrganReport, type OrganReport } from "./buildOrganReport.js";
import { buildLabCatalog, type LabCatalogRow } from "./buildLabCatalog.js";
import { inferReproductiveFindings, type ReproductiveFinding } from "./inferReproductiveFindings.js";
import { getReportLexiconMeta } from "./reportLexicon.js";
import { getInstantYogaRecommendation, type AyurvedaYogaRecommendation } from "../ayurveda/recommend.js";
import { analyzeElementsDeterministic, analyzeElementsWithMedicalCorpus, type ElementOrganAnalysis } from "../medical/recommend.js";
import type { Patient } from "./interpretLab.js";

export type ReportAnalysis = {
  extracted: {
    pages?: number;
    textPreview: string;
    charCount: number;
  };
  detectedDiseases: DiseaseHit[];
  primaryDisease: DiseaseHit | null;
  carePlan: CarePlan | null;
  organReport: OrganReport;
  /** All parsed lab rows from the PDF with optional organ mapping. */
  labCatalog: LabCatalogRow[];
  /** Named reproductive-health findings (semen analysis / female fertility). */
  reproductiveFindings: ReproductiveFinding[];
  /** Clinical formulas that had a marker in the report but not every input they need, so they were not run. */
  formulaGaps: ClinicalRiskGap[];
  reportLexicon?: ReturnType<typeof getReportLexiconMeta>;
  /** Yoga/asana recommendations for the primary detected disease. */
  yogaRecommendation?: AyurvedaYogaRecommendation | null;
  /** Explains why yoga is unavailable (e.g. corpus not trained). */
  yogaNote?: string;
  /** MBBS-level organ-element analysis from medical RAG corpus. */
  medicalAnalysis?: ElementOrganAnalysis[];
  /** Explains why medical analysis is unavailable (corpus not yet trained). */
  medicalAnalysisNote?: string;
  notes: string[];
};

function preview(text: string, maxChars: number): string {
  const t = text.trim();
  return t.length > maxChars ? t.slice(0, maxChars) + "…" : t;
}

function looksLikeMedicalReport(text: string): boolean {
  const t = text.toLowerCase();
  const signals = [
    // Common report section headers / clinical terms
    "impression",
    "findings",
    "assessment",
    "diagnosis",
    "history",
    "chief complaint",
    "medications",
    "allergies",
    "vitals",
    "blood pressure",
    "heart rate",
    "respiratory rate",
    "temperature",
    "spo2",
    "laboratory",
    "labs",
    "wbc",
    "hemoglobin",
    "platelet",
    "creatinine",
    "egfr",
    "bilirubin",
    "ast",
    "alt",
    "glucose",
    "hba1c",
    "mg/dl",
    "mmhg",
    "ct",
    "mri",
    "x-ray",
    "ultrasound"
  ];
  let hits = 0;
  for (const s of signals) if (t.includes(s)) hits++;
  // Require multiple signals so resumes don't pass by accident.
  return hits >= 3;
}

function scoreToRiskLevel(score: number): DiseaseHit["riskLevel"] {
  if (score >= 0.65) return "high";
  if (score >= 0.35) return "medium";
  return "low";
}

/**
 * Merge keyword-based disease hits with value-based lab signals. Lab signals
 * only contribute registry slugs and the lab-defined report conditions. Scores
 * are combined (max), evidence concatenated; sorted, top 5.
 */
function mergeLabSignals(
  keywordHits: DiseaseHit[],
  labRows: ReturnType<typeof buildLabCatalog>,
  patient: Patient
): { hits: DiseaseHit[]; gaps: ClinicalRiskGap[] } {
  const nameBySlug = new Map(listDiseases().map((d) => [d.slug, d.name]));
  // Anaemia and thyroid are lab findings the report can name, but they are not
  // registry diseases: no disease page and no care plan, which kind "lab-defined" says.
  const labDefined = new Set<string>();
  for (const c of REPORT_CONDITIONS) {
    nameBySlug.set(c.slug, c.name);
    labDefined.add(c.slug);
  }
  const bySlug = new Map<string, DiseaseHit>();
  // Each slug's keyword (stated diagnosis) and lab-value scores, for the tie-break below.
  const keywordScore = new Map<string, number>();
  const labScore = new Map<string, number>();
  for (const h of keywordHits) {
    bySlug.set(h.slug, { ...h, evidence: [...h.evidence], evidenceSnippets: [...h.evidenceSnippets] });
    keywordScore.set(h.slug, h.score);
  }

  for (const sig of inferDiseasesFromLabs(labRows, patient)) {
    const name = nameBySlug.get(sig.slug);
    if (!name) continue; // never invent a condition the registry or the report conditions don't know
    if (sig.tier !== "atRisk") labScore.set(sig.slug, Math.max(labScore.get(sig.slug) ?? 0, sig.score));
    const existing = bySlug.get(sig.slug);
    if (existing) {
      existing.score = Math.min(0.95, Math.max(existing.score, sig.score));
      existing.evidence.push(...sig.evidence);
      existing.riskLevel = scoreToRiskLevel(existing.score);
      // A diagnostic value outranks a risk range for the same condition.
      if (sig.tier === "confirmed") delete existing.tier;
    } else if (sig.tier === "atRisk") {
      // A watch-band value on its own is not the disease. It still reaches the
      // reader through the organ report and the risk findings list.
      continue;
    } else {
      bySlug.set(sig.slug, {
        slug: sig.slug,
        name,
        score: sig.score,
        riskLevel: scoreToRiskLevel(sig.score),
        evidence: sig.evidence,
        evidenceSnippets: [],
        // ADA prediabetes is shown, labelled as a risk range, not as diabetes.
        ...(sig.tier === "riskRange" ? { tier: "risk" as const } : {}),
        ...(labDefined.has(sig.slug) ? { kind: "lab-defined" as const } : {})
      });
    }
  }

  // Validated clinical formulas (NAFLD-FS, CKD-EPI, Framingham, ADA) on the
  // parsed labs — a calibrated band that complements the threshold rules above.
  // A formula that lacks an input is skipped and reported as a gap, never fed
  // an assumed value.
  const { risks, gaps } = clinicalRisksAndGaps(labRows, patient);
  for (const c of risks) {
    if (c.riskLevel === "low") continue;
    const name = nameBySlug.get(c.slug);
    if (!name) continue;
    const existing = bySlug.get(c.slug);
    // A risk score is a probability of future disease, not a diagnosis: the
    // NAFLD-FS middle band is explicitly indeterminate and Framingham grades
    // healthy people by age alone. Formulas therefore corroborate a slug that
    // a diagnostic threshold or a clinical keyword already raised, and never
    // introduce one on their own.
    if (!existing) continue;
    existing.score = Math.min(0.95, Math.max(existing.score, c.score));
    existing.evidence.push(`Formula risk (${c.riskLevel}): ${c.rationale}`);
    existing.riskLevel = scoreToRiskLevel(existing.score);
  }

  // Equal scores are ordered by evidence, never by insertion order: first the
  // report's own stated diagnosis (keyword score), then the strength of the lab
  // value (lab score), then registry order. Scores within 1e-9 are equal, so
  // floating-point noise in summed keyword weights cannot decide a tie.
  const higherFirst = (x: number, y: number) => (Math.abs(y - x) > 1e-9 ? y - x : 0);
  const registryOrder = new Map([...nameBySlug.keys()].map((slug, i) => [slug, i]));
  const byScoreThenEvidence = (a: DiseaseHit, b: DiseaseHit): number =>
    higherFirst(a.score, b.score) ||
    higherFirst(keywordScore.get(a.slug) ?? 0, keywordScore.get(b.slug) ?? 0) ||
    higherFirst(labScore.get(a.slug) ?? 0, labScore.get(b.slug) ?? 0) ||
    (registryOrder.get(a.slug) ?? registryOrder.size) - (registryOrder.get(b.slug) ?? registryOrder.size);

  return { hits: [...bySlug.values()].sort(byScoreThenEvidence).slice(0, 5), gaps };
}

const FORMULA_NAME: Record<string, string> = {
  "heart-disease": "Framingham 10-year risk",
  "kidney-disease": "CKD-EPI eGFR",
  "liver-disease": "NAFLD fibrosis score",
  diabetes: "ADA glucose thresholds"
};

function gapNotes(gaps: ClinicalRiskGap[]): string[] {
  return gaps.map((g) => `${FORMULA_NAME[g.slug] ?? g.slug} not computed from this report: ${g.reason}`);
}

const AGE_WORD = "(?:years?|yrs?|y|yo|months?|mths?|mos?|weeks?|wks?|days?)";

/**
 * Parse patient sex/age from common report headers (improves range accuracy).
 *
 * Indian labs overwhelmingly print a combined field — `Age/Sex: 40 Years / Female`,
 * `Age / Gender : 29Y / F` — so a plain `Sex: Male` regex silently returns nothing
 * and every sex-specific reference band gets skipped.
 */
export function parsePatient(text: string): Patient {
  const patient: Patient = {};

  const normalizeSex = (raw: string | undefined): "M" | "F" | undefined => {
    const v = (raw || "").trim().toLowerCase();
    if (!v) return undefined;
    if (v === "m" || v.startsWith("male")) return "M";
    if (v === "f" || v.startsWith("female")) return "F";
    return undefined;
  };

  // An infant's age is printed in months, weeks or days ("18 Months"); it is
  // kept in years, so 18 months is 1.5 and never read as 18 years.
  const setAge = (raw: string | undefined, matched = "") => {
    if (patient.age != null || !raw) return;
    const n = Number(raw);
    const unit = new RegExp(`${raw}\\s*(months?|mths?|mos?|weeks?|wks?|days?)\\b`, "i").exec(matched)?.[1]?.toLowerCase() ?? "";
    const a = unit.startsWith("d") ? n / 365 : unit.startsWith("w") ? n / 52 : unit.startsWith("m") ? n / 12 : n;
    if (Number.isFinite(a) && a > 0 && a < 130) patient.age = a;
  };

  // 1) Combined "Age/Sex: 40 Years / Female" (also Age-Gender, Age & Sex).
  const combined = new RegExp(
    `\\bage\\s*[/&,\\-]\\s*(?:sex|gender)\\s*[:\\-]?\\s*` +
      `(\\d{1,3})\\s*${AGE_WORD}?\\s*[/,\\-]?\\s*(male|female|m|f)\\b`,
    "i"
  ).exec(text);
  if (combined) {
    setAge(combined[1], combined[0]);
    patient.sex = normalizeSex(combined[2]) ?? patient.sex;
  }

  // 2) Reversed "Sex/Age: Female / 29 Years".
  const reversed = new RegExp(
    `\\b(?:sex|gender)\\s*[/&,\\-]\\s*age\\s*[:\\-]?\\s*` +
      `(male|female|m|f)\\s*[/,\\-]?\\s*(\\d{1,3})\\s*${AGE_WORD}?\\b`,
    "i"
  ).exec(text);
  if (reversed) {
    patient.sex = patient.sex ?? normalizeSex(reversed[1]);
    setAge(reversed[2], reversed[0]);
  }

  // 3) Standalone "Sex: Male" / "Gender : F".
  if (!patient.sex) {
    const sex = /\b(?:sex|gender)\s*[:\-]?\s*(male|female|m|f)\b/i.exec(text);
    patient.sex = normalizeSex(sex?.[1]);
  }

  // 4) Bare "34Y/M" or "34 Yrs / Female" with no labels at all.
  if (!patient.sex || patient.age == null) {
    const bare = new RegExp(`\\b(\\d{1,3})\\s*${AGE_WORD}\\s*[/,\\-]\\s*(male|female|m|f)\\b`, "i").exec(text);
    if (bare) {
      setAge(bare[1], bare[0]);
      patient.sex = patient.sex ?? normalizeSex(bare[2]);
    }
  }

  // 5) Standalone "Age: 40" / "Age 40 Years".
  if (patient.age == null) {
    const age = new RegExp(`\\bage\\s*[:\\-]?\\s*(\\d{1,3})\\s*${AGE_WORD}?\\b`, "i").exec(text);
    setAge(age?.[1], age?.[0]);
  }

  return patient;
}

/** Overlay optional LLM wording onto the deterministic analysis (status stays deterministic). */
function mergeLlmWording(
  base: ElementOrganAnalysis[],
  enriched: ElementOrganAnalysis[]
): void {
  const byKey = new Map(enriched.map((e) => [e.elementKey, e]));
  for (const item of base) {
    const e = byKey.get(item.elementKey);
    if (e?.whatItMeans) item.whatItMeans = e.whatItMeans; // wording only — never the flag
  }
}

/**
 * The finding a care plan (and the instant yoga) is built for. A lab-defined
 * finding (anaemia, thyroid) has no plan of its own, so the choice passes to the
 * next finding; it never cancels a registry disease's plan. That next finding
 * gets a plan only when it is a diagnosed registry disease: a risk range (ADA
 * prediabetes) gets a plain note, not another disease's plan and medicines.
 */
export function carePlanSubject(hits: DiseaseHit[]): DiseaseHit | null {
  const subject = hits.find((h) => h.kind !== "lab-defined");
  return subject && subject.tier !== "risk" && getDiseaseBySlug(subject.slug) ? subject : null;
}

export async function analyzeReportTextAsync(text: string, pages?: number): Promise<ReportAnalysis> {
  const base = analyzeReportText(text, pages);
  const patient = parsePatient(text);
  const hits = base.detectedDiseases;

  // Instant yoga: always available from static knowledge base (no LLM needed).
  // It follows the first finding that is not lab-defined, as the care plan does.
  // A risk range (ADA prediabetes) keeps its yoga, which is lifestyle advice,
  // but is named as a risk range wherever the yoga is shown.
  const yogaHit = hits.find((h) => h.kind !== "lab-defined");
  const yoga = yogaHit ? getInstantYogaRecommendation(yogaHit.slug) : null;
  const yogaRecommendation: AyurvedaYogaRecommendation | null =
    yoga && yogaHit?.tier === "risk" ? { ...yoga, diseaseName: `${yoga.diseaseName} (risk range)` } : yoga;

  // Deterministic organ-element analysis — reference-range based, always available.
  const medicalAnalysis: ElementOrganAnalysis[] = base.labCatalog.length
    ? analyzeElementsDeterministic(base.labCatalog, patient)
    : [];

  const primary = hits[0] ?? null;
  const planned = carePlanSubject(hits);
  const carePlan = planned ? await buildCarePlan(planned.slug) : null;
  const carePlanNote = primary ? carePlanNoteFor(primary, planned, hits) : null;

  // Optional LLM enrichment — reword explanations only; the deterministic flag stays authoritative.
  if (process.env.MEDICAL_LLM_ENRICH === "1" && medicalAnalysis.length) {
    try {
      const enriched = await analyzeElementsWithMedicalCorpus(base.labCatalog);
      if (enriched.length) mergeLlmWording(medicalAnalysis, enriched);
    } catch {
      /* enrichment is best-effort */
    }
  }

  return {
    ...base,
    detectedDiseases: hits,
    primaryDisease: primary,
    carePlan,
    yogaRecommendation,
    medicalAnalysis,
    medicalAnalysisNote: undefined,
    notes: carePlanNote ? [...base.notes, carePlanNote] : [...base.notes]
  };
}

/** Why the care plan is missing, or is for another finding than the top one, in plain words. */
function carePlanNoteFor(primary: DiseaseHit, planned: DiseaseHit | null, hits: DiseaseHit[]): string | null {
  if (planned === primary) return null;
  const labFinding =
    primary.kind === "lab-defined"
      ? `${primary.name} has no care plan of its own in this app. `
      : "";
  if (planned) {
    return `${labFinding}The care plan shown is for ${planned.name}, the next finding in this report. Please review these results with a doctor.`;
  }
  const next = hits.find((h) => h.kind !== "lab-defined");
  if (next?.tier === "risk") {
    return `${labFinding}No care plan is shown: ${next.name} is in a guideline risk range, such as prediabetes, not a diagnosis. Lifestyle steps and a repeat test with your doctor are the usual next step.`;
  }
  if (primary.kind === "lab-defined") {
    return `${labFinding}No care plan is shown. Please review these results with a doctor.`;
  }
  return `No care plan is shown: this app has care plans only for the diseases in its registry, and ${primary.name} is not one of them. Please review these results with a doctor.`;
}

export function analyzeReportText(text: string, pages?: number): ReportAnalysis {
  const strictGate = (process.env.REPORT_STRICT_GATE ?? "0") === "1";
  const medicalish = looksLikeMedicalReport(text);
  const tooShort = text.trim().length < 80;

  if (strictGate && !medicalish) {
    return {
      extracted: {
        pages,
        textPreview: preview(text, 600),
        charCount: text.length
      },
      detectedDiseases: [],
      primaryDisease: null,
      carePlan: null,
      organReport: buildOrganReport(text, parsePatient(text)),
      labCatalog: buildLabCatalog(text),
      reproductiveFindings: [],
      formulaGaps: [],
      reportLexicon: getReportLexiconMeta(),
      notes: [
        "Blocked: this document does not look like a medical report (e.g., resume/letter).",
        "Set REPORT_STRICT_GATE=0 to disable blocking."
      ]
    };
  }

  const labCatalog = buildLabCatalog(text);
  const patient = parsePatient(text);
  // Disease detection = keyword matches MERGED with value-based lab inference.
  const { hits, gaps } = mergeLabSignals(detectDiseasesFromText(text), labCatalog, patient);
  const primary = hits[0] ?? null;
  const carePlan: CarePlan | null = null; // populated by analyzeReportTextAsync

  return {
    extracted: {
      pages,
      textPreview: preview(text, 1200),
      charCount: text.length
    },
    detectedDiseases: hits,
    primaryDisease: primary,
    carePlan,
    organReport: buildOrganReport(text, patient),
    labCatalog,
    reproductiveFindings: inferReproductiveFindings(labCatalog, text, patient),
    formulaGaps: gaps,
    reportLexicon: getReportLexiconMeta(),
    notes: [
      ...gapNotes(gaps),
      ...(tooShort
        ? [
            "No/very little text was extracted. This usually means the PDF is a scan that could not be read. Upload the lab's original PDF, or a clearer scan (150 dpi or better, upright and flat)."
          ]
        : []),
      ...(medicalish
        ? []
        : [
            "Warning: this document may not be a medical report. Detection can produce false positives."
          ]),
      "Lab values are flagged against reference ranges (the report's own printed range when present, else standard clinical ranges). Disease detection combines lab values with keyword matching.",
      "Educational only — flags are not a diagnosis. Do not upload PHI; use de-identified reports."
    ]
  };
}


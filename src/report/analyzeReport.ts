import { buildCarePlan } from "../care/carePlan.js";
import type { CarePlan } from "../care/types.js";
import { isTbSklearnModelAvailable, predictTbSklearnText } from "../diseases/predictors/tuberculosisSklearn.js";
import { detectDiseasesFromText, type DiseaseHit } from "./detectDiseasesFromText.js";
import { inferDiseasesFromLabs } from "./inferDiseasesFromLabs.js";
import { clinicalRisksFromLabs } from "./labsToClinicalForm.js";
import { listDiseases } from "../diseases/registry.js";
import { buildOrganReport, type OrganReport } from "./buildOrganReport.js";
import { buildLabCatalog, type LabCatalogRow } from "./buildLabCatalog.js";
import { inferReproductiveFindings, type ReproductiveFinding } from "./inferReproductiveFindings.js";
import { getReportLexiconMeta } from "./reportLexicon.js";
import { getInstantYogaRecommendation, suggestAyurvedaYogaForDisease, type AyurvedaYogaRecommendation } from "../ayurveda/recommend.js";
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
 * only contribute slugs that exist in the disease registry. Scores are combined
 * (max), evidence concatenated; sorted, top 5.
 */
function mergeLabSignals(keywordHits: DiseaseHit[], labRows: ReturnType<typeof buildLabCatalog>, patient: Patient): DiseaseHit[] {
  const nameBySlug = new Map(listDiseases().map((d) => [d.slug, d.name]));
  const bySlug = new Map<string, DiseaseHit>();
  for (const h of keywordHits) bySlug.set(h.slug, { ...h, evidence: [...h.evidence], evidenceSnippets: [...h.evidenceSnippets] });

  for (const sig of inferDiseasesFromLabs(labRows, patient)) {
    const name = nameBySlug.get(sig.slug);
    if (!name) continue; // never invent diseases the registry doesn't know
    const existing = bySlug.get(sig.slug);
    if (existing) {
      existing.score = Math.min(0.95, Math.max(existing.score, sig.score));
      existing.evidence.push(...sig.evidence);
      existing.riskLevel = scoreToRiskLevel(existing.score);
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
        evidenceSnippets: []
      });
    }
  }

  // Validated clinical formulas (NAFLD-FS, CKD-EPI, Framingham, ADA) on the
  // parsed labs — a calibrated band that complements the threshold rules above.
  for (const c of clinicalRisksFromLabs(labRows, patient)) {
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

  return [...bySlug.values()].sort((a, b) => b.score - a.score).slice(0, 5);
}

/** Merge TB2-trained sklearn probability into disease hits when model is present. */
export async function enhanceTbMlDetection(
  text: string,
  hits: DiseaseHit[]
): Promise<{ hits: DiseaseHit[]; mlNote?: string }> {
  if (!isTbSklearnModelAvailable()) {
    return { hits };
  }
  const ml = await predictTbSklearnText(text);
  if (!ml.ok || ml.tbProbability === undefined) {
    return { hits, mlNote: ml.error };
  }

  const p = ml.tbProbability;
  const mlScore = Math.min(1, 0.15 + p * 0.85);
  const idx = hits.findIndex((h) => h.slug === "tuberculosis");
  const evidence = [
    `sklearn_tb2_ml:p=${p.toFixed(3)}`,
    ...(ml.meta?.metrics?.formulaKey ? [`model:${ml.meta.metrics.formulaKey}`] : []),
    ...(ml.meta?.metrics?.cvAuc !== undefined
      ? [`cv_auc:${ml.meta.metrics.cvAuc.toFixed(3)}`]
      : [])
  ];

  let next: DiseaseHit[];
  if (idx >= 0) {
    const prev = hits[idx]!;
    const mergedScore = Math.min(1, Math.max(prev.score, mlScore));
    next = [...hits];
    next[idx] = {
      ...prev,
      score: mergedScore,
      riskLevel: scoreToRiskLevel(mergedScore),
      evidence: [...prev.evidence, ...evidence]
    };
  } else if (p >= 0.45) {
    next = [
      ...hits,
      {
        slug: "tuberculosis",
        name: "Tuberculosis (chest X-ray)",
        score: mlScore,
        riskLevel: scoreToRiskLevel(mlScore),
        evidence,
        evidenceSnippets: []
      }
    ];
  } else {
    return {
      hits,
      mlNote: `sklearn TB probability ${p.toFixed(3)} below report threshold`
    };
  }

  next.sort((a, b) => b.score - a.score);
  return {
    hits: next.slice(0, 5),
    mlNote: `TB2 sklearn merged (P(TB)=${p.toFixed(3)}, CV AUC≈${ml.meta?.metrics?.cvAuc?.toFixed(3) ?? "n/a"})`
  };
}

const AGE_WORD = "(?:years?|yrs?|y|yo)";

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

  const setAge = (raw: string | undefined) => {
    if (patient.age != null || !raw) return;
    const a = Number(raw);
    if (Number.isFinite(a) && a > 0 && a < 130) patient.age = a;
  };

  // 1) Combined "Age/Sex: 40 Years / Female" (also Age-Gender, Age & Sex).
  const combined = new RegExp(
    `\\bage\\s*[/&,\\-]\\s*(?:sex|gender)\\s*[:\\-]?\\s*` +
      `(\\d{1,3})\\s*${AGE_WORD}?\\s*[/,\\-]?\\s*(male|female|m|f)\\b`,
    "i"
  ).exec(text);
  if (combined) {
    setAge(combined[1]);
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
    setAge(reversed[2]);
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
      setAge(bare[1]);
      patient.sex = patient.sex ?? normalizeSex(bare[2]);
    }
  }

  // 5) Standalone "Age: 40" / "Age 40 Years".
  if (patient.age == null) {
    const age = new RegExp(`\\bage\\s*[:\\-]?\\s*(\\d{1,3})\\s*${AGE_WORD}?\\b`, "i").exec(text);
    setAge(age?.[1]);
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

export async function analyzeReportTextAsync(text: string, pages?: number): Promise<ReportAnalysis> {
  const base = analyzeReportText(text, pages);
  const patient = parsePatient(text);

  // Instant yoga: always available from static knowledge base (no LLM needed).
  const primarySlug = base.detectedDiseases[0]?.slug ?? null;
  const yogaRecommendation: AyurvedaYogaRecommendation | null = primarySlug
    ? getInstantYogaRecommendation(primarySlug)
    : null;

  // Deterministic organ-element analysis — reference-range based, always available.
  const medicalAnalysis: ElementOrganAnalysis[] = base.labCatalog.length
    ? analyzeElementsDeterministic(base.labCatalog, patient)
    : [];

  // TB-ML enhancement (optional sklearn model).
  let hits = base.detectedDiseases;
  let mlNote: string | undefined;
  try {
    const r = await enhanceTbMlDetection(text, hits);
    hits = r.hits;
    mlNote = r.mlNote;
  } catch {
    /* keep keyword/lab hits */
  }

  const primary = hits[0] ?? null;
  const carePlan = primary ? await buildCarePlan(primary.slug) : null;

  // Optional LLM enrichment — reword explanations only; the deterministic flag stays authoritative.
  if (process.env.MEDICAL_LLM_ENRICH === "1" && medicalAnalysis.length) {
    try {
      const enriched = await analyzeElementsWithMedicalCorpus(base.labCatalog);
      if (enriched.length) mergeLlmWording(medicalAnalysis, enriched);
    } catch {
      /* enrichment is best-effort */
    }
  }

  // Optionally fire RAG-enhanced yoga in background (non-blocking).
  if (primarySlug) {
    suggestAyurvedaYogaForDisease(primarySlug).catch(() => {
      /* corpus may not be trained yet */
    });
  }

  return {
    ...base,
    detectedDiseases: hits,
    primaryDisease: primary,
    carePlan,
    yogaRecommendation,
    medicalAnalysis,
    medicalAnalysisNote: undefined,
    notes: [
      ...base.notes,
      ...(mlNote ? [mlNote] : []),
      ...(isTbSklearnModelAvailable()
        ? ["TB detection uses real sklearn ML trained from TB2.pdf (TF-IDF + LR/RF)."]
        : [])
    ]
  };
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
  const hits = mergeLabSignals(detectDiseasesFromText(text), labCatalog, patient);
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
    reportLexicon: getReportLexiconMeta(),
    notes: [
      ...(tooShort
        ? [
            "No/very little text was extracted. This usually means the PDF is scanned (image-only). Add OCR or upload a searchable PDF."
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


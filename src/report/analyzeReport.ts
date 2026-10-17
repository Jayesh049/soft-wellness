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
import { ageBandOf, isChildBand, type Patient } from "./interpretLab.js";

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
    "ultrasound",
    // Semen analysis (a fertility report names few of the words above)
    "sperm",
    "semen",
    "motility",
    "liquefaction",
    "andrologist"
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

const DAYS_PER_YEAR = 365.25;
const DAYS_PER_MONTH = DAYS_PER_YEAR / 12;

/**
 * A line, or the rest of a line, about another person: a partner on a
 * fertility report, a parent on a child's report. It is removed before the
 * patient's age and sex are read, so "Partner: 27Y / F" or "Mother: 28 Yrs"
 * never becomes the patient's. When such a label line carries no value (a
 * two-row header table), the value line under it goes too.
 */
const OTHER_PERSON_LABEL = /\b(?:partner|spouse|husband|wife|(?:grand)?(?:mother|father)|guardian)(?:'s)?\b/i;

function withoutOtherPeople(text: string): string {
  const lines = text.split(/\r?\n/);
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const m = OTHER_PERSON_LABEL.exec(line);
    if (!m) {
      out.push(line);
      continue;
    }
    const removed = line.slice(m.index);
    out.push(line.slice(0, m.index));
    const next = lines[i + 1];
    if (!/\d/.test(removed) && next !== undefined && !next.includes(":")) i++;
  }
  return out.join("\n");
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const DATE = String.raw`(\d{4}-\d{1,2}-\d{1,2}|\d{1,2}[/.\-]\d{1,2}[/.\-]\d{4}|\d{1,2}[\s\-](?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[\s\-,]+\d{4})`;

/** A printed date as a UTC day number, or undefined. dd/mm/yyyy (Indian order) unless the middle part cannot be a month. */
function parseDate(raw: string): number | undefined {
  const t = raw.trim().toLowerCase();
  let y: number, mo: number, d: number;
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t);
  if (m) {
    [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  } else if ((m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(t))) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    y = Number(m[3]);
    // Indian labs print day first; a middle part above 12 can only be a day.
    [d, mo] = b > 12 && a <= 12 ? [b, a] : [a, b];
  } else if ((m = /^(\d{1,2})[\s-]([a-z]{3})[a-z]*[\s,-]+(\d{4})$/.exec(t))) {
    d = Number(m[1]);
    mo = MONTHS.indexOf(m[2]!) + 1;
    y = Number(m[3]);
  } else {
    return undefined;
  }
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || y < 1900 || y > 2200) return undefined;
  const ms = Date.UTC(y, mo - 1, d);
  return new Date(ms).getUTCDate() === d ? Math.round(ms / 86_400_000) : undefined;
}

const DOB_LABEL = String.raw`\b(?:d\.?\s?o\.?\s?b\.?|date\s+of\s+birth|birth\s*date)\s*[:\-]?\s*`;
const REPORT_DATE_LABEL = String.raw`\b(?:collect(?:ed|ion)(?:\s+(?:date|on|at))?|sample\s+(?:collected|date|drawn)(?:\s+on)?|report(?:ed)?(?:\s+(?:date|on))?|regist(?:ered|ration)(?:\s+(?:date|on))?|received(?:\s+on)?|date\s+of\s+(?:collection|report|sample)|date)\s*[:\-]?\s*`;

/** Age in days from a printed date of birth, to the report's own date (or, with none printed, to today). */
function ageFromDob(text: string, today: Date): { days: number; source: "dob" | "dob-analysis-date"; dobText: string } | undefined {
  const dob = new RegExp(DOB_LABEL + DATE, "i").exec(text);
  const born = dob ? parseDate(dob[1]!) : undefined;
  if (born === undefined) return undefined;
  const rest = text.slice(0, dob!.index) + " " + text.slice(dob!.index + dob![0].length);
  const reportRe = new RegExp(REPORT_DATE_LABEL + DATE, "gi");
  for (const m of rest.matchAll(reportRe)) {
    const on = parseDate(m[1]!);
    if (on !== undefined && on >= born) return { days: on - born, source: "dob", dobText: dob![1]!.trim() };
  }
  const todayDay = Math.floor(today.getTime() / 86_400_000);
  return todayDay >= born ? { days: todayDay - born, source: "dob-analysis-date", dobText: dob![1]!.trim() } : undefined;
}

/**
 * A pregnancy is set only from a positive statement: a trimester, a
 * gestational age or "weeks pregnant", a gravida-para count with a pregnancy in
 * progress (G2P1: two pregnancies, one delivered), or "Pregnant: Yes". Never
 * from a "pregnancy test" line, and never from a trimester legend that prints
 * ranges (thyroid reports list TSH by trimester for every woman).
 */
function parsePregnancy(text: string): { pregnant: boolean; trimester?: 1 | 2 | 3 } {
  const t = text.toLowerCase();
  // A newborn report names the baby's gestational age, not a pregnancy.
  if (/\b(?:b\/o|baby\s+of|new\s?born|neonat)/.test(t)) return { pregnant: false };
  if (/\b(?:not|non)[\s-]?pregnant\b|\bpregnan(?:t|cy)\s*[:-]?\s*(?:no|negative|nil)\b/.test(t)) return { pregnant: false };
  const byWeeks = (w: number): 1 | 2 | 3 => (w < 14 ? 1 : w < 28 ? 2 : 3);
  const weeks =
    /\b(\d{1,2})\s*(?:weeks?|wks?)\s*(?:\+\s*\d\s*(?:days?|d)\s*)?(?:pregnant|of\s+pregnancy|gestation)\b/.exec(t) ??
    /\b(?:gestational\s+age|period\s+of\s+gestation|pog|ga)\s*[:-]?\s*(\d{1,2})\s*(?:weeks?|wks?|w)\b/.exec(t);
  if (weeks && !/at\s+birth|born\s+at/.test(t.slice(Math.max(0, weeks.index - 30), weeks.index + weeks[0].length + 15))) {
    const w = Number(weeks[1]);
    if (w >= 4 && w <= 42) return { pregnant: true, trimester: byWeeks(w) };
  }
  // A trimester stated on a line that prints no range ("Pregnancy: 2nd trimester").
  const ORDINAL: Record<string, 1 | 2 | 3> = { "1st": 1, first: 1, "2nd": 2, second: 2, "3rd": 3, third: 3 };
  const stated = new Set<1 | 2 | 3>();
  for (const line of t.split(/\n/)) {
    if (/\d\s*(?:-|to)\s*\d|[<>]\s*\d/.test(line)) continue;
    for (const m of line.matchAll(/\b(1st|first|2nd|second|3rd|third)\s+trimester\b/g)) stated.add(ORDINAL[m[1]!]!);
  }
  if (stated.size === 1) return { pregnant: true, trimester: [...stated][0] };
  const gp = /\bg\s*(\d)\s*p\s*(\d)(?:\s*l\s*\d)?(?:\s*a\s*(\d))?\b/.exec(t);
  if (gp && Number(gp[1]) > Number(gp[2]) + Number(gp[3] ?? 0)) return { pregnant: true };
  if (/\bpregnan(?:t|cy)\s*(?:status\s*)?[:-]\s*(?:yes|positive|confirmed)\b|\bcurrently\s+pregnant\b/.test(t)) return { pregnant: true };
  return { pregnant: false };
}

/**
 * Parse the patient's sex, age and pregnancy from the report header.
 *
 * Indian labs overwhelmingly print a combined field (`Age/Sex: 40 Years / Female`,
 * `Age / Gender : 29Y / F`), so a plain `Sex: Male` regex silently returns nothing
 * and every sex-specific reference band gets skipped.
 *
 * A child's age is printed in years, months and days ("0 Y 6 M 10 D"), in one
 * unit ("8 Months", "10 Days", "2 Wks") or as a date of birth; all of them are
 * read, so 8 months is never 8 years. "M" after a "Y" part is months; "/ M" after
 * an age is the sex; a bare "5 M" with no year part is read as 5 years, male.
 * The age is kept in years (fractional under 18), with whole days when months,
 * days or a date of birth were printed, the band, and the text as printed.
 * `today` is only for a date of birth with no report date (tests pass it).
 */
export function parsePatient(text: string, today: Date = new Date()): Patient {
  const patient: Patient = {};
  const header = withoutOtherPeople(text);

  const normalizeSex = (raw: string | undefined): "M" | "F" | undefined => {
    const v = (raw || "").trim().toLowerCase();
    if (!v) return undefined;
    if (v === "m" || v.startsWith("male")) return "M";
    if (v === "f" || v.startsWith("female")) return "F";
    return undefined;
  };

  /** Record the age from whole days (child formats) or years, with the text as printed. */
  const setAgeDays = (days: number, ageText: string) => {
    if (patient.age != null || !Number.isFinite(days) || days < 0 || days > 130 * DAYS_PER_YEAR) return;
    const years = days / DAYS_PER_YEAR;
    patient.ageDays = Math.round(days);
    patient.age = years >= 18 ? Math.floor(years) : Math.round(years * 1000) / 1000;
    patient.ageText = ageText.trim();
    patient.ageSource = "printed";
  };

  // An age in one unit ("18 Months", "40 Years"): years stay whole and carry no
  // day count; months, weeks and days are converted, so 18 months is 1.5 years.
  const setAge = (raw: string | undefined, matched = "") => {
    if (patient.age != null || !raw) return;
    const n = Number(raw);
    const unit = new RegExp(`${raw}\\s*(months?|mths?|mos?|weeks?|wks?|days?)\\b`, "i").exec(matched)?.[1]?.toLowerCase() ?? "";
    const ageText = new RegExp(`${raw}\\s*${AGE_WORD}?`, "i").exec(matched)?.[0] ?? raw;
    if (unit) {
      if (n <= 0) return;
      const days = unit.startsWith("d") ? n : unit.startsWith("w") ? n * 7 : n * DAYS_PER_MONTH;
      setAgeDays(days, ageText);
      return;
    }
    if (Number.isFinite(n) && n > 0 && n < 130) {
      patient.age = n;
      patient.ageText = ageText.trim();
      patient.ageSource = "printed";
    }
  };

  // 0) Years with months (and days): "0 Y 6 M 10 D", "30 Y 7 M 0 D", "1 Yr 2 Mon",
  //    optionally followed by the sex ("1 Y 6 M / F").
  const compound = new RegExp(
    String.raw`\b(\d{1,3})\s*(?:years?|yrs?|y)\.?[\s,/]*(\d{1,2})\s*(?:months?|mons?|mths?|mos?|m)\.?(?![a-z])(?:[\s,/]*(\d{1,2})\s*(?:days?|d)\b\.?)?(?:\s*[/,\-]?\s*(male|female|m|f)\b)?`,
    "i"
  ).exec(header);
  if (compound) {
    const days = Number(compound[1]) * DAYS_PER_YEAR + Number(compound[2]) * DAYS_PER_MONTH + Number(compound[3] ?? 0);
    const sexPart = compound[4] ? compound[0].lastIndexOf(compound[4]) : -1;
    if (days > 0) setAgeDays(days, sexPart >= 0 ? compound[0].slice(0, sexPart).replace(/[\s/,-]+$/, "") : compound[0]);
    patient.sex = normalizeSex(compound[4]) ?? patient.sex;
  }

  // 1) Combined "Age/Sex: 40 Years / Female" (also Age-Gender, Age & Sex).
  const combined = new RegExp(
    `\\bage\\s*[/&,\\-]\\s*(?:sex|gender)\\s*[:\\-]?\\s*` +
      `(\\d{1,3})\\s*${AGE_WORD}?\\s*[/,\\-]?\\s*(male|female|m|f)\\b`,
    "i"
  ).exec(header);
  if (combined) {
    setAge(combined[1], combined[0]);
    patient.sex = patient.sex ?? normalizeSex(combined[2]);
  }

  // 2) Reversed "Sex/Age: Female / 29 Years".
  const reversed = new RegExp(
    `\\b(?:sex|gender)\\s*[/&,\\-]\\s*age\\s*[:\\-]?\\s*` +
      `(male|female|m|f)\\s*[/,\\-]?\\s*(\\d{1,3})\\s*${AGE_WORD}?\\b`,
    "i"
  ).exec(header);
  if (reversed) {
    patient.sex = patient.sex ?? normalizeSex(reversed[1]);
    setAge(reversed[2], reversed[0]);
  }

  // 3) Standalone "Sex: Male" / "Gender : F".
  if (!patient.sex) {
    const sex = /\b(?:sex|gender)\s*[:-]?\s*(male|female|m|f)\b/i.exec(header);
    patient.sex = normalizeSex(sex?.[1]);
  }

  // 4) Bare "34Y/M" or "34 Yrs / Female" with no labels at all.
  if (!patient.sex || patient.age == null) {
    const bare = new RegExp(`\\b(\\d{1,3})\\s*${AGE_WORD}\\s*[/,\\-]\\s*(male|female|m|f)\\b`, "i").exec(header);
    if (bare) {
      setAge(bare[1], bare[0]);
      patient.sex = patient.sex ?? normalizeSex(bare[2]);
    }
  }

  // 5) Standalone "Age: 40" / "Age 40 Years" / "Age: 8 Months".
  if (patient.age == null) {
    const age = new RegExp(`\\bage\\s*[:\\-]?\\s*(\\d{1,3})\\s*${AGE_WORD}?\\b`, "i").exec(header);
    setAge(age?.[1], age?.[0]);
  }

  // 6) A date of birth, counted to the report's own date.
  if (patient.age == null) {
    const fromDob = ageFromDob(header, today);
    if (fromDob) {
      setAgeDays(fromDob.days, `born ${fromDob.dobText}`);
      if (patient.age != null) patient.ageSource = fromDob.source;
    }
  }

  const band = ageBandOf(patient);
  if (band) patient.ageBand = band;

  // Pregnancy, only for a woman (or a patient whose sex is not printed) of
  // child-bearing age; a newborn report's "gestational age 38 weeks" is the baby's.
  const mayBePregnant = patient.sex !== "M" && (patient.age === undefined || (patient.age >= 10 && patient.age < 60));
  if (mayBePregnant) {
    const pregnancy = parsePregnancy(header);
    if (pregnancy.pregnant) {
      patient.pregnant = true;
      if (pregnancy.trimester) patient.trimester = pregnancy.trimester;
    }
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
  const yoga = yogaHit ? getInstantYogaRecommendation(yogaHit.slug, patient) : null;
  const yogaRecommendation: AyurvedaYogaRecommendation | null =
    yoga && yogaHit?.tier === "risk" ? { ...yoga, diseaseName: `${yoga.diseaseName} (risk range)` } : yoga;

  // Deterministic organ-element analysis — reference-range based, always available.
  const medicalAnalysis: ElementOrganAnalysis[] = base.labCatalog.length
    ? analyzeElementsDeterministic(base.labCatalog, patient)
    : [];

  const primary = hits[0] ?? null;
  const planned = carePlanSubject(hits);
  const carePlan = planned ? await buildCarePlan(planned.slug, { patient }) : null;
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

/**
 * What the reader must know about whose report this is: an unknown age (adult
 * ranges are used), a child (printed ranges decide, no adult advice), an age
 * counted from a date of birth to today, and a stated pregnancy.
 */
function patientNotes(patient: Patient, noText: boolean): string[] {
  if (noText) return [];
  const notes: string[] = [];
  const band = ageBandOf(patient);
  if (!band) {
    notes.push(
      "The report does not show the patient's age, so adult ranges and adult advice are used. If this report is for a child, follow the paediatrician and the lab's printed ranges."
    );
  } else if (isChildBand(band)) {
    const asPrinted = patient.ageText ? ` (age as printed: ${patient.ageText})` : "";
    notes.push(
      `This report is for a child${asPrinted}. Values are judged against the lab's printed ranges, which are set for the child's age; a value with no printed range is not marked high or low. Advice is written for a child: no adult doses or habits.`
    );
  }
  if (patient.ageSource === "dob-analysis-date") {
    notes.push("The age was counted from the date of birth to today, because the report shows no collection or report date.");
  }
  if (patient.pregnant) {
    const trimester = patient.trimester ? ` (${["first", "second", "third"][patient.trimester - 1]} trimester)` : "";
    notes.push(
      `This report states a pregnancy${trimester}. Haemoglobin is judged against the WHO pregnancy cut-offs; other ranges, such as thyroid, change in pregnancy, so review them with your obstetrician.`
    );
  }
  return notes;
}

/** A test printed twice with different values: say which value decides, so neither is silently dropped. */
function duplicateNotes(labCatalog: LabCatalogRow[]): string[] {
  const notes: string[] = [];
  for (const kept of labCatalog) {
    if (!kept.elementKey) continue;
    const others = labCatalog.filter((r) => r.duplicateOf === kept.elementKey);
    if (!others.length) continue;
    const name = kept.elementName ?? kept.testName;
    const unit = kept.unit ? ` ${kept.unit}` : "";
    const values = [kept, ...others].map((r) => r.valueRaw).join(" and ");
    const why = kept.refLow !== undefined || kept.refHigh !== undefined ? ", the value with a printed range" : "";
    notes.push(
      `${name} is printed more than once with different values (${values}${unit}). The verdict uses ${kept.valueRaw}${unit}${why}; check the other against your paper report.`
    );
  }
  return notes;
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
      organReport: buildOrganReport(text, parsePatient(text), buildLabCatalog(text)),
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
    organReport: buildOrganReport(text, patient, labCatalog),
    labCatalog,
    reproductiveFindings: inferReproductiveFindings(labCatalog, text, patient),
    formulaGaps: gaps,
    reportLexicon: getReportLexiconMeta(),
    notes: [
      ...patientNotes(patient, tooShort),
      ...duplicateNotes(labCatalog),
      ...gapNotes(gaps),
      ...(tooShort
        ? [
            "No readable text was found. If this is a scan, the text reader could not read it: upload the lab's original PDF, or a clearer scan (150 dpi or better, upright and flat)."
          ]
        : []),
      ...(medicalish
        ? []
        : [
            "Warning: this document may not be a medical report. Detection can produce false positives."
          ]),
      "Lab values are judged against this app's sourced reference ranges, and the range printed on your report is shown beside each value; for a child, and for troponin, the printed range decides. Disease detection combines lab values with keyword matching.",
      "Educational only — flags are not a diagnosis. Do not upload PHI; use de-identified reports."
    ]
  };
}


export type Modality = "imaging" | "clinical" | "signal";
export type RiskLevel = "low" | "medium" | "high";
export type ModelKind = "open-source-pretrained" | "self-trained" | "rule-based";

/** Why an imaging model does not answer (the metrics-summary contract). */
export type NotServedReason = "withdrawn" | "leakage" | "duplicates" | "stale" | "not-evaluated" | "no-model";

/** What a model promoted from its rebuilt dataset is for, in words (never a number). Mirrors the backend. */
export type TaskWording = {
  name: string;
  task: string;
  dataset: string;
  datasetUrl: string | null;
  licence: string | null;
  splitLevel: string | null;
  splitNote: string | null;
  modelCard: string | null;
  positiveLabel: string | null;
  negativeLabel: string | null;
};

/** Mirrors src/diseases/evaluation.ts on the backend. */
export type Evaluation =
  | {
      /** A served imaging model. Only this kind carries measured numbers. */
      kind: "held-out";
      status: "measured";
      model: string;
      n: number;
      accuracy: number;
      ci95: [number, number];
      precision: number | null;
      recall: number | null;
      auroc: number | null;
      aurocCi95: [number, number] | null;
      sensitivity: number | null;
      sensitivityCi95: [number, number] | null;
      specificity: number | null;
      specificityCi95: [number, number] | null;
      brier: number | null;
      ece: number | null;
      threshold: number | null;
      metadataOnlyAccuracy: number | null;
      leakage: "ok" | "bytes-signal";
      duplicates: { verdict: string; exactCrossSplit: number; crossRate: number | null; baseRate: number | null };
      servable: true;
      notServedReason: null;
      artifactSha256: string | null;
      metaSha256: string | null;
      testManifestSha256: string | null;
      evaluatedAt: string | null;
      dataset: string | null;
      note: string | null;
      /** The promoted model's task (the page title and description already use it); null otherwise. */
      task?: TaskWording | null;
    }
  | {
      /** An imaging model that does not answer: status, reason and dataset only, never a number. */
      kind: "not-served";
      status: "measured" | "no-model" | "stale" | "withdrawn" | "unknown";
      servable: false;
      notServedReason: NotServedReason;
      reason: string;
      withdrawn: { reason: string; since: string | null } | null;
      hasModel: boolean;
      dataset: string | null;
      task?: TaskWording | null;
    }
  | { kind: "rule-tests"; passed: number; total: number; note: string }
  | { kind: "not-evaluated"; reason: string; hasModel: boolean };

export type DiseaseInputField = {
  name: string;
  label: string;
  kind: "number" | "text" | "select" | "boolean";
  unit?: string;
  options?: string[];
  min?: number;
  max?: number;
  required?: boolean;
  helpText?: string;
};

export type DiseaseInputSpec =
  | { kind: "image"; acceptedMimeTypes: string[] }
  | { kind: "form"; fields: DiseaseInputField[] };

export type DiseaseSummary = {
  slug: string;
  name: string;
  category: "imaging" | "clinical" | "signal";
  modality: Modality;
  description: string;
  modelKind: ModelKind;
  modelNotes: string;
  inputSpec: DiseaseInputSpec;
  /** What is honestly known about the model. */
  evaluation: Evaluation;
  /** Held-out accuracy (0..1) only when the model is served; null otherwise (and always for rules). */
  accuracy: number | null;
};

export type Prediction = {
  classification: string;
  confidence: number;
  riskLevel: RiskLevel;
  signals: { label: string; value: string | number }[];
  rationale: string;
  /**
   * Imaging only: the raw model score for the positive answer and its threshold.
   * Not a calibrated probability, so it is shown as a score from 0 to 1 with the
   * risk band, never as a percentage confidence. Mirrors src/diseases/types.ts.
   */
  score?: { value: number; threshold: number; calibrated: false };
};

export type Resolution = {
  forRiskLevel: RiskLevel;
  steps: string[];
};

export type Solution = {
  immediateActions: string[];
  followUp: string[];
  patientEducation: string[];
};

export type Exercise = {
  name: string;
  description: string;
  frequency: string;
  intensity: "low" | "moderate" | "high";
  cautions: string[];
};

export type Medication = {
  name: string;
  dose: string;
  schedule: string;
  rationale: string;
  cautions: string[];
};

export type Hospital = {
  name: string;
  city: string;
  country: string;
};

export type Doctor = {
  name: string;
  specialty: string;
  yearsOfExperience: number;
  hospital: Hospital;
  bio: string;
  medications: Medication[];
};

export type Affirmation = {
  theme: string;
  statement: string;
};

export type CarePlan = {
  diseaseSlug: string;
  diseaseName: string;
  synthetic: true;
  generatedAt: string;
  exercises: Exercise[];
  topDoctors: Doctor[];
  affirmations: Affirmation[];
  disclaimers: string[];
  /** Who the plan is written for. "child": activity for the age, no adult doses, no medicines table. Absent means adult. */
  audience?: "adult" | "child";
  /** Shown in place of the medicines table when `medications` lists none (a child's plan, or no curated list). */
  medicationNote?: string;
};

export type DiseasePipelineResult = {
  disease: { slug: string; name: string };
  detection: Prediction;
  resolution: Resolution;
  solution: Solution;
  carePlan?: CarePlan | null;
};

export type DiseaseHit = {
  slug: string;
  name: string;
  score: number;
  riskLevel?: "low" | "medium" | "high";
  evidence: string[];
  evidenceSnippets: string[];
  /** "risk": a guideline risk range (ADA prediabetes), not a diagnosis. */
  tier?: "risk";
  /** "lab-defined": a lab finding (anaemia, thyroid) that is not a registry disease: no disease page, no care plan. */
  kind?: "lab-defined";
};

export type ElementStatus = "low" | "normal" | "high" | "not-found";

export type OrganBodyRegion =
  | "head"
  | "neck"
  | "chest"
  | "upper-abdomen"
  | "mid-abdomen"
  | "lower-abdomen"
  | "skeleton";

/** How far out of range, independent of direction. See src/report/buildOrganReport.ts. */
export type ElementSeverity = "critical" | "out-of-range" | "borderline";

export type OrganElementResult = {
  key: string;
  name: string;
  unit: string;
  normalText: string;
  whyNormalMatters: string;
  fixes: string[];
  measuredValue?: number;
  measuredUnit?: string;
  status: ElementStatus;
  /** Graded severity from the trained KB. Absent when normal. */
  severity?: ElementSeverity;
  /** Trained-KB band label, e.g. "Borderline high". */
  bandLabel?: string;
  /** The range the verdict was actually based on. */
  rangeText?: string;
  statusNote: string;
};

export type OrganReportEntry = {
  organSlug: string;
  organName: string;
  bodyRegion: OrganBodyRegion;
  summary: string;
  elements: OrganElementResult[];
  hasData: boolean;
  overallStatus: ElementStatus;
  /** True if any element crossed a critical ("panic") threshold. */
  hasCritical?: boolean;
};

/**
 * Age band from the parsed age (mirrors src/report/interpretLab.ts):
 * newborn under 28 days, infant under 1 year, toddler 1 to under 3,
 * child 3 to under 10, adolescent 10 to under 18, adult 18 and over.
 * No band when the age is unknown.
 */
export type AgeBand = "newborn" | "infant" | "toddler" | "child" | "adolescent" | "adult";

/** The patient as read from the report header. Every field is absent when the report does not show it. */
export type ReportPatient = {
  sex?: "M" | "F";
  /** Age in years; fractional for a child (8 months is about 0.67). */
  age?: number;
  /** Age in whole days, when months, days or a date of birth were printed. */
  ageDays?: number;
  ageBand?: AgeBand;
  /** The age exactly as printed, for display ("0 Y 6 M 10 D", "8 Months"). */
  ageText?: string;
  /**
   * Where the age came from: "printed" age, "dob" with the report date, or
   * "dob-analysis-date" when no report date was printed and the age is counted to the day of analysis.
   */
  ageSource?: "printed" | "dob" | "dob-analysis-date";
  /** True only when the report states a pregnancy (never from a "pregnancy test" line). */
  pregnant?: boolean;
  trimester?: 1 | 2 | 3;
};

export type OrganReport = {
  organs: OrganReportEntry[];
  organsWithData: number;
  totalMeasured: number;
  /** Sex/age from report header when the analyzer could parse it. */
  patient?: ReportPatient;
};

export type LabCatalogRow = {
  testName: string;
  value: number;
  valueRaw: string;
  unit?: string;
  organSlug?: string;
  organName?: string;
  elementKey?: string;
  elementName?: string;
  refLow?: number;
  refHigh?: number;
  refText?: string;
  printedFlag?: "H" | "L";
};

export type ReportLexiconMeta = {
  loaded: boolean;
  sourcePdf?: string;
  trainedAt?: string;
  matchedRows?: number;
};

export type CorpusElementStats = {
  elementKey: string;
  name: string;
  unit: string;
  reportCount: number;
  valueCount: number;
  avg: number;
  min: number;
  max: number;
  pctLow: number;
  pctHigh: number;
  pctNormal: number;
};

export type CorpusOrganAggregateEntry = {
  organSlug: string;
  organName: string;
  reportCount: number;
  elements: CorpusElementStats[];
  topUnmappedTests: { testName: string; count: number }[];
};

export type CorpusOrganAggregate = {
  version: number;
  builtAt: string;
  sources: string[];
  totalReports: number;
  totalRows: number;
  organs: CorpusOrganAggregateEntry[];
};

export type CorpusAggregateMeta = {
  loaded: boolean;
  totalReports?: number;
  builtAt?: string;
  sources?: string[];
};

export type YogaPractice = {
  name: string;
  purpose?: string;
  howTo?: string;
  duration?: string;
  frequency?: string;
};

export type YogaRecommendation = {
  diseaseSlug: string;
  diseaseName: string;
  intent: string;
  asanas: YogaPractice[];
  pranayama: YogaPractice[];
  contraindications: string[];
  citations: Array<{ sourceId: string; sourceTitle: string; url: string; quote: string }>;
  meta: { llmProvider: string; embeddingProvider: string; indexedChunksScanned: number };
};

export type ElementOrganAnalysis = {
  elementKey: string;
  elementName: string;
  organSlug: string;
  organName: string;
  organMechanism: string;
  measuredValue?: number;
  measuredUnit?: string;
  /** Reference range used for the flag (printed-on-report or standard). */
  referenceText?: string;
  /** Standard lab flag: "H" above range, "L" below, "" in range. */
  flag?: "H" | "L" | "";
  status: "low" | "normal" | "high" | "abnormal" | "informational";
  /** Graded band label from the trained KB, e.g. "Above desirable", "Deficiency". */
  band?: string;
  /** Where the reference range was trained from. */
  rangeSource?: { org: string; guideline?: string; year?: number; url?: string };
  /** The range the lab printed on the report (cross-check next to the trained range). */
  printedRange?: string;
  whatItMeans: string;
  howToFix: string[];
  urgency: "routine" | "soon" | "urgent";
  citations: Array<{ sourceId: string; sourceTitle: string; url: string }>;
  /** Set when the value could not be judged, with the reason (a child's value with no printed range). Mirrors src/medical/recommend.ts. */
  notJudged?: string;
};

/** A named reproductive-health finding (semen analysis, female fertility). Mirrors src/report/inferReproductiveFindings.ts. */
export type ReproductiveFinding = {
  key: string;
  label: string;
  severity: "info" | "low" | "medium" | "high";
  detail: string;
  evidence: string[];
};

/** A clinical formula with a marker on the report but missing inputs, so it was not run. Mirrors ClinicalRiskGap in src/report/labsToClinicalForm.ts. */
export type FormulaGap = { slug: string; reason: string };

/** How a scanned PDF was read by the server's text reader (OCR). Present only when OCR supplied the text. */
export type ReportOcrInfo = {
  /** Mean word confidence over the whole page, 0 to 100. */
  meanConfidence: number;
  /** Mean word confidence over the lines that carry a lab value (a test name and a number), 0 to 100. The clarity check uses this. */
  valueConfidence?: number;
  /** Lab-value lines read below the clarity threshold: the UI asks the reader to check these against the paper report. */
  lowConfidenceLines?: string[];
  pagesRead: number;
  /** Pages that were blank or could not be rendered. */
  pagesSkipped: number;
  /** 1-based numbers of the skipped pages. */
  skippedPages?: number[];
};

export type ReportAnalysisResult = {
  input?: { kind: "pdf" | "text" | "xlsx" | "csv"; filename?: string; pages?: number; ocr?: ReportOcrInfo };
  extracted: { pages?: number; textPreview: string; charCount: number };
  detectedDiseases: DiseaseHit[];
  primaryDisease: DiseaseHit | null;
  carePlan: CarePlan | null;
  organReport?: OrganReport;
  labCatalog?: LabCatalogRow[];
  /** Named findings on a fertility report (oligo, astheno, terato, pyospermia). */
  reproductiveFindings?: ReproductiveFinding[];
  /** Clinical formulas that could not run for missing inputs (or were skipped as adult-only). */
  formulaGaps?: FormulaGap[];
  reportLexicon?: ReportLexiconMeta;
  yogaRecommendation?: YogaRecommendation | null;
  yogaNote?: string;
  medicalAnalysis?: ElementOrganAnalysis[];
  medicalAnalysisNote?: string;
  notes: string[];
};

/** Where a background report job has got to. Mirrors src/report/reportJobs.ts. */
export type ReportJobProgress = {
  phase: "queued" | "reading" | "ocr" | "analyzing" | "done" | "failed" | "cancelled";
  /** Plain words for the UI: "Waiting: 1 report ahead of yours", "Reading page 37 of 150 (scanned)". */
  message: string;
  pagesTotal?: number;
  /** The page being read now, 1-based. */
  page?: number;
  pagesRead: number;
  pagesSkipped: number;
  /** Reports ahead of this one while queued. */
  queuePosition?: number;
};

/** GET /api/report/jobs/:id. `result` has exactly the shape of the synchronous POST /api/report/analyze answer. */
export type ReportJobView = {
  ok: true;
  jobId: string;
  state: "queued" | "running" | "done" | "failed" | "cancelled";
  progress: ReportJobProgress;
  /** ISO 8601 times. */
  createdAt: string;
  startedAt?: string;
  finishedAt?: string;
  /** Present when state is "done". */
  result?: ReportAnalysisResult;
  /** Present when state is "failed": the same status and code the synchronous route would answer (415, 422, 503 ocr_unavailable, 500). */
  error?: { status: number; code: string; message: string };
};

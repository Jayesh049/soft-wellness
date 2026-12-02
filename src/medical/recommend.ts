import type { Prisma } from "@prisma/client";
import { QuestionKind } from "@prisma/client";
import { prisma } from "../lib/prisma.js";
import { embedText, getActiveEmbedProvider } from "../rag/embed.js";
import { cosineSimilarity } from "../rag/similarity.js";
import { synthesizeFreeLlm } from "../llm/freeLlm.js";
import type { LabCatalogRow } from "../report/buildLabCatalog.js";
import { fixesForValue, indexElementsByKey, organSummaryBySlug } from "../report/organPanels.js";
import { infantConjugatedJaundice } from "../report/inferDiseasesFromLabs.js";
import {
  ageBandOf,
  ageInDays,
  CHILD_NOT_JUDGED,
  formatRange,
  interpretRow,
  isChildBand,
  NO_CHILD_RANGE_TEXT,
  NO_UNIT_NOR_RANGE_TEXT,
  rangeTextIsNoisy,
  toSimpleStatus,
  type LabStatus,
  type Patient
} from "../report/interpretLab.js";

const TOP_K = Math.min(Math.max(Number(process.env.MEDICAL_TOP_K ?? "8"), 2), 20);
const MAX_CHUNKS_SCAN = Math.min(
  Math.max(Number(process.env.MEDICAL_MAX_CHUNKS ?? "5000"), 100),
  20_000
);

export type ElementOrganAnalysis = {
  elementKey: string;
  elementName: string;
  organSlug: string;
  organName: string;
  /** One sentence: how this organ uses this element. */
  organMechanism: string;
  measuredValue?: number;
  measuredUnit?: string;
  /** Reference range used for the flag (printed-on-report or standard). */
  referenceText?: string;
  /** Standard lab flag for the value: "H" above range, "L" below, "" in range. */
  flag?: "H" | "L" | "";
  status: "low" | "normal" | "high" | "abnormal" | "informational";
  /** Graded band label from the trained KB, e.g. "Above desirable", "Deficiency". */
  band?: string;
  /** Where the reference range was trained from (org + guideline + url). */
  rangeSource?: { org: string; guideline?: string; year?: number; url?: string };
  /** The range the lab printed on the report, kept as a cross-check next to the trained range. */
  printedRange?: string;
  /** Plain-English explanation of the patient's specific value. */
  whatItMeans: string;
  /** 3–5 actionable guidance points: diet, lifestyle, when to see doctor. */
  howToFix: string[];
  /**
   * Set when a value could not be judged, with the reason (a child's value with
   * no printed range). The Overview counts these, so it never says every value
   * is in range when some were not judged.
   */
  notJudged?: string;
  urgency: "routine" | "soon" | "urgent";
  citations: Array<{ sourceId: string; sourceTitle: string; url: string }>;
};

/* ──────────────────────────────────────────────────────────────────────────
 * Deterministic organ-element analysis (default path).
 *
 * Computes status/flags directly from reference ranges (the lab's own printed
 * range if present, else built-in sex/age-aware ranges) — no LLM, no corpus,
 * always available and reproducible. The LLM/RAG path below is optional
 * enrichment only (set MEDICAL_LLM_ENRICH=1).
 *
 * RAG does NOT parse lab values or set High/Low flags — that is always
 * deterministic (parseLabTableRows → interpretRow). Medical corpus retrieval
 * only rephrases explanations after flags exist. See docs/report-reading-accuracy.md.
 * ────────────────────────────────────────────────────────────────────────── */

function urgencyFor(status: LabStatus): "routine" | "soon" | "urgent" {
  if (status === "critical-high" || status === "critical-low") return "urgent";
  if (status === "low" || status === "high") return "soon";
  return "routine";
}

/** Said for a baby's raised direct (conjugated) bilirubin (AAP 2022): soon, not at the next routine visit. */
export const CONJUGATED_JAUNDICE_TIMING =
  "see the pediatrician soon, within the next few days: a raised direct (conjugated) bilirubin in a baby needs a prompt check of the liver and bile ducts.";

function doctorTiming(status: LabStatus, child: boolean): string {
  if (child && status !== "critical-high" && status !== "critical-low") {
    return "discuss this result with the child's pediatrician.";
  }
  if (status === "critical-high" || status === "critical-low")
    return "this is a markedly abnormal value — seek medical care promptly.";
  return "discuss this result with your doctor within 1 to 2 weeks.";
}

function severityRank(status: ElementOrganAnalysis["status"]): number {
  if (status === "low" || status === "high") return 3;
  if (status === "abnormal") return 2;
  return 0;
}

/**
 * A one-sided range in words for a sentence, as the journal shows it:
 * "≥ 5.38 ng/mL" reads "5.38 ng/mL or above", "< 5.7 %" reads "below 5.7 %".
 */
function rangeInWords(range: string): string {
  const m = range.match(/^\s*(≤|<=|≥|>=|<|>)\s*(-?\d[\d,]*(?:\.\d+)?)\s*(.*)$/);
  if (!m) return range;
  const [, op, num, rest] = m;
  const amount = `${num}${rest ? ` ${rest.trim()}` : ""}`;
  if (op === "≤" || op === "<=") return `${amount} or below`;
  if (op === "≥" || op === ">=") return `${amount} or above`;
  return op === "<" ? `below ${amount}` : `above ${amount}`;
}

function buildWhatItMeans(
  name: string,
  simple: ElementOrganAnalysis["status"],
  status: LabStatus,
  valueStr: string,
  rangeStr: string,
  why: string
): string {
  if (simple === "normal") {
    return `Your ${name} is ${valueStr}, in range (${rangeInWords(rangeStr)}). ${why}`;
  }
  if (simple === "informational") {
    // No range to judge it by: say so, never "outside the range".
    const reason =
      rangeStr === NO_CHILD_RANGE_TEXT
        ? `It ${CHILD_NOT_JUDGED}: the report prints no children's range for it, so it is not marked high or low. Ask the pediatrician what it means at the child's age.`
        : rangeStr === NO_UNIT_NOR_RANGE_TEXT
          ? "No unit or range was printed with it, so it is not marked high or low; check the unit on your paper report."
          : "It is reported for information; it has no reference range, so it is not marked high or low.";
    return `Your ${name} is ${valueStr}. ${reason} ${why}`;
  }
  const dir = simple === "high" ? "above" : simple === "low" ? "below" : "outside";
  const crit =
    status === "critical-high" || status === "critical-low"
      ? " This is a markedly abnormal value."
      : "";
  return `Your ${name} is ${valueStr}, ${dir} the range (${rangeInWords(rangeStr)}).${crit} ${why}`;
}

/**
 * Build per-element analysis deterministically from organ-panel reference
 * ranges. Returns abnormal results first.
 */
export function analyzeElementsDeterministic(
  labRows: LabCatalogRow[],
  patient?: Patient
): ElementOrganAnalysis[] {
  const byKey = indexElementsByKey();
  const organSummaries = organSummaryBySlug();
  const out: ElementOrganAnalysis[] = [];
  const child = isChildBand(ageBandOf(patient));
  const ageDays = ageInDays(patient);
  const conjugated = infantConjugatedJaundice(labRows, patient);

  for (const row of labRows) {
    if (!row.elementKey || !row.organSlug) continue;
    const el = byKey.get(row.elementKey);
    if (!el) continue;

    const interp = interpretRow(
      {
        value: row.value,
        unit: row.unit,
        refLow: row.refLow,
        refHigh: row.refHigh,
        refText: row.refText
      },
      el,
      patient
    );
    const simple = toSimpleStatus(interp.status);
    const notJudged = simple === "informational" && interp.range.text === NO_CHILD_RANGE_TEXT ? CHILD_NOT_JUDGED : undefined;
    const babyCholestasis = conjugated !== undefined && el.key === "direct-bilirubin";
    const unit = row.unit ?? el.unit;
    const valueStr = `${row.valueRaw}${unit ? " " + unit : ""}`;
    const trained = interp.range.source === "trained";
    const printed = interp.range.source === "printed";

    // Cite the trained KB's actual source when it decided the verdict, else the
    // report's printed range, else the generic standard-ranges note.
    const citation = trained && interp.rangeSource
      ? {
          sourceId: `ref-${el.key}`,
          sourceTitle: `Reference: ${interp.rangeSource.org}${interp.rangeSource.guideline ? " — " + interp.rangeSource.guideline : ""}`,
          url: interp.rangeSource.url ?? ""
        }
      : {
          sourceId: printed ? "lab-printed-range" : "standard-ranges",
          sourceTitle: printed
            ? "Reference range printed on your report"
            : "Standard clinical reference ranges (Mayo Clinic, ADA, WHO)",
          url: ""
        };

    out.push({
      elementKey: el.key,
      elementName: el.name,
      organSlug: row.organSlug,
      organName: row.organName ?? el.organName,
      organMechanism: organSummaries.get(row.organSlug) ?? el.whyNormalMatters,
      measuredValue: Number.isFinite(row.value) ? row.value : undefined,
      measuredUnit: unit,
      referenceText: interp.range.text,
      flag: interp.flag,
      status: simple,
      band: interp.band?.label,
      rangeSource: interp.rangeSource,
      // OCR debris in the printed range column is shown re-rendered from its bounds.
      printedRange:
        interp.printedRange && rangeTextIsNoisy(interp.printedRange.text, row.value)
          ? formatRange(interp.printedRange.low, interp.printedRange.high, unit)
          : interp.printedRange?.text,
      whatItMeans: buildWhatItMeans(
        el.name,
        simple,
        interp.status,
        valueStr,
        interp.range.text,
        el.whyNormalMatters
      ),
      howToFix:
        simple === "normal"
          ? [
              "Maintain your current diet and lifestyle.",
              "Continue routine check-ups.",
              "When to see a doctor: at your next scheduled visit."
            ]
          : [
              // Advice follows the direction of the value; a child gets no adult habits or doses.
              ...fixesForValue(el.fixes, simple === "low" || simple === "high" ? simple : "none", child, {
                fixesFor: el.fixesFor,
                ageDays
              }),
              `When to see a doctor: ${babyCholestasis ? CONJUGATED_JAUNDICE_TIMING : doctorTiming(interp.status, child)}`
            ],
      urgency: babyCholestasis && urgencyFor(interp.status) === "routine" ? "soon" : urgencyFor(interp.status),
      citations: [citation],
      ...(notJudged ? { notJudged } : {})
    });
  }

  return out.sort((a, b) => severityRank(b.status) - severityRank(a.status));
}

function embeddingFromJson(value: Prisma.JsonValue | null): number[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value.every((x) => typeof x === "number") ? (value as number[]) : undefined;
}

function extractFirstJsonArray(text: string): any[] {
  const t = text.trim();
  const start = t.indexOf("[");
  const end = t.lastIndexOf("]");
  if (start === -1 || end === -1 || end <= start) {
    // Try extracting from a JSON object wrapper
    const objStart = t.indexOf("{");
    if (objStart !== -1) {
      const objEnd = t.lastIndexOf("}");
      if (objEnd > objStart) {
        const obj = JSON.parse(t.slice(objStart, objEnd + 1));
        const arr = obj.analyses ?? obj.elements ?? obj.results ?? obj.data ?? null;
        if (Array.isArray(arr)) return arr;
      }
    }
    throw new Error("Model output did not contain a JSON array.");
  }
  return JSON.parse(t.slice(start, end + 1));
}

async function fetchMedicalCorpus(): Promise<Array<{ id: string; content: string; embedding: Prisma.JsonValue; meta: Prisma.JsonValue }>> {
  return prisma.ragChunk.findMany({
    where: {
      question: {
        kind: QuestionKind.BANK,
        slug: { startsWith: "med_src_" }
      }
    },
    select: { id: true, content: true, embedding: true, meta: true },
    take: MAX_CHUNKS_SCAN,
    orderBy: { createdAt: "desc" }
  });
}

async function findTopKChunks(
  queryText: string,
  corpus: Awaited<ReturnType<typeof fetchMedicalCorpus>>
): Promise<Array<{ content: string; meta: any; score: number }>> {
  const queryVec = await embedText(queryText, { purpose: "query" });
  const matches: Array<{ score: number; content: string; meta: any }> = [];
  for (const c of corpus) {
    const emb = embeddingFromJson(c.embedding);
    if (!emb?.length || emb.length !== queryVec.length) continue;
    matches.push({ score: cosineSimilarity(queryVec, emb), content: c.content, meta: c.meta });
  }
  matches.sort((a, b) => b.score - a.score);
  return matches.slice(0, TOP_K);
}

/**
 * Analyzes lab elements from a patient report using the MBBS medical corpus.
 * Queries the medical RAG, then asks an LLM to explain each element:
 * which organ it's from, what the value means, how to fix it.
 *
 * Returns an empty array if the medical corpus has not been trained yet.
 */
export async function analyzeElementsWithMedicalCorpus(
  labRows: LabCatalogRow[]
): Promise<ElementOrganAnalysis[]> {
  // Only analyse rows with a known element key and organ mapping
  const mappedRows = labRows.filter((r) => r.elementKey && r.organSlug);
  if (!mappedRows.length) return [];

  // Load corpus once
  const corpus = await fetchMedicalCorpus();
  if (!corpus.length) return [];

  // Build a combined query representing the full lab panel
  const elementsSummary = mappedRows
    .map((r) => `${r.elementName ?? r.testName} (${r.organName ?? r.organSlug}): ${r.valueRaw}${r.unit ? " " + r.unit : ""}`)
    .join(", ");
  const combinedQuery =
    `Lab report analysis: ${elementsSummary}. ` +
    `Explain which organ each element belongs to, what each value means, ` +
    `and how to fix any abnormal values through diet, lifestyle, and medical guidance.`;

  const topChunks = await findTopKChunks(combinedQuery, corpus);
  if (!topChunks.length) return [];

  const context = topChunks
    .map((m, i) => {
      const meta = (m.meta ?? {}) as any;
      return [
        `SOURCE_${i + 1}`,
        `id: ${String(meta.sourceId ?? "unknown")}`,
        `title: ${String(meta.sourceTitle ?? "unknown")}`,
        `url: ${String(meta.sourceUrl ?? "")}`,
        `excerpt: ${String(m.content).slice(0, 600)}`
      ].join("\n");
    })
    .join("\n\n");

  const elementsJson = JSON.stringify(
    mappedRows.map((r) => ({
      elementKey: r.elementKey,
      elementName: r.elementName ?? r.testName,
      organSlug: r.organSlug,
      organName: r.organName,
      measuredValue: r.value,
      measuredUnit: r.unit
    })),
    null,
    2
  );

  const system = [
    "You are a medical education assistant with MBBS-level knowledge.",
    "You must output ONLY valid JSON (no markdown, no extra text).",
    "Your role is to explain lab test results in plain language for patient education.",
    "This is educational only — not medical advice for any specific patient.",
    "Use the provided medical textbook sources as grounding for your explanations.",
    "",
    "Return a JSON array where each object has this exact shape:",
    "[{",
    '  "elementKey": string,',
    '  "elementName": string,',
    '  "organSlug": string,',
    '  "organName": string,',
    '  "organMechanism": string, // 1 sentence: how this organ uses/produces this element',
    '  "measuredValue": number | null,',
    '  "measuredUnit": string | null,',
    '  "status": "low" | "normal" | "high" | "abnormal",',
    '  "whatItMeans": string, // plain English explanation of this specific value',
    '  "howToFix": string[], // 3-5 actionable guidance points (diet, lifestyle, when to see doctor)',
    '  "urgency": "routine" | "soon" | "urgent",',
    '  "citations": [{"sourceId": string, "sourceTitle": string, "url": string}]',
    "}]",
    "",
    "Rules:",
    "- status: use normal ranges from standard medical practice (e.g. hemoglobin 12-17 g/dL)",
    "- urgency: routine = schedule follow-up, soon = see doctor within 2 weeks, urgent = see doctor this week",
    "- howToFix: always include 'When to see a doctor' as the final point",
    "- citations must reference the provided SOURCE_N ids above",
    "- If a value is normal, howToFix = ['Maintain current diet and lifestyle', 'Continue regular check-ups']",
    "- Output all elements provided, including normal ones",
  ].join("\n");

  const user = [
    "Lab elements to analyse:",
    elementsJson,
    "",
    "Medical textbook grounding sources:",
    context
  ].join("\n");

  const llm = await synthesizeFreeLlm(system, user);
  if (!llm.text) return [];

  let parsed: any[];
  try {
    parsed = extractFirstJsonArray(llm.text);
  } catch {
    return [];
  }

  const embeddingProvider = getActiveEmbedProvider();
  const sourceMap = new Map(
    topChunks.map((c, i) => [
      `SOURCE_${i + 1}`,
      { sourceId: String((c.meta as any)?.sourceId ?? ""), sourceTitle: String((c.meta as any)?.sourceTitle ?? ""), url: String((c.meta as any)?.sourceUrl ?? "") }
    ])
  );

  return parsed.map((item: any) => {
    const citations = Array.isArray(item.citations)
      ? (item.citations as any[]).map((c: any) => {
          const src = sourceMap.get(String(c.sourceId ?? "")) ?? null;
          return {
            sourceId: src?.sourceId ?? String(c.sourceId ?? ""),
            sourceTitle: src?.sourceTitle ?? String(c.sourceTitle ?? ""),
            url: src?.url ?? String(c.url ?? "")
          };
        })
      : [];

    return {
      elementKey: String(item.elementKey ?? ""),
      elementName: String(item.elementName ?? ""),
      organSlug: String(item.organSlug ?? ""),
      organName: String(item.organName ?? ""),
      organMechanism: String(item.organMechanism ?? ""),
      measuredValue: typeof item.measuredValue === "number" ? item.measuredValue : undefined,
      measuredUnit: item.measuredUnit ? String(item.measuredUnit) : undefined,
      status: ["low", "normal", "high", "abnormal"].includes(item.status) ? item.status : "abnormal",
      whatItMeans: String(item.whatItMeans ?? ""),
      howToFix: Array.isArray(item.howToFix) ? item.howToFix.map(String) : [],
      urgency: ["routine", "soon", "urgent"].includes(item.urgency) ? item.urgency : "routine",
      citations
    } satisfies ElementOrganAnalysis;
  });
}

import type { DiseasePipelineResult, DiseaseSummary } from "./types";

const KEY = "agents-assemble-history";

export type HistoryItem = {
  at: string;
  slug: string;
  name: string;
  classification: string;
  riskLevel: "low" | "medium" | "high";
  confidence: number;
  /**
   * Imaging only: SHA-256 of the evaluated artifact that answered. The timeline
   * shows a held-out accuracy only while the current evaluation has this hash.
   * Absent on items saved before it was recorded.
   */
  artifactSha256?: string | null;
  /**
   * Imaging only: the raw model score (0 to 1) for the positive answer. It is not a
   * calibrated probability, so imaging items show this score and the risk band, never
   * a percentage confidence. Absent on items saved before it was recorded.
   */
  score?: number | null;
};

export function loadHistory(): HistoryItem[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return [];
    return JSON.parse(raw) as HistoryItem[];
  } catch {
    return [];
  }
}

/**
 * The hash of the artifact that produced an imaging result, or null when unknown.
 * It comes from the answer's own "Model artifact" signal (a 12-character prefix),
 * because the page's disease list may be older than the model that answered. The
 * full hash from that list is used only when it starts with the same prefix. An
 * answer without the signal does not say which file produced it, so nothing is
 * recorded and the timeline says the model version was not recorded.
 */
function answeredHashOf(result: DiseasePipelineResult, disease?: DiseaseSummary): string | null {
  const signal = result.detection.signals.find((s) => s.label === "Model artifact")?.value;
  const prefix = typeof signal === "string" && /^sha256:[0-9a-f]{12,64}$/.test(signal) ? signal.slice("sha256:".length) : null;
  if (!prefix) return null;
  const known = disease?.evaluation.kind === "held-out" ? disease.evaluation.artifactSha256 : null;
  return known && known.startsWith(prefix) ? known : prefix;
}

export function appendHistory(result: DiseasePipelineResult, disease?: DiseaseSummary) {
  if (typeof window === "undefined") return;
  const list = loadHistory();
  const imaging = disease?.category === "imaging";
  list.unshift({
    at: new Date().toISOString(),
    slug: result.disease.slug,
    name: result.disease.name,
    classification: result.detection.classification,
    riskLevel: result.detection.riskLevel,
    confidence: result.detection.confidence,
    ...(imaging ? { artifactSha256: answeredHashOf(result, disease), score: result.detection.score?.value ?? null } : {})
  });
  window.localStorage.setItem(KEY, JSON.stringify(list.slice(0, 100)));
}

/**
 * What the timeline may say about a saved imaging result's model today:
 * the held-out accuracy only when the saved hash is the current evaluated one.
 */
export type HistoryModelFact =
  | { kind: "accuracy"; accuracy: number; n: number; ci95: [number, number] }
  | { kind: "changed" }
  | { kind: "not-recorded" }
  | { kind: "not-served"; label: string }
  | { kind: "none" };

export function historyModelFact(item: HistoryItem, disease: DiseaseSummary | undefined): HistoryModelFact {
  if (!disease || disease.category !== "imaging") return { kind: "none" };
  const e = disease.evaluation;
  if (e.kind === "not-served") {
    const label = e.notServedReason === "withdrawn" ? "Withdrawn for retraining" : e.notServedReason === "no-model" ? "No model now" : "Not served now";
    return { kind: "not-served", label };
  }
  if (e.kind !== "held-out" || !e.artifactSha256) return { kind: "none" };
  const saved = item.artifactSha256;
  if (!saved) return { kind: "not-recorded" };
  // A 12-character prefix (from the answer's signal) matches the start of the full hash.
  const same = saved.length >= 12 && e.artifactSha256.startsWith(saved);
  return same ? { kind: "accuracy", accuracy: e.accuracy, n: e.n, ci95: e.ci95 } : { kind: "changed" };
}

export function clearHistory() {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(KEY);
}

/** Remove one detection (matched by its timestamp and disease slug) from this device. */
export function removeHistoryItem(at: string, slug: string) {
  if (typeof window === "undefined") return;
  const list = loadHistory().filter((h) => !(h.at === at && h.slug === slug));
  try {
    window.localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    /* storage unavailable */
  }
}

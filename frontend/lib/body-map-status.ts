/**
 * Body Map status resolution — pure, no React, so it can be unit tested.
 *
 * Background: BODY_MAP_ORGANS defines 19 systems but src/report/organPanels.ts
 * only defines 11 lab panels. Stomach, Eyes, Gallbladder, Digestive System,
 * Hormones, Muscles, Joints and Skin have no panel at all. Such a system takes
 * a status only from a test really about it (OWN_TESTS), wherever the report
 * lists it: a thyroid test for the hormones, creatine kinase for the muscles.
 */
import type {
  ElementSeverity,
  ElementStatus,
  OrganElementResult,
  OrganReportEntry
} from "./types";
import type { BodyMapFactor, BodyMapOrganDef } from "./body-map-data";
import { isOutOfRange } from "./needs-attention";

export type Tone = "critical" | "high" | "attention" | "good" | "nodata";

/** Mirrors STATUS_SEVERITY in src/report/buildOrganReport.ts. */
export const STATUS_SEVERITY: Record<ElementStatus, number> = {
  "not-found": 0,
  normal: 1,
  low: 2,
  high: 2
};

/**
 * Severity comes from how far out of range a value is, NOT from which way it
 * went. The old mapping was `low → Monitor, high → Needs Care`, which quietly
 * downgraded every low result: haemoglobin 6.5 g/dL (transfusion territory)
 * read as "Monitor" while cholesterol 205 mg/dL read as "Needs Care". It also
 * contradicted the backend, where low and high carry equal STATUS_SEVERITY.
 */
export function toneFor(
  status: ElementStatus | undefined,
  hasData: boolean,
  severity?: ElementSeverity
): Tone {
  if (!hasData || !status || status === "not-found") return "nodata";
  if (status === "normal") return "good";
  if (severity === "critical") return "critical";
  if (severity === "borderline") return "attention";
  // low or high, out of range in either direction
  return "high";
}

/** The grey status of a system this report has no test about. */
export const NOT_TESTED = "Not tested in this report";

/**
 * The words a system's status shows, in the journal's glossary. "In range"
 * means every related test read is in range, never "optimal"; "Not tested in
 * this report" means this report has no test about the system. A result only
 * slightly out of range still "Needs attention", as on every other page, in
 * the same colour.
 */
export function toneLabel(tone: Tone): string {
  if (tone === "critical") return "Far out of range";
  if (tone === "high") return "Needs attention";
  if (tone === "attention") return "Needs attention";
  if (tone === "good") return "In range";
  return NOT_TESTED;
}

export function chipClass(tone: Tone): string {
  if (tone === "good") return "optimal";
  // One status, one colour: the same words never show in amber on one row and red on the next.
  if (tone === "attention") return "care";
  if (tone === "high") return "care";
  if (tone === "critical") return "critical";
  return "nodata";
}

/** Worst tone across an organ's elements — drives the marker colour. */
export function toneForEntry(entry: OrganReportEntry | null): Tone {
  if (!entry?.hasData) return "nodata";
  if (entry.hasCritical || entry.elements.some((e) => e.severity === "critical")) return "critical";
  const abnormal = entry.elements.filter((e) => isOutOfRange(e.status));
  if (!abnormal.length) return "good";
  return abnormal.every((e) => e.severity === "borderline") ? "attention" : "high";
}

const boundaryCache = new Map<string, RegExp>();

/**
 * Word-boundary keyword match, used for the cross-report fallback only.
 *
 * Plain `includes()` is far too loose once the search widens past one panel:
 * Muscles' "ck" would match "Pa(ck)ed Cell Volume" and "t3"/"t4" would hit
 * unrelated analytes. `\b` is no good either — it does not fire next to "-" or
 * "(", which appear in names like "hs-CRP" and "Creatine Kinase (CK)".
 *
 * A trailing plural is allowed, otherwise the keyword "platelet" misses the
 * element actually named "Platelets" and "triglyceride" misses
 * "Triglycerides". The leading boundary still holds, so "ck" continues to
 * reject "Packed Cell Volume".
 */
export function boundaryMatch(name: string, keyword: string): boolean {
  const k = keyword.trim().toLowerCase();
  if (!k) return false;
  let re = boundaryCache.get(k);
  if (!re) {
    const escaped = k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    re = new RegExp(`(^|[^a-z0-9])${escaped}(e?s)?([^a-z0-9]|$)`, "i");
    boundaryCache.set(k, re);
  }
  return re.test(name);
}

export function measuredText(el: OrganElementResult): string {
  return el.measuredValue !== undefined
    ? `${el.measuredValue}${el.measuredUnit ? ` ${el.measuredUnit}` : ""}`
    : el.normalText || "See Lab results";
}

/** Every measured element in the report, regardless of which panel owns it. */
export function buildElementPool(organs: OrganReportEntry[]): OrganElementResult[] {
  const pool: OrganElementResult[] = [];
  for (const organ of organs) {
    for (const el of organ.elements) {
      if (el.status !== "not-found") pool.push(el);
    }
  }
  return pool;
}

export type FactorHit = { value: string; tone: Tone; element: OrganElementResult | null };

export function matchFactor(
  organ: OrganReportEntry | null,
  pool: OrganElementResult[],
  factor: BodyMapFactor
): FactorHit {
  // The organ's own panel wins — same substring behaviour as before.
  let hit = organ?.hasData
    ? organ.elements.find((el) => {
        const n = el.name.toLowerCase();
        return factor.keywords.some((k) => n.includes(k.toLowerCase()));
      })
    : undefined;

  if (!hit || hit.status === "not-found") {
    const wider = pool.find((el) => factor.keywords.some((k) => boundaryMatch(el.name, k)));
    if (wider) hit = wider;
  }

  if (!hit || hit.status === "not-found") return { value: "—", tone: "nodata", element: null };
  return { value: measuredText(hit), tone: toneFor(hit.status, true, hit.severity), element: hit };
}

/**
 * The tests that are really about a system with no section of its own, by the
 * test's key in src/report/organPanels.ts. Such a system takes a status only
 * from these: the hormones from thyroid, adrenal and sex hormone tests, the
 * muscles from creatine kinase or myoglobin, the joints from uric acid or
 * rheumatoid factor.
 *
 * A loosely related blood test never gives a system a status: a low vitamin
 * B12 is not a stomach result, a high triglyceride is not a gallbladder
 * result, a normal albumin does not mean the muscles were checked. A system
 * not listed here (eyes, breasts, gallbladder, stomach, digestive system,
 * skin) has no such test on a lab report, so it always reads "Not tested in
 * this report". The detail sheet still lists the related tests with their values.
 */
export const OWN_TESTS: Readonly<Record<string, ReadonlySet<string>>> = {
  hormones: new Set([
    "tsh",
    "t3",
    "t4",
    "free-t3",
    "free-t4",
    "cortisol-am",
    "dheas",
    "testosterone",
    "estradiol",
    "progesterone",
    "lh",
    "fsh",
    "prolactin"
  ]),
  muscles: new Set(["ck-total", "myoglobin"]),
  joints: new Set(["uric-acid", "rheumatoid-factor"])
};

/** The note a system read from its own tests in other sections carries (the detail sheet shows it). */
export const BORROWED_SUMMARY =
  "Its status comes only from the tests about this system, which your report lists in another section. A related result from another system does not change it.";

/**
 * The entry the UI renders for a system: its real backend panel when one
 * exists, otherwise a synthetic entry made of the tests really about it
 * (OWN_TESTS) that the report has, wherever they are listed.
 *
 * A system with its own panel is judged only by its own tests, even when the
 * report has none of them (it then shows "Not tested in this report"): the
 * lungs by oxygen saturation, never by a low haemoglobin. A system with no
 * panel used to borrow any test its factors named, so the gallbladder read
 * "Needs attention" from triglycerides and the stomach from vitamin B12.
 */
export function resolveEntry(
  def: BodyMapOrganDef,
  own: OrganReportEntry | null,
  pool: OrganElementResult[]
): OrganReportEntry | null {
  if (own) return own;
  const ownTests = OWN_TESTS[def.slug];
  if (!ownTests || !pool.length) return null;

  // From here the system has no panel of its own: only its own tests count.
  const seen = new Set<string>();
  const elements: OrganElementResult[] = [];
  for (const element of pool) {
    if (ownTests.has(element.key) && !seen.has(element.key)) {
      seen.add(element.key);
      elements.push(element);
    }
  }
  if (!elements.length) return null;

  let overallStatus: ElementStatus = "not-found";
  for (const el of elements) {
    if (STATUS_SEVERITY[el.status] > STATUS_SEVERITY[overallStatus]) overallStatus = el.status;
  }

  return {
    organSlug: def.slug,
    organName: def.label,
    hasCritical: elements.some((el) => el.severity === "critical"),
    bodyRegion: "chest",
    summary: BORROWED_SUMMARY,
    elements,
    hasData: true,
    overallStatus
  };
}

/**
 * Share of this organ's measured markers that are in range, weighted by how
 * far out the abnormal ones are.
 *
 * Previously weighted by direction (low 0.55 / high 0.35), which repeated the
 * same "low is less serious" mistake as the tone mapping, and then subtracted
 * a raw marker count from a 0-100 score — mixing units, and letting the number
 * disagree with the chip beside it (98/100 next to "Needs Care"). Coverage is
 * reported separately by `measuredCount` instead of corrupting the score.
 */
export function wellnessScore(organ: OrganReportEntry | null): number {
  if (!organ?.hasData || !organ.elements.length) return 0;
  const scored = organ.elements.filter((e) => e.status !== "not-found");
  if (!scored.length) return 0;
  const pts = scored.reduce((sum, e) => {
    if (e.status === "normal") return sum + 1;
    if (e.severity === "critical") return sum + 0.05;
    if (e.severity === "borderline") return sum + 0.6;
    return sum + 0.3;
  }, 0);
  return Math.max(5, Math.min(100, Math.round((pts / scored.length) * 100)));
}

/** How many of the organ's markers the report actually measured. */
export function measuredCount(organ: OrganReportEntry | null): number {
  return organ?.elements.filter((e) => e.status !== "not-found").length ?? 0;
}

/**
 * Accuracy tests for the deterministic report engine (no DB, no LLM).
 * Run:  npx tsx tests/test-report-accuracy.ts
 *
 * Validates: reference-range parsing, printed-range capture, deterministic
 * low/normal/high flagging, value-based disease inference, and the guideline,
 * negation and legend rules of the report analyzer.
 */

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

import { parseReferenceRange } from "../src/report/parseReferenceRange.js";
import { buildLabCatalog } from "../src/report/buildLabCatalog.js";
import { interpretRow } from "../src/report/interpretLab.js";
import { inferDiseasesFromLabs } from "../src/report/inferDiseasesFromLabs.js";
import { indexElementsByKey } from "../src/report/organPanels.js";
import { analyzeReportText, carePlanSubject } from "../src/report/analyzeReport.js";
import type { DiseaseHit } from "../src/report/detectDiseasesFromText.js";

let failed = 0;
function check(cond: boolean, msg: string) {
  if (cond) console.log("  ok   ", msg);
  else {
    console.error("  FAIL ", msg);
    failed++;
  }
}

console.log("\n1) parseReferenceRange");
check(JSON.stringify(parseReferenceRange("13.0 - 17.0")) === JSON.stringify({ low: 13, high: 17, text: "13.0 - 17.0" }), "two-sided 13.0 - 17.0");
check(parseReferenceRange("< 200")?.high === 200, "upper-bound < 200");
check(parseReferenceRange("Up to 5.7")?.high === 5.7, "Up to 5.7");
check(parseReferenceRange("> 40")?.low === 40, "lower-bound > 40");
{
  const r = parseReferenceRange("4,000 - 11,000");
  check(r?.low === 4000 && r?.high === 11000, "thousands separators 4,000-11,000");
}

console.log("\n2) buildLabCatalog captures printed reference ranges");
const here = dirname(fileURLToPath(import.meta.url));
const text = readFileSync(join(here, "../data/test-reports/samples/cbc-lipid-lft-diabetes.txt"), "utf8");
const catalog = buildLabCatalog(text);
const byKey = new Map(catalog.filter((r) => r.elementKey).map((r) => [r.elementKey!, r]));

check(byKey.has("hemoglobin"), "parsed Hemoglobin row");
check(byKey.get("hemoglobin")?.refLow === 13 && byKey.get("hemoglobin")?.refHigh === 17, "Hemoglobin printed range 13-17 captured");
check(byKey.get("ldl")?.refHigh === 100, "LDL printed range < 100 captured");
check(byKey.get("hba1c")?.refHigh === 5.7, "HbA1c printed range < 5.7 captured");
check(byKey.has("alt") && byKey.has("ast") && byKey.has("triglycerides"), "LFT + lipid rows mapped");

console.log("\n3) deterministic flagging");
const els = indexElementsByKey();
{
  const hb = byKey.get("hemoglobin")!;
  const i = interpretRow(hb, els.get("hemoglobin"));
  check(i.status === "low" && i.flag === "L", `Hemoglobin 11.2 flagged LOW (got ${i.status}/${i.flag})`);
}
{
  const ldl = byKey.get("ldl")!;
  const i = interpretRow(ldl, els.get("ldl"));
  check(i.status === "high" && i.flag === "H", `LDL 165 flagged HIGH (got ${i.status}/${i.flag})`);
}
{
  const bili = byKey.get("bilirubin")!;
  const i = interpretRow(bili, els.get("bilirubin"));
  check(i.status === "normal", `Bilirubin 0.9 NORMAL (got ${i.status})`);
}
{
  // Sex-specific built-in range when no printed range: female Hb 11.2 g/dL → still low (<12).
  // (A value with neither a unit nor a printed range is not graded at all: see test-report-units.)
  const i = interpretRow({ value: 11.2, unit: "g/dL", refLow: undefined, refHigh: undefined }, els.get("hemoglobin"), { sex: "F" });
  check(i.status === "low", `Female Hb 11.2 LOW via built-in variant (got ${i.status})`);
}

console.log("\n4) value-based disease inference");
const signals = inferDiseasesFromLabs(catalog);
const slugs = new Set(signals.map((s) => s.slug));
check(slugs.has("heart-disease"), "infers heart-disease (LDL/TG/HDL)");
check(slugs.has("liver-disease"), "infers liver-disease (ALT/AST)");
check(slugs.has("diabetes"), "infers diabetes/prediabetes (HbA1c/FPG)");

console.log("\n5) guideline rules, negation and legends (analyzeReportText)");
{
  const F = "Age/Sex: 45 Years / Female\n";
  const M = "Age/Sex: 52 Years / Male\n";
  const hits = (t: string) => analyzeReportText(t).detectedDiseases;
  const hitOf = (t: string, slug: string) => hits(t).find((h) => h.slug === slug);
  const score = (t: string, slug: string) => hitOf(t, slug)?.score ?? 0;

  // ADA 2024: prediabetes is a risk range, a diagnostic value outranks it.
  check(hitOf(F + "HbA1c 6.1 % 4.0 - 5.6", "diabetes")?.tier === "risk", "HbA1c 6.1 % is tier risk (ADA prediabetes)");
  check(hitOf(F + "HbA1c 6.1 %\nFasting Plasma Glucose 130 mg/dL", "diabetes")?.tier === undefined, "FPG 130 confirms diabetes over the HbA1c risk range");
  check(hitOf(F + "HbA1c 36 mmol/mol 20 - 42", "diabetes") === undefined, "HbA1c 36 mmol/mol (IFCC, 5.4 %) is not diabetes");
  check(score(F + "HbA1c (IFCC) 40 mmol/mol 20 - 42", "diabetes") === score(F + "HbA1c 5.8 % 4.0 - 5.6", "diabetes"), "HbA1c 40 mmol/mol scores as 5.8 % in the ADA formula too");
  // KDIGO 2012 GFR categories at every boundary; G5 is kidney failure (0.95).
  for (const [egfr, cat] of [[14.9, "G5"], [15, "G4"], [29, "G4"], [30, "G3b"], [44, "G3b"], [45, "G3a"], [59, "G3a"]] as const) {
    const ev = hitOf(F + `eGFR ${egfr} mL/min`, "kidney-disease")?.evidence ?? [];
    check(ev.some((e) => e.includes(`(KDIGO ${cat},`)), `eGFR ${egfr} is KDIGO ${cat}`);
  }
  check(score(F + "eGFR 14.9 mL/min", "kidney-disease") === 0.95, "eGFR 14.9 (G5, kidney failure) scores 0.95");
  check(hitOf(F + "eGFR 60 mL/min", "kidney-disease") === undefined, "eGFR 60 is not chronic kidney disease");
  // Troponin against its one-sided 99th-percentile limit (2018 definition, ESC 2020).
  check(score(M + "Troponin I (hs): 26.2 pg/mL Normal: <26.2 pg/mL", "heart-disease") === 0, "troponin at the limit is no finding");
  check(score(M + "Troponin I (hs): 80 pg/mL Normal: <26.2 pg/mL", "heart-disease") === 0.85, "troponin 3x the limit is 0.85");
  check(score(M + "Troponin I (hs): 140 pg/mL Normal: <26.2 pg/mL", "heart-disease") === 0.95, "troponin 5x the limit is 0.95");
  check(score(M + "Troponin I 0.30 ng/mL Negative: <0.04 Indeterminate: 0.04 - 0.40 Positive: >0.40", "heart-disease") >= 0.85, "an interpretive band's top is not the limit");
  check(score(M + "Troponin T (hs) 9 ng/L 3 - 14", "heart-disease") === 0, "hs-troponin inside a printed normal range is no finding");
  check(score(M + "Troponin T (hs) 25 ng/L 3 - 14", "heart-disease") === 0.85, "hs-troponin above a printed normal range is myocardial injury");
  // WHO 2024 haemoglobin cut-offs: by sex, age 15 and over only.
  check(hitOf(F + "Hemoglobin 12.0 g/dL", "anemia") === undefined, "Hb 12.0 in a woman is not anaemia");
  check(hitOf(F + "Hemoglobin 11.9 g/dL", "anemia")?.kind === "lab-defined", "Hb 11.9 in a woman is anaemia, kind lab-defined");
  check(score(M + "Hemoglobin 12.9 g/dL", "anemia") === 0.45, "Hb 12.9 in a man is mild anaemia");
  // Age 14 gets the WHO 2024 adolescent cut-off (12 to 14 years: below 12.0), never the adult one.
  check(hitOf("Age/Sex: 14 Years / Female\nHemoglobin 11.0 g/dL", "anemia")?.evidence.every((e) => /adolescent 12 to 14/.test(e)) === true, "no adult call at age 14: the adolescent cut-off applies");
  check(hitOf("Age/Sex: 18 Months / Male\nHemoglobin 11.0 g/dL 10.5 - 13.5", "anemia") === undefined, "18 months is not 18 years");
  check(score(F + "Haemoglobin 9.4 gm% 12 - 15", "anemia") === 0.55, "Hb 9.4 gm% (g/dL) is moderate anaemia");
  // Thyroid patterns read the lab's own assay-specific interval (ATA/AACE 2012).
  check(hitOf(F + "TSH 4.85 uIU/mL 0.35 - 4.94\nFree T4 0.75 ng/dL 0.70 - 1.48", "thyroid") === undefined, "values inside their printed ranges are no thyroid finding");
  check(hitOf(F + "TSH 25 uIU/mL 0.35 - 4.94\nFree T4 6.0 pmol/L 12 - 22", "thyroid")?.score === 0.7, "high TSH with FT4 below its printed range is overt hypothyroidism");
  check(hitOf(F + "TSH 6.8 mIU/L 0.4 - 4.0", "thyroid") === undefined, "a lone raised TSH is a watch band, not a finding");

  // Negation: clause-level, 5 words before or 3 after, NegEx pseudo-negations.
  const negated: string[] = [
    "No cirrhosis.",
    "ESRD ruled out.",
    "History: denies diabetes mellitus.",
    "No evidence of diabetes mellitus or hypertension.",
    "USG Abdomen: Hepatic steatosis not seen.",
    "FibroScan: NAFLD: absent.",
    "Impression: No evidence of\nchronic kidney disease."
  ];
  for (const t of negated) check(hits(t).length === 0, `negated: ${JSON.stringify(t)}`);
  const affirmed: Array<[string, string]> = [
    ["Remarks: Sample not fasting, patient with type 2 diabetes mellitus on metformin", "diabetes"],
    ["The patient has no known drug allergies and was diagnosed with type 2 diabetes mellitus in 2015.", "diabetes"],
    ["Impression: Chronic kidney disease cannot be ruled out.", "kidney-disease"],
    ["Impression: No change in known chronic kidney disease.", "kidney-disease"],
    ["Patient not compliant with treatment for hypertension.", "hypertension"],
    ["No fever but lobar consolidation and pneumonia confirmed.", "pneumonia"],
    ["Smoker: No\nType 2 diabetes mellitus on metformin", "diabetes"],
    ["Impression: Chronic kidney disease stage 4 (eGFR < 30)", "kidney-disease"],
    ["Diagnosis: Subclinical hypothyroidism, raised TSH, normal FT4", "thyroid"]
  ];
  for (const [t, slug] of affirmed) check(hitOf(t, slug) !== undefined, `affirmed ${slug}: ${JSON.stringify(t)}`);
  check(hitOf("Impression: Acute renal failure secondary to dehydration, resolving.", "kidney-disease") === undefined, "acute renal failure is not chronic kidney disease");
  check(hitOf("Non-diabetic, non-hypertensive.", "hypertension") === undefined, "a non- prefix negates the word");

  // A reference legend states a criterion, not this patient's finding.
  check(hitOf(M + "eGFR 104 mL/min > 90\nG5 < 15 Kidney failure\nNote: eGFR < 15 indicates End Stage Renal Disease (ESRD).", "kidney-disease") === undefined, "KDIGO legend under a normal eGFR is no finding");
  check(hitOf(F + "HbA1c 6.1 % 4.0 - 5.6\nNon-diabetic: < 5.7 %\nPrediabetes: 5.7 - 6.4 %\nDiabetes: >= 6.5 %", "diabetes")?.tier === "risk", "ADA legend keeps a prediabetic HbA1c a risk range");
  check(hitOf(F + "TSH 2.1 uIU/mL 0.35 - 4.94\nHigh TSH, low FT4: primary hypothyroidism\nLow TSH, high FT4: hyperthyroidism", "thyroid") === undefined, "thyroid interpretation key is no finding");
  check(hitOf("Diagnosis: End stage renal disease on maintenance haemodialysis.", "kidney-disease") !== undefined, "a stated ESRD diagnosis counts");

  // Rows that are another test never bind to the element.
  const elementOf = (line: string) => buildLabCatalog(line)[0]?.elementKey;
  check(elementOf("Glycosylated Haemoglobin (HbA1c) 7.1 % 4.0 - 5.6") === "hba1c", "Glycosylated Haemoglobin binds to HbA1c");
  check(elementOf("Hb A2 2.8 % 1.5 - 3.5") === undefined, "an Hb fraction in % is not haemoglobin");
  check(elementOf("Urine Albumin 184 mg/L 0 - 20") === undefined, "urine albumin is not serum albumin");
  check(elementOf("URINE MICROALBUMIN\nAlbumin 184 mg/L 0 - 20") === undefined, "albumin in mg/L is not serum albumin");
  check(elementOf("FBG 320 mg/dL 200 - 400") === undefined, "FBG with a 200 - 400 interval is not fasting glucose");
  check(elementOf("FBG 130 mg/dL 70 - 99") === "fasting-glucose", "FBG with a glucose interval is fasting glucose");

  // The care plan follows the first finding that is not lab-defined, never a risk range.
  const h = (slug: string, extra: Partial<DiseaseHit> = {}): DiseaseHit => ({ slug, name: slug, score: 0.5, riskLevel: "medium", evidence: [], evidenceSnippets: [], ...extra });
  check(carePlanSubject([h("anemia", { kind: "lab-defined" }), h("heart-disease")])?.slug === "heart-disease", "a lab-defined top finding passes the care plan to the next disease");
  check(carePlanSubject([h("diabetes", { tier: "risk" }), h("heart-disease")]) === null, "a risk-range top finding gets no care plan");
  check(carePlanSubject([h("thyroid", { kind: "lab-defined" })]) === null, "lab-defined findings alone get no care plan");
}

console.log("");
if (failed > 0) {
  console.error(`✗ ${failed} check(s) failed`);
  process.exit(1);
}
console.log("✓ all report-accuracy checks passed");

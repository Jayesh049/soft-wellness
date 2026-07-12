// Synthetic lab-report corpus generator (NO real PHI). Produces many realistic
// reports across sex/age/condition and — importantly — several PDF-text LAYOUTS,
// each with machine-checkable ground truth (expected value + High/Low/Normal flag
// per test, plus expected disease slugs). The accuracy harness (score.ts) scores
// the real analyzer against this ground truth.
//
// Keys for blood tests match organPanels.ts element keys so extraction, mapping,
// and disease inference share one vocabulary.
//
// Run: node scripts/report-corpus/generate.mjs [count]
// Env: REPORT_CORPUS_HOLDOUT_FRAC=0.2 (default) — last fraction of each domain is holdout.
import { writeFileSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const OUT = join(root, "data", "report-corpus");
const COUNT = Number(process.argv[2] || 1000);
const HOLDOUT_FRAC = Math.min(0.5, Math.max(0.05, Number(process.env.REPORT_CORPUS_HOLDOUT_FRAC || 0.2)));

// Deterministic PRNG so runs are reproducible.
let _s = 20260702;
const rnd = () => ((_s = (_s * 1664525 + 1013904223) >>> 0) / 4294967296);
const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
const round = (n, d = 1) => Number(n.toFixed(d));

// Test catalog: organPanels keys + display aliases + unit + reference range.
// disease* links only when the VALUE crosses clinical disease thresholds (not mere lab H/L).
const TESTS = [
  { key: "hemoglobin", names: ["Hemoglobin", "Haemoglobin (Hb)", "HGB"], unit: "g/dL", range: { M: [13, 17], F: [12, 15] } },
  { key: "wbc", names: ["Total Leukocyte Count (WBC)", "WBC Count", "TLC"], unit: "10^3/µL", range: [4, 11] },
  { key: "platelets", names: ["Platelet Count", "Platelets (PLT)"], unit: "10^3/µL", range: [150, 410] },
  { key: "fasting-glucose", names: ["Glucose Fasting", "Fasting Blood Sugar (FBS)"], unit: "mg/dL", range: [70, 100], diseaseHighAt: 126, disease: "diabetes" },
  { key: "hba1c", names: ["HbA1c", "Glycated Hemoglobin (HbA1c)"], unit: "%", range: [4, 5.6], diseaseHighAt: 6.5, disease: "diabetes" },
  { key: "total-cholesterol", names: ["Total Cholesterol", "Cholesterol, Total"], unit: "mg/dL", range: [125, 200], diseaseHighAt: 240, disease: "heart-disease" },
  { key: "ldl", names: ["LDL Cholesterol", "LDL-C"], unit: "mg/dL", range: [0, 100], diseaseHighAt: 160, disease: "heart-disease" },
  { key: "hdl", names: ["HDL Cholesterol", "HDL-C"], unit: "mg/dL", range: { M: [40, 60], F: [50, 60] }, diseaseLowSex: true, disease: "heart-disease" },
  { key: "triglycerides", names: ["Triglycerides", "TG"], unit: "mg/dL", range: [0, 150], diseaseHighAt: 200, disease: "heart-disease" },
  { key: "creatinine", names: ["Creatinine", "Serum Creatinine"], unit: "mg/dL", range: { M: [0.7, 1.3], F: [0.6, 1.1] }, diseaseHighSex: { M: 1.35, F: 1.04 }, disease: "kidney-disease" },
  { key: "urea", names: ["Blood Urea", "Urea"], unit: "mg/dL", range: [15, 40] },
  { key: "alt", names: ["ALT (SGPT)", "SGPT"], unit: "U/L", range: [7, 56], diseaseHighAt: 56, disease: "liver-disease", diseaseExclusive: true },
  { key: "ast", names: ["AST (SGOT)", "SGOT"], unit: "U/L", range: [10, 40], diseaseHighAt: 48, disease: "liver-disease" },
  { key: "bilirubin", names: ["Total Bilirubin", "Bilirubin, Total"], unit: "mg/dL", range: [0.1, 1.2], diseaseHighAt: 1.2, disease: "liver-disease", diseaseExclusive: true },
  { key: "tsh", names: ["TSH", "Thyroid Stimulating Hormone"], unit: "mIU/L", range: [0.4, 4.0] },
  { key: "ferritin", names: ["Ferritin", "Serum Ferritin"], unit: "ng/mL", range: { M: [30, 400], F: [15, 150] } },
  { key: "vitamin-d", names: ["Vitamin D (25-OH)", "25-Hydroxy Vitamin D"], unit: "ng/mL", range: [30, 100] },
  { key: "vitamin-b12", names: ["Vitamin B12", "Cobalamin (B12)"], unit: "pg/mL", range: [200, 900] }
];

function rangeFor(t, sex) {
  return Array.isArray(t.range) ? t.range : t.range[sex];
}

// Choose a value and its ground-truth flag. `mode`: normal | high | low.
function valueFor(t, sex, mode) {
  const [lo, hi] = rangeFor(t, sex);
  const span = hi - lo || hi || 1;
  const dec = t.unit === "%" || hi <= 20 ? 2 : hi <= 100 ? 1 : 0;
  let v;
  if (mode === "high") {
    // Prefer clinical disease threshold when present so gold diseases are learnable.
    if (t.diseaseHighAt != null && rnd() < 0.7) {
      const floor = Math.max(hi, t.diseaseHighAt);
      v = floor + span * (0.05 + rnd() * 0.5);
    } else if (t.diseaseHighSex) {
      const floor = Math.max(hi, t.diseaseHighSex[sex]);
      v = floor + span * (0.05 + rnd() * 0.4);
    } else v = hi + span * (0.15 + rnd() * 0.6);
  } else if (mode === "low") {
    if (t.diseaseLowSex) {
      const clinicalLow = sex === "F" ? 50 : 40;
      v = Math.max(5, clinicalLow * (0.35 + rnd() * 0.55));
    } else v = Math.max(0, lo - span * (0.15 + rnd() * 0.5));
  } else v = lo + span * (0.15 + rnd() * 0.7);
  v = round(v, dec);
  const flag = v > hi ? "H" : v < lo ? "L" : "N";
  return { value: v, flag, lo, hi };
}

function clinicalDiseasesFor(t, sex, value) {
  if (!t.disease) return [];
  if (t.diseaseHighAt != null) {
    const exclusive = t.diseaseExclusive;
    if (exclusive ? value > t.diseaseHighAt : value >= t.diseaseHighAt) return [t.disease];
  }
  if (t.diseaseHighSex && value > t.diseaseHighSex[sex]) return [t.disease];
  if (t.diseaseLowSex) {
    const clinicalLow = sex === "F" ? 50 : 40;
    if (value < clinicalLow) return [t.disease];
  }
  return [];
}

// ---- Layout renderers: name/value/unit/range in different column orders ----
const LAYOUTS = {
  A: (name, v, unit, lo, hi) => `${name}    ${v}  ${unit}    ${lo} - ${hi}`,
  B: (name, v, unit, lo, hi) => `${name}\t${v} ${unit}\t(${lo}-${hi})`,
  C: (name, v, unit, lo, hi, flag) => `${name}: ${v} ${unit}  Ref: ${lo}-${hi} ${flag === "H" ? "High" : flag === "L" ? "Low" : ""}`.trimEnd(),
  D: (name, v, unit, lo, hi, flag) => `${name}${" ".repeat(Math.max(2, 34 - name.length))}${v} ${unit}   ${lo}-${hi}   ${flag === "N" ? "" : flag}`.trimEnd(),
  E: (name, v, unit, lo, hi) => `${name}    ${lo} - ${hi} ${unit}    ${v}`,
  F: (name, v, unit, lo, hi) => `${name}   (${lo}-${hi} ${unit})\n${v}`
};
const LAYOUT_KEYS = Object.keys(LAYOUTS);

const FIRST_M = ["Rahul", "Amit", "Vikram", "Arjun", "Rohan", "Karan", "Suresh", "Anil"];
const FIRST_F = ["Priya", "Anita", "Sneha", "Pooja", "Meera", "Divya", "Kavya", "Neha"];
const LAST = ["Sharma", "Verma", "Patel", "Singh", "Reddy", "Nair", "Gupta", "Das"];

function makeReport(i) {
  const sex = rnd() < 0.5 ? "M" : "F";
  const age = 18 + Math.floor(rnd() * 62);
  const first = pick(sex === "M" ? FIRST_M : FIRST_F);
  const name = `${first} ${pick(LAST)}`;
  const layout = pick(LAYOUT_KEYS);

  const n = 5 + Math.floor(rnd() * 8);
  const chosen = [...TESTS].sort(() => rnd() - 0.5).slice(0, n);

  const lines = [
    "GREEN VALLEY DIAGNOSTICS",
    "Laboratory Test Report",
    `Patient Name: ${name}`,
    `Age/Sex: ${age} Years / ${sex === "M" ? "Male" : "Female"}`,
    `Sample ID: SYN${String(100000 + i)}`,
    "Test                          Result   Unit        Reference Range",
    "----------------------------------------------------------------"
  ];

  const expectedLabs = [];
  const diseases = new Set();
  for (const t of chosen) {
    const mode = rnd() < 0.45 ? (rnd() < 0.6 ? "high" : "low") : "normal";
    const { value, flag, lo, hi } = valueFor(t, sex, mode);
    const display = pick(t.names);
    lines.push(LAYOUTS[layout](display, value, t.unit, lo, hi, flag));
    expectedLabs.push({ key: t.key, displayName: display, value, unit: t.unit, flag });
    for (const d of clinicalDiseasesFor(t, sex, value)) diseases.add(d);
  }

  return {
    id: `syn_${String(i).padStart(5, "0")}`,
    domain: "blood",
    sex,
    age,
    layout,
    text: lines.join("\n"),
    expected: { labs: expectedLabs, diseases: [...diseases] }
  };
}

const SEMEN_TESTS = [
  { key: "semen-volume", names: ["Semen Volume", "Volume"], unit: "mL", op: "between", lo: 1.4, hi: 6, dec: 1 },
  { key: "sperm-concentration", names: ["Sperm Concentration( Million/ml)", "Sperm Concentration"], unit: "million/mL", op: ">", n: 16, dec: 1 },
  { key: "total-sperm-count", names: ["Total Sperm Count (Million)", "Total Sperm Count"], unit: "million", op: ">", n: 39, dec: 1 },
  { key: "total-motility", names: ["Total Motility (PR-NP)", "Total Motility"], unit: "%", op: ">", n: 42, dec: 0 },
  { key: "progressive-motility", names: ["Progressive Motility (PR)"], unit: "%", op: ">", n: 30, dec: 0 },
  { key: "sperm-morphology", names: ["Morphology (% Normal)", "Sperm Morphology"], unit: "%", op: ">", n: 4, dec: 0 },
  { key: "semen-round-cells", names: ["Round Cells"], unit: "million/mL", op: "<", n: 1, dec: 1 }
];
const FEMALE_TESTS = [
  { key: "amh", names: ["AMH", "Anti-Mullerian Hormone"], unit: "ng/mL", op: "between", lo: 1.0, hi: 4.0, dec: 2 },
  { key: "fsh", names: ["FSH", "Follicle Stimulating Hormone"], unit: "mIU/mL", op: "between", lo: 3.5, hi: 12.5, dec: 1 },
  { key: "lh", names: ["LH", "Luteinizing Hormone"], unit: "mIU/mL", op: "between", lo: 2.4, hi: 12.6, dec: 1 },
  { key: "estradiol", names: ["Estradiol (E2)", "Estradiol"], unit: "pg/mL", op: "between", lo: 12.5, hi: 166, dec: 1 },
  { key: "prolactin", names: ["Prolactin"], unit: "ng/mL", op: "between", lo: 4.8, hi: 23.3, dec: 1 },
  { key: "testosterone", names: ["Testosterone"], unit: "ng/dL", op: "between", lo: 15, hi: 70, dec: 0 }
];

function repValueFlag(t, mode) {
  const dec = t.dec ?? 1;
  if (t.op === ">") {
    const v = mode === "abn" ? round(t.n * (0.1 + rnd() * 0.8), dec) : round(t.n * (1.05 + rnd() * 1.5), dec);
    return { value: v, flag: v < t.n ? "L" : "N", refText: `> ${t.n} ${t.unit}` };
  }
  if (t.op === "<") {
    const v = mode === "abn" ? round(t.n * (1.2 + rnd() * 2), dec) : round(t.n * rnd() * 0.9, dec);
    return { value: v, flag: v > t.n ? "H" : "N", refText: `< ${t.n} ${t.unit}` };
  }
  const span = t.hi - t.lo;
  let v;
  if (mode === "abn") v = rnd() < 0.5 ? round(t.lo - span * (0.1 + rnd() * 0.4), t.dec) : round(t.hi + span * (0.1 + rnd() * 0.5), t.dec);
  else v = round(t.lo + span * (0.15 + rnd() * 0.7), t.dec);
  v = Math.max(0, v);
  return { value: v, flag: v > t.hi ? "H" : v < t.lo ? "L" : "N", refText: `${t.lo} to ${t.hi} ${t.unit}` };
}

function makeSemenReport(i) {
  const first = pick(FIRST_M);
  const lines = [
    "MOTHERLAND FERTILITY — ANDROLOGY", "Semen Analysis Report (WHO 2021)",
    `Patient Name: ${first} ${pick(LAST)}`, "Age/Sex: 34 Years / Male", `Sample ID: SEM${100000 + i}`,
    "Microscopic examination", "Test                          Results        Reference values: WHO 2021"
  ];
  const expectedLabs = [];
  for (const t of SEMEN_TESTS) {
    const mode = rnd() < 0.6 ? "abn" : "norm";
    const { value, flag, refText } = repValueFlag(t, mode);
    lines.push(`${pick(t.names)}    ${value} ${t.unit}    ${refText}`);
    expectedLabs.push({ key: t.key, value, unit: t.unit, flag });
  }
  if (rnd() < 0.5) lines.push("Comments:- Oligo, Astheno, Teratozoospermia Pyospermia");
  return { id: `sem_${String(i).padStart(5, "0")}`, domain: "semen", sex: "M", age: 34, layout: "SEMEN", text: lines.join("\n"), expected: { labs: expectedLabs, diseases: [] } };
}

function makeFemaleReport(i) {
  const first = pick(FIRST_F);
  const lines = [
    "GREEN VALLEY DIAGNOSTICS", "Female Fertility Hormone Panel",
    `Patient Name: ${first} ${pick(LAST)}`, "Age/Sex: 29 Years / Female", `Sample ID: FEM${100000 + i}`,
    "Test                          Result     Reference Range (follicular)"
  ];
  const expectedLabs = [];
  for (const t of FEMALE_TESTS) {
    const mode = rnd() < 0.45 ? "abn" : "norm";
    const { value, flag, refText } = repValueFlag(t, mode);
    lines.push(`${pick(t.names)}    ${value} ${t.unit}    ${refText}`);
    expectedLabs.push({ key: t.key, value, unit: t.unit, flag });
  }
  return { id: `fem_${String(i).padStart(5, "0")}`, domain: "female", sex: "F", age: 29, layout: "FEMALE", text: lines.join("\n"), expected: { labs: expectedLabs, diseases: [] } };
}

function assignSplit(list) {
  const hold = Math.max(1, Math.round(list.length * HOLDOUT_FRAC));
  const cut = Math.max(0, list.length - hold);
  return list.map((c, i) => ({ ...c, split: i < cut ? "train" : "holdout" }));
}

mkdirSync(OUT, { recursive: true });
const nSemen = Math.round(COUNT * 0.2);
const nFemale = Math.round(COUNT * 0.15);
const nBlood = COUNT - nSemen - nFemale;
const cases = [
  ...assignSplit(Array.from({ length: nBlood }, (_, i) => makeReport(i + 1))),
  ...assignSplit(Array.from({ length: nSemen }, (_, i) => makeSemenReport(i + 1))),
  ...assignSplit(Array.from({ length: nFemale }, (_, i) => makeFemaleReport(i + 1)))
];
const byDomain = {};
const bySplit = { train: 0, holdout: 0 };
for (const c of cases) {
  byDomain[c.domain] = (byDomain[c.domain] || 0) + 1;
  bySplit[c.split]++;
}

writeFileSync(
  join(OUT, "corpus.json"),
  JSON.stringify(
    {
      generatedAt: new Date().toISOString(),
      count: cases.length,
      holdoutFrac: HOLDOUT_FRAC,
      byDomain,
      bySplit,
      cases
    },
    null,
    2
  )
);
console.log(`Generated ${cases.length} synthetic reports -> data/report-corpus/corpus.json`);
console.log(`Domain spread: ${JSON.stringify(byDomain)}`);
console.log(`Split: ${JSON.stringify(bySplit)} (holdoutFrac=${HOLDOUT_FRAC})`);

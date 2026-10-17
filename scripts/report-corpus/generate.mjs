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
import { writeFileSync, mkdirSync, readFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const OUT = join(root, "data", "report-corpus");

// Reference intervals come from the analyzer's own KB (exported by
// scripts/export-reference-bands.ts). Duplicating them here is what previously
// made correct analyzer output score as wrong.
const BANDS_PATH = join(root, "data", "reference-ranges", "kb-bands.json");
if (!existsSync(BANDS_PATH)) {
  console.error(`Missing ${BANDS_PATH}. Run: npm run report:export-bands`);
  process.exit(1);
}
const KB = JSON.parse(readFileSync(BANDS_PATH, "utf8")).ranges;

/** Normal interval for a key, per sex. `null` on a side = open bound. */
function kbInterval(key, sex) {
  const e = KB[key];
  if (!e) throw new Error(`No KB reference interval for "${key}" — add it to referenceRanges.ts`);
  const iv = (sex && e.normalBySex?.[sex]) || e.normal;
  return { low: iv.low, high: iv.high };
}
const COUNT = Number(process.argv[2] || 1000);
const HOLDOUT_FRAC = Math.min(0.5, Math.max(0.05, Number(process.env.REPORT_CORPUS_HOLDOUT_FRAC || 0.2)));

// Deterministic PRNG so runs are reproducible.
let _s = 20260702;
const rnd = () => ((_s = (_s * 1664525 + 1013904223) >>> 0) / 4294967296);
const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
const round = (n, d = 1) => Number(n.toFixed(d));

// Test catalog: organPanels keys + display aliases + unit. The reference interval
// is NOT stored here — it is read from the analyzer KB by `key`. Only the clinical
// DISEASE thresholds live here, because "above the lab's upper limit" and
// "meets the diagnostic criterion for a disease" are different questions.
const TESTS = [
  // Anaemia gold label: WHO 2024 haemoglobin cut-offs for adults (not pregnant).
  { key: "hemoglobin", names: ["Hemoglobin", "Haemoglobin (Hb)", "HGB"], unit: "g/dL", diseaseLowSexAt: { M: 13, F: 12 }, disease: "anemia" },
  { key: "wbc", names: ["Total Leukocyte Count (WBC)", "WBC Count", "TLC"], unit: "10^3/µL" },
  { key: "platelets", names: ["Platelet Count", "Platelets (PLT)"], unit: "10^3/µL" },
  { key: "fasting-glucose", names: ["Glucose Fasting", "Fasting Blood Sugar (FBS)"], unit: "mg/dL", diseaseHighAt: 126, disease: "diabetes" },
  { key: "hba1c", names: ["HbA1c", "Glycated Hemoglobin (HbA1c)"], unit: "%", diseaseHighAt: 6.5, disease: "diabetes" },
  { key: "total-cholesterol", names: ["Total Cholesterol", "Cholesterol, Total"], unit: "mg/dL", diseaseHighAt: 240, disease: "heart-disease" },
  { key: "ldl", names: ["LDL Cholesterol", "LDL-C"], unit: "mg/dL", diseaseHighAt: 160, disease: "heart-disease" },
  { key: "hdl", names: ["HDL Cholesterol", "HDL-C"], unit: "mg/dL", diseaseLowSex: true, disease: "heart-disease" },
  { key: "triglycerides", names: ["Triglycerides", "TG"], unit: "mg/dL", diseaseHighAt: 200, disease: "heart-disease" },
  { key: "creatinine", names: ["Creatinine", "Serum Creatinine"], unit: "mg/dL", diseaseHighSex: { M: 1.35, F: 1.04 }, disease: "kidney-disease" },
  { key: "urea", names: ["Blood Urea", "Urea"], unit: "mg/dL" },
  { key: "alt", names: ["ALT (SGPT)", "SGPT"], unit: "U/L", diseaseHighAt: 56, disease: "liver-disease", diseaseExclusive: true },
  { key: "ast", names: ["AST (SGOT)", "SGOT"], unit: "U/L", diseaseHighAt: 48, disease: "liver-disease" },
  { key: "bilirubin", names: ["Total Bilirubin", "Bilirubin, Total"], unit: "mg/dL", diseaseHighAt: 1.2, disease: "liver-disease", diseaseExclusive: true },
  { key: "tsh", names: ["TSH", "Thyroid Stimulating Hormone"], unit: "mIU/L" },
  { key: "ferritin", names: ["Ferritin", "Serum Ferritin"], unit: "ng/mL" },
  { key: "vitamin-d", names: ["Vitamin D (25-OH)", "25-Hydroxy Vitamin D"], unit: "ng/mL" },
  { key: "vitamin-b12", names: ["Vitamin B12", "Cobalamin (B12)"], unit: "pg/mL" }
];

function rangeFor(t, sex) {
  const { low, high } = kbInterval(t.key, sex);
  return [low, high];
}

/**
 * Choose a value and its ground-truth flag. `mode`: normal | high | low.
 * An open bound means that direction is impossible: HDL has no upper limit, so a
 * "high" HDL is not a thing, and HbA1c has no lower limit, so 3.9% is not "Low".
 */
function valueFor(t, sex, mode) {
  const [lo, hi] = rangeFor(t, sex);
  if (mode === "high" && hi === null) mode = "normal";
  if (mode === "low" && lo === null) mode = "normal";

  // A representative magnitude for open-ended intervals, so the jitter below
  // stays on a sane scale.
  const span = hi !== null && lo !== null ? hi - lo || hi || 1 : (hi ?? lo ?? 1) || 1;
  const magnitude = hi ?? lo ?? 1;
  const dec = t.unit === "%" || magnitude <= 20 ? 2 : magnitude <= 100 ? 1 : 0;

  let v;
  if (mode === "high") {
    // Prefer the clinical disease threshold when present so gold diseases are learnable.
    if (t.diseaseHighAt != null && rnd() < 0.7) {
      v = Math.max(hi, t.diseaseHighAt) + span * (0.05 + rnd() * 0.5);
    } else if (t.diseaseHighSex) {
      v = Math.max(hi, t.diseaseHighSex[sex]) + span * (0.05 + rnd() * 0.4);
    } else {
      v = hi + span * (0.15 + rnd() * 0.6);
    }
  } else if (mode === "low") {
    v = Math.max(0, lo - span * (0.15 + rnd() * 0.5));
  } else if (lo === null) {
    v = Math.max(0, hi * (0.25 + rnd() * 0.7));
  } else if (hi === null) {
    v = lo * (1.02 + rnd() * 1.2);
  } else {
    v = lo + span * (0.15 + rnd() * 0.7);
  }

  v = round(v, dec);
  // Rounding can push a value across a boundary, so derive the flag from the
  // rendered number rather than the pre-rounding intent.
  const flag = hi !== null && v > hi ? "H" : lo !== null && v < lo ? "L" : "N";
  return { value: v, flag, lo, hi };
}

function clinicalDiseasesFor(t, sex, value) {
  if (!t.disease) return [];
  if (t.diseaseHighAt != null) {
    const exclusive = t.diseaseExclusive;
    if (exclusive ? value > t.diseaseHighAt : value >= t.diseaseHighAt) return [t.disease];
  }
  if (t.diseaseHighSex && value > t.diseaseHighSex[sex]) return [t.disease];
  if (t.diseaseLowSexAt && value < t.diseaseLowSexAt[sex]) return [t.disease];
  if (t.diseaseLowSex) {
    const clinicalLow = sex === "F" ? 50 : 40;
    if (value < clinicalLow) return [t.disease];
  }
  return [];
}

// ---- Layout renderers: name/value/unit/range in different column orders ----
// An open bound prints the way a real lab prints it ("< 200", "> 40"), so the
// analyzer sees exactly the one-sided interval the KB describes.
const rangeText = (lo, hi, sep = " - ") =>
  lo === null ? `< ${hi}` : hi === null ? `> ${lo}` : `${lo}${sep}${hi}`;
/** Scanned layouts keep only one side of the interval, glued to the unit. */
const ocrBound = (lo, hi) => (lo === null ? `<${hi}` : `>${lo}`);

const LAYOUTS = {
  A: (name, v, unit, lo, hi) => `${name}    ${v}  ${unit}    ${rangeText(lo, hi)}`,
  B: (name, v, unit, lo, hi) => `${name}\t${v} ${unit}\t(${rangeText(lo, hi, "-")})`,
  C: (name, v, unit, lo, hi, flag) => `${name}: ${v} ${unit}  Ref: ${rangeText(lo, hi, "-")} ${flag === "H" ? "High" : flag === "L" ? "Low" : ""}`.trimEnd(),
  D: (name, v, unit, lo, hi, flag) => `${name}${" ".repeat(Math.max(2, 34 - name.length))}${v} ${unit}   ${rangeText(lo, hi, "-")}   ${flag === "N" ? "" : flag}`.trimEnd(),
  E: (name, v, unit, lo, hi) => `${name}    ${rangeText(lo, hi)} ${unit}    ${v}`,
  F: (name, v, unit, lo, hi) => `${name}   (${rangeText(lo, hi, "-")} ${unit})\n${v}`,

  // ── Scanned/OCR layouts ──────────────────────────────────────────────────
  // Layouts A–F are all clean machine-generated text, which is why the corpus
  // scored 100% on semen while a real *scanned* report failed badly. These
  // reproduce what OCR actually does to a bordered table (patterns taken from
  // data/report-gold/semen-ocr-scanned.txt):
  //   G — table borders survive as "|" and the value bleeds into the ref cell
  //   H — a stray glyph lands between the value and the range
  //   I — "≥" is misread as "2" ("≥30%" → "230%") and junk letters trail it
  //   J — the value column is lost entirely, only the range remains
  G: (name, v, unit, lo, hi) => `${name} ${v} ${unit} | ${ocrBound(lo, hi)}${unit}`,
  H: (name, v, unit, lo, hi, flag) => `${name} ${v}${unit} | ${flag === "L" ? "8" : "0"} ${ocrBound(lo, hi)}${unit}`,
  I: (name, v, unit, lo, hi) => `${name} ${v}${unit} Co a 1a BN 2${lo ?? hi}${unit} N`,
  J: (name, v, unit, lo, hi, flag) => `${name} ${v} ${unit} ${flag ?? ""} — __${ocrBound(lo, hi)} ${unit}`.trimEnd()
};
const LAYOUT_KEYS = Object.keys(LAYOUTS);

/**
 * Letterhead / footer lines that a scanner picks up along with the table. They
 * contain digits, so an unguarded parser turns them into lab rows — one real
 * report produced a row "Hospital Secor = 119" with a range of 119–201305.
 * Emitting them here keeps that guard honest.
 */
const FOOTER_NOISE = [
  "Hospital Secor 119,Noida- 201305, UP. India 4919953777448 wawmotheriandfertitycom",
  "Reg. Office: House No: 227, Main Road & +91 120 4154949 4 info@motherlandfertility.com",
  "Village Khichripur, Delhi - 110091 -",
  "CIN: U85110DL1999PTC098269",
  "Reference values: 1.4ml to 5.5ml",
  "Page 1 of 2"
];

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
  // A third of semen cases are rendered as a *scanned* report, so the corpus
  // measures the layout that real andrology PDFs actually arrive in.
  const scanned = rnd() < 0.34;
  const ocrLayout = pick(["G", "H", "I", "J"]);
  const expectedLabs = [];
  for (const t of SEMEN_TESTS) {
    const mode = rnd() < 0.6 ? "abn" : "norm";
    const { value, flag, refText } = repValueFlag(t, mode);
    // The scanned layouts keep one side of the limit, and it must be the side
    // the test actually has: round cells are "< 1", not "> 1".
    const lo = t.op === "<" ? null : (t.lo ?? t.n ?? 0);
    const hi = t.op === ">" ? null : (t.hi ?? t.n ?? null);
    lines.push(
      scanned
        ? LAYOUTS[ocrLayout](pick(t.names), value, t.unit, lo, hi, flag)
        : `${pick(t.names)}    ${value} ${t.unit}    ${refText}`
    );
    expectedLabs.push({ key: t.key, value, unit: t.unit, flag });
  }
  if (rnd() < 0.5) lines.push("Comments:- Oligo, Astheno, Teratozoospermia Pyospermia");
  // Footer noise must never become a lab row.
  if (scanned) for (const n of FOOTER_NOISE) if (rnd() < 0.5) lines.push(n);
  return {
    id: `sem_${String(i).padStart(5, "0")}`,
    domain: "semen",
    sex: "M",
    age: 34,
    layout: scanned ? `SEMEN-OCR-${ocrLayout}` : "SEMEN",
    text: lines.join("\n"),
    expected: { labs: expectedLabs, diseases: [] }
  };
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

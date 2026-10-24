// One-off port (DESIGN 4.2, nutrition fix plan 2026-10-23): writes the per-result entries of
// frontend/lib/nutrition-elements.ts, between its BEGIN GENERATED and END GENERATED lines, from the
// evidence:diet audit data copied into scripts/nutrition/evidence/data-entries.cjs:
//   - the 180 key-directions of the organ-panel keys and sperm vitality (Appendix A, list E);
//   - the 56 entries for tests the analyzer does not read yet (Appendix B, list X);
//   - the 11 entries of Appendix B2 and the other reference-range keys (written here, below);
//   - the versions of DESIGN 4.2: sex-neutral hormone entries with male and female versions,
//     child wording where the adult text carries an amount, a weight-loss percentage or an
//     adult-only threshold, the wording for results that can be a normal body change, the
//     pregnancy versions and the normal-motility version;
//   - decision D5 (no supplement amount anywhere), D9 (clinical-reasoning text cites CLINICAL),
//     D12 (adults get the ADA 15-15 first aid, children only the pediatrician line).
// Text added here that the evidence agent did not write rests on the sources it cites; text that
// rests on clinical reasoning cites CLINICAL, which the app labels "Clinical reasoning, not yet
// checked against a guideline" (decision D9). British spellings become US spellings (lib.us).
// Usage (repo root):  node scripts/nutrition/port-entries.cjs [--check]
"use strict";
const fs = require("fs");
const path = require("path");
const { us, q, writeRegion } = require("./lib.cjs");
const { E, X, GE } = require("./evidence/data-entries.cjs");

const OUT = path.join(__dirname, "../../frontend/lib/nutrition-elements.ts");
const CHECK = process.argv.includes("--check");

/* ── code values: Raw is emitted as written, everything else as JSON ── */
class Raw {
  constructor(code) {
    this.code = code;
  }
}
const raw = (code) => new Raw(code);

function emit(v, indent) {
  if (v instanceof Raw) return v.code;
  if (v === null) return "null";
  if (Array.isArray(v)) {
    if (v.every((x) => typeof x === "string")) return `[${v.map(q).join(", ")}]`;
    return `[${v.map((x) => emit(x, indent)).join(", ")}]`;
  }
  if (typeof v === "object") {
    const parts = Object.entries(v)
      .filter(([, x]) => x !== undefined)
      .map(([k, x]) => `${/^[a-zA-Z_]\w*$/.test(k) ? k : q(k)}: ${emit(x, indent + 2)}`);
    const one = `{ ${parts.join(", ")} }`;
    if (one.length + indent <= 150 && !one.includes("\n")) return one;
    const pad = " ".repeat(indent + 2);
    return `{\n${parts.map((p) => pad + p).join(",\n")}\n${" ".repeat(indent)}}`;
  }
  return q(v);
}

/* ── help levels (evidence category to the four labels, DESIGN 2) ── */
const LEVEL = { a: "a-lot", b: "a-little", c: "little-effect", ok: "not-a-concern" };
const help = (level, sources, text) => raw(`H(${q(level)}, ${JSON.stringify(sources)}${text ? ", " + q(text) : ""})`);
const NORMAL_CHANGE =
  "Diet has little effect on this result; it can be a normal change (the day of the cycle or menopause), so ask your doctor what it means for you";
const NC_MALE = raw("NC_MALE_HELP");

/* ── bundle references: "IRON" -> IRON, "IRON:0,2" -> pick(IRON, 0, 2), GE objects -> GE.key ── */
function foods(refs) {
  const parts = refs.map((r) => {
    if (typeof r === "string") {
      const [b, idx] = r.split(":");
      return idx ? `...pick(${b}, ${idx.split(",").join(", ")})` : `...${b}`;
    }
    const k = Object.keys(GE).find((g) => GE[g] === r || GE[g].name === r.name);
    if (!k) throw new Error("inline item not in GE: " + r.name);
    return `GE.${k}`;
  });
  if (parts.length === 1 && parts[0].startsWith("...") && !parts[0].startsWith("...pick(")) return raw(parts[0].slice(3));
  return raw(`[${parts.join(", ")}]`);
}

/* ── shared notes (DESIGN 4.2): a body system shows each once; children get their own words ── */
const LIVER_NOTE = "If the cause is fatty liver, losing 5 percent of body weight lowers liver fat and 7 to 10 percent lowers inflammation, with a Mediterranean-like diet and about 150 minutes of activity a week (EASL). If the cause is a virus or a medicine, food does not fix it.";
const KID_NOTE = "KDIGO advises a mostly plant-based diet, fewer ultra-processed foods and under 2 g sodium (5 g salt) a day; adults with CKD G3 to G5 keep protein near 0.8 g per kg a day and avoid more than 1.3 g per kg; children are not protein-restricted; a renal dietitian sets potassium and phosphorus limits.";
const SUGAR_NOTE = "If you are overweight, losing 5 to 7 percent of body weight improves blood sugar (ADA 5.12). Methi and karela are fine as vegetables; herb or spice supplements are not recommended for sugar (ADA 5.16). Medicines may still be needed.";
const MALE_NOTE = "Sperm take about 3 months to form, so changes show on a repeat test after about 3 months. EAU recommends counselling on weight, activity, smoking and alcohol; the links between foods and sperm come from observational studies and small trials.";
const PREG_PLAN = "If you could become pregnant, take 400 mcg folic acid daily (MedlinePlus).";
const SHARED = [
  [LIVER_NOTE, "LIVER_SHARED_NOTE", "CHILD_LIVER_SHARED_NOTE", ["EASL2024"]],
  [KID_NOTE, "KIDNEY_SHARED_NOTE", "CHILD_KIDNEY_SHARED_NOTE", ["KDIGO2024"]],
  [SUGAR_NOTE, "SUGAR_SHARED_NOTE", "CHILD_SUGAR_SHARED_NOTE", ["ADA_SOC"]]
];
/* Review 2026-10-24: in pregnancy a shared note never advises weight loss (ADA Standards of Care,
 * section 15: weight loss is not advised in pregnancy; the obstetric or diabetes team sets the plan). */
const PREG_SUGAR_NOTE =
  "In pregnancy, your obstetrician or diabetes team sets the eating plan; do not try to lose weight (ADA). Methi and karela are fine as vegetables; herb or spice supplements are not recommended for sugar (ADA 5.16).";
const PREG_LIVER_NOTE =
  "In pregnancy, do not try to lose weight; your obstetrician looks for the cause of a liver result, and food does not fix a virus or a medicine effect.";
const PREG_SHARED = { SUGAR_SHARED_NOTE: "PREG_SUGAR_SHARED_NOTE", LIVER_SHARED_NOTE: "PREG_LIVER_SHARED_NOTE" };
/** The versions of a shared note: a pregnancy's own words where it has them, a child's always. */
const sharedVariants = (name, child) => ({ ...(PREG_SHARED[name] ? { pregnancy: { sharedNote: raw(PREG_SHARED[name]) } } : {}), child: { sharedNote: raw(child) } });
/* Review 2026-10-24: a diet note carries no doctor instruction; the doctor box is the one doctor line. */
const NOTE_REWORDS = new Map([
  [
    "Food helps keep iron up; an established anemia usually needs iron tablets from your doctor, and the cause must be found (heavy periods, bleeding, worms, poor intake).",
    "Food helps keep iron up; once anemia is established, food alone is usually not enough."
  ]
]);
const reword = (text) => NOTE_REWORDS.get(text) ?? text;
const SEMEN =/^(semen-|sperm-|total-sperm-count|total-motility|progressive-motility|non-progressive-motility|non-motile)/;

/* ── decision D5: no supplement amount anywhere ── */
const SUPPLEMENT_AMOUNT = /\b\d+(\.\d+)?\s*(mg|mcg|µg|IU)\b(?!\s*\/)/;
const D5 = [
  [PREG_PLAN, "If you could become pregnant, ask your doctor about a folic acid tablet and the dose."],
  [
    "If you could become pregnant, take a 400 mcg folic acid tablet daily as well; 600 mcg in pregnancy (MedlinePlus).",
    "If you could become pregnant, ask your doctor about a folic acid tablet and the dose, which is higher in pregnancy (MedlinePlus)."
  ],
  [
    "In pregnancy: folic acid 600 mcg daily, 2 to 3 servings a week of low-mercury fish only, no liver, no alcohol, iodised salt, and no herbal preparations without your doctor.",
    "In pregnancy: ask your doctor about the folic acid dose; eat 2 to 3 servings a week of low-mercury fish only, no liver and no alcohol; use iodised salt; take no herbal preparation without your doctor."
  ]
];
function d5(text) {
  if (!text) return text;
  for (const [from, to] of D5) if (text === from) return to;
  return text;
}

/* ── where a note makes its own claim, the note cites it (DESIGN 4.2, critic finding 16) ── */
function noteSourcesFor(key, dir, note, shared) {
  const out = new Set();
  const text = `${note || ""} ${shared || ""}`;
  if (/EASL/.test(text)) out.add("EASL2024");
  if (/KDIGO/.test(text)) out.add("KDIGO2024");
  if (/\(ADA 5\.1[26]\)|\(ADA\)/.test(text)) out.add("ADA_SOC");
  if (/15-15|15 g of fast/.test(text)) out.add("ADA_HYPO");
  if (/\(ATA\)/.test(text)) out.add("ATA_IODINE");
  if (/Levothyroxine/.test(text)) out.add("ATA_HYPO");
  if (/grapefruit/.test(text)) {
    out.add("AHA2021");
    out.add("FDA_GRAPEFRUIT");
  }
  if (/\(EAU\)|EAU recommends/.test(text)) out.add("EAU2025");
  if (/PCOS guideline/.test(text)) out.add("PCOS2023");
  if (/ACR 2020/.test(text)) out.add("ACR_GOUT2020");
  if (/MedlinePlus/.test(text)) {
    if (/^pt-inr|^pt$/.test(key)) out.add("MLP_WARFARIN");
    else if (key === "vitamin-d") out.add("MLP_VITD");
    else if (/folate|amh|progesterone|beta-hcg/.test(key)) out.add("MLP_FOLATE");
  }
  if (key === "vitamin-b12" && dir === "low") {
    out.add("MLP_B12");
    out.add("ADA_SOC");
  }
  return out.size ? [...out] : undefined;
}

/* ── the baseline urgency of each doctor line, reviewed by hand: only an unconditional
 * instruction counts ("See your doctor soon"); a conditional one ("with chest pain, go now")
 * stays routine, and the UI raises the urgency to the analyzer's when that is higher (step 15). ── */
const URGENCY = {
  "direct-bilirubin:high": "soon", "sodium:low": "soon", "potassium:high": "soon", "troponin:high": "urgent", "bnp:high": "soon",
  "fasting-glucose:low": "soon", "pt-inr:high": "soon", "fibrinogen:low": "soon", "spo2:low": "soon", "calcium:high": "soon",
  "procalcitonin:high": "urgent", "ammonia:high": "urgent", "myoglobin:high": "soon", "transferrin-saturation:high": "routine"
};

/* ── one evidence entry to an ElementFix value ── */
function fromEvidence(e) {
  const k = `${e.key}:${e.dir}`;
  let note = d5(e.note) || undefined;
  let sharedNote;
  let sharedVers;
  let sharedSources;
  if (SEMEN.test(e.key)) {
    if (note === MALE_NOTE) note = undefined;
    sharedNote = raw("SEMEN_SHARED_NOTE");
    sharedSources = ["EAU2025"];
  } else if (note) {
    for (const [text, name, child, src] of SHARED) {
      if (note === text) {
        note = undefined;
      } else if (note.endsWith(" " + text)) {
        note = note.slice(0, -text.length - 1);
      } else continue;
      sharedNote = raw(name);
      sharedVers = sharedVariants(name, child);
      sharedSources = src;
      break;
    }
  }
  const fix = {
    why: us(e.why),
    help: help(LEVEL[e.cat], e.levelSrc),
    eat: foods(e.foods),
    goEasy: e.goEasy && e.goEasy.length ? foods(e.goEasy) : undefined,
    doctor: e.doctor && e.cat !== "ok" ? { text: us(e.doctor), urgency: URGENCY[k] || "routine" } : undefined,
    askDoctor: e.ask && e.ask.length ? e.ask.map(us) : undefined,
    note: note ? reword(us(note)) : undefined,
    noteSources: undefined,
    sharedNote,
    variants: undefined
  };
  const ns = new Set([...(noteSourcesFor(e.key, e.dir, note, undefined) || []), ...(sharedSources || [])]);
  if (ns.size) fix.noteSources = [...ns];
  if (sharedVers) fix.variants = sharedVers;
  return fix;
}

/* ── the versions and content edits of DESIGN 4.2, by key and direction ── */
const CHILD_LOW_SUGAR = {
  note: "If your child has signs of low sugar (shaking, sweating, confusion, drowsiness), follow the pediatrician's plan and get care now.",
  noteSources: ["CLINICAL"],
  doctor: { text: "Tell the pediatrician about this result today.", urgency: "urgent" }
};
const CHILD_PROTEIN = {
  note: "Children are not put on a protein limit; the pediatrician decides how much protein your child needs.",
  noteSources: ["KDIGO2024"]
};
const withVariant = (fix, name, patch) => {
  fix.variants = { ...(fix.variants || {}), [name]: { ...((fix.variants || {})[name] || {}), ...patch } };
  return fix;
};

/** Hormones: a sex-neutral base, the evidence text for a woman, a man's own words (DESIGN 4.2). */
const MALE_FOODS = { eat: raw("MALE"), goEasy: raw("MALE_GOEASY") };
const FEMALE_FOODS = { eat: raw("FEMALE"), goEasy: raw("FEMALE_GOEASY") };
const REPRO_FOODS = { eat: raw("REPRO"), goEasy: raw("REPRO_GOEASY") };
const PLANS_Q = ["What does this mean for my age and plans?"];
const routine = (text) => ({ text, urgency: "routine" });

/**
 * Review 2026-10-24: a child's version of every hormone entry (clinical reasoning). In a child a
 * hormone result is read with age and stage of puberty, so no fertility, cycle, menopause or PCOS
 * words and no fertility foods: the everyday balanced foods. A high value goes to the pediatrician
 * soon (early puberty needs a hormone specialist for children); a low value is often normal before
 * puberty. AMH is normally high in young boys, so it stays routine both ways.
 */
const HORMONE_LABEL = { amh: "AMH", fsh: "FSH", lh: "LH", estradiol: "estradiol", progesterone: "progesterone", prolactin: "prolactin", testosterone: "testosterone", dheas: "DHEA-S" };
function childHormone(key, dir) {
  const high = dir === "high";
  const prompt = high && key !== "amh";
  return {
    why: `In a child, ${HORMONE_LABEL[key]} is read with age, stage of puberty and the other hormone results.`,
    help: help(
      "little-effect",
      ["CLINICAL"],
      high
        ? "Diet has little effect on this result; in a child it is read with age and stage of puberty"
        : "Diet has little effect on this result; before puberty a low value is often normal for age"
    ),
    eat: raw("BALANCED"),
    goEasy: raw("BALANCED_GOEASY"),
    doctor: prompt
      ? { text: "Show this result to the pediatrician soon; it is read with your child's age and stage of puberty.", urgency: "soon" }
      : routine("Ask the pediatrician to read this result for your child's age and stage of puberty."),
    askDoctor: prompt
      ? ["Is this result expected for my child's age?", "Does my child need to see a hormone specialist for children?"]
      : ["Is this result expected for my child's age?"],
    note: "",
    noteSources: ["CLINICAL"]
  };
}

function femaleFrom(e, extra = {}) {
  const base = fromEvidence(e);
  return {
    why: base.why,
    help: base.help,
    ...FEMALE_FOODS,
    doctor: base.doctor || null,
    askDoctor: base.askDoctor,
    note: base.note ?? "",
    noteSources: base.noteSources,
    ...extra
  };
}

const HORMONE = {
  "amh:low": (e) => ({
    why: "AMH is a hormone read with your age and your other hormones, usually as part of a fertility check. Diet does not raise it.",
    help: help("little-effect", ["CLINICAL"]),
    ...REPRO_FOODS,
    doctor: routine("Ask your doctor what this result means for your age and plans."),
    askDoctor: PLANS_Q,
    variants: {
      male: { why: "AMH is rarely needed in a man, and diet does not change it.", help: NC_MALE, ...MALE_FOODS, doctor: null, askDoctor: ["Why was this test done?"] },
      female: femaleFrom(e)
    }
  }),
  "amh:high": (e) => ({
    why: "A high AMH is read with your age, your other hormones and sometimes an ultrasound. Diet does not lower it directly.",
    help: help("little-effect", ["CLINICAL"]),
    ...REPRO_FOODS,
    doctor: routine("Ask your doctor what this result means for you."),
    askDoctor: PLANS_Q,
    variants: {
      male: { why: "AMH is rarely needed in a man, and diet does not change it.", help: NC_MALE, ...MALE_FOODS, doctor: null, askDoctor: ["Why was this test done?"] },
      female: femaleFrom(e)
    }
  }),
  "fsh:high": (e) => ({
    why: us(e.why),
    help: help("little-effect", ["CLINICAL"], NORMAL_CHANGE),
    ...REPRO_FOODS,
    doctor: routine(us(e.doctor)),
    askDoctor: PLANS_Q,
    note: "Diet does not lower FSH.",
    variants: {
      male: {
        why: "In a man, a high FSH can mean the testes are making fewer sperm.",
        help: help("little-effect", ["EAU2025", "CLINICAL"]),
        ...MALE_FOODS,
        doctor: routine("Ask your doctor to read it with your semen analysis and testosterone."),
        askDoctor: ["Do I need a semen analysis?"]
      },
      female: femaleFrom(e, {
        why: "High FSH in a woman means the ovaries are slowing (perimenopause, menopause or early ovarian insufficiency).",
        help: help("little-effect", ["CLINICAL"], NORMAL_CHANGE)
      })
    }
  }),
  "fsh:low": (e) => ({
    why: us(e.why),
    help: help("little-effect", e.levelSrc),
    ...REPRO_FOODS,
    doctor: routine("Ask your doctor to read it with LH and your other hormones."),
    askDoctor: e.ask.map(us),
    note: us(e.note),
    variants: {
      male: {
        why: "In a man, a low FSH can come from the pituitary gland, very low body weight, heavy exercise, or testosterone or steroid use.",
        help: help("little-effect", ["CLINICAL"]),
        ...MALE_FOODS,
        doctor: routine("Ask your doctor to read it with your testosterone and LH."),
        askDoctor: ["Could testosterone or steroid use explain this?"]
      },
      female: femaleFrom(e)
    }
  }),
  "lh:high": (e) => ({
    why: "LH is read with your sex, age and other hormones; a high value can be a normal body change or a sign that needs a closer look.",
    help: help("little-effect", ["CLINICAL"], NORMAL_CHANGE),
    ...REPRO_FOODS,
    doctor: routine("Ask your doctor to read it with FSH and your other hormones."),
    askDoctor: PLANS_Q,
    variants: {
      male: {
        why: "In a man, a high LH can mean the testes are making less testosterone.",
        help: help("little-effect", ["EAU2025", "CLINICAL"]),
        ...MALE_FOODS,
        doctor: routine("Ask your doctor to read it with your testosterone and FSH."),
        askDoctor: ["Should my testosterone be checked?"]
      },
      female: femaleFrom(e, { help: help("little-effect", e.levelSrc, NORMAL_CHANGE) })
    }
  }),
  "lh:low": (e) => ({
    why: us(e.why),
    help: help("little-effect", e.levelSrc),
    ...REPRO_FOODS,
    doctor: routine(us(e.doctor)),
    askDoctor: e.ask.map(us),
    note: us(e.note),
    variants: {
      male: {
        why: "In a man, a low LH can come from the pituitary gland, very low body weight, heavy exercise, stress, or testosterone or steroid use.",
        help: help("little-effect", ["CLINICAL"]),
        ...MALE_FOODS,
        doctor: routine("Ask your doctor to read it with your testosterone and FSH."),
        askDoctor: ["Could testosterone or steroid use explain this?"]
      },
      female: femaleFrom(e)
    }
  }),
  "estradiol:high": (e) => ({
    why: "Estradiol is read with your sex, age and other hormones; it changes with normal body changes, and hormone medicines can raise it.",
    help: help("little-effect", ["CLINICAL"], NORMAL_CHANGE),
    ...REPRO_FOODS,
    doctor: routine("Ask your doctor what this result means for you."),
    askDoctor: PLANS_Q,
    note: us(e.note),
    variants: {
      male: {
        why: "In a man, a high estradiol often comes from extra body fat, liver disease or testosterone use.",
        help: help("little-effect", ["CLINICAL"]),
        ...MALE_FOODS,
        doctor: routine("Ask your doctor to read it with your testosterone."),
        askDoctor: ["Could my weight or any testosterone use explain this?"]
      },
      female: femaleFrom(e, { help: help("little-effect", e.levelSrc, NORMAL_CHANGE) })
    }
  }),
  "estradiol:low": (e) => ({
    why: "Estradiol is read with your sex, age and other hormones; a low value can be a normal body change.",
    help: help("little-effect", ["CLINICAL"], NORMAL_CHANGE),
    ...REPRO_FOODS,
    doctor: routine("Ask your doctor what this result means for you."),
    askDoctor: PLANS_Q,
    note: us(e.note),
    variants: {
      male: { why: "In a man, a low estradiol is usually not a concern on its own.", help: NC_MALE, ...MALE_FOODS, doctor: null, askDoctor: ["Why was this test done?"], note: "" },
      female: femaleFrom(e, { help: help("little-effect", e.levelSrc, NORMAL_CHANGE) })
    }
  }),
  "progesterone:low": (e) => ({
    why: "Progesterone is read with your sex and, in women, the day of the cycle; a low value can be a normal body change.",
    help: help("little-effect", ["CLINICAL"], NORMAL_CHANGE),
    ...REPRO_FOODS,
    doctor: routine("Ask your doctor whether the test was done at the right time."),
    askDoctor: PLANS_Q,
    variants: {
      male: { why: "Progesterone is rarely needed in a man, and a low value is not a concern on its own.", help: NC_MALE, ...MALE_FOODS, doctor: null, askDoctor: ["Why was this test done?"] },
      female: femaleFrom(e, { help: help("little-effect", e.levelSrc, NORMAL_CHANGE) })
    }
  }),
  "progesterone:high": (e) => ({
    why: "Progesterone is read with your sex and, in women, the day of the cycle; a high value can be a normal body change.",
    help: help("little-effect", ["CLINICAL"], NORMAL_CHANGE),
    ...REPRO_FOODS,
    doctor: routine("Ask your doctor what this result means for you."),
    askDoctor: PLANS_Q,
    variants: {
      male: { why: "Progesterone is rarely measured in a man, and diet does not change it.", help: NC_MALE, ...MALE_FOODS, doctor: null, askDoctor: ["Why was this test done?"] },
      female: femaleFrom(e, { help: help("little-effect", e.levelSrc, NORMAL_CHANGE) }),
      pregnancy: {
        why: "High progesterone is normal in pregnancy.",
        help: help("not-a-concern", ["CLINICAL"], "Diet has little effect on this result; it is normal in pregnancy"),
        doctor: null,
        askDoctor: []
      }
    }
  }),
  "prolactin:high": (e) => ({
    why: us(e.why),
    help: help("little-effect", e.levelSrc),
    ...REPRO_FOODS,
    doctor: routine(us(e.doctor)),
    askDoctor: e.ask.map(us),
    note: us(e.note),
    variants: {
      male: {
        why: "In a man, a high prolactin can lower testosterone and sex drive; stress, some medicines and a small pituitary growth are causes.",
        help: help("little-effect", ["EAU2025", "CLINICAL"]),
        ...MALE_FOODS,
        doctor: routine("Ask your doctor to repeat it and to check your testosterone and TSH.")
      },
      female: femaleFrom(e)
    }
  }),
  "prolactin:low": (e) => ({ ...fromEvidence(e), ...REPRO_FOODS, variants: { male: { ...MALE_FOODS }, female: { ...FEMALE_FOODS } } }),
  "testosterone:low": (e) => ({
    why: us(e.why),
    help: help("a-little", e.levelSrc),
    ...REPRO_FOODS,
    doctor: routine("Ask your doctor whether to repeat it with a morning sample."),
    askDoctor: e.ask.map(us),
    variants: {
      male: {
        why: "In men, low testosterone goes with obesity, poor sleep, heavy alcohol, long illness, some medicines and pituitary or testicular problems.",
        ...MALE_FOODS,
        doctor: routine(us(e.doctor.replace(/^Men: repeat/, "Repeat"))),
        note: us(e.note),
        noteSources: ["EAU2025"]
      },
      female: {
        why: "In women a low testosterone is usually not a concern.",
        help: help("not-a-concern", ["CLINICAL"], "Diet has little effect on this result; in women a low value is usually not a concern"),
        ...FEMALE_FOODS,
        doctor: null,
        askDoctor: []
      }
    }
  }),
  "testosterone:high": (e) => ({
    why: us(e.why),
    help: help("a-little", e.levelSrc),
    ...REPRO_FOODS,
    doctor: routine(us(e.doctor)),
    askDoctor: ["What could be causing this?"],
    note: "In PCOS, healthy eating, activity and weight loss if overweight help (2023 PCOS guideline). If you take testosterone or steroids, tell your doctor.",
    noteSources: ["PCOS2023"],
    variants: {
      male: {
        why: "In men, a high testosterone usually comes from testosterone or steroid use.",
        help: help("little-effect", ["EAU2025"]),
        ...MALE_FOODS,
        doctor: routine("Tell your doctor about any testosterone or steroid use."),
        askDoctor: ["Could testosterone or steroid use explain this?"],
        note: "Testosterone and steroids also stop sperm production; ask your doctor before you stop or change them.",
        noteSources: ["EAU2025"]
      },
      female: femaleFrom(e, {
        why: "In women, high testosterone is most often PCOS.",
        doctor: routine("Ask your doctor whether this is PCOS."),
        askDoctor: ["Do I have PCOS?"],
        note: "In PCOS, healthy eating, activity and weight loss if overweight help (2023 PCOS guideline).",
        noteSources: ["PCOS2023"]
      })
    }
  }),
  "dheas:high": (e) => ({
    why: "DHEA-S comes from the adrenal glands; it is read with your sex, age and other hormones.",
    help: help("little-effect", ["CLINICAL"]),
    ...REPRO_FOODS,
    doctor: routine(us(e.doctor)),
    askDoctor: ["What could be causing this?"],
    variants: {
      male: {
        why: "In a man, a high DHEA-S can come from supplements, steroid use or, rarely, an adrenal growth.",
        ...MALE_FOODS,
        doctor: routine("Ask your doctor to read it with your other hormones, and tell them about any supplements or steroids."),
        askDoctor: ["Could a supplement explain this?"]
      },
      female: femaleFrom(e)
    }
  }),
  "dheas:low": (e) => ({ ...fromEvidence(e), ...REPRO_FOODS, variants: { male: { help: NC_MALE, ...MALE_FOODS }, female: { ...FEMALE_FOODS } } })
};

/** Every other content edit, applied after fromEvidence (DESIGN 4.2 and decisions D2 to D12). */
const EDIT = {
  // Normal body changes: the entry's own help wording, and versions where the result is expected.
  "alp:high": (f) => {
    f.help = help("little-effect", ["CLINICAL"], "Diet has little effect on this result; it is normally high in growing children and in pregnancy");
    withVariant(f, "pregnancy", { help: help("not-a-concern", ["CLINICAL"], "Diet has little effect on this result; it is normally high in pregnancy"), doctor: null });
    return withVariant(f, "child", { help: help("not-a-concern", ["CLINICAL"], "Diet has little effect on this result; it is normally high in growing children"), doctor: null });
  },
  "semen-volume:low": (f) => {
    f.help = help("little-effect", ["EAU2025"], "Diet has little effect on this result; it often comes from how the sample was collected, so a repeat test comes first");
    return f;
  },
  "semen-ph:high": (f) => {
    f.help = help("little-effect", ["EAU2025", "CLINICAL"], "Diet has little effect on this result; a delay before testing can raise it, and your doctor decides whether it needs treatment");
    return f;
  },
  // Children: no adult amount, weight-loss percentage or adult-only threshold (DESIGN 4.2, 20 entries).
  "fasting-glucose:low": (f) => {
    f.note = "First aid for a low: 15 g of fast-acting sugar, recheck in 15 minutes, repeat if still low, then eat a meal (ADA 15-15 rule).";
    f.noteSources = ["ADA_HYPO"];
    // A child's causes, without the adult ones (alcohol, sulfonylurea tablets); clinical reasoning.
    return withVariant(f, "child", {
      ...CHILD_LOW_SUGAR,
      why: "Low fasting glucose in a child can come from a long gap without food, an illness, insulin for diabetes or, less often, a hormone or liver problem. A delay before the sample is tested can also lower the reading."
    });
  },
  "post-prandial-glucose:low": (f) => withVariant(f, "child", CHILD_LOW_SUGAR),
  "alt:high": (f) => withVariant(f, "child", { askDoctor: ["Is this fatty liver, or does my child need other tests?"] }),
  "albumin:low": (f) => withVariant(f, "child", CHILD_PROTEIN),
  "total-protein:low": (f) => withVariant(f, "child", CHILD_PROTEIN),
  "ldl:high": (f) => withVariant(f, "child", { doctor: routine("Ask the pediatrician whether the family needs a cholesterol check.") }),
  "triglycerides:high": (f) => withVariant(f, "child", { doctor: routine("Ask the pediatrician to read this result; a very high value needs a doctor soon.") }),
  "hemoglobin:low": (f) =>
    withVariant(f, "child", { doctor: routine("Ask the pediatrician to check iron; see a doctor the same day if your child is breathless, very pale or very tired.") }),
  // The baby feeding line belongs to a child, not to every adult's high albumin.
  "albumin:high": (f) => {
    const babies = f.note;
    f.note = undefined;
    return withVariant(f, "child", { note: babies });
  },
  // Folate: a man gets no "if you could become pregnant" line (A12); a known pregnancy gets its own.
  "folate:low": (f) => {
    withVariant(f, "male", { why: "Low folate comes from eating few greens, dals and fruit, from alcohol and from some medicines.", note: "" });
    return withVariant(f, "pregnancy", { note: "In pregnancy, ask your doctor about the folic acid dose (MedlinePlus).", noteSources: ["MLP_FOLATE"] });
  },
  // Beta-hCG: a known pregnancy needs no pregnancy test line; a man's raised hCG is not a pregnancy.
  "beta-hcg:high": (f, e) => {
    // A raised hCG is most often a pregnancy, which is not "treated": the doctor confirms what it means.
    f.help = help("little-effect", e.levelSrc, "Diet has little effect on this result; your doctor confirms what it means");
    f.eat = raw("REPRO");
    f.goEasy = raw("REPRO_GOEASY");
    withVariant(f, "male", {
      why: "In a man, a raised beta-hCG can come from the testes and needs tests.",
      help: help("little-effect", ["CLINICAL"]),
      ...MALE_FOODS,
      doctor: { text: "See your doctor soon about this result.", urgency: "soon" },
      note: "",
      noteSources: []
    });
    withVariant(f, "female", { ...FEMALE_FOODS });
    return withVariant(f, "pregnancy", {
      help: help("not-a-concern", ["MLP_FOLATE", "CLINICAL"], "Diet has little effect on this result; it is normal in pregnancy"),
      doctor: null
    });
  }
};
// The normal-motility version is one shared patch (EAU: total and progressive motility are judged).
const NORMAL_MOTILITY_KEYS = new Set(["non-motile:high", "non-progressive-motility:high"]);

/* ── review 2026-10-24: the versions the clinical and visual reviews found missing ──
 * Pregnancy: a high sugar is read against the pregnancy limits (IADPSG and ADA Standards of Care,
 * section 15: a fasting glucose of 92 mg/dL or more meets the gestational diabetes criterion), and
 * a thyroid result needs the obstetrician soon (ATA 2017 pregnancy guideline). Children: no
 * alcohol, periods or iron-tablet wording, and the pediatrician's line. PSA is a prostate test:
 * everyday balanced foods, never the fertility foods. */
const soon = (text) => ({ text, urgency: "soon" });
const PREG_GLUCOSE_ASK = ["Do I have gestational diabetes?", "Do I need a glucose tolerance test?"];
const PREG_HBA1C = soon("In pregnancy, a high HbA1c needs your obstetrician or diabetes team soon.");
const PREG_LOW_T4 = soon("In pregnancy, a low T4 needs your obstetrician or doctor soon.");
const REVIEW_EDIT = {
  "fasting-glucose:high": (f) =>
    withVariant(f, "pregnancy", {
      doctor: soon("In pregnancy, a fasting glucose of 92 mg/dL or more can mean gestational diabetes; see your obstetrician soon."),
      askDoctor: PREG_GLUCOSE_ASK
    }),
  "post-prandial-glucose:high": (f) =>
    withVariant(f, "pregnancy", {
      doctor: soon("In pregnancy, a high glucose after a meal needs your obstetrician soon; ask whether you need a glucose tolerance test."),
      askDoctor: PREG_GLUCOSE_ASK
    }),
  "hba1c:high": (f) => withVariant(f, "pregnancy", { doctor: PREG_HBA1C, askDoctor: PREG_GLUCOSE_ASK }),
  "estimated-average-glucose:high": (f) => withVariant(f, "pregnancy", { doctor: PREG_HBA1C, askDoctor: PREG_GLUCOSE_ASK }),
  "tsh:high": (f) =>
    withVariant(f, "pregnancy", { doctor: soon("In pregnancy, a high TSH needs your obstetrician or doctor soon; thyroid treatment is often started or changed in pregnancy.") }),
  "t4:low": (f) => withVariant(f, "pregnancy", { doctor: PREG_LOW_T4 }),
  "free-t4:low": (f) => withVariant(f, "pregnancy", { doctor: PREG_LOW_T4 }),
  "ggt:high": (f) =>
    withVariant(f, "child", {
      why: "In a child, GGT can rise with fatty liver, a bile duct problem or some medicines.",
      doctor: routine("Ask the pediatrician to read this result with your child's other liver tests."),
      askDoctor: ["Could a medicine raise my child's GGT?"],
      note: ""
    }),
  "hemoglobin:low": (f) =>
    withVariant(f, "child", {
      why: "Low hemoglobin (anemia) in a child is most often iron deficiency; worms, blood loss or an inherited condition such as thalassemia are other causes.",
      askDoctor: ["Is this iron deficiency?", "Does my child need iron medicine?"]
    }),
  "ferritin:low": (f) =>
    withVariant(f, "child", {
      doctor: routine("Ask the pediatrician about the cause and whether your child needs iron medicine."),
      askDoctor: ["Does my child need iron medicine, and for how long?"]
    }),
  "psa:high": (f) => {
    f.eat = raw("BALANCED");
    f.goEasy = raw("BALANCED_GOEASY");
    return f;
  }
};
const THYROID_PREG_NOTE =
  "Levothyroxine treats an underactive thyroid; food cannot replace it. In pregnancy, ask your obstetrician whether your prenatal vitamin contains iodine, and avoid kelp and seaweed supplements (ATA).";
const CHILD_CHOLESTEROL = {
  note: "Diet lowers cholesterol; for a child, the pediatrician decides whether any other test or treatment is needed.",
  askDoctor: ["Does my child need a repeat test?"]
};
/** The review's versions that follow from an entry's content rather than its key. */
function reviewByContent(fix) {
  // ATA recommends iodine in pregnancy (from the prenatal vitamin): the advice against iodine
  // supplements is not shown in pregnancy, while kelp and seaweed supplements stay out.
  if (fix.goEasy instanceof Raw && fix.goEasy.code === "THY_HYPO_GOEASY") {
    withVariant(fix, "pregnancy", { goEasy: raw("pick(THY_HYPO_GOEASY, 1)") });
    if (/extra iodine/.test(fix.note || "")) withVariant(fix, "pregnancy", { note: THYROID_PREG_NOTE, noteSources: ["ATA_IODINE", "ATA_HYPO"] });
  }
  // A child's cholesterol result: no statin, grapefruit or 10-year heart risk wording.
  if (/\bstatin\b/.test(fix.note || "")) {
    const hasChildDoctor = Boolean(fix.variants && fix.variants.child && fix.variants.child.doctor);
    withVariant(fix, "child", { ...CHILD_CHOLESTEROL, ...(hasChildDoctor ? {} : { doctor: routine("Ask the pediatrician whether the family needs a cholesterol check.") }) });
  }
  return fix;
}

/* ── Appendix B2 (11 entries the evidence agent did not write) and the other reference-range keys ──
 * Same shape as list X: key, direction, category, help sources, why, eat, go-easy, doctor, note. */
const B2 = [
  ["urine-acr", "high", "b", ["KDIGO2024"], "Albumin in the urine is an early sign of kidney stress, often from diabetes or high blood pressure.", ["KIDNEY"], ["KIDNEY_GOEASY"], "Ask your doctor to repeat it and to check your blood pressure, blood sugar and eGFR.", "Less salt helps; blood pressure and sugar control matter most.", { shared: "KIDNEY" }],
  ["homa-ir", "high", "a", ["ADA_SOC"], "HOMA-IR is a calculated sign of insulin resistance, read like a high fasting insulin.", ["SUGAR"], ["SUGAR_GOEASY"], null, null, { shared: "SUGAR", ask: ["Am I at risk of diabetes?"] }],
  ["mchc", "low", "b", ["MLP_IRON", "CLINICAL"], "A low MCHC means pale red cells, usually with iron deficiency.", ["IRON"], ["IRON_GOEASY"], "Ask your doctor for a ferritin test before taking iron tablets.", "Small, pale red cells come from iron deficiency or thalassemia trait. Iron foods help only the first; a ferritin test comes first.", { ask: ["Is this iron deficiency?"] }],
  ["mchc", "high", "c", ["CLINICAL"], "A high MCHC is often a sample effect; rarely it comes from spherocytosis or red-cell breakdown.", ["BALANCED"], ["BALANCED_GOEASY"], "The lab or your doctor may repeat it.", null, {}],
  ["urine-protein", "high", "c", ["KDIGO2024"], "Protein in the urine needs a urine albumin test and a kidney check; food does not clear it.", ["KIDNEY"], ["KIDNEY_GOEASY"], "Ask your doctor for a urine albumin test and a kidney check.", null, { shared: "KIDNEY" }],
  ["urine-glucose", "high", "b", ["ADA_SOC"], "Sugar spills into the urine when blood sugar is high; it is read with fasting glucose and HbA1c.", ["SUGAR"], ["SUGAR_GOEASY"], "Ask your doctor to check your fasting glucose and HbA1c.", null, { shared: "SUGAR" }],
  ["urine-nitrite", "high", "c", ["CLINICAL"], "A positive nitrite points to a urine infection.", ["URINE"], ["URINE_GOEASY"], "Ask your doctor whether you need a urine culture; with fever, back pain or burning, see a doctor the same day.", "Water helps flush the bladder; it does not treat an infection.", {}],
  ["urine-leukocyte-esterase", "high", "c", ["CLINICAL"], "Leukocyte esterase shows white cells in the urine, often from an infection.", ["URINE"], ["URINE_GOEASY"], "Ask your doctor whether you need a urine culture; with fever, back pain or burning, see a doctor the same day.", "Water helps flush the bladder; it does not treat an infection.", {}],
  ["ammonia", "high", "c", ["CLINICAL"], "A high ammonia in liver disease can affect the brain.", ["LIVER_LIGHT"], ["LIVER_LIGHT_GOEASY"], "High ammonia needs a doctor the same day.", "Do not cut protein on your own; your doctor or dietitian sets it.", {}],
  ["myoglobin", "high", "c", ["CLINICAL"], "Myoglobin is released by injured muscle, including heart muscle.", ["MUSCLE", "FLUIDS:0"], [GE.heavyExercise], "This needs a doctor's review; drink fluids as your doctor advises.", null, {}],
  ["free-psa-ratio", "low", "c", ["CLINICAL"], "A low free to total PSA ratio raises the question of a prostate check.", ["BALANCED"], ["BALANCED_GOEASY"], "Ask your doctor whether you need a prostate check by a urologist.", "No food reliably changes the PSA ratio.", {}],
  // Reference-range keys outside the panels and Appendix B (src/report/referenceRanges.ts).
  ["vldl", "high", "a", ["AHA2021", "ADA_SOC"], "VLDL carries triglycerides; it rises with sugar and refined carbohydrates, alcohol, extra weight and uncontrolled diabetes.", ["TG"], ["TG_GOEASY"], "Ask your doctor to read it with your triglycerides and LDL.", "Cutting sugar, sweet drinks, refined grains and alcohol lowers triglycerides within weeks.", {}],
  ["vldl", "low", "ok", ["CLINICAL"], "A low VLDL is usually not a concern.", ["BALANCED"], ["BALANCED_GOEASY"], null, "No diet change is needed for this result; these are everyday foods for the same body system.", { ok: true }],
  ["mpv", "high", "ok", ["CLINICAL"], "MPV is the average platelet size; it is read with the platelet count and on its own is usually not a concern.", ["BALANCED"], ["BALANCED_GOEASY"], null, "No diet change is needed for this result; these are everyday foods for the same body system.", { ok: true }],
  ["mpv", "low", "ok", ["CLINICAL"], "MPV is the average platelet size; it is read with the platelet count and on its own is usually not a concern.", ["BALANCED"], ["BALANCED_GOEASY"], null, "No diet change is needed for this result; these are everyday foods for the same body system.", { ok: true }],
  ["pdw", "high", "ok", ["CLINICAL"], "PDW shows how much platelet sizes vary; it is read with the platelet count and on its own is usually not a concern.", ["BALANCED"], ["BALANCED_GOEASY"], null, "No diet change is needed for this result; these are everyday foods for the same body system.", { ok: true }],
  ["pdw", "low", "ok", ["CLINICAL"], "PDW shows how much platelet sizes vary; it is read with the platelet count and on its own is usually not a concern.", ["BALANCED"], ["BALANCED_GOEASY"], null, "No diet change is needed for this result; these are everyday foods for the same body system.", { ok: true }],
  ["pt", "high", "c", ["MLP_WARFARIN"], "A long prothrombin time (PT) means blood takes longer to clot. On warfarin it is read as the INR; without warfarin it can mean liver disease or low vitamin K.", ["INR"], ["INR_GOEASY"], "If you take warfarin, ask your doctor about your INR and dose today; any bleeding needs urgent care.", "Do not change your greens to correct the PT yourself; keep them steady and let your doctor adjust the dose (MedlinePlus).", {}],
  ["pt", "low", "c", ["MLP_WARFARIN"], "A short prothrombin time (PT) is usually not a concern on its own; on warfarin, your doctor reads the INR.", ["INR"], ["INR_GOEASY"], "If you take warfarin, ask your doctor to read your INR.", "Do not change your greens to correct the PT yourself; keep them steady and let your doctor adjust the dose (MedlinePlus).", {}],
  ["pco2", "high", "c", ["CLINICAL"], "A high pCO2 means the lungs are not clearing carbon dioxide well; it is read with the blood pH.", ["LUNG"], ["LUNG_GOEASY"], "Blood-gas results are read by a doctor, usually in hospital.", "Food does not change blood gases.", {}],
  ["pco2", "low", "c", ["CLINICAL"], "A low pCO2 usually means fast breathing; it is read with the blood pH.", ["LUNG"], ["LUNG_GOEASY"], "Blood-gas results are read by a doctor, usually in hospital.", "Food does not change blood gases.", {}]
];

/**
 * The other direction of the Appendix B and B2 tests (the evidence wrote one direction only; the
 * analyzer can flag both once it reads the test). Each is a value that is usually not a concern
 * on its own (clinical reasoning, labelled as such), with everyday foods for the body system.
 */
const OK_NOTE = "No diet change is needed for this result; these are everyday foods for the same body system.";
const okRow = (key, dir, why, eat, goEasy) => [key, dir, "ok", ["CLINICAL"], why, eat, goEasy, null, OK_NOTE, { ok: true }];
const URINE_LOW = "A low or negative value is normal for this urine test.";
const OTHER_DIRECTION = [
  okRow("ag-ratio", "high", "A high A/G ratio is usually not a concern; it can come with a low globulin.", ["BALANCED"], ["BALANCED_GOEASY"]),
  okRow("ldh", "low", "A low LDH is not a concern.", ["BALANCED"], ["BALANCED_GOEASY"]),
  okRow("ammonia", "low", "A low ammonia is not a concern.", ["LIVER_LIGHT"], ["LIVER_LIGHT_GOEASY"]),
  okRow("afp", "low", "A low AFP is usually not a concern on its own.", ["BALANCED"], ["BALANCED_GOEASY"]),
  okRow("cea", "low", "A low CEA is not a concern.", ["BALANCED"], ["BALANCED_GOEASY"]),
  okRow("ca-19-9", "low", "A low CA 19-9 is not a concern.", ["BALANCED"], ["BALANCED_GOEASY"]),
  okRow("ca-125", "low", "A low CA-125 is not a concern.", ["BALANCED"], ["BALANCED_GOEASY"]),
  okRow("ca-15-3", "low", "A low CA 15-3 is not a concern.", ["BALANCED"], ["BALANCED_GOEASY"]),
  okRow("psa", "low", "A low PSA is not a concern.", ["BALANCED"], ["BALANCED_GOEASY"]),
  okRow("free-psa-ratio", "high", "A high free to total PSA ratio is reassuring.", ["BALANCED"], ["BALANCED_GOEASY"]),
  ...["urine-protein", "urine-glucose", "urine-nitrite", "urine-leukocyte-esterase", "urine-pus-cells", "urine-rbc", "urine-epithelial", "urine-bacteria", "urine-acr"].map((k) =>
    okRow(k, "low", URINE_LOW, ["URINE"], ["URINE_GOEASY"])
  ),
  okRow("bun-creatinine-ratio", "low", "A low BUN to creatinine ratio is usually not a concern; it can come with a low-protein diet or liver disease.", ["PROTEIN"], ["PROTEIN_GOEASY"]),
  ...["non-hdl-cholesterol", "chol-hdl-ratio", "ldl-hdl-ratio", "apolipoprotein-b"].map((k) =>
    okRow(k, "low", "A low value is good for heart risk and is not a concern.", ["LIPID"], ["LIPID_GOEASY"])
  ),
  okRow("ck-total", "low", "A low CK is usually not a concern; it can come with low muscle mass.", ["MUSCLE"], ["BALANCED_GOEASY"]),
  okRow("ck-mb", "low", "A low CK-MB is not a concern.", ["HEART"], ["HEART_GOEASY"]),
  okRow("myoglobin", "low", "A low myoglobin is not a concern.", ["MUSCLE"], ["BALANCED_GOEASY"]),
  okRow("estimated-average-glucose", "low", "A low eAG is usually not a concern; anemia, blood loss or frequent low sugars can lower it.", ["BALANCED"], ["BALANCED_GOEASY"]),
  okRow("homa-ir", "low", "A low HOMA-IR means the body responds well to insulin; it is not a concern.", ["BALANCED"], ["BALANCED_GOEASY"]),
  okRow("amylase", "low", "A low amylase is usually not a concern on its own.", ["BALANCED"], ["BALANCED_GOEASY"]),
  okRow("lipase", "low", "A low lipase is usually not a concern on its own.", ["BALANCED"], ["BALANCED_GOEASY"]),
  okRow("d-dimer", "low", "A low D-dimer is normal.", ["BALANCED"], ["BALANCED_GOEASY"]),
  okRow("po2", "high", "A high pO2 usually comes from breathing extra oxygen.", ["LUNG"], ["LUNG_GOEASY"]),
  okRow("rheumatoid-factor", "low", "A low rheumatoid factor is normal.", ["IMMUNE"], ["IMMUNE_GOEASY"]),
  [
    "beta-hcg", "low", "c", ["CLINICAL"],
    "A low beta-hCG is normal when you are not pregnant; in pregnancy your doctor reads it against the weeks of pregnancy.",
    ["REPRO"], ["REPRO_GOEASY"], "Ask your doctor what this result means for you.", null,
    {
      variants: {
        male: { why: "A low beta-hCG is normal in a man.", help: help("not-a-concern", ["CLINICAL"]), ...MALE_FOODS, doctor: null },
        female: { ...FEMALE_FOODS },
        pregnancy: { help: help("little-effect", ["CLINICAL"]), doctor: { text: "Ask your obstetrician what this result means for your pregnancy.", urgency: "soon" } }
      }
    }
  ]
];
B2.push(...OTHER_DIRECTION);

/** Reference-range keys that are the same test as an entry above (the same advice). */
const ALIASES = { "hs-crp": "crp", "nt-probnp": "bnp", "troponin-t": "troponin" };

/** Organ of each key outside the panels: a proposal for the analyzer (track R); the top-up reads it. */
const FUTURE_ORGAN = {
  "urine-ph": "kidney", "urine-specific-gravity": "kidney", "urine-pus-cells": "kidney", "urine-rbc": "kidney", "urine-bacteria": "kidney",
  "urine-epithelial": "kidney", "urine-acr": "kidney", "urine-protein": "kidney", "urine-glucose": "kidney", "urine-nitrite": "kidney",
  "urine-leukocyte-esterase": "kidney", "bun-creatinine-ratio": "kidney",
  // Where the analyzer's working tree (track R, 2026-10-23) already gives a key an organ, the same one.
  magnesium: "kidney", pth: "bone",
  zinc: "immune", copper: "immune", "vitamin-b6": "brain", "vitamin-b1": "brain", "vitamin-a": "brain", "vitamin-e": "brain",
  "transferrin-saturation": "immune", "estimated-average-glucose": "pancreas", "homa-ir": "pancreas", amylase: "pancreas", lipase: "pancreas",
  "non-hdl-cholesterol": "heart", "chol-hdl-ratio": "heart", "ldl-hdl-ratio": "heart", "apolipoprotein-b": "heart", vldl: "heart",
  "ck-mb": "heart", "d-dimer": "blood", "ck-total": "heart", myoglobin: "heart", "nt-probnp": "heart", "troponin-t": "heart",
  globulin: "liver", "ag-ratio": "liver", ammonia: "liver", ldh: "liver", mchc: "blood", mpv: "blood", pdw: "blood", pt: "blood",
  "rheumatoid-factor": "immune", "hs-crp": "immune", cea: "liver", afp: "liver", "ca-125": "reproductive", "ca-19-9": "pancreas", "ca-15-3": "reproductive",
  "cortisol-am": "brain", shbg: "reproductive", psa: "reproductive", "free-psa-ratio": "reproductive", "beta-hcg": "reproductive",
  "blood-ph": "lungs", po2: "lungs", pco2: "lungs"
};

/* ── build ── */
function entryFor(e) {
  const k = `${e.key}:${e.dir}`;
  let fix = HORMONE[k] ? HORMONE[k](e) : fromEvidence(e);
  if (EDIT[k]) fix = EDIT[k](fix, e);
  if (NORMAL_MOTILITY_KEYS.has(k)) fix.variants = { ...(fix.variants || {}), normalMotility: raw("NORMAL_MOTILITY") };
  if (HORMONE[k]) withVariant(fix, "child", childHormone(e.key, e.dir));
  if (REVIEW_EDIT[k]) fix = REVIEW_EDIT[k](fix, e);
  return reviewByContent(fix);
}

function b2Entry(row) {
  const [key, dir, cat, levelSrc, why, eat, goEasy, doctor, note, opt] = row;
  const k = `${key}:${dir}`;
  const fix = {
    why,
    help: help(LEVEL[cat], levelSrc),
    eat: foods(eat),
    goEasy: goEasy && goEasy.length ? foods(goEasy) : undefined,
    doctor: doctor && cat !== "ok" ? { text: doctor, urgency: URGENCY[k] || "routine" } : undefined,
    askDoctor: opt.ok ? ["Does this result need a repeat test, or is it fine as it is?"] : opt.ask,
    note: note || undefined
  };
  const ns = noteSourcesFor(key, dir, note, undefined);
  if (ns) fix.noteSources = ns;
  if (opt.shared) {
    const [, name, child, src] = SHARED.find(([, n]) => n === `${opt.shared}_SHARED_NOTE`);
    fix.sharedNote = raw(name);
    fix.noteSources = [...new Set([...(fix.noteSources || []), ...src])];
    fix.variants = sharedVariants(name, child);
  }
  if (opt.variants) fix.variants = { ...(fix.variants || {}), ...opt.variants };
  return fix;
}

const panel = {};
for (const e of E) (panel[e.key] ||= {})[e.dir] = entryFor(e);
const future = {};
for (const e of X) (future[e.key] ||= {})[e.dir] = entryFor(e);
for (const row of B2) (future[row[0]] ||= {})[row[1]] = b2Entry(row);

function setCode(obj) {
  const keys = Object.keys(obj);
  return keys
    .map((key) => {
      const dirs = Object.entries(obj[key]).map(([dir, fix]) => `    ${dir}: ${emit(fix, 4)}`);
      return `  ${q(key)}: {\n${dirs.join(",\n")}\n  }`;
    })
    .join(",\n");
}

const NL = "\n";
let body = "";
body += `/* ── shared notes (DESIGN 4.2): a body system shows each once; a child gets its own words ── */${NL}`;
body += `const LIVER_SHARED_NOTE =${NL}  ${q(us(LIVER_NOTE))};${NL}`;
body += `const KIDNEY_SHARED_NOTE =${NL}  ${q(us(KID_NOTE))};${NL}`;
body += `const SUGAR_SHARED_NOTE =${NL}  ${q(us(SUGAR_NOTE))};${NL}`;
body += `const CHILD_LIVER_SHARED_NOTE = "For a child, the pediatrician sets any weight goal; the whole family eating the same healthy way helps.";${NL}`;
body += `const CHILD_KIDNEY_SHARED_NOTE =${NL}  "Children with kidney disease are not put on a protein limit (KDIGO); the pediatric kidney team sets salt, potassium and phosphorus.";${NL}`;
body += `const CHILD_SUGAR_SHARED_NOTE = "For a child, the pediatrician sets the plan; healthy family meals and daily play help.";${NL}`;
body += `/** In pregnancy a shared note never advises weight loss (review 2026-10-24, ADA Standards of Care section 15). */${NL}`;
body += `const PREG_SUGAR_SHARED_NOTE =${NL}  ${q(PREG_SUGAR_NOTE)};${NL}`;
body += `const PREG_LIVER_SHARED_NOTE =${NL}  ${q(PREG_LIVER_NOTE)};${NL}`;
body += `/** A man's hormone result that is rarely measured in men (DESIGN 4.2, clinical reasoning). */${NL}`;
body += `const NC_MALE_HELP = H("not-a-concern", ["CLINICAL"], "Diet has little effect on this result; ask your doctor why it was measured");${NL}`;
body += `/** Non-motile or non-progressive high while total and progressive motility are in range (DESIGN 4.2). */${NL}`;
body += `const NORMAL_MOTILITY: FixPatch = {${NL}  help: H(${NL}    "not-a-concern",${NL}    ["EAU2025", "CLINICAL"],${NL}    "Diet has little effect on this result; your total and progressive motility are in range, and those two are what the semen reference values judge, so on its own this is usually not a concern"${NL}  ),${NL}  doctor: null${NL}};${NL}${NL}`;
body += `/** Appendix A: the organ-panel keys and sperm vitality, both directions (180 key-directions). */${NL}`;
body += `const PANEL_FIX: Record<string, ElementFixSet> = {${NL}${setCode(panel)}${NL}};${NL}${NL}`;
body += `/** Appendix B (tests the analyzer does not read yet), Appendix B2 and the other reference-range keys: inert until the analyzer emits the key. */${NL}`;
body += `const FUTURE_FIX: Record<string, ElementFixSet> = {${NL}${setCode(future)}${NL}};${NL}${NL}`;
body += `/** Reference-range keys that are the same test as another entry (src/report/referenceRanges.ts). */${NL}`;
body += `const FIX_ALIASES: Record<string, string> = ${emit(ALIASES, 0)};${NL}${NL}`;
body += `/** The organ of each key outside the panels: a proposal for the analyzer; the top-up reads it. */${NL}`;
body += `const FUTURE_ORGAN: Record<string, string> = ${emit(FUTURE_ORGAN, 0)};${NL}`;

/* the bundle constants the entries use, read from the bundle module namespace (no import cycle) */
const exported = new Set([...fs.readFileSync(path.join(__dirname, "../../frontend/lib/nutrition-bundles.ts"), "utf8").matchAll(/^export const ([A-Z][A-Z0-9_]*)\b/gm)].map((m) => m[1]));
const used = [...exported].filter((n) => new RegExp("\\b" + n + "\\b").test(body)).sort();
const ts = `const { ${used.join(", ")} } = BUNDLES;${NL}${NL}` + body;

/* ── checks on what is written ── */
const problems = [];
if (new RegExp("[" + String.fromCharCode(0x2013, 0x2014) + "]").test(ts)) problems.push("a long dash in the output");
if (SUPPLEMENT_AMOUNT.test(ts.replace(/mg\/dL/g, ""))) problems.push("a supplement amount: " + ts.match(SUPPLEMENT_AMOUNT)[0]);
const british = ts.match(/\b(haem\w*|anaem\w*|paediatric\w*|fibre|colour\w*|diarrhoea|oestrogen|iodised|tumour|ageing|counselling|labelled)\b/i);
if (british) problems.push("British spelling: " + british[0]);
const changed = writeRegion(OUT, ts, CHECK);
const count = (o) => Object.values(o).reduce((n, s) => n + Object.keys(s).length, 0);
console.log(`panel ${Object.keys(panel).length} keys, ${count(panel)} key-directions; future ${Object.keys(future).length} keys, ${count(future)} key-directions`);
console.log(CHECK ? (changed ? "DIFFERS: nutrition-elements.ts is not what the port writes" : "nutrition-elements.ts matches the port") : changed ? "wrote nutrition-elements.ts" : "nutrition-elements.ts unchanged");
if (problems.length) {
  console.log("PROBLEMS:\n  " + problems.join("\n  "));
  process.exitCode = 1;
}
if (CHECK && changed) process.exitCode = 1;

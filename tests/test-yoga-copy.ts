/**
 * The yoga cards stay honest (Part 2 report UI review, copy).
 *
 * Before: the cards for conditions a lab report rarely shows promised what
 * yoga cannot do: "enhances immunity" for tuberculosis, "restores sense of
 * smell" after COVID-19, "promotes neuroplasticity" after a stroke, "increases
 * gamma brain waves" in Alzheimer's disease, "can slow cataract progression".
 * The cards now speak of comfort, breathing and stress, say yoga does not
 * treat the condition, and point to the doctor, as the diabetes and blood
 * pressure cards already did.
 *
 * What is checked is what /care/yoga and the disease pages show: each card's
 * intent and each practice's purpose (src/ayurveda/recommend.ts).
 *
 * No DB, no browser. Run: npx tsx tests/test-yoga-copy.ts
 */
import { DISEASE_YOGA_MAP } from "../src/ayurveda/diseaseYogaKnowledge.js";

let failed = 0;
function check(cond: boolean, msg: string, got?: unknown) {
  if (cond) console.log("  ok   ", msg);
  else {
    console.error("  FAIL ", msg, got === undefined ? "" : `(got ${JSON.stringify(got)})`);
    failed++;
  }
}

/** Words that promise a cure or a body change yoga cannot deliver. */
const CLAIMS =
  /\b(cures?|cured|curative|heals?|healing|detox\w*|revers(?:e|es|ing)|rebuild\w*|restor(?:e|es|ing)|boost\w*|stimulat\w*|dissolv\w*|neuroplasticity|rewir\w*|proven|guarantee\w*|purif\w*|activates?|maximum|immediate\w*)\b/i;

/** An en or em dash, built from its code points so this file holds neither character. */
const DASHES = new RegExp(`[${String.fromCharCode(0x2013, 0x2014)}]`);

/** Conditions a lab report does not usually find: their cards must say yoga does not treat them. */
const NOT_FROM_LABS = [
  "tuberculosis",
  "pneumonia",
  "covid-19",
  "brain-tumor",
  "alzheimers",
  "stroke",
  "parkinsons",
  "sleep-apnea",
  "skin-cancer",
  "lung-cancer",
  "breast-cancer",
  "diabetic-retinopathy",
  "glaucoma",
  "cataract",
  "bone-fracture"
];

console.log("\n1) no card promises a cure or a body change");
for (const [slug, entry] of Object.entries(DISEASE_YOGA_MAP)) {
  const shown = [entry.intent, ...[...entry.asanas, ...entry.pranayama].map((p) => p.purpose)];
  const claims = shown.filter((t) => CLAIMS.test(t));
  check(claims.length === 0, `${slug}: intent and purposes make no cure or body-change claim`, claims);
  const dashed = shown.filter((t) => DASHES.test(t));
  check(dashed.length === 0, `${slug}: no em or en dash in the intent or purposes`, dashed);
}

console.log("\n2) conditions a lab report does not usually find: supportive, and the doctor leads");
for (const slug of NOT_FROM_LABS) {
  const entry = DISEASE_YOGA_MAP[slug];
  check(Boolean(entry), `${slug}: has a card`);
  if (!entry) continue;
  check(/\bmay help\b/i.test(entry.intent), `${slug}: says yoga may help, not that it will`, entry.intent);
  check(/\b(does|do) not (slow or )?(treat|replace)\b/i.test(entry.intent), `${slug}: says yoga does not treat the condition or replace its care`, entry.intent);
  check(/\b(doctor|care team|neurologist|stroke team)\b/i.test(entry.intent), `${slug}: points to the doctor or care team`, entry.intent);
}

if (failed) {
  console.error(`\n✗ ${failed} check(s) failed`);
  process.exit(1);
}
console.log("\n✓ all yoga copy checks passed");

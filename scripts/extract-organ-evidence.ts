/**
 * Organ-evidence extractor — har organ ke liye poore corpus (80 books) se ASLI
 * food/pathya + yoga/pranayama guidance nikaalta hai, quality + on-topic filter
 * ke saath, aur data/organ-evidence/<organ>.json me save karta hai.
 *
 *   npm run db:extract-evidence            # saare organs
 *   npm run db:extract-evidence -- liver   # ek organ
 *
 * Har passage me book + line + cleaned quote + match% hota hai — cross-check ke
 * liye. Jis book me us organ ka relevant + readable content nahi, wo apne aap
 * chhoot jaata hai (filter).
 */
import "./load-env-override.mjs";
import { writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import {
  retrieveNutritionPassages,
  isReadablePassage,
  classifyPassage,
  type NutritionPassage
} from "../src/api/nutrition.js";

const ORGANS: Record<string, { label: string; foodQuery: string; yogaQuery: string }> = {
  liver: {
    label: "Liver (yakrit)",
    foodQuery: "Diet and wholesome foods (pathya) for the liver and jaundice (kamala, yakrit) in Ayurveda — bitter greens, barley, buttermilk, amla, turmeric; foods to avoid.",
    yogaQuery: "Yoga asana and pranayama for the liver and digestion — twists, kapalabhati, bhastrika; breathing practices."
  },
  kidney: {
    label: "Kidneys (vrikka)",
    foodQuery: "Diet and diuretic wholesome foods (mutrala, pathya) for the kidneys and urinary system in Ayurveda — barley water, gokshura, coconut water, gourds; foods to avoid.",
    yogaQuery: "Yoga asana and pranayama for the kidneys and lower back — gentle postures and breathing."
  },
  heart: {
    label: "Heart (hridaya)",
    foodQuery: "Diet and cardiac-tonic foods (hridya, pathya) for the heart in Ayurveda — arjuna, garlic, whole grains, fruits; foods to avoid for the heart.",
    yogaQuery: "Yoga asana and pranayama for the heart and circulation — anuloma-viloma, calming breath, gentle postures."
  },
  pancreas: {
    label: "Blood sugar (Pancreas / madhumeha)",
    foodQuery: "Diet for diabetes (prameha, madhumeha) in Ayurveda — bitter gourd, fenugreek, jamun, barley, millets; wholesome and unwholesome foods.",
    yogaQuery: "Yoga asana and pranayama for diabetes (prameha) — surya namaskar, kapalabhati, forward bends."
  },
  thyroid: {
    label: "Thyroid (galaganda)",
    foodQuery: "Diet for the thyroid and goitre (galaganda) in Ayurveda — iodine foods, seaweed, dairy; wholesome foods.",
    yogaQuery: "Yoga asana and pranayama for the throat and thyroid — sarvangasana, ujjayi, throat practices."
  },
  blood: {
    label: "Blood & anaemia (rakta)",
    foodQuery: "Diet for blood and anaemia (pandu, rakta) in Ayurveda — pomegranate, dates, jaggery, greens, iron-rich foods; blood-building (raktavardhaka).",
    yogaQuery: "Yoga and pranayama for blood circulation and vitality — bhastrika, surya namaskar."
  },
  lungs: {
    label: "Lungs & breathing (shvasa)",
    foodQuery: "Diet for the lungs, cough and asthma (kasa, shvasa) in Ayurveda — honey, ginger, tulsi, warm foods; kapha-reducing diet.",
    yogaQuery: "Pranayama and yoga for the lungs and breathing — anuloma-viloma, bhastrika, kapalabhati, ujjayi."
  },
  bone: {
    label: "Bones & joints (asthi)",
    foodQuery: "Diet for bones and joints (asthi, sandhi) in Ayurveda — sesame, milk, ragi, ghee, calcium foods.",
    yogaQuery: "Yoga asana for bones, joints and posture — weight-bearing and gentle postures."
  },
  immune: {
    label: "Immunity (ojas)",
    foodQuery: "Diet and rasayana foods for immunity (ojas, bala) in Ayurveda — amla, ghee, milk, chyawanprash, herbs; strengthening foods.",
    yogaQuery: "Yoga and pranayama for immunity and vitality (ojas, bala) — restorative practices and breath."
  },
  brain: {
    label: "Brain & nerves (medhya)",
    foodQuery: "Diet and medhya (brain-tonic) foods for the mind and nerves in Ayurveda — brahmi, ghee, milk, nuts, shankhpushpi.",
    yogaQuery: "Yoga, meditation and pranayama for the mind and nerves — dhyana, anuloma-viloma, calming breath."
  }
};

const MIN_SCORE = 0.15; // below this, retrieval is basically noise
const KEEP_PER_KIND = 8;

async function pull(query: string, want: "food" | "yoga"): Promise<NutritionPassage[]> {
  const raw = await retrieveNutritionPassages({ queryText: query, topK: 30 });
  const out: NutritionPassage[] = [];
  const seen = new Set<string>();
  for (const p of raw) {
    if (p.score < MIN_SCORE) continue;
    if (!isReadablePassage(p.quote)) continue;
    const cls = classifyPassage(p.quote);
    if (cls === null) continue;
    // For a yoga query keep yoga+food; for a food query keep food-leaning only.
    if (want === "food" && cls !== "food") continue;
    const key = `${p.sourceId}:${p.chunkIndex}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ ...p, kind: cls });
    if (out.length >= KEEP_PER_KIND) break;
  }
  return out;
}

async function main() {
  const only = process.argv.slice(2).filter((a) => !a.startsWith("-"));
  const organs = only.length ? only : Object.keys(ORGANS);
  const outDir = join(process.cwd(), "data", "organ-evidence");
  mkdirSync(outDir, { recursive: true });

  const summary: string[] = [];
  for (const organ of organs) {
    const cfg = ORGANS[organ];
    if (!cfg) {
      process.stdout.write(`[extract] unknown organ: ${organ}\n`);
      continue;
    }
    process.stdout.write(`[extract] ${organ} — scanning corpus…\n`);
    const food = await pull(cfg.foodQuery, "food");
    const yoga = await pull(cfg.yogaQuery, "yoga");
    const pack = { organ, label: cfg.label, generatedAt: new Date().toISOString(), food, yoga };
    writeFileSync(join(outDir, `${organ}.json`), JSON.stringify(pack, null, 2), "utf-8");

    const books = [...new Set([...food, ...yoga].map((p) => p.sourceTitle.replace(/\s*\(.*$/, "")))];
    process.stdout.write(`[extract] ${organ}: ${food.length} food + ${yoga.length} yoga passages\n`);
    process.stdout.write(`  books: ${books.slice(0, 8).join(", ")}${books.length > 8 ? "…" : ""}\n`);
    if (food[0]) process.stdout.write(`  e.g. ${food[0].sourceTitle.replace(/\s*\(.*$/, "")} · line ${food[0].lineStart}: "${food[0].quote.slice(0, 90)}…"\n`);
    summary.push(`${organ}=${food.length}f/${yoga.length}y`);
  }
  process.stdout.write(`\n[extract] done → data/organ-evidence/ · ${summary.join("  ")}\n`);
}

main().catch((e) => {
  process.stderr.write(`[extract] error: ${e?.message ?? String(e)}\n`);
  process.exitCode = 1;
});

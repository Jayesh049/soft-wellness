/**
 * Organ-evidence extractor — har organ ke liye poore corpus (80 books) se ASLI
 * food/pathya + yoga (asana) + pranayama + exercise guidance nikaalta hai,
 * quality + on-topic filter ke saath, aur data/organ-evidence/<organ>.json me
 * save karta hai.
 *
 *   npm run db:extract-evidence               # saare organs
 *   npm run db:extract-evidence -- liver      # ek organ
 *   npm run db:extract-evidence -- --retranslate   # cached translations dobara banao
 *   npm run db:extract-evidence -- --no-translate  # LLM skip (fast)
 *
 * Har passage me book + line + cleaned quote + match% hota hai. Vagbhata ke
 * granth (Ashtanga Hridaya / Sangraha) ko priority di jaati hai. Devanagari
 * passages ka English meaning LLM se nikaal kar cache hota hai — jahan OCR
 * unreadable ho wahan `english: null` (jhoothi translation nahi).
 */
import "./load-env-override.mjs";
import { writeFileSync, mkdirSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  retrieveNutritionPassages,
  isReadablePassage,
  classifyPassage,
  type NutritionPassage
} from "../src/api/nutrition.js";
import { synthesizeFreeLlm } from "../src/llm/freeLlm.js";

/** Vagbhata — user ne first priority maanga hai. */
const PRIORITY_SOURCES = new Set([
  "ashtanga_hridaya_vagbhata_sanskrit_1939",
  "ashtanga_hridaya_sanskrit_kunte_1891",
  "ashtanga_sangraha_vagbhata_1900"
]);

type PracticeKind = "asana" | "pranayama" | "exercise";
type Pack = {
  organ: string;
  label: string;
  generatedAt: string;
  food: NutritionPassage[];
  /** Back-compat: asana + pranayama merged (older UI reads this). */
  yoga: NutritionPassage[];
  practices: Record<PracticeKind, NutritionPassage[]>;
};

type OrganCfg = {
  label: string;
  foodQuery: string;
  asanaQuery: string;
  pranayamaQuery: string;
  exerciseQuery: string;
};

const ORGANS: Record<string, OrganCfg> = {
  liver: {
    label: "Liver (yakrit)",
    foodQuery: "Diet and wholesome foods (pathya) for the liver and jaundice (kamala, yakrit) in Ayurveda — bitter greens, barley, buttermilk, amla, turmeric; foods to avoid.",
    asanaQuery: "Yoga asana and postures for the liver, spleen and abdominal organs — twists, forward bends, abdominal practices.",
    pranayamaQuery: "Pranayama and breathing practices for the liver and digestion — kapalabhati, bhastrika, agnisara, breath control.",
    exerciseQuery: "Vyayama (physical exercise) and daily regimen (dinacharya) for liver health and digestion in Ayurveda — exercise, walking, abhyanga."
  },
  kidney: {
    label: "Kidneys (vrikka)",
    foodQuery: "Diet and diuretic wholesome foods (mutrala, pathya) for the kidneys and urinary system in Ayurveda — barley water, gokshura, coconut water, gourds; foods to avoid.",
    asanaQuery: "Yoga asana and postures for the kidneys, lower back and urinary system — gentle seated and supine postures.",
    pranayamaQuery: "Pranayama and breathing for the kidneys and urinary system — calming breath practices.",
    exerciseQuery: "Vyayama and daily regimen for urinary health (mutra) in Ayurveda — exercise, water intake, habits."
  },
  heart: {
    label: "Heart (hridaya)",
    foodQuery: "Diet and cardiac-tonic foods (hridya, pathya) for the heart in Ayurveda — arjuna, garlic, whole grains, fruits; foods to avoid for the heart.",
    asanaQuery: "Yoga asana and postures for the heart (hridaya) and chest — gentle backbends, relaxation postures, savasana.",
    pranayamaQuery: "Pranayama for the heart and circulation — anuloma-viloma, nadi shodhana, slow deep breathing, ujjayi.",
    exerciseQuery: "Vyayama (exercise) in moderation for heart health in Ayurveda — how much exercise, over-exertion (ati vyayama) harm."
  },
  pancreas: {
    label: "Blood sugar (Pancreas / madhumeha)",
    foodQuery: "Diet for diabetes (prameha, madhumeha) in Ayurveda — bitter gourd, fenugreek, jamun, barley, millets; wholesome and unwholesome foods.",
    asanaQuery: "Yoga asana for diabetes (prameha, madhumeha) — surya namaskar, forward bends, abdominal postures.",
    pranayamaQuery: "Pranayama for diabetes and metabolism — kapalabhati, bhastrika, breathing practices.",
    exerciseQuery: "Vyayama (physical exercise) and walking prescribed for prameha / madhumeha (diabetes) in Ayurveda."
  },
  thyroid: {
    label: "Thyroid (galaganda)",
    foodQuery: "Diet for the thyroid and goitre (galaganda) in Ayurveda — iodine foods, seaweed, dairy; wholesome foods.",
    asanaQuery: "Yoga asana for the throat and thyroid (galaganda) — sarvangasana, halasana, matsyasana, neck practices.",
    pranayamaQuery: "Pranayama and throat practices for the thyroid — ujjayi breath, bhramari, jalandhara bandha.",
    exerciseQuery: "Daily regimen and exercise for goitre (galaganda) and neck health in Ayurveda."
  },
  blood: {
    label: "Blood & anaemia (rakta)",
    foodQuery: "Diet for blood and anaemia (pandu, rakta) in Ayurveda — pomegranate, dates, jaggery, greens, iron-rich foods; blood-building (raktavardhaka).",
    asanaQuery: "Yoga asana for blood circulation and anaemia (pandu) — inverted and gentle postures, surya namaskar.",
    pranayamaQuery: "Pranayama for blood, vitality and circulation — bhastrika, kapalabhati, deep breathing.",
    exerciseQuery: "Vyayama and regimen for anaemia (pandu roga) and strength (bala) in Ayurveda."
  },
  lungs: {
    label: "Lungs & breathing (shvasa)",
    foodQuery: "Diet for the lungs, cough and asthma (kasa, shvasa) in Ayurveda — honey, ginger, tulsi, warm foods; kapha-reducing diet.",
    asanaQuery: "Yoga asana for the lungs, chest and breathing (shvasa, kasa) — chest-opening postures.",
    pranayamaQuery: "Pranayama for the lungs and asthma (shvasa) — anuloma-viloma, bhastrika, kapalabhati, ujjayi, breath retention (kumbhaka).",
    exerciseQuery: "Exercise, steam and daily regimen for cough and breathing disorders (kasa, shvasa) in Ayurveda."
  },
  bone: {
    label: "Bones & joints (asthi)",
    foodQuery: "Diet for bones and joints (asthi, sandhi) in Ayurveda — sesame, milk, ragi, ghee, calcium foods.",
    asanaQuery: "Yoga asana for bones, joints (sandhi) and spine — standing postures, gentle stretches.",
    pranayamaQuery: "Pranayama and relaxation for joint pain and stiffness (sandhivata).",
    exerciseQuery: "Vyayama (exercise), abhyanga (oil massage) and regimen for bones and joints (asthi, sandhi) in Ayurveda."
  },
  immune: {
    label: "Immunity (ojas)",
    foodQuery: "Diet and rasayana foods for immunity (ojas, bala) in Ayurveda — amla, ghee, milk, chyawanprash, herbs; strengthening foods.",
    asanaQuery: "Yoga asana for strength, vitality and immunity (ojas, bala) — restorative and strengthening postures.",
    pranayamaQuery: "Pranayama for vitality and immunity (ojas, prana) — nadi shodhana, bhramari, deep breathing.",
    exerciseQuery: "Vyayama, dinacharya (daily regimen) and rasayana practices for strength and immunity (bala, ojas)."
  },
  brain: {
    label: "Brain & nerves (medhya)",
    foodQuery: "Diet and medhya (brain-tonic) foods for the mind and nerves in Ayurveda — brahmi, ghee, milk, nuts, shankhpushpi.",
    asanaQuery: "Yoga asana for the mind, memory and nerves (medhya) — meditative seated postures, padmasana, siddhasana.",
    pranayamaQuery: "Pranayama and meditation (dhyana) for the mind, memory and calm — nadi shodhana, bhramari, om, dharana.",
    exerciseQuery: "Daily regimen (dinacharya), sleep (nidra) and mental practices for the mind and nerves in Ayurveda."
  },
  reproductive: {
    label: "Reproductive health (shukra)",
    foodQuery: "Diet and vajikarana (reproductive tonic) foods for reproductive health and semen (shukra) in Ayurveda — milk, ghee, ashwagandha, urad, nuts; foods to avoid.",
    asanaQuery: "Yoga asana for reproductive health and vitality (shukra) — pelvic and seated postures, mula bandha, vajrasana.",
    pranayamaQuery: "Pranayama and practices for reproductive vitality and celibacy-energy (brahmacharya, ojas, shukra) — breath control, bandhas.",
    exerciseQuery: "Vyayama, dinacharya and vajikarana regimen for reproductive strength (shukra, bala) in Ayurveda — habits that harm or help."
  }
};

const MIN_SCORE = 0.15;
const KEEP_PER_KIND = 8;
/** Vagbhata slots at the top — first priority, but the rest of the library still shows. */
const PRIORITY_KEEP = 3;
/** Max Sanskrit passages translated per category (LLM free-tier quota guard). */
const TRANSLATE_PER_KIND = 4;
const args = process.argv.slice(2);
const NO_TRANSLATE = args.includes("--no-translate");
const RETRANSLATE = args.includes("--retranslate");

function devanagariCount(s: string): number {
  return (s.match(/[ऀ-ॿ]/g) || []).length;
}

/** Vagbhata first, then by score. */
function prioritySort(a: NutritionPassage, b: NutritionPassage): number {
  const pa = PRIORITY_SOURCES.has(a.sourceId) ? 1 : 0;
  const pb = PRIORITY_SOURCES.has(b.sourceId) ? 1 : 0;
  if (pa !== pb) return pb - pa;
  return b.score - a.score;
}

/** Filter + tag one retrieval batch. */
function accept(
  raw: NutritionPassage[],
  want: "food" | "practice",
  seen: Set<string>,
  out: NutritionPassage[],
  minScore = MIN_SCORE
): void {
  const intent = want === "food" ? "food" : "yoga";
  for (const p of raw) {
    if (p.score < minScore) continue;
    if (!isReadablePassage(p.quote)) continue;
    const cls = classifyPassage(p.quote, intent);
    if (cls !== intent) continue; // food query → food passages; practice query → practice passages
    const key = `${p.sourceId}:${p.chunkIndex}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ ...p, kind: cls, priority: PRIORITY_SOURCES.has(p.sourceId) || undefined });
  }
}

async function pull(query: string, want: "food" | "practice"): Promise<NutritionPassage[]> {
  const priorityHits: NutritionPassage[] = [];
  const rest: NutritionPassage[] = [];
  const seen = new Set<string>();

  // 1) Vagbhata gets its OWN pass — otherwise the whole corpus crowds it out
  //    and the priority sort has nothing to promote. Capped, so the rest of the
  //    library still gets seen.
  const prio = await retrieveNutritionPassages({
    queryText: query,
    topK: 12,
    onlySources: [...PRIORITY_SOURCES]
  });
  accept(prio, want, seen, priorityHits, 0.08);

  // 2) Then the rest of the corpus.
  const raw = await retrieveNutritionPassages({ queryText: query, topK: 40 });
  accept(raw, want, seen, rest);

  return [...priorityHits.sort(prioritySort).slice(0, PRIORITY_KEEP), ...rest.sort(prioritySort)].slice(
    0,
    KEEP_PER_KIND
  );
}

const TRANSLATE_SYSTEM =
  "You translate short passages from classical Sanskrit Ayurveda/Yoga texts (OCR-scanned, often noisy) into plain English, " +
  "and judge whether the passage is actually about a given topic. " +
  'Reply ONLY with strict JSON: {"english": "<1-3 plain-English sentences>", "usable": true|false, "relevant": true|false}. ' +
  "usable=false when the passage is too OCR-garbled, or is only a title/colophon/publisher line, or you cannot honestly read it. " +
  "relevant=false when the passage does not actually discuss the given topic. " +
  "Never invent content that is not in the passage. No markdown, no extra keys.";

type Translation = { english: string; relevant: boolean };

/** Free-tier LLM quota is finite — stop calling once it is clearly exhausted. */
let quotaExhausted = false;
/** Consecutive rate-limit walls; 3 in a row means the daily quota is really gone. */
let quotaFailures = 0;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function translatePassage(quote: string, topic: string): Promise<Translation | null> {
  if (quotaExhausted) return null;
  const prompt = `Topic: ${topic}\n\nPassage (Sanskrit/Devanagari, may contain OCR errors):\n"""${quote.slice(0, 900)}"""`;

  // Rate limits here are usually PER-MINUTE (recoverable) — wait them out
  // instead of abandoning the run. Only a persistent wall counts as exhausted.
  const waits = [0, 45_000, 90_000];
  let res = { text: "", lastError: "" } as { text: string; lastError?: string };
  for (let attempt = 0; attempt < waits.length; attempt++) {
    if (waits[attempt]) {
      process.stdout.write(`[extract] rate-limited — waiting ${waits[attempt]! / 1000}s…\n`);
      await sleep(waits[attempt]!);
    }
    res = await synthesizeFreeLlm(TRANSLATE_SYSTEM, prompt);
    if (res.text) break;
    if (!/429|quota|rate limit/i.test(res.lastError ?? "")) break; // a real error, not a limit
  }
  if (!res.text) {
    if (/429|quota|rate limit/i.test(res.lastError ?? "")) {
      quotaFailures++;
      if (quotaFailures >= 3) {
        quotaExhausted = true;
        process.stdout.write(
          `[extract] LLM quota still exhausted after retries — Sanskrit translation paused. ` +
            `Baad me dobara chalao: npm run db:extract-evidence\n`
        );
      }
    }
    return null;
  }
  quotaFailures = 0;
  await sleep(1200); // gentle pacing so a long run doesn't trip rate limits
  try {
    const json = JSON.parse(res.text.replace(/^```(?:json)?|```$/g, "").trim()) as {
      english?: string;
      usable?: boolean;
      relevant?: boolean;
    };
    if (json.usable === false) return null;
    const eng = (json.english ?? "").trim();
    if (eng.length <= 12) return null;
    return { english: eng, relevant: json.relevant !== false };
  } catch {
    return null;
  }
}

/**
 * Translate Devanagari passages and let the LLM judge topical relevance
 * (keyword matching cannot read Sanskrit). Cache is keyed by passage + topic.
 * Irrelevant passages are marked so the caller can drop them.
 */
async function addTranslations(
  items: NutritionPassage[],
  topic: string,
  cacheByKey: Map<string, Translation | null>
): Promise<{ translated: number; skipped: number; dropped: number }> {
  let translated = 0;
  let skipped = 0;
  let dropped = 0;
  // Vagbhata first, then best-scoring — and only a few per kind, so a long run
  // does not burn the free LLM quota on candidates that would be dropped anyway.
  const order = [...items].sort(prioritySort);
  let budget = TRANSLATE_PER_KIND;
  for (const p of order) {
    if (devanagariCount(p.quote) < 50) continue; // English passage — nothing to do
    if (budget <= 0) {
      dropped++;
      continue;
    }
    budget--;
    const key = `${p.sourceId}:${p.chunkIndex}|${topic}`;
    if (!RETRANSLATE && cacheByKey.has(key)) {
      const cached = cacheByKey.get(key) ?? null;
      if (cached?.relevant) p.english = cached.english;
      else dropped++;
      skipped++;
      continue;
    }
    if (NO_TRANSLATE) continue;
    const t = await translatePassage(p.quote, topic);
    cacheByKey.set(key, t);
    if (t?.relevant) {
      p.english = t.english;
      translated++;
    } else {
      dropped++;
    }
  }
  return { translated, skipped, dropped };
}

function loadCache(file: string): Map<string, Translation | null> {
  const cache = new Map<string, Translation | null>();
  if (!existsSync(file)) return cache;
  try {
    const prev = JSON.parse(readFileSync(file, "utf-8")) as Partial<Pack>;
    const all = [
      ...(prev.food ?? []),
      ...(prev.yoga ?? []),
      ...Object.values(prev.practices ?? {}).flat()
    ] as NutritionPassage[];
    for (const p of all) {
      if (p.english) cache.set(`${p.sourceId}:${p.chunkIndex}|${p.topic ?? ""}`, { english: p.english, relevant: true });
    }
  } catch {
    /* ignore malformed cache */
  }
  return cache;
}

async function main() {
  const only = args.filter((a) => !a.startsWith("-"));
  const organs = only.length ? only : Object.keys(ORGANS);
  const outDir = join(process.cwd(), "data", "organ-evidence");
  mkdirSync(outDir, { recursive: true });

  const summary: string[] = [];
  let totalTranslated = 0;

  for (const organ of organs) {
    const cfg = ORGANS[organ];
    if (!cfg) {
      process.stdout.write(`[extract] unknown organ: ${organ}\n`);
      continue;
    }
    const outFile = join(outDir, `${organ}.json`);
    const cache = loadCache(outFile);

    process.stdout.write(`[extract] ${organ} — scanning corpus…\n`);
    const food = await pull(cfg.foodQuery, "food");
    const asana = await pull(cfg.asanaQuery, "practice");
    const pranayama = await pull(cfg.pranayamaQuery, "practice");
    const exercise = await pull(cfg.exerciseQuery, "practice");

    // Translate + relevance-judge per topic (Devanagari can't be keyword-checked).
    const t1 = await addTranslations(food, `diet and foods for ${cfg.label}`, cache);
    const t2 = await addTranslations(asana, `yoga postures (asana) for ${cfg.label}`, cache);
    const t3 = await addTranslations(pranayama, `pranayama / breathing practice for ${cfg.label}`, cache);
    const t4 = await addTranslations(exercise, `physical exercise and daily regimen for ${cfg.label}`, cache);
    const t = {
      translated: t1.translated + t2.translated + t3.translated + t4.translated,
      skipped: t1.skipped + t2.skipped + t3.skipped + t4.skipped,
      dropped: t1.dropped + t2.dropped + t3.dropped + t4.dropped
    };
    totalTranslated += t.translated;

    // A Sanskrit passage survives only when the LLM could read it AND judged it
    // relevant to this topic — no off-topic shloka under an asana heading, and
    // no raw OCR-garble on screen.
    const usable = (list: NutritionPassage[]) =>
      list.filter((p) => devanagariCount(p.quote) < 50 || Boolean(p.english));

    const pack: Pack = {
      organ,
      label: cfg.label,
      generatedAt: new Date().toISOString(),
      food: usable(food),
      yoga: usable([...asana, ...pranayama]), // back-compat for the older UI shape
      practices: { asana: usable(asana), pranayama: usable(pranayama), exercise: usable(exercise) }
    };
    writeFileSync(outFile, JSON.stringify(pack, null, 2), "utf-8");

    // Report the KEPT rows (after the relevance gate), not the raw candidates.
    const kept = [...pack.food, ...pack.practices.asana, ...pack.practices.pranayama, ...pack.practices.exercise];
    const prio = kept.filter((p) => p.priority).length;
    process.stdout.write(
      `[extract] ${organ}: ${pack.food.length} food · ${pack.practices.asana.length} asana · ` +
        `${pack.practices.pranayama.length} pranayama · ${pack.practices.exercise.length} exercise` +
        ` | Vagbhata ${prio} | translated ${t.translated} (cached ${t.skipped}, dropped ${t.dropped})\n`
    );
    const sample = kept.find((p) => p.english);
    if (sample) {
      process.stdout.write(
        `  e.g. ${sample.sourceTitle.replace(/\s*\(.*$/, "")} · line ${sample.lineStart}: "${sample.english!.slice(0, 110)}…"\n`
      );
    }
    summary.push(
      `${organ}=${pack.practices.asana.length}a/${pack.practices.pranayama.length}p/${pack.practices.exercise.length}e`
    );
  }

  process.stdout.write(
    `\n[extract] done → data/organ-evidence/ · translated ${totalTranslated}\n  ${summary.join("  ")}\n`
  );
}

main().catch((e) => {
  process.stderr.write(`[extract] error: ${e?.message ?? String(e)}\n`);
  process.exitCode = 1;
});

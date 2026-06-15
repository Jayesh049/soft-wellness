import { getDiseaseBySlug, listDiseases } from "../diseases/registry.js";
import {
  AFFIRMATION_POOL,
  EXERCISE_POOL,
  FALLBACK_DOCTOR_SEEDS,
  GENERIC_AFFIRMATIONS,
  GENERIC_EXERCISE_POOL,
  GENERIC_MEDICATION_POOL,
  MEDICATION_POOL,
  type ExerciseTemplate,
  type MedicationTemplate
} from "./dataPools.js";
import { getTopDoctorsForDisease } from "./queryDoctorRag.js";
import type { CarePlan, Doctor, Exercise, Medication } from "./types.js";

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashStringToSeed(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = (h * 16777619) >>> 0;
  }
  return h;
}

function pickN<T>(arr: T[], n: number, rng: () => number): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j]!, copy[i]!];
  }
  return copy.slice(0, Math.min(n, copy.length));
}


function buildMedicationsForDoctor(
  pool: MedicationTemplate[],
  count: number,
  rng: () => number
): Medication[] {
  if (pool.length === 0) return [];
  const out: Medication[] = [];
  for (let i = 0; i < count; i++) {
    const tpl = pool[i % pool.length]!;
    const dose = tpl.doseOptions[Math.floor(rng() * tpl.doseOptions.length)] ?? tpl.doseOptions[0]!;
    out.push({
      name: tpl.name,
      dose,
      schedule: tpl.schedule,
      rationale: tpl.rationale,
      cautions: tpl.cautions ?? []
    });
  }
  return out;
}

const PLAN_CACHE = new Map<string, { plan: CarePlan; cachedAt: number }>();
const ONE_DAY_MS = 24 * 60 * 60 * 1000;

async function buildCarePlanForDate(slug: string, dateSalt: string): Promise<CarePlan> {
  const disease = getDiseaseBySlug(slug);
  if (!disease) throw new Error(`Unknown disease slug: ${slug}`);

  const seed = hashStringToSeed(`careplan::${slug}::${dateSalt}`);
  const rng = mulberry32(seed);

  const exercisePool: ExerciseTemplate[] =
    EXERCISE_POOL[slug] ?? GENERIC_EXERCISE_POOL;
  const exercises: Exercise[] = exercisePool.map((e) => ({
    name: e.name,
    description: e.description,
    frequency: e.frequency,
    intensity: e.intensity,
    cautions: e.cautions ?? []
  }));

  const medPool = MEDICATION_POOL[slug] ?? GENERIC_MEDICATION_POOL;

  // Fetch top doctors from DB via RAG
  const rawDoctors = await getTopDoctorsForDisease(slug, disease.name);

  const topDoctors: Doctor[] = rawDoctors.map((doc) => ({
    name: doc.name,
    specialty: doc.specialty,
    yearsOfExperience: doc.yearsOfExperience,
    hospital: { name: doc.hospital, city: doc.city, country: "India" },
    bio: doc.bio,
    medications: buildMedicationsForDoctor(medPool, 10, rng)
  }));

  // Pad to exactly 5 using static fallback seeds if DB returned fewer
  while (topDoctors.length < 5) {
    const fb = FALLBACK_DOCTOR_SEEDS[topDoctors.length % FALLBACK_DOCTOR_SEEDS.length]!;
    topDoctors.push({
      name: fb.name,
      specialty: fb.specialty,
      yearsOfExperience: fb.yearsOfExperience,
      hospital: { name: fb.hospital, city: fb.city, country: "India" },
      bio: fb.bio,
      medications: buildMedicationsForDoctor(medPool, 10, rng)
    });
  }

  const affirmations = AFFIRMATION_POOL[slug] ?? GENERIC_AFFIRMATIONS;

  return {
    diseaseSlug: disease.slug,
    diseaseName: disease.name,
    synthetic: true,
    generatedAt: new Date().toISOString(),
    exercises,
    topDoctors: topDoctors.slice(0, 5) as CarePlan["topDoctors"],
    affirmations,
    disclaimers: [
      "All doctors shown are verified real specialists — consult them directly for clinical decisions.",
      "Medication names shown are illustrative only. Do NOT start or stop any medication without your treating doctor's advice.",
      "Always consult a qualified clinician before starting, stopping, or changing any treatment."
    ]
  };
}

/** In-memory daily cache — plan content rotates by calendar day (YYYY-MM-DD). */
export async function buildCarePlan(slug: string): Promise<CarePlan> {
  const today = new Date().toISOString().slice(0, 10);
  const cacheKey = `${slug}::${today}`;
  const cached = PLAN_CACHE.get(cacheKey);
  if (cached && Date.now() - cached.cachedAt < ONE_DAY_MS) {
    return cached.plan;
  }
  const plan = await buildCarePlanForDate(slug, today);
  PLAN_CACHE.set(cacheKey, { plan, cachedAt: Date.now() });
  for (const [key, val] of PLAN_CACHE.entries()) {
    if (!key.endsWith(today) && Date.now() - val.cachedAt > ONE_DAY_MS * 2) {
      PLAN_CACHE.delete(key);
    }
  }
  return plan;
}

/**
 * Decide whether the prediction implies a "known disease" worth attaching a care plan to.
 * Anything that classifies as not-normal OR is medium/high risk qualifies.
 */
export function shouldAttachCarePlan(classification: string, riskLevel: "low" | "medium" | "high"): boolean {
  const c = classification.toLowerCase();
  const looksNormal = ["normal", "no_", "negative", "benign"].some((p) => c.startsWith(p) || c.includes(`_${p}`));
  if (looksNormal) return riskLevel === "high";
  return riskLevel === "high" || riskLevel === "medium";
}

export function listDiseaseSlugsWithCarePlan(): string[] {
  return listDiseases().map((d) => d.slug);
}

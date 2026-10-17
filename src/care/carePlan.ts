import { getDiseaseBySlug, listDiseases } from "../diseases/registry.js";
import {
  AFFIRMATION_POOL,
  CAREGIVER_AFFIRMATIONS,
  EXERCISE_POOL,
  FALLBACK_DOCTOR_SEEDS,
  GENERIC_AFFIRMATIONS,
  GENERIC_EXERCISE_POOL,
  MEDICATION_POOL,
  type MedicationTemplate
} from "./dataPools.js";
import { CHILD_ACTIVITY_GUIDES, childActivityGroup, type ChildActivityGroup } from "./childActivity.js";
import { getTopDoctorsForDisease, specialtyOk } from "./queryDoctorRag.js";
import { specialtiesForSlug } from "./organSpecialties.js";
import type { CarePlan, Doctor, Exercise, Medication } from "./types.js";
import { ageBandOf, ageInDays, isChildBand, type Patient } from "../report/interpretLab.js";

/** At most this many medicines are listed with each doctor. */
const MEDICINES_PER_DOCTOR = 10;

/**
 * The curated medicine list for the disease, without doses: a dose is set by
 * the treating doctor for the person in front of them, so the entry says so
 * instead of showing a number picked at random.
 */
function medicinesWithoutDoses(pool: MedicationTemplate[]): Medication[] {
  return pool.slice(0, MEDICINES_PER_DOCTOR).map((tpl) => ({
    name: tpl.name,
    dose: "Set by your doctor",
    schedule: tpl.schedule,
    rationale: tpl.rationale,
    cautions: tpl.cautions ?? []
  }));
}

/**
 * Specialties for the registry diseases that organSpecialties.ts does not map
 * (eye, skin, breast and sleep conditions), so their plans list the right kind
 * of doctor instead of any doctor.
 */
const MORE_SPECIALTIES: Record<string, string[]> = {
  "skin-cancer": ["Dermatology", "Oncology"],
  "breast-cancer": ["Oncology", "Breast"],
  "diabetic-retinopathy": ["Ophthalmology", "Retina"],
  glaucoma: ["Ophthalmology"],
  cataract: ["Ophthalmology"],
  "sleep-apnea": ["Pulmonology", "Sleep", "Otolaryngology"]
};

/** A child's doctors are paediatric specialists (any paediatric specialty or neonatology). */
const PAEDIATRIC_SPECIALTIES = ["Pediatric", "Paediatric", "Neonatology"];

function specialtiesFor(slug: string, child: boolean): string[] {
  if (child) return PAEDIATRIC_SPECIALTIES;
  const mapped = specialtiesForSlug(slug);
  return mapped.length ? mapped : MORE_SPECIALTIES[slug] ?? [];
}

/** Shown in place of a child's medicines table. */
export const CHILD_MEDICATION_NOTE =
  "Medicines for a child are not listed here. A child's medicine and dose are worked out from the child's weight and age by the paediatrician, and an adult dose must never be given. Aspirin is not given to anyone under 16 (risk of Reye's syndrome) unless a specialist prescribes it.";

function noCuratedListNote(diseaseName: string): string {
  return `No medicine list is shown for ${diseaseName}: this app has no reviewed list for it. Your doctor decides which medicines, if any, are right for you.`;
}

/** Plan options: the patient from the report decides the audience (a child gets a child's plan). */
export type CarePlanOptions = { patient?: Patient };

const PLAN_CACHE = new Map<string, { plan: CarePlan; cachedAt: number }>();
const ONE_DAY_MS = 24 * 60 * 60 * 1000;

/** The WHO activity group for a child, or undefined for an adult or an unknown age. */
function childGroupOf(patient?: Patient): ChildActivityGroup | undefined {
  if (!isChildBand(ageBandOf(patient))) return undefined;
  const days = ageInDays(patient);
  return childActivityGroup(days === undefined ? 0 : days / 365.25);
}

async function buildCarePlanUncached(slug: string, childGroup: ChildActivityGroup | undefined): Promise<CarePlan> {
  const disease = getDiseaseBySlug(slug);
  if (!disease) throw new Error(`Unknown disease slug: ${slug}`);
  const child = childGroup !== undefined;
  const specialties = specialtiesFor(slug, child);

  // A child moves through play and age-appropriate activity (WHO 2019 and 2020),
  // never adult exercise prescriptions or forceful breathing such as Kapalabhati.
  const exercises: Exercise[] = (childGroup ? CHILD_ACTIVITY_GUIDES[childGroup].items : (EXERCISE_POOL[slug] ?? GENERIC_EXERCISE_POOL)).map((e) => ({
    name: e.name,
    description: e.description,
    frequency: e.frequency,
    intensity: e.intensity,
    cautions: e.cautions ?? []
  }));

  // Medicines: never for a child (a weight-based dose set by the paediatrician),
  // and for an adult only from a curated list for the disease. The generic list
  // it used to fall back to put paracetamol 1000 mg into a liver disease plan.
  const pool = child ? undefined : MEDICATION_POOL[slug];
  const medications = pool ? medicinesWithoutDoses(pool) : [];
  const medicationNote = child ? CHILD_MEDICATION_NOTE : pool ? undefined : noCuratedListNote(disease.name);

  // Doctors whose specialty matches the condition (a paediatric specialty for
  // a child), from the directory first, then from the starter list. Fewer than
  // five is shown as fewer, never padded with an unrelated specialty.
  const rawDoctors = await getTopDoctorsForDisease(slug, disease.name, 5, specialties);
  const topDoctors: Doctor[] = rawDoctors.map((doc) => ({
    name: doc.name,
    specialty: doc.specialty,
    yearsOfExperience: doc.yearsOfExperience,
    hospital: { name: doc.hospital, city: doc.city, country: "India" },
    bio: doc.bio,
    medications
  }));
  const seen = new Set(topDoctors.map((d) => d.name));
  for (const fb of FALLBACK_DOCTOR_SEEDS) {
    if (topDoctors.length >= 5) break;
    if (seen.has(fb.name) || !specialties.length || !specialtyOk(fb.specialty, specialties)) continue;
    topDoctors.push({
      name: fb.name,
      specialty: fb.specialty,
      yearsOfExperience: fb.yearsOfExperience,
      hospital: { name: fb.hospital, city: fb.city, country: "India" },
      bio: `Sample profile from this app's starter list, not a verified doctor. ${fb.bio}`,
      medications
    });
  }

  const doctorNote =
    topDoctors.length === 0
      ? `No doctor in this app's list matches ${specialties.length ? specialties.join(" or ") : "this condition"} yet.${child ? " For a child, start with a paediatrician." : " Ask your doctor for a referral."}`
      : topDoctors.length < 5
        ? `Only ${topDoctors.length} ${topDoctors.length === 1 ? "doctor" : "doctors"} in this app's list ${topDoctors.length === 1 ? "matches" : "match"} ${specialties.join(" or ")}, so fewer than five are shown.`
        : undefined;

  return {
    diseaseSlug: disease.slug,
    diseaseName: disease.name,
    synthetic: true,
    generatedAt: new Date().toISOString(),
    exercises,
    topDoctors,
    affirmations: child ? CAREGIVER_AFFIRMATIONS : (AFFIRMATION_POOL[slug] ?? GENERIC_AFFIRMATIONS),
    disclaimers: [
      "Doctors are listed by how well their specialty matches this condition. They are listings, not a referral or an endorsement: check a doctor's registration before you book.",
      ...(doctorNote ? [doctorNote] : []),
      ...(child
        ? ["This plan is written for a child: activity and play for the child's age, and no adult medicines or doses. Follow the paediatrician's advice."]
        : ["Medication names shown are illustrative only. Do NOT start or stop any medication without your treating doctor's advice."]),
      "Always consult a qualified clinician before starting, stopping, or changing any treatment."
    ],
    audience: child ? "child" : "adult",
    ...(medicationNote ? { medicationNote } : {})
  };
}

/**
 * In-memory cache for a day (YYYY-MM-DD), so the doctor lookup runs at most
 * once a day per plan; the plan's content is no longer drawn by date. The cache
 * key holds the audience (a child's WHO age group), so a child's plan is never
 * served to an adult or the other way round.
 */
export async function buildCarePlan(slug: string, opts: CarePlanOptions = {}): Promise<CarePlan> {
  const today = new Date().toISOString().slice(0, 10);
  const childGroup = childGroupOf(opts.patient);
  const cacheKey = `${slug}::${childGroup ? `child-${childGroup}` : "adult"}::${today}`;
  const cached = PLAN_CACHE.get(cacheKey);
  if (cached && Date.now() - cached.cachedAt < ONE_DAY_MS) {
    return cached.plan;
  }
  const plan = await buildCarePlanUncached(slug, childGroup);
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

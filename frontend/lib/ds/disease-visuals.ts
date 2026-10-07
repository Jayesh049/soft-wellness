import type { IconName } from "../../components/ds/icons";
import type { DiseaseSummary, ModelKind } from "../types";

/** Luminous organ artwork (public/ds/organs/glow) used for non-imaging models. */
export type OrganArt =
  | "brain"
  | "lungs"
  | "heart"
  | "kidney"
  | "liver"
  | "eyes"
  | "bone"
  | "skin"
  | "blood"
  | "pancreas"
  | "breasts"
  | "immune"
  | "muscles";

type Visual = { icon: IconName; organ: OrganArt };

/** One place that decides how each disease looks. Pages never hard-code this. */
const VISUALS: Record<string, Visual> = {
  "brain-tumor": { icon: "brain", organ: "brain" },
  pneumonia: { icon: "lungs", organ: "lungs" },
  tuberculosis: { icon: "lungs", organ: "lungs" },
  "covid-19": { icon: "virus", organ: "immune" },
  "skin-cancer": { icon: "scan", organ: "skin" },
  "diabetic-retinopathy": { icon: "eye", organ: "eyes" },
  glaucoma: { icon: "eye", organ: "eyes" },
  cataract: { icon: "scan-eye", organ: "eyes" },
  "breast-cancer": { icon: "ribbon", organ: "breasts" },
  "lung-cancer": { icon: "microscope", organ: "lungs" },
  "bone-fracture": { icon: "bone-fracture", organ: "bone" },
  alzheimers: { icon: "brain", organ: "brain" },
  diabetes: { icon: "droplet", organ: "pancreas" },
  "heart-disease": { icon: "heart-pulse", organ: "heart" },
  "kidney-disease": { icon: "droplets", organ: "kidney" },
  "liver-disease": { icon: "test-tube", organ: "liver" },
  stroke: { icon: "zap", organ: "brain" },
  hypertension: { icon: "gauge", organ: "blood" },
  parkinsons: { icon: "audio-waveform", organ: "muscles" },
  "sleep-apnea": { icon: "moon-star", organ: "lungs" }
};

export const CATEGORY_META: Record<
  DiseaseSummary["category"],
  { label: string; plural: string; icon: IconName; description: string; inputs: string }
> = {
  imaging: {
    label: "Imaging",
    plural: "Imaging models",
    icon: "scan-line",
    description: "Brain MRI · chest X-ray · retina · skin · breast ultrasound · histopathology",
    inputs: "Image upload"
  },
  clinical: {
    label: "Clinical",
    plural: "Clinical models",
    icon: "stethoscope",
    description: "Published clinical formulas on lab and vital-sign fields",
    inputs: "Clinical form"
  },
  signal: {
    label: "Signal",
    plural: "Signal models",
    icon: "activity",
    description: "Voice features and questionnaire scoring — hand-tuned rules",
    inputs: "Signal & questionnaire"
  }
};

export function diseaseIcon(slug: string, category?: DiseaseSummary["category"]): IconName {
  return VISUALS[slug]?.icon ?? (category ? CATEGORY_META[category].icon : "activity");
}

export function organArtUrl(organ: OrganArt): string {
  return `/ds/organs/glow/${organ}.webp`;
}

/** Still Water line art (lake blue on mist) — not every organ has one. */
const MIST_ORGANS = new Set<OrganArt>(["brain", "lungs", "heart", "kidney", "liver", "eyes", "bone", "blood", "pancreas", "immune", "muscles"]);

export function mistOrganUrl(organ: OrganArt): string | null {
  return MIST_ORGANS.has(organ) ? `/ds/organs/mist/${organ}.webp` : null;
}

/** Which organ illustrates a disease (both themes use the same organ). */
export function diseaseOrgan(slug: string): OrganArt {
  return VISUALS[slug]?.organ ?? "brain";
}

/** Luminous organ artwork for a disease, regardless of category. */
export function diseaseOrganArt(slug: string): string {
  return organArtUrl(VISUALS[slug]?.organ ?? "brain");
}

/** Card / header imagery: a held-out example scan for imaging models, luminous organ art otherwise. */
export function diseaseImage(
  d: Pick<DiseaseSummary, "slug" | "category">,
  samples?: Record<string, Array<{ url: string }>>
): { src: string; kind: "scan" | "organ" } {
  const scan = d.category === "imaging" ? samples?.[d.slug]?.[0]?.url : undefined;
  if (scan) return { src: scan, kind: "scan" };
  const organ = VISUALS[d.slug]?.organ ?? "brain";
  return { src: organArtUrl(organ), kind: "organ" };
}

/** "Pneumonia (chest X-ray)" → "Chest X-ray"; forms → "Clinical form · 5 fields". */
export function inputLabel(d: DiseaseSummary): string {
  const m = d.name.match(/\(([^)]+)\)\s*$/);
  if (d.inputSpec.kind === "image") {
    const raw = m?.[1] ?? "Image";
    return raw.charAt(0).toUpperCase() + raw.slice(1);
  }
  const n = d.inputSpec.fields.length;
  const kind = d.category === "signal" ? (/questionnaire/i.test(d.name) ? "Questionnaire" : "Signal features") : "Clinical form";
  return `${kind} · ${n} field${n === 1 ? "" : "s"}`;
}

/** Display name without the trailing modality in parentheses. */
export function diseaseTitle(d: Pick<DiseaseSummary, "name">): string {
  return d.name.replace(/\s*\([^)]*\)\s*$/, "").trim() || d.name;
}

export function modelKindLabel(kind: ModelKind): string {
  if (kind === "open-source-pretrained") return "Pretrained · open source";
  if (kind === "self-trained") return "Self-trained";
  return "Rule-based";
}

/** Average of measured held-out accuracies (only models that report one). */
export function averageAccuracy(diseases: DiseaseSummary[]): { avg: number | null; n: number } {
  const vals = diseases.map((d) => d.accuracy).filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  if (!vals.length) return { avg: null, n: 0 };
  return { avg: vals.reduce((a, b) => a + b, 0) / vals.length, n: vals.length };
}

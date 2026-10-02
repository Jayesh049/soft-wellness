/**
 * DailyHeroEngine — one reusable hero, a new composition every day.
 *
 * - Deterministic: same local date → same experience; next day → a different one.
 * - No routes per day: the dashboard shell is stable, only the hero composition changes.
 * - Each experience varies layout, visual, motion family, accent, copy, CTA and insight.
 * - Content is educational and truthful: CTAs point at real features, metrics are
 *   computed from the live model registry, insights mirror the app's care-tip deck.
 */
import type { OrganArt } from "./disease-visuals";

export type HeroLayout = "split" | "editorial" | "metric" | "insight" | "scan" | "timeline" | "story" | "breath" | "conversation";
export type HeroMotion = "botanical" | "neural" | "scan" | "metrics" | "timeline" | "breath";
export type HeroAccent = "forest" | "ai" | "sage" | "amber";

export type HeroVisual =
  | { kind: "brain-orb" }
  | { kind: "organ"; organ: OrganArt }
  | { kind: "botanical" }
  | { kind: "constellation" }
  | { kind: "scan"; slug: string; image: string }
  | { kind: "chart" }
  | { kind: "timeline" }
  | { kind: "breath" }
  | { kind: "story" }
  | { kind: "conversation" };

/** Live numbers a hero may feature (computed from /api/diseases at render time). */
export type HeroMetric = "avgImagingAccuracy" | "modelCount" | "imagingCount" | "clinicalCount" | "sampleCount";

export type HeroExperience = {
  id: string;
  layout: HeroLayout;
  motion: HeroMotion;
  accent: HeroAccent;
  eyebrow: string;
  /** Headline lines — rendered as masked lines that rise in sequence. */
  headline: string[];
  subtitle: string;
  primary: { label: string; href: string };
  secondary: { label: string; href: string };
  visual: HeroVisual;
  insight: { tag: string; title: string; body: string };
  metric?: HeroMetric;
};

export const HERO_EXPERIENCES: HeroExperience[] = [
  {
    id: "healthier-tomorrows",
    layout: "split",
    motion: "neural",
    accent: "forest",
    eyebrow: "Medical intelligence",
    headline: ["AI for", "healthier", "tomorrows."],
    subtitle: "Detect earlier. Understand deeper. Care better.",
    primary: { label: "Explore Disease Hub", href: "/hub" },
    secondary: { label: "Run a live demo", href: "/diseases/brain-tumor?sample=1" },
    visual: { kind: "brain-orb" },
    insight: { tag: "Lifestyle tip", title: "Two-minute breath", body: "Slow nasal breathing for two minutes can ease stress spikes that nudge blood pressure up." },
    metric: "modelCount"
  },
  {
    id: "calmer-today",
    layout: "editorial",
    motion: "botanical",
    accent: "sage",
    eyebrow: "Today",
    headline: ["A calmer today", "builds a healthier tomorrow."],
    subtitle: "Small, steady choices compound. Start with the one you can keep today.",
    primary: { label: "Ask the care assistant", href: "/chat" },
    secondary: { label: "Explore Disease Hub", href: "/hub" },
    visual: { kind: "botanical" },
    insight: { tag: "Nutrition tip", title: "Plate color", body: "Aim for leafy greens and colorful vegetables across the week." }
  },
  {
    id: "understand-the-signal",
    layout: "insight",
    motion: "neural",
    accent: "ai",
    eyebrow: "Early signals",
    headline: ["Understand the signal", "before it becomes a problem."],
    subtitle: "Imaging, clinical and signal models in one place — each labeled with how it was trained and how well it tests.",
    primary: { label: "Browse AI models", href: "/hub" },
    secondary: { label: "Validate in Test Lab", href: "/test-lab" },
    visual: { kind: "constellation" },
    insight: { tag: "Lifestyle tip", title: "Post-meal stroll", body: "A 10-minute walk after meals can blunt glucose rises — especially helpful with diabetes risk." },
    metric: "modelCount"
  },
  {
    id: "small-steps",
    layout: "split",
    motion: "botanical",
    accent: "forest",
    eyebrow: "Daily practice",
    headline: ["Small steps.", "Stronger health."],
    subtitle: "Progress comes from consistency, not perfection. Your lab values are a place to begin, not a verdict.",
    primary: { label: "Analyze a lab report", href: "/report" },
    secondary: { label: "Ask about a result", href: "/chat" },
    visual: { kind: "organ", organ: "heart" },
    insight: { tag: "Lifestyle tip", title: "Blood pressure walks", body: "Short daily walks and less salty snacks can support healthier blood pressure trends." }
  },
  {
    id: "find-your-rhythm",
    layout: "breath",
    motion: "breath",
    accent: "sage",
    eyebrow: "Pause",
    headline: ["Your health has a rhythm.", "Find yours."],
    subtitle: "Follow one slow breath with the circle — in for four, out for six — then decide what today needs.",
    primary: { label: "Talk to the care assistant", href: "/chat" },
    secondary: { label: "Review your history", href: "/history" },
    visual: { kind: "breath" },
    insight: { tag: "Lifestyle tip", title: "Sleep window", body: "A steady bedtime and less screen light in the last hour support recovery and mood." }
  },
  {
    id: "careful-story",
    layout: "scan",
    motion: "scan",
    accent: "ai",
    eyebrow: "Imaging",
    headline: ["Every scan tells", "a careful story."],
    subtitle: "Watch an imaging model read one of the exact chest X-rays we validate it with — and see how confident it really is.",
    primary: { label: "Try a chest X-ray", href: "/diseases/pneumonia?sample=1" },
    secondary: { label: "Open the Test Lab", href: "/test-lab" },
    visual: { kind: "scan", slug: "pneumonia", image: "/disease-samples/pneumonia/1.jpg" },
    insight: { tag: "How it works", title: "Detection → resolution → solution", body: "Each run returns a prediction, the next clinical steps for that risk level, and patient education." },
    metric: "sampleCount"
  },
  {
    id: "measured-not-promised",
    layout: "metric",
    motion: "metrics",
    accent: "forest",
    eyebrow: "Transparency",
    headline: ["Measured,", "not promised."],
    subtitle: "Held-out accuracy is shown for every model that reports one — and missing numbers stay visibly missing.",
    primary: { label: "See model accuracy", href: "/test-lab" },
    secondary: { label: "Read the methodology", href: "/about#methodology" },
    visual: { kind: "chart" },
    insight: { tag: "Method", title: "Held-out testing", body: "Accuracy is measured on images the model never saw while training. It is not clinical validation." },
    metric: "avgImagingAccuracy"
  },
  {
    id: "one-step-at-a-time",
    layout: "timeline",
    motion: "timeline",
    accent: "sage",
    eyebrow: "Your timeline",
    headline: ["Your health story,", "one step at a time."],
    subtitle: "Questions, reports and detections gather into one calm timeline you can revisit any time.",
    primary: { label: "Open history", href: "/history" },
    secondary: { label: "Analyze a report", href: "/report" },
    visual: { kind: "timeline" },
    insight: { tag: "Nutrition tip", title: "Fiber first", body: "Start meals with salad, dal, or veggies so fiber slows sugar spikes and supports lipids." }
  },
  {
    id: "technology-compassion",
    layout: "story",
    motion: "botanical",
    accent: "forest",
    eyebrow: "Our principle",
    headline: ["Technology", "meets compassion."],
    subtitle: "Because every scan, every question and every report represents a real human story.",
    primary: { label: "Our trust principles", href: "/about" },
    secondary: { label: "Doctors & Patients", href: "/platform" },
    visual: { kind: "story" },
    insight: { tag: "Privacy", title: "Synthetic data only", body: "The workspace runs on synthetic, de-identified data. Upload reports without names or phone numbers." }
  },
  {
    id: "plain-language",
    layout: "split",
    motion: "scan",
    accent: "amber",
    eyebrow: "Lab report intelligence",
    headline: ["Lab values,", "in plain language."],
    subtitle: "Upload a de-identified report and see what looks high, low or normal — organ by organ, with sources.",
    primary: { label: "Analyze a report", href: "/report" },
    secondary: { label: "Try a sample report", href: "/test-lab" },
    visual: { kind: "organ", organ: "kidney" },
    insight: { tag: "Nutrition tip", title: "Iron-rich bites", body: "Pair leafy greens or lentils with vitamin C foods (citrus, amla) to support iron absorption." }
  },
  {
    id: "ask-the-question",
    layout: "conversation",
    motion: "timeline",
    accent: "ai",
    eyebrow: "Care assistant",
    headline: ["Ask the question", "you’ve been holding."],
    subtitle: "Plain-language answers grounded in care knowledge — educational support, never a diagnosis.",
    primary: { label: "Start a conversation", href: "/chat" },
    secondary: { label: "See past answers", href: "/history" },
    visual: { kind: "conversation" },
    insight: { tag: "Lifestyle tip", title: "Stay hydrated", body: "Sip water through the day. Pale urine is a simple check that you are drinking enough." }
  },
  {
    id: "quiet-hours",
    layout: "editorial",
    motion: "breath",
    accent: "sage",
    eyebrow: "Rest",
    headline: ["Recovery happens", "in the quiet hours."],
    subtitle: "Steady sleep supports mood, glucose and blood pressure. Tonight, try a consistent wind-down.",
    primary: { label: "Sleep apnea screening", href: "/diseases/sleep-apnea" },
    secondary: { label: "Ask about sleep", href: "/chat" },
    visual: { kind: "botanical" },
    insight: { tag: "Lifestyle tip", title: "Sleep window", body: "A steady bedtime and less screen light in the last hour support recovery and mood." }
  },
  {
    id: "know-your-numbers",
    layout: "metric",
    motion: "metrics",
    accent: "amber",
    eyebrow: "Heart health",
    headline: ["Know your numbers.", "Protect your heart."],
    subtitle: "Framingham-style risk, blood-pressure staging and lipids — scored step by step from fields you enter.",
    primary: { label: "Heart risk detector", href: "/diseases/heart-disease" },
    secondary: { label: "Hypertension check", href: "/diseases/hypertension" },
    visual: { kind: "organ", organ: "heart" },
    insight: { tag: "Nutrition tip", title: "Cholesterol awareness", body: "Fiber-rich meals and steady walks help keep lipid markers in a healthier range." },
    metric: "clinicalCount"
  },
  {
    id: "trust-is-earned",
    layout: "scan",
    motion: "scan",
    accent: "forest",
    eyebrow: "Validation",
    headline: ["Trust is earned,", "one test at a time."],
    subtitle: "Every imaging model ships with the samples we validate it on. Open any one and run it live.",
    primary: { label: "Open the Test Lab", href: "/test-lab" },
    secondary: { label: "Retina screening", href: "/diseases/diabetic-retinopathy?sample=1" },
    visual: { kind: "scan", slug: "diabetic-retinopathy", image: "/disease-samples/diabetic-retinopathy/1.jpg" },
    insight: { tag: "Method", title: "Same samples, every time", body: "The Test Lab uses the exact images and lab reports we validate with, so results are reproducible." },
    metric: "imagingCount"
  }
];

const DAY_MS = 86_400_000;

/** Days since 1970-01-01 in the viewer's local calendar (changes at local midnight). */
export function localDayNumber(now = new Date()): number {
  return Math.floor(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / DAY_MS);
}

export function dateForDay(day: number): Date {
  const d = new Date(day * DAY_MS);
  return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function cycleOrder(cycle: number, n: number): number[] {
  const order = Array.from({ length: n }, (_, i) => i);
  const rand = mulberry32(0x5eed ^ Math.imul(cycle + 1, 2654435761));
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [order[i], order[j]] = [order[j]!, order[i]!];
  }
  return order;
}

/**
 * Deterministic selector: a seeded shuffle per cycle of N days, so every
 * experience appears once per cycle, consecutive days never repeat (also across
 * cycle boundaries), and the order is not a predictable rotation.
 */
export function experienceIndexForDay(day: number, n = HERO_EXPERIENCES.length): number {
  const cycle = Math.floor(day / n);
  const pos = ((day % n) + n) % n;
  const order = cycleOrder(cycle, n);
  // Never repeat across a cycle boundary: the previous cycle's last day is fixed.
  const prevLast = cycleOrder(cycle - 1, n)[n - 1];
  if (n > 2 && order[0] === prevLast) [order[0], order[1]] = [order[1]!, order[0]!];
  return order[pos]!;
}

export function experienceForDay(day: number): HeroExperience {
  return HERO_EXPERIENCES[experienceIndexForDay(day)]!;
}

export function experienceById(id: string): HeroExperience | undefined {
  return HERO_EXPERIENCES.find((e) => e.id === id);
}

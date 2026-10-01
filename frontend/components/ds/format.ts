/** Formatting helpers shared by the redesigned pages (pure, SSR-safe). */

export function formatBytes(n: number): string {
  if (!Number.isFinite(n) || n < 0) return "—";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

export function pct(v: number | null | undefined, digits = 0): string {
  if (v == null || !Number.isFinite(v)) return "—";
  return `${(v * 100).toFixed(digits)}%`;
}

/** "tumor_likely" → "Tumor likely", "low_risk" → "Low risk". */
/** Acronyms that should keep their casing when a machine label is humanized. */
const ACRONYMS: Record<string, string> = {
  ml: "ML",
  ai: "AI",
  api: "API",
  llm: "LLM",
  hf: "HF",
  vit: "ViT",
  auc: "AUC",
  roc: "ROC",
  cv: "CV",
  rf: "RF",
  hog: "HOG",
  cnn: "CNN",
  mri: "MRI",
  ct: "CT",
  ecg: "ECG",
  bmi: "BMI",
  rag: "RAG",
  pdf: "PDF"
};

export function humanize(label: string): string {
  const s = label.replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim();
  if (!s) return label;
  const words = s.split(" ").map((w) => ACRONYMS[w.toLowerCase()] ?? w);
  const out = words.join(" ");
  return out.charAt(0).toUpperCase() + out.slice(1);
}

export function timeAgo(iso: string | number | Date, now = Date.now()): string {
  const t = new Date(iso).getTime();
  if (!Number.isFinite(t)) return "";
  const s = Math.round((now - t) / 1000);
  if (s < 45) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} hr${h === 1 ? "" : "s"} ago`;
  const d = Math.round(h / 24);
  if (d < 7) return `${d} day${d === 1 ? "" : "s"} ago`;
  return new Date(t).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

export function dayLabel(iso: string | number | Date, now = new Date()): string {
  const d = new Date(iso);
  const start = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((start(now) - start(d)) / 86_400_000);
  if (diff === 0) return "Today";
  if (diff === 1) return "Yesterday";
  return d.toLocaleDateString(undefined, { weekday: diff < 7 ? "long" : undefined, month: "long", day: "numeric", year: d.getFullYear() === now.getFullYear() ? undefined : "numeric" });
}

export function clockTime(iso: string | number | Date): string {
  return new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

export function greeting(hour = new Date().getHours()): string {
  if (hour < 5) return "Good evening";
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

/** "049_Jayesh kumar singh" → "Jayesh". */
export function firstName(raw: string | null | undefined): string {
  if (!raw) return "";
  const cleaned = raw.replace(/^\d+_/, "").trim();
  const first = cleaned.split(/\s+/)[0] ?? "";
  return first ? first.charAt(0).toUpperCase() + first.slice(1) : "";
}

export function initials(name: string | null | undefined): string {
  if (!name) return "G";
  return (
    name
      .replace(/^\d+_/, "")
      .split(/\s+/)
      .filter(Boolean)
      .map((w) => w[0])
      .join("")
      .slice(0, 2)
      .toUpperCase() || "G"
  );
}

/** "Pneumonia (chest X-ray)" → { title: "Pneumonia", input: "Chest X-ray" }. */
export function splitDiseaseName(name: string): { title: string; input: string | null } {
  const m = name.match(/^(.*?)\s*\((.+)\)\s*$/);
  if (!m) return { title: name, input: null };
  const input = m[2]!.trim();
  return { title: m[1]!.trim(), input: input.charAt(0).toUpperCase() + input.slice(1) };
}

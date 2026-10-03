/** Small formatting helpers shared by the Doctors & Patients sections. */

const HONORIFIC = /^(dr|mr|mrs|ms|miss|prof)\.?$/i;

/** Name words without a leading title ("Dr. Meera Iyer" → ["Meera", "Iyer"]). */
function nameWords(name?: string | null): string[] {
  const words = (name || "").trim().split(/\s+/).filter(Boolean);
  while (words.length > 1 && HONORIFIC.test(words[0]!)) words.shift();
  return words;
}

/**
 * Two-letter initials that skip titles: "Dr. Meera Iyer" → "MI", "Jayesh Kumar Singh" → "JK"
 * (first two words, like the API). Initials the API sent win unless the name starts with a title.
 */
export function personInitials(name?: string | null, given?: string | null): string {
  const raw = (name || "").trim();
  const titled = HONORIFIC.test(raw.split(/\s+/)[0] || "") && raw.split(/\s+/).length > 1;
  if (given && given.trim() && !titled) return given.trim().slice(0, 2).toUpperCase();
  const w = nameWords(raw);
  if (w.length === 0) return (given || "?").slice(0, 2).toUpperCase();
  return w
    .slice(0, 2)
    .map((x) => x[0] || "")
    .join("")
    .toUpperCase();
}

/** How to greet someone: first name for patients, "Dr. Iyer" for a doctor whose name starts with Dr. */
export function greetingName(name?: string | null): string {
  const raw = (name || "").trim();
  const words = raw.split(/\s+/).filter(Boolean);
  if (words.length > 1 && /^dr\.?$/i.test(words[0]!)) {
    return `Dr. ${words[words.length - 1]}`;
  }
  return nameWords(raw)[0] || "";
}

export function greetingForNow(d = new Date()): string {
  const h = d.getHours();
  if (h < 5) return "Good evening";
  if (h < 12) return "Good morning";
  if (h < 17) return "Good afternoon";
  return "Good evening";
}

export const rupees = (n: number | null | undefined) => "₹" + Math.round(Number(n) || 0).toLocaleString("en-IN");

/** "Thursday, 8 October" */
export function longDay(d: Date): string {
  return d.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
}

/** "Thu 8 Oct" */
export function shortDay(d: Date): string {
  return d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
}

/** "11:00 AM" */
export function clock(d: Date): string {
  return d.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: true });
}

/** "11:00 – 11:30 AM" (or "11:30 AM – 12:00 PM" across noon). */
export function timeRange(start: Date, minutes = 30): string {
  const end = new Date(start.getTime() + minutes * 60000);
  const a = clock(start);
  const b = clock(end);
  const ampmA = a.slice(-2);
  const ampmB = b.slice(-2);
  return ampmA === ampmB ? `${a.slice(0, -3)} – ${b}` : `${a} – ${b}`;
}

/** Whole calendar days from today to `d` (0 = today, negative = past). */
export function daysFromToday(d: Date, now = new Date()): number {
  const a = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const b = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  return Math.round((b - a) / 86400000);
}

/** "Today", "Tomorrow", "In 5 days", "3 days ago". */
export function relativeDay(d: Date, now = new Date()): string {
  const n = daysFromToday(d, now);
  if (n === 0) return "Today";
  if (n === 1) return "Tomorrow";
  if (n === -1) return "Yesterday";
  if (n > 1) return `In ${n} days`;
  return `${-n} days ago`;
}

/** "Just now", "5 min ago", "Yesterday", "12 Sep". */
export function timeAgo(iso?: string | null): string {
  if (!iso) return "";
  const t = new Date(iso).getTime();
  if (!Number.isFinite(t)) return "";
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 1) return "Just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const days = Math.round(h / 24);
  if (days === 1) return "Yesterday";
  if (days < 7) return `${days} days ago`;
  return new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

/** Local yyyy-mm-dd for a Date (no UTC shift). */
export function isoDay(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/**
 * Soft Wellness Billing lifestyle scene — day-stable desk props.
 * Default: transparent Soft Wellness leaf + SVG plate/linen (no white boxes).
 * Optional daily photo gen only when BILLING_SCENE_GENERATE=1 and OPENAI_API_KEY is set.
 */
import fs from "node:fs";
import path from "node:path";
import { dayKeyLocal } from "../care/careTipsDaily.js";
import { fetchWithTimeout } from "../lib/fetchWithTimeout.js";

export type BillingSceneUrls = {
  date: string;
  deskUrl: string;
  leafUrl: string;
  plateUrl: string;
  linenUrl: string;
  generated: boolean;
  source: "cache" | "generated" | "fallback";
};

const PROP_NAMES = ["leaf", "plate", "linen"] as const;
type PropName = (typeof PROP_NAMES)[number];

const FALLBACK_BASE = "/soft-wellness/billing-scene/fallback";
const FALLBACK_LEAF = "/soft-wellness/billing-scene/fallback/leaf-eucalyptus.png";

const PROMPTS: Record<PropName, string> = {
  leaf:
    "Isolated eucalyptus leaf stem cutout on fully transparent background, no white square, no box, soft sage-green leaves only",
  plate:
    "Isolated shallow wooden bowl with dried pampas grass cutout on fully transparent background, no white square, no box",
  linen:
    "Isolated crumpled beige linen cloth corner cutout on fully transparent background, no white square, no box",
};

const genLocks = new Map<string, Promise<BillingSceneUrls>>();

function rootDir() {
  return process.cwd();
}

export function billingSceneRoot() {
  return path.join(rootDir(), "data", "billing-scene");
}

function dayDir(dayKey: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dayKey)) throw new Error(`Invalid day key: ${dayKey}`);
  return path.join(billingSceneRoot(), dayKey);
}

function propPath(dayKey: string, name: PropName) {
  return path.join(dayDir(dayKey), `${name}.png`);
}

function deskPath() {
  return path.join(billingSceneRoot(), "desk.jpg");
}

function ensureDeskFromFallback() {
  const dest = deskPath();
  if (fs.existsSync(dest)) return;
  const candidates = [
    path.join(rootDir(), "frontend", "public", "soft-wellness", "billing-scene", "fallback", "desk.jpg"),
    path.join(rootDir(), "public", "soft-wellness", "billing-scene", "fallback", "desk.jpg"),
  ];
  for (const src of candidates) {
    if (fs.existsSync(src)) {
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.copyFileSync(src, dest);
      return;
    }
  }
}

function dayComplete(dayKey: string) {
  return PROP_NAMES.every((n) => fs.existsSync(propPath(dayKey, n)));
}

function apiFileUrl(dayKey: string, name: string) {
  return `/api/platform/billing/scene/file/${dayKey}/${name}`;
}

function fallbackUrls(dayKey: string): BillingSceneUrls {
  return {
    date: dayKey,
    deskUrl: `${FALLBACK_BASE}/desk.jpg`,
    leafUrl: FALLBACK_LEAF,
    plateUrl: `${FALLBACK_BASE}/plate.svg`,
    linenUrl: `${FALLBACK_BASE}/linen.svg`,
    generated: false,
    source: "fallback",
  };
}

function cachedUrls(dayKey: string): BillingSceneUrls {
  return {
    date: dayKey,
    deskUrl: fs.existsSync(deskPath())
      ? apiFileUrl("_static", "desk.jpg")
      : `${FALLBACK_BASE}/desk.jpg`,
    leafUrl: apiFileUrl(dayKey, "leaf.png"),
    plateUrl: apiFileUrl(dayKey, "plate.png"),
    linenUrl: apiFileUrl(dayKey, "linen.png"),
    generated: true,
    source: "cache",
  };
}

async function generateOneProp(name: PropName, outFile: string, apiKey: string): Promise<void> {
  const model = process.env.BILLING_SCENE_IMAGE_MODEL?.trim() || "dall-e-3";
  const res = await fetchWithTimeout("https://api.openai.com/v1/images/generations", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      prompt: PROMPTS[name],
      n: 1,
      size: "1024x1024",
      response_format: "b64_json",
    }),
  }, 90_000);
  if (!res.ok) {
    const errText = await res.text().catch(() => res.statusText);
    throw new Error(`OpenAI image gen failed (${name}): ${res.status} ${errText.slice(0, 200)}`);
  }
  const data = (await res.json()) as { data?: Array<{ b64_json?: string }> };
  const b64 = data.data?.[0]?.b64_json;
  if (!b64) throw new Error(`OpenAI image gen returned no image for ${name}`);
  fs.writeFileSync(outFile, Buffer.from(b64, "base64"));
}

async function generateDay(dayKey: string, apiKey: string): Promise<BillingSceneUrls> {
  const dir = dayDir(dayKey);
  fs.mkdirSync(dir, { recursive: true });
  ensureDeskFromFallback();
  for (const name of PROP_NAMES) {
    const out = propPath(dayKey, name);
    if (!fs.existsSync(out)) {
      await generateOneProp(name, out, apiKey);
    }
  }
  return {
    ...cachedUrls(dayKey),
    source: "generated",
  };
}

/** Resolve today's scene. Default fallback = transparent cutouts (no white boxes). */
export async function ensureBillingScene(dayKey = dayKeyLocal()): Promise<BillingSceneUrls> {
  ensureDeskFromFallback();

  const allowGen = process.env.BILLING_SCENE_GENERATE === "1";
  const apiKey = process.env.OPENAI_API_KEY?.trim();

  if (!allowGen || !apiKey) {
    return fallbackUrls(dayKey);
  }

  if (dayComplete(dayKey)) {
    return cachedUrls(dayKey);
  }

  const existing = genLocks.get(dayKey);
  if (existing) return existing;

  const job = (async () => {
    try {
      return await generateDay(dayKey, apiKey);
    } catch (e) {
      console.warn("[billing-scene] generation failed, using fallback:", (e as Error).message);
      return fallbackUrls(dayKey);
    } finally {
      genLocks.delete(dayKey);
    }
  })();

  genLocks.set(dayKey, job);
  return job;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const STATIC_NAMES = new Set(["desk.jpg"]);
const DAY_NAMES = new Set(["leaf.png", "plate.png", "linen.png"]);

export function resolveBillingSceneFile(dateOrStatic: string, fileName: string): string | null {
  if (dateOrStatic === "_static" && STATIC_NAMES.has(fileName)) {
    ensureDeskFromFallback();
    const p = deskPath();
    return fs.existsSync(p) ? p : null;
  }
  if (!DATE_RE.test(dateOrStatic) || !DAY_NAMES.has(fileName)) return null;
  const p = path.join(dayDir(dateOrStatic), fileName);
  return fs.existsSync(p) ? p : null;
}

export function mimeForSceneFile(fileName: string): string {
  if (fileName.endsWith(".jpg") || fileName.endsWith(".jpeg")) return "image/jpeg";
  if (fileName.endsWith(".png")) return "image/png";
  if (fileName.endsWith(".webp")) return "image/webp";
  if (fileName.endsWith(".svg")) return "image/svg+xml";
  return "application/octet-stream";
}

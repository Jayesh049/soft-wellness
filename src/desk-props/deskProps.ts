/**
 * Clinic-desk props — catalog in the database + one scene per calendar day.
 * Uses raw SQL so it works before `prisma generate` can replace a locked engine.
 * Optional OpenAI image gen when DESK_PROPS_GENERATE=1 and OPENAI_API_KEY is set.
 */
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma.js";
import { dayKeyLocal, seededShuffle } from "../care/careTipsDaily.js";
import { fetchWithTimeout } from "../lib/fetchWithTimeout.js";
import {
  DESK_PROP_SEEDS,
  FALLBACK_DESK_SCENE,
  type DeskPropKind,
} from "./catalog.js";

export type DeskSceneSlot = {
  id: string | null;
  src: string;
  name: string;
  kind: DeskPropKind;
};

export type DailyDeskScenePayload = {
  dayKey: string;
  pen: DeskSceneSlot;
  plant: DeskSceneSlot;
  leaf: DeskSceneSlot;
  nameplateLeaf: DeskSceneSlot;
  leafOrder: string[];
  generated: boolean;
  source: "catalog" | "generated" | "fallback";
  createdAt: string;
};

type PlanRow = {
  id: string;
  kind: string;
  slug: string;
  name: string;
  prompt: string;
  styleNotes: string | null;
};

type AssetRow = {
  id: string;
  planId: string;
  kind: string;
  src: string;
  filePath: string | null;
  dayKey: string | null;
  source: string;
  name: string | null;
};

type SceneRow = {
  id: string;
  dayKey: string;
  penAssetId: string;
  plantAssetId: string;
  leafAssetId: string;
  nameplateLeafId: string;
  penSrc: string;
  plantSrc: string;
  leafSrc: string;
  nameplateLeafSrc: string;
  leafOrder: string[];
  generated: boolean;
  createdAt: Date;
  penName: string | null;
  plantName: string | null;
  leafName: string | null;
  nameplateName: string | null;
};

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DAY_FILE_RE = /^(pen|plant|leaf)\.png$/;
const genLocks = new Map<string, Promise<DailyDeskScenePayload>>();
let seedPromise: Promise<void> | null = null;

function newId() {
  return `cm${Date.now().toString(36)}${randomBytes(8).toString("hex")}`;
}

function rootDir() {
  return process.cwd();
}

export function deskPropsRoot() {
  return path.join(rootDir(), "data", "desk-props");
}

function dayDir(dayKey: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dayKey)) throw new Error(`Invalid day key: ${dayKey}`);
  return path.join(deskPropsRoot(), dayKey);
}

function apiFileUrl(dayKey: string, name: string) {
  return `/api/platform/desk-props/file/${dayKey}/${name}`;
}

function allowGenerate() {
  return process.env.DESK_PROPS_GENERATE === "1" && !!process.env.OPENAI_API_KEY?.trim();
}

function pgTextArray(values: string[]) {
  return Prisma.sql`ARRAY[${Prisma.join(values)}]::text[]`;
}

async function seedCatalog(): Promise<void> {
  for (const seed of DESK_PROP_SEEDS) {
    const existing = await prisma.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM "DeskPropPlan" WHERE slug = ${seed.slug} LIMIT 1
    `;
    let planId = existing[0]?.id;
    if (!planId) {
      planId = newId();
      await prisma.$executeRaw`
        INSERT INTO "DeskPropPlan"
          (id, kind, slug, name, prompt, "styleNotes", active, "createdAt", "updatedAt")
        VALUES
          (${planId}, ${seed.kind}, ${seed.slug}, ${seed.name}, ${seed.prompt}, ${seed.styleNotes}, true, NOW(), NOW())
      `;
    } else {
      await prisma.$executeRaw`
        UPDATE "DeskPropPlan"
        SET kind = ${seed.kind}, name = ${seed.name}, prompt = ${seed.prompt},
            "styleNotes" = ${seed.styleNotes}, active = true, "updatedAt" = NOW()
        WHERE id = ${planId}
      `;
    }
    const asset = await prisma.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM "DeskPropAsset"
      WHERE "planId" = ${planId} AND source = 'seed' AND src = ${seed.src}
      LIMIT 1
    `;
    if (!asset[0]) {
      await prisma.$executeRaw`
        INSERT INTO "DeskPropAsset"
          (id, "planId", kind, src, "filePath", "dayKey", source, "createdAt", "updatedAt")
        VALUES
          (${newId()}, ${planId}, ${seed.kind}, ${seed.src}, NULL, NULL, 'seed', NOW(), NOW())
      `;
    }
  }
}

export async function ensureDeskPropCatalog(): Promise<void> {
  if (!seedPromise) {
    seedPromise = seedCatalog().catch((err) => {
      seedPromise = null;
      throw err;
    });
  }
  await seedPromise;
}

async function assetsByKind(kind: DeskPropKind): Promise<AssetRow[]> {
  return prisma.$queryRaw<AssetRow[]>`
    SELECT a.id, a."planId", a.kind, a.src, a."filePath", a."dayKey", a.source, p.name
    FROM "DeskPropAsset" a
    JOIN "DeskPropPlan" p ON p.id = a."planId"
    WHERE a.kind = ${kind} AND a.source = 'seed' AND p.active = true
    ORDER BY a."createdAt" ASC
  `;
}

function pick<T>(list: T[], seed: string, offset = 0): T | undefined {
  if (!list.length) return undefined;
  const shuffled = seededShuffle(list, seed);
  return shuffled[offset % shuffled.length];
}

function payloadFromScene(scene: SceneRow, source: DailyDeskScenePayload["source"]): DailyDeskScenePayload {
  return {
    dayKey: scene.dayKey,
    pen: { id: scene.penAssetId, src: scene.penSrc, name: scene.penName || "Pen", kind: "pen" },
    plant: { id: scene.plantAssetId, src: scene.plantSrc, name: scene.plantName || "Plant", kind: "plant" },
    leaf: { id: scene.leafAssetId, src: scene.leafSrc, name: scene.leafName || "Leaf", kind: "leaf" },
    nameplateLeaf: {
      id: scene.nameplateLeafId,
      src: scene.nameplateLeafSrc,
      name: scene.nameplateName || "Leaf",
      kind: "leaf",
    },
    leafOrder: scene.leafOrder || [],
    generated: scene.generated,
    source,
    createdAt: new Date(scene.createdAt).toISOString(),
  };
}

function fallbackPayload(dayKey: string): DailyDeskScenePayload {
  return {
    dayKey,
    pen: { id: null, src: FALLBACK_DESK_SCENE.penSrc, name: "Ink-line fountain pen", kind: "pen" },
    plant: { id: null, src: FALLBACK_DESK_SCENE.plantSrc, name: "Desk plant photo", kind: "plant" },
    leaf: { id: null, src: FALLBACK_DESK_SCENE.leafSrc, name: "Ink sprig", kind: "leaf" },
    nameplateLeaf: {
      id: null,
      src: FALLBACK_DESK_SCENE.nameplateLeafSrc,
      name: "Ink sprig",
      kind: "leaf",
    },
    leafOrder: FALLBACK_DESK_SCENE.leafOrder,
    generated: false,
    source: "fallback",
    createdAt: new Date().toISOString(),
  };
}

async function loadScene(dayKey: string): Promise<SceneRow | null> {
  const rows = await prisma.$queryRaw<SceneRow[]>`
    SELECT
      s.id, s."dayKey", s."penAssetId", s."plantAssetId", s."leafAssetId", s."nameplateLeafId",
      s."penSrc", s."plantSrc", s."leafSrc", s."nameplateLeafSrc", s."leafOrder", s.generated, s."createdAt",
      pen_p.name AS "penName",
      plant_p.name AS "plantName",
      leaf_p.name AS "leafName",
      name_p.name AS "nameplateName"
    FROM "DailyDeskScene" s
    JOIN "DeskPropAsset" pen_a ON pen_a.id = s."penAssetId"
    JOIN "DeskPropPlan" pen_p ON pen_p.id = pen_a."planId"
    JOIN "DeskPropAsset" plant_a ON plant_a.id = s."plantAssetId"
    JOIN "DeskPropPlan" plant_p ON plant_p.id = plant_a."planId"
    JOIN "DeskPropAsset" leaf_a ON leaf_a.id = s."leafAssetId"
    JOIN "DeskPropPlan" leaf_p ON leaf_p.id = leaf_a."planId"
    JOIN "DeskPropAsset" name_a ON name_a.id = s."nameplateLeafId"
    JOIN "DeskPropPlan" name_p ON name_p.id = name_a."planId"
    WHERE s."dayKey" = ${dayKey}
    LIMIT 1
  `;
  return rows[0] || null;
}

async function generateOneProp(kind: DeskPropKind, prompt: string, outFile: string, apiKey: string) {
  const model = process.env.DESK_PROPS_IMAGE_MODEL?.trim() || "dall-e-3";
  const res = await fetchWithTimeout("https://api.openai.com/v1/images/generations", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      prompt,
      n: 1,
      size: "1024x1024",
      response_format: "b64_json",
    }),
  }, 90_000);
  if (!res.ok) {
    const errText = await res.text().catch(() => res.statusText);
    throw new Error(`OpenAI image gen failed (${kind}): ${res.status} ${errText.slice(0, 200)}`);
  }
  const data = (await res.json()) as { data?: Array<{ b64_json?: string }> };
  const b64 = data.data?.[0]?.b64_json;
  if (!b64) throw new Error(`OpenAI image gen returned no image for ${kind}`);
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  fs.writeFileSync(outFile, Buffer.from(b64, "base64"));
}

async function generateDailyAssets(dayKey: string): Promise<boolean> {
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) return false;
  const kinds: DeskPropKind[] = ["pen", "plant", "leaf"];
  let created = false;
  for (const kind of kinds) {
    const out = path.join(dayDir(dayKey), `${kind}.png`);
    const already = await prisma.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM "DeskPropAsset"
      WHERE kind = ${kind} AND "dayKey" = ${dayKey} AND source = 'generated'
      LIMIT 1
    `;
    if (already[0] && fs.existsSync(out)) continue;
    const plan = await prisma.$queryRaw<PlanRow[]>`
      SELECT id, kind, slug, name, prompt, "styleNotes"
      FROM "DeskPropPlan"
      WHERE kind = ${kind} AND active = true
      ORDER BY "createdAt" ASC
      LIMIT 1
    `;
    if (!plan[0]) continue;
    if (!fs.existsSync(out)) {
      await generateOneProp(kind, plan[0].prompt, out, apiKey);
    }
    if (!already[0]) {
      await prisma.$executeRaw`
        INSERT INTO "DeskPropAsset"
          (id, "planId", kind, src, "filePath", "dayKey", source, "createdAt", "updatedAt")
        VALUES
          (${newId()}, ${plan[0].id}, ${kind}, ${apiFileUrl(dayKey, `${kind}.png`)}, ${out}, ${dayKey}, 'generated', NOW(), NOW())
      `;
    }
    created = true;
  }
  return created;
}

async function createTodayScene(dayKey: string): Promise<DailyDeskScenePayload> {
  await ensureDeskPropCatalog();
  let generated = false;
  if (allowGenerate()) {
    try {
      generated = await generateDailyAssets(dayKey);
    } catch (e) {
      console.warn("[desk-props] generation failed, using catalog:", (e as Error).message);
      generated = false;
    }
  }

  const [pens, plants, leaves] = await Promise.all([
    assetsByKind("pen"),
    assetsByKind("plant"),
    assetsByKind("leaf"),
  ]);
  const generatedAssets = generated
    ? await prisma.$queryRaw<AssetRow[]>`
        SELECT a.id, a."planId", a.kind, a.src, a."filePath", a."dayKey", a.source, p.name
        FROM "DeskPropAsset" a
        JOIN "DeskPropPlan" p ON p.id = a."planId"
        WHERE a."dayKey" = ${dayKey} AND a.source = 'generated'
      `
    : [];

  const pen = generatedAssets.find((a) => a.kind === "pen") || pick(pens, `desk-pen:${dayKey}`);
  const plant = generatedAssets.find((a) => a.kind === "plant") || pick(plants, `desk-plant:${dayKey}`);
  const leafShuffled = seededShuffle(leaves, `desk-leaves:${dayKey}`);
  const leaf =
    generatedAssets.find((a) => a.kind === "leaf") || leafShuffled[0] || pick(leaves, `desk-leaf:${dayKey}`);
  const nameplate = leafShuffled[1] || leafShuffled[0] || leaf;
  const leafOrder = leafShuffled.slice(0, 6).map((a) => a.src);
  if (leafOrder.length < 3) leafOrder.push(...FALLBACK_DESK_SCENE.leafOrder);

  if (!pen || !plant || !leaf || !nameplate) {
    return fallbackPayload(dayKey);
  }

  try {
    await prisma.$executeRaw`
      INSERT INTO "DailyDeskScene" (
        id, "dayKey", "penAssetId", "plantAssetId", "leafAssetId", "nameplateLeafId",
        "penSrc", "plantSrc", "leafSrc", "nameplateLeafSrc", "leafOrder", generated, "createdAt", "updatedAt"
      ) VALUES (
        ${newId()}, ${dayKey}, ${pen.id}, ${plant.id}, ${leaf.id}, ${nameplate.id},
        ${pen.src}, ${plant.src}, ${leaf.src}, ${nameplate.src},
        ${pgTextArray(leafOrder)}, ${generated}, NOW(), NOW()
      )
    `;
  } catch {
    /* unique race — load existing */
  }
  const saved = await loadScene(dayKey);
  if (saved) return payloadFromScene(saved, saved.generated ? "generated" : "catalog");
  return fallbackPayload(dayKey);
}

export async function ensureDailyDeskScene(dayKey = dayKeyLocal()): Promise<DailyDeskScenePayload> {
  try {
    await ensureDeskPropCatalog();
    const existing = await loadScene(dayKey);
    if (existing) {
      return payloadFromScene(existing, existing.generated ? "generated" : "catalog");
    }
    const locked = genLocks.get(dayKey);
    if (locked) return locked;
    const job = createTodayScene(dayKey).finally(() => genLocks.delete(dayKey));
    genLocks.set(dayKey, job);
    return job;
  } catch (e) {
    console.warn("[desk-props] scene fallback:", (e as Error).message);
    return fallbackPayload(dayKey);
  }
}

export async function listDeskPropPlans() {
  await ensureDeskPropCatalog();
  const plans = await prisma.$queryRaw<Array<PlanRow & { createdAt: Date }>>`
    SELECT id, kind, slug, name, prompt, "styleNotes"
    FROM "DeskPropPlan"
    WHERE active = true
    ORDER BY kind ASC, name ASC
  `;
  const assets = await prisma.$queryRaw<AssetRow[]>`
    SELECT a.id, a."planId", a.kind, a.src, a."filePath", a."dayKey", a.source, p.name
    FROM "DeskPropAsset" a
    JOIN "DeskPropPlan" p ON p.id = a."planId"
    WHERE p.active = true
    ORDER BY a."createdAt" ASC
  `;
  return plans.map((p) => {
    const rows = assets.filter((a) => a.planId === p.id);
    return {
      id: p.id,
      kind: p.kind,
      slug: p.slug,
      name: p.name,
      prompt: p.prompt,
      styleNotes: p.styleNotes,
      assetCount: rows.length,
      assets: rows.map((a) => ({
        id: a.id,
        src: a.src,
        source: a.source,
        dayKey: a.dayKey,
      })),
    };
  });
}

export function resolveDeskPropFile(dayKey: string, fileName: string): string | null {
  if (!DATE_RE.test(dayKey) || !DAY_FILE_RE.test(fileName)) return null;
  const p = path.join(dayDir(dayKey), fileName);
  return fs.existsSync(p) ? p : null;
}

export function mimeForDeskPropFile(fileName: string): string {
  if (fileName.endsWith(".png")) return "image/png";
  if (fileName.endsWith(".jpg") || fileName.endsWith(".jpeg")) return "image/jpeg";
  if (fileName.endsWith(".webp")) return "image/webp";
  if (fileName.endsWith(".svg")) return "image/svg+xml";
  return "application/octet-stream";
}

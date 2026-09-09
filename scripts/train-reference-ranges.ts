/**
 * Train the reference-range KB into Postgres + write a provenance manifest.
 *
 *   npm run db:train-ranges
 *
 * - Upserts every entry from src/report/referenceRanges.ts into LabReferenceRange.
 * - FAILS if any range (or variant) lacks a source — provenance is mandatory.
 * - Writes data/reference-ranges/manifest.json (element → range → source) so the
 *   user can cross-check every "correct measurement" and where it came from.
 * - Reports coverage vs the organPanels element list.
 */
import "./load-env-override.mjs";
import { writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { REFERENCE_RANGES, normalText } from "../src/report/referenceRanges.js";
import { prisma } from "../src/lib/prisma.js";

async function withRetry<T>(fn: () => Promise<T>): Promise<T> {
  const delays = [2000, 5000, 10_000, 20_000, 40_000];
  let last: unknown;
  for (const d of delays) {
    try {
      return await fn();
    } catch (e) {
      last = e;
      await new Promise((r) => setTimeout(r, d));
    }
  }
  throw last;
}

async function main() {
  // 1. Enforce provenance before touching the DB.
  const missing: string[] = [];
  const keys = new Set<string>();
  for (const r of REFERENCE_RANGES) {
    if (keys.has(r.key)) throw new Error(`Duplicate element key: ${r.key}`);
    keys.add(r.key);
    if (!r.source?.org) missing.push(r.key);
    for (const v of r.variants ?? []) if (!v.source?.org) missing.push(`${r.key} (variant)`);
  }
  if (missing.length) {
    process.stderr.write(`[train-ranges] ABORT — ${missing.length} range(s) without a source:\n  ${missing.join("\n  ")}\n`);
    process.exit(1);
  }

  // 2. Write the provenance manifest (works even if the DB is down).
  const manifest = REFERENCE_RANGES.map((r) => ({
    key: r.key,
    name: r.name,
    unit: r.unit,
    panel: r.panel,
    normal: normalText(r.bands, r.unit),
    bands: r.bands.map((b) => b.label),
    source: r.source,
    variants: (r.variants ?? []).map((v) => ({ sex: v.sex, source: v.source }))
  }));
  const outDir = join(process.cwd(), "data", "reference-ranges");
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, "manifest.json"), JSON.stringify(manifest, null, 2), "utf-8");
  process.stdout.write(`[train-ranges] manifest → data/reference-ranges/manifest.json (${manifest.length} elements)\n`);

  // 3. Upsert into the DB — but the manifest above is the user-facing artifact,
  // so a DB outage (Neon suspend / quota) must not fail the run.
  try {
    await withRetry(() => prisma.$queryRaw`SELECT 1`);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    const reason = /data transfer quota/i.test(msg)
      ? "Neon data-transfer quota exceeded (upgrade plan or wait for reset)"
      : /Can't reach database|ECONNREFUSED|P1001/i.test(msg)
        ? "DB unreachable (start `prisma dev` for local, or check Neon)"
        : "DB unavailable";
    process.stdout.write(
      `[train-ranges] ${reason} — manifest written; re-run \`npm run db:train-ranges\` when the DB is back to persist.\n`
    );
    return;
  }

  let done = 0;
  for (const r of REFERENCE_RANGES) {
    await withRetry(() =>
      prisma.labReferenceRange.upsert({
        where: { elementKey: r.key },
        create: {
          elementKey: r.key, name: r.name, unit: r.unit, panel: r.panel,
          bands: r.bands as object, variants: (r.variants ?? null) as object,
          sourceOrg: r.source.org, sourceGuideline: r.source.guideline ?? null,
          sourceYear: r.source.year ?? null, sourceUrl: r.source.url ?? null, note: r.note ?? null
        },
        update: {
          name: r.name, unit: r.unit, panel: r.panel,
          bands: r.bands as object, variants: (r.variants ?? null) as object,
          sourceOrg: r.source.org, sourceGuideline: r.source.guideline ?? null,
          sourceYear: r.source.year ?? null, sourceUrl: r.source.url ?? null, note: r.note ?? null
        }
      })
    );
    done++;
    if (done % 25 === 0) process.stdout.write(`[train-ranges] ${done}/${REFERENCE_RANGES.length}\n`);
  }

  const byPanel: Record<string, number> = {};
  for (const r of REFERENCE_RANGES) byPanel[r.panel] = (byPanel[r.panel] ?? 0) + 1;
  process.stdout.write(`[train-ranges] complete — ${done} elements trained, every range sourced.\n`);
  process.stdout.write(`[train-ranges] panels: ${Object.entries(byPanel).map(([p, n]) => `${p}=${n}`).join(", ")}\n`);
}

main()
  .catch((e) => {
    process.stderr.write(`[train-ranges] error: ${e?.message ?? String(e)}\n`);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect().catch(() => {});
  });

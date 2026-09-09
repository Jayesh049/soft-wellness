/**
 * Emit the analyzer's normal intervals as plain JSON.
 *
 * The gold-corpus generator used to carry its own copy of every reference band.
 * The two drifted, so medically correct analyzer output scored as wrong (an HDL
 * of 62 mg/dL was labelled High because the generator capped HDL at 60). The
 * generator now imports this file, which makes drift impossible by construction.
 *
 * Run: npm run report:export-bands
 */
import { writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { REFERENCE_RANGES, type RefBand, type ReferenceRange } from "../src/report/referenceRanges.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(root, "data", "reference-ranges", "kb-bands.json");

/** `null` means the band is open on that side (HDL has no upper limit). */
type Interval = { low: number | null; high: number | null };

function normalInterval(bands: RefBand[]): Interval | null {
  const normal = bands.find((b) => b.status === "normal");
  if (!normal) return null;
  return { low: normal.min ?? null, high: normal.max ?? null };
}

function entryFor(r: ReferenceRange) {
  const base = normalInterval(r.bands);
  if (!base) return null;

  const bySex: Record<string, Interval> = {};
  for (const v of r.variants ?? []) {
    // Phase-specific and age-specific variants are alternates, not the default
    // interval, so only the plain per-sex band is exported.
    if (!v.sex || v.phase || v.ageMin !== undefined || v.ageMax !== undefined) continue;
    if (bySex[v.sex]) continue;
    const iv = normalInterval(v.bands);
    if (iv) bySex[v.sex] = iv;
  }

  return {
    key: r.key,
    name: r.name,
    unit: r.unit,
    panel: r.panel,
    normal: base,
    normalBySex: Object.keys(bySex).length ? bySex : undefined,
    source: r.source
  };
}

const entries = REFERENCE_RANGES.map(entryFor).filter((e): e is NonNullable<typeof e> => e !== null);
const byKey = Object.fromEntries(entries.map((e) => [e.key, e]));

mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(
  OUT,
  JSON.stringify(
    {
      generatedBy: "scripts/export-reference-bands.ts",
      generatedAt: new Date().toISOString(),
      note: "Normal intervals extracted from src/report/referenceRanges.ts. null = open bound.",
      count: entries.length,
      ranges: byKey
    },
    null,
    2
  ),
  "utf8"
);

console.log(`Exported ${entries.length} normal intervals -> ${OUT}`);

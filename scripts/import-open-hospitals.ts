/**
 * Import NHP / data.gov.in / OSM hospital rows from data/hospitals/open/
 * Expected JSON array or CSV with columns: name, city, state, lat, lng, ownership?
 * Run: npm run db:import-hospitals
 */
import "./load-env-override.mjs";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { HospitalOwnership, HospitalSource } from "@prisma/client";
import { prisma } from "../src/lib/prisma.js";
import { contactsFor } from "./hospital-contacts.js";

const DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../data/hospitals/open");
const BATCH = 40;

type Row = {
  name?: string;
  city?: string;
  state?: string;
  lat?: number | string;
  lng?: number | string;
  lon?: number | string;
  ownership?: string;
  district?: string;
};

function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let inQ = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (inQ) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') {
        inQ = false;
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQ = true;
    } else if (ch === ",") {
      out.push(cur);
      cur = "";
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out;
}

function parseCsv(text: string): Row[] {
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) return [];
  const head = parseCsvLine(lines[0]!).map((h) => h.trim().toLowerCase().replace(/^"|"$/g, ""));
  return lines.slice(1).map((line) => {
    const cols = parseCsvLine(line).map((c) => c.trim().replace(/^"|"$/g, ""));
    const row: Record<string, string> = {};
    head.forEach((h, i) => {
      row[h] = cols[i] || "";
    });
    return {
      name: row.name || row.hospital || row.facility,
      city: row.city || row.district,
      state: row.state,
      lat: row.lat || row.latitude,
      lng: row.lng || row.lon || row.longitude,
      ownership: row.ownership || row.type,
      district: row.district,
    };
  });
}

function num(v: unknown) {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}

async function upsertBatch(
  batch: Array<{
    name: string;
    city: string;
    state: string;
    lat: number;
    lng: number;
    gov: boolean;
  }>
) {
  await Promise.all(
    batch.map(async (r) => {
      const existing = await prisma.careHospital.findUnique({
        where: { name_city_state: { name: r.name, city: r.city, state: r.state } },
        select: { source: true },
      });
      if (existing?.source === HospitalSource.CURATED) return;
      const contacts = contactsFor(r.name, r.city);
      await prisma.careHospital.upsert({
        where: { name_city_state: { name: r.name, city: r.city, state: r.state } },
        create: {
          name: r.name,
          city: r.city,
          state: r.state,
          lat: r.lat,
          lng: r.lng,
          ownership: r.gov ? HospitalOwnership.GOVT : HospitalOwnership.PRIVATE,
          specialties: ["General hospital"],
          organs: ["liver", "diabetes", "heart", "kidney", "thyroid", "lungs", "brain", "bone", "pancreas", "reproductive"],
          reception: contacts.reception,
          phone: contacts.phone,
          email: contacts.email,
          source: HospitalSource.OPEN_DATA,
        },
        update: { lat: r.lat, lng: r.lng, source: HospitalSource.OPEN_DATA },
      });
    })
  );
}

async function main() {
  if (!fs.existsSync(DIR)) {
    fs.mkdirSync(DIR, { recursive: true });
    fs.writeFileSync(
      path.join(DIR, "README.txt"),
      "Drop NHP / data.gov.in hospital CSV or JSON here (name, city, state, lat, lng).\nOr run: npm run hospitals:download\nThen: npm run db:import-hospitals\n"
    );
    process.stdout.write(`[import-hospitals] Created ${DIR} — add a CSV/JSON and re-run.\n`);
    return;
  }
  const files = fs.readdirSync(DIR).filter((f) => /\.(json|csv)$/i.test(f));
  if (!files.length) {
    process.stdout.write("[import-hospitals] No .json/.csv in data/hospitals/open — nothing to import.\n");
    return;
  }
  let n = 0;
  let skipped = 0;
  for (const file of files) {
    const raw = fs.readFileSync(path.join(DIR, file), "utf8");
    const rows: Row[] = file.endsWith(".csv") ? parseCsv(raw) : (JSON.parse(raw) as Row[]);
    let batch: Array<{
      name: string;
      city: string;
      state: string;
      lat: number;
      lng: number;
      gov: boolean;
    }> = [];
    for (const r of rows) {
      const name = (r.name || "").trim();
      const state = (r.state || "").trim();
      const city = (r.city || r.district || "").trim();
      const lat = num(r.lat);
      const lng = num(r.lng ?? r.lon);
      if (!name || !state || !city || lat == null || lng == null) {
        skipped++;
        continue;
      }
      const gov = /gov|government|public|phc|chc|district|aiims|medical college/i.test(
        String(r.ownership || name)
      );
      batch.push({ name, city, state, lat, lng, gov });
      if (batch.length >= BATCH) {
        await upsertBatch(batch);
        n += batch.length;
        process.stdout.write(`[import-hospitals] ${file}: ${n} upserts…\n`);
        batch = [];
      }
    }
    if (batch.length) {
      await upsertBatch(batch);
      n += batch.length;
    }
    process.stdout.write(`[import-hospitals] ${file}: done (${n} upserts, ${skipped} skipped)\n`);
  }
  process.stdout.write(`[import-hospitals] ✓ ${n} hospitals from open data\n`);
}

main()
  .catch((e) => {
    process.stderr.write(`[import-hospitals] ERROR: ${e?.message ?? String(e)}\n`);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect().catch(() => {});
  });

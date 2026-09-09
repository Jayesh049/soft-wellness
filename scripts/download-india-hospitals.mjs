/**
 * Download India hospital points from OpenStreetMap Overpass (amenity/healthcare=hospital),
 * chunked by bboxes. Writes CSV to data/hospitals/open/osm-india-hospitals.csv
 *
 * Usage: node scripts/download-india-hospitals.mjs
 * Then:  npm run db:import-hospitals
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT_DIR = path.join(ROOT, "data", "hospitals", "open");
const OUT_CSV = path.join(OUT_DIR, "osm-india-hospitals.csv");
const OVERPASS_URLS = (
  process.env.OVERPASS_URL ||
  [
    "https://overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
  ].join(",")
).split(",");

/** Approximate bboxes [south, west, north, east] covering India + UTs. */
const TILES = [
  ["NW", 28.0, 72.0, 35.5, 78.5],
  ["N", 28.0, 78.5, 35.5, 85.0],
  ["NE", 24.0, 88.0, 29.5, 97.5],
  ["W", 20.0, 68.0, 28.0, 76.0],
  ["C", 20.0, 76.0, 28.0, 84.0],
  ["E", 20.0, 84.0, 28.0, 90.0],
  ["SW", 8.0, 72.0, 20.0, 78.0],
  ["S", 8.0, 78.0, 20.0, 84.0],
  ["SE", 8.0, 84.0, 20.0, 90.0],
  ["Isles", 6.5, 92.0, 14.0, 94.5],
];

function csvEscape(s) {
  const t = String(s ?? "").replace(/"/g, '""');
  return /[",\n]/.test(t) ? `"${t}"` : t;
}

function inferState(lat, lng) {
  if (lat >= 28.4 && lat <= 28.9 && lng >= 76.8 && lng <= 77.4) return "Delhi";
  if (lat >= 18.8 && lat <= 19.3 && lng >= 72.7 && lng <= 73.1) return "Maharashtra";
  if (lat >= 12.8 && lat <= 13.2 && lng >= 77.4 && lng <= 77.8) return "Karnataka";
  if (lat >= 22.4 && lat <= 22.8 && lng >= 88.2 && lng <= 88.5) return "West Bengal";
  if (lat >= 17.2 && lat <= 17.6 && lng >= 78.2 && lng <= 78.7) return "Telangana";
  if (lat >= 12.8 && lat <= 13.3 && lng >= 80.1 && lng <= 80.4) return "Tamil Nadu";
  if (lat >= 23.0 && lat <= 23.3 && lng >= 72.4 && lng <= 72.8) return "Gujarat";
  if (lat >= 26.7 && lat <= 27.0 && lng >= 75.6 && lng <= 76.0) return "Rajasthan";
  if (lat >= 30.6 && lat <= 30.9 && lng >= 76.6 && lng <= 76.9) return "Chandigarh";
  if (lat >= 15.4 && lat <= 15.6 && lng >= 73.7 && lng <= 74.0) return "Goa";
  if (lng < 74) return "Gujarat";
  if (lng > 92) return "Assam";
  if (lat > 30) return "Himachal Pradesh";
  if (lat < 12) return "Kerala";
  if (lng > 85 && lat > 22) return "West Bengal";
  if (lng > 78 && lat < 16) return "Tamil Nadu";
  return "India";
}

function cityFromTags(tags, lat, lng) {
  return (
    tags["addr:city"] ||
    tags["addr:district"] ||
    tags["addr:suburb"] ||
    tags["addr:place"] ||
    tags["is_in:city"] ||
    inferState(lat, lng)
  );
}

async function fetchTile(label, south, west, north, east) {
  const q = `
[out:json][timeout:45];
(
  node["amenity"="hospital"](${south},${west},${north},${east});
  way["amenity"="hospital"](${south},${west},${north},${east});
  node["healthcare"="hospital"](${south},${west},${north},${east});
  way["healthcare"="hospital"](${south},${west},${north},${east});
);
out center tags;
`.trim();
  const encoded = `data=${encodeURIComponent(q)}`;
  let lastErr = new Error("no overpass hosts");
  for (const host of OVERPASS_URLS) {
    const url = host.trim();
    const headers = {
      "User-Agent": "MCPServer-hospital-import/1.0 (care-team atlas; OSM fair-use)",
    };
    const attempts = [
      { method: "POST", href: url, body: encoded, extra: { "Content-Type": "application/x-www-form-urlencoded" } },
      { method: "GET", href: `${url}?${encoded}`, body: undefined, extra: {} },
    ];
    for (const attempt of attempts) {
      try {
        const res = await fetch(attempt.href, {
          method: attempt.method,
          headers: { ...headers, ...attempt.extra },
          body: attempt.body,
          signal: AbortSignal.timeout(25_000),
        });
        if (!res.ok) {
          lastErr = new Error(`Overpass ${label} HTTP ${res.status} (${url} ${attempt.method})`);
          continue;
        }
        const data = await res.json();
        return Array.isArray(data.elements) ? data.elements : [];
      } catch (err) {
        lastErr = err;
      }
    }
  }
  throw lastErr;
}

function writeCsv(byKey) {
  const rows = [...byKey.values()];
  const header = "name,city,state,lat,lng,ownership\n";
  const body = rows
    .map(
      (r) =>
        `${csvEscape(r.name)},${csvEscape(r.city)},${csvEscape(r.state)},${r.lat},${r.lng},${r.ownership}`
    )
    .join("\n");
  fs.writeFileSync(OUT_CSV, header + body + (body ? "\n" : ""), "utf8");
  return rows.length;
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function loadMajorsFallback(byKey) {
  const majorPath = path.join(ROOT, "data", "hospitals", "india-major.json");
  if (!fs.existsSync(majorPath)) return;
  const majors = JSON.parse(fs.readFileSync(majorPath, "utf8"));
  const list = Array.isArray(majors) ? majors : [];
  for (const h of list) {
    if (!h?.name || !h?.city || !h?.state) continue;
    const key = `${String(h.name).toLowerCase()}|${String(h.city).toLowerCase()}|${String(h.state).toLowerCase()}`;
    if (!byKey.has(key)) {
      byKey.set(key, {
        name: h.name,
        city: h.city,
        state: h.state,
        lat: h.lat,
        lng: h.lng,
        ownership: h.ownership || "PRIVATE",
      });
    }
  }
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const byKey = new Map();
  loadMajorsFallback(byKey);
  const baseline = writeCsv(byKey);
  process.stdout.write(`[hospitals:download] seeded ${baseline} curated majors → ${OUT_CSV}\n`);
  let tileFails = 0;
  for (const [label, s, w, n, e] of TILES) {
    process.stdout.write(`[hospitals:download] tile ${label}…\n`);
    let elements = [];
    try {
      elements = await fetchTile(label, s, w, n, e);
      tileFails = 0;
    } catch (err) {
      tileFails += 1;
      process.stderr.write(`[hospitals:download] ${label}: ${err.message}\n`);
      if (tileFails >= 3) {
        process.stderr.write("[hospitals:download] Overpass unavailable — keeping majors + any OSM so far\n");
        break;
      }
      await sleep(800);
    }
    for (const el of elements) {
      const tags = el.tags || {};
      const name = (tags.name || tags["name:en"] || "").trim();
      const lat = el.lat ?? el.center?.lat;
      const lng = el.lon ?? el.center?.lon;
      if (!name || lat == null || lng == null) continue;
      const state = tags["addr:state"] || inferState(lat, lng);
      const city = cityFromTags(tags, lat, lng);
      const ownership = /gov|government|public|phc|chc|district|aiims|medical college/i.test(
        `${name} ${tags.operator || ""} ${tags.ownership || ""}`
      )
        ? "GOVT"
        : "PRIVATE";
      const key = `${name.toLowerCase()}|${city.toLowerCase()}|${state.toLowerCase()}`;
      if (!byKey.has(key)) {
        byKey.set(key, { name, city, state, lat, lng, ownership });
      }
    }
    process.stdout.write(`[hospitals:download] ${label}: ${elements.length} raw, ${byKey.size} unique so far\n`);
    await sleep(800);
  }

  const n = writeCsv(byKey);
  process.stdout.write(`[hospitals:download] ✓ wrote ${n} rows → ${OUT_CSV}\n`);
}

main().catch((e) => {
  process.stderr.write(`[hospitals:download] ERROR: ${e?.message ?? e}\n`);
  process.exitCode = 1;
});

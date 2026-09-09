/**
 * Yoga practice image downloader — Wikimedia Commons.
 *
 * For every practice in src/lifestyle/practiceRegistry.ts this searches
 * Commons, picks the best **freely-licensed** photo, downloads it to
 * frontend/public/yoga/<id>.jpg and records the licence + author + source page
 * in frontend/public/yoga/manifest.json so the UI can show attribution.
 *
 * Why Commons and not an AI generator: these need to show a *correct* posture.
 * Commons has real photographs of named asanas, each with a verifiable licence
 * and a permanent description page we can link to. A wrong-looking generated
 * pose would be worse than useless for someone trying to copy it.
 *
 * Licence policy — we only keep public-domain and CC licences that permit
 * reuse. Anything else is skipped and the UI falls back to the local SVG
 * figure (frontend/lib/pose-figure.tsx), so a missing photo never breaks a card.
 *
 * Run:
 *   npm run assets:yoga-images
 * Options:
 *   --force        re-download images that already exist
 *   --id <id>      one practice only
 *   --list         show what would be fetched, download nothing
 */
import { writeFileSync, existsSync, mkdirSync, statSync, readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { PRACTICES } from "../src/lifestyle/practiceRegistry.js";

const OUT_DIR = join(process.cwd(), "frontend", "public", "yoga");
const MANIFEST = join(OUT_DIR, "manifest.json");
const UA = "AgentsAssemble/1.0 (health education app; contact via repo)";
// Commons throttles a fast burst: a 900ms gap made every request past ~#17 come
// back empty, which looked like "no free photo" but was really rate limiting.
// Pace it properly and retry with backoff instead of silently falling back.
const DELAY_MS = 2200;
const RETRY_WAITS_MS = [0, 4_000, 12_000];

const args = process.argv.slice(2);
const force = args.includes("--force");
const listOnly = args.includes("--list");
const onlyId = args[args.indexOf("--id") + 1];

const GREEN = "\x1b[32m", RED = "\x1b[31m", YELLOW = "\x1b[33m", DIM = "\x1b[2m", RESET = "\x1b[0m";
const log = (m: string) => process.stdout.write(m + "\n");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Licences we accept. Anything not matching is skipped (SVG fallback used). */
const FREE_LICENCE = /^(cc0|cc[- ]by([- ]sa)?([- ][\d.]+)?|public domain|pd[- ])/i;
const BAD_FILE = /(logo|map|diagram|chart|book cover|stamp|coin|poster|screenshot)/i;

type CommonsHit = {
  title: string;
  url: string;
  thumb: string;
  descriptionurl: string;
  licence: string;
  artist: string;
  width: number;
  height: number;
};

type ManifestEntry = {
  practiceId: string;
  file: string;
  licence: string;
  artist: string;
  sourcePage: string;
  commonsTitle: string;
  fetchedAt: string;
};

function curlJson(url: string, timeoutSec = 30): any | null {
  try {
    const out = execFileSync("curl", ["-sL", "--max-time", String(timeoutSec), "-A", UA, url], {
      encoding: "utf-8",
      maxBuffer: 64 * 1024 * 1024
    });
    return JSON.parse(out);
  } catch {
    return null;
  }
}

/**
 * Returns the HTTP status alongside success. Checking only the file size hid a
 * real cause: upload.wikimedia.org answers 429 with a ~2 KB error page, which
 * failed the size check and got reported as a generic "download failed".
 */
function curlDownload(url: string, dest: string, timeoutSec = 60): { ok: boolean; status: number } {
  try {
    const out = execFileSync(
      "curl",
      ["-sL", "--max-time", String(timeoutSec), "-A", UA, "-o", dest, "-w", "%{http_code}", url],
      { encoding: "utf-8", maxBuffer: 8 * 1024 * 1024 }
    );
    const status = Number(String(out).trim()) || 0;
    const ok = status === 200 && existsSync(dest) && statSync(dest).size > 8_000;
    return { ok, status };
  } catch {
    return { ok: false, status: 0 };
  }
}

/** Strip the HTML Commons wraps artist/licence fields in. */
function plain(html: string | undefined): string {
  if (!html) return "";
  return html
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&#\d+;/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
}

function searchCommons(query: string): CommonsHit[] {
  const url =
    "https://commons.wikimedia.org/w/api.php?action=query&format=json" +
    "&generator=search&gsrnamespace=6&gsrlimit=12" +
    `&gsrsearch=${encodeURIComponent(query + " filetype:bitmap")}` +
    "&prop=imageinfo&iiprop=url%7Cextmetadata%7Csize&iiurlwidth=900";
  const data = curlJson(url);
  const pages = data?.query?.pages;
  if (!pages) return [];
  const hits: CommonsHit[] = [];
  // Object.values on a pageid-keyed map comes back in numeric-id order, not
  // relevance order — carry the search `index` so ties break by search rank.
  const ranked = Object.values<any>(pages).sort((a, b) => (a?.index ?? 99) - (b?.index ?? 99));
  for (const page of ranked) {
    const info = page?.imageinfo?.[0];
    if (!info) continue;
    const meta = info.extmetadata ?? {};
    hits.push({
      title: String(page.title ?? ""),
      url: String(info.url ?? ""),
      thumb: String(info.thumburl ?? info.url ?? ""),
      descriptionurl: String(info.descriptionurl ?? ""),
      licence: plain(meta.LicenseShortName?.value) || plain(meta.UsageTerms?.value),
      artist: plain(meta.Artist?.value) || plain(meta.Credit?.value) || "Unknown",
      width: Number(info.width ?? 0),
      height: Number(info.height ?? 0)
    });
  }
  return hits;
}

/** Prefer free licence, a real photo shape, and the query words in the title. */
function pickBest(hits: CommonsHit[], query: string): CommonsHit | null {
  const words = query.toLowerCase().split(/\s+/).filter((w) => w.length > 3);
  const scored = hits
    .filter((h) => FREE_LICENCE.test(h.licence))
    .filter((h) => !BAD_FILE.test(h.title))
    .filter((h) => h.width >= 400 && h.height >= 300)
    .map((h) => {
      const t = h.title.toLowerCase();
      let s = words.filter((w) => t.includes(w)).length * 10;
      // Landscape-ish photos crop better into the card thumbnail.
      const ratio = h.width / Math.max(h.height, 1);
      if (ratio > 0.9 && ratio < 2.2) s += 3;
      if (/\.jpe?g$/i.test(h.title)) s += 2;
      return { h, s };
    })
    .sort((a, b) => b.s - a.s);
  return scored[0]?.h ?? null;
}

async function main() {
  mkdirSync(OUT_DIR, { recursive: true });
  const manifest: Record<string, ManifestEntry> = existsSync(MANIFEST)
    ? JSON.parse(readFileSync(MANIFEST, "utf-8"))
    : {};

  const targets = PRACTICES.filter((p) => !onlyId || p.id === onlyId);
  if (listOnly) {
    for (const p of targets) log(`${p.id.padEnd(24)} → "${p.commonsQuery}"`);
    log(`\n${targets.length} practices`);
    return;
  }

  let ok = 0, skipped = 0, failed = 0;
  for (const [i, p] of targets.entries()) {
    const dest = join(OUT_DIR, `${p.id}.jpg`);
    const prefix = `[${String(i + 1).padStart(2)}/${targets.length}] ${p.id.padEnd(24)}`;
    if (!force && existsSync(dest) && manifest[p.id]) {
      log(`${DIM}${prefix} already have it${RESET}`);
      ok++;
      continue;
    }

    // Retry the search: an empty result is far more often throttling than a
    // genuine absence, and a wrong "no photo" would silently downgrade the card.
    let best: CommonsHit | null = null;
    for (const wait of RETRY_WAITS_MS) {
      if (wait) await sleep(wait);
      best = pickBest(searchCommons(p.commonsQuery), p.commonsQuery);
      if (best) break;
    }
    if (!best) {
      log(`${YELLOW}${prefix} no free-licence photo → SVG fallback${RESET}`);
      skipped++;
      await sleep(DELAY_MS);
      continue;
    }

    // upload.wikimedia.org throttles harder and for longer than the API host,
    // so a 429 gets its own (much longer) backoff rather than the generic one.
    let got = false;
    let lastStatus = 0;
    for (const wait of RETRY_WAITS_MS) {
      if (wait) await sleep(lastStatus === 429 ? wait * 6 : wait);
      const r = curlDownload(best.thumb, dest);
      lastStatus = r.status;
      if (r.ok) {
        got = true;
        break;
      }
    }
    if (got) {
      manifest[p.id] = {
        practiceId: p.id,
        file: `/yoga/${p.id}.jpg`,
        licence: best.licence,
        artist: best.artist,
        sourcePage: best.descriptionurl,
        commonsTitle: best.title,
        fetchedAt: new Date().toISOString()
      };
      log(`${GREEN}${prefix} ✓${RESET} ${DIM}${best.licence} · ${best.artist}${RESET}`);
      ok++;
    } else {
      const why = lastStatus === 429 ? "rate-limited (429)" : `HTTP ${lastStatus || "?"}`;
      log(`${RED}${prefix} download failed — ${why} → SVG fallback${RESET}`);
      failed++;
    }
    await sleep(DELAY_MS);
  }

  writeFileSync(MANIFEST, JSON.stringify(manifest, null, 2));
  log(
    `\n${GREEN}done${RESET} → frontend/public/yoga/ · ${ok} have images · ` +
      `${skipped} no free photo · ${failed} failed · manifest: ${Object.keys(manifest).length} entries`
  );
  log(`${DIM}Practices without a photo render the local SVG figure instead.${RESET}`);
}

main().catch((e) => {
  log(`${RED}fatal:${RESET} ${e?.message ?? e}`);
  process.exit(1);
});

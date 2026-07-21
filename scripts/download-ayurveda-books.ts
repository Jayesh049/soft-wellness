/**
 * Ayurveda Books Downloader
 *
 * Downloads all public-domain Vedic / Ayurveda texts from Internet Archive
 * and saves them to data/ayurveda-books/ as plain-text files.
 *
 * Strategy per book:
 *   1. Try the configured URL directly
 *   2. If that fails → search archive.org API with title+author
 *   3. Pick the best matching identifier and build djvu.txt URL
 *   4. Save to data/ayurveda-books/{id}.txt
 *
 * Run:
 *   npx tsx scripts/download-ayurveda-books.ts
 *
 * Options:
 *   --list       List all books (no download)
 *   --check      Show downloaded vs missing
 *   --id hatha_yoga_pradipika_pancham_sinh_1914   Download one book only
 *   --force      Re-download even existing files
 */

import { writeFileSync, existsSync, mkdirSync, statSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { AYURVEDA_SOURCES } from "../src/ayurveda/sources.js";
import type { AyurvedaSource } from "../src/ayurveda/sources.js";

const OUT_DIR = join(process.cwd(), "data", "ayurveda-books");
const TIMEOUT_MS = 90_000;
const FETCH_DELAY_MS = 1200;

// ── CLI args ──────────────────────────────────────────────────────────────

const args = process.argv.slice(2);
const onlyId = args.find((_, i) => args[i - 1] === "--id");
const listOnly = args.includes("--list");
const checkOnly = args.includes("--check");
const force = args.includes("--force");

// ── Colors ────────────────────────────────────────────────────────────────

const RESET = "\x1b[0m", BOLD = "\x1b[1m", DIM = "\x1b[2m";
const GREEN = "\x1b[32m", RED = "\x1b[31m", YELLOW = "\x1b[33m";
const CYAN = "\x1b[36m", BLUE = "\x1b[34m";

function log(msg: string) { process.stdout.write(msg + "\n"); }
function fmt(bytes: number): string {
  if (bytes < 1024) return `${bytes}B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}
function sleep(ms: number) { return new Promise(r => setTimeout(r, ms)); }

// ── File helpers ──────────────────────────────────────────────────────────

function filePath(source: AyurvedaSource): string {
  return join(OUT_DIR, `${source.id}.txt`);
}

function isDownloaded(source: AyurvedaSource): boolean {
  const p = filePath(source);
  return existsSync(p) && statSync(p).size > 2000;
}

// ── Archive.org helpers ───────────────────────────────────────────────────

type ArchiveItem = {
  identifier: string;
  title?: string;
};

async function searchArchiveOrg(title: string, author?: string): Promise<ArchiveItem[]> {
  // Parentheses/dashes inside the title break archive.org's query syntax
  // (`title:(Foo (tr. Bar, 1896))` returns nothing) — search on the clean core.
  const cleanTitle = title.replace(/\([^)]*\)/g, " ").replace(/[—–:,]/g, " ").replace(/\s+/g, " ").trim();
  const cleanAuthor = author
    ?.split(";")[0]!.replace(/^(tr\.|ed\.|ed\. tr\.|attrib\.)\s*/i, "")
    .replace(/[()]/g, " ")
    .trim();
  // mediatype must live INSIDE the query — as a URL param the API rejects it
  // with UNSUPPORTED_VALUE and returns no docs.
  const q = `title:(${cleanTitle})${cleanAuthor ? ` AND creator:(${cleanAuthor})` : ""} AND mediatype:texts`;
  const url = `https://archive.org/advancedsearch.php?q=${encodeURIComponent(q)}&fl[]=identifier&fl[]=title&rows=8&page=1&output=json`;
  // curl-first: Node fetch intermittently fails at TLS/IPv6 on this network
  // while curl (IPv4 happy-eyeballs) succeeds.
  const c = curlGet(url, 30);
  if (c.status >= 200 && c.status < 300) {
    try {
      const json = JSON.parse(c.body) as { response?: { docs?: ArchiveItem[] } };
      return json?.response?.docs ?? [];
    } catch {
      /* fall through to fetch */
    }
  }
  const controller = new AbortController();
  const t = setTimeout(() => controller.abort(), 15000);
  try {
    const res = await fetch(url, { signal: controller.signal, headers: { "User-Agent": BROWSER_UA } });
    clearTimeout(t);
    if (!res.ok) return [];
    const json = await res.json() as { response?: { docs?: ArchiveItem[] } };
    return json?.response?.docs ?? [];
  } catch {
    clearTimeout(t);
    return [];
  }
}

function buildDjvuUrl(identifier: string): string {
  return `https://archive.org/download/${identifier}/${identifier}_djvu.txt`;
}

/**
 * The real fix for most failures: ask the archive.org METADATA API which text
 * files an item actually has instead of guessing "{id}_djvu.txt".
 */
async function resolveArchiveTextUrl(identifier: string): Promise<string | null> {
  const controller = new AbortController();
  const t = setTimeout(() => controller.abort(), 20000);
  try {
    let jsonText = "";
    const c = curlGet(`https://archive.org/metadata/${identifier}`, 30);
    if (c.status >= 200 && c.status < 300) jsonText = c.body;
    if (!jsonText) {
      try {
        const res = await fetch(`https://archive.org/metadata/${identifier}`, {
          signal: controller.signal,
          headers: { "User-Agent": BROWSER_UA }
        });
        clearTimeout(t);
        if (res.ok) jsonText = await res.text();
      } catch {
        clearTimeout(t);
      }
    }
    if (!jsonText) return null;
    const json = JSON.parse(jsonText) as { files?: Array<{ name?: string; format?: string; size?: string }> };
    const files = (json.files ?? []).filter((f) => f.name);
    // Prefer the OCR text; else the largest plain .txt.
    const djvu = files.find((f) => f.name!.endsWith("_djvu.txt"));
    const pick =
      djvu ??
      files
        .filter((f) => f.name!.endsWith(".txt") && !/_meta|_files/.test(f.name!))
        .sort((a, b) => Number(b.size ?? 0) - Number(a.size ?? 0))[0];
    if (!pick) return null;
    return `https://archive.org/download/${identifier}/${encodeURIComponent(pick.name!).replace(/%2F/g, "/")}`;
  } catch {
    clearTimeout(t);
    return null;
  }
}

/**
 * sacred-texts.com crawler — an index page links its chapters as same-directory
 * .htm files in reading order; fetch each politely and concatenate.
 */
async function fetchSacredTextsBook(indexUrl: string): Promise<{ text: string; ok: boolean; error?: string }> {
  const idx = await fetchText(indexUrl);
  if (!idx.ok) return { text: "", ok: false, error: `index: ${idx.error}` };

  // Re-fetch raw HTML for link extraction (fetchText strips tags) —
  // curl-first since sacred-texts 403s Node's TLS fingerprint.
  let rawHtml = "";
  const c = curlGet(indexUrl, 60);
  if (c.status >= 200 && c.status < 300) rawHtml = c.body;
  if (!rawHtml) {
    try {
      const rawRes = await fetch(indexUrl, { headers: { "User-Agent": BROWSER_UA } });
      if (rawRes.ok) rawHtml = await rawRes.text();
    } catch {
      /* both transports failed */
    }
  }
  if (!rawHtml) return { text: "", ok: false, error: "index raw fetch failed" };
  const base = indexUrl.slice(0, indexUrl.lastIndexOf("/") + 1);
  const seen = new Set<string>();
  const pages: string[] = [];
  for (const m of rawHtml.matchAll(/href=["']([a-z0-9_\-]+\.htm[l]?)["']/gi)) {
    const name = m[1]!.toLowerCase();
    if (name.startsWith("index") || seen.has(name)) continue;
    seen.add(name);
    pages.push(base + m[1]!);
  }
  if (pages.length === 0) return { text: idx.text, ok: idx.text.length > 2000, error: "no chapter links" };

  log(`  ${DIM}sacred-texts: ${pages.length} chapter pages${RESET}`);
  const parts: string[] = [];
  let failed = 0;
  for (const [i, page] of pages.entries()) {
    const r = await fetchText(page);
    if (r.ok) parts.push(r.text);
    else failed++;
    if (failed > 10 && parts.length === 0) return { text: "", ok: false, error: "chapter fetches failing" };
    if (i % 25 === 24) log(`  ${DIM}  …${i + 1}/${pages.length}${RESET}`);
    await sleep(600);
  }
  const text = parts.join("\n\n――――\n\n");
  return { text, ok: text.length > 2000, error: text.length > 2000 ? undefined : "too short" };
}

/** Project Gutenberg via the gutendex API — direct plain-text downloads. */
async function fetchGutenberg(title: string): Promise<{ text: string; ok: boolean; error?: string }> {
  const clean = title.replace(/\([^)]*\)/g, " ").replace(/[—–:,]/g, " ").replace(/\s+/g, " ").trim();
  try {
    const gc = curlGet(`https://gutendex.com/books?search=${encodeURIComponent(clean)}`, 30);
    if (gc.status < 200 || gc.status >= 300) return { text: "", ok: false, error: `gutendex HTTP ${gc.status || "unreachable"}` };
    const json = JSON.parse(gc.body) as {
      results?: Array<{ title?: string; formats?: Record<string, string> }>;
    };
    const keyWords = clean.toLowerCase().split(" ").filter((w) => w.length > 3).slice(0, 3);
    const hit = (json.results ?? []).find((r) => {
      const t = (r.title ?? "").toLowerCase();
      return keyWords.every((w) => t.includes(w));
    });
    const txtUrl =
      hit?.formats?.["text/plain; charset=utf-8"] ??
      hit?.formats?.["text/plain; charset=us-ascii"] ??
      Object.entries(hit?.formats ?? {}).find(([k]) => k.startsWith("text/plain"))?.[1];
    if (!txtUrl) return { text: "", ok: false, error: "no gutenberg match" };
    log(`  ${DIM}gutenberg: ${hit!.title?.slice(0, 60)}${RESET}`);
    return await fetchText(txtUrl);
  } catch (e: any) {
    return { text: "", ok: false, error: e?.message ?? "gutendex error" };
  }
}

const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36";

/**
 * curl transport — some hosts (sacred-texts/Cloudflare) 403 Node's fetch on
 * TLS fingerprint alone while curl passes; also survives odd resets.
 */
function curlGet(url: string, timeoutSec = 90): { status: number; body: string } {
  try {
    const out = execFileSync(
      "curl",
      ["-sL", "--max-time", String(timeoutSec), "-A", BROWSER_UA, "-w", "\n__HTTP__%{http_code}", url],
      { encoding: "utf-8", maxBuffer: 128 * 1024 * 1024 }
    );
    const m = out.match(/\n__HTTP__(\d{3})\s*$/);
    const status = m ? Number(m[1]) : 0;
    const body = m ? out.slice(0, m.index) : out;
    return { status, body };
  } catch {
    return { status: 0, body: "" };
  }
}

function stripToText(raw: string, htmlHint: boolean): string {
  const isHtml = htmlHint || /^\s*<!doctype html/i.test(raw) || /<html[\s>]/i.test(raw.slice(0, 400));
  return isHtml
    ? raw
        .replace(/<script[\s\S]*?<\/script>/gi, " ")
        .replace(/<style[\s\S]*?<\/style>/gi, " ")
        .replace(/<br\s*\/?>/gi, "\n")
        .replace(/<\/p>/gi, "\n")
        .replace(/<\/h[1-6]>/gi, "\n")
        .replace(/<[^>]+>/g, " ")
        .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&")
        .replace(/\n{4,}/g, "\n\n").trim()
    : raw.trim();
}

async function fetchText(url: string, attempt = 0): Promise<{ text: string; ok: boolean; error?: string }> {
  let raw = "";
  let htmlHint = false;
  let error: string | undefined;

  // curl-first: Node fetch fails at TLS/IPv6 on this network for several
  // hosts while curl succeeds; curl also dodges TLS-fingerprint blocks.
  const c = curlGet(url);
  if (c.status >= 200 && c.status < 300 && c.body.length > 0) {
    raw = c.body;
  } else if (c.status === 503 && attempt < 2) {
    // archive.org rate-limits with transient 503s — back off and retry.
    await sleep(attempt === 0 ? 8000 : 20000);
    return fetchText(url, attempt + 1);
  } else {
    error = c.status ? `HTTP ${c.status} (curl)` : "curl failed";
  }

  if (!raw) {
    const controller = new AbortController();
    const t = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      const res = await fetch(url, {
        signal: controller.signal,
        headers: { "User-Agent": BROWSER_UA, Accept: "text/plain,text/html" }
      });
      clearTimeout(t);
      if (res.status === 503 && attempt < 2) {
        await sleep(attempt === 0 ? 8000 : 20000);
        return fetchText(url, attempt + 1);
      }
      if (res.ok) {
        raw = await res.text();
        htmlHint = (res.headers.get("content-type") ?? "").includes("text/html");
        error = undefined;
      } else if (!error) {
        error = `HTTP ${res.status}`;
      }
    } catch (e: any) {
      clearTimeout(t);
      if (!error) error = e?.name === "AbortError" ? "Timeout" : (e?.message ?? "Network error");
    }
  }

  if (!raw) return { text: "", ok: false, error };
  const text = stripToText(raw, htmlHint);
  if (text.length < 500) return { text: "", ok: false, error: "Response too short (< 500 chars) — likely wrong URL" };
  if (!looksOnTopic(text)) {
    return { text: "", ok: false, error: "Off-topic content (no Ayurveda/Sanskrit vocabulary) — wrong search match" };
  }
  return { text, ok: true };
}

/**
 * Guard against wrong search matches (e.g. a govt document instead of a
 * classical text). A genuine text in this corpus mentions several of these
 * across its first pages; a mismatched document mentions none.
 */
const TOPIC_WORDS = [
  "ayurveda", "veda", "upanishad", "samhita", "dosha", "vata", "pitta", "kapha",
  "rasa", "guna", "dhatu", "brahman", "yoga", "prana", "herb", "medicine",
  "disease", "remedy", "sanskrit", "hindu", "sacred", "hymn", "sutra", "nighantu",
  "physician", "treatment", "body", "digestion", "chapter", "translated"
];
function looksOnTopic(text: string): boolean {
  const head = text.slice(0, 60_000);
  // A substantial Devanagari (Sanskrit) text is on-topic by definition — the
  // English keyword check would wrongly reject a genuine Sanskrit edition.
  const devanagari = (head.match(/[ऀ-ॿ]/g) || []).length;
  if (devanagari > 500) return true;
  const lower = head.toLowerCase();
  let hits = 0;
  for (const w of TOPIC_WORDS) {
    if (lower.includes(w)) hits++;
    if (hits >= 3) return true;
  }
  return false;
}

// ── Download one source ───────────────────────────────────────────────────

async function downloadSource(source: AyurvedaSource, idx: number, total: number): Promise<{
  ok: boolean; bytes: number; error?: string; foundVia?: string;
}> {
  if (isDownloaded(source) && !force) {
    const size = fmt(statSync(filePath(source)).size);
    log(`  ${DIM}[${idx}/${total}]${RESET} ${GREEN}✓ skip${RESET} ${CYAN}${source.id}${RESET} (${size})`);
    return { ok: true, bytes: 0 };
  }

  log(`\n  ${BOLD}[${idx}/${total}]${RESET} ${CYAN}${source.id}${RESET}`);
  log(`  ${DIM}${source.title.slice(0, 72)}${RESET}`);
  log(`  ${DIM}${source.author ?? ""}${RESET}`);

  let resultText = "";
  let foundVia = "";

  // ── Strategy 1: configured URL(s) — archive URLs resolve real filenames
  //    via the metadata API; sacred-texts index pages get crawled ──────────
  for (const url of source.urls) {
    log(`  ${BLUE}→${RESET} Trying: ${DIM}${url.slice(0, 80)}${RESET}`);

    if (/sacred-texts\.com\/.*index\.htm/i.test(url)) {
      const r = await fetchSacredTextsBook(url);
      if (r.ok) {
        resultText = r.text;
        foundVia = url;
        log(`  ${GREEN}✓${RESET} Got ${fmt(r.text.length)} via sacred-texts crawl`);
        break;
      }
      log(`  ${YELLOW}✗${RESET} sacred-texts failed: ${r.error ?? "empty"}`);
      await sleep(800);
      continue;
    }

    const archiveId = url.match(/archive\.org\/(?:stream|download|details)\/([^/]+)/)?.[1];
    const tryUrls: string[] = [];
    if (archiveId) {
      const resolved = await resolveArchiveTextUrl(archiveId);
      if (resolved) tryUrls.push(resolved);
    }
    tryUrls.push(url);

    for (const u of tryUrls) {
      const { text, ok, error } = await fetchText(u);
      if (ok && text.length > 500) {
        resultText = text;
        foundVia = u;
        log(`  ${GREEN}✓${RESET} Got ${fmt(text.length)} via ${u === url ? "direct URL" : "metadata-resolved file"}`);
        break;
      }
      log(`  ${YELLOW}✗${RESET} failed: ${error ?? "empty"}`);
      await sleep(600);
    }
    if (resultText) break;
  }

  // ── Strategy 2: archive.org search → metadata-resolved files ──────────
  if (!resultText) {
    log(`  ${BLUE}→${RESET} Searching archive.org for: "${source.title.slice(0, 50)}"`);
    let items = await searchArchiveOrg(source.title, source.author);
    if (items.length === 0 && source.author) {
      log(`  ${DIM}no hits with creator — retrying title-only${RESET}`);
      items = await searchArchiveOrg(source.title);
    }
    if (items.length === 0) {
      // Last resort: the most distinctive word of the title (e.g. "Bhavaprakasha").
      const key = source.title
        .replace(/\([^)]*\)/g, " ")
        .replace(/[^A-Za-z\s]/g, " ")
        .split(/\s+/)
        .filter((w) => w.length > 5)
        .sort((a, b) => b.length - a.length)[0];
      if (key) {
        log(`  ${DIM}keyword search: "${key}"${RESET}`);
        items = await searchArchiveOrg(key);
      }
    }

    if (items.length > 0) {
      log(`  ${BLUE}→${RESET} Found ${items.length} candidates on archive.org`);
      for (const item of items.slice(0, 8)) {
        log(`     ${DIM}trying ${item.identifier}...${RESET}`);
        const resolved = (await resolveArchiveTextUrl(item.identifier)) ?? buildDjvuUrl(item.identifier);
        const { text, ok, error } = await fetchText(resolved);
        if (ok && text.length > 500) {
          resultText = text;
          foundVia = resolved;
          log(`  ${GREEN}✓${RESET} Got ${fmt(text.length)} via search+metadata → ${item.identifier}`);
          break;
        }
        log(`     ${DIM}failed: ${error ?? "empty"}${RESET}`);
        await sleep(500);
      }
    } else {
      log(`  ${YELLOW}!${RESET} No results from archive.org search`);
    }
  }

  // ── Strategy 2.5: Project Gutenberg ───────────────────────────────────
  if (!resultText) {
    log(`  ${BLUE}→${RESET} Trying Project Gutenberg…`);
    const r = await fetchGutenberg(source.title);
    if (r.ok && r.text.length > 500) {
      resultText = r.text;
      foundVia = "gutenberg:" + source.title;
      log(`  ${GREEN}✓${RESET} Got ${fmt(r.text.length)} via Project Gutenberg`);
    } else {
      log(`  ${YELLOW}✗${RESET} Gutenberg: ${r.error ?? "no match"}`);
    }
  }

  // ── Strategy 3: Try common identifier variants ─────────────────────────
  if (!resultText) {
    const baseId = source.urls[0]?.match(/archive\.org\/(?:stream|download)\/([^/]+)/)?.[1] ?? "";
    if (baseId) {
      const variants = [
        baseId.replace(/0+(\d)/, "0$1"),
        baseId + "uoft",
        baseId + "goog",
        baseId.replace(/uoft$/, ""),
        baseId.replace(/goog$/, ""),
      ].filter(v => v !== baseId && v.length > 5);

      for (const variant of [...new Set(variants)].slice(0, 3)) {
        const varUrl = buildDjvuUrl(variant);
        log(`     ${DIM}variant: ${variant}${RESET}`);
        const { text, ok } = await fetchText(varUrl);
        if (ok && text.length > 500) {
          resultText = text;
          foundVia = varUrl;
          log(`  ${GREEN}✓${RESET} Got ${fmt(text.length)} via variant ${variant}`);
          break;
        }
        await sleep(400);
      }
    }
  }

  if (!resultText) {
    log(`  ${RED}✗ FAILED${RESET} — all strategies exhausted for ${source.id}`);
    log(`  ${DIM}Tip: Find correct identifier at archive.org/search?q=${encodeURIComponent(source.title.slice(0, 30))}&mediatype=texts${RESET}`);
    return { ok: false, bytes: 0, error: "All download strategies failed" };
  }

  // Save to file
  const header = [
    `TITLE: ${source.title}`,
    `AUTHOR: ${source.author ?? "Unknown"}`,
    `LICENSE: ${source.license}`,
    `SOURCE_ID: ${source.id}`,
    `FETCHED_FROM: ${foundVia}`,
    `NOTES: ${source.notes ?? ""}`,
    "═".repeat(78)
  ].join("\n");

  const full = header + "\n\n" + resultText;
  writeFileSync(filePath(source), full, "utf-8");
  const bytes = Buffer.byteLength(full, "utf-8");
  log(`  ${GREEN}✓ Saved${RESET} → data/ayurveda-books/${source.id}.txt (${fmt(bytes)})`);

  return { ok: true, bytes, foundVia };
}

// ── List / Check modes ────────────────────────────────────────────────────

function listBooks() {
  log(`\n${BOLD}Ayurveda / Yoga Corpus — ${AYURVEDA_SOURCES.length} Books${RESET}\n`);
  for (const b of AYURVEDA_SOURCES) {
    const tick = isDownloaded(b) ? `${GREEN}✓${RESET}` : `${DIM}·${RESET}`;
    const opt = b.enabledByDefault ? "" : ` ${YELLOW}[optional]${RESET}`;
    log(`  ${tick} ${b.id}${opt}`);
    log(`    ${DIM}${b.title.slice(0, 70)}${RESET}`);
  }
  log("");
}

function checkBooks() {
  const dl = AYURVEDA_SOURCES.filter(isDownloaded);
  const miss = AYURVEDA_SOURCES.filter(s => !isDownloaded(s));
  log(`\n${BOLD}Ayurveda Books Status${RESET}`);
  log(`${GREEN}✓ Downloaded: ${dl.length}${RESET}  ${RED}✗ Missing: ${miss.length}${RESET}\n`);
  if (dl.length) {
    log(`${BOLD}Downloaded:${RESET}`);
    for (const s of dl) log(`  ${GREEN}✓${RESET} ${s.id} (${fmt(statSync(filePath(s)).size)})`);
    log("");
  }
  if (miss.length) {
    log(`${BOLD}Missing — run to download:${RESET}`);
    log(`  ${CYAN}npm run db:download-ayurveda${RESET}\n`);
    for (const s of miss) {
      const opt = s.enabledByDefault ? "" : ` ${YELLOW}[optional]${RESET}`;
      log(`  ${RED}✗${RESET} ${s.id}${opt} — ${DIM}${s.title.slice(0, 60)}${RESET}`);
    }
  }
  log("");
}

// ── Main ──────────────────────────────────────────────────────────────────

async function main() {
  if (!existsSync(OUT_DIR)) mkdirSync(OUT_DIR, { recursive: true });
  if (listOnly) { listBooks(); return; }
  if (checkOnly) { checkBooks(); return; }

  let sources = AYURVEDA_SOURCES.filter(s => s.enabledByDefault);
  if (onlyId) {
    sources = AYURVEDA_SOURCES.filter(s => s.id === onlyId);
    if (!sources.length) { log(`${RED}Unknown id: ${onlyId}${RESET}`); process.exit(1); }
  }

  const toDownload = force ? sources : sources.filter(s => !isDownloaded(s));
  const alreadyHave = sources.length - toDownload.length;

  log(`\n${"═".repeat(66)}`);
  log(`  ${BOLD}Ayurveda / Yoga Books Downloader${RESET}`);
  log(`${"═".repeat(66)}`);
  log(`  Total books   : ${BOLD}${sources.length}${RESET}`);
  log(`  Already saved : ${GREEN}${alreadyHave}${RESET}  (will be skipped)`);
  log(`  To download   : ${YELLOW}${toDownload.length}${RESET}`);
  log(`  Output folder : ${DIM}data/ayurveda-books/${RESET}`);
  log(`  Strategy      : direct URL → archive.org search → identifier variants`);
  log(`${"═".repeat(66)}\n`);

  if (toDownload.length === 0) {
    log(`${GREEN}All books already downloaded!${RESET}`);
    log(`\nRun training:  ${CYAN}npm run db:train-ayurveda${RESET}\n`);
    return;
  }

  let ok = 0, fail = 0, skip = 0;
  let totalBytes = 0;
  const failures: { id: string; error: string }[] = [];

  for (let i = 0; i < sources.length; i++) {
    const s = sources[i]!;
    if (!force && isDownloaded(s)) { skip++; continue; }

    const r = await downloadSource(s, i + 1, sources.length);
    if (r.bytes === 0 && r.ok) { skip++; }
    else if (r.ok) { ok++; totalBytes += r.bytes; }
    else { fail++; failures.push({ id: s.id, error: r.error ?? "?" }); }

    if (i < sources.length - 1 && !r.ok) await sleep(FETCH_DELAY_MS);
  }

  log(`\n${"═".repeat(66)}`);
  log(`  ${BOLD}DOWNLOAD COMPLETE${RESET}`);
  log(`${"═".repeat(66)}`);
  log(`  ${GREEN}✓ Downloaded  : ${ok} books (${fmt(totalBytes)})${RESET}`);
  log(`  ${DIM}⟳ Skipped     : ${skip} (already existed)${RESET}`);
  if (fail > 0) {
    log(`  ${RED}✗ Failed      : ${fail}${RESET}`);
    log(`\n  ${YELLOW}Failed books (check archive.org manually):${RESET}`);
    for (const f of failures) {
      const src = AYURVEDA_SOURCES.find(s => s.id === f.id);
      log(`  ${RED}•${RESET} ${f.id}`);
      log(`    ${DIM}Search: https://archive.org/search?query=${encodeURIComponent(src?.title?.slice(0, 30) ?? f.id)}&mediatype=texts${RESET}`);
    }
    log(`\n  ${DIM}Training still works with the books that downloaded successfully.${RESET}`);
    log(`  ${DIM}Failed books will be fetched live during training.${RESET}`);
  }
  log(`\n  ${BOLD}Next — train the corpus:${RESET}`);
  log(`    ${CYAN}npm run db:train-ayurveda${RESET}`);
  log(`\n  ${DIM}Indexes all books into vector DB. Restart server when done.${RESET}`);
  log(`${"═".repeat(66)}\n`);
}

main().catch(e => {
  process.stderr.write(`Error: ${e?.message ?? String(e)}\n`);
  process.exit(1);
});

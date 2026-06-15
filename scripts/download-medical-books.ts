/**
 * Medical Books Downloader
 *
 * Downloads all public-domain MBBS medical textbooks from Internet Archive
 * and saves them to data/medical-books/ as plain-text files.
 *
 * Strategy per book:
 *   1. Try the configured URL directly
 *   2. If that fails → search archive.org API with title+author
 *   3. Pick the best matching identifier and build djvu.txt URL
 *   4. Save to data/medical-books/{id}.txt
 *
 * Run:
 *   npx tsx scripts/download-medical-books.ts
 *
 * Options:
 *   --list       List all books (no download)
 *   --check      Show downloaded vs missing
 *   --category anatomy   Download one category only
 *   --id grays_anatomy_1918  Download one book only
 *   --force      Re-download even existing files
 */

import { writeFileSync, existsSync, mkdirSync, statSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { MEDICAL_SOURCES, getMedicalSourcesByCategory } from "../src/medical/sources.js";
import type { MedicalSource, MedicalSourceCategory } from "../src/medical/sources.js";

const OUT_DIR = join(process.cwd(), "data", "medical-books");
const TIMEOUT_MS = 90_000;
const FETCH_DELAY_MS = 1200; // be polite to archive.org

// ── CLI args ──────────────────────────────────────────────────────────────

const args = process.argv.slice(2);
const onlyCategory = args.find((_, i) => args[i - 1] === "--category") as MedicalSourceCategory | undefined;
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

function filePath(source: MedicalSource): string {
  return join(OUT_DIR, `${source.id}.txt`);
}

function isDownloaded(source: MedicalSource): boolean {
  const p = filePath(source);
  return existsSync(p) && statSync(p).size > 2000;
}

// ── Archive.org helpers ───────────────────────────────────────────────────

type ArchiveItem = {
  identifier: string;
  title?: string;
  subject?: string | string[];
};

async function searchArchiveOrg(title: string, author?: string): Promise<ArchiveItem[]> {
  const q = `title:(${title})${author ? ` AND creator:(${author.split(";")[0]!.trim()})` : ""}`;
  const url = `https://archive.org/advancedsearch.php?q=${encodeURIComponent(q)}&fl[]=identifier&fl[]=title&fl[]=subject&rows=8&page=1&output=json&mediatype=texts`;
  const controller = new AbortController();
  const t = setTimeout(() => controller.abort(), 15000);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { "User-Agent": "agents-assemble-sharp-mcp/0.1 (medical-book-downloader)" }
    });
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

async function fetchText(url: string): Promise<{ text: string; ok: boolean; error?: string }> {
  const controller = new AbortController();
  const t = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        "User-Agent": "agents-assemble-sharp-mcp/0.1 (medical-book-downloader)",
        Accept: "text/plain,text/html"
      }
    });
    clearTimeout(t);
    if (!res.ok) return { text: "", ok: false, error: `HTTP ${res.status}` };
    const raw = await res.text();
    const isHtml = /^\s*<!doctype html/i.test(raw) || (res.headers.get("content-type") ?? "").includes("text/html");
    const text = isHtml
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

    if (text.length < 500) return { text: "", ok: false, error: "Response too short (< 500 chars) — likely wrong URL" };
    return { text, ok: true };
  } catch (e: any) {
    clearTimeout(t);
    const msg = e?.name === "AbortError" ? "Timeout" : (e?.message ?? "Network error");
    return { text: "", ok: false, error: msg };
  }
}

// ── Download one source ───────────────────────────────────────────────────

async function downloadSource(source: MedicalSource, idx: number, total: number): Promise<{
  ok: boolean; bytes: number; error?: string; foundVia?: string;
}> {
  if (isDownloaded(source) && !force) {
    const size = fmt(statSync(filePath(source)).size);
    log(`  ${DIM}[${idx}/${total}]${RESET} ${GREEN}✓ skip${RESET} ${CYAN}${source.id}${RESET} (${size})`);
    return { ok: true, bytes: 0 };
  }

  log(`\n  ${BOLD}[${idx}/${total}]${RESET} ${CYAN}${source.id}${RESET}`);
  log(`  ${DIM}${source.title.slice(0, 72)}${RESET}`);
  log(`  ${DIM}${source.author ?? ""} · ${source.year ?? ""} · ${source.category}${RESET}`);

  let resultText = "";
  let foundVia = "";

  // ── Strategy 1: Try configured URL(s) directly ─────────────────────────
  for (const url of source.urls) {
    log(`  ${BLUE}→${RESET} Trying: ${DIM}${url.slice(0, 80)}${RESET}`);
    const { text, ok, error } = await fetchText(url);
    if (ok && text.length > 500) {
      resultText = text;
      foundVia = url;
      log(`  ${GREEN}✓${RESET} Got ${fmt(text.length)} via direct URL`);
      break;
    }
    log(`  ${YELLOW}✗${RESET} Direct URL failed: ${error ?? "empty"}`);
    await sleep(800);
  }

  // ── Strategy 2: Archive.org search API ────────────────────────────────
  if (!resultText) {
    log(`  ${BLUE}→${RESET} Searching archive.org for: "${source.title.slice(0, 50)}"`);
    const items = await searchArchiveOrg(source.title, source.author);

    if (items.length > 0) {
      log(`  ${BLUE}→${RESET} Found ${items.length} candidates on archive.org`);
      for (const item of items.slice(0, 4)) {
        const djvuUrl = buildDjvuUrl(item.identifier);
        log(`     ${DIM}trying ${item.identifier}...${RESET}`);
        const { text, ok, error } = await fetchText(djvuUrl);
        if (ok && text.length > 500) {
          resultText = text;
          foundVia = djvuUrl;
          log(`  ${GREEN}✓${RESET} Got ${fmt(text.length)} via search → ${item.identifier}`);
          break;
        }
        log(`     ${DIM}failed: ${error ?? "empty"}${RESET}`);
        await sleep(500);
      }
    } else {
      log(`  ${YELLOW}!${RESET} No results from archive.org search`);
    }
  }

  // ── Strategy 3: Try common identifier variants ─────────────────────────
  if (!resultText) {
    // Extract identifier from the configured URL to build variants
    const baseId = source.urls[0]?.match(/archive\.org\/(?:stream|download)\/([^/]+)/)?.[1] ?? "";
    if (baseId) {
      const variants = [
        baseId.replace(/0+(\d)/, "0$1"),   // 00 → 01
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
    `YEAR: ${source.year ?? "Unknown"}`,
    `CATEGORY: ${source.category}`,
    `LICENSE: ${source.license}`,
    `SOURCE_ID: ${source.id}`,
    `FETCHED_FROM: ${foundVia}`,
    `NOTES: ${source.notes ?? ""}`,
    "═".repeat(78)
  ].join("\n");

  const full = header + "\n\n" + resultText;
  writeFileSync(filePath(source), full, "utf-8");
  const bytes = Buffer.byteLength(full, "utf-8");
  log(`  ${GREEN}✓ Saved${RESET} → data/medical-books/${source.id}.txt (${fmt(bytes)})`);

  return { ok: true, bytes, foundVia };
}

// ── List / Check modes ────────────────────────────────────────────────────

function listBooks() {
  log(`\n${BOLD}MBBS Medical Corpus — ${MEDICAL_SOURCES.length} Books${RESET}\n`);
  const grouped = getMedicalSourcesByCategory();
  for (const [cat, books] of Object.entries(grouped).sort()) {
    log(`  ${BOLD}${cat.toUpperCase()}${RESET} (${books.length})`);
    for (const b of books) {
      const tick = isDownloaded(b) ? `${GREEN}✓${RESET}` : `${DIM}·${RESET}`;
      const opt = b.enabledByDefault ? "" : ` ${YELLOW}[optional]${RESET}`;
      log(`  ${tick} ${b.id}${opt} — ${DIM}${b.title.slice(0, 60)}${RESET}`);
    }
    log("");
  }
}

function checkBooks() {
  const dl = MEDICAL_SOURCES.filter(isDownloaded);
  const miss = MEDICAL_SOURCES.filter(s => !isDownloaded(s));
  log(`\n${BOLD}Medical Books Status${RESET}`);
  log(`${GREEN}✓ Downloaded: ${dl.length}${RESET}  ${RED}✗ Missing: ${miss.length}${RESET}\n`);
  if (dl.length) {
    log(`${BOLD}Downloaded:${RESET}`);
    for (const s of dl) log(`  ${GREEN}✓${RESET} ${s.id} (${fmt(statSync(filePath(s)).size)}) — ${DIM}${s.category}${RESET}`);
    log("");
  }
  if (miss.length) {
    log(`${BOLD}Missing — run to download:${RESET}`);
    log(`  ${CYAN}npm run db:download-medical${RESET}\n`);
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

  let sources = MEDICAL_SOURCES.filter(s => s.enabledByDefault);
  if (onlyId) {
    sources = MEDICAL_SOURCES.filter(s => s.id === onlyId);
    if (!sources.length) { log(`${RED}Unknown id: ${onlyId}${RESET}`); process.exit(1); }
  } else if (onlyCategory) {
    sources = sources.filter(s => s.category === onlyCategory);
    if (!sources.length) { log(`${RED}No books for category: ${onlyCategory}${RESET}`); process.exit(1); }
  }

  const toDownload = force ? sources : sources.filter(s => !isDownloaded(s));
  const alreadyHave = sources.length - toDownload.length;

  log(`\n${"═".repeat(66)}`);
  log(`  ${BOLD}Medical MBBS Books Downloader${RESET}`);
  log(`${"═".repeat(66)}`);
  log(`  Total books   : ${BOLD}${sources.length}${RESET}`);
  log(`  Already saved : ${GREEN}${alreadyHave}${RESET}  (will be skipped)`);
  log(`  To download   : ${YELLOW}${toDownload.length}${RESET}`);
  log(`  Output folder : ${DIM}data/medical-books/${RESET}`);
  log(`  Strategy      : direct URL → archive.org search → identifier variants`);
  log(`${"═".repeat(66)}\n`);

  if (toDownload.length === 0) {
    log(`${GREEN}All books already downloaded!${RESET}`);
    log(`\nRun training:  ${CYAN}npm run db:train-medical${RESET}\n`);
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

    // Polite delay between downloads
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
      log(`  ${RED}•${RESET} ${f.id}`);
      log(`    ${DIM}Search: https://archive.org/search?query=${encodeURIComponent(MEDICAL_SOURCES.find(s => s.id === f.id)?.title?.slice(0, 30) ?? f.id)}&mediatype=texts${RESET}`);
    }
    log(`\n  ${DIM}Training still works with the books that downloaded successfully.${RESET}`);
    log(`  ${DIM}Failed books will be fetched live during training.${RESET}`);
  }
  log(`\n  ${BOLD}Next — train the corpus:${RESET}`);
  log(`    ${CYAN}npm run db:train-medical${RESET}`);
  log(`\n  ${DIM}Indexes all books into vector DB. Restart server when done.${RESET}`);
  log(`${"═".repeat(66)}\n`);
}

main().catch(e => {
  process.stderr.write(`Error: ${e?.message ?? String(e)}\n`);
  process.exit(1);
});

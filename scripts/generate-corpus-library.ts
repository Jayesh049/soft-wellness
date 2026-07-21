/**
 * Generates docs/implementation-log/corpus-library.html — the cross-check
 * index of every catalogued book: where it lives locally, where it came from,
 * how much is trained, and how to verify a quoted line yourself.
 *
 * Run:  node scripts/run-env-cmd.mjs npx tsx scripts/generate-corpus-library.ts
 * (Then print to PDF via headless Chrome — see implementation log.)
 */
import "./load-env-override.mjs";
import fs from "node:fs";
import path from "node:path";
import { AYURVEDA_SOURCES } from "../src/ayurveda/sources.js";
import { listFileSources } from "../src/rag/fileCorpusStore.js";
import { prisma } from "../src/lib/prisma.js";

const ROOT = process.cwd();
const BOOKS = path.join(ROOT, "data", "ayurveda-books");
const OUT = path.join(ROOT, "docs", "implementation-log", "corpus-library.html");

const TAG_LABEL: Record<string, string> = {
  veda: "Vedas",
  upanishad: "Upanishads",
  nutrition: "Nighantus & materia medica (foods)",
  samhita: "Samhitas & classical medicine",
  yoga: "Yoga texts"
};

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function archiveDetails(url: string | undefined): string | null {
  if (!url) return null;
  const m = url.match(/archive\.org\/(?:download|stream)\/([^/]+)/);
  return m ? `https://archive.org/details/${m[1]}` : null;
}

async function main() {
  // Trained counts: Postgres (pre-freeze) + file store (post-freeze).
  // Neon suspends when idle and the first query after that can fail — retry
  // with backoff so the library never silently undercounts the PG batch.
  const pg: Record<string, number> = {};
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const rows = await prisma.question.findMany({
        where: { slug: { startsWith: "ayu_src_" } },
        select: { slug: true, _count: { select: { chunks: true } } }
      });
      for (const r of rows) pg[r.slug.replace(/^ayu_src_/, "")] = r._count?.chunks ?? 0;
      break;
    } catch {
      if (attempt === 4) {
        console.warn("[library] WARNING: DB unreachable — Postgres batch not counted (file store only).");
        break;
      }
      await new Promise((r) => setTimeout(r, [2000, 5000, 10_000, 20_000][attempt]));
    }
  }
  const fileCounts: Record<string, number> = {};
  for (const s of listFileSources()) fileCounts[s.sourceId] = s.count;

  const groups = new Map<string, typeof AYURVEDA_SOURCES>();
  for (const s of AYURVEDA_SOURCES) {
    const tag = s.tag && TAG_LABEL[s.tag] ? s.tag : "samhita";
    groups.set(tag, [...(groups.get(tag) ?? []), s]);
  }

  let totalTrained = 0;
  let totalChunks = 0;
  let downloaded = 0;

  const sectionHtml = ["veda", "upanishad", "nutrition", "samhita", "yoga"]
    .filter((t) => groups.get(t)?.length)
    .map((tag) => {
      const rows = groups
        .get(tag)!
        .map((s) => {
          const local = path.join(BOOKS, `${s.id}.txt`);
          const has = fs.existsSync(local);
          const sizeKb = has ? Math.round(fs.statSync(local).size / 1024) : 0;
          if (has) downloaded++;
          const pgChunks = pg[s.id] ?? 0;
          const fChunks = fileCounts[s.id] ?? 0;
          const chunks = pgChunks + fChunks;
          if (chunks > 0) {
            totalTrained++;
            totalChunks += chunks;
          }
          const store = pgChunks > 0 ? "Postgres" : fChunks > 0 ? "File store (S3-syncable)" : "—";
          const details = archiveDetails(s.urls[0]);
          const status =
            chunks > 0
              ? `<span class="ok">✓ trained (${chunks.toLocaleString()} passages)</span>`
              : has
                ? `<span class="wait">⏳ downloaded, not yet trained</span>`
                : `<span class="miss">✗ not downloaded</span>`;
          return `<tr>
  <td><strong>${esc(s.title)}</strong><br><small>${esc(s.author ?? "")}</small></td>
  <td>${status}<br><small>store: ${store}</small></td>
  <td>${has ? `<code>data/ayurveda-books/${s.id}.txt</code><br><small>${sizeKb.toLocaleString()} KB</small>` : "<small>—</small>"}</td>
  <td>${details ? `<a href="${details}">archive.org ↗</a>` : "—"}<br><small>${s.license.replace(/_/g, " ")}</small></td>
</tr>`;
        })
        .join("\n");
      return `<h2>${TAG_LABEL[tag]}</h2>\n<table><thead><tr><th>Granth</th><th>Status</th><th>Local file (cross-check yahin)</th><th>Source</th></tr></thead><tbody>${rows}</tbody></table>`;
    })
    .join("\n");

  const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>Classical Corpus Library — Cross-check Index</title>
<style>
  body { font-family: Georgia, serif; color: #24352d; margin: 0; padding: 28px; font-size: 12px; }
  h1 { color: #3a635b; font-size: 22px; margin: 0 0 4px; }
  h2 { color: #3a635b; font-size: 15px; border-bottom: 2px solid #dceee6; padding-bottom: 4px; margin: 22px 0 8px; }
  .sub { color: #6a7a70; margin-bottom: 14px; }
  table { border-collapse: collapse; width: 100%; }
  th { background: #e8f5f1; text-align: left; padding: 5px 8px; border: 1px solid #d5e8e0; font-size: 11px; }
  td { padding: 5px 8px; border: 1px solid #e2ede8; vertical-align: top; }
  code { font-family: Consolas, monospace; font-size: 10px; background: #eef4f1; padding: 0 4px; border-radius: 3px; }
  small { color: #6a7a70; }
  .ok { color: #2f7d4f; font-weight: 600; } .wait { color: #8a6d1f; } .miss { color: #b4543c; }
  .box { background: #f2f9f7; border: 1px solid #dceee6; border-radius: 8px; padding: 10px 14px; margin: 12px 0; }
  a { color: #4a7c72; }
</style></head><body>
<h1>Classical Corpus Library — Cross-check Index</h1>
<p class="sub">Generated ${new Date().toLocaleString()} · ${AYURVEDA_SOURCES.length} catalogued works · ${downloaded} downloaded · ${totalTrained} trained · ${totalChunks.toLocaleString()} passages indexed</p>
<div class="box">
<strong>Quote ko khud verify kaise karein:</strong>
(1) App me kisi bhi quote ke saath likha hai — book ka naam + <em>lines X–Y</em>.
(2) Neeche table me us book ka <strong>local file path</strong> dhundo, editor me kholo (VS Code: Ctrl+G se line par jao) — wahi text milega.
(3) Original scanned kitab dekhni ho toh <strong>archive.org ↗</strong> link kholo.
(4) Postgres-stored passages ke line-maps <code>data/corpus-index/linemap/</code> me hain; file-store passages <code>data/corpus-index/ayurveda/</code> me (S3 sync: <code>node scripts/sync-corpus-s3.mjs</code>).
Patient-report corpus (percentiles): HuggingFace <a href="https://huggingface.co/datasets/Yivo/NidaanKosha-100k-V1.0">Yivo/NidaanKosha-100k</a> — 10,000 de-identified reports, DB tables <code>ReportCorpusDocument/Row</code>.
</div>
${sectionHtml}
</body></html>`;

  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, html, "utf-8");
  console.log(`[library] wrote ${OUT}`);
  console.log(`[library] ${AYURVEDA_SOURCES.length} works · ${downloaded} downloaded · ${totalTrained} trained · ${totalChunks} chunks`);
}

main()
  .catch((e) => {
    console.error("[library] error:", e?.message ?? e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect().catch(() => {}));

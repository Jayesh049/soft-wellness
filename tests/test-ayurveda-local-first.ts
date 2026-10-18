/**
 * The 80 Ayurveda books are served from the local index (data/corpus-index/ayurveda)
 * first; the Ayurveda database is asked only for books that index lacks, behind a
 * breaker that skips a failing database for a cooldown.
 *
 * Before: Evidence, the nutrition passages, the catalog and the yoga grounding asked
 * the database first. With the cloud database over its quota, every one of them
 * waited for that failure (about 12 s per read; 52 s for one Evidence page).
 *
 * No real database: the Ayurveda database URL points at a closed local port, and
 * where a test needs the database to answer, a fake client sits in the client slot
 * that lib/prisma.ts reads (globalThis.prismaAyu).
 * Run:  npx tsx tests/test-ayurveda-local-first.ts
 */
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { env as transformersEnv } from "@huggingface/transformers";
import { createMcpServer } from "../src/mcp/server.js";
import { startHttpTransport } from "../src/mcp/httpServer.js";
import { AYURVEDA_SOURCES, type AyurvedaSource } from "../src/ayurveda/sources.js";
import { ayurvedaSourcesMissingLocally, retrieveNutritionPassages } from "../src/api/nutrition.js";
import { suggestAyurvedaYogaWithFallback } from "../src/ayurveda/recommend.js";
import { listFileSources, warmFileCorpus } from "../src/rag/fileCorpusStore.js";
import { ayuDbCoolingDown, resetAyuDbBreaker } from "../src/lib/prisma.js";

let failed = 0;
function check(cond: boolean, msg: string, got?: unknown) {
  if (cond) console.log(`  ok    ${msg}`);
  else {
    failed++;
    console.log(`  FAIL  ${msg}${got === undefined ? "" : ` (got ${JSON.stringify(got)})`}`);
  }
}

async function timed<T>(fn: () => Promise<T>): Promise<{ value: T; ms: number }> {
  const t0 = performance.now();
  const value = await fn();
  return { value, ms: Math.round(performance.now() - t0) };
}

/** A local port nothing listens on: bind one, then close it. */
async function closedPort(): Promise<number> {
  const srv = net.createServer();
  await new Promise<void>((resolve) => srv.listen(0, "127.0.0.1", resolve));
  const port = (srv.address() as net.AddressInfo).port;
  await new Promise<void>((resolve) => srv.close(() => resolve()));
  return port;
}

// The env loader runs before this file, so these are set here, after it.
process.env.NODE_ENV = "test";
process.env.LLM_DISABLED = "1";
process.env.RAG_EMBEDDING_PROVIDER = "local";
process.env.AYURVEDA_DB_COOLDOWN_MS = "60000";
process.env.AYURVEDA_DB_TIMEOUT_MS = "8000";
process.env.DATABASE_URL_AYURVEDA = `postgresql://test:test@127.0.0.1:${await closedPort()}/ayurveda?connect_timeout=3`;
delete process.env.IMAGING_ML_URL;
transformersEnv.allowRemoteModels = false;
resetAyuDbBreaker();

const slot = globalThis as unknown as { prismaAyu?: unknown; prismaAyuUrl?: string };
function useFakeDatabase(fake: unknown) {
  slot.prismaAyu = fake;
  slot.prismaAyuUrl = process.env.DATABASE_URL_AYURVEDA!.trim();
}
function useRealDatabase() {
  delete slot.prismaAyu;
  delete slot.prismaAyuUrl;
}

const MODEL = "Xenova/all-MiniLM-L6-v2";
const modelDir = path.join(process.env.TRANSFORMERS_CACHE_DIR?.trim() || transformersEnv.cacheDir || "", ...MODEL.split("/"));
const modelCached = ["config.json", "tokenizer.json", path.join("onnx", "model_quantized.onnx")].every((f) =>
  fs.existsSync(path.join(modelDir, f))
);

const enabled = AYURVEDA_SOURCES.filter((s) => s.enabledByDefault);
const local = listFileSources();
const localCount = new Map(local.map((s) => [s.sourceId, s.count]));
const PASSAGE_KEYS = ["chunkIndex", "lineEnd", "lineStart", "localPath", "quote", "score", "sourceId", "sourceTitle", "url"];
const CATALOG_KEYS = ["author", "downloaded", "id", "ingestedChunks", "live", "tag", "title", "url"];

const running = await startHttpTransport(createMcpServer(), { port: 0, includeRestApi: true });
const base = `http://127.0.0.1:${running.port}`;
const getJson = async (p: string) => {
  const res = await fetch(base + p);
  return { status: res.status, body: (await res.json()) as any };
};

try {
  console.log("\n1) the local index holds every catalogued book");
  {
    check(enabled.length >= 80, `the catalog lists ${enabled.length} enabled books`);
    check(ayurvedaSourcesMissingLocally().length === 0, "no catalogued book is missing from the local index", ayurvedaSourcesMissingLocally());
    const store = path.join(process.cwd(), "data", "corpus-index", "ayurveda");
    const bad = local.filter((s) => {
      const size = fs.statSync(path.join(store, `${s.sourceId}.emb.bin`)).size;
      return s.dims !== 384 || s.count <= 0 || size !== s.count * s.dims * 4;
    });
    check(bad.length === 0, "every book has 384-dimension vectors, one per chunk", bad.map((s) => s.sourceId));
  }

  console.log("\n2) with the database unreachable, the routes answer from the local index");
  {
    const qs = new URLSearchParams({
      elements: "ldl-t1|LDL Cholesterol|Oats;Nuts;Fatty fish,hba1c-t1|HbA1c|Bitter gourd;Fenugreek",
      diseases: "diabetes"
    });
    const ev = await timed(() => getJson(`/api/ayurveda/evidence?${qs}`));
    console.log(`        evidence: ${ev.ms} ms (first request, index loading)`);
    const groups = ev.value.body.evidence as any[];
    check(ev.value.status === 200 && ev.value.body.ok === true, "evidence answers 200 ok");
    check(ev.ms < 15_000, `evidence answers within seconds, not after a database timeout (${ev.ms} ms)`);
    check(Array.isArray(groups) && groups.length === 3, "one group per element and disease", groups?.length);
    check(
      groups.every((g) => typeof g.key === "string" && ["element", "disease"].includes(g.kind) && typeof g.label === "string"),
      "each group keeps key, kind and label"
    );
    const passages = groups.flatMap((g) => g.passages as any[]);
    check(groups.every((g) => g.passages.length >= 1 && g.passages.length <= 4), "each group has 1 to 4 passages", groups.map((g) => g.passages.length));
    check(
      passages.every((p) => JSON.stringify(Object.keys(p).sort()) === JSON.stringify(PASSAGE_KEYS)),
      "every passage has the same fields as before",
      Object.keys(passages[0] ?? {}).sort()
    );
    check(
      passages.every((p) => localCount.has(p.sourceId) && p.score >= 0 && p.score <= 1 && p.lineStart >= 1),
      "passages come from local books, with a score and line numbers"
    );

    const again = await timed(() => getJson(`/api/ayurveda/evidence?${qs}`));
    check(again.ms < 500 && JSON.stringify(again.value.body) === JSON.stringify(ev.value.body), `the same request again is served from the cache (${again.ms} ms)`);

    const cat = await timed(() => getJson("/api/ayurveda/catalog"));
    console.log(`        catalog: ${cat.ms} ms`);
    const sources = cat.value.body.sources as any[];
    check(cat.value.status === 200 && cat.value.body.ok === true, "catalog answers 200 ok");
    check(cat.ms < 3_000, `catalog answers without waiting for the database (${cat.ms} ms)`);
    check(sources.length === AYURVEDA_SOURCES.length, `catalog lists all ${AYURVEDA_SOURCES.length} books`, sources.length);
    check(sources.every((s) => JSON.stringify(Object.keys(s).sort()) === JSON.stringify(CATALOG_KEYS)), "every catalog row keeps its fields");
    check(
      enabled.every((e) => {
        const row = sources.find((s) => s.id === e.id);
        return row && row.live === "trained" && row.ingestedChunks === localCount.get(e.id);
      }),
      "every book is trained, with its chunk count from the local index"
    );

    const first = passages[0];
    const page = await timed(() =>
      getJson(`/api/ayurveda/passage-page?sourceId=${first.sourceId}&lineStart=${first.lineStart}&lineEnd=${first.lineEnd}`)
    );
    check(page.value.status === 200 && page.value.body.ok === true, `passage page answers 200 ok (${page.ms} ms)`);
    check(
      page.value.body.lines.some((l: any) => l.hit) && page.value.body.title === AYURVEDA_SOURCES.find((s) => s.id === first.sourceId)?.title,
      "the passage page highlights the cited lines and names the book"
    );

    const nut = await timed(() => getJson("/api/nutrition/sources?element=LDL%20Cholesterol&foods=Oats,Nuts"));
    check(nut.value.status === 200 && nut.value.body.passages.length >= 1, `nutrition passages answer from the local index (${nut.ms} ms)`);

    // No query embedding (an unknown provider makes embedText throw): the local keyword search answers.
    process.env.RAG_EMBEDDING_PROVIDER = "unavailable-in-this-test";
    const kw = await timed(() => retrieveNutritionPassages({ element: "LDL Cholesterol", foods: "Oats", mode: "fast", topK: 4 }));
    process.env.RAG_EMBEDDING_PROVIDER = "local";
    const keywordScores = Array.from({ length: 12 }, (_, h) => Math.min(0.95, 0.45 + h * 0.08));
    check(
      kw.value.length >= 1 &&
        kw.value.every((p) => localCount.has(p.sourceId) && keywordScores.some((s) => Math.abs(s - p.score) < 1e-9)),
      `without an embedding, the local keyword search answers (${kw.ms} ms)`,
      kw.value.map((p) => p.score)
    );
    check(!ayuDbCoolingDown(), "the database was never asked (its breaker never opened)");
  }

  console.log("\n3) the vector path and the yoga grounding read the local index too");
  if (!modelCached) {
    console.log(`  skip  ${MODEL} is not cached in ${modelDir}; one local embedding with network access fetches it`);
  } else {
    const full = await timed(() => retrieveNutritionPassages({ element: "LDL Cholesterol", mode: "full", topK: 4 }));
    check(full.value.length === 4 && full.value.every((p) => localCount.has(p.sourceId)), `vector search returns 4 local passages (${full.ms} ms)`);
    const fast = await retrieveNutritionPassages({ element: "LDL Cholesterol", mode: "fast", topK: 4 });
    check(
      JSON.stringify(fast) === JSON.stringify(full.value),
      "with every book local, the fast mode ranks by meaning too (the same passages as the vector search)"
    );
    const yoga = await timed(() => suggestAyurvedaYogaWithFallback("diabetes"));
    check(yoga.value.fallback === true && (yoga.value as any).reason === "llm_disabled", `yoga reaches the language model step, switched off here, and falls back (${yoga.ms} ms)`);
    check(!ayuDbCoolingDown(), "neither one asked the database");
  }

  // Let the server's start-up warm-up finish before the catalog changes below.
  await warmFileCorpus();
  await new Promise((r) => setTimeout(r, 300));

  console.log("\n4) a book missing from the local index is read from the database");
  const testBook: AyurvedaSource = {
    id: "zz_test_database_only_book",
    title: "Database-only test book",
    license: "public_domain",
    urls: [],
    enabledByDefault: true
  };
  AYURVEDA_SOURCES.push(testBook);
  const localBook = local[0]!.sourceId;
  const dbText =
    "[Database-only test book]\nPathya ahara for raised LDL cholesterol: the wholesome diet of barley, oats, green gram and " +
    "light soups is praised, while heavy, oily and sweet foods are avoided by the patient who wishes to recover.";
  const calls = { keyword: 0, rows: 0, catalog: 0 };
  let rowsArgs: any = null;
  useFakeDatabase({
    $queryRaw: async () => {
      calls.keyword++;
      return [
        { content: dbText, meta: { sourceId: testBook.id, sourceTitle: testBook.title, chunkIndex: 0, lineStart: 1, lineEnd: 2 } },
        // A row for a book the local index holds: the local copy wins, this one is dropped.
        { content: `${dbText} FAKE-DUPLICATE`, meta: { sourceId: localBook, sourceTitle: "x", chunkIndex: 999_999, lineStart: 1, lineEnd: 1 } }
      ];
    },
    ragChunk: {
      findMany: async (args: unknown) => {
        calls.rows++;
        rowsArgs = args;
        return [];
      }
    },
    question: {
      findMany: async () => {
        calls.catalog++;
        return [
          { slug: `ayu_src_${testBook.id}`, _count: { chunks: 7 } },
          { slug: `ayu_src_${localBook}`, _count: { chunks: 999_999 } }
        ];
      }
    }
  });
  resetAyuDbBreaker();
  {
    check(JSON.stringify(ayurvedaSourcesMissingLocally()) === JSON.stringify([testBook.id]), "the test book is the one book missing locally");
    const out = await retrieveNutritionPassages({ element: "LDL Cholesterol", foods: "Oats", mode: "fast", topK: 4 });
    check(calls.keyword === 1, "keyword search asked the database once", calls.keyword);
    check(out[0]?.sourceId === testBook.id, "the database-only book's passage is returned", out.map((p) => p.sourceId));
    check(!out.some((p) => p.quote.includes("FAKE-DUPLICATE")), "a database row for a locally held book is dropped");
    check(out.slice(1).every((p) => localCount.has(p.sourceId)), "the other passages still come from the local index");

    const cat = await getJson("/api/ayurveda/catalog");
    const testRow = cat.body.sources.find((s: any) => s.id === testBook.id);
    const localRow = cat.body.sources.find((s: any) => s.id === localBook);
    check(calls.catalog === 1, "the catalog asked the database once", calls.catalog);
    check(testRow?.ingestedChunks === 7 && testRow?.live === "trained", "the database count fills in the missing book", testRow);
    check(localRow?.ingestedChunks === localCount.get(localBook), "a locally held book keeps its local count", localRow?.ingestedChunks);

    if (modelCached) {
      await retrieveNutritionPassages({ element: "LDL Cholesterol", mode: "full", topK: 4 });
      const slug = rowsArgs?.where?.question?.slug ?? {};
      check(calls.rows === 1, "vector search asked the database once", calls.rows);
      check(
        slug.startsWith === "ayu_src_" && Array.isArray(slug.notIn) && slug.notIn.length === local.length,
        "and only for books outside the local index",
        { startsWith: slug.startsWith, notIn: slug.notIn?.length }
      );
    }
  }

  console.log("\n5) after a database failure the database is skipped for the cooldown");
  {
    let failures = 0;
    const quota = async () => {
      failures++;
      throw new Error("Error querying the database: ERROR: Your account or project has exceeded the quota.");
    };
    useFakeDatabase({ $queryRaw: quota, ragChunk: { findMany: quota }, question: { findMany: quota } });
    resetAyuDbBreaker();
    const a = await retrieveNutritionPassages({ element: "Triglycerides", mode: "fast", topK: 4 });
    check(failures === 1 && ayuDbCoolingDown(), "the first failure opens the breaker", failures);
    check(a.length >= 1 && a.every((p) => localCount.has(p.sourceId)), "and the request is still answered from the local index");

    const b = await timed(() => retrieveNutritionPassages({ element: "Hemoglobin", mode: "fast", topK: 4 }));
    const cat = await getJson("/api/ayurveda/catalog");
    check(failures === 1, "during the cooldown neither search nor catalog asks the database", failures);
    check(b.value.length >= 1 && b.ms < 3_000, `a request in the cooldown is answered locally (${b.ms} ms)`);
    check(cat.status === 200 && cat.body.sources.length === AYURVEDA_SOURCES.length, "the catalog still lists every book");

    process.env.AYURVEDA_DB_COOLDOWN_MS = "150";
    resetAyuDbBreaker();
    await retrieveNutritionPassages({ element: "ALT", mode: "fast", topK: 4 });
    await new Promise((r) => setTimeout(r, 300));
    check(!ayuDbCoolingDown(), "the breaker closes when the cooldown is over");
    await retrieveNutritionPassages({ element: "AST", mode: "fast", topK: 4 });
    check(failures === 3, "and the database is tried again", failures);

    process.env.AYURVEDA_DB_COOLDOWN_MS = "60000";
    process.env.AYURVEDA_DB_TIMEOUT_MS = "300";
    const never = () => new Promise<never>(() => undefined);
    useFakeDatabase({ $queryRaw: never, ragChunk: { findMany: never }, question: { findMany: never } });
    resetAyuDbBreaker();
    const slow = await timed(() => retrieveNutritionPassages({ element: "HDL Cholesterol", mode: "fast", topK: 4 }));
    check(slow.ms < 2_000 && slow.value.length >= 1, `a database that never answers is given up after its timeout (${slow.ms} ms)`);
    check(ayuDbCoolingDown(), "and that opens the breaker too");
  }

  console.log("\n6) the real client on a closed port fails fast and opens the breaker");
  {
    process.env.AYURVEDA_DB_TIMEOUT_MS = "8000";
    useRealDatabase();
    resetAyuDbBreaker();
    const r = await timed(() => retrieveNutritionPassages({ element: "Fasting Glucose", mode: "fast", topK: 4 }));
    check(r.value.length >= 1 && r.value.every((p) => localCount.has(p.sourceId)), `answered from the local index (${r.ms} ms)`);
    check(r.ms < 10_000, "within seconds", r.ms);
    check(ayuDbCoolingDown(), "the unreachable database opened the breaker");
  }
} finally {
  const i = AYURVEDA_SOURCES.findIndex((s) => s.id === "zz_test_database_only_book");
  if (i >= 0) AYURVEDA_SOURCES.splice(i, 1);
  await running.close();
}

console.log(failed ? `\n${failed} check(s) failed` : "\nall checks passed");
process.exit(failed ? 1 : 0);

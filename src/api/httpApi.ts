import type { IncomingMessage, ServerResponse } from "node:http";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { getDiseaseBySlug, listDiseases, runDiseasePipeline } from "../diseases/registry.js";
import { imagingEvaluation } from "../diseases/evaluation.js";
import { isClientFacingError } from "../diseases/errors.js";
import { buildCarePlan, shouldAttachCarePlan } from "../care/carePlan.js";
import { analyzeReportText, analyzeReportTextAsync } from "../report/analyzeReport.js";
import { analyzeReportPdfInQueue, cancelReportJob, createReportJob, getReportJob } from "../report/reportJobs.js";
import { isAbortOf } from "../report/ocr.js";
import { extractTextFromCsvText, extractTextFromXlsxBase64 } from "../report/tabularText.js";
import { prisma } from "../lib/prisma.js";
import { answerQuestionByBankSlug, answerQuestionWithWebRag } from "../rag/dynamicWebRag.js";
import { getFullRagCatalog } from "../rag/fullCatalog.js";
import {
  AnswerSource,
  deleteAnswerById,
  listAnswersForUser,
  persistAnswerSafe
} from "../answers/persist.js";
import { currentCallerKey, currentUserId, runWithRequestContext } from "../lib/requestContext.js";
import {
  clientIp,
  JSON_BODY_LIMIT,
  PayloadTooLargeError,
  readBodyLimited,
  readJsonLimited,
  UPLOAD_BODY_LIMIT
} from "../lib/httpSecurity.js";
import { createRateLimiter, envInt, type RateLimiter } from "../lib/rateLimit.js";
import { verifyTokenFromRequest } from "./platformAuth.js";
import { MANUAL_QUESTIONS } from "../questions/catalogManual.js";
import {
  answerQ2HomeRemediesThenDoctors,
  answerQ3DoctorsForStage,
  answerQ4HealthReportDiseaseCureSolution
} from "../answers/manualFlows.js";
import { executeUnifiedAsk, getUnifiedAskApiInfo } from "./qaAsk.js";
import { detectProvider, executePatientChat } from "./patientChat.js";
import { handleDoctorPlatformRequest } from "./doctorPlatformApi.js";
import { handleJournalRequest } from "./journalApi.js";
import { isMarketplaceEnabled } from "../lib/featureFlags.js";
import { getTbLexiconMeta, loadTbLexicon } from "../report/tbLexicon.js";
import { getCorpusAggregateMeta, loadCorpusOrganAggregate } from "../report/loadCorpusAggregate.js";
import { getReportCorpusDbMeta } from "../report/loadCorpusDb.js";
import { loadReportAccuracyBaselines, reportAccuracyDetail, reportAccuracySummary } from "../report/loadReportBaselines.js";
import { suggestAyurvedaYogaWithFallback } from "../ayurveda/recommend.js";
import { retrieveNutritionPassages } from "./nutrition.js";

/**
 * Attribution manifest for the Commons practice photos
 * (written by scripts/download-yoga-images.ts). Cached — it only changes when
 * that script is re-run. Missing file is normal: every practice has an SVG
 * fallback, so the UI works with an empty manifest.
 */
let yogaImageCache: { at: number; value: Record<string, unknown> } | null = null;
function readYogaImageManifest(): Record<string, unknown> {
  // Don't keep an empty parse cached for long — BOM / missing file should recover quickly.
  if (yogaImageCache && Date.now() - yogaImageCache.at < 60_000) {
    if (Object.keys(yogaImageCache.value).length > 0) return yogaImageCache.value;
    if (Date.now() - yogaImageCache.at < 3_000) return yogaImageCache.value;
  }
  let value: Record<string, unknown> = {};
  try {
    const file = join(process.cwd(), "frontend", "public", "yoga", "manifest.json");
    if (existsSync(file)) {
      // PowerShell Set-Content UTF8 often adds a BOM which breaks JSON.parse.
      const raw = readFileSync(file, "utf-8").replace(/^\uFEFF/, "");
      value = JSON.parse(raw) as Record<string, unknown>;
    }
  } catch {
    value = {};
  }
  yogaImageCache = { at: Date.now(), value };
  return value;
}

// Evidence retrieval is embedding-heavy — cache per query for 5 minutes.
const evidenceCache = new Map<string, { at: number; value: unknown[] }>();
async function cachedEvidence(key: string, fn: () => Promise<unknown[]>): Promise<unknown[]> {
  const hit = evidenceCache.get(key);
  if (hit && Date.now() - hit.at < 5 * 60_000) return hit.value;
  const value = await fn();
  if (value.length) evidenceCache.set(key, { at: Date.now(), value });
  if (evidenceCache.size > 300) {
    const oldest = [...evidenceCache.entries()].sort((a, b) => a[1].at - b[1].at)[0];
    if (oldest) evidenceCache.delete(oldest[0]);
  }
  return value;
}

// CORS and security headers are applied once per request by the HTTP entry
// (src/mcp/httpServer.ts) from the shared allowlist; routes only write bodies.
function sendJson(res: ServerResponse, status: number, body: unknown) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(body));
}

/** JSON body capped at 1 MB (uploads pass UPLOAD_BODY_LIMIT). Over the cap throws PayloadTooLargeError, answered 413 by the dispatcher. */
async function readJsonBody<T = unknown>(req: IncomingMessage, maxBytes: number = JSON_BODY_LIMIT): Promise<T | null> {
  return readJsonLimited<T>(req, maxBytes);
}

// Per-caller limits on the routes that cost the most (model inference, OCR,
// outbound RAG and LLM calls). Keyed by user when signed in, else by address.
const predictLimiter = createRateLimiter({ name: "predict", limit: () => envInt("RATE_PREDICT_PER_MINUTE", 60), windowMs: 60_000 });
const uploadLimiter = createRateLimiter({ name: "upload", limit: () => envInt("RATE_UPLOAD_PER_MINUTE", 20), windowMs: 60_000 });
const chatLimiter = createRateLimiter({ name: "chat", limit: () => envInt("RATE_CHAT_PER_MINUTE", 20), windowMs: 60_000 });
const ragLimiter = createRateLimiter({ name: "rag", limit: () => envInt("RATE_RAG_PER_MINUTE", 30), windowMs: 60_000 });

/** True (and 429 already sent) when this caller is over the limiter's budget. */
function tooManyRequests(req: IncomingMessage, res: ServerResponse, limiter: RateLimiter): boolean {
  const decision = limiter.check(currentCallerKey() ?? `ip:${clientIp(req)}`);
  if (decision.allowed) return false;
  const seconds = Math.max(1, Math.ceil(decision.retryAfterMs / 1000));
  res.setHeader("Retry-After", String(seconds));
  sendJson(res, 429, { ok: false, code: "rate_limited", error: `Too many requests; try again in ${seconds} seconds.` });
  return true;
}



/** Signed-in user of this request, or null. Never rejects: routes that need a session check it themselves. */
function signedInUserId(req: IncomingMessage): string | null {
  const auth = verifyTokenFromRequest(req);
  return auth.ok ? auth.payload.userId : null;
}

/** Answer 401 and return null when the request has no valid session. */
function requireUserId(req: IncomingMessage, res: ServerResponse): string | null {
  const auth = verifyTokenFromRequest(req);
  if (auth.ok) return auth.payload.userId;
  sendJson(res, 401, { ok: false, error: auth.error, code: auth.code });
  return null;
}

/**
 * Returns true if the request was handled by the API.
 */
export async function handleApiRequest(
  req: IncomingMessage,
  res: ServerResponse
): Promise<boolean> {
  if (!req.url) return false;
  const url = new URL(req.url, `http://${req.headers.host ?? "localhost"}`);

  if (!url.pathname.startsWith("/api/")) return false;

  // Anything saved while handling this request (chat answers, report analyses)
  // belongs to the signed-in user, if there is one; limits and the LLM quota
  // are charged to the user, or to the client address when anonymous.
  const userId = signedInUserId(req);
  const ctx = { userId, callerKey: userId ? `user:${userId}` : `ip:${clientIp(req)}` };
  return runWithRequestContext(ctx, async () => {
    try {
      if (url.pathname.startsWith("/api/platform")) return await handleDoctorPlatformRequest(req, res);
      if (url.pathname.startsWith("/api/journal")) return await handleJournalRequest(req, res);
      return await dispatchApiRequest(req, res, url);
    } catch (e) {
      if (e instanceof PayloadTooLargeError) {
        sendJson(res, e.status, { ok: false, code: e.code, error: e.message });
        return true;
      }
      // The detail goes to the log; the client gets a stable shape.
      console.error("[api]", req.method, url.pathname, e);
      if (!res.headersSent) sendJson(res, 500, { ok: false, code: "internal_error", error: "Internal server error." });
      else res.end();
      return true;
    }
  });
}

async function dispatchApiRequest(
  req: IncomingMessage,
  res: ServerResponse,
  url: URL
): Promise<boolean> {
  if (req.method === "OPTIONS") {
    res.statusCode = 204;
    res.end();
    return true;
  }

  if (req.method === "GET" && url.pathname === "/api/diseases") {
    sendJson(res, 200, { diseases: listDiseases() });
    return true;
  }

  if (req.method === "GET" && url.pathname === "/api/diseases/tuberculosis/lexicon") {
    const model = loadTbLexicon();
    sendJson(res, 200, {
      ok: true,
      keywordLexicon: getTbLexiconMeta(),
      lexicon: model
        ? {
            trainedAt: model.trainedAt,
            sourcePdf: model.sourcePdf,
            sourceCitation: model.sourceCitation,
            logicSummary: model.logicSummary,
            diagnosticPillars: model.diagnosticPillars,
            topTerms: model.weightedTerms.slice(0, 15)
          }
        : null
    });
    return true;
  }

  if (req.method === "GET" && url.pathname === "/api/health") {
    sendJson(res, 200, {
      ok: true,
      service: "agents-assemble-sharp-mcp",
      time: new Date().toISOString(),
      // Which chat model answers right now (provider id only, never a key).
      llmProvider: detectProvider(),
      features: { marketplace: isMarketplaceEnabled() }
    });
    return true;
  }

  /** Readiness: liveness + Postgres reachable. */
  if (req.method === "GET" && url.pathname === "/api/ready") {
    const time = new Date().toISOString();
    try {
      await prisma.$queryRawUnsafe("SELECT 1");
      sendJson(res, 200, { ok: true, db: "up", service: "agents-assemble-sharp-mcp", time });
    } catch (e) {
      console.error("[ready] database check failed:", e instanceof Error ? e.message : e);
      sendJson(res, 503, {
        ok: false,
        db: "down",
        service: "agents-assemble-sharp-mcp",
        time,
        error: "Database is not reachable."
      });
    }
    return true;
  }

  if (req.method === "GET" && url.pathname === "/api/qa/info") {
    sendJson(res, 200, getUnifiedAskApiInfo());
    return true;
  }

  if (req.method === "POST" && (url.pathname === "/api/qa/ask" || url.pathname === "/api/v1/ask")) {
    if (tooManyRequests(req, res, uploadLimiter)) return true;
    const raw = await readJsonBody(req, UPLOAD_BODY_LIMIT);
    const result = await executeUnifiedAsk(raw ?? {});
    sendJson(res, result.success ? 200 : 400, result);
    return true;
  }

  if (req.method === "POST" && url.pathname === "/api/chat/patient") {
    if (tooManyRequests(req, res, chatLimiter)) return true;
    const raw = await readJsonBody(req, UPLOAD_BODY_LIMIT);
    const result = await executePatientChat(raw ?? {});
    // Quota refusals come back coded: switched off is 503, over quota is 429. An
    // attached PDF that cannot be read answers as the report route does (415, 422).
    const status = result.ok
      ? 200
      : result.code === "llm_disabled" || result.code === "llm_unavailable"
        ? 503
        : result.code === "rag_unavailable"
          ? 502
          : result.code === "user_quota" || result.code === "global_quota"
            ? 429
            : result.code === "unprocessable_input"
              ? 422
              : result.code === "unsupported_media_type"
                ? 415
                : 400;
    sendJson(res, status, result);
    return true;
  }

  if (req.method === "GET" && url.pathname === "/api/rag/catalog") {
    sendJson(res, 200, getFullRagCatalog());
    return true;
  }

  if (req.method === "GET" && url.pathname === "/api/nutrition/sources") {
    const organ = String(url.searchParams.get("organ") ?? "").trim() || undefined;
    const disease = String(url.searchParams.get("disease") ?? "").trim() || undefined;
    const element = String(url.searchParams.get("element") ?? "").trim() || undefined;
    const foods = String(url.searchParams.get("foods") ?? "").trim() || undefined;
    try {
      const passages = await retrieveNutritionPassages({ organ, disease, element, foods });
      sendJson(res, 200, { ok: true, passages });
    } catch {
      // Offline-safe: the curated KB still renders without grounded quotes.
      sendJson(res, 200, { ok: true, passages: [] });
    }
    return true;
  }

  // Evidence map — batched provenance for the journal's Evidence section:
  // one retrieval per element/disease, top passages with book + line numbers.
  if (req.method === "GET" && url.pathname === "/api/ayurveda/evidence") {
    const elements = String(url.searchParams.get("elements") ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 10);
    const diseases = String(url.searchParams.get("diseases") ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 4);
    try {
      type EvidenceItem = {
        key: string;
        kind: "element" | "disease";
        label: string;
        passages: unknown[];
      };
      // Cap parallelism; keyword-fast path is cheap so a small batch is fine.
      const runLimited = async (jobs: Array<() => Promise<EvidenceItem>>, limit = 4): Promise<EvidenceItem[]> => {
        const out: EvidenceItem[] = [];
        for (let i = 0; i < jobs.length; i += limit) {
          const batch = jobs.slice(i, i + limit);
          out.push(...(await Promise.all(batch.map((fn) => fn()))));
        }
        return out;
      };
      const elementJobs: Array<() => Promise<EvidenceItem>> = elements.map(
        (el) => async () => {
          const [key, label = key, foods = ""] = el.split("|");
          const cacheKey = `fast:el:${key}:${label}:${foods}`;
          const passages = await cachedEvidence(cacheKey, () =>
            retrieveNutritionPassages({
              element: label,
              foods: foods || undefined,
              mode: "fast",
              topK: 4,
            })
          );
          return { key: key!, kind: "element", label: label!, passages };
        }
      );
      const diseaseJobs: Array<() => Promise<EvidenceItem>> = diseases.map(
        (d) => async () => {
          const cacheKey = `fast:dz:${d}`;
          const passages = await cachedEvidence(cacheKey, () =>
            retrieveNutritionPassages({ disease: d, mode: "fast", topK: 4 })
          );
          return { key: d, kind: "disease", label: d, passages };
        }
      );
      const out = await runLimited([...elementJobs, ...diseaseJobs], 4);
      sendJson(res, 200, { ok: true, evidence: out });
    } catch {
      sendJson(res, 200, { ok: true, evidence: [] });
    }
    return true;
  }

  // Population percentile from the ingested de-identified report corpus.
  if (req.method === "GET" && url.pathname === "/api/report/corpus/percentile") {
    const element = String(url.searchParams.get("element") ?? "").trim();
    const value = Number(url.searchParams.get("value"));
    if (!element || !Number.isFinite(value)) {
      sendJson(res, 400, { ok: false, error: "element and numeric value required" });
      return true;
    }
    try {
      const { prisma } = await import("../lib/prisma.js");
      const rows = await prisma.$queryRawUnsafe<Array<{ total: bigint; below: bigint }>>(
        `SELECT count(*) AS total, count(*) FILTER (WHERE value < $1) AS below
         FROM "ReportCorpusRow" WHERE "elementKey" = $2`,
        value,
        element
      );
      const total = Number(rows[0]?.total ?? 0);
      const below = Number(rows[0]?.below ?? 0);
      if (total < 200) {
        sendJson(res, 200, { ok: true, available: false, total });
        return true;
      }
      sendJson(res, 200, {
        ok: true,
        available: true,
        total,
        percentile: Math.round((below / total) * 100)
      });
    } catch {
      sendJson(res, 200, { ok: true, available: false, total: 0 });
    }
    return true;
  }

  // Per-organ evidence pack — real food/pathya + yoga/pranayama passages
  // extracted from the corpus (book + line + quote). Served from the cached
  // JSON (DB-independent); falls back to live retrieval if the file is absent.
  if (req.method === "GET" && url.pathname === "/api/nutrition/organ-evidence") {
    const organ = (url.searchParams.get("organ") || "").trim().toLowerCase();
    if (!organ) {
      sendJson(res, 400, { ok: false, error: "organ query param required" });
      return true;
    }
    // The value becomes a file name below, so it must be a plain slug ("liver", "blood").
    if (!/^[a-z0-9-]+$/.test(organ)) {
      sendJson(res, 400, { ok: false, error: "invalid organ" });
      return true;
    }
    try {
      const fs = await import("node:fs");
      const path = await import("node:path");
      const file = path.join(process.cwd(), "data", "organ-evidence", `${organ}.json`);
      if (fs.existsSync(file)) {
        const pack = JSON.parse(fs.readFileSync(file, "utf-8"));
        sendJson(res, 200, { ok: true, ...pack });
        return true;
      }
      // Live fallback (no cache yet).
      const { retrieveNutritionPassages } = await import("./nutrition.js");
      const food = await retrieveNutritionPassages({ organ, topK: 8 });
      sendJson(res, 200, { ok: true, organ, food, yoga: [], live: true });
    } catch {
      sendJson(res, 200, { ok: true, organ, food: [], yoga: [] });
    }
    return true;
  }

  // Lifestyle index — every organ with its practice counts, so the "all organs"
  // library renders without fetching 11 packs; detail loads lazily per organ.
  if (req.method === "GET" && url.pathname === "/api/lifestyle/organs") {
    try {
      const fs = await import("node:fs");
      const path = await import("node:path");
      const dir = path.join(process.cwd(), "data", "organ-evidence");
      const organs: Array<{
        organ: string;
        label: string;
        asana: number;
        pranayama: number;
        exercise: number;
        priority: number;
      }> = [];
      if (fs.existsSync(dir)) {
        for (const file of fs.readdirSync(dir).filter((f) => f.endsWith(".json"))) {
          try {
            const pack = JSON.parse(fs.readFileSync(path.join(dir, file), "utf-8"));
            const pr = pack.practices ?? {};
            const all = [...(pr.asana ?? []), ...(pr.pranayama ?? []), ...(pr.exercise ?? [])];
            organs.push({
              organ: pack.organ ?? file.replace(/\.json$/, ""),
              label: pack.label ?? pack.organ ?? "",
              asana: (pr.asana ?? []).length,
              pranayama: (pr.pranayama ?? []).length,
              exercise: (pr.exercise ?? []).length,
              priority: all.filter((p: { priority?: boolean }) => p.priority).length
            });
          } catch {
            /* skip malformed pack */
          }
        }
      }
      organs.sort((a, b) => a.label.localeCompare(b.label));
      sendJson(res, 200, { ok: true, organs });
    } catch {
      sendJson(res, 200, { ok: true, organs: [] });
    }
    return true;
  }

  // Named, schedulable practices (registry) — one card per practice, with the
  // Commons photo/licence when we have one.
  if (req.method === "GET" && url.pathname === "/api/lifestyle/practices") {
    const { PRACTICES } = await import("../lifestyle/practiceRegistry.js");
    sendJson(res, 200, { ok: true, practices: PRACTICES, images: readYogaImageManifest() });
    return true;
  }

  // 7 / 14 / 21-day protocol for the report's flagged organs.
  if (req.method === "GET" && url.pathname === "/api/lifestyle/protocol") {
    const { buildProtocol } = await import("../lifestyle/buildProtocol.js");
    const { PRACTICES } = await import("../lifestyle/practiceRegistry.js");
    const organs = (url.searchParams.get("organs") ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const raw = Number(url.searchParams.get("days") ?? 7);
    const days = ([7, 14, 21] as const).includes(raw as 7 | 14 | 21) ? (raw as 7 | 14 | 21) : 7;
    try {
      const protocol = buildProtocol({ organs, days });
      // Ship only the practices this protocol actually uses, so the client can
      // render a detail card without a second round-trip.
      const used = new Set(protocol.practiceIds);
      sendJson(res, 200, {
        ok: true,
        protocol,
        practices: PRACTICES.filter((p) => used.has(p.id)),
        images: readYogaImageManifest()
      });
    } catch (e) {
      console.error("[yoga/protocol]", e);
      sendJson(res, 500, { ok: false, code: "internal_error", error: "The yoga protocol could not be built." });
    }
    return true;
  }

  // Trained reference-range library for the journal — every element's "correct
  // measurement", graded bands and the source it was trained from. Served from
  // the code module so it works regardless of DB state (the DB is a mirror).
  if (req.method === "GET" && url.pathname === "/api/report/reference/catalog") {
    try {
      const { REFERENCE_RANGES, normalText } = await import("../report/referenceRanges.js");
      const key = url.searchParams.get("element");
      const list = key ? REFERENCE_RANGES.filter((r) => r.key === key) : REFERENCE_RANGES;
      sendJson(res, 200, {
        ok: true,
        count: REFERENCE_RANGES.length,
        elements: list.map((r) => ({
          key: r.key,
          name: r.name,
          unit: r.unit,
          panel: r.panel,
          normal: normalText(r.bands, r.unit),
          bands: r.bands,
          source: r.source,
          variants: r.variants ?? [],
          note: r.note ?? null
        }))
      });
    } catch {
      sendJson(res, 200, { ok: true, count: 0, elements: [] });
    }
    return true;
  }

  // Classical-texts library for the journal Resources section: catalogued
  // sources + ingested chunk counts + LIVE pipeline state (downloaded file on
  // disk, and what the training run is doing right now, parsed from its log).
  if (req.method === "GET" && url.pathname === "/api/ayurveda/catalog") {
    try {
      const { AYURVEDA_SOURCES } = await import("../ayurveda/sources.js");
      const fs = await import("node:fs");
      const path = await import("node:path");

      // Counts come from the local index (data/corpus-index) first. The
      // database is asked, through its breaker, only when the catalog lists a
      // book the local index lacks, and only for books the index does not hold.
      const counts: Record<string, number> = {};
      try {
        const { listFileSources } = await import("../rag/fileCorpusStore.js");
        for (const s of listFileSources()) counts[s.sourceId] = s.count;
      } catch {
        /* file store absent: database counts only */
      }
      const { ayurvedaSourcesMissingLocally } = await import("./nutrition.js");
      if (ayurvedaSourcesMissingLocally().length) {
        const { prismaAyu, readAyuDb } = await import("../lib/prisma.js");
        const local = new Set(Object.keys(counts));
        const rows =
          (await readAyuDb(
            "catalog counts",
            () =>
              prismaAyu.question.findMany({
                where: { slug: { startsWith: "ayu_src_" } },
                select: { slug: true, _count: { select: { chunks: true } } },
              }),
            // With no local counts the database is the only source of the numbers.
            { localFallback: local.size > 0 }
          )) ?? [];
        for (const r of rows) {
          const id = r.slug.replace(/^ayu_src_/, "");
          if (local.has(id)) continue;
          counts[id] = (counts[id] ?? 0) + (r._count?.chunks ?? 0);
        }
      }

      // Live training state from the log the (detached) train run writes.
      const events: Record<string, "training" | "done" | "failed"> = {};
      let currentId: string | null = null;
      let trainingActive = false;
      try {
        const logPath = path.join(process.cwd(), "data", "train-ayurveda.log");
        const stat = fs.statSync(logPath);
        trainingActive = Date.now() - stat.mtimeMs < 3 * 60_000;
        const size = stat.size;
        const fd = fs.openSync(logPath, "r");
        const readFrom = Math.max(0, size - 120_000);
        const buf = Buffer.alloc(size - readFrom);
        fs.readSync(fd, buf, 0, buf.length, readFrom);
        fs.closeSync(fd);
        for (const line of buf.toString("utf-8").split("\n")) {
          let m = line.match(/\[train-ayurveda\] ingest (\S+)/);
          if (m) {
            events[m[1]!] = "training";
            currentId = m[1]!;
            continue;
          }
          m = line.match(/\[train-ayurveda\] (?:done|skip) (\S+)/);
          if (m) {
            const failed = /urlsFetched=0/.test(line) && /failures=[1-9]/.test(line);
            events[m[1]!] = failed ? "failed" : "done";
            if (currentId === m[1]) currentId = null;
            continue;
          }
          m = line.match(/\[train-ayurveda\] source-error (\S+)/);
          if (m) {
            events[m[1]!] = "failed";
            if (currentId === m[1]) currentId = null;
          }
        }
      } catch {
        /* no log yet — statuses fall back to downloaded/trained only */
      }

      const booksDir = path.join(process.cwd(), "data", "ayurveda-books");
      sendJson(res, 200, {
        ok: true,
        trainingActive,
        currentId: trainingActive ? currentId : null,
        sources: AYURVEDA_SOURCES.map((s) => {
          const chunks = counts[s.id] ?? 0;
          let downloaded = false;
          try {
            downloaded = fs.existsSync(path.join(booksDir, `${s.id}.txt`));
          } catch {
            /* ignore */
          }
          const live =
            chunks > 0
              ? "trained"
              : trainingActive && currentId === s.id
                ? "training"
                : downloaded
                  ? "queued"
                  : events[s.id] === "failed"
                    ? "failed"
                    : "pending";
          return {
            id: s.id,
            title: s.title,
            author: s.author ?? null,
            tag: s.tag ?? null,
            url: s.urls[0] ?? null,
            ingestedChunks: chunks,
            downloaded,
            live,
          };
        }),
      });
    } catch {
      sendJson(res, 200, { ok: true, trainingActive: false, currentId: null, sources: [] });
    }
    return true;
  }

  if (req.method === "GET" && url.pathname === "/api/ayurveda/yoga") {
    const diseaseSlug = String(url.searchParams.get("disease") ?? "").trim();
    if (!diseaseSlug) {
      sendJson(res, 400, { ok: false, error: 'Missing query param "disease" (use a known diseaseSlug).' });
      return true;
    }
    if (tooManyRequests(req, res, ragLimiter)) return true;
    try {
      // A model failure falls back to the curated guide; the reply says which one it is.
      const out = await suggestAyurvedaYogaWithFallback(diseaseSlug);
      sendJson(res, 200, { ok: true, ...out });
    } catch (e) {
      if (isClientFacingError(e)) {
        sendJson(res, e.status, { ok: false, code: e.code, error: e.message });
        return true;
      }
      console.error("[ayurveda/yoga]", e);
      sendJson(res, 503, { ok: false, code: "llm_unavailable", error: "The Ayurveda guide could not be generated right now." });
    }
    return true;
  }

  // Highlighted page excerpt for Lifestyle/Evidence — never dump the whole book.
  if (req.method === "GET" && url.pathname === "/api/ayurveda/passage-page") {
    const sourceId = String(url.searchParams.get("sourceId") ?? "").trim().replace(/[^a-zA-Z0-9_\-]/g, "");
    const lineStart = Math.max(1, Number(url.searchParams.get("lineStart") ?? 1) || 1);
    const lineEndRaw = Number(url.searchParams.get("lineEnd") ?? lineStart);
    const lineEnd = Math.max(lineStart, Number.isFinite(lineEndRaw) ? lineEndRaw : lineStart);
    const pad = Math.min(40, Math.max(8, Number(url.searchParams.get("pad") ?? 18) || 18));
    if (!sourceId) {
      sendJson(res, 400, { ok: false, error: "Missing sourceId" });
      return true;
    }
    try {
      const file = join(process.cwd(), "data", "ayurveda-books", `${sourceId}.txt`);
      if (!existsSync(file)) {
        sendJson(res, 404, { ok: false, error: "Local book text not found", sourceId });
        return true;
      }
      const raw = readFileSync(file, "utf-8");
      const lines = raw.split(/\r?\n/);
      const totalLines = lines.length;
      const from = Math.max(1, lineStart - pad);
      const to = Math.min(totalLines, lineEnd + pad);
      const pageLines = [];
      for (let n = from; n <= to; n++) {
        pageLines.push({
          n,
          text: lines[n - 1] ?? "",
          hit: n >= lineStart && n <= lineEnd
        });
      }
      let title: string | null = null;
      let author: string | null = null;
      try {
        const { AYURVEDA_SOURCES } = await import("../ayurveda/sources.js");
        const src = AYURVEDA_SOURCES.find((s) => s.id === sourceId);
        title = src?.title ?? null;
        author = src?.author ?? null;
      } catch {
        /* catalog optional */
      }
      sendJson(res, 200, {
        ok: true,
        sourceId,
        title,
        author,
        totalLines,
        highlight: { lineStart, lineEnd },
        window: { from, to },
        lines: pageLines
      });
    } catch (e) {
      console.error("[ayurveda/passage]", e);
      sendJson(res, 500, { ok: false, code: "internal_error", error: "The passage could not be loaded." });
    }
    return true;
  }

  const answerIdMatch = url.pathname.match(/^\/api\/answers\/([^/]+)$/);
  if (req.method === "DELETE" && answerIdMatch) {
    const userId = requireUserId(req, res);
    if (!userId) return true;
    const id = decodeURIComponent(answerIdMatch[1] ?? "");
    try {
      // Someone else's row looks the same as a missing one.
      const removed = await deleteAnswerById(id, userId);
      if (!removed) {
        sendJson(res, 404, { ok: false, error: "Answer not found." });
        return true;
      }
      sendJson(res, 200, { ok: true, deletedId: id });
    } catch (e) {
      console.error("[answers/delete]", e);
      sendJson(res, 500, { ok: false, code: "internal_error", error: "Delete failed." });
    }
    return true;
  }

  if (req.method === "GET" && url.pathname === "/api/answers") {
    const userId = requireUserId(req, res);
    if (!userId) return true;
    const limit = Math.min(
      100,
      Math.max(1, Number.parseInt(url.searchParams.get("limit") ?? "40", 10) || 40)
    );
    sendJson(res, 200, { answers: await listAnswersForUser(userId, limit) });
    return true;
  }

  // Rebuilding a question's corpus (refresh) deletes and re-embeds trained chunks.
  // That is a training job (npm run db:train-bank), never something a web caller can ask for.
  if (req.method === "POST" && url.pathname === "/api/rag/ask-bank") {
    if (tooManyRequests(req, res, ragLimiter)) return true;
    const body = (await readJsonBody<{ slug?: string }>(req)) ?? {};
    try {
      const slug = body.slug?.trim();
      if (!slug) {
        sendJson(res, 400, { error: "Missing slug (e.g. qb_001)." });
        return true;
      }
      if (!/^qb_\d{3}$/.test(slug)) {
        sendJson(res, 400, { error: "Unknown bank slug (expected qb_001 to qb_100)." });
        return true;
      }
      const result = await answerQuestionByBankSlug(slug, { refresh: false });
      sendJson(res, 200, result);
    } catch (e) {
      if (isClientFacingError(e)) {
        sendJson(res, e.status, { ok: false, code: e.code, error: e.message });
        return true;
      }
      // Provider and database text stays in the log.
      console.error("[rag/ask-bank]", e);
      sendJson(res, 502, { ok: false, code: "rag_unavailable", error: "The answer could not be prepared right now. Please try again shortly." });
    }
    return true;
  }

  if (req.method === "POST" && url.pathname === "/api/rag/ask") {
    if (tooManyRequests(req, res, ragLimiter)) return true;
    const body = (await readJsonBody<{ question?: string }>(req)) ?? {};
    try {
      const q = body.question?.trim();
      if (!q) {
        sendJson(res, 400, { error: "Missing question." });
        return true;
      }
      if (q.length > 1000) {
        sendJson(res, 400, { ok: false, code: "invalid_input", error: "question must be at most 1000 characters." });
        return true;
      }
      const result = await answerQuestionWithWebRag(q, { refresh: false });
      sendJson(res, 200, result);
    } catch (e) {
      console.error("[rag/ask]", e);
      sendJson(res, 502, { ok: false, code: "rag_unavailable", error: "The answer could not be prepared right now. Please try again shortly." });
    }
    return true;
  }

  if (req.method === "GET" && url.pathname === "/api/manual/questions") {
    sendJson(res, 200, { questions: MANUAL_QUESTIONS });
    return true;
  }

  if (req.method === "POST" && url.pathname === "/api/manual/q2") {
    const body = (await readJsonBody<{ diseaseSlug?: string }>(req)) ?? {};
    try {
      const slug = body.diseaseSlug?.trim();
      if (!slug) {
        sendJson(res, 400, { error: "Missing diseaseSlug." });
        return true;
      }
      const out = await answerQ2HomeRemediesThenDoctors(slug);
      persistAnswerSafe({ source: AnswerSource.MANUAL_Q2, payload: out });
      sendJson(res, 200, out);
    } catch (e: any) {
      sendJson(res, 400, { error: e?.message ? String(e.message) : "Q2 failed." });
    }
    return true;
  }

  if (req.method === "POST" && url.pathname === "/api/manual/q3") {
    const body =
      (await readJsonBody<{ diseaseSlug?: string; stage?: number }>(req)) ?? {};
    try {
      const slug = body.diseaseSlug?.trim();
      const st = body.stage;
      if (!slug) {
        sendJson(res, 400, { error: "Missing diseaseSlug." });
        return true;
      }
      if (st !== 1 && st !== 2 && st !== 3) {
        sendJson(res, 400, { error: "stage must be 1, 2, or 3." });
        return true;
      }
      const out = await answerQ3DoctorsForStage(slug, st as 1 | 2 | 3);
      persistAnswerSafe({ source: AnswerSource.MANUAL_Q3, payload: out });
      sendJson(res, 200, out);
    } catch (e: any) {
      sendJson(res, 400, { error: e?.message ? String(e.message) : "Q3 failed." });
    }
    return true;
  }

  if (req.method === "POST" && url.pathname === "/api/manual/q4") {
    if (tooManyRequests(req, res, uploadLimiter)) return true;
    const body =
      (await readJsonBody<{ pdfText?: string; pdfBase64?: string }>(req, UPLOAD_BODY_LIMIT)) ?? {};
    try {
      const result = await answerQ4HealthReportDiseaseCureSolution(body);
      persistAnswerSafe({ source: AnswerSource.MANUAL_Q4, payload: result });
      sendJson(res, 200, result);
    } catch (e: any) {
      const status = isClientFacingError(e) ? e.status : 400;
      sendJson(res, status, { error: e?.message ? String(e.message) : "Q4 failed." });
    }
    return true;
  }

  if (req.method === "GET" && url.pathname === "/api/report/accuracy/baselines") {
    const baselines = loadReportAccuracyBaselines();
    if (!baselines) {
      // "Not scored yet" is a normal state, not a missing route: answer 200 with no baselines so the
      // report and about pages simply hide their accuracy banner instead of logging a failed request.
      sendJson(res, 200, {
        baselines: null,
        message: "No accuracy baselines yet. Run: npm run report:gen-corpus && npm run report:score"
      });
      return true;
    }
    sendJson(res, 200, {
      baselines,
      summary: reportAccuracySummary(baselines),
      detail: reportAccuracyDetail(baselines),
      policy: "docs/report-reading-accuracy.md"
    });
    return true;
  }

  if (req.method === "GET" && url.pathname === "/api/report/corpus/aggregate") {
    const aggregate = loadCorpusOrganAggregate();
    const dbMeta = await getReportCorpusDbMeta();
    if (!aggregate) {
      sendJson(res, 404, {
        error: "Corpus aggregate not built. Run: npm run train:report:download && npm run train:report:corpus",
        meta: getCorpusAggregateMeta(),
        db: dbMeta
      });
      return true;
    }
    sendJson(res, 200, { aggregate, meta: getCorpusAggregateMeta(), db: dbMeta });
    return true;
  }

  if (req.method === "POST" && url.pathname === "/api/report/analyze") {
    if (tooManyRequests(req, res, uploadLimiter)) return true;
    let body: {
      pdfBase64?: string;
      pdfFilename?: string;
      pdfText?: string;
      fileBase64?: string;
      filename?: string;
      csvText?: string;
    };
    try {
      body = (await readJsonBody<typeof body>(req, UPLOAD_BODY_LIMIT)) ?? {};
    } catch (e) {
      if (!(e instanceof PayloadTooLargeError)) throw e;
      // This route keeps its JSON body cap (a base64 PDF costs several times its
      // size in memory here); the job route takes a PDF of any size.
      sendJson(res, 413, {
        ok: false,
        code: e.code,
        error: `${e.message} Send a large PDF to POST /api/report/jobs as the raw file (Content-Type: application/pdf); that route has no size limit.`
      });
      return true;
    }
    // A browser that gives up (closed tab, proxy timeout) stops the work: OCR of a long scan is not left running for nobody.
    const gone = new AbortController();
    res.on("close", () => {
      if (!res.writableFinished) gone.abort();
    });
    // A PDF is read in the report jobs' queue and slots, so this route's OCR
    // counts against REPORT_JOB_CONCURRENCY too; its errors are the job's
    // (415, 422, 503, or 500 internal_error with a stable message).
    const owner = { userId: currentUserId(), callerKey: currentCallerKey() ?? `ip:${clientIp(req)}` };
    const pdfAnswer = async (base64: string, name: string | undefined): Promise<boolean> => {
      const pdf = Buffer.from(base64, "base64");
      if (pdf.byteLength === 0) {
        sendJson(res, 400, { ok: false, code: "invalid_input", error: "Empty PDF payload." });
        return true;
      }
      const answer = await analyzeReportPdfInQueue(pdf, owner, gone.signal);
      sendJson(res, 200, { ...answer, input: { ...answer.input, filename: name } });
      return true;
    };

    try {
      if (body.pdfText && body.pdfText.trim().length > 0) {
        const analysis = await analyzeReportTextAsync(body.pdfText);
        sendJson(res, 200, { ...analysis, input: { kind: "text", filename: body.pdfFilename } });
        return true;
      }

      const filename = body.filename ?? body.pdfFilename;
      const ext = (filename ?? "").toLowerCase();

      // Back-compat: pdfBase64 / pdfFilename. No page or character cap, every
      // scanned page read: the same reading as the job route.
      if (body.pdfBase64) return await pdfAnswer(body.pdfBase64, body.pdfFilename);

      // New: generic fileBase64 + filename
      if (body.fileBase64) {
        if (ext.endsWith(".pdf")) return await pdfAnswer(body.fileBase64, filename);
        if (ext.endsWith(".xlsx") || ext.endsWith(".xls")) {
          const extracted = extractTextFromXlsxBase64(body.fileBase64);
          const analysis = await analyzeReportTextAsync(extracted.text);
          sendJson(res, 200, { ...analysis, input: { kind: "xlsx", filename } });
          return true;
        }
        sendJson(res, 400, { error: "Unsupported file type. Use PDF or XLSX." });
        return true;
      }

      // New: CSV can be passed as text (either directly or base64 if you prefer)
      if (body.csvText && body.csvText.trim().length > 0) {
        const extracted = extractTextFromCsvText(body.csvText);
        const analysis = await analyzeReportTextAsync(extracted.text);
        sendJson(res, 200, { ...analysis, input: { kind: "csv", filename } });
        return true;
      }

      sendJson(res, 400, { error: "Missing report input. Provide pdfBase64, pdfText, fileBase64+filename, or csvText." });
    } catch (e: any) {
      if (gone.signal.aborted) {
        // Nobody is listening any more. The abort itself, or an answer meant for
        // the client, ends quietly; a server error is still logged (a PDF's own
        // server error was logged by the job store).
        if (!isAbortOf(e, gone.signal) && !isClientFacingError(e)) console.error("[report/analyze] after the client left:", e);
        return true;
      }
      // Wrong file type is 415, a scan too unclear or empty to read is 422, a scan
      // the server's text reader cannot read now is 503, a server error while
      // reading a PDF is 500 (the job's answer, above); anything else about
      // text, CSV or XLSX input is 400.
      const status = isClientFacingError(e) ? e.status : 400;
      sendJson(res, status, { ok: false, code: isClientFacingError(e) ? e.code : "invalid_input", error: e?.message ? String(e.message) : "Report analysis failed." });
    }
    return true;
  }

  // Background report jobs (src/report/reportJobs.ts): the PDF itself is the
  // body, with no size, page or character cap, and the browser polls for
  // progress. A job is visible only to the caller that created it.
  if (req.method === "POST" && url.pathname === "/api/report/jobs") {
    if (tooManyRequests(req, res, uploadLimiter)) return true;
    const contentType = String(req.headers["content-type"] ?? "").split(";")[0]!.trim().toLowerCase();
    if (contentType !== "application/pdf") {
      req.resume();
      sendJson(res, 415, {
        ok: false,
        code: "unsupported_media_type",
        error: "Send the PDF itself as the request body, with Content-Type: application/pdf."
      });
      return true;
    }
    const pdf = await readBodyLimited(req, Number.POSITIVE_INFINITY);
    if (pdf.byteLength === 0) {
      sendJson(res, 400, { ok: false, code: "invalid_input", error: "The request body is empty: send the PDF as the body." });
      return true;
    }
    if (pdf.subarray(0, 5).toString("latin1") !== "%PDF-") {
      sendJson(res, 415, { ok: false, code: "unsupported_media_type", error: "The upload is not a PDF." });
      return true;
    }
    const owner = { userId: currentUserId(), callerKey: currentCallerKey() ?? `ip:${clientIp(req)}` };
    const job = createReportJob(pdf, owner);
    const statusUrl = `/api/report/jobs/${job.jobId}`;
    res.setHeader("Location", statusUrl);
    sendJson(res, 202, { ...job, statusUrl });
    return true;
  }

  const reportJobMatch = url.pathname.match(/^\/api\/report\/jobs\/([^/]+)$/);
  if (reportJobMatch && (req.method === "GET" || req.method === "DELETE")) {
    const jobId = reportJobMatch[1]!; // a UUID; anything else simply matches no job
    const callerKey = currentCallerKey() ?? `ip:${clientIp(req)}`;
    const found = req.method === "GET" ? getReportJob(jobId, callerKey) : cancelReportJob(jobId, callerKey);
    if (!found) {
      // Someone else's job answers the same as a missing one, so its existence is not revealed.
      sendJson(res, 404, {
        ok: false,
        code: "job_not_found",
        error: "No such report job. Finished jobs are kept for 30 minutes, and jobs end if the server restarts; please upload the report again."
      });
      return true;
    }
    sendJson(res, 200, req.method === "GET" ? found : { ok: true, ...found });
    return true;
  }

  const carePlanMatch = url.pathname.match(/^\/api\/diseases\/([^/]+)\/care-plan$/);
  if (req.method === "GET" && carePlanMatch) {
    const slug = carePlanMatch[1]!;
    try {
      const plan = await buildCarePlan(slug);
      sendJson(res, 200, plan);
    } catch (e: any) {
      sendJson(res, 404, { error: e?.message ? String(e.message) : "Care plan not available." });
    }
    return true;
  }

  const predictMatch = url.pathname.match(/^\/api\/diseases\/([^/]+)\/predict$/);
  if (req.method === "POST" && predictMatch) {
    const slug = predictMatch[1];
    if (!slug) {
      sendJson(res, 400, { error: "Missing disease slug." });
      return true;
    }
    if (!getDiseaseBySlug(slug)) {
      sendJson(res, 404, { ok: false, code: "unknown_disease", error: `Unknown disease: ${slug}` });
      return true;
    }
    if (tooManyRequests(req, res, predictLimiter)) return true;
    const body =
      (await readJsonBody<{
        imageBase64?: string;
        imageMimeType?: string;
        imageByteLength?: number;
        imageHash?: string;
        form?: Record<string, string | number | boolean>;
      }>(req, UPLOAD_BODY_LIMIT)) ?? {};

    try {
      const result = await runDiseasePipeline(slug, body);
      const detection = (result as { detection?: { classification: string; riskLevel: "low" | "medium" | "high" } })
        .detection;
      let carePlan = null;
      if (
        detection &&
        shouldAttachCarePlan(detection.classification, detection.riskLevel)
      ) {
        try {
          carePlan = await buildCarePlan(slug);
        } catch {
          carePlan = null;
        }
      }
      sendJson(res, 200, { ...result, carePlan });
    } catch (e: unknown) {
      // No model, no answer: an unavailable model is a 503 with the reason, never a
      // substitute score; bad input is 400, the wrong file type 415.
      if (isClientFacingError(e)) {
        sendJson(res, e.status, { ok: false, code: e.code, error: e.message, disease: slug });
        return true;
      }
      console.error("[predict]", slug, e);
      sendJson(res, 500, { ok: false, code: "prediction_failed", error: "Prediction failed.", disease: slug });
    }
    return true;
  }

  if (req.method === "GET" && url.pathname === "/api/ml/status") {
    const root = process.cwd();
    const imagingSlugs = listDiseases().filter((d) => d.category === "imaging");
    const imagingModels = imagingSlugs.map((d) => {
      const e = imagingEvaluation(d.slug);
      const artifact = `ml/artifacts/imaging/${d.slug}/model.torchscript`;
      // The artifacts live with the sidecar, not on the API host; the summary says whether one exists.
      // A file that exists is not a model that answers: `served` is the evaluation gate, and a
      // model that is not served carries its reason and no measured number.
      const trained = e.kind === "held-out" || e.hasModel;
      const notes =
        e.kind === "held-out"
          ? `Held-out accuracy ${(e.accuracy * 100).toFixed(1)}% on ${e.n} images (95% CI ${(e.ci95[0] * 100).toFixed(1)}–${(e.ci95[1] * 100).toFixed(1)}%)` +
            (e.auroc !== null ? `, AUROC ${e.auroc.toFixed(3)}${e.aurocCi95 ? ` (95% CI ${e.aurocCi95[0].toFixed(3)}–${e.aurocCi95[1].toFixed(3)})` : ""}` : "") +
            `; leakage check: ${e.leakage}. Served.`
          : e.reason;
      return {
        id: `imaging-${d.slug}`,
        label: `${d.name} (TorchScript)`,
        category: "imaging",
        trained,
        served: e.kind === "held-out",
        status: e.status,
        notServedReason: e.notServedReason,
        path: artifact,
        trainCmd: "npm run imaging:pipeline",
        notes
      };
    });
    const OTHER = [
      { id: "tb-lexicon", label: "TB keyword lexicon (display only)", category: "corpus", path: "data/tuberculosis/tb-lexicon.json", trainCmd: "npm run train:tb", notes: "Weighted terms from TB.pdf, shown on the tuberculosis page. Not used for prediction." },
      { id: "report-lexicon", label: "Report lab lexicon", category: "clinical", path: "data/report/report-lexicon.json", trainCmd: "npm run train:report:corpus", notes: "Enables organ-element detection from uploaded lab reports." },
      { id: "corpus-aggregate", label: "Corpus organ aggregate", category: "corpus", path: "data/report/corpus-organ-aggregate.json", trainCmd: "npm run train:report:corpus", notes: "Pre-aggregated organ data for instant report analysis. Optional enrichment." },
      { id: "corpus-index", label: "Report corpus index", category: "corpus", path: "data/report/corpus-index.json", trainCmd: "npm run train:report:corpus", notes: "Per-document lab summaries from lawful de-id NidaanKosha rows." },
      { id: "clinical-rules", label: "Clinical rules (ADA, Framingham, CKD-EPI, NAFLD, ACC/AHA, CHA₂DS₂-VASc)", category: "clinical", path: "", trainCmd: "(built-in — no training needed)", notes: "Published formulas. Checked by implementation tests (npm run eval:disease), never reported as accuracy." },
      { id: "signal-rules", label: "Questionnaire and signal rules (STOP-BANG, voice heuristic)", category: "signal", path: "", trainCmd: "(built-in — no training needed)", notes: "Rule-based scoring. Always available." }
    ].map((m) => ({ ...m, trained: m.path === "" ? true : existsSync(join(root, m.path)), path: m.path || "(built-in)" }));

    sendJson(res, 200, { models: [...imagingModels, ...OTHER], checkedAt: new Date().toISOString() });
    return true;
  }

  sendJson(res, 404, { error: "Not Found" });
  return true;
}

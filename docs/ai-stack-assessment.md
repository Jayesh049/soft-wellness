# AI‑Engineering Stack — what this MCP server actually does vs. the diagram

The shared diagram lists the modern "AI engineer" stack:

> Microservices & Cloud → Data Engineering → Vector Databases → RAG → AI Agents → AI Architecture → Business Impact

Here is an **honest, file‑grounded** assessment of where the project stands on each
layer, and concrete how‑to for the gaps. Legend: ✅ implemented · ⚠️ partial · ❌ missing.

| Layer | Status | Where |
|---|---|---|
| Microservices & Cloud | ✅ | `Dockerfile*`, `render.yaml`, `src/mcp/httpServer.ts` |
| Data Engineering | ✅ | `src/rag/training/`, `scripts/download-*.ts`, `scripts/train-*.ts`, `ml/scripts/*.py` |
| Vector Databases | ⚠️ | embeddings in Postgres `Json` + in‑memory cosine (`src/rag/similarity.ts`) — no real vector index |
| RAG | ✅ | `src/rag/*`, `src/ayurveda/recommend.ts`, `src/report/analyzeReport.ts` |
| AI Agents | ⚠️ | structured flows + 30+ MCP tools, but no reason→plan→act loop |
| AI Architecture / Business Impact | ✅ | end‑to‑end triage, report analysis, teleconsult, Ayurveda RAG |

---

## 1. Microservices & Cloud — ✅ Implemented

Multiple Dockerfiles (`Dockerfile`, `Dockerfile.agent`, `Dockerfile.disease-ml`,
`Dockerfile.mcp`) and a **Render blueprint** (`render.yaml`) define a multi‑service
deployment: the MCP/HTTP API, a RAG agent sidecar, a Flask disease‑ML sidecar, and an
MCP gateway. The server speaks MCP over Streamable HTTP (`src/mcp/httpServer.ts`) and can
delegate RAG (`AGENT_RAG_URL`) and ML (`DISEASE_ML_URL`) to separate services, so it runs
either monolithic or split.

**Next step (optional):** add a health/readiness endpoint per service and a reverse
proxy; document the service graph in the README.

## 2. Data Engineering — ✅ Implemented

Real ingestion/ETL pipelines exist:
- Wikipedia corpus indexing — `src/rag/training/corpusIndex.ts`
- Ayurveda + medical book download/ingest — `scripts/download-ayurveda-books.ts`,
  `scripts/download-medical-books.ts`, `scripts/train-medical.ts`
- ML dataset/report download — `ml/scripts/download_report_corpus.py`,
  `ml/scripts/download_imaging_datasets.py`
- DB seeding — `prisma/seed.ts`, `prisma/seedPlatform.ts`, `scripts/seed-doctors.ts`

Basic data‑quality gating exists (e.g. report‑text signal checks in
`src/report/analyzeReport.ts`, embedding dimension‑mismatch re‑indexing in
`src/rag/dynamicWebRag.ts`).

**Next step:** add schema validation (zod) at ingest boundaries and a small data‑quality
report (row counts, null/dup rates) emitted by each `train-*` script.

## 3. Vector Databases — ⚠️ Partial (the biggest gap)

Today embeddings are stored as a Prisma `Json?` column on `RagChunk`
(`prisma/schema.prisma`) and ranked with **in‑memory cosine similarity**
(`src/rag/similarity.ts`). Embedding providers are already pluggable
(`src/rag/embed.ts`: local Xenova MiniLM‑384, OpenAI, Gemini). This works for a few
thousand chunks but doesn't scale and isn't a real ANN index — there is **no ChromaDB /
Pinecone / FAISS / pgvector**.

**How to close it — option A (recommended): pgvector** (keeps everything in the existing
Postgres):
1. `CREATE EXTENSION IF NOT EXISTS vector;`
2. In `schema.prisma`, store the embedding as `Unsupported("vector(384)")` (match your
   embed dimension; 1536 if you switch to OpenAI `text-embedding-3-small`).
3. Replace the in‑memory scan in `src/rag/similarity.ts` with a SQL query:
   `ORDER BY embedding <-> $queryVec LIMIT k` (cosine: `<=>`). Add an `ivfflat`/`hnsw`
   index for speed.
4. Keep `src/rag/embed.ts` unchanged — only storage/retrieval moves to the DB.

**Option B: ChromaDB sidecar** — run Chroma as a service, push chunks at ingest time,
query top‑k at request time. More moving parts; choose if you want a dedicated vector DB
in the diagram. **Option C: FAISS** — in‑process, fast, but no persistence/multi‑node out
of the box; good for a single‑node demo.

## 4. RAG — ✅ Implemented

Two retrieval paths plus LLM synthesis:
- **Trained corpus RAG** — pre‑indexed question bank, query‑embed → cosine top‑k
  (`src/rag/trainedCorpusRag.ts`).
- **Dynamic web RAG** — fetch Wikipedia, chunk, embed, retrieve same session, optional
  Gemini synthesis (`src/rag/dynamicWebRag.ts`, `src/rag/wikipediaFetch.ts`).
- **Domain RAG** — Ayurveda/yoga (`src/ayurveda/recommend.ts`) and lab‑element/organ
  analysis (`src/medical/recommend.ts`), with citations.
- **LLM layer** — Groq (`llama-3.3-70b-versatile`) preferred, Gemini fallback
  (`src/llm/freeLlm.ts`); synthesis is optional and non‑blocking.

This is a genuine RAG system. Its main weakness is the retrieval backend (see §3) and the
lack of a reranker. **Next step:** add a lightweight cross‑encoder/LLM reranker over the
top‑k, and citation‑grounding checks.

## 5. AI Agents — ⚠️ Partial

There are 30+ MCP tools (`src/mcp/tools.ts`, `src/mcp/toolHandlers.ts`) and structured
multi‑step flows (`src/answers/manualFlows.ts`: Q2 home‑care+referral, Q3 stage‑based
doctor priority, Q4 report→disease→cure). But these are **deterministic pipelines** — no
observe→think→act loop, no planning, no self‑correction.

**How to add a real agent loop:** wrap the existing MCP tools as the tool surface for a
Groq function‑calling loop:
1. System prompt describes the goal + available tools (reuse `src/mcp/tools.ts` schemas).
2. Loop: send messages + tool schemas to Groq → if it returns a tool call, dispatch via
   `toolHandlers`, append the result, repeat; stop on a final answer or a step budget
   (e.g. max 6 iterations).
3. Add a trace log of each step (thought / tool / observation) for debuggability.

This turns the current "tool catalog" into an agent that can chain report‑analysis →
disease‑detection → yoga/medication lookup → doctor referral on its own.

## 6. AI Architecture & Business Impact — ✅ Implemented

End‑to‑end the system does: symptom/question triage, PDF lab‑report analysis (organ
panels + disease detection + yoga/medication), a doctor↔patient teleconsult platform
(`src/api/doctorPlatformApi.ts`, `src/api/patientChat.ts`), and Ayurveda/yoga
recommendations grounded in a Vedic corpus. Stack: Node + TypeScript + Prisma + Postgres,
Next.js frontend, Python ML sidecar, MCP protocol.

**Business‑impact framing for the diagram:** Automate (report parsing, triage), Augment
(doctor decision support, RAG citations), Transform (education + access to structured
guidance). For production‑readiness, the priorities are: real vector index (§3), agentic
orchestration (§5), observability/tracing, and replacing seeded/synthetic platform data
with real auth + audit logging.

---

### Recommended order to "level up" toward the full diagram
1. **pgvector** (§3) — highest leverage, smallest blast radius, keeps Postgres.
2. **Agent loop** (§5) — unlocks the "AI Agents" box with the tools you already have.
3. **Reranker + citation grounding** (§4) — quality bump on RAG answers.
4. **Observability** — per‑request traces for RAG retrieval and agent steps.

> This document is an assessment + roadmap only. No backend code was changed in the UI
> theming pass that accompanied it.

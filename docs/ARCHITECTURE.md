# Agents Assemble — Architecture, MCP Workflow & AI/ML Map

> A medical-intelligence platform built **around the Model Context Protocol (MCP)**.
> Backend = a Node/TypeScript MCP server (stdio + streamable‑HTTP) + REST API.
> Frontend = Next.js 16 / React 19. ML = Python (scikit‑learn) sidecar + in‑TS models + RAG.
>
> ⚠️ **Educational / demo only. All patient, doctor, hospital data is synthetic. Not medical advice.**

---

## 1. What is this project (simple words)

You give the app a **medical input** — a lab‑report PDF, an X‑ray/scan image, or a question — and it runs it through an **AI/ML pipeline** and gives back:

- **Which disease** is likely (image models + value rules), with an **accuracy %**.
- **Why** a lab value is a problem and **which foods/yoga** help (knowledge base + RAG).
- A **synthetic care plan** (exercises, doctors, affirmations).
- All of this is also exposed as **MCP tools**, so any MCP client (Claude, an agent, the SHARP harness) can call the same logic programmatically.

Think of it as: **“a hospital’s reasoning, wrapped as MCP tools + a friendly web app.”**

---

## 2. Are we using MCP? — Yes, it is the backbone

The backend **is** an MCP server (`@modelcontextprotocol/sdk` v1.29). It exposes everything the app does as **MCP tools** and runs over two transports.

| Aspect | Detail | File |
|---|---|---|
| MCP server | `agents-assemble-sharp-mcp` v0.1.0 | `src/mcp/server.ts` |
| Transport 1 | **stdio** (for desktop MCP clients) | `src/index.ts` → `startStdioServer()` |
| Transport 2 | **Streamable HTTP** at `/mcp` | `src/index-mcp-http.ts`, `src/mcp/httpServer.ts` |
| Capabilities | `tools`, experimental `fhir_context_required` (**SHARP‑on‑MCP**) | `src/mcp/server.ts` |
| Tool catalog | declared as `ToolDef[]` | `src/mcp/tools.ts` |
| Tool logic | `handleToolCall()` dispatch | `src/mcp/toolHandlers.ts` |
| Discovery | `/api/discovery` advertises the `/mcp` endpoint | `src/api/discovery.ts` |

### MCP tool families (what an MCP client can call)

| Family | Tools | What it does | AI/ML inside |
|---|---|---|---|
| **Care‑gap (SHARP/FHIR)** | `get_patient_facts`, `identify_care_gaps`, `compute_risk_table`, `render_output_table` | Pull FHIR facts → extract gaps → score → render table. **Requires FHIR context** (headers `X-FHIR-Server-URL`, `X-FHIR-Access-Token`, `X-Patient-ID`). | LLM‑style extractor + deterministic risk scoring |
| **Disease pipelines** | `disease_<slug>_pipeline` (one per disease, 20) | detection → resolution → solution for an image/form | sklearn imaging / TS logistic regression / HF |
| **Care plan** | `care_plan_for_disease` | Synthetic exercises + top‑5 doctors + meds + affirmations | rule/template |
| **Ayurveda** | `suggest_ayurveda_yoga` | Yoga/pranayama for a disease, **grounded in an indexed corpus with citations** | RAG (embeddings + cosine) |
| **Report** | `analyze_patient_report_pdf` | PDF/text → diseases + care plan | pdf‑parse + keyword/value inference |
| **Disease‑corpus ML** | `disease_corpus_ml_ingest` / `_train` / `_models` / `_predict` | Upload PDFs/images → train a sklearn text pipeline → predict (Flask sidecar, Postgres + S3/local) | TF‑IDF + LR / SVD+LR / Hashing+SVC |
| **Web RAG** | `ask_web_rag`, `ask_bank_rag` | Wikipedia search → chunk → **embed (Transformers.js)** → store in Postgres → return top passages | Embeddings + cosine similarity |
| **Manual questions** | `manual_q2_home_remedies_doctors`, `manual_q3_stage_doctors`, `manual_q4_health_report_outline` | Demo conversational flows | keyword + templates |
| **Assistant** | `ask_medical_assistant` | Educational Q&A **through MCP** | **Claude Haiku** → Groq → Gemini (graceful fallback) |

### MCP request workflow

```mermaid
sequenceDiagram
    participant C as MCP Client (Claude / agent / SHARP)
    participant T as Transport (stdio or HTTP /mcp)
    participant S as MCP Server (server.ts)
    participant H as handleToolCall (toolHandlers.ts)
    participant D as Domain logic
    participant P as Postgres / Python ML / HF / Wikipedia

    C->>T: initialize
    C->>T: tools/list
    T->>S: ListToolsRequest
    S-->>C: tools[] (name, schema, fhir flag)
    C->>T: tools/call { name, arguments, _meta }
    T->>S: CallToolRequest (+ FHIR headers)
    S->>H: { toolName, toolArguments, meta }
    alt requiresFhirContext
        H->>H: validate X-FHIR-* headers
    end
    H->>D: run pipeline (disease / rag / report / care-gap)
    D->>P: query model / embeddings / corpus
    P-->>D: result
    D-->>H: structured JSON
    H-->>S: { content:[{type:text, text}] }
    S-->>C: tool result
```

---

## 3. System architecture (whole project)

```mermaid
flowchart TD
    subgraph Client
      B["Browser — Next.js 16 / React 19"]
    end

    subgraph Frontend["Frontend (port 3001)"]
      UI["App Router pages: Disease Hub, Test Lab,<br/>Report Analyzer, Care pages, Platform, Chat"]
    end

    subgraph Backend["Backend (Node / TypeScript, port 3333)"]
      REST["REST API /api/*"]
      MCP["MCP server /mcp (+ stdio)"]
      WS["Socket.IO realtime chat"]
    end

    subgraph Services["AI / ML services"]
      SK["Python scikit-learn sidecar<br/>(imaging + text pipelines)"]
      RAG["RAG engine — Transformers.js<br/>all-MiniLM embeddings + cosine"]
      LLM["Groq LLM (llama-3.3-70b)<br/>+ Wikipedia fallback"]
      HF["Hugging Face inference<br/>(chest X-ray models)"]
    end

    subgraph Data["Data & integrations"]
      PG[("PostgreSQL via Prisma")]
      WIKI["Wikipedia API"]
      DL["DigiLocker OAuth"]
      RZP["Razorpay payments"]
      FHIR["FHIR server (synthetic)"]
    end

    B --> UI
    UI -->|fetch /api/*| REST
    UI -->|MCP /mcp| MCP
    UI <-->|websocket| WS
    REST --> SK
    REST --> RAG
    REST --> LLM
    REST --> HF
    MCP --> SK
    MCP --> RAG
    MCP --> FHIR
    REST --> PG
    MCP --> PG
    RAG --> WIKI
    RAG --> PG
    LLM --> WIKI
    REST --> DL
    REST --> RZP
```

### Backend REST surface (selected)

`/api/diseases`, `/api/diseases/:slug/predict`, `/api/report/analyze`, `/api/ayurveda/yoga`,
`/api/nutrition/sources`, `/api/rag/ask`, `/api/rag/ask-bank`, `/api/qa/ask`, `/api/chat/patient`,
`/api/manual/q2|q3|q4`, `/api/ml/status`, `/api/platform/*`, `/api/doctor/*`, `/api/digilocker/*`,
`/api/discovery` (advertises `/mcp`).

---

## 4. AI / ML algorithms — where each one lives

```mermaid
flowchart LR
    subgraph Imaging["Imaging (X-ray / MRI / scan)"]
      I1["HOG + colour histogram features"] --> I2["StandardScaler"] --> I3["LogisticRegression / RandomForest"]
    end
    subgraph Tabular["Clinical / tabular"]
      T1["Diabetes: Logistic Regression in TS<br/>(sigmoid + gradient descent)"]
      T2["Heart/Kidney/etc.: logistic-style risk scoring"]
    end
    subgraph Text["Text / corpus"]
      X1["TB + disease-corpus: TF-IDF<br/>+ LogisticRegression / SVD+LR / Hashing+SVC"]
      X2["Report: keyword + reference-range value inference"]
    end
    subgraph Retrieval["RAG / LLM"]
      R1["all-MiniLM-L6-v2 embeddings (Transformers.js)"] --> R2["cosine similarity over Postgres chunks"]
      R3["Groq llama-3.3-70b chat + Wikipedia fallback"]
    end
```

| # | Algorithm / method | Used for | Where | Source/lib |
|---|---|---|---|---|
| 1 | **Transfer-learned CNN (ResNet-18 / MobileNetV3), TorchScript** served by the imaging sidecar; held-out accuracy with Wilson CI and a metadata-leakage gate | Imaging disease detection (alzheimers, bone fracture, breast, lung, skin; others not served) | `ml/scripts/train_imaging_transfer.py`, `eval_imaging.py`, `build_metrics_summary.py`, `ml/serve_imaging/app.py`, `src/diseases/predictors/predictImaging.ts` | PyTorch |
| 2 | **ADA 2024 thresholds** on fasting glucose and HbA1c | Diabetes risk | `src/diseases/riskCalculator.ts` | rules |
| 3 | **TF‑IDF + LR / TF‑IDF+SVD+LR / Hashing+LinearSVC** | The MCP “disease‑corpus ML” sidecar (text corpora only) | Flask sidecar (`ml/flask_disease/`) | scikit‑learn |
| 4 | **Published clinical formulas** (Framingham, CKD-EPI 2021 + KDIGO, NAFLD fibrosis score, ACC/AHA 2017, CHA₂DS₂-VASc, STOP-BANG) | Heart, kidney, liver, hypertension, stroke, sleep‑apnea | `src/diseases/riskCalculator.ts`, `riskBridge.ts` | rules |
| 5 | **Sentence embeddings (all‑MiniLM‑L6‑v2) + cosine similarity** | Web‑RAG, Ayurveda‑yoga RAG, nutrition sources, 100‑question bank | `src/rag/*`, `@xenova/transformers` | Transformers.js |
| 6 | **LLM chat** — **Claude `claude-haiku-4-5` (preferred)** → Groq `llama-3.3-70b` → Gemini, with Wikipedia fallback | Patient chat / Q&A + the `ask_medical_assistant` MCP tool | `src/llm/freeLlm.ts` | Anthropic / Groq / Gemini |
| 7 | **No model, no answer** | An imaging model that is not served (no artifact, no held-out evaluation, or a leakage verdict) answers `503 model_unavailable` | `src/diseases/evaluation.ts`, `src/api/httpApi.ts` | — |
| 8 | **Reference‑range parser + keyword/value disease inference + deterministic interpretation** | Lab‑report analysis | `src/report/*` | pdf‑parse, OCR |
| 9 | **LLM‑style extractor + deterministic scoring** | SHARP‑on‑MCP care‑gap detection (FHIR) | `src/mcp/toolHandlers.ts`, care‑gap tools | FHIR |
| 10 | **OCR (Tesseract)** fallback for scanned PDFs | Report text extraction | report pipeline | tesseract |

---

## 5. Data sources & integrations (A→Z)

| Source / integration | Role | Lib / where |
|---|---|---|
| **PostgreSQL (Prisma)** | Users, doctors, consultations, answers, RAG chunks, trained‑model rows | `@prisma/client`, `prisma/schema.prisma` |
| **Hugging Face** | Imaging **datasets** (per‑disease snapshots) + **inference models** | `ml/scripts/imaging_disease_config.json`, `*HF.ts` |
| **Wikipedia** | Live corpus for Web‑RAG & LLM fallback | `src/rag/wikipediaFetch.ts` |
| **Groq** | Fast LLM (`llama-3.3-70b-versatile`) for chat | `src/llm/freeLlm.ts` |
| **Transformers.js (`@xenova/transformers`)** | Local **all‑MiniLM‑L6‑v2** embeddings (no API key) | `src/rag/*` |
| **Mayo Clinic / ADA / WHO** | Lab **reference ranges** for flagging | `src/report/*`, nutrition KB |
| **Ayurveda corpus** | Charaka Samhita, Sushruta, Ashtanga Hridaya, Nighantus → yoga/foods citations | `src/ayurveda/sources.ts` |
| **Medical books corpus** | Education text for RAG | `data/medical-books/` |
| **FHIR server (synthetic)** | Patient facts for SHARP‑on‑MCP care gaps | care‑gap tools |
| **DigiLocker** | Indian‑gov OAuth document verification | `src/api/digilocker.ts` |
| **Razorpay** | Consultation payments | platform API |
| **Google OAuth** | Sign‑in | `@react-oauth/google`, `google-auth-library` |
| **Socket.IO** | Realtime doctor↔patient chat + emojis | `socket.io`, `src/realtime/*` |
| **Sharp / xlsx / pdf‑parse / QRCode / otplib / bcrypt / JWT** | Image processing / spreadsheet reports / PDF text / 2FA TOTP / password hashing / sessions | root deps |

---

## 6. Two end‑to‑end flows

**Image → diagnosis (Disease Hub / Test Lab):**

```mermaid
flowchart LR
    A["Upload X-ray / click sample"] --> B["/api/diseases/:slug/predict"]
    B --> C{"Model available?"}
    C -->|sklearn| D["HOG+hist → scaler → LR/RF → score"]
    C -->|HF set| E["Hugging Face CXR model"]
    C -->|else| F["content-aware stub"]
    D --> G["detection + confidence + accuracy %"]
    E --> G
    F --> G
    G --> H["resolution + synthetic care plan"]
```

**Report PDF → flags + care:**

```mermaid
flowchart LR
    A["Upload report PDF / sample"] --> B["/api/report/analyze"]
    B --> C["pdf-parse (+ OCR fallback)"]
    C --> D["parse values + printed ranges"]
    D --> E["flag vs Mayo/ADA/WHO ranges"]
    E --> F["keyword/value disease inference"]
    F --> G["per-element: why + foods (KB) + yoga (RAG)"]
```

---

## 7. Run it

```bash
# Backend (MCP + REST), port 3333
npm install && npm run dev

# MCP over stdio (desktop clients)
npm run start            # createMcpServer() + stdio

# Frontend, port 3001
cd frontend && npm install && npm run dev

# Train / data (optional, Python)
npm run train:imaging:setup && npm run train:imaging:download && npm run train:imaging
```

Full‑flow check: `npm run verify:flow` (typecheck + unit + build + route smoke).

## 8. End‑to‑end MCP demo (automator + "video")

A self‑contained automator drives the **real** MCP flow start→end and records a step‑by‑step timeline you can replay as an animated demo:

```bash
npm run demo:mcp          # spawn MCP server, connect an MCP client, call one tool per family
npm run demo:mcp:render   # build docs/mcp-demo/index.html from the captured timeline
# (or both: npm run demo:mcp:all)
```

- `scripts/mcp-e2e-demo.mjs` — connects an MCP **client** over the Streamable‑HTTP transport and verifies each step (**client → transport → server → `handleToolCall` → tool → source**), writing `docs/mcp-demo/timeline.json`.
- `docs/mcp-demo/index.html` — an **auto‑playing demo player** that animates the flow with the real captured request/response + PASS/DEGRADED badges. Open it in a browser (or host on GitHub Pages); screen‑record it for an `.mp4`.
- The `ask_medical_assistant` step shows **Claude Haiku** answering through MCP when `ANTHROPIC_API_KEY` is set (else a labeled fallback provider).

See **[100‑QA.md](./100-QA.md)** for 100 questions & answers covering every algorithm, source, and design choice.

# MCP + HTTP API (Node 22). DATABASE_URL required at runtime for Prisma.
#
# Image predictions are not computed here: the API calls the imaging sidecar
# (Dockerfile.imaging-ml, IMAGING_ML_URL), which serves the TorchScript models
# that data/imaging-test/metrics-summary.json marks servable. Without the
# sidecar every imaging upload answers 503 model_unavailable.
FROM node:22-bookworm-slim

RUN apt-get update && apt-get install -y openssl ca-certificates curl && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package.json package-lock.json* ./

# onnxruntime-node (pulled in by @huggingface/transformers) already ships its
# Linux x64 CPU binaries in the npm package. Its postinstall would also fetch the
# CUDA and TensorRT providers from NuGet, which this CPU-only image never loads.
ENV ONNXRUNTIME_NODE_INSTALL=skip
RUN npm ci

COPY prisma ./prisma
COPY tsconfig.json ./
COPY scripts ./scripts
# src/ stays in the image: the compiled build reads
# src/diseases/models/clinical-fidelity-meta.json (rule implementation tests).
COPY src ./src

# Small static KBs (Ayurveda book embeddings live in Neon when AYURVEDA_STORE=pg).
COPY data/organ-evidence ./data/organ-evidence
COPY data/reference-ranges ./data/reference-ranges
COPY data/care ./data/care
# OCR of scanned report PDFs (src/report/ocr.ts) reads the English model from the
# app root, next to dist/, and never downloads it: the server may have no egress.
COPY eng.traineddata ./
# Held-out evaluation of the imaging models: what the API reports as accuracy
# and the artifact hash it requires from the sidecar.
COPY data/imaging-test/metrics-summary.json ./data/imaging-test/metrics-summary.json

RUN npx prisma generate && npx tsc -p tsconfig.json

# The local embedding model (RAG_EMBEDDING_PROVIDER=local, or auto with no cloud
# key) is not baked into the image: it downloads on first use into this directory,
# which src/rag/embed.ts hands to Transformers.js.
ENV TRANSFORMERS_CACHE_DIR=/app/.cache/transformers

# Run as the unprivileged node user. Only the directories the server writes at
# runtime (RAG corpus index, generated scene images, the local embedding cache)
# are handed to it; everything else stays root-owned and read-only.
RUN mkdir -p data/corpus-index data/billing-scene data/desk-props "$TRANSFORMERS_CACHE_DIR" \
  && chown -R node:node data/corpus-index data/billing-scene data/desk-props "$TRANSFORMERS_CACHE_DIR"
USER node

ENV NODE_ENV=production
ENV PORT=3333
ENV MCP_TRANSPORT=http
# Ayurveda Evidence reads ayu_src_* RagChunks from Neon (train with AYURVEDA_STORE=pg).
ENV AYURVEDA_STORE=pg
# Cap corpus scan so Evidence stays under Render free timeouts/memory.
ENV AYURVEDA_MAX_CHUNKS=2500

EXPOSE 3333

HEALTHCHECK --interval=15s --timeout=5s --start-period=40s --retries=5 \
  CMD curl -fsS http://127.0.0.1:3333/api/health || exit 1

CMD ["sh", "-c", "npx prisma migrate deploy && node dist/index.js"]

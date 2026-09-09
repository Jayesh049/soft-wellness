# MCP + HTTP API (Node 22). DATABASE_URL required at runtime for Prisma.
FROM node:22-bookworm-slim

# Set to 1 to install the Python imaging runtime so predictImaging.ts can spawn
# the local sklearn pipeline. Leave 0 and run the imaging-ml service instead.
ARG WITH_IMAGING_ML=0

RUN apt-get update && apt-get install -y openssl ca-certificates curl && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package.json package-lock.json* ./

RUN npm ci

COPY prisma ./prisma
COPY tsconfig.json ./
COPY scripts ./scripts
COPY src ./src
COPY public ./public
# platform/ includes index.html + platform-bridge.js

# Ayurveda Evidence / Lifestyle RAG — file store (not Neon). Required for
# /api/ayurveda/evidence and organ nutrition passages in production.
COPY data/corpus-index ./data/corpus-index
COPY data/organ-evidence ./data/organ-evidence
COPY data/reference-ranges ./data/reference-ranges
COPY data/report ./data/report
COPY data/care ./data/care

# Imaging inference reads ml/artifacts/imaging/<slug>/pipeline.joblib and spawns
# ml/scripts/imaging_sklearn_predict.py, so both must be present in the image.
COPY ml/scripts ./ml/scripts
COPY ml/artifacts ./ml/artifacts
COPY ml/requirements-imaging.txt ./ml/requirements-imaging.txt

RUN if [ "$WITH_IMAGING_ML" = "1" ]; then \
      apt-get update && apt-get install -y python3 python3-pip && rm -rf /var/lib/apt/lists/* && \
      pip3 install --no-cache-dir --break-system-packages -r ml/requirements-imaging.txt; \
    fi

RUN npx prisma generate && npx tsc -p tsconfig.json

ENV NODE_ENV=production
ENV PORT=3333
ENV MCP_TRANSPORT=http
ENV IMAGING_ML_PYTHON=python3
# Evidence bookshelf reads the file corpus shipped above (not ayu_* in Postgres).
ENV AYURVEDA_STORE=file

EXPOSE 3333

HEALTHCHECK --interval=15s --timeout=5s --start-period=40s --retries=5 \
  CMD curl -fsS http://127.0.0.1:3333/api/health || exit 1

CMD ["sh", "-c", "npx prisma migrate deploy && node dist/index.js"]

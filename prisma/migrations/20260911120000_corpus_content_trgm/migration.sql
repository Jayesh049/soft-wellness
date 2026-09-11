-- Speed up Ayurveda Evidence keyword lookups (ILIKE / similarity on content).
CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE INDEX IF NOT EXISTS "CorpusEntry_content_trgm_idx"
  ON "CorpusEntry" USING gin (content gin_trgm_ops);

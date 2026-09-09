-- Speed Evidence (ayu_src_* RagChunk join) + Journal entry lookups.
-- Idempotent: safe if indexes already exist.

CREATE INDEX IF NOT EXISTS "Question_kind_slug_idx" ON "Question"("kind", "slug");

-- Prefer unique (userId, analyzedAt) for journal upsert path; fall back to plain index.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'JournalEntry_userId_analyzedAt_key'
  ) THEN
    -- Drop duplicate rows keeping the newest id so unique can apply.
    DELETE FROM "JournalEntry" a
    USING "JournalEntry" b
    WHERE a."userId" = b."userId"
      AND a."analyzedAt" = b."analyzedAt"
      AND a.id < b.id;
    ALTER TABLE "JournalEntry" ADD CONSTRAINT "JournalEntry_userId_analyzedAt_key" UNIQUE ("userId", "analyzedAt");
  END IF;
EXCEPTION
  WHEN duplicate_table THEN NULL;
  WHEN duplicate_object THEN NULL;
END $$;

CREATE INDEX IF NOT EXISTS "JournalEntry_userId_analyzedAt_idx" ON "JournalEntry"("userId", "analyzedAt");

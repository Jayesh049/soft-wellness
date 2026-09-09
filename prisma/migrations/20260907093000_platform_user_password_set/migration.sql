-- Track whether the user chose a local password (false for Google-created random hashes).
ALTER TABLE "PlatformUser" ADD COLUMN IF NOT EXISTS "passwordSet" BOOLEAN NOT NULL DEFAULT true;

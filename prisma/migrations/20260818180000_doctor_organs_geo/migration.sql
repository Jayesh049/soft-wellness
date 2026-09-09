-- MedicalDoctor was historically created via db push, not migrate.
-- Ensure the table exists before column alters (fresh migrate deploy).
CREATE TABLE IF NOT EXISTS "MedicalDoctor" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "specialty" TEXT NOT NULL,
  "subspecialty" TEXT,
  "hospital" TEXT NOT NULL,
  "city" TEXT NOT NULL,
  "state" TEXT NOT NULL,
  "yearsOfExperience" INTEGER NOT NULL,
  "rating" DOUBLE PRECISION NOT NULL,
  "reviewCount" INTEGER NOT NULL,
  "isVerified" BOOLEAN NOT NULL DEFAULT true,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "bio" TEXT NOT NULL,
  "diseases" JSONB NOT NULL,
  "organs" JSONB NOT NULL DEFAULT '[]',
  "lat" DOUBLE PRECISION,
  "lng" DOUBLE PRECISION,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MedicalDoctor_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "MedicalDoctor_specialty_idx" ON "MedicalDoctor"("specialty");
CREATE INDEX IF NOT EXISTS "MedicalDoctor_rating_idx" ON "MedicalDoctor"("rating");

ALTER TABLE "MedicalDoctor" ADD COLUMN IF NOT EXISTS "organs" JSONB NOT NULL DEFAULT '[]';
ALTER TABLE "MedicalDoctor" ADD COLUMN IF NOT EXISTS "lat" DOUBLE PRECISION;
ALTER TABLE "MedicalDoctor" ADD COLUMN IF NOT EXISTS "lng" DOUBLE PRECISION;

-- Ensure Soft Wellness patient health profile columns exist on PlatformPatient
-- (idempotent — safe if 20260714100000 already applied).

ALTER TABLE "PlatformPatient" ADD COLUMN IF NOT EXISTS "gender" TEXT;
ALTER TABLE "PlatformPatient" ADD COLUMN IF NOT EXISTS "dob" TEXT;
ALTER TABLE "PlatformPatient" ADD COLUMN IF NOT EXISTS "phone" TEXT;
ALTER TABLE "PlatformPatient" ADD COLUMN IF NOT EXISTS "maritalStatus" TEXT;
ALTER TABLE "PlatformPatient" ADD COLUMN IF NOT EXISTS "occupation" TEXT;
ALTER TABLE "PlatformPatient" ADD COLUMN IF NOT EXISTS "heightCm" INTEGER;
ALTER TABLE "PlatformPatient" ADD COLUMN IF NOT EXISTS "weightKg" DOUBLE PRECISION;
ALTER TABLE "PlatformPatient" ADD COLUMN IF NOT EXISTS "sleepHours" TEXT;
ALTER TABLE "PlatformPatient" ADD COLUMN IF NOT EXISTS "energyLevel" TEXT;
ALTER TABLE "PlatformPatient" ADD COLUMN IF NOT EXISTS "diet" TEXT;
ALTER TABLE "PlatformPatient" ADD COLUMN IF NOT EXISTS "exercise" TEXT;
ALTER TABLE "PlatformPatient" ADD COLUMN IF NOT EXISTS "waterIntake" TEXT;
ALTER TABLE "PlatformPatient" ADD COLUMN IF NOT EXISTS "smoking" TEXT;
ALTER TABLE "PlatformPatient" ADD COLUMN IF NOT EXISTS "alcohol" TEXT;
ALTER TABLE "PlatformPatient" ADD COLUMN IF NOT EXISTS "goals" TEXT;
ALTER TABLE "PlatformPatient" ADD COLUMN IF NOT EXISTS "notes" TEXT;
ALTER TABLE "PlatformPatient" ADD COLUMN IF NOT EXISTS "about" TEXT;
ALTER TABLE "PlatformPatient" ADD COLUMN IF NOT EXISTS "languages" TEXT;
ALTER TABLE "PlatformPatient" ADD COLUMN IF NOT EXISTS "medications" TEXT;

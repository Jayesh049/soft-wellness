DO $$ BEGIN
  CREATE TYPE "HospitalOwnership" AS ENUM ('GOVT', 'PRIVATE');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "HospitalSource" AS ENUM ('CURATED', 'OPEN_DATA', 'OSM');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS "CareHospital" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "city" TEXT NOT NULL,
  "state" TEXT NOT NULL,
  "lat" DOUBLE PRECISION NOT NULL,
  "lng" DOUBLE PRECISION NOT NULL,
  "ownership" "HospitalOwnership" NOT NULL DEFAULT 'PRIVATE',
  "specialties" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "organs" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "reception" TEXT,
  "phone" TEXT,
  "email" TEXT,
  "source" "HospitalSource" NOT NULL DEFAULT 'CURATED',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CareHospital_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "CareHospital_name_city_state_key" ON "CareHospital"("name", "city", "state");
CREATE INDEX IF NOT EXISTS "CareHospital_state_idx" ON "CareHospital"("state");
CREATE INDEX IF NOT EXISTS "CareHospital_ownership_idx" ON "CareHospital"("ownership");
CREATE INDEX IF NOT EXISTS "CareHospital_source_idx" ON "CareHospital"("source");

DO $$ BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'MedicalDoctor'
  ) THEN
    CREATE INDEX IF NOT EXISTS "MedicalDoctor_state_idx" ON "MedicalDoctor"("state");
  END IF;
END $$;

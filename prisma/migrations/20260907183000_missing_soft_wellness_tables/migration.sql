-- Tables present in schema.prisma / local DEV (often via db push) but missing from migration history.
-- IF NOT EXISTS keeps this safe on DEV where the tables already exist.

-- Notification
CREATE TABLE IF NOT EXISTS "Notification" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT,
    "link" TEXT,
    "read" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Notification_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "Notification_userId_read_idx" ON "Notification"("userId", "read");
CREATE INDEX IF NOT EXISTS "Notification_userId_createdAt_idx" ON "Notification"("userId", "createdAt");

DO $$ BEGIN
  ALTER TABLE "Notification"
    ADD CONSTRAINT "Notification_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "PlatformUser"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- CareEducationTip
CREATE TABLE IF NOT EXISTS "CareEducationTip" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "tag" TEXT NOT NULL,
    "icon" TEXT NOT NULL,
    "tone" TEXT NOT NULL,
    "topics" TEXT[],
    "source" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CareEducationTip_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "CareEducationTip_slug_key" ON "CareEducationTip"("slug");
CREATE INDEX IF NOT EXISTS "CareEducationTip_active_idx" ON "CareEducationTip"("active");

-- CareTipUse
CREATE TABLE IF NOT EXISTS "CareTipUse" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "tipId" TEXT NOT NULL,
    "dayKey" TEXT NOT NULL,
    "usedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CareTipUse_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "CareTipUse_userId_tipId_dayKey_key" ON "CareTipUse"("userId", "tipId", "dayKey");
CREATE INDEX IF NOT EXISTS "CareTipUse_userId_dayKey_idx" ON "CareTipUse"("userId", "dayKey");

DO $$ BEGIN
  ALTER TABLE "CareTipUse"
    ADD CONSTRAINT "CareTipUse_tipId_fkey"
    FOREIGN KEY ("tipId") REFERENCES "CareEducationTip"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- DailyBoardLeaf
CREATE TABLE IF NOT EXISTS "DailyBoardLeaf" (
    "id" TEXT NOT NULL,
    "dayKey" TEXT NOT NULL,
    "primarySrc" TEXT NOT NULL,
    "leafOrder" TEXT[],
    "hue" INTEGER NOT NULL DEFAULT 0,
    "rotation" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DailyBoardLeaf_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "DailyBoardLeaf_dayKey_key" ON "DailyBoardLeaf"("dayKey");
CREATE INDEX IF NOT EXISTS "DailyBoardLeaf_dayKey_idx" ON "DailyBoardLeaf"("dayKey");

-- DoctorAvailability
CREATE TABLE IF NOT EXISTS "DoctorAvailability" (
    "id" TEXT NOT NULL,
    "doctorId" TEXT NOT NULL,
    "weekday" INTEGER NOT NULL,
    "startMin" INTEGER NOT NULL,
    "endMin" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DoctorAvailability_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "DoctorAvailability_doctorId_weekday_startMin_endMin_key"
  ON "DoctorAvailability"("doctorId", "weekday", "startMin", "endMin");
CREATE INDEX IF NOT EXISTS "DoctorAvailability_doctorId_weekday_idx"
  ON "DoctorAvailability"("doctorId", "weekday");

DO $$ BEGIN
  ALTER TABLE "DoctorAvailability"
    ADD CONSTRAINT "DoctorAvailability_doctorId_fkey"
    FOREIGN KEY ("doctorId") REFERENCES "PlatformDoctor"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- HealthRecord
CREATE TABLE IF NOT EXISTS "HealthRecord" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "type" TEXT NOT NULL DEFAULT 'PDF',
    "sizeBytes" INTEGER NOT NULL DEFAULT 0,
    "storagePath" TEXT,
    "recordedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "HealthRecord_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "HealthRecord_userId_idx" ON "HealthRecord"("userId");
CREATE INDEX IF NOT EXISTS "HealthRecord_userId_category_idx" ON "HealthRecord"("userId", "category");

DO $$ BEGIN
  ALTER TABLE "HealthRecord"
    ADD CONSTRAINT "HealthRecord_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "PlatformUser"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

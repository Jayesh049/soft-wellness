-- Clinic desk prop catalog + daily scene
CREATE TABLE IF NOT EXISTS "DeskPropPlan" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "prompt" TEXT NOT NULL,
    "styleNotes" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "DeskPropPlan_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "DeskPropPlan_slug_key" ON "DeskPropPlan"("slug");
CREATE INDEX IF NOT EXISTS "DeskPropPlan_kind_active_idx" ON "DeskPropPlan"("kind", "active");

CREATE TABLE IF NOT EXISTS "DeskPropAsset" (
    "id" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "src" TEXT NOT NULL,
    "filePath" TEXT,
    "dayKey" TEXT,
    "source" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "DeskPropAsset_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "DeskPropAsset_kind_dayKey_idx" ON "DeskPropAsset"("kind", "dayKey");
CREATE INDEX IF NOT EXISTS "DeskPropAsset_planId_idx" ON "DeskPropAsset"("planId");
CREATE INDEX IF NOT EXISTS "DeskPropAsset_source_idx" ON "DeskPropAsset"("source");

ALTER TABLE "DeskPropAsset"
    ADD CONSTRAINT "DeskPropAsset_planId_fkey"
    FOREIGN KEY ("planId") REFERENCES "DeskPropPlan"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE IF NOT EXISTS "DailyDeskScene" (
    "id" TEXT NOT NULL,
    "dayKey" TEXT NOT NULL,
    "penAssetId" TEXT NOT NULL,
    "plantAssetId" TEXT NOT NULL,
    "leafAssetId" TEXT NOT NULL,
    "nameplateLeafId" TEXT NOT NULL,
    "penSrc" TEXT NOT NULL,
    "plantSrc" TEXT NOT NULL,
    "leafSrc" TEXT NOT NULL,
    "nameplateLeafSrc" TEXT NOT NULL,
    "leafOrder" TEXT[],
    "generated" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "DailyDeskScene_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "DailyDeskScene_dayKey_key" ON "DailyDeskScene"("dayKey");
CREATE INDEX IF NOT EXISTS "DailyDeskScene_dayKey_idx" ON "DailyDeskScene"("dayKey");

ALTER TABLE "DailyDeskScene"
    ADD CONSTRAINT "DailyDeskScene_penAssetId_fkey"
    FOREIGN KEY ("penAssetId") REFERENCES "DeskPropAsset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "DailyDeskScene"
    ADD CONSTRAINT "DailyDeskScene_plantAssetId_fkey"
    FOREIGN KEY ("plantAssetId") REFERENCES "DeskPropAsset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "DailyDeskScene"
    ADD CONSTRAINT "DailyDeskScene_leafAssetId_fkey"
    FOREIGN KEY ("leafAssetId") REFERENCES "DeskPropAsset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "DailyDeskScene"
    ADD CONSTRAINT "DailyDeskScene_nameplateLeafId_fkey"
    FOREIGN KEY ("nameplateLeafId") REFERENCES "DeskPropAsset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

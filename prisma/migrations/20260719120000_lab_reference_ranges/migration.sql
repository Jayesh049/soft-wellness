-- Trained reference-range KB (correct measurements + provenance)
CREATE TABLE IF NOT EXISTS "LabReferenceRange" (
  "id" TEXT NOT NULL,
  "elementKey" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "unit" TEXT NOT NULL,
  "panel" TEXT NOT NULL,
  "bands" JSONB NOT NULL,
  "variants" JSONB,
  "sourceOrg" TEXT NOT NULL,
  "sourceGuideline" TEXT,
  "sourceYear" INTEGER,
  "sourceUrl" TEXT,
  "note" TEXT,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "LabReferenceRange_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "LabReferenceRange_elementKey_key" ON "LabReferenceRange"("elementKey");

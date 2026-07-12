-- Lawful de-identified lab report corpus (NidaanKosha rows in Postgres)

CREATE TABLE "ReportCorpusBatch" (
    "id" TEXT NOT NULL,
    "dataset" TEXT NOT NULL,
    "maxReports" INTEGER NOT NULL,
    "uniqueDocuments" INTEGER NOT NULL,
    "rowsWritten" INTEGER NOT NULL,
    "importedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReportCorpusBatch_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ReportCorpusDocument" (
    "documentId" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "testCount" INTEGER NOT NULL DEFAULT 0,
    "organsWithData" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReportCorpusDocument_pkey" PRIMARY KEY ("documentId")
);

CREATE TABLE "ReportCorpusRow" (
    "id" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,
    "testName" TEXT NOT NULL,
    "value" DOUBLE PRECISION NOT NULL,
    "unit" TEXT NOT NULL DEFAULT '',
    "loinc" TEXT NOT NULL DEFAULT '',
    "elementKey" TEXT,
    "organSlug" TEXT,

    CONSTRAINT "ReportCorpusRow_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ReportCorpusBatch_dataset_importedAt_idx" ON "ReportCorpusBatch"("dataset", "importedAt");
CREATE INDEX "ReportCorpusDocument_batchId_idx" ON "ReportCorpusDocument"("batchId");
CREATE INDEX "ReportCorpusRow_documentId_idx" ON "ReportCorpusRow"("documentId");
CREATE INDEX "ReportCorpusRow_elementKey_idx" ON "ReportCorpusRow"("elementKey");

ALTER TABLE "ReportCorpusDocument" ADD CONSTRAINT "ReportCorpusDocument_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "ReportCorpusBatch"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ReportCorpusRow" ADD CONSTRAINT "ReportCorpusRow_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "ReportCorpusDocument"("documentId") ON DELETE CASCADE ON UPDATE CASCADE;

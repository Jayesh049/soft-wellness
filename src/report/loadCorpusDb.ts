import { prisma } from "../lib/prisma.js";

export type ReportCorpusDbMeta = {
  loaded: boolean;
  batchId?: string;
  dataset?: string;
  uniqueDocuments?: number;
  rowsWritten?: number;
  importedAt?: string;
};

export async function getReportCorpusDbMeta(): Promise<ReportCorpusDbMeta> {
  try {
    const batch = await prisma.reportCorpusBatch.findFirst({
      orderBy: { importedAt: "desc" }
    });
    if (!batch) return { loaded: false };
    return {
      loaded: true,
      batchId: batch.id,
      dataset: batch.dataset,
      uniqueDocuments: batch.uniqueDocuments,
      rowsWritten: batch.rowsWritten,
      importedAt: batch.importedAt.toISOString()
    };
  } catch {
    return { loaded: false };
  }
}

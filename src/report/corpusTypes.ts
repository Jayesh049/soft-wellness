/** Types for multi-report lab corpus aggregate (NidaanKosha etc.). */

export type CorpusReportIndexEntry = {
  documentId: string;
  testCount: number;
  organsWithData: string[];
};

export type CorpusElementStats = {
  elementKey: string;
  name: string;
  unit: string;
  reportCount: number;
  valueCount: number;
  avg: number;
  min: number;
  max: number;
  pctLow: number;
  pctHigh: number;
  pctNormal: number;
};

export type CorpusUnmappedTest = {
  testName: string;
  count: number;
};

export type CorpusOrganAggregateEntry = {
  organSlug: string;
  organName: string;
  reportCount: number;
  elements: CorpusElementStats[];
  topUnmappedTests: CorpusUnmappedTest[];
};

export type CorpusOrganAggregate = {
  version: 1;
  builtAt: string;
  sources: string[];
  totalReports: number;
  totalRows: number;
  organs: CorpusOrganAggregateEntry[];
};

export type CorpusIndex = {
  version: 1;
  builtAt: string;
  sources: string[];
  reports: CorpusReportIndexEntry[];
};

"use client";

import { ReportAnalyzer } from "@/components/report-analyzer/ReportAnalyzer";

/** Client boundary for /report — keeps Turbopack RSC manifest happy (see organs page). */
export default function ReportAnalyzerPage() {
  return <ReportAnalyzer />;
}

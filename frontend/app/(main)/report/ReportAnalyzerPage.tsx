"use client";

import { StunningReportAnalyzer } from "@/components/stunning/StunningReportAnalyzer";

/** Client boundary for /report — keeps Turbopack RSC manifest happy (see organs page). */
export default function ReportAnalyzerPage() {
  return <StunningReportAnalyzer />;
}

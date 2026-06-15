import { Suspense } from "react";
import { StunningReportAnalyzer } from "../../../components/stunning/StunningReportAnalyzer";
import { InlineLoader } from "../../../components/ui/Loader";

export default function ReportPage() {
  return (
    <Suspense fallback={<InlineLoader label="Loading…" />}>
      <StunningReportAnalyzer />
    </Suspense>
  );
}

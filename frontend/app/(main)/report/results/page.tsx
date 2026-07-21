import { Suspense } from "react";
import { HealthJournalResults } from "../../../../components/report/HealthJournalResults";
import { InlineLoader } from "../../../../components/ui/Loader";

export default function ReportResultsPage() {
  return (
    <Suspense fallback={<InlineLoader label="Loading lab journal…" />}>
      <HealthJournalResults />
    </Suspense>
  );
}

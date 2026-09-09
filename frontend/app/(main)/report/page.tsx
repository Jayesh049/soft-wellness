import { Suspense } from "react";
import ReportAnalyzerPage from "./ReportAnalyzerPage";
import { InlineLoader } from "@/components/ui/Loader";

export default function ReportPage() {
  return (
    <Suspense fallback={<InlineLoader label="Loading report analyzer…" />}>
      <ReportAnalyzerPage />
    </Suspense>
  );
}

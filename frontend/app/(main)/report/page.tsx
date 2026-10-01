import { Suspense } from "react";
import ReportAnalyzerPage from "./ReportAnalyzerPage";
import { Skeleton } from "@/components/ds/States";

export const metadata = { title: "Report Analyzer" };

export default function ReportPage() {
  return (
    <Suspense
      fallback={
        <div className="ds-stack" style={{ ["--ds-gap" as string]: "16px" }} aria-label="Loading report analyzer">
          <Skeleton h={40} w="40%" />
          <Skeleton h={320} r={24} />
        </div>
      }
    >
      <ReportAnalyzerPage />
    </Suspense>
  );
}

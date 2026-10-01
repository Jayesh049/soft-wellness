import { Suspense } from "react";
import { getDiseaseSummaries } from "../../../lib/fetch-diseases";
import { HistoryTimeline } from "../../../components/history/HistoryTimeline";

export const metadata = { title: "History" };

export default async function HistoryPage() {
  const diseases = await getDiseaseSummaries();
  return (
    <Suspense>
      <HistoryTimeline diseases={diseases} />
    </Suspense>
  );
}

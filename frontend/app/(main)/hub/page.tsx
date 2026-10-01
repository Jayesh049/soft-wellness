import { Suspense } from "react";
import { DiseaseHub } from "../../../components/hub/DiseaseHub";
import { getDiseaseSummaries } from "../../../lib/fetch-diseases";

export const metadata = { title: "Disease Hub" };

export default async function HomePage() {
  const diseases = await getDiseaseSummaries();
  return (
    <Suspense>
      <DiseaseHub diseases={diseases} />
    </Suspense>
  );
}

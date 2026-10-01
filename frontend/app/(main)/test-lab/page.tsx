import { Suspense } from "react";
import { getDiseaseSummaries } from "../../../lib/fetch-diseases";
import { ValidationLab } from "../../../components/test-lab/ValidationLab";

export const metadata = { title: "Test Lab" };

export default async function TestLabPage() {
  const diseases = await getDiseaseSummaries();
  return (
    <Suspense>
      <ValidationLab diseases={diseases} />
    </Suspense>
  );
}

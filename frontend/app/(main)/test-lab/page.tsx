import { getDiseaseSummaries } from "../../../lib/fetch-diseases";
import { TestLab } from "../../../components/test-lab/TestLab";

export default async function TestLabPage() {
  const diseases = await getDiseaseSummaries();
  return <TestLab diseases={diseases} />;
}

import { getDiseaseSummaries } from "../../../lib/fetch-diseases";
import { TrustCenter } from "../../../components/about/TrustCenter";

export const metadata = { title: "About & Sources" };

export default async function AboutPage() {
  const diseases = await getDiseaseSummaries();
  return <TrustCenter diseases={diseases} />;
}

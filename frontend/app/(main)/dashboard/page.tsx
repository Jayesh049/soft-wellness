import { DashboardPage } from "../../../components/dashboard/DashboardPage";
import { getDiseaseSummaries } from "../../../lib/fetch-diseases";

export const metadata = { title: "Dashboard" };

export default async function Dashboard() {
  const diseases = await getDiseaseSummaries();
  return <DashboardPage diseases={diseases} />;
}

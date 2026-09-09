import { SystemStatusScreen } from "../components/SystemStatusScreen";
import { probeSystemHealth } from "../lib/system-health";

export default async function NotFound() {
  const health = await probeSystemHealth();

  if (!health.ok) {
    return (
      <SystemStatusScreen
        title="System is down"
        detail={health.detail}
        hint="The app cannot load this page until the API and database are back."
      />
    );
  }

  return (
    <SystemStatusScreen
      title="This page is unavailable"
      detail="The route did not load. The system itself looks online."
      hint="Try opening Platform again, or refresh after the frontend finishes compiling."
    />
  );
}

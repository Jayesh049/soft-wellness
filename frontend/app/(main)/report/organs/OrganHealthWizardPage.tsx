"use client";

import { useSearchParams } from "next/navigation";
import { OrganHealthWizard } from "../../../../components/organ-health/OrganHealthWizard";
import { loadReportOrganSession } from "../../../../lib/report-organ-session";

export function OrganHealthWizardPage() {
  const searchParams = useSearchParams();
  const demoMode = searchParams.get("demo") === "1";
  const session = demoMode ? null : loadReportOrganSession();

  return <OrganHealthWizard demoMode={demoMode} filename={session?.filename} />;
}

"use client";

import { useSearchParams } from "next/navigation";
import { OrganHealthWizard } from "../../../../components/organ-health/OrganHealthWizard";
import { BodyHealthLab } from "../../../../components/organ-health/BodyHealthLab";
import { loadReportOrganSession } from "../../../../lib/report-organ-session";

export function OrganHealthWizardPage() {
  const searchParams = useSearchParams();
  const demoMode = searchParams.get("demo") === "1";
  const session = demoMode ? null : loadReportOrganSession();
  // The classic step-wizard handles the deep "elements" view + the corpus mode.
  const classic = searchParams.get("view") === "classic" || searchParams.get("mode") === "corpus";

  if (classic || demoMode) {
    return <OrganHealthWizard demoMode={demoMode} filename={session?.filename} />;
  }
  return <BodyHealthLab filename={session?.filename} />;
}
